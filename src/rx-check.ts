/**
 * 處方警示: is each drug on a prescription explained by this visit's diagnoses (ICD-10-CM)? Pure functions: no DOM, no network.
 * The rules are the draft tables in docs/reference/rx-rules/, awaiting a pharmacist's review. The logic is the prototype
 * check_rules.py's, which tests/rx-check-samples.test.ts compares drug by drug against local samples.
 */
import { csvRows } from './csv';

export type Level = '紅' | '黃' | '灰';
/** An explained drug: by a diagnosis, by another drug on the prescription, by the department, or as a low-risk drug. */
export type Layer = '適應症' | '同處方' | '科別常用' | '低風險';
/** M or F from the ID number's second digit; '' when it is not 1 or 2 (other ID formats) or there is no ID. */
export type Sex = 'M' | 'F' | '';
/**
 * What the check reads from a QR: diagnoses upper-cased without dots, the 2-character 就醫科別 or '', the age band and sex, the
 * 給藥日份 and each drug's code, frequency, route and 總量 (days and total only for a 日量 condition). Page memory only.
 */
export interface RxFacts { dx: string[]; dept: string; age: string; sex: Sex; days?: string; drugs: { code: string; frequency: string; route: string; total?: string }[] }
export interface DrugInfo { atc: string; ingredients: string }
/**
 * fold: a label shown in place of the text, which the page keeps folded behind it until opened (孕哺確認, 不符健保; see CATEGORIES).
 * The text is the same either way, so samples and the review page read it as before.
 */
export interface Note { level: Level; text: string; fold?: string }
/** The 孕哺 cautions (docs/reference/rx-rules.md「懷孕與哺乳」) start their message with one of these: 懷孕 red, the others yellow. */
export const PREGNANCY_PREFIX = /^(懷孕停藥|懷孕|哺乳)：/;
export const PREGNANCY_LEVEL: Record<string, Level> = { 懷孕: '紅', 懷孕停藥: '黃', 哺乳: '黃' };
export const PREGNANCY_FOLD = '孕哺確認';
/** The 健保 cautions (rx-rules.md「健保給付規定」) start their message with this. */
export const NHI_PREFIX = /^健保給付：/;
export const NHI_FOLD = '不符健保';
/**
 * 類別 (rx-rules.md「類別」): every caution belongs to one family, with an agreement compileRules holds it to. 臨床 is reviewed
 * by the team and shown as written; 孕哺 (women aged 10-49) and 健保 (給付規定) are closed by a standard and folded on the page.
 */
export type Category = '臨床' | '孕哺' | '健保';
export const CATEGORIES: Record<Category, { fold?: string }> = { 臨床: {}, 孕哺: { fold: PREGNANCY_FOLD }, 健保: { fold: NHI_FOLD } };
/** What a 臨床 caution is about, read from its conditions (rx-rules.md「類別」): never written down, so it cannot disagree with them. */
export type Kind = '疾病' | '併用' | '重複' | '老人' | '腎功能' | '缺漏';
export const KINDS: Kind[] = ['疾病', '併用', '重複', '老人', '腎功能', '缺漏'];
/**
 * A drug's verdict and one-line reason, then the cautions it triggers. info is missing for a code outside the NHI drug list.
 * part: the prescription it is on, when one patient's prescriptions are checked together (0 for a single prescription).
 */
export interface DrugCheck { code: string; frequency: string; route: string; part: number; info?: DrugInfo; verdict: Layer | Level; reason: string; notes: Note[] }
/** notes: the prescription's own, a missing diagnosis first and repeated ingredients last. */
export interface RxCheck { drugs: DrugCheck[]; notes: Note[] }
/**
 * How a reason names diagnoses and other drugs: the prototype prints bare codes joined by spaces; the page adds names. atc gets
 * the other drug's ATC and its 健保碼. part names one prescription of a combined check (第 2 張), set before a diagnosis or drug
 * that comes from another prescription than the drug's own.
 */
export interface Labels { dx: (code: string) => string; atc: (atc: string, code: string) => string; join: string; part?: (index: number) => string }

/** 健保就醫科別 (TW Core IG, 健保署譯碼簿 2022/8/2): the codes the prototype names. */
export const DEPARTMENTS: Record<string, string> = { '00': '不分科', '01': '家醫科', '02': '內科', '03': '外科', '04': '兒科', '05': '婦產科',
  '06': '骨科', '07': '神經外科', '08': '泌尿科', '09': '耳鼻喉科', '10': '眼科', '11': '皮膚科', '12': '神經科', '13': '精神科', '14': '復健科',
  '15': '整形外科', '22': '急診醫學科', '2B': '洗腎科', AA: '消化內科', AB: '心臟血管內科', AC: '胸腔內科', AD: '腎臟內科', AE: '風濕免疫科',
  AF: '血液腫瘤科', AG: '內分泌科', AH: '感染科', AK: '老人醫學科', BB: '心臟血管外科' };

