import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@/domain/catalog';

// Datenbank im Speicher statt API
const store = new Map<string, unknown>();
vi.mock('./fs', () => ({
  db: {},
  doc: (_db: unknown, col: string, id: string) => `${col}/${id}`,
  getDoc: async (k: string) => ({ exists: () => store.has(k), data: () => structuredClone(store.get(k)) }),
  setDoc: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); },
  deleteDoc: async (k: string) => { store.delete(k); },
}));

const { getBackupSlots, setBackupSlots, listBackups, writeBackup, restoreBackup, deleteBackups, fileInBackups } = await import('./backups-repo');

const proj = (name: string, extra: Partial<Project> = {}): Project => ({ id: 'p1', name, items: [], updatedAt: 1, ...extra } as unknown as Project);

describe('Rücksicherungen (0.466)', () => {
  beforeEach(() => store.clear());

  it('legt je Anlage höchstens so viele an wie eingestellt (Standard 5), der älteste wird ersetzt', async () => {
    for (const n of ['a', 'b', 'c', 'd', 'e', 'f']) { await writeBackup(proj(n), 'Basti'); await new Promise((r) => setTimeout(r, 2)); }
    const l = await listBackups('p1');
    expect(l.map((b) => b.data.name)).toEqual(['f', 'e', 'd', 'c', 'b']);
  });

  it('Anzahl einstellbar; Verkleinern entfernt überzählige alte Stände', async () => {
    expect(await getBackupSlots()).toBe(5);
    for (const n of ['a', 'b', 'c', 'd']) { await writeBackup(proj(n), 'Basti'); await new Promise((r) => setTimeout(r, 2)); }
    expect(await setBackupSlots(2)).toBe(2);
    await writeBackup(proj('e'), 'Basti');
    expect((await listBackups('p1')).map((b) => b.data.name)).toEqual(['e', 'd']);
    expect(await setBackupSlots(99)).toBe(20);
    expect(await setBackupSlots(0)).toBe(1);
  });

  it('gleicher Inhalt wie der neueste = keine neue Sicherung', async () => {
    expect(await writeBackup(proj('a'), 'Basti')).toBe(true);
    expect(await writeBackup(proj('a', { updatedAt: 99 }), 'Basti')).toBe(false);
    expect(await listBackups('p1')).toHaveLength(1);
  });

  it('Zurückholen tauscht: der jetzige Stand bleibt als Rücksicherung', async () => {
    await writeBackup(proj('alt'), 'Basti');
    const [b] = await listBackups('p1');
    let saved: Project | null = null;
    const r = await restoreBackup('p1', b.slot, proj('jetzt'), 'Basti', async (p) => { saved = p; });
    expect(r.name).toBe('alt');
    expect(saved!.name).toBe('alt');
    const l = await listBackups('p1');
    expect(l).toHaveLength(1);
    expect(l[0].data.name).toBe('jetzt');
    expect(l[0].kind).toBe('restore');
  });

  it('Dateien in Rücksicherungen werden erkannt; Löschen räumt auf', async () => {
    await writeBackup(proj('a', { backdrops: [{ fileId: 'f-123' }] } as unknown as Partial<Project>), 'Basti');
    expect(await fileInBackups('p1', 'f-123')).toBe(true);
    expect(await fileInBackups('p1', 'f-999')).toBe(false);
    await deleteBackups('p1');
    expect(await listBackups('p1')).toHaveLength(0);
  });
});
