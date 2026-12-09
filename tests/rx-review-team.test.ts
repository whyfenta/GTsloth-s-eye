import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { agreedWithComment, cleanLinks, closed, done, inReviewBatch, inReviewCategory, inMyReviewList, inReviewTab, linkLabel, linksText, mergeVotes, parseLinks, preReviewer, proposalItem, reviewBatches, reviewChoiceLabel, reviewerId, splitVotes, stale, tally, teamState, teamStatus, teamVotesFor, voteRequest, votesFor, REVIEW_FORMAT, type Item, type Vote } from '../src/review-model';
import { ruleId } from '../src/rx-ids';
import { proposalProblems, proposalsCsv, proposalsOfRows, publishedProposals, PROPOSAL_COLUMNS, PROPOSALS_FORMAT, type Proposal } from '../src/rx-proposals';

// The review page's model, the weekly proposals, and docs/rx-review-apps-script.gs run against small fakes of the Google services.
const item = (changes: Partial<Item> = {}): Item => ({ id: 'C56', table: 'cautions', batch: '2026-11-10', changed: '2026-11-10T00:00:00.000Z', basis: 'Beers 2023 表 3', flags: [], hits: null, ...changes });
const vote = (d: Vote['d'], t = '2026-11-11T01:00:00.000Z', c = ''): Vote => ({ d, c, t });

// A decision counts only if it was made after the rule last changed; a closed item needs nobody.
assert.equal(done(item(), undefined), false);
assert.equal(done(item(), vote('同意')), true);
assert.equal(done(item(), vote('', '2026-11-11T01:00:00.000Z', '只寫意見')), false);
assert.equal(stale(item(), vote('同意', '2026-11-09T00:00:00.000Z')), true);
assert.equal(done(item(), vote('同意', '2026-11-09T00:00:00.000Z')), false);
assert.equal(closed(item({ approved: { at: '2026-11-12', n: 2 } })), true);
assert.equal(done(item({ outcome: '依意見改成灰色' }), undefined), true);

// The team: enough agree and nobody objects → 達門檻; one objection or opinion → 有分歧; stale votes are not counted.
const votes = { a: vote('同意'), b: vote('同意', '2026-11-11T02:00:00.000Z', '同意，但提示可以短一點') };
assert.equal(teamStatus(item(), {}, 2), '未審');
assert.equal(teamStatus(item(), { a: vote('同意') }, 2), '審核中');
assert.equal(teamStatus(item(), votes, 2), '達門檻');
assert.equal(teamStatus(item(), votes, 3), '審核中');
assert.equal(teamStatus(item(), { ...votes, c: vote('其他意見') }, 2), '有分歧');
assert.equal(teamStatus(item(), { ...votes, c: vote('不同意') }, 2), '有分歧');
assert.equal(teamStatus(item(), { a: vote('同意'), b: vote('同意', '2026-11-01T00:00:00.000Z') }, 2), '審核中', 'a vote from before the change does not count');
assert.equal(teamStatus(item({ approved: { at: '2026-11-12', n: 2 } }), { c: vote('不同意') }, 2), '已結案');
assert.equal(teamStatus(item(), { a: vote('同意') }, 0), '達門檻', 'a quorum below 1 is 1');
// Agreed with a comment: often a condition, so the owner reads it before closing; the status stays 達門檻. Stale votes and objections are not counted.
assert.deepEqual(agreedWithComment(item(), votes), ['b']);
assert.deepEqual(agreedWithComment(item(), { a: vote('同意'), c: vote('不同意', '2026-11-11T01:00:00.000Z', '不行'), d: vote('同意', '2026-11-01T00:00:00.000Z', '舊的') }), []);
assert.deepEqual(tally(item(), votes), { 同意: ['a', 'b'], 不同意: [], 其他意見: [], comments: [{ who: 'b', d: '同意', c: '同意，但提示可以短一點' }] });

// An AI pre-review (name contains 預審) is kept apart: its opinion makes no split, its agreement does not reach the quorum.
assert.deepEqual([preReviewer('Codex-Sol預審'), preReviewer('王藥師'), preReviewer(undefined)], [true, false, false]);
const names: Record<string, string> = { a: '王藥師', b: '李藥師', x: 'Codex-Sol預審' };
const withPre = splitVotes({ a: vote('同意'), x: vote('其他意見', undefined, 'AI 預審：需補原文') }, who => preReviewer(names[who]));
assert.deepEqual(Object.keys(withPre.team), ['a']);
assert.deepEqual(Object.keys(withPre.pre), ['x']);
assert.equal(teamStatus(item(), withPre.team, 2), '審核中', 'the pre-review opinion is not a split');
assert.equal(teamStatus(item(), splitVotes({ a: vote('同意'), x: vote('同意') }, who => preReviewer(names[who])).team, 2), '審核中', 'nor does its agreement count toward the quorum');

// Current AI advice stays available while the team still needs to review; the personal vote still counts as done.
assert.equal(inMyReviewList(item(), vote('同意'), '審核中', true), true);
assert.equal(done(item(), vote('同意')), true);
assert.equal(inMyReviewList(item(), vote('同意'), '有分歧', true), true);
assert.equal(inMyReviewList(item(), vote('同意'), '審核中', false), false);
assert.equal(inMyReviewList(item(), vote('同意'), '達門檻', true), false);
assert.equal(inMyReviewList(item(), undefined, '達門檻', true), true, 'still waiting on this reviewer personally');
assert.equal(inMyReviewList(item({ outcome: '照原樣結案' }), undefined, '已結案', true), false);

