import './review.css';
import { REVIEW_CATALOG, REVIEW_ENDPOINT, REVIEW_PROPOSALS } from './review-config';
import { createDeck } from './review-deck';
import { publishedProposals, type Proposal } from './rx-proposals';
import { CATEGORIES, KINDS } from './rx-check';
import { legacyId } from './rx-ids';
import { CATALOG_FORMAT, CHOICES, MAX_LINKS, PROPOSALS_CAT, FRESH_DAYS, REVIEW_LEVEL_TABS as LEVEL_TABS, inReviewCategory as inCat, inReviewBatch as inBatch, inReviewTab as inTab,
  reviewBatchAge, reviewBatches, reviewChoiceLabel, cleanName, closed, done, linkLabel, linksText, mergeVotes, parseLinks, preReviewer, proposalItem, reviewerId, splitVotes, stale, tally,
  agreedWithComment, inMyReviewList, teamState, teamStatus, teamVotesFor, voteRequest, votesFor, withLinks, type Catalog, type Chip, type Choice, type Item, type Link, type Reviewer, type TeamState, type TeamStatus, type Vote, type Votes } from './review-model';

// The pharmacists' review page. The rule catalog comes with the site (public/assets/rx/review.json, written by
// npm run rx-review-page); the team's votes and the weekly proposals come from the team's sheet (docs/rx-review-apps-script.gs),
// reached only with the team code in the shared link. Without a sheet or a code the page still works for one reviewer: the
// decisions stay in this browser and can be copied out.
// 紅色／黃色警示 cut across the tables: the cautions at that level, so the heavier warnings are found and reviewed first.
const TABLES: [string, string][] = [['all', '全部'], ['red', '紅色警示'], ['yellow', '黃色警示'], ['proposals', '提案'], ['indications', '適應症'], ['co', '同處方'], ['cautions', '注意事項'],
  ['specialty', '科別常用'], ['classes', '藥品分類'], ['settings', '設定'], ['questions', '待決定']];
const FILTERS: [string, string][] = [['todo', '我的待審＋預審參考'], ['all', '全部'], ['split', '有分歧'], ['agreed', '達門檻'], ['attention', '需特別注意'], ['closed', '已結案'], ['retired', '已刪除']];
/** The tabs on the bar: everything, or the cautions of one warning level. The other tables keep their names for the copied results. */
const TABS = TABLES.filter(([table]) => table === 'all' || table in LEVEL_TABS);
const BATCH_AGES = [['new', '新批次'], ['old', '舊批次']] as const;
/** Red cautions before yellow before the rest, so the heavier warnings come up first in a batch. */
const severity = (item: Item) => inTab(item, 'red') ? 2 : inTab(item, 'yellow') ? 1 : 0;
const KEYS = { me: 'gtsloth-review-me', code: 'gtsloth-review-code', votes: 'gtsloth-review-votes', mode: 'gtsloth-review-mode' };
const POLL = 60_000;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
const read = <T>(key: string): T | undefined => { try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? undefined; } catch { return undefined; } };
const keep = (key: string, value: unknown): boolean => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };

let catalog: Catalog | undefined;
let items: Item[] = [];
let haystack: Record<string, string> = {};
let batches: Catalog['batches'] = [];
let batchOrder: Record<string, number> = {};
let team: TeamState | undefined;
let teamLoading = false, teamCurrent = false;
const teamPendingLabel = () => teamLoading ? '同步中' : '未連線';
/** The open proposals that came with the site; the team's sheet may know newer ones. */
let published: Proposal[] = [];
let mine: Votes = read<Votes>(KEYS.votes) ?? {};
/** Items whose vote has not reached the sheet yet. */
const pending = new Set<string>();
let me: Reviewer = { id: '', name: '', ...read<Partial<Reviewer>>(KEYS.me) };
if (!/^[0-9a-z]{16}$/.test(me.id)) { me = { id: reviewerId(), name: cleanName(me.name ?? '') }; keep(KEYS.me, me); }
type Mode = 'deck' | 'list';
const savedMode = read<Mode>(KEYS.mode);
/** Phones open in card mode (one card at a time, a small stack a day); the reviewer's own choice is remembered. */
const view = { table: 'all', filter: 'todo', batch: '', cat: '', kind: '', q: '',
  mode: (savedMode === 'deck' || savedMode === 'list' ? savedMode : matchMedia('(max-width: 640px), (pointer: coarse)').matches ? 'deck' : 'list') as Mode };
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saving = false, renderLater = false, stored = true;

// The team code arrives in the shared link once, then stays in this browser and leaves the address bar.
const params = new URLSearchParams(location.search);
const linked = params.get('code');
if (linked && /^[0-9A-Za-z]{12,40}$/.test(linked)) {
  keep(KEYS.code, linked);
  params.delete('code');
  history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : '') + location.hash);
}
const code = read<string>(KEYS.code) ?? '';
const shared = !!REVIEW_ENDPOINT && !!code;

const codes = (spec: string | undefined) => String(spec ?? '').split(/\s+/).filter(Boolean);
const rocDate = (id: string) => { const m = /^(\d{4})-?(\d\d)-?(\d\d)/.exec(id); return m ? `${Number(m[1]) - 1911}/${m[2]}/${m[3]}` : ''; };
const quorum = () => team?.quorum ?? 2;
const allVotesOn = (id: string): Record<string, Vote> => ({ ...team?.votes[id], ...(mine[id] ? { [me.id]: mine[id] } : {}) });
const isPre = (id: string) => preReviewer(id === me.id ? me.name : team?.reviewers[id]);
/** The pharmacists' votes on an item: these decide where the team stands. */
const votesOn = (id: string) => splitVotes(allVotesOn(id), isPre).team;
/** The AI pre-reviews on an item that still apply: shown apart, never counted. */
const preShownOn = (item: Item) => Object.entries(splitVotes(allVotesOn(item.id), isPre).pre).filter(([, vote]) => !stale(item, vote) && (vote.d || vote.c.trim() || vote.l?.length));
const nameOf = (id: string) => id === me.id ? (me.name || '你') : team?.reviewers[id] || '另一位審核者';
const statusOf = (item: Item): TeamStatus => teamStatus(item, votesOn(item.id), quorum());
/** The team's sheet runs a script from before evidence links: what is typed in the box would be lost, so it is not offered. */
const linksOff = () => shared && !!team && !team.linksSaved;
/** Evidence links as short labels, each opening the full address in a new tab. */
function linkRow(links: Link[] | undefined) {
  const box = el('div', 'vlinks');
  for (const link of links ?? []) {
    const a = el('a', '', linkLabel(link));
    a.href = link.u; a.title = link.u; a.target = '_blank'; a.rel = 'noopener noreferrer';
    box.append(a);
  }
  return box;
}
const linksLine = (links: Link[] | undefined) => (links ?? []).map(link => link.t ? `${link.t} ${link.u}` : link.u).join(' ');

