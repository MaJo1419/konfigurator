/** Text sicher in HTML einsetzen (Schutz vor eingeschleustem HTML). */
export function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function qs<T extends Element = HTMLElement>(root: ParentNode, sel: string): T {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`Element nicht gefunden: ${sel}`);
  return el;
}

/** Klicks auf [data-action] in einem Bereich an Handler verteilen. */
/**
 * Klicks auf [data-action] an Handler verteilen. Gibt eine Funktion zurück, die den Listener wieder entfernt
 * (0.100: nötig, wenn `root` beim Seitenwechsel bestehen bleibt – sonst sammeln sich alte Listener an).
 */
export function onAction(root: HTMLElement, handlers: Record<string, (el: HTMLElement) => void>): () => void {
  const onClick = (ev: MouseEvent) => {
    const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (el && root.contains(el) && handlers[el.dataset.action!]) {
      ev.preventDefault();
      handlers[el.dataset.action!](el);
    }
  };
  root.addEventListener('click', onClick);
  return () => root.removeEventListener('click', onClick);
}

export function toast(text: string, kind: 'ok' | 'err' = 'ok', doc: Document = document): void {
  const t = doc.createElement('div');
  t.className = `toast ${kind}`;
  t.setAttribute('role', 'status');
  t.textContent = text;
  doc.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

export const num = (v: FormDataEntryValue | null): number => {
  const n = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

/** 0.452: Felder, in denen man tippt oder auswählt (keine Haken, Knöpfe, Regler) */
const EDITABLE = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]):not([type=color]):not([type=file]), textarea, select, [contenteditable="true"]';

/** 0.452: Feld in `box`, in dem gerade getippt / eine Auswahlliste geöffnet ist – sonst null */
export function editingIn(box: Element): Element | null {
  const a = box.ownerDocument.activeElement;
  return a && a !== box && box.contains(a) && a.matches(EDITABLE) ? a : null;
}

/**
 * 0.452 (Basti): Neu-Aufbau eines Bereichs nicht ausführen, solange darin getippt oder eine Auswahlliste benutzt wird –
 * sonst verschwindet das Feld unter der Hand (Liste klappt zu, Getipptes weg). Der Aufbau wird nachgeholt,
 * sobald das Feld verlassen ist. Gibt true zurück, wenn jetzt gezeichnet werden darf.
 */
export function holdWhileEditing(box: HTMLElement, redraw: () => void): boolean {
  heldBoxes.add(box);
  releaseSelectsIn(box.ownerDocument);
  if (!editingIn(box)) return true;
  if (box.dataset.heldDraw) return false;
  box.dataset.heldDraw = '1';
  const win = box.ownerDocument.defaultView ?? window;
  const onOut = () => {
    // erst nach dem Wechsel steht fest, wo der Fokus jetzt ist (anderes Feld im selben Bereich = weiter warten)
    win.setTimeout(() => {
      if (editingIn(box)) return;
      box.removeEventListener('focusout', onOut);
      delete box.dataset.heldDraw;
      redraw();
    }, 0);
  };
  box.addEventListener('focusout', onOut);
  return false;
}

const heldBoxes = new WeakSet<HTMLElement>();
const watchedDocs = new WeakSet<Document>();
/**
 * Ist in einer Auswahlliste gewählt, ist sie fertig: Fokus weg, bevor die eigenen change-Handler laufen –
 * so baut der Bereich gleich neu auf (z. B. Felder, die von der Auswahl abhängen) statt bis zum nächsten Klick zu warten.
 */
function releaseSelectsIn(doc: Document): void {
  if (watchedDocs.has(doc)) return;
  watchedDocs.add(doc);
  doc.addEventListener('change', (e) => {
    const t = e.target as HTMLElement | null;
    if (t?.tagName !== 'SELECT' || (t as HTMLSelectElement).multiple) return;
    for (let p = t.parentElement; p; p = p.parentElement) if (heldBoxes.has(p)) { t.blur(); return; }
  }, true);
}
