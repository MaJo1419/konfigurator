/**
 * 0.296 (Basti): Zeilenumbruch im Kurzzeichen-Feld.
 * Shift+Enter, Alt+Enter (wie in Excel) oder Strg+Enter = neue Zeile; Enter allein = Übernehmen.
 * Die neue Zeile wird selbst eingefügt (nicht dem Browser überlassen), damit es in jedem Browser gleich klappt.
 * Höchstens 3 Zeilen (siehe normalizeTag).
 */
export const TAG_MAX_LINES = 3;
export const TAG_NEWLINE_HINT = 'Shift+Enter oder Alt+Enter = neue Zeile';

/** true = Taste war ein Zeilenumbruch (eingefügt bzw. bei 3 Zeilen geschluckt) – nicht übernehmen */
export function tagNewlineKey(e: KeyboardEvent, el: HTMLTextAreaElement | HTMLInputElement): boolean {
  if (e.key !== 'Enter' || !(e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) || e.isComposing) return false;
  e.preventDefault();
  if (!(el instanceof HTMLTextAreaElement)) return true;
  const v = el.value;
  if (v.split('\n').length >= TAG_MAX_LINES) return true;
  const a = el.selectionStart ?? v.length, b = el.selectionEnd ?? a;
  if (el.maxLength > 0 && v.length - (b - a) + 1 > el.maxLength) return true;
  el.value = v.slice(0, a) + '\n' + v.slice(b);
  el.selectionStart = el.selectionEnd = a + 1;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

/** Zeilen eines Kurzzeichen-Felds (1 … 3) */
export const tagRows = (t: string | undefined) => Math.max(1, Math.min(TAG_MAX_LINES, (t ?? '').split('\n').length));

/**
 * 0.296: kleiner Hinweis unter dem Feld, solange es den Fokus hat („Shift+Enter oder Alt+Enter = neue Zeile · Enter = Übernehmen“).
 * Verschwindet beim Verlassen von selbst.
 */
export function showTagHint(el: HTMLElement): void {
  const doc = el.ownerDocument;
  if (!doc.defaultView?.matchMedia?.('(pointer: fine)').matches) return; // Touch: keine Tastatur-Kürzel
  doc.querySelectorAll('.tag-hint').forEach((x) => x.remove());
  const tip = doc.createElement('div');
  tip.className = 'tag-hint';
  tip.textContent = `${TAG_NEWLINE_HINT} · Enter = Übernehmen`;
  doc.body.append(tip);
  const place = () => {
    if (!el.isConnected) { done(); return; }
    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth, vw = doc.documentElement.clientWidth;
    tip.style.left = `${Math.max(6, Math.min(vw - w - 6, r.left + r.width / 2 - w / 2))}px`;
    tip.style.top = `${r.bottom + 6}px`;
  };
  const done = () => { tip.remove(); el.removeEventListener('blur', done); el.removeEventListener('input', place); };
  el.addEventListener('blur', done);
  el.addEventListener('input', place);
  place();
}
