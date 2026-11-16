/**
 * 0.150 (Basti): Zähler für Firestore-Zugriffe – „was zählt als Lese-/Schreibvorgang?“.
 * Geschätzt im Browser (Firebase rechnet selbst, die echte Zahl steht in der Firebase Console → Firestore → Nutzung).
 * Zwei Stände: seit dem Neuladen dieses Fensters und „heute in diesem Browser“ (alle Fenster/Tabs zusammen,
 * Tag wie bei Firebase: Neustart um Mitternacht Pazifik-Zeit = 9:00 Uhr bei uns).
 * Kann später einfach wieder raus (nur data/fs.ts und die Anzeige im 👁-Menü benutzen ihn).
 */
export type UsageKind = 'reads' | 'writes' | 'deletes';
/** je Art: Collection → Anzahl */
export type UsageCounts = Record<UsageKind, Record<string, number>>;
export interface DayUsage extends UsageCounts { day: string }

const KEY = 'konfigurator-fs-usage-v1';
const empty = (): UsageCounts => ({ reads: {}, writes: {}, deletes: {} });

/** Firebase-Tag (Pazifik-Zeit) als JJJJ-MM-TT */
export function quotaDay(now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch { return now.toISOString().slice(0, 10); }
}

export const total = (c: Record<string, number>): number => Object.values(c).reduce((a, b) => a + b, 0);

let session = empty();
let pending = empty();
let flushTimer = 0;
const subs = new Set<() => void>();
let notifyTimer = 0;

/** Zugriff zählen (Collection = erster Teil des Pfads) */
export function countUsage(kind: UsageKind, area: string, n = 1): void {
  if (!(n > 0)) return;
  const a = area || '?';
  session[kind][a] = (session[kind][a] ?? 0) + n;
  pending[kind][a] = (pending[kind][a] ?? 0) + n;
  if (!flushTimer && typeof window !== 'undefined') flushTimer = window.setTimeout(flush, 2000);
  if (!notifyTimer && typeof window !== 'undefined') notifyTimer = window.setTimeout(() => { notifyTimer = 0; subs.forEach((f) => f()); }, 300);
}

function readDay(): DayUsage {
  const day = quotaDay();
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as DayUsage | null;
    if (v && v.day === day) return { day, reads: v.reads ?? {}, writes: v.writes ?? {}, deletes: v.deletes ?? {} };
  } catch { /* egal */ }
  return { day, ...empty() };
}

/** offene Zähler in den Tagesstand übernehmen (mehrere Tabs addieren sich) */
function flush(): void {
  flushTimer = 0;
  const d = readDay();
  for (const k of ['reads', 'writes', 'deletes'] as const) {
    for (const [a, n] of Object.entries(pending[k])) d[k][a] = (d[k][a] ?? 0) + n;
  }
  pending = empty();
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* egal */ }
}

export function sessionUsage(): UsageCounts { return session; }
export function dayUsage(): DayUsage {
  const d = readDay();
  for (const k of ['reads', 'writes', 'deletes'] as const) {
    for (const [a, n] of Object.entries(pending[k])) d[k][a] = (d[k][a] ?? 0) + n;
  }
  return d;
}
export function resetUsage(): void {
  session = empty(); pending = empty();
  try { localStorage.removeItem(KEY); } catch { /* egal */ }
  subs.forEach((f) => f());
}
export function onUsage(f: () => void): () => void { subs.add(f); return () => subs.delete(f); }

if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { if (flushTimer) { clearTimeout(flushTimer); flush(); } });

// ---- „Weiterhören“: Firebase rechnet bei einem Abo nach mehr als 30 min Pause wieder alle Dokumente ----
const SEEN_KEY = 'konfigurator-fs-seen-v1';
const RESUME_MS = 30 * 60 * 1000;
let seen: Record<string, number> | null = null;
const loadSeen = () => {
  if (seen) return seen;
  try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') as Record<string, number>; } catch { seen = {}; }
  return seen!;
};
/** war dieses Abo in diesem Browser in den letzten 30 min aktiv? */
export function recentlyListened(key: string, now = Date.now()): boolean {
  const t = loadSeen()[key];
  return t !== undefined && now - t < RESUME_MS;
}
let seenTimer = 0;
export function touchListened(key: string, now = Date.now()): void {
  const s = loadSeen();
  s[key] = now;
  if (!seenTimer && typeof window !== 'undefined') {
    seenTimer = window.setTimeout(() => {
      seenTimer = 0;
      const cut = Date.now() - RESUME_MS;
      for (const [k, t] of Object.entries(s)) if (t < cut) delete s[k];
      try { localStorage.setItem(SEEN_KEY, JSON.stringify(s)); } catch { /* egal */ }
    }, 2000);
  }
}