/** One line per ATC code: the code, its Chinese class name, then the ingredients (brand seen in the samples). C08@HS counts only at bedtime. */
function drugList(spec: string | undefined, max = 6) {
  const box = el('div', 'drugs');
  for (const token of codes(spec)) {
    const [atc, frequency] = token.split('@');
    const info = catalog?.atc[atc] ?? { zh: '', ex: [], n: 0 };
    const row = el('div', 'drug');
    row.append(el('code', 'atc', atc));
    if (frequency) row.append(el('span', 'badge', `頻率含 ${frequency}`), ' ');
    if (info.zh) row.append(el('b', '', info.zh));
    if (!info.n) row.append(el('span', 'none', '健保藥品檔中沒有這個 ATC 的藥'));
    else { const shown = info.ex.slice(0, max); row.append(el('span', 'ex', shown.join('、') + (info.n > shown.length ? ` 等 ${info.n} 種成分` : ''))); }
    box.append(row);
  }
  return box;
}
const drugText = (spec: string) => codes(spec).map(token => { const info = catalog?.atc[token.split('@')[0]]; return info ? `${info.zh} ${info.ex.join(' ')}` : ''; }).join(' ');
function dxChips(list: Chip[] = []) {
  const box = el('div', 'dx');
  for (const chip of list) { const span = el('span'); span.append(el('code', '', chip.t)); if (chip.zh) span.append(chip.zh); box.append(span); }
  return box;
}
function field(label: string, content: string | Node) {
  const row = el('div', 'field');
  const body = el('div');
  body.append(content);
  row.append(el('span', '', label), body);
  return row;
}
const basisBadge = (basis: string) => el('span', /^仿單/.test(basis) ? 'badge b-label b-wrap' : basis === '常見仿單外' ? 'badge b-off' : 'badge b-wrap', basis);
/** An agreed item's chip: when someone agreed with a comment, it may be a condition, so the owner reads it before closing. */
function agreedText(item: Item): string {
  const noted = agreedWithComment(item, votesOn(item.id)).length;
  return noted ? `達門檻（${quorum()} 位同意，其中 ${noted} 位附意見），結案前請先讀意見` : `達門檻（${quorum()} 位同意），等負責人結案`;
}
function hitsText(item: Item): string {
  if (item.hits == null) return '';
  const n = item.hits;
  switch (item.table) {
    case 'indications': case 'co': return n ? `樣本中解釋 ${n} 個藥` : '樣本中未用到';
    case 'cautions': return n ? `樣本中觸發 ${n} 次` : '樣本中未觸發';
    case 'specialty': return n ? `樣本中以科別解釋 ${n} 個藥` : '樣本中未用到';
    case 'classes': return item.kind === '低風險' ? (n ? `不提示 ${n} 個藥` : '樣本中未用到') : (n ? `判為黃色 ${n} 個藥` : '樣本中沒有判為黃色');
    case 'settings': return item.name === '同成分重複' ? `樣本中出現 ${n} 次` : `這一層解釋了 ${n} 個藥`;
  }
  return '';
}
function headline(item: Item): string {
  switch (item.table) {
    case 'indications': return item.cls ?? '';
    case 'co': return '可由同處方的藥解釋';
    case 'cautions': return item.msg ?? '';
    case 'specialty': return `${item.name}常開的藥`;
    case 'classes': return `${item.kind}：${item.desc}`;
    case 'settings': return `${item.name}（目前：${item.value}）`;
    default: return item.title ?? '';
  }
}
const condText = (cond: NonNullable<Item['conds']>[number]) => cond.kind === '診斷' ? (cond.dx ?? []).map(chip => chip.t).join(' ') : cond.kind === '同處方' ? cond.atc ?? '' : cond.text ?? '';
function summary(item: Item): string {
  switch (item.table) {
    case 'indications': return `${item.atc} ${item.cls}：${(item.icd ?? []).map(chip => chip.t).join(' ')}（${item.basis}）`;
    case 'co': return `${item.atc} 可由同處方 ${item.partners} 解釋（${item.basis}）`;
    case 'cautions': return `${item.id} ${item.atc || item.keyword} ${(item.conds ?? []).map(cond => `${cond.kind} ${condText(cond)}`).join('＋')} → ${item.level}：${item.msg}`;
    case 'specialty': return `${item.dept} ${item.name}：${item.atc}`;
    case 'classes': return `${item.atc} ${item.kind}：${item.desc}`;
    case 'settings': return `${item.name}＝${item.value}（可選：${item.options}）`;
    case 'proposals': return `${item.kind}：${item.title}${item.row ? `〔${item.file}.csv：${item.row}〕` : ''}`;
    default: return item.title ?? '';
  }
}
const attention = (item: Item) => item.flags.length > 0 || item.basis === '常見仿單外' || item.table === 'settings' || item.table === 'questions';
function searchText(item: Item): string {
  const conds = item.conds ?? [];
  const drugs = drugText([item.atc, item.partners, ...conds.map(cond => cond.atc ?? '')].join(' '));
  const dx = [...item.icd ?? [], ...conds.flatMap(cond => cond.dx ?? [])];
  return [item.id, legacyId(item.id), summary(item), item.note, item.ref, item.desc, item.why, item.evidence, item.cat, ...item.kinds ?? [], dx.map(chip => chip.zh).join(' '), drugs].join(' ').toLowerCase();
}
const conditionWords = (cond: NonNullable<Item['conds']>[number]): string | Node => {
  const text = cond.text ?? '';
  if (cond.kind === '診斷') return dxChips(cond.dx);
  if (cond.kind === '未診斷') { const box = el('div'); box.append('本次沒有下列診斷：', dxChips(cond.dx)); return box; }
  if (cond.kind === '科別外') return `就醫科別不是 ${codes(text).join('、')}`;
  if (cond.kind === '日量') return `每日用量超過 ${text.replace('>', '')} 個單位（總量÷給藥日份）`;
  if (cond.kind === '日劑量') return `每日劑量超過 ${text.replace('>', '').replace(' MG', ' mg').replace(' MCG', ' µg')}（每顆含量×總量÷給藥日份，同處方同類品項合計）`;
  if (cond.kind === '同處方') return drugList(cond.atc);
  if (cond.kind === '年齡') return /^\d+-\d+$/.test(text) ? `${text.replace('-', '–')} 歲` : text.startsWith('<') ? `未滿 ${text.slice(1)} 歲` : `${text.replace('>=', '')} 歲以上`;
  if (cond.kind === '性別') return `${text}性`;
  if (cond.kind === '腎功能') return `腎絲球過濾率（eGFR）低於 ${text.replace('<', '')}（依慢性腎病分期的診斷判斷）`;
  if (cond.kind === '未同處方') return text.startsWith('=') ? `同處方沒有健保碼 ${text.slice(1)} 的品項` : drugList(text);
  if (cond.kind === '同類數') { const [count, ...atcs] = codes(text); const box = el('div'); box.append(`同處方有 ${count.replace('>=', '')} 種以上屬於下列類別的藥：`, drugList(atcs.join(' '), 3)); return box; }
  return text;
};