// Evidence links: one a line, a short label then an https address; anything else is counted and not kept.
const typed = parseLinks('仿單：https://mcp.fda.gov.tw/im_detail/A123\n\nhttps://www.nice.org.uk/guidance/ng28?x=1#s2\nFDA label https://www.accessdata.fda.gov/a.pdf\n'
  + 'http://insecure.example\njavascript:alert(1)\n看這裡 https://a.example/ 和 https://b.example/\nhttps://user@evil.example/\nhttps://mcp.fda.gov.tw/im_detail/A123');
assert.deepEqual(typed.links, [{ t: '仿單', u: 'https://mcp.fda.gov.tw/im_detail/A123' }, { t: '', u: 'https://www.nice.org.uk/guidance/ng28?x=1#s2' }, { t: 'FDA label', u: 'https://www.accessdata.fda.gov/a.pdf' }]);
assert.equal(typed.bad, 4, 'http, javascript:, two addresses on a line and an address with a user name are not kept; the repeated one is kept once');
assert.equal(linksText(typed.links), '仿單 https://mcp.fda.gov.tw/im_detail/A123\nhttps://www.nice.org.uk/guidance/ng28?x=1#s2\nFDA label https://www.accessdata.fda.gov/a.pdf');
assert.deepEqual(parseLinks(linksText(typed.links)).links, typed.links, 'the box shows the links so they read back the same');
assert.deepEqual(parseLinks(Array.from({ length: 12 }, (_, n) => `https://e.example/${n}`).join('\n')), { links: Array.from({ length: 10 }, (_, n) => ({ t: '', u: `https://e.example/${n}` })), bad: 2 });
assert.deepEqual([linkLabel(typed.links[0]), linkLabel(typed.links[1]), linkLabel({ t: '', u: 'https://example.com/' })], ['仿單', 'nice.org.uk/…', 'example.com']);
assert.deepEqual(cleanLinks([{ t: '仿單', u: 'https://a.example/x' }, { t: 1, u: 'https://b.example/' }, { u: 'javascript:alert(1)' }, null, { t: 'x', u: 'https://a.example/x' }]),
  [{ t: '仿單', u: 'https://a.example/x' }, { t: '', u: 'https://b.example/' }]);
assert.deepEqual(cleanLinks('https://a.example/'), []);
// A vote with only links is an opinion to show, not a decision; the links travel with the vote, and none means no `l` at all.
const linked: Vote = { d: '', c: '', t: '2026-11-11T01:00:00.000Z', l: [{ t: '仿單', u: 'https://a.example/x' }] };
assert.deepEqual(tally(item(), { a: linked }).comments, [{ who: 'a', d: '', c: '', l: linked.l }]);
assert.equal(teamStatus(item(), { a: linked }, 2), '未審');
assert.deepEqual(voteRequest('x', { id: 'a', name: '王' }, { C1: linked, C2: vote('同意') }).votes, [{ id: 'C1', d: '', c: '', t: linked.t, l: linked.l }, { id: 'C2', d: '同意', c: '', t: '2026-11-11T01:00:00.000Z' }]);
const linkAnswer = teamState({ ok: true, links: true, votes: { C1: { a: { ...linked, l: [...linked.l!, { t: '', u: 'data:text/html,x' }] } } } });
assert.ok(!('error' in linkAnswer));
assert.deepEqual([linkAnswer.linksSaved, linkAnswer.votes.C1.a.l], [true, linked.l], 'a link that is not https is dropped from what the sheet answers');

// Two devices of one reviewer: the later vote stands on each item.
assert.deepEqual(mergeVotes({ C56: vote('不同意', '2026-11-11T03:00:00.000Z'), C57: vote('同意', '2026-11-11T00:00:00.000Z') }, { C57: vote('其他意見', '2026-11-11T05:00:00.000Z'), C58: vote('同意') }),
  { C56: vote('不同意', '2026-11-11T03:00:00.000Z'), C57: vote('其他意見', '2026-11-11T05:00:00.000Z'), C58: vote('同意') });
assert.match(reviewerId(), /^[0-9a-z]{16}$/);
assert.notEqual(reviewerId(), reviewerId());

// What the network answers is checked before it is used.
assert.deepEqual(teamState(null), { error: '回應格式不對' });
assert.deepEqual(teamState({ ok: false, error: 'code' }), { error: '團隊代碼不對' });
const answered = teamState({ ok: true, quorum: 3, reviewers: { a: '王藥師', b: 7 }, votes: { C56: { a: vote('同意'), b: { d: '亂寫', c: '', t: '' } }, C57: 'x' }, proposals: 'x' });
assert.deepEqual(answered, { quorum: 3, reviewers: { a: '王藥師' }, votes: { C56: { a: vote('同意') } }, proposals: [], skipped: 0, proposalProblem: '', linksSaved: false });
assert.equal((teamState({ ok: true, proposalProblem: '沒有 Drive 權限' }) as { proposalProblem: string }).proposalProblem, '沒有 Drive 權限');
assert.equal((teamState({ ok: true }) as { quorum: number }).quorum, 2);

