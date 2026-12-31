import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ruleTable, type DrugInfo, type RxFacts } from '../src/rx-check';
import { readRxData } from '../src/rx-data';
import { compactHints, compileHints, supplementHints, HINT_BADGE, HINT_TONE } from '../src/supplement-hints';

// Synthetic prescriptions, drug codes and rule rows only; the ATC and ICD-10-CM codes are the public classifications.
const header = '保健品,編號,等級,情境,條件類型,條件,提示,依據';
const table = (...rows: string[]) => ruleTable([header, ...rows].join('\n'));
const rules = compileHints(table(
  '益生菌,P01,建議,全身性抗生素,全身藥品,J01 !J01XX05,,',
  '益生菌,P02,建議,H. pylori 除菌,藥品+藥品數,A02BC;>=2 J01CA04 J01FA09 P01AB01,,',
  '益生菌,P03,不反對,便秘,診斷,K59.0,,',
  '益生菌,P04,不反對,便秘,藥品,A06A,,',
  '益生菌,P05,不反對,過敏性鼻炎,診斷,J30,,',
  '益生菌,P06,已開立,處方已有整腸劑,藥品,A07FA,,',
  '益生菌,P07,避免,化療或免疫抑制藥,藥品,L01 L04,,',
  '益生菌,P08,謹慎,惡性腫瘤,診斷,C00-C96,看是否治療中,',
  '測試品,Q01,不反對,年長者便秘,診斷+年齡,K59.0;>=65,,',
));
const drugs = new Map<string, DrugInfo>(Object.entries({
  TESTAMOX01: { atc: 'J01CA04', ingredients: 'AMOXICILLIN 500 MG' }, TESTCLAR01: { atc: 'J01FA09', ingredients: 'CLARITHROMYCIN 500 MG' },
  TESTMETH01: { atc: 'J01XX05', ingredients: 'METHENAMINE 1 G' }, TESTOMEP01: { atc: 'A02BC01', ingredients: 'OMEPRAZOLE 20 MG' },
  TESTSENN01: { atc: 'A06AB06', ingredients: 'SENNOSIDES 12 MG' }, TESTPROB01: { atc: 'A07FA01', ingredients: 'LACTOBACILLUS' },
  TESTTACR01: { atc: 'L04AD02', ingredients: 'TACROLIMUS 1 MG' }, TESTGENT01: { atc: 'J01GB03', ingredients: 'GENTAMICIN 0.3 %' },
}));
const rx = (dx: string[], codes: string[], age = 'AGE40-49', route = 'PO'): RxFacts =>
  ({ dx, dept: '', age, sex: '', drugs: codes.map(code => ({ code, frequency: 'BID', route })) });
const lines = (...parts: RxFacts[]) => supplementHints(parts, drugs, rules).map(hint => `${hint.supplement} ${hint.level} ${hint.scenes.join('、')}`);

// Green: an antibiotic by mouth asks for it; the same drug on the eye, and methenamine, do not.
assert.deepEqual(lines(rx([], ['TESTAMOX01'])), ['益生菌 建議 全身性抗生素']);
assert.deepEqual(lines(rx([], ['TESTGENT01'], 'AGE40-49', 'OU')), []);
assert.deepEqual(lines(rx([], ['TESTMETH01'])), []);
// A PPI with two eradication drugs is H. pylori treatment; with one it is not. Its strongest green hides the weaker ones.
assert.deepEqual(lines(rx(['K59.00'], ['TESTOMEP01', 'TESTAMOX01', 'TESTCLAR01'])), ['益生菌 建議 全身性抗生素、H. pylori 除菌']);
assert.deepEqual(lines(rx(['K5900', 'J30.9'], ['TESTSENN01'])), ['益生菌 不反對 便秘、過敏性鼻炎'], 'two rows for one situation name it once');
// Red or yellow hides the greens of that supplement; red beats yellow.
assert.deepEqual(lines(rx(['K590', 'C50911'], [])), ['益生菌 謹慎 惡性腫瘤（看是否治療中）']);
assert.deepEqual(lines(rx(['K590', 'C50911'], ['TESTTACR01'])), ['益生菌 避免 化療或免疫抑制藥']);
// Red and yellow show without any green; an already prescribed probiotic hides only the greens.
assert.deepEqual(lines(rx([], ['TESTTACR01'])), ['益生菌 避免 化療或免疫抑制藥']);
assert.deepEqual(lines(rx(['K590'], ['TESTPROB01'])), []);
assert.deepEqual(lines(rx(['C509'], ['TESTPROB01'])), ['益生菌 謹慎 惡性腫瘤（看是否治療中）']);
// Each supplement has its own line, red and yellow first; an age band that cannot be judged does not count.
assert.deepEqual(lines(rx(['K590'], ['TESTTACR01'], 'AGE70-79')), ['益生菌 避免 化療或免疫抑制藥', '測試品 不反對 年長者便秘']);
assert.deepEqual(lines(rx(['K590'], [], 'AGE60-69')), ['益生菌 不反對 便秘']);
// One patient's prescriptions read together: the diagnosis on one card, the drug on the other.
assert.deepEqual(lines(rx(['C509'], []), rx([], ['TESTTACR01'])), ['益生菌 避免 化療或免疫抑制藥']);
assert.deepEqual(Object.values(HINT_BADGE), ['可', '平', '慎', '避']);
assert.equal(HINT_TONE.建議, '綠');
assert.equal(HINT_TONE.不反對, '淡綠');
assert.equal(HINT_TONE.謹慎, '黃');
assert.equal(HINT_TONE.避免, '紅');

