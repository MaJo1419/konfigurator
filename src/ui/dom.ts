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
export function onAction(root: HTMLElement, handlers: Record<string, (el: HTMLElement) => void>): void {
  root.addEventListener('click', (ev) => {
    const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (el && root.contains(el) && handlers[el.dataset.action!]) {
      ev.preventDefault();
      handlers[el.dataset.action!](el);
    }
  });
}

export function toast(text: string, kind: 'ok' | 'err' = 'ok'): void {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.setAttribute('role', 'status');
  t.textContent = text;
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

export const num = (v: FormDataEntryValue | null): number => {
  const n = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
