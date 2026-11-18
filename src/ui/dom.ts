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