// Several supplements on one card: 避 keeps a line each; 慎, 可 and 平 share a line per level with their reasons folded.
const many = compactHints([
  { supplement: '紅麴', level: '避免', scenes: ['已用 statin'] }, { supplement: '魚油', level: '謹慎', scenes: ['抗凝血劑'] },
  { supplement: '魚油2', level: '建議', scenes: ['高三酸甘油酯'] }, { supplement: '多醣體', level: '建議', scenes: ['高膽固醇'] },
  { supplement: '益生菌', level: '不反對', scenes: ['便秘'] },
]);
assert.deepEqual(many.shown.map(line => `${line.level} ${line.text}`), ['避免 紅麴：已用 statin', '謹慎 魚油', '建議 魚油2、多醣體', '不反對 益生菌']);
assert.deepEqual(many.reasons.map(line => line.text), ['魚油：抗凝血劑', '魚油2：高三酸甘油酯', '多醣體：高膽固醇', '益生菌：便秘']);
assert.deepEqual(compactHints([{ supplement: '紅麴', level: '避免', scenes: ['已用 statin'] }]).reasons, []);
// names and rest rebuild each line, so the card can make a diet's name open its 飲食說明.
for (const line of [...many.shown, ...many.reasons]) assert.equal(line.text, line.names.join('、') + line.rest);
assert.deepEqual(many.shown.map(line => line.names), [['紅麴'], ['魚油'], ['魚油2', '多醣體'], ['益生菌']]);

// 性別 reads the QR's sex, 成分 the NHI ingredients, and a vaginal route is local like the eye or the skin.
const sexRules = compileHints(table('測試品,S01,不反對,更年期,診斷+性別,N95.1;女,,', '測試品,M01,已開立,已有,成分,MAGNESIUM OXIDE,,', '測試品,M02,不反對,荷爾蒙,全身藥品,G03C,,'));
const sexDrugs = new Map<string, DrugInfo>(Object.entries({
  TESTMGOX01: { atc: 'A02AA02', ingredients: 'Magnesium Oxide 250 MG' }, TESTESTR01: { atc: 'G03CA04', ingredients: 'ESTRIOL 0.5 MG' },
}));
const sexLines = (sex: 'M' | 'F' | '', codes: string[], route = 'PO') =>
  supplementHints([{ ...rx(['N95.1'], codes, 'AGE50-59', route), sex }], sexDrugs, sexRules).map(hint => `${hint.level} ${hint.scenes.join('、')}`);
assert.deepEqual(sexLines('F', []), ['不反對 更年期']);
assert.deepEqual(sexLines('M', []), []);
assert.deepEqual(sexLines('', []), [], 'an unknown sex does not hold');
assert.deepEqual(sexLines('F', ['TESTMGOX01']), [], 'magnesium oxide, found by its ingredient, is already given');
assert.deepEqual(sexLines('M', ['TESTESTR01']), ['不反對 荷爾蒙']);
assert.deepEqual(sexLines('M', ['TESTESTR01'], 'VAG'), [], 'a vaginal route is local');
assert.throws(() => compileHints(table('測試品,S01,不反對,x,性別,F,,')), /性別寫成/);
assert.throws(() => compileHints(table('測試品,S01,不反對,x,成分,magnesium oxide,,')), /成分寫成/);

// A row written wrong stops the build and names the row and column.
for (const [row, message] of [
  ['益生菌,P01,建議,x,藥品,J1,,', /不是 ATC 前綴/], ['益生菌,P01,很好,x,藥品,J01,,', /等級/], ['益生菌,P01,建議,,藥品,J01,,', /情境/],
  ['益生菌,P01,建議,x,診斷,K5,,', /不是 ICD-10-CM/], ['益生菌,P01,建議,x,藥品+診斷,J01,,', /分成 2 段/], ['益生菌,P01,建議,x,藥品數,>=1 J01,,', /至少幾種/],
  ['益生菌,P01,建議,x,藥品,!J01,,', /不加 !/], ['益生菌,P01,建議,x,年齡,65,,', /年齡條件/], ['益生菌,P01,建議,x,科別,02,,', /條件類型/],
] as const) assert.throws(() => compileHints(table(row)), message, row);
assert.throws(() => compileHints(table('益生菌,P01,建議,x,藥品,J01,,', '益生菌,P01,建議,y,藥品,J01,,')), /第 3 列「編號」：P01 重複/);