// Proposals: ids, kinds, a rule's row, evidence; and nothing from a sample.
const proposal = (changes: Partial<Proposal> = {}): Proposal => ({ id: 'P20261116-01', kind: '新增規則', title: 'Pentoxifylline 配慢性腎病', file: 'indications',
  row: 'C04AD03,Pentoxifylline,N18 E11.2,常見仿單外,蛋白尿', evidence: '7 次、4 家院所；同時出現的診斷 N18 ×4', basis: '常見仿單外（待藥師判斷）', trial: '灰→無提示 3 張，沒有其他改變', note: '', ...changes });
assert.deepEqual(proposalProblems(proposal()), []);
assert.deepEqual(proposalProblems(proposal({ kind: '資料品質', file: '', row: '', trial: '', title: '某院所的 4 碼科別被截成 2 碼' })), []);
const problemOf = (changes: Partial<Proposal>) => proposalProblems(proposal(changes)).join('；');
assert.match(problemOf({ id: 'P1' }), /編號/);
assert.match(problemOf({ kind: '隨便' as Proposal['kind'] }), /類型/);
assert.match(problemOf({ file: 'rules' }), /檔案/);
assert.match(problemOf({ row: '' }), /整列內容/);
assert.match(problemOf({ evidence: '' }), /證據/);
assert.match(problemOf({ trial: '' }), /試跑/);
assert.match(problemOf({ evidence: '行 12：0000000000;2;04;;SEXM;AGE70-79;AB;1151101;;28;A12;E119#;;;TESTCODE01;1;QD;PO;28;' }), /樣本行/);
assert.match(problemOf({ evidence: '院所 0000000000 有 3 張' }), /院所代碼/);
assert.match(problemOf({ note: '那張是 AGE70-79 的女性' }), /年齡層/);
assert.match(problemOf({ title: 'x'.repeat(121) }), /超過 120 字/);
assert.match(problemOf({ note: '第一行\n第二行' }), /換行/);
assert.throws(() => proposalsCsv([proposal(), proposal()]), /編號重複/);
assert.throws(() => proposalsCsv([proposal({ evidence: '' })]), /P20261116-01：沒有證據/);
// The CSV and back: quotes around a row with commas, an apostrophe before what a sheet would read as a formula or a number.
const csv = proposalsCsv([proposal(), proposal({ id: 'P20261116-02', kind: '待決定', file: '', row: '', trial: '', title: '=開頭的標題', evidence: '12' })]);
assert.equal(csv.split('\n')[0], PROPOSAL_COLUMNS.join(','));
assert.ok(csv.includes('"C04AD03,Pentoxifylline,N18 E11.2,常見仿單外,蛋白尿"'));
assert.ok(csv.includes("'=開頭的標題") && csv.includes(",'12,"));
const rows = [[...PROPOSAL_COLUMNS], ['P20261116-01', '新增規則', 'Pentoxifylline 配慢性腎病', 'indications', 'C04AD03,Pentoxifylline,N18 E11.2,常見仿單外,蛋白尿', '7 次、4 家院所', '常見仿單外', '灰→無提示 3 張', ''],
  ['P20261116-02', '待決定', "'=開頭的標題", '', '', '12', '待藥師判斷', '', ''], ['亂寫', '', '', '', '', '', '', '', ''], ['', '', '', '', '', '', '', '', '']];
const back = proposalsOfRows(rows);
assert.deepEqual([back.proposals.map(p => p.id), back.skipped, back.proposals[1].title], [['P20261116-01', 'P20261116-02'], 1, '=開頭的標題']);
assert.deepEqual(proposalsOfRows('x'), { proposals: [], skipped: 0 });
const asItem = proposalItem(back.proposals[0]);
assert.deepEqual([asItem.table, asItem.batch, closed(asItem), done(asItem, vote('同意', '2020-01-01T00:00:00.000Z'))], ['proposals', '20261116', false, true]);
assert.equal(proposalItem(back.proposals[0], { status: '已採用', decided: '2026-11-18', note: '加成 I97' }).outcome, '已採用（2026-11-18）：加成 I97');

// Clinical interactions can use either a complete caution row or a description of work needed before activation.
const clinical = proposal({ id: 'P20261116-03', kind: '臨床併用', file: 'cautions',
  row: '新1,臨床,C03DA01,,同處方,C09CA03,黃,"確認血鉀,評估腎功能",仿單警語' });
