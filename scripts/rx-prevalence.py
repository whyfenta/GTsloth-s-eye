"""處方樣本的「28 天窗處方盛行率」：常見診斷與藥品類別各占幾成，老客戶的重複處方只算一次。

用法：python scripts/rx-prevalence.py <「樣本」分頁匯出的.csv> <窗的最後一天，如 2026-12-31> <輸出.csv>
規則、各欄的算法與限制見 docs/reference/rx-prevalence.md。只讀樣本，輸出與畫面只有彙總數字；
樣本 CSV 放在 repo 外，不 commit。只用 Python 內建模組。
"""
import csv
import json
import re
import sys
from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path

DRUGS = Path(__file__).resolve().parents[1] / 'public' / 'assets' / 'rx' / 'drugs.json'
WINDOW, WIDER = 28, 30  # 最短的給藥天數；敏感度分析的窗
PENDING_DAYS = 20  # 窗內相同的處方隔不到這麼多天又收到，列為待確認
# 名稱 → 開頭符合任一個就算：診斷用 ICD-10-CM（去掉小數點），藥品用 ATC。要看別的項目就改這裡。
DIAGNOSES = {
    '高血壓': 'I10 I11 I12 I13 I15 I16', '高血脂': 'E78', '糖尿病': 'E08 E09 E10 E11 E13',
    '缺血性心臟病': 'I20 I21 I22 I23 I24 I25', '失眠／睡眠障礙': 'G47 F51', '焦慮症': 'F40 F41', '憂鬱症': 'F32 F33 F341',
    '攝護腺肥大': 'N40', '胃食道逆流': 'K21', '慢性腎臟病': 'N18 N19', '痛風': 'M10 M1A', '青光眼': 'H40 H42',
    '心律不整': 'I47 I48 I49', '心衰竭': 'I50', '腦中風（含後遺症）': 'I60 I61 I62 I63 I64 I69', '失智症': 'F01 F02 F03 G30',
    '氣喘': 'J45', '慢性 B／C 肝': 'B18', '乳癌': 'C50',
}
DRUG_CLASSES = {
    '降血脂藥': 'C10', 'ACEI／ARB 類': 'C09', '鈣離子阻斷劑': 'C08', '乙型阻斷劑': 'C07', '抗血栓藥': 'B01', '降血糖藥': 'A10',
    '抗焦慮／安眠藥': 'N05B N05C', '抗憂鬱藥': 'N06A', '抗癲癇藥': 'N03', '胃酸／潰瘍用藥': 'A02B', '降尿酸藥': 'M04A',
    '攝護腺用藥': 'G04C', '青光眼眼藥': 'S01E', '甲狀腺用藥': 'H03', '乳癌荷爾蒙藥': 'L02BA L02BG',
}


def read(path):
    with open(DRUGS, encoding='utf-8') as file:
        atc = json.load(file)['drugs']
    rows = []
    with open(path, encoding='utf-8-sig', newline='') as file:
        for i, row in enumerate(csv.DictReader(file)):
            # 整行轉大寫再比：早期的同一張處方可能只差大小寫，「內容摘要」因此不同。
            line = row['去識別化內容'].upper()
            fields = line.split(';')
            drugs = [fields[n].strip() for n in range(14, len(fields) - 1, 5)]
            rows.append({
                'line': line,
                'time': datetime.strptime(row['收到時間'], '%Y-%m-%d %H:%M:%S'),
                'diagnoses': [re.sub(r'[^A-Z0-9]', '', code) for code in re.split(r'[#,\s]+', fields[11]) if code],
                'drugs': [atc.get(code, [''])[0] for code in drugs],
                # 「程式版本」有「同一病人」時，同一批次就是同一位病人；其他處方各算一位。
                'patient': row['批次'] if '同一病人' in row['程式版本'] else f'row{i}',
            })
    return rows


def dedupe(rows):
    """相同的處方留最早的一張；其餘依和前一次的間隔分成待確認與再領。"""
    same = defaultdict(list)
    for row in sorted(rows, key=lambda row: row['time']):
        same[row['line']].append(row)
    kept, pending, refills = [], [], []
    for group in same.values():
        kept.append(group[0])
        for before, row in zip(group, group[1:]):
            (pending if row['time'] - before['time'] < timedelta(PENDING_DAYS) else refills).append(row)
    return kept, pending, refills


def main(source, last, output):
    everything = [row for row in read(source) if row['time'].date() <= last]

    def window(days):
        return [row for row in everything if row['time'].date() > last - timedelta(days)]

    kept, pending, refills = dedupe(window(WINDOW))
    wider = dedupe(window(WIDER))[0]
    if not kept:
        sys.exit('窗內沒有處方，請確認最後一天的日期。')
    patients = defaultdict(list)
    for row in kept:
        patients[row['patient']].append(row)
    print(f'{WINDOW} 天窗：{len(window(WINDOW))} 筆，去重後 {len(kept)} 張（待確認 {len(pending)} 筆、再領 {len(refills)} 筆），併同一病人後 {len(patients)}')
    print(f'{WIDER} 天窗：{len(window(WIDER))} 筆，去重後 {len(wider)} 張；全期間：{len(everything)} 筆，去重後 {len(dedupe(everything)[0])} 張')

    table = [['類別', '項目', '碼', '張數', f'{WINDOW}天窗%', '下限%', '上限%', f'{WIDER}天窗%', '全期間加總%', '併同一病人後%']]
    for kind, field, items in (('診斷', 'diagnoses', DIAGNOSES), ('藥品', 'drugs', DRUG_CLASSES)):
        for name, codes in items.items():
            prefixes = tuple(codes.split())

            def has(row):
                return any(code.startswith(prefixes) for code in row[field])

            def count(rows):
                return sum(map(has, rows))

            n, total, extra = count(kept), len(kept), count(pending)
            shares = [
                n / total,
                n / (total + len(pending) - extra),  # 待確認裡只有不含這一項的是不同人
                (n + extra) / (total + extra),  # 待確認裡只有含這一項的是不同人
                count(wider) / len(wider),
                count(everything) / len(everything),
                sum(any(map(has, rows)) for rows in patients.values()) / len(patients),
            ]
            table.append([kind, name, codes, n] + [f'{100 * share:.1f}' for share in shares])
    with open(output, 'w', encoding='utf-8-sig', newline='') as file:
        csv.writer(file).writerows(table)


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(sys.argv[1], date.fromisoformat(sys.argv[2]), sys.argv[3])