// The published table matches docs/reference: rerun `npm run rx-assets` after editing it.
const path = 'docs/reference/supplement-hints.csv';
const published = JSON.parse(readFileSync('public/assets/rx/supplements.json', 'utf8'));
assert.deepEqual(published.rows, ruleTable(readFileSync(path, 'utf8')), `${path} 改過了，請執行 npm run rx-assets`);
assert.equal(published.sourceSha256, createHash('sha256').update(readFileSync(path)).digest('hex'), `${path} 改過了，請執行 npm run rx-assets`);
const real = compileHints(published.rows);
const empty = { tables: JSON.parse(readFileSync('public/assets/rx/rules.json', 'utf8')).tables };
assert.equal(readRxData(empty, { dataDate: '', ingredients: [], drugs: {} }, { version: '', codes: {}, deleted: {} }, published).supplements?.length, real.length);
// The probiotic table as decided on 2026-12-19: an antibiotic by mouth is 建議, constipation 不反對, an immunosuppressant 避免.
const realDrugs = new Map<string, DrugInfo>([['TESTAMOX01', drugs.get('TESTAMOX01')!], ['TESTTACR01', drugs.get('TESTTACR01')!], ['TESTSENN01', drugs.get('TESTSENN01')!]]);
const probiotic = (dx: string[], codes: string[]) => supplementHints([rx(dx, codes)], realDrugs, real).filter(hint => hint.supplement === '益生菌').map(hint => hint.level);
assert.deepEqual(probiotic([], ['TESTAMOX01']), ['建議']);
assert.deepEqual(probiotic(['K59.09'], []), ['不反對']);
assert.deepEqual(probiotic(['K59.09'], ['TESTTACR01']), ['避免']);
assert.deepEqual(probiotic(['E11.9', 'E78.5'], []), [], 'metabolic diagnoses do not count (decided 2026-12-19)');
// Fish oil as decided on 2026-12-19: a fibrate is 可, atrial fibrillation 慎 with its dose note, one antiplatelet nothing, two 慎.
const fishDrugs = new Map<string, DrugInfo>(Object.entries({
  TESTFENO01: { atc: 'C10AB05', ingredients: 'FENOFIBRATE 160 MG' }, TESTASPI01: { atc: 'B01AC06', ingredients: 'ASPIRIN 100 MG' },
  TESTCLOP01: { atc: 'B01AC04', ingredients: 'CLOPIDOGREL 75 MG' }, TESTAPIX01: { atc: 'B01AF02', ingredients: 'APIXABAN 5 MG' },
}));
const fish = (dx: string[], codes: string[]) => supplementHints([rx(dx, codes)], fishDrugs, real).filter(hint => hint.supplement === '魚油').map(hint => `${hint.level} ${hint.scenes.join('、')}`);
assert.deepEqual(fish([], ['TESTFENO01']), ['建議 高三酸甘油酯、混合型高血脂']);
assert.deepEqual(fish(['E78.2', 'I48.91'], []), ['謹慎 心房顫動（每天 ≤1 g）']);
assert.deepEqual(fish(['I25.10'], ['TESTASPI01']), ['不反對 冠心病、周邊動脈疾病'], 'one antiplatelet is no caution');
assert.deepEqual(fish(['I25.10'], ['TESTASPI01', 'TESTCLOP01']), ['謹慎 兩種以上抗血栓藥']);
assert.deepEqual(fish(['I25.10'], ['TESTASPI01', 'TESTAPIX01']), ['謹慎 抗凝血劑、兩種以上抗血栓藥']);
assert.deepEqual(fish(['I10', 'E78.5'], []), [], 'hypertension and plain hyperlipidaemia do not count');
// The seven added on 2026-12-19 are in the table, each with its own letter, and a statin with high cholesterol reads as their tables say.
assert.deepEqual([...new Set(real.map(rule => rule.supplement))], ['益生菌', '魚油', '鈣', '維生素 D', 'Q10', '紅麴', '蜂膠', '多醣體', '葉黃素',
  '鐵', '鋅', '鎂', '大豆異黃酮', '麩醯胺酸', '苦瓜胜肽', 'IgY', '地中海飲食(無酒)', '得舒飲食', '低 FODMAP 飲食', '低醣飲食', '植物性飲食', '高蛋白飲食', 'SOD', '牛樟芝',
  '蝦紅素', '芝麻素', '薑黃素', '銀杏葉', '保濕乳液', '低鈉鹽', '膳食纖維', '蔓越莓', 'B群', '葉酸', '葡萄糖胺', '人蔘', '兒茶素', '南非醉茄', '茄紅素', '防曬乳液', '低 GI 飲食',
  '紅景天', '精胺酸', '葡萄籽', '低嘌呤飲食', '血壓計', '血糖機', '肌醇', '口腔清潔', '防跌輔具']);