assert.deepEqual(proposalProblems(clinical), []);
assert.match(problemOf({ ...clinical, file: 'settings' }), /臨床併用要填/);
assert.match(problemOf({ ...clinical, row: clinical.row.replace('同處方', '診斷') }), /臨床併用要填/);
const clinicalCheck = proposal({ id: 'P20261116-04', kind: '臨床併用', file: '', row: '', trial: '' });
assert.deepEqual(proposalProblems(clinicalCheck), []);
const clinicalItem = proposalItem(clinical);
assert.equal(inReviewCategory(clinicalItem, '臨床'), true);
assert.deepEqual(clinicalItem.kinds, ['併用']);
assert.equal(inReviewCategory(clinicalItem, '規則提案'), false);
assert.equal(inReviewCategory(asItem, '規則提案'), true);
assert.equal(reviewChoiceLabel(clinicalItem, '同意'), '同意');
assert.equal(reviewChoiceLabel(asItem, '同意'), '採用');
assert.equal(done(clinicalItem, vote('同意')), true);
assert.equal(inReviewCategory(proposalItem(clinicalCheck), '臨床'), true);
// Exercise the same predicates used for the counts and the list, including the Taipei date boundary and a pending vote.
const utcBeforeTaipeiMidnight = new Date('2026-11-30T15:59:59Z');
const taipeiMidnight = new Date('2026-11-30T16:00:00Z');
const greyInteraction = proposalItem({ ...clinical, id: 'P20261116-05', row: clinical.row.replace(',黃,', ',灰,') });
const clinicalWithoutLevel = proposalItem(clinicalCheck);
const pending = [clinicalItem, greyInteraction, clinicalWithoutLevel, asItem];
assert.equal(clinicalItem.batch, '2026-11-16');
assert.deepEqual(pending.filter(item => inReviewBatch(item, 'new', utcBeforeTaipeiMidnight)).map(item => item.id),
  [clinicalItem.id, greyInteraction.id, clinicalWithoutLevel.id]);
assert.equal(inReviewBatch(clinicalItem, 'old', taipeiMidnight), true);
assert.equal(inReviewBatch(clinicalItem, clinicalItem.batch), true);
assert.equal(inReviewBatch(asItem, clinicalItem.batch), false);
assert.deepEqual(pending.filter(item => inReviewTab(item, 'yellow')).map(item => item.id), [clinicalItem.id]);
const redInteraction = proposalItem({ ...clinical, row: clinical.row.replace(',黃,', ',紅,') });
assert.equal(inReviewTab(redInteraction, 'red'), true);
assert.equal(inReviewTab(item({ level: '黃' }), 'yellow'), true);
const reviewerVotes: Record<string, Vote> = { [clinicalItem.id]: vote('同意') };
assert.equal(pending.filter(item => inReviewTab(item, 'yellow') && !done(item, reviewerVotes[item.id])).length, 0);
const existingBatch = { id: '2026-11-05', title: '已發布的一批' };
const clinicalBatch = { id: clinicalItem.batch, title: '臨床併用' };
assert.deepEqual(reviewBatches([existingBatch], pending), [existingBatch, clinicalBatch]);
assert.deepEqual(reviewBatches([existingBatch, clinicalBatch], pending), [existingBatch, clinicalBatch]);


// The proposals published with the site: every one could be published again, none twice, none already closed without the ledger saying so.
const publishedFile = JSON.parse(readFileSync('public/assets/rx/proposals.json', 'utf8'));
const publishedList = publishedProposals(publishedFile);
assert.equal(publishedFile.format, PROPOSALS_FORMAT);
assert.equal(publishedList.length, publishedFile.proposals.length, 'public/assets/rx/proposals.json 有不能發布的提案：請用 npm run rx-proposals -- --publish 重產');
assert.equal(new Set(publishedList.map(p => p.id)).size, publishedList.length, '提案編號重複');
assert.deepEqual(publishedProposals({ format: PROPOSALS_FORMAT, proposals: [proposal(), { ...proposal(), id: 'P20261116-02', evidence: '院所 0000000000 有 3 張' }, null] }).map(p => p.id), ['P20261116-01']);
assert.deepEqual(publishedProposals({ format: 'x', proposals: [proposal()] }), []);