export const RULE_FILES = ['indications', 'co-drugs', 'cautions', 'specialty', 'drug-classes', 'settings'] as const;
export type RuleFile = typeof RULE_FILES[number];
/** Each CSV as rows keyed by its header, as published in public/assets/rx/rules.json. */
export type RuleTables = Record<RuleFile, Record<string, string>[]>;
const COLUMNS: Record<RuleFile, string[]> = {
  indications: ['ATC', '藥理類別', '可解釋的ICD-10', '依據', '備註'],
  'co-drugs': ['ATC', '可由同處方的ATC解釋', '依據', '備註'],
  cautions: ['編號', '類別', 'ATC', '成分關鍵字', '條件類型', '條件', '等級', '提示', '依據'],
  specialty: ['科別代碼', '科別', '該科常開的ATC'],
  'drug-classes': ['ATC', '類型', '說明'],
  settings: ['設定', '值', '可選的值', '說明'],
};
interface Indication { atc: string[]; dx: string[]; basis: string }
interface CoDrug { atc: string[]; partners: string[]; basis: string; note: string }
/** One condition of a caution; key is its type and written value, to tell when one caution has all of another's conditions. */
export type Condition = { key: string } & ({ kind: '診斷'; icd: string[] }
  /** Holds when the age band is at least min and under below; one of them for >=65 or <50, both for a range such as 10-49. */
  | { kind: '年齡'; min?: number; below?: number } | { kind: '性別'; sex: 'M' | 'F' }
  | { kind: '同處方'; partners: { atc: string; frequency: string }[] }
  /** Holds when no other drug on the prescription is one of these: an ATC prefix, or an exact 健保碼 (a 特材 has no ATC). */
  | { kind: '未同處方'; partners: { atc: string; code: string }[] }
  /** Holds when at least min distinct drugs (this one included) have one of these ATCs; only the first of them carries the note. */
  | { kind: '同類數'; min: number; atc: string[] }
  /** Holds when kidney function is below this eGFR (mL/min/1.73 m²): from the CKD stage diagnosed, else a rough age and sex estimate. */
  | { kind: '腎功能'; below: number }
  /** Holds when none of these diagnoses is there (a drug the 健保給付規定 limits to some diagnoses). */
  | { kind: '未診斷'; icd: string[] }
  /** Holds when the drug's own prescription is from a known department other than these; an unknown department cannot be judged. */
  | { kind: '科別外'; departments: string[] }
  /** Holds when the drug's own 總量 (every line of its code on its prescription) over the 給藥日份 is more than this many a day. */
  | { kind: '日量'; above: number }
  /** Holds when what the caution names on the drug's own prescription comes to more than this many mg a day (dailyMg); first drug only. */
  | { kind: '日劑量'; above: number });
export interface Caution { id: string; category: Category; atc: string[]; keyword: string; conditions: Condition[]; level: Level; message: string }
export interface Rules { indications: Indication[]; coDrugs: CoDrug[]; cautions: Caution[]; specialty: Map<string, string[]>; lowRisk: string[]; highAlert: string[];
  /** settings.csv: the level of a repeated ingredient, and whether the department layer explains a drug. */
  repeated: Level; byDepartment: boolean }

const LEVELS: Level[] = ['紅', '黃', '灰'];
/** Indications are tried label first, then guidelines, then common practice; another basis comes last. */
export const BASIS_RANK: Record<string, number> = { 仿單: 0, 指引: 1, 常見: 2, 常見仿單外: 3 };
const ATC = /^[A-Z](?:\d\d(?:[A-Z](?:[A-Z](?:\d\d)?)?)?)?$/;
const ICD = /^[A-Z]\d[0-9A-Z](?:\.?[0-9A-Z]{1,4})?$/;

export const normCode = (code: string) => code.replaceAll('.', '').trim().toUpperCase();
/** A rule's diagnosis: a prefix, or a range whose ends have the same length, low end first. */
export function isIcd(token: string): boolean {
  const ends = token.split('-');
  if (ends.length > 2 || !ends.every(end => ICD.test(end))) return false;
  const [low, high = low] = ends.map(normCode);
  return low.length === high.length && low <= high;
}
const tokens = (value: string) => value.split(/\s+/).filter(Boolean);
export const atcHit = (atc: string, prefixes: string[]) => prefixes.some(prefix => atc.startsWith(prefix));
/** A token is a prefix (E11, N18.4) or a range (I10-I16) whose ends are compared at the low end's length. */
function icdHit(code: string, token: string): boolean {
  if (!token.includes('-')) return code.startsWith(normCode(token));
  const [low, high] = token.split('-').map(normCode);
  const part = code.slice(0, low.length);
  return low <= part && part <= high;
}
export const icdHits = (dx: string[], spec: string[]) => dx.filter(code => spec.some(token => icdHit(code, token)));
/** true or false; undefined when the band straddles n or there is no band. */
export function ageAtLeast(band: string, n: number): boolean | undefined {
  const match = /^AGE(\d+)(?:-(\d+)|\+)$/.exec(band);
  if (!match) return undefined;
  const low = Number(match[1]), high = match[2] ? Number(match[2]) : 200;
  return low >= n ? true : high < n ? false : undefined;
}
/** The band at least min and under below (either may be missing): false as soon as one bound fails, undefined when a bound cannot be judged. */
export function ageWithin(band: string, { min, below }: { min?: number; below?: number }): boolean | undefined {
  const young = min === undefined ? false : ageAtLeast(band, min) === undefined ? undefined : !ageAtLeast(band, min);
  const old = below === undefined ? false : ageAtLeast(band, below);
  if (young === true || old === true) return false;
  return young === undefined || old === undefined ? undefined : true;
}

/**
 * 特材 the check knows by 健保碼: not in the NHI drug list, so they never explain or clash with a drug or a diagnosis, but a rule can
 * ask for one (未同處方). Every size of insulin pen needle is claimed under the one code.
 */
export const SUPPLIES: Record<string, string> = { NAN02A1000ZZ: '胰島素注射針頭' };

/**
 * eGFR ranges (mL/min/1.73 m²) of the ICD-10-CM codes that give a CKD stage: N18.1–N18.6, Z99.2 dialysis, and hypertensive CKD
 * with stage 5 or end stage (I12.0, I13.11, I13.2), which count as N18.5.
 */
const KIDNEY: [string, number, number][] = [['N181', 90, 999], ['N182', 60, 90], ['N1830', 30, 60], ['N1831', 45, 60], ['N1832', 30, 45],
  ['N183', 30, 60], ['N184', 15, 30], ['N185', 0, 15], ['N186', 0, 15], ['Z992', 0, 15], ['I120', 0, 15], ['I1311', 0, 15], ['I132', 0, 15]];
