import {
  collection, deleteField, doc,
} from 'firebase/firestore';
import { deleteDoc, onSnapshot, runTransaction } from './fs';
import { COLLECTIONS } from './collections';
import { getFirebase } from './firebase';

/**
 * 0.128 Soft Lock: wer eine Anlage gerade bearbeitet. Ein Dokument je Anlage in `locks` (ID = Anlagen-ID).
 * `holder` = Kennung des Browsers (alle Fenster eines Browsers zählen als dieselbe Person),
 * `user` = angezeigter Name. Ohne Heartbeat seit LOCK_EXPIRE_MS gilt die Sperre als abgelaufen.
 */
export interface LockRequest {
  /** Name der anfragenden Person */
  from: string;
  /** Browser-Kennung der anfragenden Person */
  fromId: string;
  at: number;
  answer?: 'declined';
}
export interface Lock {
  holder: string;
  user: string;
  since: number;
  heartbeat: number;
  request?: LockRequest;
}

export const LOCK_HEARTBEAT_MS = 150_000; // alle 2,5 Minuten
export const LOCK_EXPIRE_MS = 600_000; // 10 Minuten ohne Heartbeat = abgelaufen
export const LOCK_REQUEST_MS = 60_000; // Anfrage läuft nach 60 Sekunden ab

export const isLockActive = (l: Lock | null, now = Date.now()): l is Lock => !!l && now - l.heartbeat < LOCK_EXPIRE_MS;

const ref = (projectId: string) => doc(getFirebase().db, COLLECTIONS.locks, projectId);

/** 0.200: alle Sperren (für die Schlösser in der Anlagen-Übersicht), Schlüssel = Anlagen-ID */
export function watchLocks(cb: (m: Map<string, Lock>) => void): () => void {
  return onSnapshot(collection(getFirebase().db, COLLECTIONS.locks), (s) => {
    cb(new Map(s.docs.map((d) => [d.id, d.data() as Lock])));
  }, (e) => console.warn('Sperren nicht lesbar', e), { serverOnly: true });
}

export function watchLock(projectId: string, cb: (l: Lock | null) => void, onError?: (e: Error) => void): () => void {
  // nur Stände vom Server: der Offline-Speicher kennt oft noch eine alte (schon gelöschte) Sperre
  return onSnapshot(ref(projectId), (s) => cb(s.exists() ? (s.data() as Lock) : null), (e) => onError?.(e), { serverOnly: true });
}

/**
 * Sperre holen, wenn sie frei, abgelaufen oder schon unsere ist.
 * Gibt null zurück, wenn es geklappt hat, sonst die fremde, aktive Sperre.
 */
export async function acquireLock(projectId: string, me: string, user: string): Promise<Lock | null> {
  return runTransaction(getFirebase().db, async (tx) => {
    const s = await tx.get(ref(projectId));
    const cur = s.exists() ? (s.data() as Lock) : null;
    const now = Date.now();
    if (cur && cur.holder !== me && isLockActive(cur, now)) return cur;
    const mine = cur?.holder === me;
    const next: Lock = { holder: me, user, since: mine ? cur.since : now, heartbeat: now };
    if (mine && cur.request) next.request = cur.request;
    tx.set(ref(projectId), next);
    return null;
  });
}

/** Heartbeat erneuern (nur solange die Sperre unsere ist) */
export async function heartbeatLock(projectId: string, me: string, user: string): Promise<boolean> {
  return runTransaction(getFirebase().db, async (tx) => {
    const s = await tx.get(ref(projectId));
    const cur = s.exists() ? (s.data() as Lock) : null;
    if (!cur || cur.holder !== me) return false;
    tx.update(ref(projectId), { heartbeat: Date.now(), user });
    return true;
  });
}

/** Sperre freigeben, wenn sie unsere ist */
export async function releaseLock(projectId: string, me: string): Promise<void> {
  await runTransaction(getFirebase().db, async (tx) => {
    const s = await tx.get(ref(projectId));
    if (s.exists() && (s.data() as Lock).holder === me) tx.delete(ref(projectId));
  });
}

/** Ohne Prüfung löschen (beim Schließen des Fensters, keine Zeit für eine Transaktion) */
export const dropLock = (projectId: string) => deleteDoc(ref(projectId));

/** Übernehmen anfragen. false = die Sperre ist inzwischen weg oder es läuft schon eine andere Anfrage. */
export async function requestLock(projectId: string, me: string, user: string): Promise<boolean> {
  return runTransaction(getFirebase().db, async (tx) => {
    const s = await tx.get(ref(projectId));
    const cur = s.exists() ? (s.data() as Lock) : null;
    const now = Date.now();
    if (!isLockActive(cur, now) || cur.holder === me) return false;
    const r = cur.request;
    if (r && r.fromId !== me && !r.answer && now - r.at < LOCK_REQUEST_MS) return false;
    tx.update(ref(projectId), { request: { from: user, fromId: me, at: now } satisfies LockRequest });
    return true;
  });
}

/** Anfrage annehmen: die Sperre geht an die anfragende Person */
export async function acceptRequest(projectId: string, me: string, fromId: string): Promise<boolean> {
  return runTransaction(getFirebase().db, async (tx) => {
    const s = await tx.get(ref(projectId));
    const cur = s.exists() ? (s.data() as Lock) : null;
    if (!cur || cur.holder !== me || cur.request?.fromId !== fromId) return false;
    const now = Date.now();
    tx.set(ref(projectId), { holder: fromId, user: cur.request.from, since: now, heartbeat: now } satisfies Lock);
    return true;
  });
}

export async function declineRequest(projectId: string, me: string, fromId: string): Promise<void> {
  await runTransaction(getFirebase().db, async (tx) => {
    const s = await tx.get(ref(projectId));
    const cur = s.exists() ? (s.data() as Lock) : null;
    if (!cur || cur.holder !== me || cur.request?.fromId !== fromId) return;
    tx.update(ref(projectId), { 'request.answer': 'declined' });
  });
}

/** Eigene Anfrage zurücknehmen (abgelaufen oder Ablehnung gelesen) */
export async function clearRequest(projectId: string, me: string): Promise<void> {
  await runTransaction(getFirebase().db, async (tx) => {
    const s = await tx.get(ref(projectId));
    const cur = s.exists() ? (s.data() as Lock) : null;
    if (cur?.request?.fromId === me) tx.update(ref(projectId), { request: deleteField() });
  });
}

