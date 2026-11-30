import { describe, expect, it } from 'vitest';
import type { Project } from './catalog';
import { mergeProject, stableJson } from './project-merge';

const it0 = (uid: string, extra: Record<string, unknown> = {}) => ({ uid, assetId: 'a', selections: {}, ...extra });
const proj = (items: unknown[], extra: Record<string, unknown> = {}) => ({ id: 'p', name: 'A', createdAt: 1, updatedAt: 1, items, ...extra }) as unknown as Project;

describe('mergeProject', () => {
  it('behält eigene Drehung und übernimmt die Änderung aus dem anderen Fenster', () => {
    const base = proj([it0('m1'), it0('m2')]);
    const local = proj([it0('m1', { process: { steps: [{ id: 's1', kind: 'eindrehen', at: 0, angle: 90 }] } }), it0('m2')]);
    const remote = proj([it0('m1'), it0('m2', { process: { steps: [{ id: 's2', kind: 'abtransport', at: 0 }] } })], { updatedAt: 2 });
    const m = mergeProject(base, local, remote);
    expect((m.items[0] as { process?: unknown }).process).toEqual(local.items[0].process);
    expect((m.items[1] as { process?: unknown }).process).toEqual(remote.items[1].process);
    expect(m.updatedAt).toBe(2);
  });
  it('übernimmt fremde Felder, eigene Felder gehen vor', () => {
    const base = proj([], { sim: { feed: 60 }, fences: [] });
    const local = proj([], { sim: { feed: 80 }, fences: [] });
    const remote = proj([], { sim: { feed: 60 }, fences: [{ id: 'f' }] });
    const m = mergeProject(base, local, remote) as unknown as Record<string, unknown>;
    expect(m.sim).toEqual({ feed: 80 });
    expect(m.fences).toEqual([{ id: 'f' }]);
  });
  it('neu angelegte und gelöschte Positionen', () => {
    const base = proj([it0('a'), it0('b')]);
    const local = proj([it0('a'), it0('c')]); // b hier gelöscht, c hier neu
    const remote = proj([it0('b'), it0('d')]); // a dort gelöscht, d dort neu
    const m = mergeProject(base, local, remote);
    expect(m.items.map((x) => x.uid)).toEqual(['c', 'd']);
  });
  it('Feldreihenfolge spielt keine Rolle', () => {
    expect(stableJson({ a: 1, b: { c: 2, d: 3 } })).toBe(stableJson({ b: { d: 3, c: 2 }, a: 1 }));
  });
});