/** eGFR 0–89, the range of CKD of no stated stage (N18.9). */
const UNSTAGED = { low: 0, high: 90 };
/**
 * CKD with no stage, taken as N18.9: N18.9 itself, and CKD from another disease whose code does not give the stage (hypertensive
 * I12.9, I13.0, I13.10; diabetic E08–E13 .22; pre-existing hypertensive in pregnancy O10.2, O10.3). A stage diagnosed beside it decides.
 */
const NO_STAGE = ['N189', 'I129', 'I130', 'I1310', 'E0822', 'E0922', 'E1022', 'E1122', 'E1322', 'O102', 'O103'];
/** Acute (N17) and unspecified (N19) kidney failure, also taken as N18.9; the kidneys may be worse than a stage beside it says, so the stage decides only when it holds. */
const FAILURE = ['N17', 'N19'];
/** The worst CKD stage diagnosed, as the code and its eGFR range; else CKD with no stage (eGFR 0–89); undefined when there is neither. */
export function kidneyStage(dx: string[]): { code: string; low: number; high: number } | undefined {
  let worst: { code: string; low: number; high: number } | undefined;
  for (const code of dx) {
    const stage = KIDNEY.find(([prefix]) => code.startsWith(prefix));
    if (stage && (!worst || stage[2] < worst.high || (stage[2] === worst.high && stage[1] < worst.low))) worst = { code, low: stage[1], high: stage[2] };
  }
  const unstaged = dx.find(code => NO_STAGE.some(prefix => code.startsWith(prefix)));
  return worst ?? (unstaged ? { code: unstaged, ...UNSTAGED } : undefined);
}
/**
 * A rough eGFR from the age band and sex alone: CKD-EPI 2021 with serum creatinine at the equation's reference (0.7 mg/dL for
 * women, 0.9 for men), so 142 × 0.9938^age (× 1.012 for women), at the band's oldest age (95 for 90+); a man's when the sex is
 * unknown, which is lower. It is what age alone predicts for a normal creatinine, never a measurement: at 95 it is still about 78,
 * so it never reaches the thresholds the cautions use. undefined under 18 or without a band.
 */
export function roughEgfr(band: string, sex: Sex): number | undefined {
  const match = /^AGE(\d+)(?:-(\d+)|\+)$/.exec(band);
  if (!match || Number(match[1]) < 18) return undefined;
  const age = match[2] ? Number(match[2]) : Number(match[1]) + 5;
  return Math.round(142 * 0.9938 ** age * (sex === 'F' ? 1.012 : 1));
}
/**
 * Kidney function below this eGFR: a stage's range decides, or cannot (undefined, with why); acute or unspecified kidney failure
 * cannot unless a stage already holds; without either, the rough estimate can only raise a question.
 */
export function kidneyBelow(dx: string[], band: string, sex: Sex, below: number): { hit: boolean | undefined; code?: string; range?: string; why?: string } {
  const staged = kidneyStage(dx);
  const failure = dx.find(code => FAILURE.some(prefix => code.startsWith(prefix)));
  const stage = staged && staged.high <= below ? staged : failure ? { code: failure, ...UNSTAGED } : staged;
  if (stage) {
    const range = stage.high >= 999 ? `≥${stage.low}` : `${stage.low}–${stage.high - 1}`;
    if (stage.high <= below) return { hit: true, code: stage.code, range };
    if (stage.low >= below) return { hit: false };
    return { hit: undefined, code: stage.code, range, why: `腎功能無法判斷：${stage.code}（eGFR ${range}）不能確定是否 <${below}，請確認 eGFR` };
  }
  const estimate = roughEgfr(band, sex);
  if (estimate === undefined || estimate >= below) return { hit: false };
  return { hit: undefined, why: `依年齡性別粗估 eGFR 約 ${estimate}（假設肌酸酐正常），可能 <${below}，請確認腎功能` };
}

// Python's \b and \d are Unicode-aware; these keep the same word boundaries for the prototype's expressions.
const W = '[\\p{L}\\p{N}_]';
const B = `(?:(?<=${W})(?!${W})|(?<!${W})(?=${W}))`;
const STRENGTH = new RegExp(`\\s+[\\p{Nd}.]+\\s*(?:MG|MCG|G|ML|IU|U|%)${B}`, 'u');
const SALT = new RegExp(`${B}(?:HCL|HYDROCHLORIDE|SODIUM|CALCIUM|POTASSIUM|MAGNESIUM|BESYLATE|MALEATE|MESYLATE|TARTRATE|SUCCINATE|FUMARATE|CITRATE|SULFATE|ACETATE|BROMIDE|PHOSPHATE|(?:DI|MONO|HEMI)?HYDRATE)${B}`, 'gu');
/** Ingredient names without strength, brackets or salt: INSULIN GLARGINE and INSULIN ASPART stay two ingredients. */
export function ingredientBases(text: string): string[] {
  return text.toUpperCase().split('+').flatMap(part => {
    const end = part.search(STRENGTH);
    const name = (end < 0 ? part : part.slice(0, end)).replace(/[(（][^)）]*[)）]/g, '').replace(SALT, '');
    const base = name.split(/\s+/).filter(Boolean).join(' ');
    return base ? [base] : [];
  });
}

/**
 * How a caution breaks the agreement of its 類別, as the column to blame and why; undefined when it keeps it. 孕哺: a message
 * starting 懷孕／懷孕停藥／哺乳：, conditions 性別+年齡 女;10-49 and 懷孕 red, the others yellow. 健保: 健保給付： and yellow.
 * 臨床: neither start, so a caution is never folded or closed as one of the other families by its wording alone.
 */
