/**
 * 0.466 (Basti): Rücksicherungen je Anlage.
 * Beim Schließen einer Anlage (nach Änderungen) wird ihr Stand als Speicherstand abgelegt – je Anlage (= je Version)
 * die letzten fünf (Admin stellt es ein). Zwischenspeicherungen zählen nicht. In der Anlagenübersicht lässt sich jeder davon zurückholen;
 * der Stand von davor wandert dabei in denselben Platz, es geht also nichts verloren.
 */
import { db, doc, getDoc, setDoc, deleteDoc } from './fs';
import { COLLECTIONS } from './collections';
import type { Project } from '@/domain/catalog';
import { stableJson } from '@/domain/project-merge';

/** Standard-Anzahl Rücksicherungen je Anlage; der Admin stellt sie unter Einstellungen → Sicherung ein (0.468) */
export const BACKUP_DEFAULT = 5;
export const BACKUP_MAX = 20;
/** Plätze, die beim Lesen/Löschen durchsucht werden (so bleibt nach Verkleinern nichts liegen) */
const SCAN = BACKUP_MAX;
const settingsRef = () => doc(db, COLLECTIONS.settings, 'backupSettings');
const clampSlots = (n: unknown) => { const v = Math.round(Number(n)); return Number.isFinite(v) ? Math.min(BACKUP_MAX, Math.max(1, v)) : BACKUP_DEFAULT; };

export async function getBackupSlots(): Promise<number> {
  try { const sn = await getDoc(settingsRef()); return sn.exists() ? clampSlots((sn.data() as { slots?: number }).slots) : BACKUP_DEFAULT; } catch { return BACKUP_DEFAULT; }
}
export async function setBackupSlots(n: number): Promise<number> {
  const slots = clampSlots(n);
  await setDoc(settingsRef(), { slots, updatedAt: Date.now() });
  return slots;
}

export interface ProjectBackup {
  projectId: string;
  slot: number;
  /** Zeitpunkt des Schließens */
  at: number;
  /** wer die Anlage geschlossen hat */
  by: string;
  /** „Schließen“ oder „vor Wiederherstellen“ */
  kind?: 'close' | 'restore';
  data: Project;
}

const ref = (pid: string, slot: number) => doc(db, COLLECTIONS.projectBackups, `${pid}~${slot}`);
/** Inhalt ohne Verwaltungsfelder – zum Vergleich, ob sich seit der letzten Sicherung etwas geändert hat */
const content = (p: Project) => { const { updatedAt: _u, reprice: _r, ...rest } = p; return stableJson(rest); };

/** alle Speicherstände einer Anlage, neueste zuerst */
export async function listBackups(pid: string): Promise<ProjectBackup[]> {
  const out: ProjectBackup[] = [];
  for (let i = 0; i < SCAN; i++) {
    const s = await getDoc(ref(pid, i));
    if (s.exists()) out.push(s.data() as ProjectBackup);
  }
  return out.sort((a, b) => b.at - a.at);
}

/** freier oder ältester Platz */
const slotFor = (list: ProjectBackup[], max: number) => {
  for (let i = 0; i < max; i++) if (!list.some((b) => b.slot === i)) return i;
  return [...list].sort((a, b) => a.at - b.at)[0].slot;
};

/** Speicherstand beim Schließen ablegen; gleicher Inhalt wie der neueste = nichts tun. true = abgelegt */
export async function writeBackup(p: Project, by: string): Promise<boolean> {
  const [list, max] = await Promise.all([listBackups(p.id), getBackupSlots()]);
  if (list[0] && content(list[0].data) === content(p)) return false;
  const b: ProjectBackup = { projectId: p.id, slot: slotFor(list, max), at: Date.now(), by, kind: 'close', data: p };
  await setDoc(ref(p.id, b.slot), JSON.parse(JSON.stringify(b)) as ProjectBackup);
  // Anzahl wurde verkleinert → älteste überzählige weg (der neue Stand zählt mit)
  const all = [...list.filter((x) => x.slot !== b.slot), b].sort((x, y) => y.at - x.at);
  for (const old of all.slice(max)) await deleteDoc(ref(p.id, old.slot)).catch(() => {});
  return true;
}

/**
 * Speicherstand zurückholen: der jetzige Stand kommt in denselben Platz (Tausch), der Speicherstand wird zur Anlage.
 * Gibt den wiederhergestellten Stand zurück.
 */
export async function restoreBackup(pid: string, slot: number, current: Project, by: string, save: (p: Project) => Promise<unknown>): Promise<Project> {
  const s = await getDoc(ref(pid, slot));
  if (!s.exists()) throw new Error('Dieser Speicherstand ist nicht mehr da.');
  const b = s.data() as ProjectBackup;
  const swap: ProjectBackup = { projectId: pid, slot, at: Date.now(), by, kind: 'restore', data: current };
  await setDoc(ref(pid, slot), JSON.parse(JSON.stringify(swap)) as ProjectBackup);
  const restored: Project = { ...b.data, id: pid };
  await save(restored);
  return restored;
}

/** beim Löschen der Anlage mit weg */
export async function deleteBackups(pid: string): Promise<void> {
  for (let i = 0; i < SCAN; i++) await deleteDoc(ref(pid, i)).catch(() => {});
}

/** Datei (Hintergrund, 3D-Import, Punktwolke) steckt noch in einer Rücksicherung der Anlage → nicht löschen */
export async function fileInBackups(pid: string, fileId: string): Promise<boolean> {
  if (!fileId) return false;
  try { return (await listBackups(pid)).some((b) => JSON.stringify(b.data).includes(`"${fileId}"`)); } catch { return true; }
}

/** Datei löschen, außer eine Rücksicherung braucht sie noch */
export function deleteUnlessBackedUp(pid: string, fileId: string, del: (id: string) => Promise<unknown>): void {
  void fileInBackups(pid, fileId).then((keep) => (keep ? undefined : del(fileId))).catch(() => {});
}