const statinDrugs = new Map<string, DrugInfo>([['TESTSTAT01', { atc: 'C10AA05', ingredients: 'ATORVASTATIN 10 MG' }]]);
const statinHints = supplementHints([rx(['E78.5'], ['TESTSTAT01'])], statinDrugs, real).map(hint => `${hint.supplement} ${hint.level}`);
assert.deepEqual(statinHints, ['紅麴 避免', '多醣體 建議', '植物性飲食 建議', '膳食纖維 建議', 'Q10 不反對', '地中海飲食(無酒) 不反對', '得舒飲食 不反對', '蝦紅素 不反對', '兒茶素 不反對', '低 GI 飲食 不反對', '葡萄籽 不反對']);
// The two diets as decided on 2026-12-19: hypertension alone is DASH 可 and Mediterranean 平; warfarin is 慎 for both;
// dialysis is DASH 避 and Mediterranean 慎 (potassium); low GI (2026-12-21) is 慎 there too.
const dietDrugs = new Map<string, DrugInfo>([['TESTWARF01', { atc: 'B01AA03', ingredients: 'WARFARIN 1 MG' }]]);
const diet = (dx: string[], codes: string[]) => supplementHints([rx(dx, codes)], dietDrugs, real).filter(hint => /飲食/.test(hint.supplement))
  .map(hint => `${hint.supplement} ${hint.level}`).sort();
assert.deepEqual(diet(['I10'], []), ['地中海飲食(無酒) 不反對', '得舒飲食 建議', '植物性飲食 不反對']);
assert.deepEqual(diet(['I25.10'], ['TESTWARF01']), ['地中海飲食(無酒) 謹慎', '得舒飲食 謹慎', '植物性飲食 謹慎']);
assert.deepEqual(diet(['I10', 'N18.6'], []), ['低 GI 飲食 謹慎', '低嘌呤飲食 謹慎', '低醣飲食 避免', '地中海飲食(無酒) 謹慎', '得舒飲食 避免', '植物性飲食 謹慎', '高蛋白飲食 建議']);
// The four diets decided on 2026-12-20: irritable bowel is low FODMAP 可; type 2 diabetes is low-carb 可 but an SGLT2 inhibitor
// makes it 避; 65 and over is high-protein 可 by age alone; an eating disorder is 避 for low FODMAP, low-carb and plant-based (and low GI, 2026-12-21).
assert.deepEqual(diet(['K58.9'], []), ['低 FODMAP 飲食 建議']);
const sglt2 = new Map<string, DrugInfo>([['TESTEMPA01', { atc: 'A10BK03', ingredients: 'EMPAGLIFLOZIN 10 MG' }]]);
const diet2 = (dx: string[], codes: string[], age?: string) => supplementHints([rx(dx, codes, age)], sglt2, real)
  .filter(hint => /飲食/.test(hint.supplement)).map(hint => `${hint.supplement} ${hint.level}`).sort();
assert.deepEqual(diet2(['E11.9'], []).filter(line => line.startsWith('低醣')), ['低醣飲食 建議']);
assert.deepEqual(diet2(['E11.9'], ['TESTEMPA01']).filter(line => line.startsWith('低醣')), ['低醣飲食 避免']);
assert.deepEqual(diet2([], [], 'AGE70-79'), ['高蛋白飲食 建議']);
assert.deepEqual(diet2(['F50.00'], []), ['低 FODMAP 飲食 避免', '低 GI 飲食 避免', '低嘌呤飲食 避免', '低醣飲食 避免', '植物性飲食 避免']);
// SOD and 牛樟芝 decided on 2026-12-20: insomnia is SOD 平; fatty liver is 牛樟芝 平, a transplant makes it 避, and a
// single antiplatelet adds nothing while warfarin is 慎.
const pick = (name: string, dx: string[], codes: string[]) => supplementHints([rx(dx, codes)], dietDrugs, real)
  .filter(hint => hint.supplement === name).map(hint => `${hint.supplement} ${hint.level}`);
assert.deepEqual(pick('SOD', ['G47.00'], []), ['SOD 不反對']);
assert.deepEqual(pick('牛樟芝', ['K76.0'], []), ['牛樟芝 不反對']);
assert.deepEqual(pick('牛樟芝', ['K76.0', 'Z94.0'], []), ['牛樟芝 避免']);
assert.deepEqual(pick('牛樟芝', ['K76.0'], ['TESTWARF01']), ['牛樟芝 謹慎']);
assert.deepEqual(pick('牛樟芝', ['B18.1'], []), []);
// 蝦紅素, 芝麻素, 薑黃素 and 銀杏葉 decided on 2026-12-20: hyperlipidaemia is 蝦紅素 平 and warfarin makes it 慎; 芝麻素 needs
// insomnia (a diagnosis or a hypnotic) on top of hyperlipidaemia; any liver disease makes 薑黃素 避 while knee arthritis is 平;
// dementia is 銀杏葉 平 and a prescribed ginkgo extract hides it.
const fourDrugs = new Map<string, DrugInfo>([['TESTWARF01', { atc: 'B01AA03', ingredients: 'WARFARIN 1 MG' }],
  ['TESTZOLP01', { atc: 'N05CF02', ingredients: 'ZOLPIDEM 10 MG' }], ['TESTGINK01', { atc: 'N06DX02', ingredients: 'GINKGO BILOBA EXTRACT 40 MG' }]]);
const pick4 = (name: string, dx: string[], codes: string[]) => supplementHints([rx(dx, codes)], fourDrugs, real)
  .filter(hint => hint.supplement === name).map(hint => `${hint.supplement} ${hint.level}`);