function agreementProblem(caution: Caution): { column: string; why: string } | undefined {
  const pregnancy = PREGNANCY_PREFIX.exec(caution.message)?.[1], nhi = NHI_PREFIX.test(caution.message);
  if (caution.category === '臨床') {
    if (pregnancy) return { column: '類別', why: `提示以「${pregnancy}：」開頭的規則屬於孕哺類。` };
    if (nhi) return { column: '類別', why: '提示以「健保給付：」開頭的規則屬於健保類。' };
  } else if (caution.category === '孕哺') {
    if (!pregnancy) return { column: '提示', why: '孕哺類的提示要以「懷孕：」「懷孕停藥：」或「哺乳：」開頭。' };
    if (caution.conditions.map(condition => condition.key).sort().join(' ') !== '年齡:10-49 性別:女') return { column: '條件', why: '孕哺類的條件要是 性別+年齡、女;10-49。' };
    if (caution.level !== PREGNANCY_LEVEL[pregnancy]) return { column: '等級', why: `孕哺類「${pregnancy}：」開頭的規則要是${PREGNANCY_LEVEL[pregnancy]}色。` };
  } else {
    if (!nhi) return { column: '提示', why: '健保類的提示要以「健保給付：」開頭。' };
    if (caution.level !== '黃') return { column: '等級', why: '健保類一律黃色。' };
  }
}
/**
 * A 臨床 caution's kinds, from its conditions: 診斷 疾病; 同處方 併用, or 重複 when the other drug has the drug's own ATCs (two
 * NSAIDs); 同類數 重複; an age of 60 or more 老人; 腎功能 腎功能; 未同處方 缺漏. The other families have none.
 */
export function cautionKinds(caution: Caution): Kind[] {
  if (caution.category !== '臨床') return [];
  const kinds = new Set<Kind>(), own = [...caution.atc].sort().join(' ');
  for (const condition of caution.conditions) {
    if (condition.kind === '診斷') kinds.add('疾病');
    else if (condition.kind === '同處方') kinds.add(condition.partners.map(partner => partner.atc).sort().join(' ') === own ? '重複' : '併用');
    else if (condition.kind === '同類數') kinds.add('重複');
    else if (condition.kind === '年齡' && (condition.min ?? 0) >= 60) kinds.add('老人');
    else if (condition.kind === '腎功能') kinds.add('腎功能');
    else if (condition.kind === '未同處方') kinds.add('缺漏');
  }
  return KINDS.filter(kind => kinds.has(kind));
}