function cardBody(item: Item) {
  const card = document.createDocumentFragment();
  const head = el('div', 'head');
  const rid = el('span', 'rid', item.id);
  if (legacyId(item.id) !== item.id) rid.title = `115/11/21 以前寫作 ${legacyId(item.id)}`;
  head.append(rid, el('span', 'state'));
  if (item.level && (item.table === 'cautions' || item.kind === '臨床併用'))
    head.append(el('span', `lv lv-${item.level}`, item.table === 'cautions' ? item.level : `建議${item.level}`));
  // 孕哺 and 健保 by their family; a 臨床 caution by what its conditions are about (併用・老人).
  if (item.cat && item.cat !== '臨床') head.append(el('span', 'badge b-cat', item.cat));
  else if (item.kinds?.length) head.append(el('span', 'badge b-kind', item.kinds.join('・')));
  if (item.table === 'specialty') head.append(el('span', 'atc', item.dept));
  if (inCat(item, PROPOSALS_CAT)) head.append(el('span', 'badge', `提案・${item.kind}`));
  if (item.kind === '臨床併用' && !closed(item)) head.append(el('span', 'badge', '待啟用'));
  head.append(el('span', 'title', headline(item)), basisBadge(item.basis));
  const hits = hitsText(item);
  if (hits) head.append(el('span', `hits${item.hits ? '' : ' zero'}`, hits));
  card.append(head);

  if (item.why) card.append(el('p', 'why', item.why));
  if (item.prev) card.append(el('p', 'prev', `這條改過。原本：${item.prev}`));
  if (item.table === 'indications' || item.table === 'co' || item.table === 'classes') card.append(field('藥品', drugList(item.atc)));
  if (item.table === 'indications') card.append(field('可解釋的診斷', dxChips(item.icd)));
  if (item.table === 'co') card.append(field('同處方的藥', drugList(item.partners)));
  if (item.table === 'cautions') {
    card.append(field('藥品', item.atc ? drugList(item.atc) : `成分含「${item.keyword}」`));
    if (item.atc && item.keyword) card.append(field('或成分含', item.keyword));
    (item.conds ?? []).forEach((cond, n) => card.append(field(`${n ? '且' : '條件'}（${cond.kind}）`, conditionWords(cond))));
  }
  if (item.table === 'specialty') card.append(field('常開的藥', drugList(item.atc, 3)));
  if (item.table === 'settings') card.append(field('可選的值', item.options ?? ''), field('說明', item.desc ?? ''));
  if (item.table === 'questions') card.append(field('說明', item.desc ?? ''));
  if (item.table === 'proposals') {
    if (item.row) card.append(field(`${item.file}.csv`, el('code', '', item.row)));
    if (item.evidence) card.append(field('證據', item.evidence));
    if (item.trial) card.append(field('試跑結果', item.trial));
  }
  if (item.note) card.append(field(item.table === 'proposals' ? '說明' : '備註', item.note));
  if (item.ref) card.append(field('參考方向', `${item.ref}（待核對）`));
  const links = (item.links ?? []).filter(link => /^https:\/\//.test(link.u));
  if (links.length) {
    const box = el('div', 'links');
    for (const link of links) { const a = el('a', '', link.t); a.href = link.u; a.target = '_blank'; a.rel = 'noopener noreferrer'; box.append(a); }
    card.append(field('出處', box));
  }
  if (item.flags.length) { const box = el('div', 'flags'); for (const flag of item.flags) box.append(el('div', 'flag', flag)); card.append(box); }
  if (item.outcome) { const p = el('p', 'outcome'); p.append(el('b', '', '處理結果：'), item.outcome); card.append(p); }
  if (item.approved) { const p = el('p', 'outcome'); p.append(el('b', '', '已結案：'), `${rocDate(item.approved.at)} ${item.approved.n} 位審核者同意，照原樣保留。`); card.append(p); }

  return card;
}

const renderedProposal = new WeakMap<HTMLElement, Item>();
function buildCard(item: Item) {
  const card = el('article', 'card');
  card.id = `card-${item.id}`;
  card.append(cardBody(item));
  if (item.table === 'proposals') renderedProposal.set(card, item);
  const decide = el('div', 'decide');
  decide.append(el('div', 'votes'), el('div', 'opinions'), el('div', 'prereview'));
  if (!closed(item)) {
    const choices = el('div', 'choices');
    for (const value of CHOICES) {
      const button = el('button', 'choice', reviewChoiceLabel(item, value));
      button.type = 'button'; button.dataset.v = value; button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => choose(item, mine[item.id]?.d === value ? '' : value));
      choices.append(button);
    }
    const clear = el('button', 'clear', '清除');
    clear.type = 'button'; clear.hidden = true;
    clear.addEventListener('click', () => choose(item, '', true));
    choices.append(clear);
    const comment = el('textarea', 'comment');
    comment.rows = 1; comment.maxLength = 1000;
    comment.placeholder = '意見（不同意或其他意見時，請寫原因或要怎麼改）';
    comment.setAttribute('aria-label', `${item.id} 的意見`);
    comment.addEventListener('input', () => remark(item, comment.value));
    const evidence = el('textarea', 'comment linkbox');
    evidence.rows = 1; evidence.maxLength = 6000;
    evidence.setAttribute('aria-label', `${item.id} 的證據連結`);
    const hint = el('p', 'linkhint');
    hint.setAttribute('aria-live', 'polite');
    evidence.addEventListener('input', () => attach(item, evidence.value));
    decide.append(choices, comment, evidence, hint);
  }
  card.append(decide);
  return card;
}
function updateCard(item: Item) {
  const card = document.getElementById(`card-${item.id}`);
  if (!card) return;
  const shown = renderedProposal.get(card);
  if (shown && shown !== item && JSON.stringify(shown) !== JSON.stringify(item)) {
    // A live proposal can replace the same published ID while its comment box is focused.
    // Keep the box (and deck controls), but do not leave the old proposal text on screen.
    const decisions = card.querySelector('.decide')!;
    for (const part of [...card.children]) if (part !== decisions && !part.classList.contains('decktag')) part.remove();
    decisions.before(cardBody(item));
  }
  if (shown) renderedProposal.set(card, item);
  const vote = mine[item.id];
  card.dataset.d = vote?.d ?? '';
  const pill = card.querySelector('.state')!;
  const finished = done(item, vote), again = stale(item, vote);
  pill.className = `state ${finished ? 's-done' : again ? 's-again' : 's-todo'}`;
  pill.textContent = closed(item) ? '已結案' : finished ? '你已審' : again ? '內容已改，請重審' : '待你審';
  for (const button of card.querySelectorAll<HTMLButtonElement>('.choice')) button.setAttribute('aria-pressed', String(button.dataset.v === vote?.d));
  const clear = card.querySelector<HTMLButtonElement>('.clear');
  if (clear) clear.hidden = !vote?.d && !vote?.c?.trim() && !vote?.l?.length;
  const comment = card.querySelector<HTMLTextAreaElement>('.comment:not(.linkbox)');
  if (comment && document.activeElement !== comment && comment.value !== (vote?.c ?? '')) comment.value = vote?.c ?? '';
  const evidence = card.querySelector<HTMLTextAreaElement>('.linkbox');
  if (evidence) {
    const off = linksOff() && !vote?.l?.length;
    evidence.disabled = off;
    evidence.placeholder = off ? '證據連結：負責人更新試算表的指令碼後才能存' : `證據連結（選填，一行一個，最多 ${MAX_LINKS} 個）：說明 https://…，例如「仿單 https://…」`;
    if (document.activeElement !== evidence && linksText(parseLinks(evidence.value).links) !== linksText(vote?.l)) evidence.value = linksText(vote?.l);
    linkHint(card, evidence.value);
  }

  const counted = tally(item, votesOn(item.id));
  const label = (value: Choice) => reviewChoiceLabel(item, value);
  const votes = card.querySelector('.votes')!;
  votes.replaceChildren();
  const status = statusOf(item);
  if (!closed(item) && !team) votes.append(el('span', 'teamstate', `團隊${teamPendingLabel()}`));
  else if (!closed(item)) { const chip = el('span', 'teamstate', status === '達門檻' ? agreedText(item) : status === '有分歧' ? '有分歧，等負責人決定' : status === '審核中' ? `審核中（門檻 ${quorum()} 位）` : '還沒有人審'); chip.dataset.s = status; votes.append(chip); }
  for (const [value, cls] of [['同意', 'v-yes'], ['不同意', 'v-no'], ['其他意見', 'v-other']] as [Choice, string][]) {
    if (!counted[value].length) continue;
    const span = el('span', cls);
    span.append(el('b', '', `${label(value)} ${counted[value].length}`), `（${counted[value].map(nameOf).join('、')}）`);
    votes.append(span);
  }
  const opinions = card.querySelector('.opinions')!;
  opinions.replaceChildren();
  for (const opinion of counted.comments) {
    if (opinion.who === me.id && !closed(item)) continue;
    const row = el('div');
    row.append(el('b', '', `${nameOf(opinion.who)}${opinion.d ? `（${label(opinion.d)}）` : ''}${opinion.c ? '：' : ''}`), opinion.c);
    if (opinion.l?.length) row.append(linkRow(opinion.l));
    opinions.append(row);
  }
  const pre = card.querySelector('.prereview')!;
  pre.replaceChildren();
  const preShown = preShownOn(item);
  if (preShown.length) pre.append(el('p', 'pre-head', 'AI 預審（非藥師簽核，不計入門檻與分歧）'));
  for (const [who, { d, c, l }] of preShown) {
    const row = el('div');
    row.append(el('b', '', `${nameOf(who)}${d ? `（${label(d)}）` : ''}${c.trim() ? '：' : ''}`), c.trim());
    if (l?.length) row.append(linkRow(l));
    pre.append(row);
  }
}

