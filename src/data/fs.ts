/**
 * 0.150: Firestore-Funktionen mit Zähler (siehe usage.ts). Die Repos holen onSnapshot, getDoc, getDocs, setDoc,
 * updateDoc, deleteDoc, writeBatch und runTransaction von hier statt direkt aus 'firebase/firestore'.
 * Alles andere bleibt wie bei Firebase. Zum Ausbauen: Importe in src/data zurück auf 'firebase/firestore'.
 *
 * Geschätzt wird wie Firebase abrechnet:
 *  – Abo (onSnapshot): beim ersten Stand vom Server alle Dokumente (mind. 1), außer das Abo lief in diesem Browser
 *    vor weniger als 30 min (dann nur die geänderten); danach je geändertes Dokument 1.
 *  – getDoc 1, getDocs je Dokument (mind. 1) – aus dem Offline-Speicher 0.
 *  – Schreiben/Löschen je Dokument 1 (Stapel und Transaktionen je Vorgang).
 */
import * as F from 'firebase/firestore';
import type {
  DocumentData, DocumentReference, DocumentSnapshot, FirestoreError, Query, QuerySnapshot, Transaction, Unsubscribe,
  UpdateData, WithFieldValue, PartialWithFieldValue, SetOptions, WriteBatch, Firestore,
} from 'firebase/firestore';
import { countUsage, recentlyListened, touchListened } from './usage';
import { BACKEND } from '@/core/config';
import * as AZ from './azure/compat';
import './backend';

const az = BACKEND === 'azure';
/** Typ-Anpassung: die Azure-Schicht hat dieselben Funktionen, nur eigene Verweis-Typen */
const as = <T>(v: unknown) => v as T;

// Baustein-Funktionen: je nach Backend Firestore oder Azure
export const collection = as<typeof F.collection>(az ? AZ.collection : F.collection);
export const doc = as<typeof F.doc>(az ? AZ.doc : F.doc);
export const query = as<typeof F.query>(az ? AZ.query : F.query);
export const orderBy = as<typeof F.orderBy>(az ? AZ.orderBy : F.orderBy);
export const deleteField = as<typeof F.deleteField>(az ? AZ.deleteField : F.deleteField);
export const serverTimestamp = as<typeof F.serverTimestamp>(az ? AZ.serverTimestamp : F.serverTimestamp);
export const Bytes = as<typeof F.Bytes>(az ? AZ.Bytes : F.Bytes);
export type Bytes = F.Bytes;

/** erster Teil des Pfads = Collection */
const areaOf = (path: string | undefined) => (path ?? '').split('/')[0] || '?';
const pathOf = (ref: unknown): string | undefined => {
  const r = ref as { path?: unknown; type?: string; _query?: { path?: { canonicalString?: () => string } } };
  if (typeof r.path === 'string') return r.path;
  return r._query?.path?.canonicalString?.();
};

/**
 * 0.200 `serverOnly`: nur Stände vom Server weitergeben (der Offline-Speicher kann veraltet sein, z. B. bei Sperren).
 * Der erste Server-Stand kommt dann immer an, auch wenn er gleich aussieht wie der aus dem Speicher.
 */
export interface SnapOpts { serverOnly?: boolean }
export function onSnapshot<T>(ref: DocumentReference<T>, next: (s: DocumentSnapshot<T>) => void, error?: (e: FirestoreError) => void, o?: SnapOpts): Unsubscribe;
export function onSnapshot<T>(ref: Query<T>, next: (s: QuerySnapshot<T>) => void, error?: (e: FirestoreError) => void, o?: SnapOpts): Unsubscribe;
export function onSnapshot(ref: DocumentReference | Query, next: (s: never) => void, error?: (e: FirestoreError) => void, o?: SnapOpts): Unsubscribe {
  if (az) return AZ.onSnapshot(ref as never, next, error as never);
  const isDoc = ref.type === 'document';
  const key = (isDoc ? 'd:' : 'q:') + (pathOf(ref) ?? '?');
  const resumed = recentlyListened(key);
  let first = true, synced = false, lastJson = '';
  const touch = window.setInterval(() => touchListened(key), 60_000);
  const unsub = F.onSnapshot(ref as Query, { includeMetadataChanges: true }, (raw: unknown) => {
    const fromServer = !(raw as { metadata: { fromCache: boolean } }).metadata.fromCache;
    let changed: boolean, n: number, area: string;
    if (isDoc) {
      const s = raw as DocumentSnapshot;
      const json = s.exists() ? JSON.stringify(s.data()) : '∅';
      changed = json !== lastJson;
      lastJson = json;
      area = areaOf(s.ref.path);
      n = changed ? 1 : 0;
      if (fromServer && !synced) n = resumed ? n : 1;
    } else {
      const s = raw as QuerySnapshot;
      const ch = s.docChanges().filter((c) => c.type !== 'removed');
      changed = s.docChanges().length > 0;
      area = areaOf(s.docs[0]?.ref.path ?? pathOf(ref));
      n = ch.length;
      if (fromServer && !synced) n = resumed ? n : Math.max(1, s.size);
    }
    const firstServer = fromServer && !synced;
    if (fromServer || synced) {
      if (n) countUsage('reads', area, n);
      synced = true;
      touchListened(key);
    }
    // wie ohne includeMetadataChanges weitergeben: erster Stand und echte Änderungen, keine reinen Metadaten
    if (o?.serverOnly) {
      if (fromServer && (firstServer || changed)) next(raw as never);
      return;
    }
    if (first || changed) { first = false; next(raw as never); }
  }, error);
  return () => { clearInterval(touch); touchListened(key); unsub(); };
}

