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
/**
 * The three files whole (~8 MB, gzip ~1 MB), on the first scan with the check switched on, so no request depends on a
 * prescription. A failed load is retried on the next scan. The small 保健提示 table comes with them; if it fails, only it is missing.
 */
export function loadRxData(): Promise<RxData> {
  if (!pending) {
    // 保健提示 load beside the check; a failure leaves them out and the check as it is.
    const supplements = json<SupplementFile>('rx/supplements.json').catch(() => undefined);
    pending = Promise.all([json<RuleFileJson>('rx/rules.json'), json<DrugFile>('rx/drugs.json'), json<IcdFile>('rx/icd10cm.json')])
      .catch(() => { throw new Error('處方警示資料載入失敗，下次掃碼會再試。'); })
      .then(async ([rules, drugs, icd]) => {
        const data = readRxData(rules, drugs, icd), table = await supplements;
        try { if (table) data.supplements = compileHints(table.rows); } catch { /* Shown as not loaded; the check stands. */ }
        return data;
      });
    pending.catch(() => { pending = undefined; });
  }
  return pending;
}