assert.deepEqual(pick4('蝦紅素', ['E78.5'], []), ['蝦紅素 不反對']);
assert.deepEqual(pick4('蝦紅素', ['E78.5'], ['TESTWARF01']), ['蝦紅素 謹慎']);
assert.deepEqual(pick4('蝦紅素', ['I10'], []), []);
assert.deepEqual(pick4('芝麻素', ['E78.5'], []), []);
assert.deepEqual(pick4('芝麻素', ['E78.5'], ['TESTZOLP01']), ['芝麻素 不反對']);
assert.deepEqual(pick4('薑黃素', ['M17.0'], []), ['薑黃素 不反對']);
assert.deepEqual(pick4('薑黃素', ['M17.0', 'K76.0'], []), ['薑黃素 避免']);
assert.deepEqual(pick4('銀杏葉', ['G30.9'], []), ['銀杏葉 不反對']);
assert.deepEqual(pick4('銀杏葉', ['G30.9'], ['TESTGINK01']), []);
// 保濕乳液 decided on 2026-12-20: atopic dermatitis and dialysis are 可; two diabetes drugs (or one combination tablet) are 平
// while metformin alone is not; a prescribed urea cream hides the greens; home oxygen is 慎 (emollient residue on fabric burns).
const moistDrugs = new Map<string, DrugInfo>([['TESTMETF01', { atc: 'A10BA02', ingredients: 'METFORMIN HCL 500 MG' }],
  ['TESTLINA01', { atc: 'A10BH05', ingredients: 'LINAGLIPTIN 5 MG' }], ['TESTJANU01', { atc: 'A10BD07', ingredients: 'SITAGLIPTIN 50 MG+METFORMIN HCL 500 MG' }],
  ['TESTUREA01', { atc: 'D02AE01', ingredients: 'UREA 100 MG/GM' }]]);
const pickM = (dx: string[], codes: string[], age = 'AGE40-49') => supplementHints([rx(dx, codes, age)], moistDrugs, real)
  .filter(hint => hint.supplement === '保濕乳液').map(hint => `${hint.supplement} ${hint.level}`);
assert.deepEqual(pickM(['L20.9'], []), ['保濕乳液 建議']);
assert.deepEqual(pickM(['N18.6'], []), ['保濕乳液 建議']);
assert.deepEqual(pickM(['E11.9'], ['TESTMETF01']), []);
assert.deepEqual(pickM(['E11.9'], ['TESTMETF01', 'TESTLINA01']), ['保濕乳液 不反對']);
assert.deepEqual(pickM(['E11.9'], ['TESTJANU01']), ['保濕乳液 不反對']);
assert.deepEqual(pickM(['E11.40'], []), ['保濕乳液 不反對']);
assert.deepEqual(pickM([], [], 'AGE80-89'), ['保濕乳液 不反對']);
assert.deepEqual(pickM([], [], 'AGE70-79'), []);
assert.deepEqual(pickM(['L20.9'], ['TESTUREA01']), []);
assert.deepEqual(pickM(['Z99.81'], []), ['保濕乳液 謹慎']);
// The six decided on 2026-12-21. 低鈉鹽: hypertension is 可 and an ACEI or ARB alone adds no caution, but spironolactone is 慎 and
// dialysis 避. 膳食纖維: constipation is 可, levothyroxine 慎 (space the doses), a prescribed psyllium hides the greens. 蔓越莓: a woman
// with a urinary infection is 可, a man 平. B群: long-term metformin and 80 and over are 平, diabetic kidney disease 慎. 葉酸: low-dose
// methotrexate and a woman of 10–49 on an antiseizure drug are 可, hypertension 平, capecitabine 慎. 葡萄糖胺: osteoarthritis is 平.
const sixDrugs = new Map<string, DrugInfo>(Object.entries({
  TESTLOSA01: { atc: 'C09CA01', ingredients: 'LOSARTAN 50 MG' }, TESTSPIR01: { atc: 'C03DA01', ingredients: 'SPIRONOLACTONE 25 MG' },
  TESTLEVO01: { atc: 'H03AA01', ingredients: 'LEVOTHYROXINE SODIUM 50 MCG' }, TESTPSYL01: { atc: 'A06AC01', ingredients: 'PSYLLIUM HUSK POWDER 523.1 MG/GM' },
  TESTMETF01: { atc: 'A10BA02', ingredients: 'METFORMIN HCL 500 MG' }, TESTMTX001: { atc: 'L04AX03', ingredients: 'METHOTREXATE 2.5 MG' },
  TESTVALP01: { atc: 'N03AG01', ingredients: 'VALPROATE SODIUM 500 MG' }, TESTCAPE01: { atc: 'L01BC06', ingredients: 'CAPECITABINE 500 MG' },
}));
const pick6 = (name: string, dx: string[], codes: string[], age = 'AGE50-59', sex: 'F' | 'M' = 'F') => supplementHints([{ ...rx(dx, codes, age), sex }], sixDrugs, real)
  .filter(hint => hint.supplement === name).map(hint => `${hint.supplement} ${hint.level}`);