function visible(item: Item): boolean {
  if (!inTab(item, view.table)) return false;
  if (view.batch && !inBatch(item, view.batch)) return false;
  if (view.cat && !inCat(item, view.cat)) return false;
  if (view.kind && !(item.kinds ?? []).includes(view.kind)) return false;
  const status = statusOf(item);
  if (view.filter === 'todo' && !inMyReviewList(item, mine[item.id], status, preShownOn(item).length > 0)) return false;
  if (view.filter === 'split' && status !== '有分歧') return false;
  if (view.filter === 'agreed' && status !== '達門檻') return false;
  if (view.filter === 'closed' && status !== '已結案') return false;
  if (view.filter === 'attention' && !attention(item)) return false;
  if (view.q && !haystack[item.id].includes(view.q)) return false;
  return true;
}
/** Proposals first, then the newest batch; within a batch red cautions, then yellow, then table order. */
function listOrder(): Item[] {
  const order = new Map(items.map((item, n) => [item.id, n]));
  const rank = (item: Item) => item.table === 'proposals' ? Infinity : batchOrder[item.batch] ?? -1;
  return [...items].sort((a, b) => rank(b) - rank(a) || severity(b) - severity(a) || order.get(a.id)! - order.get(b.id)!);
}
function renderList() {
  renderLater = false;
  const list = $('list');
  list.replaceChildren();
  // In card mode the card being read is the only one on the page.
  if (view.mode === 'deck') return;
  if (!catalog) { list.append(el('p', 'empty', '正在讀取規則清單…')); return; }
  if (view.filter === 'retired') {
    const gone = catalog.retired.filter(rule => !view.q || `${rule.id} ${rule.text} ${rule.outcome ?? ''}`.toLowerCase().includes(view.q));
    for (const rule of gone) {
      const card = el('article', 'card'), head = el('div', 'head');
      head.append(el('span', 'rid', rule.id), el('span', 'state s-done', '已刪除'), el('span', 'title', rule.text));
      card.append(head);
      if (rule.outcome) { const p = el('p', 'outcome'); p.append(el('b', '', '處理結果：'), rule.outcome); card.append(p); }
      list.append(card);
    }
    if (!gone.length) list.append(el('p', 'empty', '沒有已刪除的規則。'));
    return;
  }
  const shown = listOrder().filter(visible);
  for (const item of shown) { list.append(buildCard(item)); updateCard(item); }
  if (!shown.length) list.append(el('p', 'empty', view.filter === 'todo' && !view.q ? '這個分類沒有等你審的項目了。新條文與新提案加入時會自動出現在這裡。' : '沒有符合條件的項目。換一個分類或清除搜尋試試。'));
}
function renderCounts() {
  if (!catalog) return;
  const count: Record<TeamStatus, number> = { 已結案: 0, 達門檻: 0, 有分歧: 0, 審核中: 0, 未審: 0 };
  for (const item of items) count[statusOf(item)]++;
  const todo = items.filter(item => !done(item, mine[item.id])).length;
  $('todo').textContent = `我的待審 ${todo} 條`;
  $('c-closed').textContent = String(count.已結案); $('c-agreed').textContent = team ? String(count.達門檻) : '—';
  $('c-split').textContent = team ? String(count.有分歧) : '—';
  $('c-going').textContent = team ? String(count.審核中) : '—'; $('c-none').textContent = team ? String(count.未審) : '—';
  $('count-sync').textContent = team ? '' : `團隊${teamPendingLabel()}`;
  $<HTMLButtonElement>('copy-team').disabled = !team;
  for (const button of $('filters').querySelectorAll<HTMLButtonElement>('[data-f="split"],[data-f="agreed"]')) button.disabled = !team;
  const width = (n: number) => `${items.length ? n / items.length * 100 : 0}%`;
  $('m-closed').style.width = width(count.已結案); $('m-agreed').style.width = width(team ? count.達門檻 : 0); $('m-split').style.width = width(team ? count.有分歧 : 0); $('m-going').style.width = width(team ? count.審核中 : 0);
  for (const button of $('tabs').children as HTMLCollectionOf<HTMLButtonElement>) {
    const set = items.filter(item => inTab(item, button.dataset.t!));
    const open = set.filter(item => !done(item, mine[item.id])).length;
    button.textContent = open ? `${button.dataset.label} ${open} 待審` : `${button.dataset.label} ${set.length}`;
  }
  for (const button of $('batches').querySelectorAll<HTMLButtonElement>('.chipbtn')) {
    const age = button.dataset.b;
    const open = items.filter(item => inBatch(item, age!) && !done(item, mine[item.id])).length;
    const dates = batches.filter(batch => reviewBatchAge(batch.id) === age);
    button.title = `${age === 'new' ? `${FRESH_DAYS} 天內加入` : `加入超過 ${FRESH_DAYS} 天`}：${dates.map(batch => `${batch.title}（${rocDate(batch.id)}）`).join('、') || '無'}`;
    button.textContent = `${button.dataset.label} ${open} 待審`;
  }
  for (const button of $('facets').querySelectorAll<HTMLButtonElement>('.chipbtn')) {
    const set = items.filter(item => button.dataset.cat ? inCat(item, button.dataset.cat) : (item.kinds ?? []).includes(button.dataset.kind!));
    button.textContent = `${button.dataset.label} ${set.filter(item => !done(item, mine[item.id])).length}／${set.length}`;
  }
  renderLatest();
  renderTeam();
  if (view.mode === 'deck') deck.panel();
}
function renderLatest() {
  const box = $('latest');
  const batch = batches.at(-1);
  if (!batch) { box.hidden = true; return; }
  const set = items.filter(item => inBatch(item, batch.id));
  const text = el('div');
  text.append(el('p', '', `最新一批：${batch.title}（${rocDate(batch.id)}）${set.length} 條，${set.filter(item => !done(item, mine[item.id])).length} 條等你審`));
  if (batch.note) text.append(el('p', 'sub', batch.note));
  const go = el('button', 'action', view.batch === batch.id ? '看全部批次' : '只看這批');
  go.type = 'button';
  go.addEventListener('click', () => setBatch(view.batch === batch.id ? '' : batch.id));
  box.replaceChildren(text, go);
  box.hidden = false;
}
/** Who is reviewing, and how many of the open items each has decided. */
function renderTeam() {
  const box = $('team');
  const open = items.filter(item => !closed(item));
  const people = new Set([...Object.keys(team?.reviewers ?? {}), ...(Object.keys(mine).length ? [me.id] : [])]);
  if (!team || !people.size) { box.hidden = true; return; }
  const decidedBy = (id: string, item: Item) => { const vote = allVotesOn(item.id)[id]; return !!vote?.d && !stale(item, vote); };
  const row = el('div', 'team-row');
  row.append(el('span', '', `團隊（結案門檻：${quorum()} 位同意且無人反對）：`));
  for (const id of [...people].filter(id => !isPre(id))) {
    const span = el('span');
    span.append(el('b', '', nameOf(id)), ` ${open.filter(item => decidedBy(id, item)).length}／${open.length}`);
    row.append(span);
  }
  box.replaceChildren(row);
  // The AI pre-reviews share one denominator: how much of the open list has been pre-reviewed, and by which model.
  const models = [...people].filter(isPre);
  if (models.length) {
    const covered = open.filter(item => models.some(id => decidedBy(id, item))).length;
    const pre = el('div', 'team-row team-pre');
    const head = el('span', 'pre-cover');
    head.append(`AI 預審覆蓋（不計票）：`, el('b', '', `${covered}／${open.length}`), `（${open.length ? Math.round(covered / open.length * 100) : 0}%）`);
    const meter = el('span', 'pre-meter');
    meter.setAttribute('aria-hidden', 'true');
    const fill = el('i');
    fill.style.width = `${open.length ? covered / open.length * 100 : 0}%`;
    meter.append(fill);
    pre.append(head, meter);
    for (const id of models) {
      const span = el('span');
      span.append(el('b', '', nameOf(id).replace(/預審$/, '')), ` ${open.filter(item => decidedBy(id, item)).length}`);
      pre.append(span);
    }
    box.append(pre);
  }
  box.hidden = false;
}
function setBatch(id: string) {
  view.batch = id;
  for (const button of $('batches').querySelectorAll<HTMLButtonElement>('.chipbtn')) button.setAttribute('aria-pressed', String(button.dataset.b === id));
  renderLatest();
  renderList();
}
const say = (text: string, warn = false) => { const node = $('status'); node.textContent = text; node.classList.toggle('warn', warn); deck.status(text, warn); };
const sayStore = (text: string, warn = false) => { const node = $('store'); node.textContent = text; node.classList.toggle('warn', warn); };

