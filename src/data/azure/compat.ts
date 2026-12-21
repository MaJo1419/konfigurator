/**
 * Datenschicht: Funktionen im Stil von Firestore (doc, collection, getDoc, setDoc, onSnapshot,
 * writeBatch, runTransaction …), die gegen unsere API laufen. Die Repos (projects-repo, catalog-repo …) holen sie
 * über src/data/fs.ts. Das Modul braucht keine Firebase-Bibliothek.
 *
 * Unterschiede zu Firestore:
 *  – Live-Abgleich per Nachfragen (alle paar Sekunden, nur bei sichtbarem Fenster) statt Websocket.
 *  – Kein Offline-Speicher (kommt später als eigene Ausbaustufe).
 */

// ---------- Anbindung ----------
export interface AzureSetup { apiUrl: string; getToken: () => Promise<string> }
let setup: AzureSetup | undefined;
export const configureAzure = (s: AzureSetup) => { setup = s; };

export class ApiError extends Error {
  constructor(public status: number, message: string, public body?: unknown) { super(message); }
}

// ---------- 0.465 (Basti): Verbindung zur Datenbank – für die Anzeige oben (Speicherstand) ----------
let online: boolean | null = null;
const connListeners = new Set<(ok: boolean) => void>();
function setOnline(ok: boolean) {
  if (online === ok) return;
  online = ok;
  for (const f of [...connListeners]) f(ok);
}
/** Verbindung zur Datenbank: true = letzte Anfrage kam durch, false = keine Antwort / Server-Fehler, null = noch nichts gefragt */
export const connectionOk = (): boolean | null => online;
/** bei jeder Änderung der Verbindung benachrichtigen; Rückgabe = abmelden */
export function onConnection(f: (ok: boolean) => void): () => void { connListeners.add(f); return () => connListeners.delete(f); }
if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => setOnline(false));
  window.addEventListener('online', () => hub.pollSoon());
}

async function api<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  if (!setup) throw new Error('Azure-Anbindung ist nicht eingerichtet');
  const token = await setup.getToken();
  let res: Response;
  try {
    res = await fetch(setup.apiUrl.replace(/\/$/, '') + path, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch (e) { setOnline(false); throw e; }
  setOnline(res.status < 500);
  if (!res.ok) {
    let b: unknown; try { b = await res.json(); } catch { /* egal */ }
    const bb = b as { error?: string; detail?: string } | undefined;
    const msg = (bb?.error ?? `Fehler ${res.status}`) + (bb?.detail ? ` (${bb.detail.slice(0, 200)})` : '');
    throw new ApiError(res.status, msg, b);
  }
  return revive(await res.json()) as T;
}

// ---------- Werte ----------
const b64 = (u: Uint8Array): string => {
  let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export class Bytes {
  private constructor(private readonly u8: Uint8Array) {}
  static fromUint8Array(u: Uint8Array): Bytes { return new Bytes(u); }
  toUint8Array(): Uint8Array { return this.u8; }
  toJSON() { return { __bytes: b64(this.u8) }; }
}
function revive(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(revive);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.__bytes === 'string' && Object.keys(o).length === 1) return Bytes.fromUint8Array(unb64(o.__bytes));
    for (const k of Object.keys(o)) o[k] = revive(o[k]);
  }
  return v;
}

interface Sentinel { __sentinel: 'delete' | 'serverTimestamp' }
const isSentinel = (v: unknown, kind?: Sentinel['__sentinel']): v is Sentinel =>
  !!v && typeof v === 'object' && '__sentinel' in v && (kind === undefined || (v as Sentinel).__sentinel === kind);
export const deleteField = (): Sentinel => ({ __sentinel: 'delete' });
export const serverTimestamp = (): Sentinel => ({ __sentinel: 'serverTimestamp' });

/** Sentinel ersetzen, undefined weglassen */
function clean(v: unknown): unknown {
  if (isSentinel(v, 'serverTimestamp')) return Date.now();
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === 'object' && !(v instanceof Bytes)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) { if (x !== undefined && !isSentinel(x, 'delete')) out[k] = clean(x); }
    return out;
  }
  return v;
}

// ---------- Verweise ----------
export interface AzDb { readonly azure: true }
export const azDb: AzDb = { azure: true };
export interface AzCollectionRef { type: 'collection'; path: string; id: string }
export interface AzDocRef { type: 'document'; path: string; col: string; id: string }
export interface AzOrderBy { kind: 'orderBy'; field: string; dir: 'asc' | 'desc' }
export interface AzQuery { type: 'query'; path: string; orderBy?: AzOrderBy }
type Parent = AzDb | AzCollectionRef | AzDocRef;

