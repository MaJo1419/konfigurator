import { isAdmin, logout, type User } from '@/data/auth';
import { lastActivity, resetActivity, trackActivity } from '@/core/activity';

/**
 * 0.421 Sicherheit (Basti): Admin meldet sich nach 30 Minuten ohne Bedienung selbst ab.
 * Gilt auch, wenn der Browser zu war: Beim nächsten Öffnen ist die letzte Bedienung zu lange her → Passwortseite.
 * Eine Minute vorher erscheint ein Hinweis; jede Bedienung (auch in anderen Tabs/abgedockten Fenstern) hält wach.
 * Der normale Zugang bleibt unberührt.
 */
export const ADMIN_IDLE_MIN = 30;
const IDLE_MS = ADMIN_IDLE_MIN * 60_000;
const WARN_MS = 60_000;
const FLAG = 'konfigurator.adminTimedOut';

let timer: number | undefined;
let warnEl: HTMLElement | undefined;
let untrack: (() => void) | undefined;
let wasAdmin = false;

function hideWarn(): void { warnEl?.remove(); warnEl = undefined; }

function showWarn(secs: number): void {
  if (!warnEl) {
    warnEl = document.createElement('div');
    warnEl.className = 'toast err admin-idle-warn';
    warnEl.setAttribute('role', 'alert');
    document.body.append(warnEl);
  }
  warnEl.textContent = `Admin wird in ${secs} s abgemeldet (${ADMIN_IDLE_MIN} Minuten ohne Bedienung). Maus bewegen, um angemeldet zu bleiben.`;
}

function check(): void {
  if (!isAdmin()) { hideWarn(); return; }
  const idle = Date.now() - lastActivity();
  if (idle >= IDLE_MS) {
    hideWarn();
    try { sessionStorage.setItem(FLAG, '1'); } catch { /* egal */ }
    void logout();
    return;
  }
  if (idle >= IDLE_MS - WARN_MS) showWarn(Math.max(1, Math.ceil((IDLE_MS - idle) / 1000)));
  else hideWarn();
}

/** bei jeder Änderung der Anmeldung aufrufen (main.ts → watchUser) */
export function watchAdminIdle(user: User | null): void {
  untrack ??= trackActivity(window);
  const admin = isAdmin(user);
  if (admin && !wasAdmin) {
    // gerade erst angemeldet (Passwort getippt) → ab jetzt zählen; beim Öffnen mit gemerkter Anmeldung zählt der alte Stand
    if (Date.now() - lastActivity() < 2 * 60_000) resetActivity();
  }
  wasAdmin = admin;
  clearInterval(timer);
  timer = undefined;
  hideWarn();
  if (!admin) return;
  check();
  timer = window.setInterval(check, 1000);
}

/** Passwortseite: Hinweis, wenn Admin wegen Untätigkeit abgemeldet wurde (einmalig) */
export function takeAdminTimedOut(): boolean {
  try {
    const v = sessionStorage.getItem(FLAG) === '1';
    sessionStorage.removeItem(FLAG);
    return v;
  } catch { return false; }
}