/** Takes back a decision made in card mode. Sent as a new change, so the sheet's copy of the decision does not win over it. */
function restore(item: Item, before: Vote | undefined) {
  const d = before?.d && !stale(item, before) ? before.d : '';
  mine = { ...mine, [item.id]: { d, c: before?.c ?? '', t: new Date().toISOString(), ...withLinks(before?.l) } };
  changed(item);
}
function choose(item: Item, value: Choice | '', wipe = false) {
  if (shared && !me.name) { needName(); return; }
  const vote: Vote = { d: value, c: wipe ? '' : mine[item.id]?.c ?? '', t: new Date().toISOString(), ...(wipe ? {} : withLinks(mine[item.id]?.l)) };
  mine = { ...mine, [item.id]: vote };
  changed(item);
}
function remark(item: Item, text: string) {
  if (shared && !me.name) { needName(); return; }
  const before = mine[item.id];
  // A comment alone does not count as a new decision on a rule that changed since.
  const t = before?.d && stale(item, before) ? before.t : new Date().toISOString();
  mine = { ...mine, [item.id]: { d: before?.d ?? '', c: text, t, ...withLinks(before?.l) } };
  changed(item, true);
}
/** The evidence box changed: its proper links are kept with the vote, like a comment (not a new decision on a changed rule). */
function attach(item: Item, text: string) {
  if (shared && !me.name) { needName(); return; }
  const before = mine[item.id];
  const { links } = parseLinks(text);
  const card = document.getElementById(`card-${item.id}`);
  if (card) linkHint(card, text);
  if (linksText(links) === linksText(before?.l)) return;
  const t = before?.d && stale(item, before) ? before.t : new Date().toISOString();
  mine = { ...mine, [item.id]: { d: before?.d ?? '', c: before?.c ?? '', t, ...withLinks(links) } };
  changed(item, true);
}
/** Under the evidence box: which lines will not be kept, and why. */
function linkHint(card: HTMLElement, text: string) {
  const hint = card.querySelector('.linkhint');
  if (!hint) return;
  const { links, bad } = parseLinks(text);
  hint.textContent = !bad ? '' : links.length >= MAX_LINKS ? `最多存 ${MAX_LINKS} 個連結，另外 ${bad} 行不會存` : `有 ${bad} 行不會存：每行要以 https:// 開頭的網址結尾，前面可寫簡短說明`;
  hint.classList.toggle('warn', !!bad);
}
function changed(item: Item, typing = false) {
  stored = keep(KEYS.votes, mine);
  pending.add(item.id);
  updateCard(item);
  renderCounts();
  clearTimeout(saveTimer);
  if (shared) {
    say(team ? '尚未存檔…' : stored ? '決定先存在這個瀏覽器，連上團隊後會送出。' : '瀏覽器無法存檔，請先複製審核結果。', !stored);
    if (team) saveTimer = setTimeout(() => { void save(); }, typing ? 1200 : 400);
  }
  else say(stored ? '已存在這個瀏覽器（只有這台裝置看得到），請按「複製我的審核結果」交給負責人' : '這個瀏覽器無法存檔，請按「複製我的審核結果」保存', true);
}
function needName() {
  $('me').dataset.need = 'name';
  sayStore('請先填你的名字再開始審核，團隊成員才知道是誰的決定。', true);
  $<HTMLInputElement>('name').focus();
}

