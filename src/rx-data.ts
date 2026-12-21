import { asset } from './model';
import { compileRules, RULE_FILES, type DrugInfo, type IcdEntry, type RuleTables, type Rules } from './rx-check';
import { compileHints, type HintRule } from './supplement-hints';

/** Built by `npm run rx-assets` from docs/reference: the rule tables, 健保碼 → ATC and 成分, ICD-10-CM Chinese names and the 保健提示 table. */
export interface DrugFile { dataDate: string; ingredients: string[]; drugs: Record<string, [string, number]> }
export interface IcdFile { version: string; codes: Record<string, string>; deleted: Record<string, string> }
/** rulesVersion: rulesVersion() of rules.json, so a sample says which rules judged it. */
/** supplements: the 保健提示 rules (src/supplement-hints.ts); missing when supplements.json did not load, which leaves 處方警示 as it is. */
export interface RxData { rules: Rules; drugs: Map<string, DrugInfo>; icd: Map<string, IcdEntry>; drugDate: string; icdVersion: string; rulesVersion: string; supplements?: HintRule[] }
/** rx/supplements.json: docs/reference/supplement-hints.csv row by row. */
export interface SupplementFile { rows: Record<string, string>[] }

async function json<T>(path: string): Promise<T> {
  const response = await fetch(asset(path));
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return await response.json() as T;
}
export interface RuleFileJson { tables: RuleTables; sourceSha256?: Record<string, string> }
/** The first 4 hex digits of each rule table's SHA-256 in rules.json, in RULE_FILES order: a change to any table changes it. */
export const rulesVersion = (rules: RuleFileJson) => RULE_FILES.map(file => (rules.sourceSha256?.[`${file}.csv`] ?? '').slice(0, 4).padEnd(4, '-')).join('');
/** The files as the check reads them; without supplements.json there are no 保健提示. */
export function readRxData(rules: RuleFileJson, drugs: DrugFile, icd: IcdFile, supplements?: SupplementFile): RxData {
  return {
    ...(supplements ? { supplements: compileHints(supplements.rows) } : {}),
    rules: compileRules(rules.tables),
    drugs: new Map(Object.entries(drugs.drugs).map(([code, [atc, index]]) => [code, { atc, ingredients: drugs.ingredients[index] }])),
    icd: new Map<string, IcdEntry>([...Object.entries(icd.codes).map(([code, name]) => [code, { name, deleted: false }] as const),
      ...Object.entries(icd.deleted).map(([code, name]) => [code, { name, deleted: true }] as const)]),
    drugDate: drugs.dataDate, icdVersion: icd.version, rulesVersion: rulesVersion(rules),
  };
}
let pending: Promise<RxData> | undefined;
let pendingHints: Promise<HintRule[] | undefined> | undefined;
/**
 * The three required files load whole on the first scan, so no request depends on a prescription.
 * A failed load is retried on the next scan. This promise never waits for the optional hints.
 */
export function loadRxData(): Promise<RxData> {
  if (!pending) {
    pending = Promise.all([json<RuleFileJson>('rx/rules.json'), json<DrugFile>('rx/drugs.json'), json<IcdFile>('rx/icd10cm.json')])
      .catch(() => { throw new Error('處方警示資料載入失敗，下次掃碼會再試。'); })
      .then(([rules, drugs, icd]) => readRxData(rules, drugs, icd));
    pending.catch(() => { pending = undefined; });
  }
  return pending;
}

/** Fetch beside the prescription check; a download or compilation failure affects hints only. */
export function loadSupplementHints(): Promise<HintRule[] | undefined> {
  return pendingHints ??= json<SupplementFile>('rx/supplements.json')
    .then(table => compileHints(table.rows))
    .catch(() => undefined);
}