assert.deepEqual(pick6('低鈉鹽', ['I10'], ['TESTLOSA01']), ['低鈉鹽 建議']);
assert.deepEqual(pick6('低鈉鹽', ['I10'], ['TESTSPIR01']), ['低鈉鹽 謹慎']);
assert.deepEqual(pick6('低鈉鹽', ['I10', 'N18.6'], []), ['低鈉鹽 避免']);
assert.deepEqual(pick6('低鈉鹽', [], [], 'AGE70-79'), [], 'age alone does not count');
assert.deepEqual(pick6('膳食纖維', ['K59.00'], []), ['膳食纖維 建議']);
assert.deepEqual(pick6('膳食纖維', ['K59.00'], ['TESTLEVO01']), ['膳食纖維 謹慎']);
assert.deepEqual(pick6('膳食纖維', ['K59.00'], ['TESTPSYL01']), []);
assert.deepEqual(pick6('膳食纖維', ['I10'], []), [], 'hypertension does not count');
assert.deepEqual(pick6('蔓越莓', ['N39.0'], []), ['蔓越莓 建議']);
assert.deepEqual(pick6('蔓越莓', ['N39.0'], [], 'AGE50-59', 'M'), ['蔓越莓 不反對']);
assert.deepEqual(pick6('B群', ['E11.9'], ['TESTMETF01']), ['B群 不反對']);
assert.deepEqual(pick6('B群', [], [], 'AGE80-89'), ['B群 不反對']);
assert.deepEqual(pick6('B群', ['E11.22'], ['TESTMETF01']), ['B群 謹慎']);
assert.deepEqual(pick6('葉酸', ['M06.9'], ['TESTMTX001']), ['葉酸 建議']);
assert.deepEqual(pick6('葉酸', ['G40.909'], ['TESTVALP01'], 'AGE30-39'), ['葉酸 建議']);
assert.deepEqual(pick6('葉酸', ['G40.909'], ['TESTVALP01'], 'AGE50-59'), [], 'antiseizure drugs count for women of 10–49 only');
assert.deepEqual(pick6('葉酸', [], [], 'AGE30-39'), [], 'a woman of childbearing age alone does not count');
assert.deepEqual(pick6('葉酸', ['I10'], []), ['葉酸 不反對']);
assert.deepEqual(pick6('葉酸', ['I10', 'C18.9'], ['TESTCAPE01']), ['葉酸 謹慎']);
assert.deepEqual(pick6('葡萄糖胺', ['M17.0'], []), ['葡萄糖胺 不反對']);
assert.deepEqual(pick6('葡萄糖胺', ['M54.50'], []), [], 'low back pain does not count');
// The next six decided on 2026-12-21. 人蔘: diabetes is 平, warfarin 慎, pregnancy 避. 兒茶素: high cholesterol is 平, fatty liver 避.
// 南非醉茄: anxiety is 可, a benzodiazepine alone 平, 65 and over 慎 (the label note on older people is not a formal rule), liver disease 避.
// 茄紅素: hypertension is 平 for men only. 防曬乳液: tacrolimus by mouth is 可, hydrochlorothiazide (by ingredient) 平. 低 GI 飲食:
// type 2 diabetes is 可, an SGLT2 inhibitor alone not, an eating disorder 避.
const nextDrugs = new Map<string, DrugInfo>(Object.entries({
  TESTMETF02: { atc: 'A10BA02', ingredients: 'METFORMIN HCL 500 MG' }, TESTWARF02: { atc: 'B01AA03', ingredients: 'WARFARIN 1 MG' },
  TESTLORA01: { atc: 'N05BA06', ingredients: 'LORAZEPAM 0.5 MG' }, TESTHYDR01: { atc: 'N05BB01', ingredients: 'HYDROXYZINE HCL 25 MG' },
  TESTTACR02: { atc: 'L04AD02', ingredients: 'TACROLIMUS 1 MG' }, TESTHCTZ01: { atc: 'C03AA03', ingredients: 'HYDROCHLOROTHIAZIDE 25 MG' },
  TESTEMPA01: { atc: 'A10BK03', ingredients: 'EMPAGLIFLOZIN 10 MG' },
}));
const pickN = (name: string, dx: string[], codes: string[], age = 'AGE50-59', sex: 'F' | 'M' = 'F') => supplementHints([{ ...rx(dx, codes, age), sex }], nextDrugs, real)
  .filter(hint => hint.supplement === name).map(hint => `${hint.supplement} ${hint.level}`);