export async function getDoc<T>(ref: DocumentReference<T>): Promise<DocumentSnapshot<T>> {
  if (az) return AZ.getDoc(ref as never) as never;
  const s = await F.getDoc(ref);
  if (!s.metadata.fromCache) countUsage('reads', areaOf(ref.path));
  return s;
}

export async function getDocs<T>(q: Query<T>): Promise<QuerySnapshot<T>> {
  if (az) return AZ.getDocs(q as never) as never;
  const s = await F.getDocs(q);
  if (!s.metadata.fromCache) countUsage('reads', areaOf(s.docs[0]?.ref.path ?? pathOf(q)), Math.max(1, s.size));
  return s;
}

export function setDoc<T>(ref: DocumentReference<T>, data: WithFieldValue<T>): Promise<void>;
export function setDoc<T>(ref: DocumentReference<T>, data: PartialWithFieldValue<T>, o: SetOptions): Promise<void>;
export function setDoc<T>(ref: DocumentReference<T>, data: PartialWithFieldValue<T>, o?: SetOptions): Promise<void> {
  if (az) return AZ.setDoc(ref as never, data, o as { merge?: boolean } | undefined);
  countUsage('writes', areaOf(ref.path));
  return o ? F.setDoc(ref, data, o) : F.setDoc(ref, data as WithFieldValue<T>);
}

export function updateDoc<T, D extends DocumentData>(ref: DocumentReference<T, D>, data: UpdateData<D>): Promise<void> {
  if (az) return AZ.updateDoc(ref as never, data as never);
  countUsage('writes', areaOf(ref.path));
  return F.updateDoc(ref, data);
}

export function deleteDoc(ref: DocumentReference<unknown>): Promise<void> {
  if (az) return AZ.deleteDoc(ref as never);
  countUsage('deletes', areaOf(ref.path));
  return F.deleteDoc(ref);
}

/** Stapel: gezählt wird beim erfolgreichen Abschicken */
export function writeBatch(db: Firestore): WriteBatch {
  if (az) return AZ.writeBatch(db) as never;
  const b = F.writeBatch(db);
  const ops: ['writes' | 'deletes', string][] = [];
  const orig = { set: b.set.bind(b), update: b.update.bind(b), delete: b.delete.bind(b), commit: b.commit.bind(b) };
  const w = b as unknown as Record<string, unknown>;
  w.set = (ref: DocumentReference, ...rest: unknown[]) => { ops.push(['writes', areaOf(ref.path)]); (orig.set as (...a: unknown[]) => unknown)(ref, ...rest); return b; };
  w.update = (ref: DocumentReference, ...rest: unknown[]) => { ops.push(['writes', areaOf(ref.path)]); (orig.update as (...a: unknown[]) => unknown)(ref, ...rest); return b; };
  w.delete = (ref: DocumentReference) => { ops.push(['deletes', areaOf(ref.path)]); orig.delete(ref); return b; };
  w.commit = async () => { await orig.commit(); ops.forEach(([k, a]) => countUsage(k, a)); };
  return b;
}

/** Transaktion: jedes tx.get ist ein Lesevorgang, Schreiben zählt nach Erfolg */
export async function runTransaction<R>(db: Firestore, fn: (tx: Transaction) => Promise<R>): Promise<R> {
  if (az) return AZ.runTransaction(db, fn as never);
  const ops: ['writes' | 'deletes', string][] = [];
  const r = await F.runTransaction(db, (tx) => {
    ops.length = 0;
    const w = tx as unknown as Record<string, unknown>;
    const orig = { get: tx.get.bind(tx), set: tx.set.bind(tx), update: tx.update.bind(tx), delete: tx.delete.bind(tx) };
    w.get = async (ref: DocumentReference) => { const s = await orig.get(ref); countUsage('reads', areaOf(ref.path)); return s; };
    w.set = (ref: DocumentReference, ...rest: unknown[]) => { ops.push(['writes', areaOf(ref.path)]); (orig.set as (...a: unknown[]) => unknown)(ref, ...rest); return tx; };
    w.update = (ref: DocumentReference, ...rest: unknown[]) => { ops.push(['writes', areaOf(ref.path)]); (orig.update as (...a: unknown[]) => unknown)(ref, ...rest); return tx; };
    w.delete = (ref: DocumentReference) => { ops.push(['deletes', areaOf(ref.path)]); orig.delete(ref); return tx; };
    return fn(tx);
  });
  ops.forEach(([k, a]) => countUsage(k, a));
  return r;
}