/** Sends the votes the sheet does not have yet; what could not be sent waits for the next change or the next read. */
async function save() {
  if (!team || saving || !pending.size || !me.name) return;
  saving = true;
  const ids = [...pending].slice(0, 200);
  const sent = Object.fromEntries(ids.map(id => [id, mine[id]]));
  try {
    const response = await fetch(REVIEW_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(voteRequest(code, me, sent)) });
    const answer = await response.json() as { ok?: boolean; error?: string };
    if (!answer.ok) throw new Error(answer.error === 'code' ? '團隊代碼不對，請用負責人分享的連結重新開啟' : `儲存空間拒收（${answer.error ?? '不明原因'}）`);
    for (const id of ids) if (mine[id] === sent[id]) pending.delete(id);
    say(`已存檔 ${new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}`);
  } catch (error) {
    say(`存檔失敗，稍後會再試（決定仍留在這個瀏覽器）：${error instanceof Error && /^(團隊|儲存)/.test(error.message) ? error.message : '連不上團隊共用儲存'}`, true);
  } finally {
    saving = false;
    if (pending.size) { clearTimeout(saveTimer); saveTimer = setTimeout(() => { void save(); }, 15_000); }
  }
}
/** Starts the fetch without touching the catalog, browser votes or UI. The result can safely wait for the catalog. */
async function fetchTeam() {
  try {
    const response = await fetch(`${REVIEW_ENDPOINT}?code=${encodeURIComponent(code)}&at=${Date.now()}`);
    return teamState(await response.json());
  } catch { return undefined; }
}
type TeamRead = ReturnType<typeof fetchTeam>;
let readingTeam = false;
function renderSync() {
  if (view.mode === 'deck') deck.refresh();
  else if (!document.activeElement?.classList.contains('comment')) renderList();
  else { renderLater = true; for (const item of items) updateCard(item); }
  renderCounts();
}
function showTeamSummary(state: TeamState) {
  const loaded = reviewRows();
  const clinical = loaded.filter(proposal => proposal.kind === '臨床併用').length;
  const notes = [`${Object.keys(state.reviewers).length} 位審核者`, `提案 ${loaded.length - clinical} 項`];
  if (clinical) notes.push(`臨床併用 ${clinical} 項`);
  if (state.skipped) notes.push(`另有 ${state.skipped} 項審核資料格式不對，沒有顯示`);
  if (state.proposalProblem) notes.push(`最新的提案表讀不到（${state.proposalProblem}）；請負責人在 Apps Script 執行 checkProposals`);
  sayStore(`已連上團隊共用儲存：${notes.join('；')}。`, !!state.proposalProblem);
}
/** Merges one team read at a time, only after rule IDs are known; the later personal decision stands. */
async function load(started?: TeamRead) {
  if (!shared || !catalog || readingTeam) return;
  readingTeam = true;
  try {
    const state = await (started ?? fetchTeam());
    teamLoading = false;
    teamCurrent = !!state && !('error' in state);
    if (!state || 'error' in state) {
      const message = state && 'error' in state
        ? `${state.error}：請用負責人分享的完整連結重新開啟。`
        : '連不上團隊共用儲存，連上後會自動送出。';
      sayStore(`${message}${team ? '畫面保留上次同步的團隊資料。' : ''}未送出的決定暫時只存在這個瀏覽器。`, true);
      if (!team) renderSync();
      return;
    }
    // A vote the sheet keeps under a rule's old number counts on the rule as the catalog numbers it (src/rx-ids.ts).
    team = { ...state, votes: teamVotesFor(state.votes, catalog.items.map(item => item.id)) };
    const remote = Object.fromEntries(Object.entries(team.votes).flatMap(([id, byReviewer]) => byReviewer[me.id] ? [[id, byReviewer[me.id]]] : []));
    const merged = mergeVotes(mine, remote);
    for (const [id, vote] of Object.entries(mine)) if (!remote[id] || remote[id].t < vote.t) pending.add(id);
    mine = merged;
    keep(KEYS.votes, mine);
    if (!me.name && state.reviewers[me.id]) { me.name = state.reviewers[me.id]; keep(KEYS.me, me); $<HTMLInputElement>('name').value = me.name; }
    showTeamSummary(team);
    applyItems();
    renderSync();
    if (pending.size) void save();
  } finally {
    readingTeam = false;
  }
}
const reviewRows = () => [...new Map([...published, ...team?.proposals ?? []].map(proposal => [proposal.id, proposal])).values()];
/** The catalog's rules with the review entries from the team's sheet and their outcomes from the repo. */
function applyItems() {
  if (!catalog) return;
  const closedProposals = new Map((catalog.proposals ?? []).map(proposal => [proposal.id, proposal]));
  const week = (proposal: Proposal) => proposal.id.slice(1, 9);
  const open = reviewRows().sort((a, b) => week(b).localeCompare(week(a)) || a.id.localeCompare(b.id)).map(proposal => proposalItem(proposal, closedProposals.get(proposal.id)));
  const listed = new Set(open.map(item => item.id));
  const past = [...closedProposals.values()].filter(proposal => !listed.has(proposal.id))
    .map(proposal => proposalItem({ id: proposal.id, kind: '待決定', title: proposal.title, file: '', row: '', evidence: '', basis: '提案', trial: '', note: '' }, proposal));
  items = [...open, ...past, ...catalog.items];
  batches = reviewBatches(catalog.batches, items);
  haystack = Object.fromEntries(items.map(item => [item.id, searchText(item)]));
}

