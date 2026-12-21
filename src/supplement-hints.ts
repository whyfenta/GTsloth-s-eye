/**
 * 保健提示: which supplements a prescription's diagnoses and drugs speak for or against. Pure functions: no DOM, no network.
 * The rules are one table for every supplement, docs/reference/supplement-hints.csv (see supplement-hints.md), published in
 * public/assets/rx/supplements.json; a new supplement is new rows, not new code. Shown under 處方警示 on the 憑單 page and never
 * printed; it never changes the cards' colour, which 處方警示 alone sets.
 */
import { ageWithin, atcHit, icdHits, isIcd, normCode, type DrugInfo, type RxFacts } from './rx-check';

/** 建議 is green, 不反對 a pale (Morandi) green, 謹慎 the yellow of a yellow warning, 避免 the red of a red one. */
export type HintLevel = '建議' | '不反對' | '謹慎' | '避免';
/** 已開立: the supplement is already on the prescription (a probiotic as 整腸劑), so the green hints are not shown. */
export type HintRowLevel = HintLevel | '已開立';
export const HINT_LEVELS: HintRowLevel[] = ['建議', '不反對', '謹慎', '避免', '已開立'];
/** The colour each level takes, as 處方警示 names its own: 綠 and 淡綠 are new, 黃 and 紅 are the warnings' own. */
export const HINT_TONE: Record<HintLevel, '綠' | '淡綠' | '黃' | '紅'> = { 建議: '綠', 不反對: '淡綠', 謹慎: '黃', 避免: '紅' };
/** The greens, which a red or yellow one hides. */
export const GREEN: HintLevel[] = ['建議', '不反對'];
/** What the badge says: one character each (pharmacist's choice, 115/12/19). */
export const HINT_BADGE: Record<HintLevel, string> = { 建議: '可', 不反對: '平', 謹慎: '慎', 避免: '避' };
/** Red over yellow over the greens: a supplement shows its highest level only. */
const RANK: Record<HintLevel, number> = { 避免: 0, 謹慎: 1, 建議: 2, 不反對: 3 };

export const HINT_COLUMNS = ['保健品', '編號', '等級', '情境', '條件類型', '條件', '提示', '依據'] as const;
/** Routes of a drug that does not act on the whole body (eye, ear, nose, skin, lozenge); 全身藥品 leaves them out. */
export const LOCAL_ROUTES = ['TOP', 'TOPI', 'EXT', 'EYE', 'OU', 'OD', 'OS', 'EAR', 'AU', 'AD', 'AS', 'NA', 'LZ', 'VAG', 'PV'];
export type HintCondition = { key: string } & (
  /** A drug on the prescription with one of these ATC prefixes and none of the excluded ones; systemic: not a local route. */
  | { kind: '藥品'; atc: string[]; not: string[]; systemic: boolean }
  /** At least min distinct ATCs of these on the prescription. */
  | { kind: '藥品數'; min: number; atc: string[] }
  | { kind: '診斷'; icd: string[] }
  /** The age band at least min and under below; a band that cannot be judged does not hold. */
  | { kind: '年齡'; min?: number; below?: number }
  /** The sex the QR gives (身分證字號); an unknown sex does not hold. */
  | { kind: '性別'; sex: 'M' | 'F' }
  /** A drug whose NHI 成分 contains this text (upper case), for a supplement that ATC alone cannot name (magnesium oxide). */
  | { kind: '成分'; keyword: string });
export interface HintRule { supplement: string; id: string; level: HintRowLevel; scene: string; conditions: HintCondition[]; note: string; basis: string }
/** One supplement's line: its highest level, and the situations (with their notes) that gave it, in the table's order. */
export interface SupplementHint { supplement: string; level: HintLevel; scenes: string[] }

const ATC = /^[A-Z](?:\d\d(?:[A-Z](?:[A-Z](?:\d\d)?)?)?)?$/;
const tokens = (value: string) => value.split(/\s+/).filter(Boolean);