const pathOf = (p: Parent): string => ('path' in p ? p.path : '');
const segsOf = (p: Parent, segs: string[]) => [pathOf(p), ...segs].filter(Boolean).join('/').split('/').filter(Boolean);

export function collection(parent: Parent, ...segs: string[]): AzCollectionRef {
  const parts = segsOf(parent, segs);
  return { type: 'collection', path: parts.join('/'), id: parts[parts.length - 1] ?? '' };
}
export function doc(parent: Parent, ...segs: string[]): AzDocRef {
  const parts = segsOf(parent, segs);
  const id = parts[parts.length - 1] ?? '';
  return { type: 'document', path: parts.join('/'), col: parts.slice(0, -1).join('/'), id };
}
export const orderBy = (field: string, dir: 'asc' | 'desc' = 'asc'): AzOrderBy => ({ kind: 'orderBy', field, dir });
export function query(c: AzCollectionRef | AzQuery, ...cons: AzOrderBy[]): AzQuery {
  return { type: 'query', path: c.path, ...(cons[0] ? { orderBy: cons[0] } : 'orderBy' in c && c.orderBy ? { orderBy: c.orderBy } : {}) };
}

// ---------- Schnappschüsse ----------
/** Inhalt eines Dokuments (frei, die Repos setzen ihn auf ihre Typen) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DocData = { [field: string]: any };
export class DocSnap {
  readonly id: string;
  readonly metadata = { fromCache: false, hasPendingWrites: false };
  constructor(readonly ref: AzDocRef, private readonly value: DocData | null, readonly version = 0) { this.id = ref.id; }
  exists(): boolean { return this.value !== null; }
  data(): DocData | undefined { return this.value ?? undefined; }
  get(field: string): unknown {
    let cur: unknown = this.value;
    for (const k of field.split('.')) { if (cur && typeof cur === 'object') cur = (cur as Record<string, unknown>)[k]; else return undefined; }
    return cur;
  }
}
export class QuerySnap {
  readonly metadata = { fromCache: false, hasPendingWrites: false };
  constructor(readonly docs: DocSnap[], private readonly changed: DocSnap[] = docs) {}
  get size() { return this.docs.length; }
  get empty() { return this.docs.length === 0; }
  forEach(fn: (d: DocSnap) => void) { this.docs.forEach(fn); }
  docChanges() { return this.changed.map((doc) => ({ type: 'modified' as const, doc, oldIndex: -1, newIndex: -1 })); }
}

interface Stored { col: string; id: string; data: DocData; version: number; seq: number }
const snapOf = (col: string, s: Stored) => new DocSnap(doc(azDb, col, s.id), s.data, s.version);
const enc = encodeURIComponent;

function sorted(docs: DocSnap[], o?: AzOrderBy): DocSnap[] {
  if (!o) return docs;
  const f = (d: DocSnap) => d.get(o.field) as number | string | undefined;
  return [...docs].sort((a, b) => {
    const x = f(a), y = f(b);
    const c = x === y ? 0 : x === undefined ? -1 : y === undefined ? 1 : x < y ? -1 : 1;
    return o.dir === 'desc' ? -c : c;
  });
}

// ---------- Lesen ----------
export async function getDoc(ref: AzDocRef): Promise<DocSnap> {
  const r = await api<{ doc: Stored | null }>('GET', `/api/doc?col=${enc(ref.col)}&id=${enc(ref.id)}`);
  return r.doc ? snapOf(ref.col, r.doc) : new DocSnap(ref, null);
}
export async function getDocs(q: AzCollectionRef | AzQuery): Promise<QuerySnap> {
  const r = await api<{ docs: Stored[] }>('GET', `/api/docs?col=${enc(q.path)}`);
  return new QuerySnap(sorted(r.docs.map((d) => snapOf(q.path, d)), 'orderBy' in q ? q.orderBy : undefined));
}

// ---------- Schreiben ----------
type Op =
  | { op: 'set'; col: string; id: string; data: unknown; merge?: boolean; ifVersion?: number }
  | { op: 'update'; col: string; id: string; set: Record<string, unknown>; unset: string[]; ifVersion?: number }
  | { op: 'delete'; col: string; id: string; ifVersion?: number };

function setOp(ref: AzDocRef, data: unknown, merge?: boolean): Op {
  return { op: 'set', col: ref.col, id: ref.id, data: clean(data), ...(merge ? { merge: true } : {}) };
}
function updateOp(ref: AzDocRef, data: Record<string, unknown>): Op {
  const set: Record<string, unknown> = {}; const unset: string[] = [];
  for (const [k, v] of Object.entries(data)) { if (isSentinel(v, 'delete')) unset.push(k); else if (v !== undefined) set[k] = clean(v); }
  return { op: 'update', col: ref.col, id: ref.id, set, unset };
}
const deleteOp = (ref: AzDocRef): Op => ({ op: 'delete', col: ref.col, id: ref.id });

async function apply(ops: Op[]): Promise<void> {
  if (ops.length === 0) return;
  await api('POST', '/api/apply', { ops });
  hub.pollSoon();
}

/** Große 3D-/Hintergrund-Teile aus der Datenbank ins Blob-Lager verschieben (ein Stapel pro Aufruf) */
export const migrateBlobs = () => api<{ moved: number; remaining: number }>('POST', '/api/admin/migrate-blobs', {});

