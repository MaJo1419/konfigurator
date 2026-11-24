/**
 * 0.276 (Basti): Felder in Rastern (z. B. Katalog „Infos“, Einstellungen „Maße“) stehen auf einer Linie.
 * Lange Beschriftungen brechen nicht mehr um, sondern werden mit „…“ gekürzt.
 * Den vollen Text zeigt ein Hinweis beim Darüberfahren mit der Maus, auf Touch-Geräten beim Antippen der Beschriftung.
 *
 * Läuft automatisch für die ganze App (auch Fenster/Dialoge): Beschriftungen der Form
 * `<label>Text<input …></label>` bekommen den Text in `<span class="lbl">` gepackt.
 * Gekürzt wird nur, wenn das umgebende Raster mehrere Spalten hat (Klasse `lbl-grid`) –
 * in einspaltigen Formularen (z. B. Handy) bleibt der volle Text stehen.
 */

const CONTROL = 'input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea';
const grids = new Set<HTMLElement>();
let tip: HTMLDivElement | null = null;
let queued = false;

function isMultiColumnGrid(el: HTMLElement): boolean {
  const cs = getComputedStyle(el);
  if (cs.display !== 'grid' && cs.display !== 'inline-grid') return false;
  return cs.gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length > 1;
}

function wrapLabel(label: HTMLLabelElement): void {
  label.dataset.lblDone = '1';
  if (label.classList.contains('check')) return;
  // Führende Text-Knoten (und kleine Auszeichnungen wie <b>) bis zum ersten Eingabefeld einsammeln
  const lead: ChildNode[] = [];
  for (const n of Array.from(label.childNodes)) {
    if (n.nodeType === Node.TEXT_NODE) { lead.push(n); continue; }
    if (n instanceof HTMLElement) {
      if (n.matches(CONTROL) || n.querySelector(CONTROL) || n.matches('input, button, .lbl')) break;
      // kleine Auszeichnungen und Zusatztexte wie <span class="muted">z. B. ZD</span> gehören zur Beschriftung
      if (/^(B|I|EM|STRONG|SMALL|ABBR|SUP|SUB|CODE|SPAN)$/.test(n.tagName)) { lead.push(n); continue; }
    }
    break;
  }
  if (!lead.some((n) => (n.textContent ?? '').trim())) return;
  if (!label.querySelector(CONTROL)) return;
  const span = document.createElement('span');
  span.className = 'lbl';
  label.insertBefore(span, lead[0]);
  const text = lead.map((n) => n.textContent ?? '').join('').replace(/\s+/g, ' ').trim();
  const t = document.createElement('span');
  t.className = 'lbl-t';
  span.append(t);
  // Einheit am Ende (z. B. „(mm)“, „(Stück)“) bleibt immer sichtbar – gekürzt wird nur der Name davor
  const m = lead.every((n) => n.nodeType === Node.TEXT_NODE) ? /^(.+?)\s*(\([^()]{1,12}\))$/.exec(text) : null;
  if (m) {
    lead.forEach((n) => n.remove());
    t.textContent = m[1];
    span.append(Object.assign(document.createElement('span'), { className: 'lbl-u', textContent: ` ${m[2]}` }));
  } else {
    lead.forEach((n) => t.append(n));
  }
  span.dataset.full = text;
  // Vorhandenen Hinweis (title) in den eigenen Hinweis übernehmen – sonst erscheinen zwei Hinweise
  if (label.title) { span.dataset.hint = label.title; label.removeAttribute('title'); }
  const parent = label.parentElement;
  if (parent && !grids.has(parent)) { grids.add(parent); parent.classList.toggle('lbl-grid', isMultiColumnGrid(parent)); }
}

function scan(): void {
  queued = false;
  document.querySelectorAll<HTMLLabelElement>('label:not([data-lbl-done])').forEach(wrapLabel);
}

function schedule(): void {
  if (queued) return;
  queued = true;
  requestAnimationFrame(scan);
}

function refreshGrids(): void {
  for (const g of grids) {
    if (!g.isConnected) { grids.delete(g); continue; }
    g.classList.toggle('lbl-grid', isMultiColumnGrid(g));
  }
}

const truncated = (s: HTMLElement) => {
  const t = s.querySelector<HTMLElement>('.lbl-t') ?? s;
  return t.scrollWidth > t.clientWidth + 1;
};

function tipText(s: HTMLElement): string {
  const full = truncated(s) ? (s.dataset.full ?? s.textContent ?? '') : '';
  const hint = s.dataset.hint ?? '';
  return [full, hint].filter(Boolean).join('\n');
}

function showTip(s: HTMLElement): void {
  const text = tipText(s);
  if (!text) return;
  tip ??= Object.assign(document.createElement('div'), { className: 'lbl-tip', role: 'tooltip' });
  // In offenen <dialog>-Fenstern muss der Hinweis im Dialog hängen (oberste Ebene)
  const host = s.closest('dialog[open]') ?? document.body;
  if (tip.parentElement !== host) host.append(tip);
  tip.textContent = text;
  tip.hidden = false;
  const r = s.getBoundingClientRect();
  const w = Math.min(360, window.innerWidth - 16);
  tip.style.maxWidth = `${w}px`;
  const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
  tip.style.left = `${left}px`;
  tip.style.top = `${r.top - 6}px`;
}

function hideTip(): void { if (tip) tip.hidden = true; }

export function startLabelFit(): void {
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  scan();
  let rt = 0;
  window.addEventListener('resize', () => { cancelAnimationFrame(rt); rt = requestAnimationFrame(refreshGrids); });
  // Maus: Hinweis sofort beim Darüberfahren
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const s = (e.target as Element | null)?.closest?.<HTMLElement>('.lbl');
    if (s) showTip(s); else hideTip();
  });
  document.addEventListener('scroll', hideTip, true);
  // Touch: Antippen der gekürzten Beschriftung klappt den vollen Text auf (nochmal tippen = zu)
  document.addEventListener('click', (e) => {
    const s = (e.target as Element | null)?.closest?.<HTMLElement>('.lbl-grid > label > .lbl');
    if (!s) return;
    const open = s.classList.contains('open');
    if (!open && !truncated(s)) return;
    e.preventDefault(); // nicht gleichzeitig ins Feld springen (Tastatur auf dem Handy)
    s.classList.toggle('open', !open);
    hideTip();
  });
}
