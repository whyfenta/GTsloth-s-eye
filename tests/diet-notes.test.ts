import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ruleTable } from '../src/rx-check';
import { DIET_NOTE_ROWS, DIET_NOTES, dietNote } from '../src/diet-notes';

// Every diet in the 保健提示 table has a 飲食說明, and every note names a diet the table has, spelled exactly as there.
const names = new Set(ruleTable(readFileSync('docs/reference/supplement-hints.csv', 'utf8')).map(row => row['保健品']));
const diets = [...names].filter(name => name.includes('飲食'));
assert.equal(diets.length, 8);
assert.deepEqual([...diets].sort(), Object.keys(DIET_NOTES).sort());
for (const [name, note] of Object.entries(DIET_NOTES)) {
  for (const { key } of DIET_NOTE_ROWS) assert.ok(note[key].trim(), `${name} ${key} 空白`);
}
assert.deepEqual(DIET_NOTE_ROWS.map(row => row.label), ['餐盤', '概念', '幫助', '注意', '先確認']);
assert.equal(dietNote('益生菌'), undefined);
assert.equal(dietNote('toString'), undefined);
assert.ok(dietNote('地中海飲食(無酒)'));
console.log('diet-notes ok');
