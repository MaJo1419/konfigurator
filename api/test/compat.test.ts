import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticatorFor } from '../src/auth.js';
import { migrate } from '../src/db.js';
import { buildApp } from '../src/server.js';
import * as az from '../../src/data/azure/compat.js';
import { memoryDb } from './pglite.js';

/** Die App-Seite (compat.ts) gegen die echte API (mit Postgres im Speicher) – ohne Netzwerk. */
let app: ReturnType<typeof buildApp>;
const realFetch = globalThis.fetch;

beforeEach(async () => {
  const db = await memoryDb();
  await migrate(db, 'postgres');
  app = buildApp({ db, auth: authenticatorFor('dev') });
  az.configureAzure({ apiUrl: 'http://api', getToken: async () => 'x' });
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const res = await app.inject({
      method: (init?.method ?? 'GET') as 'GET' | 'POST', url: String(url).replace('http://api', ''),
      headers: { 'x-dev-role': 'admin', ...(init?.headers as Record<string, string> | undefined) },
      ...(init?.body ? { payload: init.body as string } : {}),
    });
    return { ok: res.statusCode < 400, status: res.statusCode, json: async () => res.json() } as Response;
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; vi.useRealTimers(); });

const db = az.azDb;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('App-Seite gegen die API', () => {
  it('Verweise wie bei Firestore: doc, collection, Unter-Collections', () => {
    const head = az.doc(db, 'modelFiles', 'm1');
    expect(head).toMatchObject({ path: 'modelFiles/m1', col: 'modelFiles', id: 'm1' });
    const chunk = az.doc(head, 'chunks', '0001');
    expect(chunk).toMatchObject({ path: 'modelFiles/m1/chunks/0001', col: 'modelFiles/m1/chunks', id: '0001' });
    expect(az.collection(head, 'chunks').path).toBe('modelFiles/m1/chunks');
  });

  it('speichert, liest, ändert (auch mit Punktpfad und deleteField) und löscht', async () => {
    const ref = az.doc(db, 'projects', 'p1');
    await az.setDoc(ref, { name: 'A', n: 1, drop: undefined });
    expect((await az.getDoc(ref)).data()).toEqual({ name: 'A', n: 1 });
    await az.updateDoc(ref, { 'a.b': 5, n: az.deleteField() });
    const s = await az.getDoc(ref);
    expect(s.data()).toEqual({ name: 'A', a: { b: 5 } });
    expect(s.get('a.b')).toBe(5);
    await az.deleteDoc(ref);
    expect((await az.getDoc(ref)).exists()).toBe(false);
  });

  it('Sicherung einspielen: Einträge samt Bytes landen 1:1 in der Datenbank', async () => {
    const data = new Uint8Array([1, 2, 3, 250]);
    const b64 = Buffer.from(data).toString('base64');
    const n = await az.importRecords([
      { col: 'assets', id: 'a1', data: { name: 'Säge', n: 2 } },
      { col: 'modelFiles/m/chunks', id: '0000', data: { data: { __bytes: b64 } } },
    ]);
    expect(n).toBe(2);
    expect((await az.getDoc(az.doc(db, 'assets', 'a1'))).data()).toEqual({ name: 'Säge', n: 2 });
    const c = await az.getDocs(az.collection(db, 'modelFiles/m/chunks'));
    expect((c.docs[0]!.get('data') as az.Bytes).toUint8Array()).toEqual(data);
  });

  it('Bytes (3D-Stücke) kommen unverändert zurück', async () => {
    const data = Uint8Array.from({ length: 70000 }, (_, i) => i % 251);
    await az.setDoc(az.doc(db, 'modelFiles', 'm', 'chunks', '0000'), { data: az.Bytes.fromUint8Array(data) });
    const s = await az.getDocs(az.collection(db, 'modelFiles/m/chunks'));
    expect(s.size).toBe(1);
    expect((s.docs[0]!.get('data') as az.Bytes).toUint8Array()).toEqual(data);
  });

  it('Sortierung wie orderBy und Stapel', async () => {
    const b = az.writeBatch(db);
    b.set(az.doc(db, 'projects', 'alt'), { updatedAt: 1 }); b.set(az.doc(db, 'projects', 'neu'), { updatedAt: 9 });
    await b.commit();
    const s = await az.getDocs(az.query(az.collection(db, 'projects'), az.orderBy('updatedAt', 'desc')));
    expect(s.docs.map((d) => d.id)).toEqual(['neu', 'alt']);
  });

  it('Transaktion: zwei gleichzeitig – nur eine gewinnt die Sperre', async () => {
    const ref = az.doc(db, 'locks', 'p');
    const take = (me: string) => az.runTransaction(db, async (tx) => {
      const s = await tx.get(ref);
      if (s.exists() && s.get('holder') !== me) return 'belegt';
      tx.set(ref, { holder: me });
      return 'ok';
    });
    const [a, b] = await Promise.all([take('A'), take('B')]);
    expect([a, b].sort()).toEqual(['belegt', 'ok']);
  });

  it('Live-Abgleich: Dokument- und Collection-Abos bekommen Änderungen anderer', async () => {
    az.__hub.intervalMs = 30;
    const seenDoc: unknown[] = []; const seenCol: string[][] = [];
    const u1 = az.onSnapshot(az.doc(db, 'projects', 'x'), ((s: az.DocSnap) => seenDoc.push(s.data() ?? null)) as never);
    const u2 = az.onSnapshot(az.collection(db, 'projects'), ((s: az.QuerySnap) => seenCol.push(s.docs.map((d) => d.id))) as never);
    await wait(100);
    expect(seenDoc).toEqual([null]); expect(seenCol).toEqual([[]]);
    await az.setDoc(az.doc(db, 'projects', 'x'), { v: 1 });
    await wait(400);
    expect(seenDoc.at(-1)).toEqual({ v: 1 });
    expect(seenCol.at(-1)).toEqual(['x']);
    await az.deleteDoc(az.doc(db, 'projects', 'x'));
    await wait(400);
    expect(seenDoc.at(-1)).toBeNull(); expect(seenCol.at(-1)).toEqual([]);
    u1(); u2();
  });
});