/** Checks every row and turns the table into rules; an error names the row (as numbered in a spreadsheet) and the column. */
export function compileHints(rows: Record<string, string>[]): HintRule[] {
  if (!Array.isArray(rows) || !rows.length) throw new Error('supplement-hints.csv 沒有資料列。');
  const ids = new Set<string>();
  return rows.map((row, i) => {
    const fail = (column: string, why: string): never => { throw new Error(`supplement-hints.csv 第 ${i + 2} 列「${column}」：${why}`); };
    for (const column of HINT_COLUMNS) if (typeof row[column] !== 'string') fail(column, '缺少此欄。');
    if (Object.keys(row).length !== HINT_COLUMNS.length) fail(Object.keys(row).find(column => !(HINT_COLUMNS as readonly string[]).includes(column)) ?? '', '多出此欄。');
    const cell = (column: typeof HINT_COLUMNS[number]) => row[column].trim();
    const supplement = cell('保健品'), id = cell('編號'), scene = cell('情境');
    if (!supplement) fail('保健品', '不能空白。');
    if (!id) fail('編號', '不能空白。');
    if (ids.has(id)) fail('編號', `${id} 重複。`);
    ids.add(id);
    const level = cell('等級') as HintRowLevel;
    if (!HINT_LEVELS.includes(level)) fail('等級', `要是${HINT_LEVELS.join('、')}之一。`);
    if (!scene) fail('情境', '不能空白，它是畫面上提示的文字。');
    const atcs = (value: string, column: string, allowNot = false) => {
      const list = tokens(value);
      if (!list.length) fail(column, 'ATC 不能空白。');
      for (const token of list) {
        const bare = allowNot && token.startsWith('!') ? token.slice(1) : token;
        if (!ATC.test(bare)) fail(column, `「${token}」不是 ATC 前綴，寫成 J01、J01CA、J01CA04 這樣${allowNot ? '（前面加 ! 是排除）' : ''}。`);
      }
      return list;
    };
    // Several conditions must all hold: 條件類型 藥品+藥品數 with 條件 A02BC;>=2 J01CA04 J01FA09, one ;-separated part per type.
    const kinds = cell('條件類型').split('+').map(kind => kind.trim()), parts = cell('條件').split(';').map(part => part.trim());
    if (kinds.length !== parts.length) fail('條件', `條件類型有 ${kinds.length} 個，條件要用 ; 分成 ${kinds.length} 段。`);
    const conditions = kinds.map((kind, k): HintCondition => {
      const part = parts[k], key = `${kind}:${part}`;
      if (kind === '藥品' || kind === '全身藥品') {
        const list = atcs(part, '條件', true);
        const atc = list.filter(token => !token.startsWith('!')), not = list.filter(token => token.startsWith('!')).map(token => token.slice(1));
        if (!atc.length) fail('條件', '至少要有一個不加 ! 的 ATC。');
        return { key, kind: '藥品', atc, not, systemic: kind === '全身藥品' };
      }
      if (kind === '藥品數') {
        const [count = '', ...rest] = tokens(part), match = /^>=(\d+)$/.exec(count);
        if (!match || Number(match[1]) < 2) fail('條件', '藥品數寫成 >=2 J01CA04 J01FA09 這樣：先寫至少幾種（2 以上），再寫算在內的 ATC。');
        return { key, kind: '藥品數', min: Number(match![1]), atc: atcs(rest.join(' '), '條件') };
      }
      if (kind === '診斷') {
        const icd = tokens(part);
        if (!icd.length) fail('條件', '診斷不能空白。');
        for (const token of icd) if (!isIcd(token)) fail('條件', `「${token}」不是 ICD-10-CM 前綴或範圍，寫成 K59.0、J30 或 J00-J06 這樣（範圍兩端的碼長相同，前小後大）。`);
        return { key, kind: '診斷', icd };
      }
      if (kind === '年齡') {
        const match = /^(>=|<)(\d+)$/.exec(part), range = /^(\d+)-(\d+)$/.exec(part);
        if (range && Number(range[1]) < Number(range[2])) return { key, kind: '年齡', min: Number(range[1]), below: Number(range[2]) + 1 };
        if (match) return match[1] === '>=' ? { key, kind: '年齡', min: Number(match[2]) } : { key, kind: '年齡', below: Number(match[2]) };
        return fail('條件', '年齡條件寫成 >=65、<20 或 0-19（0 到 19 歲，前小後大）這樣。');
      }
      if (kind === '性別') {
        if (part === '女' || part === '男') return { key, kind: '性別', sex: part === '女' ? 'F' : 'M' };
        return fail('條件', '性別寫成 女 或 男。');
      }
      if (kind === '成分') {
        if (!/^[A-Z0-9][A-Z0-9 .()/-]*$/.test(part) || part !== part.trim()) fail('條件', '成分寫成 MAGNESIUM OXIDE 這樣：大寫英文、數字、空格與 . ( ) / -。');
        return { key, kind: '成分', keyword: part };
      }
      return fail('條件類型', '要是藥品、全身藥品、藥品數、成分、診斷、年齡、性別之一，多個用 + 連接。');
    });
    return { supplement, id, level, scene, conditions, note: cell('提示'), basis: cell('依據') };
  });
}

