import type { BlobStore } from './blob.js';
import type { Db } from './db.js';

/**
 * Dokumentenspeicher: der Ersatz für Firestore. Jedes Dokument ist ein JSON-Objekt mit
 * (col, id). Jede Änderung bekommt eine fortlaufende Änderungsnummer (seq), damit die App
 * mit /changes nachfragen kann, was sich seit ihrem letzten Stand geändert hat.
 */
export type Json = Record<string, unknown>;

export interface StoredDoc { col: string; id: string; data: Json; version: number; seq: number }
export interface Change extends StoredDoc { deleted: boolean }

export type Op =
  | { op: 'set'; col: string; id: string; data: Json; ifVersion?: number; merge?: boolean }
  /** Teiländerung: set = Pfade mit Punkten (z. B. "request.answer"), unset = Pfade entfernen */
  | { op: 'update'; col: string; id: string; set?: Record<string, unknown>; unset?: string[]; ifVersion?: number }
  | { op: 'delete'; col: string; id: string; ifVersion?: number };

export class ConflictError extends Error {
  constructor(public col: string, public id: string) { super(`Konflikt bei ${col}/${id}`); }
}
export class NotFoundError extends Error {
  constructor(public col: string, public id: string) { super(`Nicht gefunden: ${col}/${id}`); }
}

const MAX_BATCH = 500;

function setPath(obj: Json, path: string, value: unknown): void {
  const parts = path.split('.');
  let cur: Json = obj;
  for (const p of parts.slice(0, -1)) {
    if (p === '__proto__' || p === 'constructor' || p === 'prototype') return;
    const next = cur[p];
    if (typeof next !== 'object' || next === null || Array.isArray(next)) cur[p] = {};
    cur = cur[p] as Json;
  }
  const last = parts[parts.length - 1]!;
  if (last === '__proto__' || last === 'constructor' || last === 'prototype') return;
  cur[last] = value;
}
function unsetPath(obj: Json, path: string): void {
  const parts = path.split('.');
  let cur: Json | undefined = obj;
  for (const p of parts.slice(0, -1)) {
    const next: unknown = cur?.[p];
    if (typeof next !== 'object' || next === null) return;
    cur = next as Json;
  }
  if (cur) delete cur[parts[parts.length - 1]!];
}

const parse = (s: string): Json => JSON.parse(s) as Json;

/** Große Dateiteile (Modelle, Hintergründe) liegen im Blob-Lager, in der Datenbank nur eine Marke */
const BLOB_COL = /^(modelFiles|backdropFiles)\/[^/]+\/chunks$/;
const MARK = '{"__blob":1}';
const blobKey = (col: string, id: string) => `${col}/${id}`;

export class Store {
  /**
   * Letzte bekannte Änderungsnummer (nur im Speicher). Die App fragt alle paar Sekunden "Was ist neu?";
   * solange sich nichts geändert hat, antwortet die API daraus – ohne die Datenbank anzufassen.
   * So kann die Azure-SQL-Datenbank (Gratis-Tarif) zwischendurch schlafen.
   * Gilt nur, wenn genau EINE API-Instanz läuft (maxReplicas = 1) – alle Änderungen laufen über sie.
   */
  private knownSeq: number | null = null;
  private note(seq: number) { this.knownSeq = Math.max(this.knownSeq ?? 0, seq); }

  constructor(private db: Db, private blobs?: BlobStore) {}
  private useBlob(col: string): boolean { return !!this.blobs && BLOB_COL.test(col); }

  /** Inhalt aus der Zeile; bei Marke aus dem Blob-Lager holen */
  private async load(col: string, id: string, text: string): Promise<Json> {
    if (text === MARK && this.blobs) {
      const t = await this.blobs.get(blobKey(col, id));
      if (t === null) throw new Error(`Blob fehlt: ${col}/${id}`);
      return parse(t);
    }
    return parse(text);
  }
  private get isMssql(): boolean { return this.db.getExecutor().adapter.constructor.name === 'MssqlAdapter'; }