// The team's sheet.
type Row = string[];
class FakeSheet {
  rows: Row[] = [];
  constructor(public name: string) {}
  getName() { return this.name; }
  setName(name: string) { this.name = name; }
  getLastRow() { let n = this.rows.length; while (n && !this.rows[n - 1].some(Boolean)) n--; return n; }
  setFrozenRows() {}
  deleteRows(at: number, count: number) { this.rows.splice(at - 1, count); }
  getDataRange() { const values = () => this.rows.slice(0, this.getLastRow()).map(row => [...row]); return { getValues: values, getDisplayValues: values }; }
  getRange(row: number, column: number, rows = 1, columns = 1) {
    const range = {
      setNumberFormat: () => range,
      setValues: (values: unknown[][]) => {
        assert.equal(values.length, rows); values.forEach(value => assert.equal(value.length, columns));
        values.forEach((value, i) => { const target = this.rows[row - 1 + i] ??= []; value.forEach((v, j) => { target[column - 1 + j] = String(v); }); });
        return range;
      },
      clearContent: () => { for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) if (this.rows[row - 1 + i]) this.rows[row - 1 + i][column - 1 + j] = ''; return range; },
    };
    return range;
  }
}
function load() {
  const sheets: FakeSheet[] = [new FakeSheet('工作表1')];
  const properties: Record<string, string> = {}, cache: Record<string, string> = {};
  const proposalSheets: { id: string; name: string; sheet: FakeSheet }[] = [];
  const weekly = { getFilesByType: () => { const left = [...proposalSheets]; return { hasNext: () => left.length > 0, next: () => { const file = left.shift()!; return { getName: () => file.name, getId: () => file.id }; } }; } };
  const root = { getFoldersByName: (name: string) => { let used = name !== '每週檢查'; return { hasNext: () => !used, next: () => { used = true; return weekly; } }; } };
  const book = {
    getId: () => 'BOOK', getSheets: () => sheets, getSheetByName: (name: string) => sheets.find(s => s.name === name) ?? null,
    insertSheet: (name: string) => { const created = new FakeSheet(name); sheets.push(created); return created; },
    setActiveSheet: (sheet: FakeSheet) => { active = sheet; },
    moveActiveSheet: (position: number) => { sheets.splice(sheets.indexOf(active!), 1); sheets.splice(position - 1, 0, active!); },
  };
  let active: FakeSheet | undefined;
  const logs: string[] = [], asked: string[] = [];
  const drive = { denied: false };
  let uuid = 0;
  const context = vm.createContext({
    SpreadsheetApp: { getActiveSpreadsheet: () => book, openById: (id: string) => ({ getSheets: () => [proposalSheets.find(file => file.id === id)!.sheet] }) },
    DriveApp: { getFileById: () => { if (drive.denied) throw new Error('You do not have permission to call DriveApp.getFileById'); return { getParents: () => ({ next: () => root }) }; } },
    ScriptApp: { AuthMode: { FULL: 'FULL' }, requireAllScopes: (mode: string) => { asked.push(mode); } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (name: string) => properties[name] ?? null, setProperty: (name: string, value: string) => { properties[name] = value; } }) },
    CacheService: { getScriptCache: () => ({ get: (key: string) => cache[key] ?? null, put: (key: string, value: string) => { cache[key] = value; }, remove: (key: string) => { delete cache[key]; } }) },
    Utilities: { formatDate: () => '2026-11-11 09:00:00', getUuid: () => `${String(++uuid).padStart(8, '0')}-1a2b-3c4d-5e6f-778899aabbcc` },
    Session: { getScriptTimeZone: () => 'Asia/Taipei' },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { createTextOutput: (text: string) => ({ setMimeType: () => text }), MimeType: { JSON: 'JSON' } },
    MimeType: { GOOGLE_SHEETS: 'sheets' },
    Logger: { log: (text: string) => logs.push(text) },
  });
  vm.runInContext(readFileSync('docs/rx-review-apps-script.gs', 'utf8'), context);
  const call = <T>(name: string, ...args: unknown[]) => (vm.runInContext(name, context) as (...a: unknown[]) => T)(...args);
  const addProposals = (name: string, values: Row[]) => { const sheet = new FakeSheet(name); sheet.rows = values; proposalSheets.push({ id: `P${proposalSheets.length}`, name, sheet }); delete cache.state; };
  return { call, sheets, properties, logs, asked, drive, cache, addProposals, sheet: (name: string) => sheets.find(s => s.name === name)! };
}
// The page counts a vote kept under a rule's old number on the rule as the catalog numbers it (src/rx-ids.ts), and back.
assert.deepEqual(votesFor({ C17: vote('同意', '2026-11-11T01:00:00.000Z'), 'C-017': vote('不同意', '2026-11-11T02:00:00.000Z'), P1: vote('同意') }, ['C-017', 'P1']),
  { 'C-017': vote('不同意', '2026-11-11T02:00:00.000Z'), P1: vote('同意') });
assert.deepEqual(votesFor({ 'C-017': vote('同意') }, ['C17']), { C17: vote('同意') }, 'a catalog still on the old numbers');
assert.deepEqual(votesFor({ C99: vote('同意') }, ['C-017']), { C99: vote('同意') }, 'a vote for no rule in the catalog stays as it was');
assert.deepEqual(teamVotesFor({ C17: { a: vote('同意', '2026-11-11T01:00:00.000Z'), b: vote('同意') }, 'C-017': { a: vote('不同意', '2026-11-11T02:00:00.000Z') } }, ['C-017']),
  { 'C-017': { a: vote('不同意', '2026-11-11T02:00:00.000Z'), b: vote('同意') } });
const gs = load();
const get = (code?: string) => JSON.parse(gs.call<string>('doGet', { parameter: code === undefined ? {} : { code } }));
const post = (record: unknown) => JSON.parse(gs.call<string>('doPost', { postData: { contents: typeof record === 'string' ? record : JSON.stringify(record) } }));

// Before setup() there is no code, so nobody gets in, whatever they send.
assert.deepEqual(get(''), { ok: false, error: 'code' });
assert.deepEqual(get(), { ok: false, error: 'code' });
gs.call('setup'); gs.call('setup');
assert.deepEqual(gs.sheets.map(s => s.name), ['統計', '票', '審核者'], '統計 is the first sheet, however often setup() runs');
const code = gs.properties.TEAM_CODE;
assert.match(code, /^[0-9a-z]{16}$/);
assert.equal(gs.logs.filter(line => line.includes(code)).length, 2, 'setup() run again keeps the code');
assert.deepEqual(get('wrongwrongwrong1'), { ok: false, error: 'code' });
assert.deepEqual(get(code), { ...get(code), ok: true, quorum: 2, reviewers: {}, votes: {}, proposals: [], proposalProblem: '' });
assert.deepEqual(gs.asked, ['FULL', 'FULL'], 'setup() asks for every permission the script uses');
assert.ok(gs.logs.some(line => line === '提案表：讀得到 0 份'));

