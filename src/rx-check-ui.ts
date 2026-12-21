import { checkPrescriptions, DEPARTMENTS, dxLabel, dxParts, icdDisplay, SUPPLIES, type Layer, type Level, type RxFacts } from './rx-check';
import type { RxData } from './rx-data';
import { compactHints, HINT_BADGE, HINT_TONE, supplementHints, type HintLine } from './supplement-hints';
import { DIET_NOTE_ROWS, dietNote, type DietNote } from './diet-notes';

interface Line { level: Level | Layer; drug: string; text: string; fold?: string }
const RANK: Record<Level, number> = { 紅: 0, 黃: 1, 灰: 2 };
function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}
function list(lines: Line[]): HTMLUListElement {
  const ul = make('ul');
  for (const { level, drug, text, fold } of lines) {
    const li = make('li');
    const badge = make('span', 'rx-level', level);
    badge.dataset.level = level;
    if (fold) {
      // 孕哺確認, 不符健保: the drug and the label stay on the line; the caution itself waits behind the label, folded until opened.
      const details = make('details', 'rx-fold');
      details.append(make('summary', '', fold), make('span', 'rx-fold-text', text));
      const body = make('span', 'rx-fold-line', drug ? `${drug}：` : '');
      body.append(details);
      li.append(badge, body);
    } else li.append(badge, make('span', '', drug ? `${drug}：${text}` : text));
    ul.append(li);
  }
  return ul;
}

/**
 * An age the QR does not give (no birth date, or one the page cannot read, AGE?…), typed in years on the card: it changes this
 * card's check only, in page memory like the name. The sample sent at print keeps what the QR gives. years: as typed, if any.
 */
export interface TypedAge { years?: number; set: (years: number | undefined) => void }
function ageInput(rx: RxFacts, typed: TypedAge): HTMLElement {
  const box = make('span', 'slip-age');
  const input = make('input');
  input.type = 'number'; input.min = '0'; input.max = '130'; input.step = '1'; input.inputMode = 'numeric';
  input.value = typed.years === undefined ? '' : String(typed.years);
  input.setAttribute('aria-label', '年齡（歲），QR 讀不到時手動輸入');
  input.addEventListener('change', () => {
    const years = Number(input.value);
    typed.set(input.value.trim() && Number.isInteger(years) && years >= 0 && years <= 130 ? years : undefined);
  });
  box.append(typed.years === undefined ? 'QR 讀不到年齡，可輸入' : `${rx.age}（手動輸入）`, input, '歲');
  return box;
}
/**
 * What the check reads about the patient, under the card's name: 就醫科別, age band, then the diagnoses, each a code and its Chinese
 * name; the stylesheet sets them side by side in columns that keep codes and names aligned. The names wait for the data; the sex
 * goes beside the name itself. typed: given when the QR's age cannot be read, for an age typed in instead.
 */
export function renderPatient(box: HTMLDListElement, rx: RxFacts, data?: RxData, typed?: TypedAge) {
  const entry = (term: string, value: string | HTMLElement) => {
    const dd = make('dd');
    dd.append(value);
    box.append(make('dt', '', term), dd);
  };
  const dx = make('dl', 'slip-dx');
  for (const code of rx.dx) {
    const parts = data ? dxParts(code, data.icd) : { code: icdDisplay(code), name: '' };
    dx.append(make('dt', '', parts.code), make('dd', '', parts.name));
  }
  box.replaceChildren();
  entry('科別', rx.dept ? `${rx.dept} ${DEPARTMENTS[rx.dept] ?? ''}`.trim() : '科別未知');
  entry('年齡層', typed ? ageInput(rx, typed) : rx.age || '年齡不明');
  entry('診斷', rx.dx.length ? dx : '沒有診斷碼');
}

/** One prescription on the 憑單 page as the check reads it: its facts, each drug's name as the card shows it, and its card (第 2 張). */
export interface CheckedPart { rx: RxFacts; names: string[]; label: string }
/**
 * The check under a card on the 憑單 page; the slip itself never prints it. Red and yellow are shown, grey and the drugs a layer
 * explains are folded away. One line each, diagnoses with their Chinese names and other drugs with theirs. The department, age
 * band and diagnoses are listed under the name instead (renderPatient).
 * parts: one prescription, or one patient's prescriptions checked together (checkPrescriptions), each drug then led by its card.
 * names: each drug as the card shows it ('' when the product lookup has none, then its NHI ingredients stand in).
 * aside: where the check is not shown, after the note that some rules await review.
 * Returns the highest level shown, red or yellow, for the cards to take its colour; '' when there is none.
 */