/** A CSV with a header row as rows keyed by it. */
export function ruleTable(text: string): Record<string, string>[] {
  const [header = [], ...rows] = csvRows(text.replace(/^﻿/, ''));
  return rows.map(row => Object.fromEntries(header.map((name, i) => [name, row[i]])));
}
/** Checks every table and turns it into rules; an error names the file, the row (as numbered in a spreadsheet) and the column. */
export function compileRules(tables: RuleTables): Rules {
  const read = <T>(file: RuleFile, map: (cell: (column: string) => string, fail: (column: string, why: string) => never) => T): T[] => {
    const rows = tables[file];
    if (!Array.isArray(rows) || !rows.length) throw new Error(`${file}.csv 沒有資料列。`);
    return rows.map((row, i) => {
      const fail = (column: string, why: string): never => { throw new Error(`${file}.csv 第 ${i + 2} 列「${column}」：${why}`); };
      for (const column of COLUMNS[file]) if (typeof row[column] !== 'string') fail(column, '缺少此欄。');
      if (Object.keys(row).length !== COLUMNS[file].length) fail(Object.keys(row).find(column => !COLUMNS[file].includes(column)) ?? '', '多出此欄。');
      return map(column => row[column], fail);
    });
  };
  const list = (value: string, kind: 'ATC' | 'ICD', fail: (why: string) => never, empty = false) => {
    const values = tokens(value);
    if (!values.length && !empty) fail('不能空白。');
    for (const token of values) {
      if (kind === 'ATC' ? ATC.test(token) : isIcd(token)) continue;
      fail(kind === 'ATC' ? `「${token}」不是 ATC 前綴，寫成 C、C10、C10AA、C10AA05 這樣。`
        : `「${token}」不是 ICD-10-CM 前綴或範圍，寫成 E11、N18.4 或 I10-I16 這樣（範圍兩端的碼長相同，前小後大）。`);
    }
    return values;
  };
  const level = (value: string, fail: (why: string) => never) => LEVELS.includes(value as Level) ? value as Level : fail('要是紅、黃或灰。');

  const indications = read('indications', (cell, fail) => ({
    atc: list(cell('ATC'), 'ATC', why => fail('ATC', why)), dx: list(cell('可解釋的ICD-10'), 'ICD', why => fail('可解釋的ICD-10', why)), basis: cell('依據') }));
  // Stable, as Python's sorted(): rows with the same basis keep the file's order.
  indications.sort((a, b) => (BASIS_RANK[a.basis] ?? 9) - (BASIS_RANK[b.basis] ?? 9));
  const coDrugs = read('co-drugs', (cell, fail) => ({ atc: list(cell('ATC'), 'ATC', why => fail('ATC', why)),
    partners: list(cell('可由同處方的ATC解釋'), 'ATC', why => fail('可由同處方的ATC解釋', why)), basis: cell('依據'), note: cell('備註') }));
  const cautionIds = new Set<string>();
  const cautions = read('cautions', (cell, fail): Caution => {
    const id = cell('編號');
    if (!id) fail('編號', '不能空白。');
    if (cautionIds.has(id)) fail('編號', `${id} 重複。`);
    cautionIds.add(id);
    const category = cell('類別') as Category;
    if (!Object.keys(CATEGORIES).includes(category)) fail('類別', `要是${Object.keys(CATEGORIES).join('、')}之一。`);
    const atc = list(cell('ATC'), 'ATC', why => fail('ATC', why), true);
    const keyword = cell('成分關鍵字');
    // Strength and form are part of the NHI ingredient text, so a keyword can name one strength: RIVAROXABAN 2.5 MG.
    if (!/^[A-Z0-9 .()/-]*$/.test(keyword) || keyword !== keyword.trim()) fail('成分關鍵字', '只能是大寫英文、數字、空格與 . ( ) / -，前後不留空白。');
    if (!atc.length && !keyword) fail('ATC', 'ATC 與成分關鍵字至少要填一個。');
    // Several conditions must all hold: 條件類型 年齡+同處方 with 條件 >=65;G04CA, one ;-separated part per type.
    const kinds = cell('條件類型').split('+').map(kind => kind.trim()), parts = cell('條件').split(';').map(part => part.trim());
    if (new Set(kinds).size < kinds.length) fail('條件類型', '同一種條件只能寫一次。');
    if (parts.length !== kinds.length) fail('條件', `要有 ${kinds.length} 段，以 ; 分隔，順序和條件類型相同。`);
    const conditions = kinds.map((kind, i): Condition => {
      const part = parts[i], key = `${kind}:${tokens(part).join(' ')}`, bad = (why: string) => fail('條件', why);
      if (kind === '診斷') return { key, kind, icd: list(part, 'ICD', bad) };
      if (kind === '年齡') {
        // 10-49: 10 to 49 years old, both included.
        const match = /^(>=|<)(\d+)$/.exec(part), range = /^(\d+)-(\d+)$/.exec(part);
        if (match) return match[1] === '<' ? { key, kind, below: Number(match[2]) } : { key, kind, min: Number(match[2]) };
        if (range && Number(range[1]) <= Number(range[2])) return { key, kind, min: Number(range[1]), below: Number(range[2]) + 1 };
        return bad('年齡條件寫成 >=65、<50 或 10-49（10 到 49 歲，前小後大）這樣。');
      }
      if (kind === '性別') return part === '男' || part === '女' ? { key, kind, sex: part === '男' ? 'M' : 'F' } : bad('性別條件寫成男或女。');
      if (kind === '同處方') {
        if (!tokens(part).length) bad('不能空白。');
        // ATC@HS: that drug counts only when its frequency contains HS (HS, QHS, HSPRN …).
        return { key, kind, partners: tokens(part).map(token => {
          const [atc, frequency = '', extra] = token.split('@');
          if (extra !== undefined || !ATC.test(atc) || (token.includes('@') && !/^[A-Z]+$/.test(frequency))) bad(`「${token}」不是 ATC 前綴，寫成 C08、C08CA01，或 C08@HS（這個藥的頻率含 HS 才算）這樣。`);
          return { atc, frequency };
        }) };
      }
      if (kind === '未同處方') {
        if (!tokens(part).length) bad('不能空白。');
        // =NAN02A1000ZZ: that exact 健保碼, for a 特材 without an ATC.
        return { key, kind, partners: tokens(part).map(token => {
          if (token.startsWith('=')) return /^=[0-9A-Z]{10,12}$/.test(token) ? { atc: '', code: token.slice(1) } : bad(`「${token}」不是健保碼，寫成 =NAN02A1000ZZ 這樣。`);
          return ATC.test(token) ? { atc: token, code: '' } : bad(`「${token}」不是 ATC 前綴或 =健保碼。`);
        }) };
      }
      if (kind === '同類數') {
        const [count = '', ...atcs] = tokens(part), match = /^>=(\d+)$/.exec(count);
        if (!match || Number(match[1]) < 2) bad('同類數寫成 >=3 N05A N05B 這樣：先寫至少幾種（2 以上），再寫算在內的 ATC。');
        return { key, kind, min: Number(match![1]), atc: list(atcs.join(' '), 'ATC', bad) };
      }
      if (kind === '腎功能') {
        const match = /^<(\d+)$/.exec(part);
        return match ? { key, kind, below: Number(match[1]) } : bad('腎功能條件寫成 <30 這樣（eGFR，mL/min/1.73 m²）。');
      }
      if (kind === '未診斷') return { key, kind, icd: list(part, 'ICD', bad) };
      if (kind === '科別外') {
        const departments = tokens(part);
        if (!departments.length || departments.some(code => !/^[0-9A-Z]{2}$/.test(code))) bad('科別外寫成 12 13 這樣（2 碼健保就醫科別，以空格分隔）。');
        return { key, kind, departments };
      }
      if (kind === '日量') {
        const match = /^>(\d+(?:\.\d+)?)$/.exec(part);
        return match ? { key, kind, above: Number(match[1]) } : bad('日量寫成 >1 這樣（總量除以給藥日份，每日超過幾個單位）。');
      }
      if (kind === '日劑量') {
        const match = /^>(\d+(?:\.\d+)?) (MG|MCG)$/.exec(part);
        return match ? { key, kind, above: Number(match[1]) / (match[2] === 'MCG' ? 1000 : 1) } : bad('日劑量寫成 >0.125 MG 或 >125 MCG 這樣（每日超過幾毫克、微克）。');
      }
      return fail('條件類型', '要是診斷、未診斷、年齡、性別、同處方、未同處方、同類數、腎功能、科別外、日量或日劑量，多種條件以 + 連接。');
    });
    const caution: Caution = { id, category, atc, keyword, conditions, level: level(cell('等級'), why => fail('等級', why)), message: cell('提示') };
    const broken = agreementProblem(caution);
    if (broken) fail(broken.column, broken.why);
    return caution;
  });
  const specialty = new Map<string, string[]>();
  read('specialty', (cell, fail) => {
    const code = cell('科別代碼');
    if (!/^[0-9A-Z]{2}$/.test(code)) fail('科別代碼', '要是 2 碼健保就醫科別。');
    if (specialty.has(code)) fail('科別代碼', `${code} 重複。`);
    specialty.set(code, list(cell('該科常開的ATC'), 'ATC', why => fail('該科常開的ATC', why)));
  });
  const classes = read('drug-classes', (cell, fail) => ({ atc: list(cell('ATC'), 'ATC', why => fail('ATC', why)),
    kind: ['低風險', '高警訊'].includes(cell('類型')) ? cell('類型') : fail('類型', '要是低風險或高警訊。') }));
  const settings = new Map(read('settings', (cell, fail) => {
    const choices = tokens(cell('可選的值'));
    if (!choices.includes(cell('值'))) fail('值', `要是 ${choices.join('、')} 之一。`);
    return [cell('設定'), cell('值')] as const;
  }));
  const setting = (name: string, choices: string[]) => {
    const value = settings.get(name);
    if (!value || !choices.includes(value)) throw new Error(`settings.csv 缺少「${name}」，或值不是 ${choices.join('、')} 之一。`);
    return value;
  };
  return { indications, coDrugs, cautions, specialty, lowRisk: classes.filter(c => c.kind === '低風險').flatMap(c => c.atc),
    highAlert: classes.filter(c => c.kind === '高警訊').flatMap(c => c.atc), repeated: setting('同成分重複', LEVELS) as Level,
    byDepartment: setting('科別常用', ['保留', '停用']) === '保留' };
}