// The page's own request is what the script accepts.
const wang = { id: 'aaaaaaaaaaaaaaaa', name: '王藥師' }, lee = { id: 'bbbbbbbbbbbbbbbb', name: '李藥師' };
const request = voteRequest(code, wang, { 'C-056': vote('同意'), 'C-057': vote('不同意', '2026-11-11T01:05:00.000Z', '=不同意：國內仿單沒有這條') });
assert.equal(request.format, REVIEW_FORMAT);
assert.deepEqual(post(request), { ok: true, saved: 2 });
assert.deepEqual(post(voteRequest(code, lee, { 'C-056': vote('同意', '2026-11-11T02:00:00.000Z'), P1: vote('其他意見', '2026-11-11T02:00:00.000Z', '需要更多樣本') })), { ok: true, saved: 2 });
let state = get(code);
assert.deepEqual(state.reviewers, { [wang.id]: '王藥師', [lee.id]: '李藥師' });
assert.deepEqual(state.votes['C-056'], { [wang.id]: vote('同意'), [lee.id]: vote('同意', '2026-11-11T02:00:00.000Z') });
assert.equal(state.votes['C-057'][wang.id].c, '=不同意：國內仿單沒有這條', 'a comment that looks like a formula comes back as written');
assert.equal(gs.sheet('票').rows[2][5], "'=不同意：國內仿單沒有這條", 'and is stored so the sheet does not run it');
const read = teamState(state);
assert.ok(!('error' in read));
assert.equal(teamStatus(item(), read.votes['C-056'], read.quorum), '達門檻');
assert.equal(teamStatus(item({ id: 'C-057' }), read.votes['C-057'], read.quorum), '有分歧');

// A later vote replaces the earlier one in place; an older copy does not undo it; a cleared vote disappears; a new name follows.
assert.deepEqual(post(voteRequest(code, { ...wang, name: '王大明藥師' }, { 'C-056': vote('其他意見', '2026-11-11T03:00:00.000Z', '改灰色') })), { ok: true, saved: 1 });
assert.deepEqual(post(voteRequest(code, wang, { 'C-056': vote('同意') })), { ok: true, saved: 0 });
assert.deepEqual(post(voteRequest(code, lee, { P1: vote('', '2026-11-11T04:00:00.000Z') })), { ok: true, saved: 1 });
state = get(code);
assert.equal(gs.sheet('票').rows.length, 5, 'one row per reviewer and item');
assert.deepEqual(state.votes['C-056'][wang.id], vote('其他意見', '2026-11-11T03:00:00.000Z', '改灰色'));
assert.equal(state.votes.P1, undefined);
assert.equal(state.reviewers[wang.id], '王藥師', 'the older copy came last, so its name stands');
// 統計: one row per item with a decision or a comment.
assert.deepEqual(gs.sheet('統計').rows.slice(1).filter(row => row[0]).map(row => row.slice(0, 6)),
  [['C-056', '1', '0', '1', '王藥師：其他意見、李藥師：同意', '王藥師：改灰色'], ['C-057', '0', '1', '0', '王藥師：不同意', '王藥師：=不同意：國內仿單沒有這條']]);
// An AI pre-review gets its own column on 統計 and changes none of the counts.
const codex = { id: 'cccccccccccccccc', name: 'Codex-Sol預審' };
assert.deepEqual(post(voteRequest(code, codex, { 'C-057': vote('其他意見', '2026-11-11T05:00:00.000Z', 'AI 預審：需補國內仿單'), 'C-058': vote('同意', '2026-11-11T05:00:00.000Z') })), { ok: true, saved: 2 });
assert.deepEqual(gs.sheet('統計').rows[0], ['項目', '同意', '不同意', '其他意見', '審核者與決定', '意見', '最近一次', 'AI 預審（不計票）', '證據連結']);
assert.deepEqual(gs.sheet('統計').rows.slice(1).filter(row => row[0]).map(row => [row[0], row[1], row[2], row[3], row[4], row[7]]),
  [['C-056', '1', '0', '1', '王藥師：其他意見、李藥師：同意', ''], ['C-057', '0', '1', '0', '王藥師：不同意', 'Codex-Sol預審（其他意見）：AI 預審：需補國內仿單'], ['C-058', '0', '0', '0', '', 'Codex-Sol預審（同意）：']]);