assert.deepEqual(pickN('人蔘', ['E11.9'], ['TESTMETF02']), ['人蔘 不反對']);
assert.deepEqual(pickN('人蔘', ['E11.9'], ['TESTMETF02', 'TESTWARF02']), ['人蔘 謹慎']);
assert.deepEqual(pickN('人蔘', ['Z34.00'], []), ['人蔘 避免']);
assert.deepEqual(pickN('兒茶素', ['E78.5'], []), ['兒茶素 不反對']);
assert.deepEqual(pickN('兒茶素', ['E78.5', 'K76.0'], []), ['兒茶素 避免']);
assert.deepEqual(pickN('南非醉茄', ['F41.1'], []), ['南非醉茄 建議']);
assert.deepEqual(pickN('南非醉茄', [], ['TESTLORA01']), ['南非醉茄 不反對']);
assert.deepEqual(pickN('南非醉茄', [], ['TESTHYDR01']), [], 'hydroxyzine is mostly for itch');
assert.deepEqual(pickN('南非醉茄', ['F41.1'], [], 'AGE70-79'), ['南非醉茄 謹慎']);
assert.deepEqual(pickN('南非醉茄', ['F41.1', 'B18.1'], []), ['南非醉茄 避免']);
assert.deepEqual(pickN('茄紅素', ['I10'], [], 'AGE50-59', 'M'), ['茄紅素 不反對']);
assert.deepEqual(pickN('茄紅素', ['I10'], []), [], 'women do not count');
assert.deepEqual(pickN('防曬乳液', [], ['TESTTACR02']), ['防曬乳液 建議']);
assert.deepEqual(pickN('防曬乳液', [], ['TESTHCTZ01']), ['防曬乳液 不反對']);
assert.deepEqual(pickN('低 GI 飲食', ['E11.9'], []), ['低 GI 飲食 建議']);
assert.deepEqual(pickN('低 GI 飲食', [], ['TESTEMPA01']), [], 'an SGLT2 inhibitor alone does not count');
assert.deepEqual(pickN('低 GI 飲食', ['E11.9', 'F50.00'], []), ['低 GI 飲食 避免']);
// The seven decided on 2026-12-21 evening. 紅景天: tiredness is 平, an antidepressant 慎, bipolar disorder 避. 精胺酸: a pressure ulcer is
// 可, an acute heart attack 避. 葡萄籽: high cholesterol is 平, warfarin 慎. 低嘌呤飲食: gout or allopurinol is 可. 血壓計: hypertension or an
// ARB is 可, atrial fibrillation 平, dialysis 慎, diabetes only with two or more glucose-lowering drugs. 血糖機: insulin or a sulfonylurea is
// 可, type 2 diabetes 平, an SGLT2 inhibitor alone not. 肌醇: polycystic ovaries is 可, male infertility 平 for men only, lithium 慎.
const batchDrugs = new Map<string, DrugInfo>(Object.entries({
  TESTSERT01: { atc: 'N06AB06', ingredients: 'SERTRALINE 50 MG' }, TESTWARF03: { atc: 'B01AA03', ingredients: 'WARFARIN 1 MG' },
  TESTALLO01: { atc: 'M04AA01', ingredients: 'ALLOPURINOL 100 MG' }, TESTLOSA01: { atc: 'C09CA01', ingredients: 'LOSARTAN 50 MG' },
  TESTMETF03: { atc: 'A10BA02', ingredients: 'METFORMIN HCL 500 MG' }, TESTGLIC01: { atc: 'A10BB09', ingredients: 'GLICLAZIDE 30 MG' },
  TESTINSU01: { atc: 'A10AE04', ingredients: 'INSULIN GLARGINE 100 IU/ML' }, TESTEMPA02: { atc: 'A10BK03', ingredients: 'EMPAGLIFLOZIN 10 MG' },
  TESTLITH01: { atc: 'N05AN01', ingredients: 'LITHIUM CARBONATE 300 MG' },
}));
const pickB = (name: string, dx: string[], codes: string[], age = 'AGE50-59', sex: 'F' | 'M' = 'F') => supplementHints([{ ...rx(dx, codes, age), sex }], batchDrugs, real)
  .filter(hint => hint.supplement === name).map(hint => `${hint.supplement} ${hint.level}`);