  async get(col: string, id: string): Promise<StoredDoc | null> {
    const r = await this.db.selectFrom('docs').selectAll().where('col', '=', col).where('id', '=', id).where('deleted', '=', 0).executeTakeFirst();
    return r ? { col, id, data: await this.load(col, id, r.data), version: r.version, seq: Number(r.seq) } : null;
  }

  /** Alle Dokumente einer Collection; sort = 'updatedAt' → neueste zuerst */
  async list(col: string, sort?: 'updatedAt'): Promise<StoredDoc[]> {
    let q = this.db.selectFrom('docs').selectAll().where('col', '=', col).where('deleted', '=', 0);
    q = sort === 'updatedAt' ? q.orderBy('updated_at', 'desc') : q.orderBy('id');
    const rows = await q.execute();
    return Promise.all(rows.map(async (r) => ({ col, id: r.id, data: await this.load(col, r.id, r.data), version: r.version, seq: Number(r.seq) })));
  }

  /** Nur die IDs (für „hat eine Zeichnung“ usw., ohne die Inhalte zu laden) */
  async ids(col: string): Promise<string[]> {
    return (await this.db.selectFrom('docs').select('id').where('col', '=', col).where('deleted', '=', 0).execute()).map((r) => r.id);
  }

  /** Eine oder mehrere Änderungen in EINER Transaktion – alles oder nichts. */
  async apply(ops: Op[]): Promise<{ seq: number; versions: number[] }> {
    if (ops.length === 0) return { seq: await this.currentSeq(), versions: [] };
    if (ops.length > MAX_BATCH) throw new Error(`Zu viele Änderungen auf einmal (max. ${MAX_BATCH})`);
    // Große Teile zuerst ins Blob-Lager (Waisen bei Abbruch sind harmlos), dann Transaktion
    const blobbed = new Map<number, string>();
    const deleted: string[] = [];
    const res = await this.db.transaction().execute(async (trx) => {
      const versions: number[] = [];
      let seq = 0;
      for (const o of ops) {
        // ohne RETURNING (Azure SQL kennt es nicht): erst hochzählen, dann in derselben Transaktion lesen
        await trx.updateTable('meta').set((eb) => ({ v: eb('v', '+', 1) })).where('k', '=', 'seq').execute();
        const bumped = await trx.selectFrom('meta').select('v').where('k', '=', 'seq').executeTakeFirstOrThrow();
        seq = Number(bumped.v);
        const row = await trx.selectFrom('docs').selectAll().where('col', '=', o.col).where('id', '=', o.id).executeTakeFirst();
        const alive = !!row && row.deleted === 0;
        const curVersion = alive ? row.version : 0;
        if (o.ifVersion !== undefined && o.ifVersion !== curVersion) throw new ConflictError(o.col, o.id);
        const now = Date.now();
        if (o.op === 'delete') {
          if (this.useBlob(o.col)) deleted.push(blobKey(o.col, o.id));
          if (row) await trx.updateTable('docs').set({ data: '{}', deleted: 1, version: (row.version ?? 0) + 1, seq, updated_at: now }).where('col', '=', o.col).where('id', '=', o.id).execute();
          versions.push(0);
          continue;
        }
        let data: Json;
        if (o.op === 'set') {
          data = o.merge && alive ? { ...(await this.load(o.col, o.id, row.data)), ...o.data } : o.data;
        } else {
          if (!alive) throw new NotFoundError(o.col, o.id);
          data = await this.load(o.col, o.id, row.data);
          for (const [p, v] of Object.entries(o.set ?? {})) setPath(data, p, v);
          for (const p of o.unset ?? []) unsetPath(data, p);
        }
        const version = (row?.version ?? 0) + 1;
        const ua = typeof data.updatedAt === 'number' ? data.updatedAt : now;
        let text = JSON.stringify(data);
        if (this.useBlob(o.col)) { await this.blobs!.put(blobKey(o.col, o.id), text); text = MARK; }
        if (row) {
          await trx.updateTable('docs').set({ data: text, deleted: 0, version, seq, updated_at: ua }).where('col', '=', o.col).where('id', '=', o.id).execute();
        } else {
          await trx.insertInto('docs').values({ col: o.col, id: o.id, data: text, version, seq, deleted: 0, updated_at: ua }).execute();
        }
        versions.push(version);
      }
      return { seq, versions };
    });
    this.note(res.seq);
    for (const k of deleted) await this.blobs?.delete(k).catch(() => {});
    return res;
  }