export function renderRxCheck(box: HTMLElement, parts: CheckedPart[], data: RxData, aside = '不印在憑單上'): '紅' | '黃' | '' {
  const many = parts.length > 1;
  const label = (code: string) => dxLabel(code, data.icd);
  const name = (code: string, shown: string) => {
    const info = data.drugs.get(code), text = shown || info?.ingredients || SUPPLIES[code] || code;
    return info ? `${text}（${info.atc}）` : text;
  };
  const drugs = parts.flatMap(part => part.rx.drugs.map(({ code }, i) => ({ code, title: name(code, part.names[i]), label: part.label })));
  // Another drug named in a reason: the first one with that 健保碼; the check puts its card before it when it is on another card.
  const otherDrug = (atc: string, code: string) => drugs.find(drug => drug.code === code)?.title ?? atc;
  const result = checkPrescriptions(parts.map(part => part.rx), data.drugs, data.rules,
    { dx: label, atc: otherDrug, join: '、', part: index => parts[index].label });
  const lines: Line[] = result.notes.map(note => ({ ...note, drug: '' }));
  const explained: Line[] = [];
  const dx = parts.some(part => part.rx.dx.length);
  result.drugs.forEach((drug, i) => {
    const title = many ? `${drugs[i].label} ${drugs[i].title}` : drugs[i].title;
    // Without a diagnosis every unexplained drug is grey; the prescription's one note says so instead. A drug given for another
    // drug (a stomach protector with an antiplatelet) is a grey hint, not just explained: the pharmacist asked to see it.
    if (drug.verdict === '同處方') lines.push({ level: '灰', drug: title, text: drug.reason });
    else if (drug.verdict === '紅' || drug.verdict === '黃' || (drug.verdict === '灰' && dx)) lines.push({ level: drug.verdict, drug: title, text: drug.reason });
    else if (drug.verdict !== '灰') explained.push({ level: drug.verdict, drug: title, text: drug.reason });
    lines.push(...drug.notes.map(note => ({ ...note, drug: title })));
  });
  lines.sort((a, b) => RANK[a.level as Level] - RANK[b.level as Level]);
  const shown = lines.filter(line => line.level !== '灰'), folded = lines.filter(line => line.level === '灰');
  const details = make('details');
  details.append(make('summary', '', `灰色提示 ${folded.length} 則・已解釋 ${explained.length} 個藥`), list([...folded, ...explained]));
  const title = many ? `處方警示：${parts.map(part => part.label).join('、')}是同一病人，以全部的診斷與藥品合併比對（部分規則仍待藥師審核；${aside}）`
    : `處方警示（部分規則仍待藥師審核；${aside}）`;
  box.replaceChildren(make('p', 'rx-title', title), shown.length ? list(shown) : make('p', 'rx-none', '沒有紅色或黃色警示。'), details);
  return shown.some(line => line.level === '紅') ? '紅' : shown.length ? '黃' : '';
}

/**
 * A 保健提示 line's text with each diet's name as a button that opens its 飲食說明 (src/diet-notes.ts) beside it: on hover with
 * a mouse, on keyboard focus, and by a tap on touch screens, where a tap elsewhere, a second tap or Esc closes it. Other names
 * stay plain text. One box is open at a time.
 */
function hintText(text: string, names: string[], rest: string): HTMLElement {
  const span = make('span');
  if (!names.some(name => dietNote(name))) {
    span.textContent = text;
    return span;
  }
  names.forEach((name, index) => {
    if (index) span.append('、');
    const note = dietNote(name);
    span.append(note ? dietName(name, note) : name);
  });
  if (rest) span.append(rest);
  return span;
}