assert.deepEqual(pickB('紅景天', ['R53.83'], []), ['紅景天 不反對']);
assert.deepEqual(pickB('紅景天', ['F32.9'], ['TESTSERT01']), ['紅景天 謹慎']);
assert.deepEqual(pickB('紅景天', ['F31.9'], []), ['紅景天 避免']);
assert.deepEqual(pickB('精胺酸', ['L89.152'], []), ['精胺酸 建議']);
assert.deepEqual(pickB('精胺酸', ['I10', 'I21.9'], []), ['精胺酸 避免']);
assert.deepEqual(pickB('葡萄籽', ['E78.5'], []), ['葡萄籽 不反對']);
assert.deepEqual(pickB('葡萄籽', ['E78.5'], ['TESTWARF03']), ['葡萄籽 謹慎']);
assert.deepEqual(pickB('低嘌呤飲食', ['M10.9'], []), ['低嘌呤飲食 建議']);
assert.deepEqual(pickB('低嘌呤飲食', [], ['TESTALLO01']), ['低嘌呤飲食 建議']);
assert.deepEqual(pickB('血壓計', ['I10'], []), ['血壓計 建議']);
assert.deepEqual(pickB('血壓計', [], ['TESTLOSA01']), ['血壓計 建議']);
assert.deepEqual(pickB('血壓計', ['I48.91'], []), ['血壓計 不反對']);
assert.deepEqual(pickB('血壓計', ['I10', 'N18.6'], []), ['血壓計 謹慎']);
assert.deepEqual(pickB('血壓計', [], ['TESTMETF03']), [], 'one glucose-lowering drug alone does not count');
assert.deepEqual(pickB('血壓計', [], ['TESTMETF03', 'TESTGLIC01']), ['血壓計 不反對']);
assert.deepEqual(pickB('血糖機', [], ['TESTINSU01']), ['血糖機 建議']);
assert.deepEqual(pickB('血糖機', [], ['TESTGLIC01']), ['血糖機 建議']);
assert.deepEqual(pickB('血糖機', ['E11.9'], []), ['血糖機 不反對']);
assert.deepEqual(pickB('血糖機', [], ['TESTEMPA02']), [], 'an SGLT2 inhibitor alone does not count');
assert.deepEqual(pickB('肌醇', ['E28.2'], []), ['肌醇 建議']);
assert.deepEqual(pickB('肌醇', ['N46.9'], [], 'AGE30-39', 'M'), ['肌醇 不反對']);
assert.deepEqual(pickB('肌醇', ['N46.9'], [], 'AGE30-39', 'F'), [], 'male infertility counts for men only');
assert.deepEqual(pickB('肌醇', ['E28.2'], ['TESTLITH01']), ['肌醇 謹慎']);
// 口腔清潔 decided on 2026-12-22 (toothbrush, interdental cleaning, fluoride toothpaste, mouthwash, denture care as one item):
// Sjögren's or periodontitis is 可, diabetes and coronary disease 平, an inhaled corticosteroid 平 (rinse after use),
// hypertension alone and amlodipine alone not; it has no 慎 or 避 rows.
const oralDrugs = new Map<string, DrugInfo>(Object.entries({
  TESTMETF04: { atc: 'A10BA02', ingredients: 'METFORMIN HCL 500 MG' }, TESTBUDE01: { atc: 'R03AK07', ingredients: 'BUDESONIDE 160 MCG+FORMOTEROL 4.5 MCG' },
  TESTAMLO01: { atc: 'C08CA01', ingredients: 'AMLODIPINE 5 MG' }, TESTNIFE01: { atc: 'C08CA05', ingredients: 'NIFEDIPINE 30 MG' },
  TESTDONE01: { atc: 'N06DA02', ingredients: 'DONEPEZIL HCL 5 MG' },
}));
const pickO = (dx: string[], codes: string[]) => supplementHints([rx(dx, codes)], oralDrugs, real)
  .filter(hint => hint.supplement === '口腔清潔').map(hint => `${hint.supplement} ${hint.level}`);
assert.deepEqual(pickO(['M35.00'], []), ['口腔清潔 建議']);
assert.deepEqual(pickO(['K05.30'], []), ['口腔清潔 建議']);
assert.deepEqual(pickO([], ['TESTMETF04']), ['口腔清潔 不反對']);
assert.deepEqual(pickO(['I25.10'], []), ['口腔清潔 不反對']);
assert.deepEqual(pickO([], ['TESTDONE01']), ['口腔清潔 不反對']);
assert.deepEqual(pickO(['J45.909'], ['TESTBUDE01']), ['口腔清潔 不反對']);
assert.deepEqual(pickO([], ['TESTNIFE01']), ['口腔清潔 不反對']);
assert.deepEqual(pickO(['I10'], ['TESTAMLO01']), [], 'hypertension and amlodipine alone do not count');
// 防跌輔具 decided on 2026-12-31 (non-slip mats, grab bars, night lights, non-slip shoes, canes and walkers, hip protectors as one item):
// a fall or fragility fracture and knee or hip osteoarthritis are 可; Parkinson's, and age 65+ with a sedative, are 平;
// 80+ alone is 平 (check gait); 70–79 alone and a sedative under 65 are not; it has no 慎 or 避 rows.
const fallDrugs = new Map<string, DrugInfo>(Object.entries({
  TESTZOLP01: { atc: 'N05CF02', ingredients: 'ZOLPIDEM TARTRATE 10 MG' }, TESTCHLZ01: { atc: 'M03BB03', ingredients: 'CHLORZOXAZONE 200 MG' }, TESTLEVO01: { atc: 'N04BA02', ingredients: 'LEVODOPA 100 MG+CARBIDOPA 25 MG' },
}));
const pickF = (dx: string[], codes: string[], age = 'AGE40-49') => supplementHints([rx(dx, codes, age)], fallDrugs, real)
  .filter(hint => hint.supplement === '防跌輔具').map(hint => `${hint.supplement} ${hint.level}`);
assert.deepEqual(pickF(['S72.001A'], []), ['防跌輔具 建議']);
assert.deepEqual(pickF(['M17.11'], []), ['防跌輔具 建議']);
assert.deepEqual(pickF([], ['TESTLEVO01']), ['防跌輔具 不反對']);
assert.deepEqual(pickF([], ['TESTZOLP01'], 'AGE65-69'), ['防跌輔具 不反對']);
assert.deepEqual(pickF([], ['TESTZOLP01']), [], 'a sedative under 65 does not count');
assert.deepEqual(pickF([], ['TESTCHLZ01'], 'AGE65-69'), ['防跌輔具 不反對']);
assert.deepEqual(pickF([], ['TESTCHLZ01']), [], 'a muscle relaxant under 65 does not count');
assert.deepEqual(pickF([], [], 'AGE80-89'), ['防跌輔具 不反對']);
assert.deepEqual(pickF([], [], 'AGE70-79'), [], 'age 70-79 alone does not count');
console.log('supplement hints passed');
