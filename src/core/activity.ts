/**
 * 0.421 Sicherheit: letzte Bedienung (Maus, Tasten, Touch, Mausrad) merken – gemeinsam für alle Tabs und
 * abgedockten Fenster (localStorage). 0.488: Admin-Abmeldung entfernt (Basti); bleibt für 3D-Bildrate (onInput).
 */
const KEY = 'konfigurator.lastActivity';
const EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'input', 'change'] as const;
/** höchstens alle 15 s schreiben, damit Mausbewegungen nicht ständig localStorage beschreiben */
const THROTTLE = 15_000;

let lastWrite = 0;

export function noteActivity(): void {
  const now = Date.now();
  if (now - lastWrite < THROTTLE) return;
  lastWrite = now;
  try { localStorage.setItem(KEY, String(now)); } catch { /* privater Modus o. Ä. */ }
}

/** Zeitpunkt der letzten Bedienung (ms). Noch nie gemerkt → jetzt. */
export function lastActivity(): number {
  let v = NaN;
  try { v = Number(localStorage.getItem(KEY)); } catch { /* egal */ }
  return Number.isFinite(v) && v > 0 ? Math.max(v, lastWrite) : Date.now();
}

/** 0.461: Zuhörer für jede Bedienung in einem verfolgten Fenster (z. B. 3D weckt dann die volle Bildrate) */
const inputSubs = new Set<(e: Event) => void>();
export function onInput(fn: (e: Event) => void): () => void {
  inputSubs.add(fn);
  return () => { inputSubs.delete(fn); };
}

/** Bedienung in einem Fenster (Hauptfenster oder abgedocktes Fenster) mitzählen. Rückgabe = wieder lösen. */
export function trackActivity(win: Window): () => void {
  const on = (e: Event) => { noteActivity(); for (const f of inputSubs) f(e); };
  for (const ev of EVENTS) win.addEventListener(ev, on, { capture: true, passive: true });
  return () => { for (const ev of EVENTS) win.removeEventListener(ev, on, { capture: true }); };
}

/** sofort als aktiv merken (z. B. direkt nach der Anmeldung) */
export function resetActivity(): void {
  lastWrite = 0;
  noteActivity();
}