let dietNoteCount = 0;
let openDiet: { wrap: HTMLElement; close: () => void } | undefined;
function closeOpenDiet(): void {
  openDiet?.close();
}
function dietName(name: string, note: DietNote): HTMLElement {
  const wrap = make('span', 'diet');
  const button = make('button', 'diet-name', name);
  button.type = 'button';
  const box = make('span', 'diet-note');
  box.id = `diet-note-${++dietNoteCount}`;
  box.setAttribute('role', 'tooltip');
  box.hidden = true;
  const card = make('span', 'diet-card');
  card.append(make('strong', 'diet-title', name));
  const rows = make('dl');
  for (const { key, label } of DIET_NOTE_ROWS) {
    const dt = make('dt', '', label);
    dt.dataset.row = key;
    rows.append(dt, make('dd', '', note[key]));
  }
  card.append(rows);
  box.append(card);
  button.setAttribute('aria-describedby', box.id);
  button.setAttribute('aria-expanded', 'false');
  wrap.append(button, box);

  let pinned = false;
  const close = () => {
    pinned = false;
    box.hidden = true;
    box.classList.remove('up');
    box.style.removeProperty('--shift');
    button.setAttribute('aria-expanded', 'false');
    if (openDiet?.wrap === wrap) openDiet = undefined;
  };
  const open = () => {
    if (openDiet && openDiet.wrap !== wrap) openDiet.close();
    openDiet = { wrap, close };
    if (!box.hidden) return;
    box.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    // Keep the box on screen: shift it left at the right edge, and open it above the name when there is no room below.
    const rect = box.getBoundingClientRect();
    const margin = 8;
    const shift = Math.min(0, window.innerWidth - margin - rect.right) + Math.max(0, margin - rect.left);
    if (shift) box.style.setProperty('--shift', `${shift}px`);
    if (rect.bottom > window.innerHeight - margin && button.getBoundingClientRect().top - rect.height > margin) box.classList.add('up');
  };
  wrap.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') open(); });
  wrap.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse' && !pinned) close(); });
  button.addEventListener('focus', open);
  wrap.addEventListener('focusout', event => {
    if (!pinned && !wrap.contains(event.relatedTarget as Node | null)) close();
  });
  button.addEventListener('click', () => {
    if (pinned) close();
    else { open(); pinned = true; }
  });
  wrap.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !box.hidden) { event.stopPropagation(); close(); }
  });
  return wrap;
}
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', event => {
    if (openDiet && !openDiet.wrap.contains(event.target as Node | null)) closeOpenDiet();
  });
}

/**
 * 保健提示 under 處方警示 on the 憑單 page, never printed: 避 (避免, the warnings' own red) one line a supplement with the
 * situations that gave it; 慎 (謹慎, their yellow), 可 (建議, green) and 平 (不反對, pale green) one line each naming the
 * supplements, their situations folded under 慎、可、平的原因 (compactHints). It returns nothing on purpose: the cards' colour is
 * 處方警示's alone. The box is hidden when no supplement has a hint; parts are read together as renderRxCheck reads them.
 */
export function renderSupplementHints(box: HTMLElement, parts: CheckedPart[], data: RxData): void {
  if (!data.supplements) {
    box.hidden = false;
    box.replaceChildren(make('p', 'rx-title', '保健提示'), make('p', 'hint', '保健提示資料載入失敗，處方警示不受影響。'));
    return;
  }
  const hints = supplementHints(parts.map(part => part.rx), data.drugs, data.supplements);
  box.hidden = !hints.length;
  const lines = (items: HintLine[]) => {
    const ul = make('ul');
    for (const { level, text, names, rest } of items) {
      const li = make('li');
      const badge = make('span', 'rx-level', HINT_BADGE[level]);
      badge.dataset.level = HINT_TONE[level];
      li.append(badge, hintText(text, names, rest));
      ul.append(li);
    }
    return ul;
  };
  const { shown, reasons } = compactHints(hints);
  const children: HTMLElement[] = [make('p', 'rx-title', '保健提示（依處方的診斷與藥品；不印在憑單上）'), lines(shown)];
  if (reasons.length) {
    const details = make('details');
    const levels = [...new Set(reasons.map(reason => HINT_BADGE[reason.level]))];
    details.append(make('summary', '', `${levels.join('、')}的原因`), lines(reasons));
    children.push(details);
  }
  box.replaceChildren(...children);
}
