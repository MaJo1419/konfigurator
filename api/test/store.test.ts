
import { memoryDb } from './pglite.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticatorFor } from '../src/auth.js';
import { migrate } from '../src/db.js';
import { buildApp } from '../src/server.js';
import { ConflictError, Store } from '../src/store.js';

async function freshDb() {
  const db = await memoryDb();
  await migrate(db, 'postgres');
  return db;
}

describe('Store', () => {
  let store: Store;
  beforeEach(async () => { store = new Store(await freshDb()); });

  it('speichert, liest, aktualisiert und löscht', async () => {
    await store.apply([{ op: 'set', col: 'projects', id: 'a', data: { name: 'A', updatedAt: 5 } }]);
    expect((await store.get('projects', 'a'))?.data).toEqual({ name: 'A', updatedAt: 5 });
    await store.apply([{ op: 'update', col: 'projects', id: 'a', set: { 'x.y': 1 }, unset: ['name'] }]);
    expect((await store.get('projects', 'a'))?.data).toEqual({ updatedAt: 5, x: { y: 1 } });
    await store.apply([{ op: 'delete', col: 'projects', id: 'a' }]);
    expect(await store.get('projects', 'a')).toBeNull();
  });

  it('changes: ohne Neuigkeiten kein Datenbankzugriff (Datenbank darf schlafen), mit Neuigkeiten richtig', async () => {
    const db = await freshDb();
    const st = new Store(db);
    const w = await st.apply([{ op: 'set', col: 'projects', id: 'a', data: { n: 1 } }]);
    const spy = vi.spyOn(db, 'selectFrom');
    const none = await st.changes(w.seq);
    expect(none).toEqual({ seq: w.seq, changes: [], more: false });
    expect(spy).not.toHaveBeenCalled();
    const w2 = await st.apply([{ op: 'set', col: 'projects', id: 'b', data: { n: 2 } }]);
    const some = await st.changes(w.seq);
    expect(some.changes.map((c) => c.id)).toEqual(['b']);
    expect(some.seq).toBe(w2.seq);
    expect(spy).toHaveBeenCalled();
  });

  it('changes: nach Neustart (nichts im Speicher) wird einmal die Datenbank gefragt', async () => {
    const db = await freshDb();
    const w = await new Store(db).apply([{ op: 'set', col: 'projects', id: 'a', data: {} }]);
    const fresh = new Store(db);
    const spy = vi.spyOn(db, 'selectFrom');
    expect((await fresh.changes(w.seq)).changes).toEqual([]);
    expect(spy).toHaveBeenCalled();
  });

  it('sortiert nach updatedAt (neueste zuerst) und kennt Unter-Collections', async () => {
    await store.apply([
      { op: 'set', col: 'projects', id: 'alt', data: { updatedAt: 1 } },
      { op: 'set', col: 'projects', id: 'neu', data: { updatedAt: 9 } },
      { op: 'set', col: 'modelFiles/m1/chunks', id: '0', data: { data: 'AAAA' } },
    ]);
    expect((await store.list('projects', 'updatedAt')).map((d) => d.id)).toEqual(['neu', 'alt']);
    expect(await store.ids('modelFiles/m1/chunks')).toEqual(['0']);
  });

  it('erkennt Konflikte über die Versionsnummer (Sperren-Logik)', async () => {
    await store.apply([{ op: 'set', col: 'locks', id: 'p', data: { holder: 'x' }, ifVersion: 0 }]);
    await expect(store.apply([{ op: 'set', col: 'locks', id: 'p', data: { holder: 'y' }, ifVersion: 0 }])).rejects.toBeInstanceOf(ConflictError);
    const cur = await store.get('locks', 'p');
    await store.apply([{ op: 'set', col: 'locks', id: 'p', data: { holder: 'y' }, ifVersion: cur!.version }]);
    expect((await store.get('locks', 'p'))?.data.holder).toBe('y');
  });

  it('macht Stapel ganz oder gar nicht', async () => {
    await store.apply([{ op: 'set', col: 'ngos', id: 'a', data: { v: 1 } }]);
    await expect(store.apply([
      { op: 'set', col: 'ngos', id: 'b', data: { v: 2 } },
      { op: 'set', col: 'ngos', id: 'a', data: { v: 3 }, ifVersion: 99 },
    ])).rejects.toBeInstanceOf(ConflictError);
    expect(await store.get('ngos', 'b')).toBeNull();
  });

  it('liefert Änderungen seit einer Nummer, auch Löschungen', async () => {
    const r1 = await store.apply([{ op: 'set', col: 'projects', id: 'a', data: { n: 1 } }]);
    await store.apply([{ op: 'set', col: 'projects', id: 'b', data: { n: 2 } }, { op: 'delete', col: 'projects', id: 'a' }]);
    const c = await store.changes(r1.seq, ['projects']);
    expect(c.changes.map((x) => [x.id, x.deleted])).toEqual([['b', false], ['a', true]]);
    expect((await store.changes(c.seq)).changes).toEqual([]);
  });

  it('verhindert Prototyp-Verschmutzung', async () => {
    await store.apply([{ op: 'set', col: 'projects', id: 'a', data: {} }]);
    await store.apply([{ op: 'update', col: 'projects', id: 'a', set: { '__proto__.polluted': 1 } }]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('API', () => {
  it('sperrt ohne Anmeldung und achtet auf Rollen', async () => {
    const db = await freshDb();
    const dev = buildApp({ db, auth: authenticatorFor('dev') });
    const locked = buildApp({ db, auth: authenticatorFor('lockdown') });
    expect((await locked.inject({ url: '/api/docs?col=projects', headers: { 'x-dev-role': 'admin' } })).statusCode).toBe(401);
    expect((await locked.inject({ url: '/health' })).statusCode).toBe(200);
    const put = (role: string, col: string) => dev.inject({ method: 'POST', url: '/api/apply', headers: { 'x-dev-role': role }, payload: { ops: [{ op: 'set', col, id: 'x', data: { a: 1 } }] } });
    expect((await put('editor', 'projects')).statusCode).toBe(200);
    expect((await put('editor', 'assets')).statusCode).toBe(403);
    expect((await put('reader', 'projects')).statusCode).toBe(403);
    expect((await put('admin', 'assets')).statusCode).toBe(200);
    expect((await put('admin', 'unbekannt')).statusCode).toBe(403);
    expect((await dev.inject({ url: '/api/docs?col=projects', headers: { 'x-dev-role': 'reader' } })).json().docs).toHaveLength(1);
    const conflict = await dev.inject({ method: 'POST', url: '/api/apply', headers: { 'x-dev-role': 'editor' }, payload: { ops: [{ op: 'set', col: 'locks', id: 'p', data: {}, ifVersion: 5 }] } });
    expect(conflict.statusCode).toBe(409);
  });
});

describe('Microsoft-Anmeldung', () => {
  it('prüft Aussteller, Empfänger, Ablauf und Rolle', async () => {
    const { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } = await import('jose');
    const { entraAuthenticator } = await import('../src/auth.js');
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), alg: 'RS256', use: 'sig', kid: 'k1' };
    const auth = entraAuthenticator({ tenantId: 'T', clientId: 'C', keys: createLocalJWKSet({ keys: [jwk] }) });
    const mk = (claims: Record<string, unknown>, o: { iss?: string; aud?: string; exp?: string } = {}) =>
      new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(o.iss ?? 'https://login.microsoftonline.com/T/v2.0')
        .setAudience(o.aud ?? 'C').setExpirationTime(o.exp ?? '5m').sign(privateKey);
    const call = async (token: string | null) => auth({ headers: token ? { authorization: `Bearer ${token}` } : {} } as never);
    expect(await call(await mk({ roles: ['editor'], name: 'Basti' }))).toEqual({ name: 'Basti', role: 'editor' });
    expect((await call(await mk({ roles: ['reader', 'admin'] })))?.role).toBe('admin');
    expect(await call(await mk({ roles: [] }))).toBeNull();
    expect(await call(await mk({ roles: ['admin'] }, { aud: 'X' }))).toBeNull();
    expect(await call(await mk({ roles: ['admin'] }, { iss: 'https://login.microsoftonline.com/FREMD/v2.0' }))).toBeNull();
    expect(await call(await mk({ roles: ['admin'] }, { exp: '-1m' }))).toBeNull();
    expect(await call('quatsch')).toBeNull();
    expect(await call(null)).toBeNull();
  });
});

describe('Store mit Blob-Lager', () => {
  it('legt Chunks im Blob-Lager ab, liest sie zurück, löscht sie und migriert Altbestand', async () => {
    const { MemoryBlobStore } = await import('../src/blob.js');
    const db = await freshDb();
    const blobs = new MemoryBlobStore();
    const plain = new Store(db);            // wie vorher: alles in der Datenbank
    await plain.apply([{ op: 'set', col: 'modelFiles/m1/chunks', id: '0', data: { data: { __bytes: 'AAAA' } } }]);
    const st = new Store(db, blobs);
    // Altbestand wird weiter gelesen
    expect((await st.get('modelFiles/m1/chunks', '0'))?.data).toEqual({ data: { __bytes: 'AAAA' } });
    // Neuer Chunk landet im Blob-Lager, Datenbank hält nur die Marke
    await st.apply([{ op: 'set', col: 'modelFiles/m1/chunks', id: '1', data: { data: { __bytes: 'BBBB' } } }]);
    expect([...blobs.items.keys()]).toEqual(['modelFiles/m1/chunks/1']);
    const raw = await db.selectFrom('docs').select('data').where('id', '=', '1').executeTakeFirstOrThrow();
    expect(raw.data).toBe('{"__blob":1}');
    expect((await st.get('modelFiles/m1/chunks', '1'))?.data).toEqual({ data: { __bytes: 'BBBB' } });
    expect((await st.list('modelFiles/m1/chunks')).map((d) => d.data)).toHaveLength(2);
    const ch = await st.changes(0);
    expect(ch.changes.find((c) => c.id === '1')?.data).toEqual({ data: { __bytes: 'BBBB' } });
    // normale Dokumente bleiben in der Datenbank
    await st.apply([{ op: 'set', col: 'projects', id: 'p', data: { n: 1 } }]);
    expect(blobs.items.size).toBe(1);
    // Migration
    expect(await st.migrateBlobs()).toEqual({ moved: 1, remaining: 0 });
    expect([...blobs.items.keys()].sort()).toEqual(['modelFiles/m1/chunks/0', 'modelFiles/m1/chunks/1']);
    expect((await st.get('modelFiles/m1/chunks', '0'))?.data).toEqual({ data: { __bytes: 'AAAA' } });
    expect(await st.migrateBlobs()).toEqual({ moved: 0, remaining: 0 });
    // Löschen räumt das Blob auf
    await st.apply([{ op: 'delete', col: 'modelFiles/m1/chunks', id: '0' }]);
    expect(blobs.items.has('modelFiles/m1/chunks/0')).toBe(false);
    expect(await st.get('modelFiles/m1/chunks', '0')).toBeNull();
  });
});