const PLAIN: Labels = { dx: code => code, atc: atc => atc, join: ' ' };
/** A caution with all of another's conditions and more, for the same drugs (C-017 is C-009 plus another drug), replaces it. */
const covers = (wide: Caution, narrow: Caution) => wide.conditions.length > narrow.conditions.length && wide.keyword === narrow.keyword
  && wide.atc.join(' ') === narrow.atc.join(' ') && narrow.conditions.every(c => wide.conditions.some(d => d.key === c.key));
/**
 * Each drug in turn, stopping at the first layer that explains it: an indication for one of the diagnoses, another drug on the
 * prescription, a drug the department often prescribes, a low-risk drug. Otherwise a high-alert drug is yellow, any other grey.
 * Cautions (diagnosis, age, sex, another drug) are checked whatever the verdict; a code outside the NHI drug list is low risk.
 */
export function checkPrescription(rx: RxFacts, drugs: Map<string, DrugInfo>, rules: Rules, labels: Labels = PLAIN): RxCheck {
  return checkPrescriptions([rx], drugs, rules, labels);
}
/** A code's 總量 on one prescription over its 給藥日份; undefined when either is missing or not a positive number. */
function dailyCount(rx: RxFacts, code: string): number | undefined {
  const days = Number(rx.days), totals = rx.drugs.filter(drug => drug.code === code).map(drug => Number(drug.total));
  return days > 0 && totals.length && totals.every(total => Number.isFinite(total) && total >= 0) && rx.drugs.every(drug => drug.code !== code || drug.total?.trim())
    ? totals.reduce((sum, total) => sum + total, 0) / days : undefined;
}
const MG_PER: Record<string, number> = { MCG: 0.001, MG: 1, GM: 1000, G: 1000 };
/**
 * The mg in one unit (tablet, capsule) of a drug, from its 健保成分 text: DIGOXIN .25 MG is 0.25. For a combination, the part with
 * the keyword (METFORMIN in SITAGLIPTIN … 50 MG+METFORMIN HCL 500 MG). Undefined for a strength per mL or gram (a liquid, a cream),
 * a combination without a keyword to pick its part, or a text with no strength at its end.
 */
export function unitMg(ingredients: string, keyword = ''): number | undefined {
  const parts = ingredients.toUpperCase().split('+').map(text => text.trim()).filter(text => !keyword || text.includes(keyword));
  const match = parts.length === 1 ? /(?:^|\s)(\d*\.?\d+) ?(MCG|MG|GM|G)$/.exec(parts[0]) : null;
  return match ? Number(match[1]) * MG_PER[match[2]] : undefined;
}
/**
 * What a caution names (its ATC or keyword) on one prescription, in mg a day: each such code's unitMg times its 總量 over the 給藥日份,
 * added up (metformin alone and in a combination). codes in prescription order, the note going on the first; mg undefined when any of
 * them cannot be worked out.
 */
export function dailyMg(caution: Caution, rx: RxFacts, drugs: Map<string, DrugInfo>): { codes: string[]; mg?: number } {
  const codes = [...new Set(rx.drugs.map(drug => drug.code))].filter(code => {
    const info = drugs.get(code);
    return !!info && (atcHit(info.atc, caution.atc) || (!!caution.keyword && info.ingredients.toUpperCase().includes(caution.keyword)));
  });
  let mg: number | undefined = 0;
  for (const code of codes) {
    const per = unitMg(drugs.get(code)!.ingredients, caution.keyword), count = dailyCount(rx, code);
    mg = mg === undefined || per === undefined || count === undefined ? undefined : mg + per * count;
  }
  return { codes, mg: codes.length ? mg : undefined };
}
/**
 * One patient's prescriptions checked as one (several departments handed in together), as checkPrescription checks one: every
 * prescription's diagnoses can explain a drug or rule it out, a drug on one prescription can explain or interact with a drug on
 * another, and an ingredient on two prescriptions is repeated, even under the same 健保碼 (on one prescription a repeated code
 * is the same drug at two times of day; on two it is the drug given twice). Each drug keeps its own prescription's department.
 * A reason that leans on another prescription's diagnosis or drug names that prescription (labels.part). The age band and sex are
 * the first prescription's that has them: a band read from a birth date before an unreadable one's shape (AGE?999999), so one
 * hospital's odd birth date does not hide the age another gives. One prescription is checked exactly as the prototype checks it.
 */
