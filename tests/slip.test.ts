import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSlip, contactKind, findProducts, licence, patientGroups, planSlip, prescriptionAhead, productIndex, samePerson, type SlipEntry, type SlipForm } from '../src/slip-model';
import { readMap, type MapEntry } from '../src/sku-map';
import { csvRows, rosterNames } from '../scripts/roster';

// Synthetic people only. 28 days × 3 from 2026/09/24 is the source slip's prescription.
const entry = (extra: Partial<SlipEntry> = {}): SlipEntry => ({ date: '2026-09-24', days: 28, count: 3, name: '測試甲', idNumber: 'A123456789', birth: '1950-07-17', hospital: '測試醫院', ...extra });
const form: SlipForm = { phone: '0900-000-000', sms: true, call: false, note: '', staff: '測試員', missing: [] };

// Inside the second window: the slip shows the third visit, matching the source slip (有效 12/16, 11/09～11/18 x1).
let plan = planSlip([entry()], '2026-10-15');
assert.equal(plan.validUntil, '2026-12-16');
assert.deepEqual(plan.third, { start: '2026-11-09', end: '2026-11-18', prescriptions: 1 });
assert.equal(plan.second, undefined);
// 10/24 is past the second window: inferred as handed in early for visit 3 unless visit 2 is chosen (late, corrected).
plan = planSlip([entry()], '2026-10-24');
assert.deepEqual(plan.third, { start: '2026-11-09', end: '2026-11-18', prescriptions: 1 });
assert.match(plan.notes[0], /第 1 張：.*提前交付處方預處理/);
plan = planSlip([entry({ visit: 2 })], '2026-10-24');
assert.deepEqual(plan.third, { start: '2026-11-11', end: '2026-11-20', prescriptions: 1 });
assert.deepEqual(plan.notes, []);
// First visit of three: both rows come from the original schedule.
plan = planSlip([entry()], '2026-09-24');
assert.deepEqual([plan.second, plan.third], [{ start: '2026-10-12', end: '2026-10-21', prescriptions: 1 }, { start: '2026-11-09', end: '2026-11-18', prescriptions: 1 }]);
// Late first visit: the third window waits for the corrected second pickup.
plan = planSlip([entry({ visit: 1 })], '2026-10-01');
assert.deepEqual(plan.second, { start: '2026-10-19', end: '2026-10-28', prescriptions: 1 });
assert.equal(plan.third, undefined);
assert.match(plan.notes[0], /第 3 次區間須待第 2 次領藥後再算/);
// Two departments at the same stage: the shared window and x2.
plan = planSlip([entry(), entry({ date: '2026-09-26' })], '2026-10-15');
assert.deepEqual(plan.third, { start: '2026-11-11', end: '2026-11-18', prescriptions: 2 });
// Different stages go by trip: the next trip on the second row, the one after on the third.
plan = planSlip([entry(), entry({ date: '2026-10-15', visit: 1 })], '2026-10-15');
assert.deepEqual(plan.second, { start: '2026-11-09', end: '2026-11-11', prescriptions: 2 });
assert.deepEqual(plan.third, { start: '2026-11-30', end: '2026-12-09', prescriptions: 1 });
assert.equal(plan.validUntil, '2026-12-16'); // The earliest expiry wins.
// Mixed next visits 2 and 3 in one trip use the second row.
plan = planSlip([entry(), entry({ date: '2026-10-15', count: 2, visit: 1 })], '2026-10-15');
assert.deepEqual([plan.second, plan.third], [{ start: '2026-11-09', end: '2026-11-11', prescriptions: 2 }, undefined]);
// No shared day: printing is blocked with every window listed.
assert.throws(() => planSlip([entry(), entry({ date: '2026-10-05' })], '2026-10-15'), /下次找不到共同可領藥日（第 1 張 11\/9～11\/18、第 2 張 10\/23～11\/1）/);
// Last visit: no rows, a return reminder, and no x count.
plan = planSlip([entry({ count: 2 })], '2026-10-15');
assert.deepEqual([plan.second, plan.third], [undefined, undefined]);
assert.match(plan.notes[0], /已無下次領藥/);
// A late last visit only has a return window (the calculator's corrected 下次回診區間): never a pickup row.
for (const [extra, today] of [[{ count: 2 }, '2026-10-24'], [{ visit: 3 }, '2026-11-20']] as const) {
  plan = planSlip([entry(extra)], today);
  assert.deepEqual([plan.second, plan.third], [undefined, undefined]);
  assert.match(plan.notes[0], /已無下次領藥/);
}
plan = planSlip([entry({ count: 2 }), entry()], '2026-10-15');
assert.deepEqual(plan.third, { start: '2026-11-09', end: '2026-11-18', prescriptions: 1 });
assert.throws(() => planSlip([entry({ count: undefined })], '2026-10-15'), /第 1 張請選擇可調劑次數/);
assert.throws(() => planSlip([entry()], '2026-12-20'), /第 1 張：處方已於115\/12\/17失效/);
assert.throws(() => planSlip([], '2026-10-15'), /請先掃描處方 QR/);
assert.equal(prescriptionAhead(entry(), '2026-10-15').visit, 2);

