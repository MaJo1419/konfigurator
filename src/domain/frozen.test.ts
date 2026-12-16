import { describe, expect, it } from 'vitest';
import type { Asset, Project } from './catalog';
import { adoptCurrent, catalogChanges, changedParts, markReviewed, frozenAssets, outdatedAssets, refreshPrices, withFrozen } from './frozen';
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

describe('Bausteine einfrieren (0.465)', () => {
  const part = (id: string, glb: string, extra: Record<string, unknown> = {}) =>
    ({ id, name: id, createdAt: 1, updatedAt: 1, model: { glbPath: glb, version: glb }, ...extra }) as never;
  const pa = (...ids: string[]) => ({ family: 'pa', params: {}, pa: { elements: ids.map((id) => ({ shape: 'baustein', part: { id, dims: [1, 1, 1] } })) } }) as never;

  it('friert Bausteine der PA ein und meldet einen neuen Baustein-Stand als Update', () => {
    const a = asset('1', { gen: pa('BS-1') });
    const p = withFrozen(proj([item('m1', '1')]), [a], [part('BS-1', 'alt.glb')]);
    expect(p.frozenParts?.['BS-1']).toBeTruthy();
    // gleicher Stand → nichts zu tun
    expect(withFrozen(p, [a], [part('BS-1', 'alt.glb')])).toBe(p);
    // neues Modell im Admin: Anlage bleibt beim alten, zeigt aber ein Update
    const neu = [part('BS-1', 'neu.glb', { updatedAt: 2 })];
    const q = withFrozen(p, [a], neu);
    expect(q.frozenParts?.['BS-1'].model?.glbPath).toBe('alt.glb');
    const u = outdatedAssets(q, [a], neu);
    expect(u.map((x) => [x.id, x.parts])).toEqual([['1', ['BS-1']]]);
    // übernehmen → neuer Stand, kein Update mehr
    const r = adoptCurrent(q, ['1'], [a], neu);
    expect(r.frozenParts?.['BS-1'].model?.glbPath).toBe('neu.glb');
    expect(outdatedAssets(r, [a], neu)).toEqual([]);
  });

  it('nimmt auch Bausteine in selbst gebauten Bausteinen mit und entfernt nicht mehr gebrauchte', () => {
    const inner = part('BS-2', 'innen.glb');
    const outer = { id: 'BS-1', name: 'BS-1', createdAt: 1, updatedAt: 1, build: { def: { elements: [{ shape: 'baustein', part: { id: 'BS-2', dims: [1, 1, 1] } }] }, measured: {} } } as never;
    const a = asset('1', { gen: pa('BS-1') });
    const p = withFrozen(proj([item('m1', '1')]), [a], [outer, inner]);
    expect(Object.keys(p.frozenParts ?? {}).sort()).toEqual(['BS-1', 'BS-2']);
    const leer = withFrozen({ ...p, items: [] }, [a], [outer, inner]);
    expect(leer.frozenParts).toBeUndefined();
  });
});

describe('Neue Version zieht alle Preise (0.465)', () => {
  it('holt GO-Aufpreise und NGO-Preise, Auswahl und Texte bleiben', () => {
    const go = (price: number) => ({ family: 'pa', params: {}, prices: {}, pa: { vars: [{ id: 'v1', name: 'Haube', toggle: true, default: 0, price }], elements: [] } }) as never;
    const ngo = (s1: number, s2: number) => [
      { id: 'n1', name: 'Motor', kind: 'choice', choices: [{ id: 'a', label: 'Motor A', surcharge: s1 }, { id: 'b', label: 'Motor B', surcharge: 20 }] },
      { id: 'n2', name: 'Lack', kind: 'bool', surcharge: s2 },
    ] as never;
    const alt = asset('1', { gen: go(100) });
    const itNgo = { ngos: ngo(10, 5), defaults: { n1: 'a' }, at: 1 };
    const p = withFrozen(proj([item('m1', '1', { gen: { cfg: go(100), values: { v1: 1 }, at: 1 }, ngo: itNgo, selections: { n1: 'b', n2: true } })]), [alt]);
    const neu = asset('1', { gen: go(150), ngoTemplate: 't' });
    const src = { types: [], ngoTemplates: [{ id: 't', name: 'T', ngos: ngo(12, 7) }] } as never;
    const q = refreshPrices(p, [neu], src);
    const it = q.items[0];
    expect(it.gen?.cfg.pa?.vars[0].price).toBe(150);
    expect(q.frozen?.['1'].gen?.pa?.vars[0].price).toBe(150);
    const n = it.ngo!.ngos;
    expect((n[0] as { choices: { surcharge: number }[] }).choices.map((c) => c.surcharge)).toEqual([12, 20]);
    expect((n[1] as { surcharge: number }).surcharge).toBe(7);
    expect(it.selections).toEqual({ n1: 'b', n2: true });
    expect(it.gen?.values).toEqual({ v1: 1 });
  });
});

describe('Katalog-Änderungen als geprüft markieren (0.467)', () => {
  const asset = (price: number, name = 'A'): Asset => ({ id: 'a1', name, price } as unknown as Asset);
  const proj = (frozen: Asset): Project => ({ id: 'p', name: 'P', items: [{ uid: 'u', assetId: 'a1' }], frozen: { a1: frozen } } as unknown as Project);

  it('geprüft bleibt geprüft, neue Änderung wird wieder hervorgehoben, alte bleibt geprüft', () => {
    const f = asset(100);
    let p = proj(f);
    let u = { id: 'a1', frozen: f, current: asset(120) };
    let ch = catalogChanges(p, u);
    expect(ch.map((c) => [c.label, c.reviewed])).toEqual([['Preis', false]]);
    p = markReviewed(p, [{ id: 'a1', changes: ch }]);
    expect(catalogChanges(p, u).every((c) => c.reviewed)).toBe(true);
    u = { id: 'a1', frozen: f, current: asset(120, 'B') };
    ch = catalogChanges(p, u);
    expect(Object.fromEntries(ch.map((c) => [c.label, c.reviewed]))).toEqual({ Preis: true, 'Name / Kurzzeichen': false });
    u = { id: 'a1', frozen: f, current: asset(130, 'B') };
    expect(catalogChanges(p, u).find((c) => c.label === 'Preis')!.reviewed).toBe(false);
  });
});