export function checkPrescriptions(parts: RxFacts[], drugs: Map<string, DrugInfo>, rules: Rules, labels: Labels = PLAIN): RxCheck {
  const many = parts.length > 1, partName = labels.part ?? ((index: number) => `第 ${index + 1} 張`);
  // The prescriptions each diagnosis and each code is on.
  const dxFrom = new Map<string, number[]>(), codeFrom = new Map<string, number[]>();
  const from = (map: Map<string, number[]>, key: string, index: number) => { const list = map.get(key) ?? []; if (!list.includes(index)) map.set(key, [...list, index]); };
  parts.forEach((part, index) => { for (const code of part.dx) from(dxFrom, code, index); for (const { code } of part.drugs) from(codeFrom, code, index); });
  const dx = many ? [...dxFrom.keys()] : parts[0]?.dx ?? [];
  const age = (parts.find(part => /^AGE\d/.test(part.age)) ?? parts.find(part => part.age))?.age ?? '', sex = parts.find(part => part.sex)?.sex ?? '';
  /** 第 2 張 before what is not on the drug's own prescription; nothing for a single prescription. */
  const elsewhere = (on: number[], part: number) => many && !on.includes(part) ? `${on.map(partName).join('、')} ` : '';
  const list = parts.flatMap((rx, part) => rx.drugs.map(drug => ({ ...drug, part, dept: rx.dept })));
  const daily = (code: string, part: number) => dailyCount(parts[part], code);
  // One ATC per distinct code: the same code twice does not explain itself. A code keeps every frequency it is given at.
  const atcs = new Map<string, string>(), frequencies = new Map<string, string[]>();
  for (const { code, frequency } of list) {
    const info = drugs.get(code);
    if (info && !atcs.has(code)) atcs.set(code, info.atc);
    frequencies.set(code, [...frequencies.get(code) ?? [], frequency]);
  }
  const notes: Note[] = dx.length ? [] : [{ level: '灰', text: `${many ? '各張處方都' : '處方'}沒有診斷碼，無法解釋的藥不另提示` }];
  const checked = list.map(({ code, frequency, route, part, dept }): DrugCheck => {
    const info = drugs.get(code);
    if (!info) return { code, frequency, route, part, verdict: '低風險',
      reason: SUPPLIES[code] ? `特材（${SUPPLIES[code]}），不與藥品或診斷衝突` : '不在健保用藥品項（可能是特材）', notes: [] };
    const { atc } = info;
    const others = [...atcs].filter(([other]) => other !== code);
    const dxText = (codes: string[]) => codes.map(hit => `${elsewhere(dxFrom.get(hit)!, part)}${labels.dx(hit)}`).join(labels.join);
    const drugText = ([other, value]: [string, string]) => `${elsewhere(codeFrom.get(other)!, part)}${labels.atc(value, other)}`;
    // Another drug on the drug's own prescription is 同處方; one only on another prescription is named by that prescription.
    const onOwn = ([other]: [string, string]) => codeFrom.get(other)!.includes(part);
    const verdict = (): Pick<DrugCheck, 'verdict' | 'reason'> => {
      for (const rule of rules.indications) {
        if (!atcHit(atc, rule.atc)) continue;
        const hits = icdHits(dx, rule.dx);
        if (hits.length) return { verdict: '適應症', reason: `${dxText(hits)}（${rule.basis}）` };
      }
      for (const rule of rules.coDrugs) {
        if (!atcHit(atc, rule.atc)) continue;
        // A partner on the drug's own prescription first.
        const partners = others.filter(([, other]) => atcHit(other, rule.partners));
        const partner = partners.find(onOwn) ?? partners[0];
        if (partner) return { verdict: '同處方', reason: `${onOwn(partner) ? '同處方 ' : ''}${drugText(partner)}：${rule.note}（${rule.basis}）` };
      }
      const usual = rules.specialty.get(dept);
      if (rules.byDepartment && usual && atcHit(atc, usual)) return { verdict: '科別常用', reason: `本次診斷無對應，${DEPARTMENTS[dept] ?? dept}常開` };
      if (atcHit(atc, rules.lowRisk)) return { verdict: '低風險', reason: '本次診斷無對應，低風險藥不提示' };
      if (atcHit(atc, rules.highAlert) && dx.length) return { verdict: '黃', reason: '高警訊藥，本次診斷與科別都無法解釋' };
      return { verdict: '灰', reason: dx.length ? '本次診斷與科別都無法解釋（預設收合）' : '處方沒有診斷碼' };
    };
    // Each condition holds, fails, or cannot be judged (undefined, with why); details join in the note's brackets.
    const judge = (condition: Condition, caution: Caution): { hit: boolean | undefined; detail: string; why?: string } => {
      switch (condition.kind) {
        case '診斷': { const hits = icdHits(dx, condition.icd); return { hit: hits.length > 0, detail: `本次：${dxText(hits)}` }; }
        case '年齡': {
          // A band that straddles a threshold says which; no band, or a birth date in an unknown format (AGE?…), cannot be read.
          const edge = condition.min !== undefined && ageAtLeast(age, condition.min) === undefined ? condition.min : condition.below;
          return { hit: ageWithin(age, condition), detail: age, why: /^AGE\d/.test(age) ? `無法判斷：${age} 跨過 ${edge} 歲` : '無法讀取年齡' };
        }
        case '性別': return { hit: sex ? sex === condition.sex : undefined, detail: sex === 'F' ? '女性' : '男性', why: '無法取得性別資料' };
        case '同處方': {
          const hits = others.filter(([other, value]) => condition.partners.some(partner => value.startsWith(partner.atc)
            && (!partner.frequency || frequencies.get(other)!.some(frequency => frequency.includes(partner.frequency)))));
          return { hit: hits.length > 0, detail: `${hits.every(onOwn) ? '同處方' : '併用'}：${hits.map(drugText).join(labels.join)}` };
        }
        case '未同處方': {
          const present = condition.partners.some(partner => partner.code ? codeFrom.has(partner.code) && partner.code !== code
            : others.some(([, value]) => value.startsWith(partner.atc)));
          const names = condition.partners.map(partner => partner.code ? SUPPLIES[partner.code] ?? partner.code : partner.atc);
          return { hit: !present, detail: `未見：${names.join(labels.join)}` };
        }
        case '同類數': {
          const counted = [...atcs].filter(([, value]) => atcHit(value, condition.atc));
          // Once per prescription: on the first drug counted, the others named after it.
          const first = counted[0]?.[0] === code;
          return { hit: first && counted.length >= condition.min,
            detail: `共 ${counted.length} 種：${counted.filter(([other]) => other !== code).map(drugText).join(labels.join)}` };
        }
        case '腎功能': {
          const result = kidneyBelow(dx, age, sex, condition.below);
          return { hit: result.hit, detail: result.code ? `本次：${dxText([result.code])}，eGFR ${result.range}` : '', why: result.why };
        }
        case '未診斷': return { hit: !icdHits(dx, condition.icd).length, detail: `本次沒有：${condition.icd.join(labels.join)}` };
        case '科別外': return { hit: dept ? !condition.departments.includes(dept) : undefined, detail: DEPARTMENTS[dept] ?? dept, why: '無法判斷就醫科別' };
        case '日量': {
          const amount = daily(code, part);
          return { hit: amount === undefined ? undefined : amount > condition.above,
            detail: `每日 ${amount === undefined ? '' : Math.round(amount * 100) / 100} 單位（總量÷給藥日份）`, why: '無法計算每日用量' };
        }
        case '日劑量': {
          // Once per prescription, on the first drug the caution names there; the others are added into its amount.
          const { codes, mg } = dailyMg(caution, parts[part], drugs);
          if (codes[0] !== code) return { hit: false, detail: '' };
          return { hit: mg === undefined ? undefined : mg > condition.above,
            detail: `每日 ${mg === undefined ? '' : Math.round(mg * 1000) / 1000} mg（含量×總量÷給藥日份${codes.length > 1 ? `，${codes.length} 個品項合計` : ''}）`, why: '無法計算每日劑量' };
        }
      }
    };
    const fired: { caution: Caution; note: Note }[] = [];
    const ingredients = info.ingredients.toUpperCase();
    for (const caution of rules.cautions) {
      if (!(atcHit(atc, caution.atc) || (caution.keyword && ingredients.includes(caution.keyword)))) continue;
      const outcomes = caution.conditions.map(condition => judge(condition, caution));
      if (outcomes.some(outcome => outcome.hit === false)) continue;
      const unknown = outcomes.find(outcome => outcome.hit === undefined);
      fired.push({ caution, note: unknown ? { level: '灰', text: `${caution.id} ${unknown.why}` }
        : { level: caution.level, text: `${caution.id} ${caution.message}（${outcomes.map(outcome => outcome.detail).join('；')}）`,
          ...CATEGORIES[caution.category].fold ? { fold: CATEGORIES[caution.category].fold } : {} } });
    }
    const cautions = fired.filter(({ caution }) => !fired.some(other => covers(other.caution, caution))).map(({ note }) => note);
    return { code, frequency, route, part, info, ...verdict(), notes: cautions };
  });
  // Each distinct code on a prescription counts an ingredient once, so a code repeated on one prescription is not a repeated
  // ingredient; the same code on two prescriptions is. A combined check names the prescriptions.
  const seen = new Map<string, number[]>();
  parts.forEach((rx, part) => {
    for (const code of new Set(rx.drugs.map(drug => drug.code))) {
      const info = drugs.get(code);
      if (info) for (const base of new Set(ingredientBases(info.ingredients))) seen.set(base, [...seen.get(base) ?? [], part]);
    }
  });
  for (const [base, on] of seen) {
    if (on.length > 1) notes.push({ level: rules.repeated, text: `同成分重複：${base} 出現在 ${on.length} 個品項${many ? `（${[...new Set(on)].map(partName).join('、')}）` : ''}` });
  }
  return { drugs: checked, notes };
}

