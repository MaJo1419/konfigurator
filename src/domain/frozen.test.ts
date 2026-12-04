import { describe, expect, it } from 'vitest';
import type { Asset, Project } from './catalog';
import { adoptCurrent, changedParts, frozenAssets, outdatedAssets, refreshPrices, withFrozen } from './frozen';
import { mergeProject } from './project-merge';

const asset = (id: string, extra: Partial<Asset> = {}): Asset => ({
  id, category: 'HM', type: 'KS', name: `M${id}`, description: '', price: 1000, fields: {}, ngoIds: [], createdAt: 1, updatedAt: 1, ...extra,
}) as Asset;
const item = (uid: string, assetId: string, extra: Record<string, unknown> = {}) => ({ uid, assetId, selections: {}, ...extra });
const proj = (items: unknown[], extra: Record<string, unknown> = {}) => ({ id: 'p', name: 'A', createdAt: 1, updatedAt: 1, items, ...extra }) as unknown as Project;

describe('Katalog-Stand einfrieren (0.400)', () => {
  it('friert beim Platzieren ein und bleibt danach unverändert', () => {
    const a = asset('1', { modelHistory: [{ version: 'alt' } as never] });
    const p = withFrozen(proj([item('m1', '1')]), [a]);
    expect(p.frozen?.['1'].price).toBe(1000);
    expect(p.frozen?.['1'].modelHistory).toBeUndefined();
    expect(withFrozen(p, [a])).toBe(p);
    // Katalog ändert sich → Linie behält den alten Stand
    const neu = asset('1', { price: 1500, updatedAt: 2, model: { version: 'v2' } as never });
    expect(withFrozen(p, [neu])).toBe(p);
    const cat = frozenAssets([neu], p.frozen);
    expect(cat[0].price).toBe(1000);
    expect(cat[0].model).toBeUndefined();
  });

  it('meldet das Update und übernimmt es nur aktiv', () => {
    const p = withFrozen(proj([item('m1', '1'), item('m2', '1'), item('m3', '2')]), [asset('1'), asset('2')]);
    const cat = [asset('1', { price: 1200, ports: [{ name: 'Vorne' } as never], updatedAt: 5 }), asset('2', { updatedAt: 9, inactive: true })];
    const u = outdatedAssets(p, cat);
    // nur Zeitstempel/aktiv geändert zählt nicht als Update
    expect(u.map((x) => x.id)).toEqual(['1']);
    expect(changedParts(u[0].frozen, u[0].current)).toEqual(['Anschlusspunkte / Nullpunkt', 'Preis']);
    const q = adoptCurrent(p, ['1'], cat);
    expect(q.frozen?.['1'].price).toBe(1200);
    expect(outdatedAssets(q, cat)).toEqual([]);
  });

  it('entfernt nicht mehr gebrauchte Stände, gelöschte Assets bleiben sichtbar', () => {
    const p = withFrozen(proj([item('m1', '1'), item('m2', '2')]), [asset('1'), asset('2')]);
    const ohne2 = withFrozen({ ...p, items: p.items.slice(0, 1) }, [asset('1'), asset('2')]);
    expect(Object.keys(ohne2.frozen ?? {})).toEqual(['1']);
    // Asset 2 im Katalog gelöscht → Linie zeigt es weiter (inaktiv)
    const cat = frozenAssets([asset('1')], p.frozen);
    expect(cat.find((a) => a.id === '2')?.inactive).toBe(true);
  });

  it('friert Bestandteile alter Maschinengruppen mit ein', () => {
    const g = asset('g', { components: [{ assetId: '1', qty: 2 }] as never, price: 0 });
    const p = withFrozen(proj([item('m1', 'g')]), [g, asset('1')]);
    expect(Object.keys(p.frozen ?? {}).sort()).toEqual(['1', 'g']);
  });

  it('neue Version zieht die aktuellen Preise, Form bleibt', () => {
    const gen = { family: 'pa', params: {}, prices: { rolle: 10 }, pa: { vars: [], elements: [], priceF: [] } };
    const p = withFrozen(proj([item('m1', '1', { gen: { cfg: gen, values: {}, at: 1 } })]), [asset('1', { gen: gen as never })]);
    const neuGen = { ...gen, prices: { rolle: 12 }, pa: { vars: [{ id: 'x' }], elements: [], priceF: [{ id: 'f', f: '1' }] } };
    const cat = [asset('1', { price: 2000, ports: [{ name: 'Neu' } as never], gen: neuGen as never })];
    const q = refreshPrices(p, cat);
    expect(q.frozen?.['1'].price).toBe(2000);
    expect(q.frozen?.['1'].ports).toBeUndefined();
    expect(q.frozen?.['1'].gen?.prices).toEqual({ rolle: 12 });
    expect(q.frozen?.['1'].gen?.pa?.vars).toEqual([]);
    expect(q.items[0].gen?.cfg.prices).toEqual({ rolle: 12 });
    expect(q.items[0].gen?.cfg.pa?.priceF).toEqual([{ id: 'f', f: '1' }]);
  });

  it('führt eingefrorene Stände je Asset zusammen (zwei Fenster)', () => {
    const base = proj([], { frozen: { 1: asset('1'), 2: asset('2') } });
    const local = proj([], { frozen: { 1: asset('1', { price: 5 }), 2: asset('2') } });
    const remote = proj([], { frozen: { 1: asset('1'), 2: asset('2', { price: 7 }) } });
    const m = mergeProject(base, local, remote);
    expect(m.frozen?.['1'].price).toBe(5);
    expect(m.frozen?.['2'].price).toBe(7);
  });
});
