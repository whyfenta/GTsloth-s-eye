import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import { ruleTable } from '../src/rx-check';

const rules = JSON.parse(readFileSync(new URL('../public/assets/rx/rules.json', import.meta.url), 'utf8'));
const hintRows = ruleTable('保健品,編號,等級,情境,條件類型,條件,提示,依據\n測試品,TEST1,不反對,測試情境,診斷,K59.0,,');

const { fetch: originalFetch } = globalThis;
try {
  for (const outcome of ['success', 'network-failure', 'invalid-table']) {
    // Isolate each case's module cache; no real network or prescription is used.
    const { loadRxData, loadSupplementHints } = await import(`../src/rx-data.ts?case=${outcome}`) as typeof import('../src/rx-data');
    let finishHints!: (response: Response) => void;
    let failHints!: (error: Error) => void;
    const optional = new Promise<Response>((resolve, reject) => { finishHints = resolve; failHints = reject; });
    const requests: string[] = [];
    globalThis.fetch = async (input) => {
      const path = String(input).split('/').at(-1)!;
      requests.push(path);
      if (path === 'supplements.json') return optional;
      if (path === 'rules.json') return Response.json(rules);
      if (path === 'drugs.json') return Response.json({ dataDate: 'synthetic', ingredients: [], drugs: {} });
      if (path === 'icd10cm.json') return Response.json({ version: 'synthetic', codes: {}, deleted: {} });
      throw new Error(`Unexpected request: ${path}`);
    };

    const core = loadRxData();
    const hints = loadSupplementHints();
    assert.equal(loadSupplementHints(), hints);
    assert.equal(loadRxData(), core);
    assert.deepEqual([...requests].sort(), ['drugs.json', 'icd10cm.json', 'rules.json', 'supplements.json']);
    let hintsSettled = false;
    void hints.then(() => { hintsSettled = true; });
    const ready = await Promise.race([core, setImmediate('still waiting' as const)]);
    assert.notEqual(ready, 'still waiting', 'the prescription data must be ready before the optional response');
    assert.equal(hintsSettled, false);
    const data = await core;
    assert.equal(data.drugDate, 'synthetic');
    assert.equal(data.icdVersion, 'synthetic');
    assert.equal(data.supplements, undefined);

    if (outcome === 'network-failure') failHints(new Error('mock offline'));
    else finishHints(Response.json(outcome === 'success' ? { rows: hintRows } : {}));
    assert.equal((await hints)?.length, outcome === 'success' ? 1 : undefined);
    assert.equal(await loadRxData(), data, 'optional completion does not change the cached data');
  }
} finally {
  globalThis.fetch = originalFetch;
}
console.log('rx-data: core loads independently of delayed, failed, or malformed optional hints');