// Family members: every name; IDs and birthdays only for the store copy.
let slip = buildSlip([entry(), entry({ name: '測試乙', idNumber: 'B223456789', birth: '' }), entry({ hospital: '另一醫院' })], form, '2026-10-15');
assert.equal(slip.names, '測試甲、測試乙');
assert.equal(slip.hospitals, '測試醫院、另一醫院');
assert.equal(slip.footer, 'A123456789.19500717　B223456789');
assert.equal(slip.openDate, '2026-10-15');
assert.deepEqual(slip.third, { start: '2026-11-09', end: '2026-11-18', prescriptions: 3 });
slip = buildSlip([entry({ idNumber: '' })], form, '2026-10-15');
assert.equal(slip.footer, '');
// A hospital that masks part of the ID number and birth date: the store copy prints them as the QR gives them.
assert.equal(buildSlip([entry({ idNumber: 'A128***212', birth: '1978-**-17' })], form, '2026-10-15').footer, 'A128***212.1978**17');
assert.throws(() => buildSlip([entry(), entry({ hospital: ' ' })], form, '2026-10-15'), /第 2 張請填寫醫院名稱/);
const item = { code: 'TESTCODE01', name: '', quantity: '28', note: '' };
assert.throws(() => buildSlip([entry()], { ...form, missing: Array(5).fill(item) }, '2026-10-15'), /最多 4 列/);
console.log('pickup slip trips, shared windows, rows and people passed');

// Dates agreed with the patient replace a calculated window (third 11/09～11/18, 有效 12/16) and are noted on screen.
const agreedSlip = (third: { start: string; end: string }) => buildSlip([entry()], { ...form, trips: { third } }, '2026-10-15');
slip = agreedSlip({ start: '2026-11-12', end: '2026-11-14' });
assert.deepEqual(slip.third, { start: '2026-11-12', end: '2026-11-14', prescriptions: 1 });
assert.deepEqual(slip.notes, ['第三次預計領藥日依約定改為 11/12～11/14（計算區間 11/9～11/18）。']);
assert.match(agreedSlip({ start: '2026-11-20', end: '2026-11-22' }).notes[0], /超出計算區間，請確認符合領藥規定/);
assert.deepEqual(agreedSlip({ start: '2026-11-09', end: '2026-11-18' }).notes, [], 'the calculated window itself is not an agreement');
assert.throws(() => agreedSlip({ start: '2026-11-14', end: '2026-11-12' }), /第三次預計領藥日的起日不能晚於訖日/);
assert.throws(() => agreedSlip({ start: '2026-12-10', end: '2026-12-17' }), /不能晚於領藥最終有效時間 2026\/12\/16/);
assert.throws(() => agreedSlip({ start: '2026-10-14', end: '2026-11-12' }), /不能早於今天/);
slip = buildSlip([entry()], { ...form, trips: { second: { start: '2026-11-01', end: '2026-11-02' } } }, '2026-10-15');
assert.equal(slip.second, undefined, 'a row the plan does not have stays blank');
console.log('pickup slip agreed dates passed');