const preRead = teamState(get(code));
assert.ok(!('error' in preRead));
assert.equal(teamStatus(item({ id: 'C-058' }), splitVotes(preRead.votes['C-058'], who => preReviewer(preRead.reviewers[who])).team, preRead.quorum), '未審');
// Evidence links: their own column on 票, read back as sent, gathered with names on 統計; a pre-review's conclusion stays short.
assert.equal(get(code).links, true, 'the answer says this script keeps links');
assert.deepEqual(gs.sheet('票').rows[0], ['收到時間', '審核者編號', '審核者', '項目', '決定', '意見', '決定時間', '連結']);
const evidence = [{ t: '=仿單', u: 'https://mcp.fda.gov.tw/im_detail/A123' }, { t: '', u: 'https://www.nice.org.uk/guidance/ng28' }];
assert.deepEqual(post(voteRequest(code, codex, { 'C-059': { d: '其他意見', c: '國內仿單未列此禁忌', t: '2026-11-11T05:30:00.000Z', l: evidence } })), { ok: true, saved: 1 });
assert.deepEqual(post(voteRequest(code, lee, { 'C-059': { d: '', c: '', t: '2026-11-11T05:40:00.000Z', l: [{ t: 'Beers 表 3', u: 'https://example.org/beers.pdf' }] } })), { ok: true, saved: 1 });
const withEvidence = get(code).votes['C-059'];
assert.deepEqual(withEvidence[codex.id], { d: '其他意見', c: '國內仿單未列此禁忌', t: '2026-11-11T05:30:00.000Z', l: evidence });
assert.deepEqual(withEvidence[lee.id], { d: '', c: '', t: '2026-11-11T05:40:00.000Z', l: [{ t: 'Beers 表 3', u: 'https://example.org/beers.pdf' }] }, 'links alone are kept');
assert.equal(gs.sheet('票').rows.find(row => row[1] === codex.id && row[3] === 'C-059')![7], "'=仿單 https://mcp.fda.gov.tw/im_detail/A123\nhttps://www.nice.org.uk/guidance/ng28");
assert.deepEqual(gs.sheet('統計').rows.find(row => row[0] === 'C-059')!.slice(1),
  ['0', '0', '0', '', '', '2026-11-11T05:40:00.000Z', 'Codex-Sol預審（其他意見）：國內仿單未列此禁忌',
    'Codex-Sol預審：=仿單 https://mcp.fda.gov.tw/im_detail/A123\nCodex-Sol預審：https://www.nice.org.uk/guidance/ng28\n李藥師：Beers 表 3 https://example.org/beers.pdf']);
for (const [links, why] of [['https://a.example/', 'not a list'], [[{ t: '', u: 'http://a.example/' }], 'http'], [[{ t: '', u: 'javascript:alert(1)' }], 'script'],
  [[{ t: 'a\nb', u: 'https://a.example/' }], 'two-line label'], [[{ t: 'x'.repeat(41), u: 'https://a.example/' }], 'long label'], [[{ t: '', u: `https://a.example/${'x'.repeat(500)}` }], 'long address'],
  [Array(11).fill({ t: '', u: 'https://a.example/' }), 'eleven']] as [unknown, string][])
  assert.deepEqual(post({ ...voteRequest(code, lee, { 'C-059': vote('同意', '2026-11-11T05:50:00.000Z') }), votes: [{ id: 'C-059', d: '同意', c: '', t: '2026-11-11T05:50:00.000Z', l: links }] }), { ok: false, error: 'links' }, why);
assert.deepEqual(post(voteRequest(code, codex, { 'C-059': vote('', '2026-11-11T06:00:00.000Z') })), { ok: true, saved: 1 });
assert.deepEqual(post(voteRequest(code, lee, { 'C-059': vote('', '2026-11-11T06:00:00.000Z') })), { ok: true, saved: 1 });
assert.equal(get(code).votes['C-059'], undefined, 'a vote cleared of its links is gone');
// Take the pre-review out again, so the rest of this test sees the sheet as before.
assert.deepEqual(post(voteRequest(code, codex, { 'C-057': vote('', '2026-11-11T06:00:00.000Z'), 'C-058': vote('', '2026-11-11T06:00:00.000Z') })), { ok: true, saved: 2 });

// Anything else is turned down, and nothing is written.
const written = gs.sheet('票').rows.length;
for (const [record, reason] of [
  [{ ...request, code: 'wrongwrongwrong1' }, 'code'], [{ ...request, version: 2 }, 'format'], [{ ...request, format: 'gtsloth-rx-samples' }, 'format'],
  [{ ...request, reviewer: { id: 'short', name: '王' } }, 'reviewer'], [{ ...request, reviewer: { id: wang.id, name: ' ' } }, 'name'], [{ ...request, reviewer: { id: wang.id, name: 'x'.repeat(31) } }, 'name'],
  [{ ...request, votes: [] }, 'votes'], [{ ...request, votes: Array(201).fill(request.votes[0]) }, 'votes'], [{ ...request, votes: [{ ...request.votes[0], id: 'C-056;DROP' }] }, 'item'],
  [{ ...request, votes: [{ ...request.votes[0], d: '批准' }] }, 'decision'], [{ ...request, votes: [{ ...request.votes[0], c: 'x'.repeat(1001) }] }, 'comment'],
  [{ ...request, votes: [{ ...request.votes[0], t: '昨天' }] }, 'time'], ['{', 'error'], ['x'.repeat(200001), 'size'],
] as [unknown, string][]) assert.deepEqual(post(record), { ok: false, error: reason });
assert.equal(gs.sheet('票').rows.length, written);

