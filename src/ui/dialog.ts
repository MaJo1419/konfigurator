import { errorText } from '@/core/errors';
import { esc } from './dom';

/**
 * Modales Fenster mit Formular. `body` ist HTML für den Inhalt.
 * `onSubmit` bekommt das Formular; wirft es einen Fehler, bleibt das Fenster offen und zeigt ihn an.
 * Gibt das <dialog>-Element zurück, damit der Inhalt Ereignisse binden kann.
 */
export function openDialog(opts: {
  title: string;
  body: string;
  submitLabel?: string;
  danger?: { label: string; onClick: () => Promise<void> | void };
  onSubmit?: (form: HTMLFormElement) => Promise<void> | void;
  wide?: boolean;
  /** 0.086: Beschriftung des Schließen-Knopfs (ohne onSubmit) */
  closeLabel?: string;
  /** 0.086: wird beim Schließen aufgerufen (✕, Knopf, Esc oder nach dem Speichern) */
  onClose?: () => void;
  /**
   * 0.099: ✕ und Esc speichern (wie der Speichern-Knopf), kein „Abbrechen“.
   * Klappt das Speichern nicht, bleibt das Fenster offen; ✕ ein zweites Mal schließt dann ohne Speichern.
   */
  closeSubmits?: boolean;
  /** 0.143: groß öffnen (auch außerhalb des Admin-Bereichs); ⤢ schaltet um */
  large?: boolean;
}): HTMLDialogElement {
  // 0.403 (Basti): ist die Funktionszentrale offen, gehen die Fenster dort auf (zweiter Bildschirm)
  const doc = dialogDoc && dialogDoc.defaultView && !dialogDoc.defaultView.closed ? dialogDoc : document;
  const dlg = doc.createElement('dialog');
  // 0.142: im Admin-Bereich groß (fast ganzer Bildschirm); ⤢ schaltet um, gemerkt im Browser
  const large = opts.large ?? isLarge();
  dlg.className = `dlg${opts.wide ? ' wide' : ''}${large ? ' large' : ''}`;
  dlg.innerHTML = `
    <form method="dialog" novalidate>
      <header class="dlg-head">
        <h2>${esc(opts.title)}</h2>
        ${inAdmin() || opts.large ? '<button type="button" class="icon-btn" data-size title="Fenster groß / klein" aria-label="Fenster groß oder klein">⤢</button>' : ''}
        <button type="button" class="icon-btn" data-close aria-label="Schließen">✕</button>
      </header>
      <div class="dlg-body">${opts.body}</div>
      <p class="msg err" role="alert"></p>
      <footer class="dlg-foot">
        ${opts.danger ? `<button type="button" class="btn danger" data-danger>${esc(opts.danger.label)}</button>` : ''}
        <span class="spacer"></span>
        ${opts.onSubmit && opts.closeSubmits ? '' : `<button type="button" class="btn" data-close>${opts.onSubmit ? 'Abbrechen' : esc(opts.closeLabel ?? 'Schließen')}</button>`}
        ${opts.onSubmit ? `<button type="submit" class="btn primary-inline">${esc(opts.submitLabel ?? 'Speichern')}</button>` : ''}
      </footer>
    </form>`;
  doc.body.append(dlg);
  openDlgs.add(dlg);
  const form = dlg.querySelector('form')!;
  const msg = dlg.querySelector<HTMLElement>('.msg')!;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    openDlgs.delete(dlg);
    opts.onClose?.();
    dlg.close();
    dlg.remove();
  };
  let failedOnce = false;
  const tryClose = () => {
    if (!(opts.closeSubmits && opts.onSubmit) || failedOnce) { close(); return; }
    form.requestSubmit();
  };
  dlg.querySelector('[data-size]')?.addEventListener('click', () => {
    const on = !dlg.classList.contains('large');
    dlg.classList.toggle('large', on);
    if (inAdmin()) try { localStorage.setItem(LARGE_KEY, on ? '1' : '0'); } catch { /* egal */ }
    window.dispatchEvent(new Event('resize')); // 3D-Ansichten im Fenster passen sich an
  });
  dlg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', tryClose));
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); tryClose(); });

  let busy = false;
  const run = async (fn: () => Promise<void> | void, btn: HTMLButtonElement | null) => {
    // 0.100: während gespeichert wird, nicht noch einmal auslösen (Doppelklick, ✕, Esc)
    if (busy || closed) return;
    busy = true;
    msg.textContent = '';
    if (btn) btn.disabled = true;
    try { await fn(); close(); }
    catch (e) {
      msg.textContent = errorText(e);
      if (opts.closeSubmits) { failedOnce = true; msg.textContent += ' (✕ noch einmal = ohne Speichern schließen)'; }
    }
    finally { busy = false; if (btn) btn.disabled = false; }
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (opts.onSubmit) void run(() => opts.onSubmit!(form), form.querySelector('[type=submit]'));
  });
  dlg.querySelector<HTMLButtonElement>('[data-danger]')?.addEventListener('click', (e) => {
    if ((dlg.ownerDocument.defaultView ?? window).confirm('Wirklich löschen?')) void run(opts.danger!.onClick, e.currentTarget as HTMLButtonElement);
  });
  dlg.showModal();
  if (doc !== document) try { doc.defaultView?.focus(); } catch { /* egal */ }
  return dlg;
}

/** 0.403: Dokument, in dem neue Fenster aufgehen (Funktionszentrale) – null = Hauptfenster */
let dialogDoc: Document | null = null;
const openDlgs = new Set<HTMLDialogElement>();
/**
 * 0.403 (Basti): Funktionszentrale auf/zu. Beim Schließen wandern noch offene Fenster ins Hauptfenster zurück
 * (gehen sonst mit dem Fenster verloren).
 */
export function setDialogDoc(doc: Document | null): void {
  const old = dialogDoc;
  dialogDoc = doc;
  if (doc || !old) return;
  for (const d of [...openDlgs]) {
    if (!d.isConnected) { openDlgs.delete(d); continue; }
    if (d.ownerDocument !== old) continue;
    try { d.close(); } catch { /* egal */ }
    document.body.append(d);
    try { d.showModal(); } catch { /* egal */ }
  }
}

const LARGE_KEY = 'konfigurator.dlg-large';
const inAdmin = () => location.hash.startsWith('#/admin');
function isLarge(): boolean {
  if (!inAdmin()) return false;
  try { return localStorage.getItem(LARGE_KEY) !== '0'; } catch { return true; }
}

/** Fehler für Formularprüfung – wird im Dialog angezeigt. */
export function fail(message: string): never {
  throw new Error(message);
}