// 尚差藥品 from the map (synthetic 六碼): one 健保碼 can have several packs, listed by 六碼; the name drops the package spec
// so it fits the slip, full keeps it to tell the packs apart; 無健保碼 rows map from nothing.
const mapped = (sku: string, code: string, key: string): MapEntry => ({ sku, code, key, verdict: code ? '自動明確' : '無健保碼', date: '2026-10-25', source: '測試' });
const index = productIndex([mapped('900002', 'AB41606100', '1000粒/瓶SINZAC信樂膠囊20MG'), mapped('900001', 'AB41606100', '1000粒/盒(10粒/排)SINZAC信樂膠囊20MG'),
  mapped('900003', 'AC47341100', '100粒/盒(10粒/排)MELSTATIN美脂利錠20MG'), mapped('900004', '', '4粒/盒VIAGRA威而鋼膜衣錠100MG')]);
assert.deepEqual(index.get('AC47341100'), [{ sku: '900003', name: 'MELSTATIN美脂利錠20MG', full: '100粒/盒(10粒/排)MELSTATIN美脂利錠20MG' }]);
assert.deepEqual(index.get('AB41606100')!.map(({ sku, name }) => `${sku} ${name}`), ['900001 SINZAC信樂膠囊20MG', '900002 SINZAC信樂膠囊20MG']);
assert.equal(index.size, 2);
// A replaced 六碼 (改用六碼) keeps its older 健保碼 for prescribers that still use it; a scan of that code shows the 六碼
// dispensed instead and its newer 健保碼.
const replaced = productIndex([{ ...mapped('900005', 'AC481911G0', 'THYROID-S活甲錠0.1MG(排)'), replacedBy: '900006' }, mapped('900006', 'AC48191100', '1000粒/瓶THYROID-S活甲錠100UG')]);
assert.deepEqual(replaced.get('AC481911G0'), [{ sku: '900006', name: 'THYROID-S活甲錠100UG', full: '1000粒/瓶THYROID-S活甲錠100UG', replaced: { sku: '900005', code: 'AC48191100' } }]);
assert.deepEqual(replaced.get('AC48191100')!.map(product => product.sku), ['900006']);
assert.deepEqual(productIndex([{ ...mapped('900007', 'AC48191100', '100粒/盒THYROID-S活甲錠100UG'), replacedBy: '900006' }, mapped('900006', 'AC48191100', '1000粒/瓶THYROID-S活甲錠100UG')]).get('AC48191100'),
  [{ sku: '900006', name: 'THYROID-S活甲錠100UG', full: '1000粒/瓶THYROID-S活甲錠100UG' }], 'a replacement sharing the 健保碼 lists only the 六碼 dispensed');
// A prescription may carry another pack code of the drug than the map's (the store's pack): with no row of its own, the
// 健保碼 takes the products of the same 藥證 (1st and 3rd–8th characters) whose own code has the same ATC and strengths in the
// drug list, marked with the map's own code; a row of its own wins, and nothing falls back before the drug list is loaded.
assert.equal(licence('AC40399100'), licence('AC403991G0'));
assert.equal(licence('A040399100'), licence('AC403991G0'));
assert.notEqual(licence('AC40399100'), licence('AC40399200'));
assert.equal(licence('NAN02A1000ZZ'), undefined);
const packs = productIndex([mapped('900011', 'AC403991G0', '500粒/盒(10粒/排)FORFLOW福流持續釋放錠400MG'),
  mapped('900013', 'AC32053100', '1000粒/瓶PENTAL庇泰祿糖衣錠100MG'), mapped('900012', 'AC320531G0', '1000粒/盒(10粒/排)PENTAL庇泰祿糖衣錠100MG'),
  mapped('900014', 'KC00953238', 'ARANESP雅乃血注射劑120MCG'), mapped('900015', 'BB20162100', 'CARBIDOPA 25MG')]);