// The weekly proposals: sheets named 週檢查_YYYYMMDD（提案） in 每週檢查, newest first; other files are left alone.
gs.addProposals('週檢查_20261109（提案）', [[...PROPOSAL_COLUMNS], ['P20261109-01', '資料品質', '4 碼科別被截成 2 碼', '', '', '1 家院所、6 張', '待藥師判斷', '', '']]);
gs.addProposals('週檢查_20261116（提案）', rows);
gs.addProposals('週檢查_20261116（審閱）', [['不是提案']]);
state = get(code);
assert.deepEqual(state.proposals.map((sheet: { week: string }) => sheet.week), ['20261116', '20261109']);
const proposed = teamState(state);
assert.ok(!('error' in proposed));
assert.deepEqual([proposed.proposals.map(p => p.id), proposed.skipped], [['P20261116-01', 'P20261116-02', 'P20261109-01'], 1]);

// Without the Drive permission the votes still work and the answer says why there are no proposals; checkProposals() says so too.
gs.drive.denied = true; delete gs.cache.state;
state = get(code);
assert.deepEqual([state.ok, state.proposals, Object.keys(state.votes).length > 0], [true, [], true]);
assert.match(state.proposalProblem, /do not have permission/);
assert.throws(() => gs.call('checkProposals'), /讀不到提案表：You do not have permission/);
gs.drive.denied = false;
assert.equal(gs.call('checkProposals'), 2);
assert.ok(gs.logs.some(line => line === '提案表 2 份（20261116、20261109），共 4 項'));
assert.equal(get(code).proposalProblem, '');

// selfTest() leaves nothing behind; resetCode() shuts the old link out.
gs.call('selfTest');
assert.equal(gs.sheet('票').rows.length, written);
assert.ok(!gs.sheet('審核者').rows.some(row => row[0] === 'selftest00000000'));

// A rule's number before 115/11/21 (C60) and now (C-060) are one item (docs/reference/rx-rules.md「編號」): the sheet stores the
// current number, and 統計 and the answer count each reviewer once, the later vote standing. The script's ruleId is src/rx-ids.ts's.
for (const id of ['C17', 'C05', 'C184', 'C1000', 'I24', 'D01', 'K05', 'S02', 'SAB', 'X1', 'Q9', 'Q10', 'C-017', 'S-AB', 'P20261109-01', 'SELFTEST', 'C17黃', 'c17', ''])
  assert.equal(gs.call<string>('ruleId', id), ruleId(id), id);
{
  const zhang = { id: 'dddddddddddddddd', name: '張藥師' }, chen = { id: 'eeeeeeeeeeeeeeee', name: '陳藥師' };
  // A row kept from before, under the old number; the same reviewer votes again under the current one: replaced, not doubled.
  gs.sheet('票').rows.push(['2026-11-11 09:00:00', zhang.id, '張藥師', 'C60', '不同意', '舊的意見', '2026-11-11T07:00:00.000Z', '']);
  assert.deepEqual(post(voteRequest(code, zhang, { 'C-060': vote('同意', '2026-11-11T08:00:00.000Z') })), { ok: true, saved: 1 });
  assert.deepEqual(gs.sheet('票').rows.filter(row => row[1] === zhang.id).map(row => [row[3], row[4]]), [['C-060', '同意']]);
  // A page still on the old numbers lands on the same row, stored under the current number.
  assert.deepEqual(post(voteRequest(code, zhang, { C60: vote('其他意見', '2026-11-11T09:00:00.000Z', '改灰色') })), { ok: true, saved: 1 });
  assert.deepEqual(gs.sheet('票').rows.filter(row => row[1] === zhang.id).map(row => [row[3], row[4]]), [['C-060', '其他意見']]);
  // Two rows for one reviewer and item (an old script took the new number as another item): the later one counts, once.
  gs.sheet('票').rows.push(['2026-11-11 09:00:00', chen.id, '陳藥師', 'C61', '同意', '', '2026-11-11T07:00:00.000Z', ''],
    ['2026-11-11 10:00:00', chen.id, '陳藥師', 'C-061', '不同意', '縮小範圍', '2026-11-11T08:00:00.000Z', '']);
  assert.deepEqual(post(voteRequest(code, zhang, { 'C-062': vote('同意', '2026-11-11T09:30:00.000Z') })), { ok: true, saved: 1 });
  const stats = gs.sheet('統計').rows;
  assert.deepEqual(stats.find(row => row[0] === 'C-060')!.slice(0, 6), ['C-060', '0', '0', '1', '張藥師：其他意見', '張藥師：改灰色']);
  assert.deepEqual(stats.find(row => row[0] === 'C-061')!.slice(0, 6), ['C-061', '0', '1', '0', '陳藥師：不同意', '陳藥師：縮小範圍']);
  assert.ok(!stats.some(row => row[0] === 'C60' || row[0] === 'C61'), '統計 lists the current numbers only');
  delete gs.cache.state;
  const answer = get(code);
  assert.deepEqual([answer.votes.C61, answer.votes['C-061'][chen.id].d, answer.votes['C-060'][zhang.id].d], [undefined, '不同意', '其他意見']);
  for (const row of gs.sheet('票').rows.filter(row => row[1] === zhang.id || row[1] === chen.id)) row[4] = row[5] = '';
}
gs.call('resetCode');
assert.deepEqual(get(code), { ok: false, error: 'code' });
assert.equal(get(gs.properties.TEAM_CODE).ok, true);
console.log('review team model, weekly proposals and the team sheet script passed');
