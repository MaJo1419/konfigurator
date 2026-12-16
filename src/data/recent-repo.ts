/**
 * 0.466 (Basti): zuletzt geöffnete Anlagen je Nutzer – in der Datenbank je Anmeldename (geht so auf jedem Gerät mit),
 * zusätzlich im Browser (falls Schreiben nicht erlaubt ist, z. B. Leser, oder noch keine Verbindung).
 */
import { db, doc, getDoc, setDoc } from './fs';
import { COLLECTIONS } from './collections';
import { currentAzureUser } from './azure/auth-azure';

export const RECENT_MAX = 8;
const LS_KEY = 'konfigurator.zuletzt-geoeffnet';

/** Schlüssel des Nutzers: Anmeldename (E-Mail), sonst „browser“ */
const userKey = () => (currentAzureUser()?.email ?? '').toLowerCase().replace(/[^a-z0-9@._-]/g, '_') || 'browser';
const lsKey = () => `${LS_KEY}.${userKey()}`;
const readLs = (): string[] => { try { const v = JSON.parse(localStorage.getItem(lsKey()) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };
const writeLs = (ids: string[]) => { try { localStorage.setItem(lsKey(), JSON.stringify(ids)); } catch { /* egal */ } };

/** Anlagen-IDs, zuletzt geöffnete zuerst */
export async function getRecent(): Promise<string[]> {
  const local = readLs();
  if (userKey() === 'browser') return local;
  try {
    const s = await getDoc(doc(db, COLLECTIONS.userRecent, userKey()));
    const ids = s.exists() ? ((s.data() as { ids?: string[] }).ids ?? []) : [];
    return ids.length ? ids : local;
  } catch { return local; }
}

/** Anlage als geöffnet merken (vorne einreihen) */
export async function markOpened(pid: string): Promise<void> {
  const ids = [pid, ...(await getRecent()).filter((x) => x !== pid)].slice(0, RECENT_MAX);
  writeLs(ids);
  if (userKey() === 'browser') return;
  await setDoc(doc(db, COLLECTIONS.userRecent, userKey()), { ids, updatedAt: Date.now() }).catch(() => { /* Leser dürfen nicht schreiben – Browser reicht */ });
}