  async currentSeq(): Promise<number> {
    const r = await this.db.selectFrom('meta').select('v').where('k', '=', 'seq').executeTakeFirstOrThrow();
    const v = Number(r.v);
    this.note(v);
    return v;
  }

  /** Was hat sich seit `since` geändert? cols = nur diese Collections (Pfadpräfix mit * am Ende erlaubt). */
  async changes(since: number, cols?: string[], limit = 500): Promise<{ seq: number; changes: Change[]; more: boolean }> {
    if (this.knownSeq !== null && since >= this.knownSeq) return { seq: this.knownSeq, changes: [], more: false };
    // Begrenzung je Datenbank: Azure SQL kennt kein LIMIT (dort TOP), Postgres kein TOP
    const base = this.db.selectFrom('docs').selectAll().where('seq', '>', since).orderBy('seq');
    const rows = await (this.isMssql ? base.top(limit + 1) : base.limit(limit + 1)).execute();
    const match = (c: string) => !cols || cols.some((p) => (p.endsWith('*') ? c.startsWith(p.slice(0, -1)) : c === p));
    const more = rows.length > limit;
    const slice = rows.slice(0, limit);
    const changes = await Promise.all(slice.filter((r) => match(r.col)).map(async (r) => ({
      col: r.col, id: r.id, data: r.deleted ? {} : await this.load(r.col, r.id, r.data), version: r.version, seq: Number(r.seq), deleted: r.deleted === 1,
    })));
    const last = slice[slice.length - 1];
    return { seq: last ? Number(last.seq) : since, changes, more };
  }

  /**
   * Bestehende große Teile aus der Datenbank ins Blob-Lager verschieben (einmalig, wiederholbar).
   * Ändert weder Version noch Änderungsnummer. Gibt zurück, wie viele verschoben wurden und wie viele noch offen sind.
   */
  async migrateBlobs(batch = 20): Promise<{ moved: number; remaining: number }> {
    if (!this.blobs) throw Object.assign(new Error('Kein Blob-Lager eingerichtet'), { statusCode: 400 });
    const base = this.db.selectFrom('docs').select(['col', 'id', 'data', 'version']).where('deleted', '=', 0).where('data', '<>', MARK)
      .where((eb) => eb.or([eb('col', 'like', 'modelFiles/%/chunks'), eb('col', 'like', 'backdropFiles/%/chunks')]));
    const part = await (this.isMssql ? base.top(batch) : base.limit(batch)).execute();
    let moved = 0;
    for (const r of part) {
      if (!BLOB_COL.test(r.col)) continue;
      await this.blobs.put(blobKey(r.col, r.id), r.data);
      // nur wenn das Dokument unterdessen nicht geändert wurde (Version gleich)
      await this.db.updateTable('docs').set({ data: MARK }).where('col', '=', r.col).where('id', '=', r.id).where('version', '=', r.version).execute();
      moved++;
    }
    const left = await this.db.selectFrom('docs').select('id').where('deleted', '=', 0).where('data', '<>', MARK)
      .where((eb) => eb.or([eb('col', 'like', 'modelFiles/%/chunks'), eb('col', 'like', 'backdropFiles/%/chunks')])).execute();
    return { moved, remaining: left.length };
  }
}