const drug = (atc: string, ingredients: string) => ({ atc, ingredients });
const drugs = new Map([['AC40399100', drug('C04AD03', 'PENTOXIFYLLINE 400 MG')], ['AC403991G0', drug('C04AD03', 'PENTOXIFYLLINE 400 MG')],
  ['AC320531GA', drug('C04AD03', 'PENTOXIFYLLINE 100 MG')], ['AC32053100', drug('C04AD03', 'PENTOXIFYLLINE 100 MG')],
  ['AC320531G0', drug('C04AD03', 'PENTOXIFYLLINE (AS BASE) 100 MG')],
  ['KC00953238', drug('B03XA02', 'DARBEPOETIN ALFA 120 MCG/ML')], ['KC00953221', drug('B03XA02', 'DARBEPOETIN ALFA 80 MCG/ML')],
  ['BB20162100', drug('N04BA02', 'CARBIDOPA 25 MG')], ['BB201621G0', drug('N04BA02', 'CARBIDOPA 25 MG+LEVODOPA 250 MG')]]);
assert.deepEqual(findProducts(packs, 'ac40399100 ', drugs), [{ sku: '900011', name: 'FORFLOW福流持續釋放錠400MG', full: '500粒/盒(10粒/排)FORFLOW福流持續釋放錠400MG', pack: 'AC403991G0' }]);
assert.deepEqual(findProducts(packs, 'AC40399100'), [], 'no fallback before the drug list is loaded');
assert.deepEqual(findProducts(packs, 'AC320531GA', drugs).map(({ sku, pack }) => `${sku} ${pack}`), ['900012 AC320531G0', '900013 AC32053100']);
assert.deepEqual(findProducts(packs, 'AC32053100', drugs).map(({ sku, pack }) => `${sku} ${pack ?? ''}`), ['900013 '], 'a code with its own row keeps only that row');
assert.deepEqual(findProducts(packs, 'KC00953221', drugs), [], 'another strength of one 藥證 stays apart');
assert.deepEqual(findProducts(packs, 'BB201621G0', drugs), [], 'a combination under the same 藥證 stays apart');
assert.deepEqual(findProducts(packs, 'AC50142100', drugs), []);
assert.deepEqual(findProducts(packs, 'NAN02A1000ZZ', drugs), []);
assert.deepEqual(findProducts(index, 'AB41606100', drugs), index.get('AB41606100'));
// The slip reads the map file as the scripts do: spreadsheet damage put back, a broken file rejected.
const sheet = '六碼,健保藥品代號,對接品名,判定,判定日期,來源\n';
assert.deepEqual(productIndex(readMap(sheet + '9001,ac47341100,"100粒/盒(10粒/排)MELSTATIN美脂利錠20MG",自動明確,2026/10/25,測試\n').values()).get('AC47341100'),
  [{ sku: '009001', name: 'MELSTATIN美脂利錠20MG', full: '100粒/盒(10粒/排)MELSTATIN美脂利錠20MG' }]);
assert.throws(() => readMap('醫事機構代碼,醫事機構名稱\n'), /對照檔欄位應為/);
// The published lookup holds 健保碼 → [六碼, 對接品名, 改用六碼?] only: no 判定, dates or 來源 (store names) from the private map.
const published = JSON.parse(readFileSync('public/assets/nhi/products.json', 'utf8')) as { count: number; products: Record<string, string[][]> };
const rows = Object.entries(published.products);
assert.ok(rows.length > 1000 && rows.every(([code, list]) => /^[A-Z0-9]{10}$/.test(code) && list.length > 0
  && list.every(row => (row.length === 2 || row.length === 3 && /^\d{6}$/.test(row[2])) && /^\d{6}$/.test(row[0]) && row[1].trim() !== '') && list.every((row, i) => !i || list[i - 1][0] < row[0])));
assert.equal(rows.reduce((sum, [, list]) => sum + list.length, 0), published.count);
assert.deepEqual(Object.keys(published).sort(), ['count', 'dataDate', 'products', 'source', 'sourceSha256']);
console.log('pickup slip products from the map passed');

