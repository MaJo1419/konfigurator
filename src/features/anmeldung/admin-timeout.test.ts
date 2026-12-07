import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 0.421: Admin-Abmeldung nach 30 Minuten ohne Bedienung – ohne Browser, mit Ersatz für localStorage/window/document
const state = { admin: true };
const logout = vi.fn(async () => { state.admin = false; });
vi.mock('@/data/auth', () => ({ isAdmin: () => state.admin, logout: () => logout() }));

function store(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, get length() { return m.size; } } as Storage;
}
const listeners: Record<string, (() => void)[]> = {};
const els: { textContent: string; removed: boolean }[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-07T10:00:00Z'));
  vi.resetModules();
  logout.mockClear();
  state.admin = true;
  for (const k of Object.keys(listeners)) delete listeners[k];
  els.length = 0;
  vi.stubGlobal('localStorage', store());
  vi.stubGlobal('sessionStorage', store());
  vi.stubGlobal('window', {
    addEventListener: (ev: string, f: () => void) => { (listeners[ev] ??= []).push(f); },
    removeEventListener: () => {},
    setInterval: (f: () => void, ms: number) => setInterval(f, ms),
  });
  vi.stubGlobal('document', {
    createElement: () => { const e = { textContent: '', removed: false, className: '', setAttribute() {}, remove() { e.removed = true; } }; els.push(e); return e; },
    body: { append() {} },
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const user = {} as never;
const move = () => listeners.pointermove?.forEach((f) => f());

describe('Admin-Abmeldung', () => {
  it('meldet nach 30 Minuten ohne Bedienung ab, mit Hinweis eine Minute vorher', async () => {
    const m = await import('./admin-timeout');
    m.watchAdminIdle(user);
    vi.advanceTimersByTime(29 * 60_000 + 5_000);
    expect(els.at(-1)?.textContent).toContain('abgemeldet');
    expect(logout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(logout).toHaveBeenCalledTimes(1);
    expect(m.takeAdminTimedOut()).toBe(true);
    expect(m.takeAdminTimedOut()).toBe(false);
  });

  it('Bedienung hält angemeldet', async () => {
    const m = await import('./admin-timeout');
    m.watchAdminIdle(user);
    for (let i = 0; i < 6; i++) { vi.advanceTimersByTime(20 * 60_000); move(); }
    expect(logout).not.toHaveBeenCalled();
  });

  it('beim Öffnen mit alter Anmeldung (Browser war zu) sofort abmelden', async () => {
    localStorage.setItem('konfigurator.lastActivity', String(Date.now() - 3 * 3600_000));
    const m = await import('./admin-timeout');
    m.watchAdminIdle(user);
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('normaler Zugang wird nie abgemeldet', async () => {
    state.admin = false;
    const m = await import('./admin-timeout');
    m.watchAdminIdle(user);
    vi.advanceTimersByTime(5 * 3600_000);
    expect(logout).not.toHaveBeenCalled();
  });
});