/** Sicherung einspielen: Dokumente 1:1 schreiben (Bytes liegen schon als { __bytes } vor). Gibt die Zahl der geschriebenen Dokumente zurück. */
export async function importRecords(recs: { col: string; id: string; data: unknown }[]): Promise<number> {
  if (recs.length === 0) return 0;
  await api('POST', '/api/apply', { ops: recs.map((r) => ({ op: 'set', col: r.col, id: r.id, data: r.data })) });
  hub.pollSoon();
  return recs.length;
}

export const setDoc = (ref: AzDocRef, data: unknown, o?: { merge?: boolean }) => apply([setOp(ref, data, o?.merge)]);
export const updateDoc = (ref: AzDocRef, data: Record<string, unknown>) => apply([updateOp(ref, data)]);
export const deleteDoc = (ref: AzDocRef) => apply([deleteOp(ref)]);

export function writeBatch(_db?: unknown) {
  const ops: Op[] = [];
  const b = {
    set: (ref: AzDocRef, data: unknown, o?: { merge?: boolean }) => { ops.push(setOp(ref, data, o?.merge)); return b; },
    update: (ref: AzDocRef, data: Record<string, unknown>) => { ops.push(updateOp(ref, data)); return b; },
    delete: (ref: AzDocRef) => { ops.push(deleteOp(ref)); return b; },
    commit: () => apply(ops.splice(0)),
  };
  return b;
}

/** Transaktion mit Versionsprüfung: Hat sich ein gelesenes Dokument inzwischen geändert, wird alles noch einmal versucht. */
export async function runTransaction<R>(_db: unknown, fn: (tx: AzTx) => Promise<R>): Promise<R> {
  for (let attempt = 1; ; attempt++) {
    const seen = new Map<string, number>();
    const ops: Op[] = [];
    const guard = (op: Op, ref: AzDocRef): Op => (seen.has(ref.path) ? { ...op, ifVersion: seen.get(ref.path)! } : op);
    const tx: AzTx = {
      get: async (ref) => { const s = await getDoc(ref); seen.set(ref.path, s.version); return s; },
      set: (ref, data, o) => { ops.push(guard(setOp(ref, data, o?.merge), ref)); return tx; },
      update: (ref, data) => { ops.push(guard(updateOp(ref, data), ref)); return tx; },
      delete: (ref) => { ops.push(guard(deleteOp(ref), ref)); return tx; },
    };
    const result = await fn(tx);
    // gelesene, aber nicht geschriebene Dokumente werden nicht geprüft (wie bei Firestore sind Lesen+Schreiben das Maßgebliche)
    try { await apply(ops); return result; } catch (e) {
      if (e instanceof ApiError && e.status === 409 && attempt < 5) continue;
      throw e;
    }
  }
}
export interface AzTx {
  get(ref: AzDocRef): Promise<DocSnap>;
  set(ref: AzDocRef, data: unknown, o?: { merge?: boolean }): AzTx;
  update(ref: AzDocRef, data: Record<string, unknown>): AzTx;
  delete(ref: AzDocRef): AzTx;
}

// ---------- Live-Abgleich ----------
interface Listener { col: string; onChange: (c: { id: string; deleted: boolean; data: Record<string, unknown>; version: number }) => void }

class Hub {
  private listeners = new Set<Listener>();
  private cursor: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private again = false;
  intervalMs = 4000;