/** Does one rule hold for these diagnoses, drugs (with their ATC) and age band? */
function holds(rule: HintRule, dx: string[], drugs: { atc: string; route: string; ingredients: string }[], age: string, sex: string): boolean {
  return rule.conditions.every(condition => {
    switch (condition.kind) {
      case '藥品': return drugs.some(({ atc, route }) => atcHit(atc, condition.atc) && !atcHit(atc, condition.not)
        && !(condition.systemic && LOCAL_ROUTES.includes(route)));
      case '藥品數': return new Set(drugs.map(drug => drug.atc).filter(atc => atcHit(atc, condition.atc))).size >= condition.min;
      case '診斷': return icdHits(dx, condition.icd).length > 0;
      case '年齡': return ageWithin(age, condition) === true;
      case '性別': return sex === condition.sex;
      case '成分': return drugs.some(drug => drug.ingredients.toUpperCase().includes(condition.keyword));
    }
  });
}

/**
 * The supplement lines for one prescription, or one patient's prescriptions read together (every diagnosis with every drug).
 * Each supplement shows its highest level only: a red or yellow one hides its greens (可, 平). A supplement already prescribed (已開立)
 * loses its greens but keeps red and yellow. Lines come red first, then yellow, 建議, 不反對; within a level, in the table's order.
 */
export function supplementHints(parts: RxFacts[], drugs: Map<string, DrugInfo>, rules: HintRule[]): SupplementHint[] {
  const dx = parts.flatMap(part => part.dx).map(normCode);
  const listed = parts.flatMap(part => part.drugs).map(drug => {
    const info = drugs.get(drug.code.trim().toUpperCase());
    return { atc: info?.atc ?? '', ingredients: info?.ingredients ?? '', route: drug.route.trim().toUpperCase() };
  }).filter(drug => drug.atc || drug.ingredients);
  const age = parts.find(part => /^AGE\d/.test(part.age))?.age ?? parts[0]?.age ?? '';
  const sex = parts.find(part => part.sex)?.sex ?? '';
  const order: string[] = [];
  const found = new Map<string, { given: boolean; scenes: Map<HintLevel, string[]> }>();
  for (const rule of rules) {
    if (!order.includes(rule.supplement)) order.push(rule.supplement);
    if (!holds(rule, dx, listed, age, sex)) continue;
    const entry = found.get(rule.supplement) ?? { given: false, scenes: new Map() };
    found.set(rule.supplement, entry);
    if (rule.level === '已開立') { entry.given = true; continue; }
    const scene = rule.note ? `${rule.scene}（${rule.note}）` : rule.scene;
    const scenes = entry.scenes.get(rule.level) ?? [];
    if (!scenes.includes(scene)) scenes.push(scene);
    entry.scenes.set(rule.level, scenes);
  }
  const hints: SupplementHint[] = [];
  for (const supplement of order) {
    const entry = found.get(supplement);
    if (!entry) continue;
    const level = ([...entry.scenes.keys()] as HintLevel[]).filter(level => !(entry.given && GREEN.includes(level)))
      .sort((a, b) => RANK[a] - RANK[b])[0];
    if (level) hints.push({ supplement, level, scenes: entry.scenes.get(level)! });
  }
  return hints.sort((a, b) => RANK[a.level] - RANK[b.level]);
}

/**
 * One line on the card: its level (for the badge) and its text. names are the supplements the line opens with, in order and
 * joined by 、, and rest what follows them (the situations after ：, or nothing), so text is names.join('、') + rest; the card
 * reads names to give a diet's name its 飲食說明 (src/diet-notes.ts).
 */
export interface HintLine { level: HintLevel; text: string; names: string[]; rest: string }
/** The levels that share one line per level on a card, names only, their situations folded (115/12/19: 慎 joined 可 and 平). */
export const FOLDED: HintLevel[] = ['謹慎', '建議', '不反對'];
/**
 * How the lines fit on a card when several supplements have hints (115/12/19: up to 10 on one sample prescription). 避 keeps a
 * line a supplement, with the situations, since it asks the pharmacist to stop. 慎, 可 and 平 each share one line, names only;
 * their situations wait in reasons, which the card folds away.
 */
export function compactHints(hints: SupplementHint[]): { shown: HintLine[]; reasons: HintLine[] } {
  const line = (hint: SupplementHint): HintLine => {
    const rest = `：${hint.scenes.join('、')}`;
    return { level: hint.level, text: `${hint.supplement}${rest}`, names: [hint.supplement], rest };
  };
  const shown = hints.filter(hint => !FOLDED.includes(hint.level)).map(line);
  for (const level of FOLDED) {
    const names = hints.filter(hint => hint.level === level).map(hint => hint.supplement);
    if (names.length) shown.push({ level, text: names.join('、'), names, rest: '' });
  }
  return { shown, reasons: hints.filter(hint => FOLDED.includes(hint.level)).map(line) };
}