const deck = createDeck({
  items: listOrder, mine: () => mine, me: () => me.id, allVotesOn, teamVotesOn: votesOn, hasPre: item => preShownOn(item).length > 0,
  quorum, teamReady: () => !!team, atc: () => catalog?.atc ?? {}, buildCard, updateCard,
  ready: () => { if (shared && !me.name) { needName(); return false; } return true; },
  agree: item => choose(item, '同意'), restore,
  name: () => me.name, setName: applyName, isPre,
  nameOf: id => id === me.id ? me.name : team?.reviewers[id] ?? '',
}, $('deck'));
/** Keeps this reviewer's name (the box at the top or the card mode's first card share it); says why not, '' when kept. */
function applyName(value: string): string {
  const cleaned = cleanName(value);
  if (!cleaned) return '請填你的名字或暱稱。';
  // 預審 marks an AI pre-review, whose votes never count: a pharmacist's name must not have it.
  if (preReviewer(cleaned)) return '名字裡不要有「預審」兩個字：那是 AI 預審的標記，用了你的票會不被計入。';
  me = { ...me, name: cleaned };
  keep(KEYS.me, me);
  $<HTMLInputElement>('name').value = cleaned;
  delete $('me').dataset.need;
  sayStore(shared ? `名字已儲存：${cleaned}。` : `名字已儲存在這個瀏覽器：${cleaned}。`);
  // The name travels with a vote: sending the votes again carries the new one.
  if (shared) { for (const id of Object.keys(mine)) pending.add(id); void save(); }
  for (const item of items) updateCard(item);
  renderTeam();
  return '';
}
function setMode(mode: Mode, remember = false) {
  view.mode = mode;
  if (remember) keep(KEYS.mode, mode);
  document.body.classList.toggle('deck-mode', mode === 'deck');
  document.documentElement.classList.toggle('deck-mode', mode === 'deck');
  // The card mode asks for the name on its first card; the list asks in the box at the top.
  if (mode === 'list' && shared && !me.name) needName();
  $('deck').hidden = mode !== 'deck';
  $('mode').textContent = mode === 'deck' ? '清單模式' : '卡片模式';
  $('mode').title = mode === 'deck' ? '改成一次看全部規則的清單' : '改成一次一張的卡片，每天一小疊';
  renderList();
  if (catalog && mode === 'deck') deck.show();
}
function setupBar() {
  $('mode').addEventListener('click', () => { setMode(view.mode === 'deck' ? 'list' : 'deck', true); scrollTo({ top: 0 }); });
  for (const [table, label] of TABS) {
    const button = el('button', 'tab', label);
    button.type = 'button'; button.dataset.t = table; button.dataset.label = label;
    if (table in LEVEL_TABS) button.classList.add(`tab-${table}`);
    button.setAttribute('aria-pressed', String(view.table === table));
    button.addEventListener('click', () => { view.table = table; for (const other of $('tabs').children) other.setAttribute('aria-pressed', String((other as HTMLElement).dataset.t === table)); renderList(); });
    $('tabs').append(button);
  }
  for (const [filter, label] of FILTERS) {
    const button = el('button', 'chipbtn', label);
    button.type = 'button'; button.dataset.f = filter;
    button.setAttribute('aria-pressed', String(view.filter === filter));
    button.addEventListener('click', () => { view.filter = filter; for (const other of $('filters').children) other.setAttribute('aria-pressed', String((other as HTMLElement).dataset.f === filter)); renderList(); });
    $('filters').append(button);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  $<HTMLInputElement>('search').addEventListener('input', event => {
    clearTimeout(timer);
    timer = setTimeout(() => { view.q = (event.target as HTMLInputElement).value.trim().toLowerCase(); renderList(); }, 150);
  });
  const labels = Object.fromEntries(TABLES);
  const label = (item: Item) => item.kind === '臨床併用' ? '臨床併用' : labels[item.table];
  const copy = async (lines: string[][], what: string) => {
    const text = lines.map(line => line.map(value => value.replace(/\s+/g, ' ')).join('\t')).join('\n');
    try { await navigator.clipboard.writeText(text); say(`已複製 ${lines.length - 1} 項${what}`); }
    catch {
      const area = el('textarea', 'comment'); area.value = text; area.rows = 6;
      $('foot').replaceChildren(el('p', '', '瀏覽器不允許直接複製，請全選下面的文字後複製：'), area);
      area.focus(); area.select();
    }
  };
  $('copy-mine').addEventListener('click', () => {
    const lines = [['編號', '規則表', '規則', '決定', '意見', '狀態', '證據連結']];
    for (const item of items) { const vote = mine[item.id]; if (vote) lines.push([item.id, label(item), summary(item), vote.d, vote.c, done(item, vote) ? '已審' : stale(item, vote) ? '內容已改' : '待審', linksLine(vote.l)]); }
    void copy(lines, '審核結果');
  });
  $('copy-team').addEventListener('click', () => {
    const lines = [['編號', '規則表', '規則', '團隊狀態', '同意', '不同意', '其他意見', '意見', 'AI 預審（不計票）', '證據連結']];
    for (const item of items) {
      if (closed(item)) continue;
      const counted = tally(item, votesOn(item.id));
      const pre = preShownOn(item);
      if (!counted.同意.length && !counted.不同意.length && !counted.其他意見.length && !counted.comments.length && !pre.length) continue;
      lines.push([item.id, label(item), summary(item), statusOf(item), counted.同意.map(nameOf).join('、'), counted.不同意.map(nameOf).join('、'), counted.其他意見.map(nameOf).join('、'),
        counted.comments.filter(opinion => opinion.c).map(opinion => `${nameOf(opinion.who)}：${opinion.c}`).join(' ／ '),
        pre.map(([who, vote]) => `${nameOf(who)}${vote.d ? `（${vote.d}）` : ''}：${vote.c.trim()}`).join(' ／ '),
        [...counted.comments.map(opinion => [opinion.who, opinion.l] as const), ...pre.map(([who, vote]) => [who, vote.l] as const)]
          .filter(([, links]) => links?.length).map(([who, links]) => `${nameOf(who)}：${linksLine(links)}`).join(' ／ ')]);
    }
    void copy(lines, '團隊統計');
  });
  const name = $<HTMLInputElement>('name');
  name.value = me.name;
  const saveName = () => {
    const problem = applyName(name.value);
    if (problem) { needName(); sayStore(problem, true); }
  };
  $('save-name').addEventListener('click', saveName);
  name.addEventListener('keydown', event => { if (event.key === 'Enter') saveName(); });
  // A list that changed while a comment was being typed waits until the typing ends.
  document.addEventListener('focusout', () => { setTimeout(() => { if (renderLater && !document.activeElement?.classList.contains('comment')) renderList(); }, 0); });
  window.addEventListener('pagehide', () => { if (pending.size) void save(); });
}
function renderBatches() {
  const box = $('batches');
  box.replaceChildren();
  for (const [age, label] of BATCH_AGES) {
    const chip = el('button', 'chipbtn', label);
    chip.type = 'button'; chip.dataset.b = age; chip.dataset.label = label;
    chip.setAttribute('aria-pressed', String(view.batch === age));
    chip.addEventListener('click', () => setBatch(view.batch === age ? '' : age));
    box.append(chip);
  }
}
/** 注意事項 by 類別 (plus the 規則提案), and the 臨床 ones by kind: one chip of each row at a time, a second click clears it. */
function renderFacets() {
  const box = $('facets');
  const row = (label: string, values: string[], key: 'cat' | 'kind') => {
    box.append(el('span', 'grouplabel', label));
    for (const value of values) {
      const chip = el('button', 'chipbtn', value);
      chip.type = 'button'; chip.dataset[key] = value; chip.dataset.label = value;
      chip.setAttribute('aria-pressed', String(view[key] === value));
      chip.addEventListener('click', () => {
        view[key] = view[key] === value ? '' : value;
        for (const other of box.querySelectorAll<HTMLButtonElement>(`[data-${key}]`)) other.setAttribute('aria-pressed', String(other.dataset[key] === view[key]));
        renderList();
      });
      box.append(chip);
    }
  };
  box.replaceChildren();
  row('類別', [...Object.keys(CATEGORIES).filter(cat => items.some(item => inCat(item, cat))), PROPOSALS_CAT], 'cat');
  row('型態', KINDS.filter(kind => items.some(item => item.kinds?.includes(kind))), 'kind');
}
function renderFoot() {
  if (!catalog) return;
  const samples = catalog.samples;
  const time = new Date(catalog.generatedAt).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' });
  $('foot').replaceChildren(
    el('p', '', samples ? `觸發次數來自 ${samples.files} 批、${samples.rx} 張去識別化處方樣本（可對到健保碼的藥品 ${samples.drugs} 個），只統計次數；新增或改過的規則還沒有次數。頁面不含任何樣本內容。` : '這次的清單沒有附上樣本次數。'),
    el('p', '', `規則表版本 ${catalog.rulesVersion}，清單更新於 ${time}。規則表有新增或修改時，清單會跟著網站一起更新：新條文自動出現在待審，改過內容的規則回到待審。`));
}

async function start() {
  setupBar();
  setMode(view.mode);
  if (!REVIEW_ENDPOINT) sayStore('這個網站還沒有設定團隊共用儲存：你的決定只存在這個瀏覽器，審完請按「複製我的審核結果」交給負責人。', true);
  else if (!code) sayStore('這個連結沒有團隊代碼：你的決定只存在這個瀏覽器。要和團隊一起審核，請用負責人分享的完整連結開啟。', true);
  else { teamLoading = true; sayStore('正在連線團隊共用儲存…'); }
  const publicRead = fetch(`${import.meta.env.BASE_URL}${REVIEW_PROPOSALS}`, { cache: 'no-cache' })
    .then(async response => response.ok ? publishedProposals(await response.json()) : [])
    .catch(() => [] as Proposal[]);
  const teamRead = shared ? fetchTeam() : undefined;
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}${REVIEW_CATALOG}`, { cache: 'no-cache' });
    const data = await response.json() as Catalog;
    if (!response.ok || data.format !== CATALOG_FORMAT || !Array.isArray(data.items)) throw new Error('format');
    catalog = data;
  } catch {
    $('list').replaceChildren(el('p', 'empty', '規則清單讀取失敗，請重新整理頁面。'));
    if (shared) sayStore('規則清單讀取失敗，未套用團隊審核資料。', true);
    return;
  }
  batchOrder = Object.fromEntries(catalog.batches.map((batch, n) => [batch.id, n]));
  // This browser's votes kept under a rule's old number move to the number the catalog uses.
  const rekeyed = votesFor(mine, catalog.items.map(item => item.id));
  if (JSON.stringify(rekeyed) !== JSON.stringify(mine)) { mine = rekeyed; keep(KEYS.votes, mine); }
  applyItems();
  renderBatches();
  renderFacets();
  renderFoot();
  renderList();
  renderCounts();
  if (view.mode === 'deck') deck.show();
  void publicRead.then(proposals => {
    if (!proposals.length) return;
    published = proposals;
    applyItems();
    // Update the proposal count, but don't replace a later connection error with a success message.
    if (team && teamCurrent) showTeamSummary(team);
    renderSync();
  });
  if (teamRead) {
    void load(teamRead);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void load(); });
    setInterval(() => { if (!document.hidden) void load(); }, POLL);
  }
}
void start();