// Roster CSV: quoted fields, restored leading zeros, unrecoverable spreadsheet codes skipped, other kinds ignored.
assert.deepEqual(csvRows('a,"b,""c"""\r\n\r\n"d\ne",f\n'), [['a', 'b,"c"'], ['d\ne', 'f']]);
const roster = rosterNames('﻿醫事機構代碼,醫事機構名稱,醫事機構種類\n101090517,"測試醫院,總院",A\n350102A009,測試診所,A\n3.50E+12,壞代碼診所,A\n5901010012,測試藥局,B\n');
assert.deepEqual(roster.names, { '0101090517': '測試醫院,總院', '350102A009': '測試診所' });
assert.deepEqual(roster.skipped, ['3.50E+12 壞代碼診所']);
assert.throws(() => rosterNames('代碼,名稱\n1,2\n'), /名冊缺少欄位：醫事機構代碼/);
console.log('institution roster conversion passed');

// 聯絡人與電話: a Taiwan mobile number anywhere in the field defaults to 簡訊發送, any other number to 電話通知 (synthetic numbers).
for (const value of ['0900000000', '0900-000-000', '0900 000 000', '0900.000.000', '媽媽 0900-000-000', '+886 900 000 000', '+886-9-0000-0000', '886900000000',
  '+886 (0)900 000 000', '０９００－０００－０００', '02-0000-0000／0900000000', '0900000000 02-0000-0000'])
  assert.equal(contactKind(value), 'mobile', value);
for (const value of ['02-0000-0000', '(02)0000-0000', '049-0000000', '089-000000', '0900-000-00', '0900-000-0000', '10900000000', '0800-090-000', '王媽媽 0'])
  assert.equal(contactKind(value), 'phone', value);
for (const value of ['', '  ', '王媽媽']) assert.equal(contactKind(value), '', value);
console.log('contact kind passed');

// 處方警示 checks one patient's prescriptions together: the same ID number, or without one the same name and birth date (synthetic people).
const person = (idNumber: string, name = '測試甲', birth = '1950-07-17') => ({ idNumber, name, birth });
assert.equal(samePerson(person('A123456789'), person('a123456789 ', '測試 甲')), true, 'case and spaces');
assert.equal(samePerson(person('A123456789'), person('A123456789', '測試乙', '1960-01-01')), true, 'the ID number decides');
assert.equal(samePerson(person('A123456789'), person('B234567890')), false, 'a namesake with the same birthday is someone else');
assert.equal(samePerson(person(''), person('A123456789')), true, 'no ID number on one: the name and birth date');
assert.equal(samePerson(person(''), person('', '測試甲', '1950-07-18')), false);
assert.equal(samePerson(person('', '測試甲', ''), person('', '測試甲', '')), false, 'a name alone is not enough');
assert.equal(samePerson(person('', ''), person('', '')), false);
// A masked ID number matches on the characters it shows, and only with the same name: the hidden digits could differ.
assert.equal(samePerson(person('A128***212'), person('A128***212')), true, 'masked, same name');
assert.equal(samePerson(person('A128***212'), person('A128456212')), true, 'masked and full, same name');
assert.equal(samePerson(person('A128***212'), person('A128***212', '測試乙')), false, 'masked, another name');
assert.equal(samePerson(person('A128***212'), person('A128***213')), false, 'a shown digit differs');
assert.equal(samePerson(person('A128***212'), person('A128**212')), false, 'another length');
// Three departments for one patient with a family member scanned between them; a card joins a group only if it matches all of it.
assert.deepEqual(patientGroups([person('A123456789'), person('B234567890', '測試乙'), person('A123456789'), person('', '測試甲'), person('C123456789')]),
  [[0, 2, 3], [1], [4]]);
assert.deepEqual(patientGroups([person('A123456789'), person(''), person('C123456789')]), [[0, 1], [2]], 'C… is not A… although both match the card without one');
assert.deepEqual(patientGroups([]), []);
console.log('same patient groups passed');
