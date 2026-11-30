/**
 * 0.335 (Basti): eine Farbauswahl für alle Farbfelder – wie bei den Bereichen.
 * Standardfarben (Admin, mit Namen) + „Farben dieser Anlage“ + „Eigene Farbe …“.
 * Eine eigene Farbe kommt in die Liste dieser Anlage und steht dann überall in der Anlage zur Auswahl;
 * die Standardfarben bleiben davon unberührt.
 *
 * Farbfeld im HTML: {@link colorPick}. Es ist ein `<input type="button">` – nach der Auswahl bekommt es den
 * neuen Wert und löst ein „change“ aus, wie ein normales Farbfeld. Die Auswahl öffnet sich als eigenes
 * Fenster am Seitenende, klappt also nicht zu, wenn das Panel dahinter neu gezeichnet wird.
 */
import { DEFAULT_COLORS, isHex, type NamedColor } from '@/domain/colors';
import { esc } from './dom';

let globalColors: NamedColor[] = DEFAULT_COLORS;
let projectColors: string[] = [];
let addProjectColor: ((c: string) => void) | null = null;

/** Standardfarben aus dem Admin (null/leer = eingebaute Liste) */
export function setGlobalColors(list: NamedColor[] | null): void { globalColors = list?.length ? list : DEFAULT_COLORS; }
export const getGlobalColors = (): NamedColor[] => globalColors;
/** eigene Farben der offenen Anlage und wie eine neue gespeichert wird (null = keine Anlage offen) */
export function setProjectColors(list: string[], add: ((c: string) => void) | null): void {
  projectColors = list.filter(isHex).map((c) => c.toLowerCase());
  addProjectColor = add;
}

/** Name zu einer Farbe (Standardliste), sonst der Wert */
export function nameOfColor(c: string): string {
  return globalColors.find((x) => x.c === c.toLowerCase())?.name || c;
}

/**
 * Farbfeld. `attrs` = eigene data-Attribute (z. B. `data-drw-vcol="…"`), `none` = Beschriftung für „keine eigene Farbe“
 * (Wert danach leer), `title` = Überschrift der Auswahl.
 */
export function colorPick(attrs: string, value: string | undefined, o: { title: string; none?: string; disabled?: boolean; cls?: string }): string {
  const v = value && isHex(value) ? value.toLowerCase() : '';
  return `<input type="button" class="cpick${v ? '' : ' empty'}${o.cls ? ` ${o.cls}` : ''}" data-cpick="${esc(o.title)}"${o.none ? ` data-cpick-none="${esc(o.none)}"` : ''} ${attrs} value="${esc(v)}" style="--c:${esc(v || 'transparent')}" title="${esc(`${o.title}: ${v ? nameOfColor(v) : (o.none ?? 'keine')}`)}" aria-label="${esc(o.title)}"${o.disabled ? ' disabled' : ''} />`;
}

let pop: HTMLDivElement | null = null;
let target: HTMLInputElement | null = null;
let cleanup: (() => void) | null = null;

function close() {
  cleanup?.();
  cleanup = null;
  pop?.remove();
  pop = null;
  target = null;
}

/** Merkmale eines Farbfelds (alle data-Attribute) – um es nach dem Neuzeichnen des Panels wiederzufinden */
const sig = (t: HTMLElement) => [...t.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `${a.name}=${a.value}`).sort().join('|');
let targetRoot: HTMLElement | null = null;
let targetSig = '';

function pick(c: string) {
  let t = target;
  const root = targetRoot, s = targetSig;
  close();
  if (!t) return;
  // 0.337: wurde das Panel inzwischen neu gezeichnet (z. B. „Gespeichert“, neue Linien), ist das alte Feld weg –
  // dann das gleiche Feld im neuen Panel nehmen, sonst käme die Auswahl nirgends an
  if (!t.isConnected && root) t = [...root.querySelectorAll<HTMLInputElement>('input[data-cpick]')].find((x) => sig(x) === s) ?? null;
  if (!t) return;
  t.value = c;
  t.style.setProperty('--c', c || 'transparent');
  t.classList.toggle('empty', !c);
  t.dispatchEvent(new Event('change', { bubbles: true }));
}

function open(t: HTMLInputElement) {
  close();
  target = t;
  const d = t.ownerDocument;
  const cur = t.value.toLowerCase();
  const sw = (list: NamedColor[]) => list.map(({ c, name }) =>
    `<button type="button" class="${c === cur ? 'on' : ''}" data-cp="${c}" style="--c:${c}" title="${esc(name || c)}" aria-label="${esc(name || c)}"></button>`).join('');
  const own = projectColors.filter((c) => !globalColors.some((g) => g.c === c));
  pop = d.createElement('div');
  pop.className = 'cpick-pop area-pop';
  pop.setAttribute('role', 'dialog');
  pop.innerHTML = `<div class="pop-title">${esc(t.dataset.cpick ?? 'Farbe')}</div>
    <div class="swatches">${sw(globalColors)}</div>
    ${own.length ? `<div class="pop-sub">Farben dieser Anlage</div><div class="swatches">${sw(own.map((c) => ({ c, name: `eigene Farbe ${c}` })))}</div>` : ''}
    ${t.dataset.cpickNone ? `<button type="button" class="pop-item cpick-none${cur ? '' : ' on'}" data-cp="">○ ${esc(t.dataset.cpickNone)}</button>` : ''}
    <label class="own"><input type="color" data-cp-own value="${esc(cur || '#2563eb')}" /> Eigene Farbe …</label>
    <p class="muted small" style="margin:2px 10px 6px">${addProjectColor ? 'Eigene Farben kommen in die Liste dieser Anlage und stehen dann überall in der Anlage zur Auswahl.' : 'Eigene Farbe nur für dieses Feld.'}</p>`;
  d.body.append(pop);
  const r = t.getBoundingClientRect();
  const W = d.defaultView?.innerWidth ?? 1200, H = d.defaultView?.innerHeight ?? 800;
  const w = pop.offsetWidth, h = pop.offsetHeight;
  pop.style.left = `${Math.round(Math.min(Math.max(8, r.left), W - w - 8))}px`;
  pop.style.top = `${Math.round(r.bottom + 6 + h > H - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6)}px`;
  pop.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cp]');
    if (b) pick(b.dataset.cp ?? '');
  });
  pop.addEventListener('change', (e) => {
    const i = e.target as HTMLInputElement;
    if (!i.matches('[data-cp-own]') || !isHex(i.value)) return;
    const c = i.value.toLowerCase();
    if (!globalColors.some((g) => g.c === c) && !projectColors.includes(c)) { projectColors = [...projectColors, c]; addProjectColor?.(c); }
    pick(c);
  });
  const onDown = (e: PointerEvent) => { if (pop && !pop.contains(e.target as Node) && e.target !== t) close(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  d.addEventListener('pointerdown', onDown, true);
  d.addEventListener('keydown', onKey, true);
  cleanup = () => { d.removeEventListener('pointerdown', onDown, true); d.removeEventListener('keydown', onKey, true); };
}

/** Farbfelder in `root` anklickbar machen (einmal je Panel aufrufen) */
export function bindColorPicks(root: HTMLElement): () => void {
  const onClick = (e: MouseEvent) => {
    const t = (e.target as HTMLElement).closest<HTMLInputElement>('input[data-cpick]');
    if (!t || !root.contains(t) || t.disabled) return;
    e.preventDefault();
    e.stopPropagation();
    if (target === t) { close(); return; }
    open(t);
    targetRoot = root;
    targetSig = sig(t);
  };
  root.addEventListener('click', onClick);
  return () => root.removeEventListener('click', onClick);
}