  add(l: Listener, seqAtLoad: number): () => void {
    this.listeners.add(l);
    if (this.cursor === null || seqAtLoad < this.cursor) this.cursor = seqAtLoad;
    this.schedule();
    return () => { this.listeners.delete(l); if (this.listeners.size === 0) this.stop(); };
  }
  private stop() { if (this.timer) clearTimeout(this.timer); this.timer = undefined; this.cursor = null; }
  private schedule(ms = this.intervalMs) {
    if (this.timer || this.listeners.size === 0) return;
    this.timer = setTimeout(() => { this.timer = undefined; void this.poll(); }, ms);
  }
  /** nach eigenen Änderungen gleich nachfragen */
  pollSoon() { if (this.listeners.size === 0) return; if (this.timer) { clearTimeout(this.timer); this.timer = undefined; } this.schedule(150); }
  async poll(): Promise<void> {
    if (this.running) { this.again = true; return; }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') { this.schedule(); return; }
    this.running = true;
    try {
      let more = true;
      while (more && this.cursor !== null && this.listeners.size) {
        const cols = [...new Set([...this.listeners].map((l) => l.col))].join(',');
        const r = await api<{ seq: number; more: boolean; changes: (Stored & { deleted: boolean })[] }>('GET', `/api/changes?since=${this.cursor}&cols=${enc(cols)}`);
        for (const c of r.changes) for (const l of [...this.listeners]) if (l.col === c.col) l.onChange({ id: c.id, deleted: c.deleted, data: c.data, version: c.version });
        this.cursor = Math.max(this.cursor, r.seq);
        more = r.more;
      }
    } catch (e) { console.warn('Abgleich fehlgeschlagen', e); }
    this.running = false;
    if (this.again) { this.again = false; this.pollSoon(); } else this.schedule();
  }
}
const hub = new Hub();
export const __hub = hub;
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') hub.pollSoon(); });

export type Unsubscribe = () => void;
export function onSnapshot(ref: AzDocRef, next: (s: DocSnap) => void, error?: (e: Error) => void): Unsubscribe;
export function onSnapshot(ref: AzCollectionRef | AzQuery, next: (s: QuerySnap) => void, error?: (e: Error) => void): Unsubscribe;
export function onSnapshot(ref: AzDocRef | AzCollectionRef | AzQuery, next: (s: never) => void, error?: (e: Error) => void): Unsubscribe {
  let off: (() => void) | undefined; let dead = false;
  const fail = (e: unknown) => error?.(e instanceof Error ? e : new Error(String(e)));
  if (ref.type === 'document') {
    void (async () => {
      try {
        const r = await api<{ doc: Stored | null; seq: number }>('GET', `/api/doc?col=${enc(ref.col)}&id=${enc(ref.id)}`);
        if (dead) return;
        let last = JSON.stringify(r.doc?.data ?? null);
        next(new DocSnap(ref, r.doc?.data ?? null, r.doc?.version ?? 0) as never);
        off = hub.add({
          col: ref.col,
          onChange: (c) => {
            if (c.id !== ref.id) return;
            const data = c.deleted ? null : c.data;
            const j = JSON.stringify(data);
            if (j === last) return;
            last = j;
            next(new DocSnap(ref, data, c.version) as never);
          },
        }, r.seq);
      } catch (e) { fail(e); }
    })();
  } else {
    const q = ref as AzCollectionRef | AzQuery;
    const order = 'orderBy' in q ? q.orderBy : undefined;
    void (async () => {
      try {
        const r = await api<{ docs: Stored[]; seq: number }>('GET', `/api/docs?col=${enc(q.path)}`);
        if (dead) return;
        const map = new Map(r.docs.map((d) => [d.id, snapOf(q.path, d)]));
        next(new QuerySnap(sorted([...map.values()], order)) as never);
        off = hub.add({
          col: q.path,
          onChange: (c) => {
            if (c.deleted) map.delete(c.id); else map.set(c.id, new DocSnap(doc(azDb, q.path, c.id), c.data, c.version));
            const changed = c.deleted ? [] : [map.get(c.id)!];
            next(new QuerySnap(sorted([...map.values()], order), changed) as never);
          },
        }, r.seq);
      } catch (e) { fail(e); }
    })();
  }
  return () => { dead = true; off?.(); };
}

// ---------- 0.498: VR mit mehreren Personen (nur im Arbeitsspeicher der API, siehe api/src/presence.ts) ----------
export interface PresencePose { id: string; name: string; head: [number, number, number, number]; hands: ([number, number, number] | null)[] }
/** eigenen Stand melden, Antwort = die anderen in derselben Anlage; `leave` = abmelden */
export async function presenceSync(room: string, me: PresencePose, leave = false): Promise<PresencePose[]> {
  const r = await api<{ others: PresencePose[] }>('POST', '/api/presence', { room, me, leave });
  return r.others ?? [];
}