export interface IcdEntry { name: string; deleted: boolean }
/** ICD-10-CM puts the dot after the third character. */
export const icdDisplay = (code: string) => code.length > 3 ? `${code.slice(0, 3)}.${code.slice(3)}` : code;
/**
 * A diagnosis as the code shown and its Chinese name with any note, for a list that puts codes and names in their own columns.
 * I2510 → I25.10; a code not in the table falls back to its category, and says so; an unknown code stays as written.
 */
export function dxParts(code: string, icd: Map<string, IcdEntry>): { code: string; name: string; found: boolean } {
  for (let n = code.length; n > 2; n--) {
    const entry = icd.get(code.slice(0, n));
    if (!entry) continue;
    const note = entry.deleted ? '（舊碼，2014 版已刪除）' : n === code.length ? '' : `（查無 ${code}，此為類別）`;
    return { code: icdDisplay(code.slice(0, n)), name: `${entry.name}${note}`, found: true };
  }
  return { code, name: '（查無此碼）', found: false };
}
/** The diagnosis on one line: I25.10 and its Chinese name. */
export function dxLabel(code: string, icd: Map<string, IcdEntry>): string {
  const parts = dxParts(code, icd);
  return parts.found ? `${parts.code} ${parts.name}` : `${parts.code}${parts.name}`;
}
