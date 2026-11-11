import { describe, expect, it } from 'vitest';
import { arShape } from './ar';
import { cleanValue, FAMILIES, partsText, genDerive, genExtraPrice, genFamily, genOf, genValues, newAssetGen, snapshotGen, type AssetGen } from '.';
import { machinePrice, type Asset } from '../catalog';

const ar = genFamily('ar')!;
const cfg = (patch: Partial<AssetGen> = {}): AssetGen => ({ ...newAssetGen(ar), prices: { rolle: 100, antrieb: 1000 }, ...patch });
const asset = (gen?: AssetGen): Asset => ({
  id: '00001', category: 'FT', type: 'AR', name: 'Ar', description: '', price: 5000, fields: {}, ngoIds: [], gen, createdAt: 0, updatedAt: 0,
});

describe('Register der Familien', () => {
  it('jede Familie hat eine eigene, feste Kennung', () => {
    expect(new Set(FAMILIES.map((f) => f.id)).size).toBe(FAMILIES.length);
    expect(genFamily('ar')?.code).toBe('Ar');
    expect(genFamily('gibt-es-nicht')).toBeUndefined();
  });
});

describe('Rollentransporteur Ar', () => {
  it('Länge = (Rollen − 1) × Teilung + Anfang + Ende', () => {
    const d = genDerive(cfg(), { rollen: 7, teilung: 800, anfang: 150, ende: 200 }, {})!;
    expect(d.dims.laenge).toBe(6 * 800 + 150 + 200);
    expect(d.portBox.min[1]).toBe(0);
    expect(d.portBox.max[1]).toBe(5150);
  });
  it('Kette = 1 Antrieb an der letzten Rolle', () => {
    expect(arShape({ rollen: 7, antrieb: 'kette' }, {}).drives).toEqual([6]);
  });
  it('Zahnriemen = 1 Antrieb je 3 Rollen: letzte, 4.-letzte …', () => {
    expect(arShape({ rollen: 7, antrieb: 'zahnriemen' }, {}).drives).toEqual([6, 3, 0]);
    expect(arShape({ rollen: 6, antrieb: 'zahnriemen' }, {}).drives).toEqual([5, 2]);
  });
  it('Antrieb gegenüber der WW-Seite, von Hand umstellbar', () => {
    expect(arShape({}, { wwSeite: 'WWR' }).side).toBe(-1);
    expect(arShape({}, { wwSeite: 'WWL' }).side).toBe(1);
    expect(arShape({ seite: 'rechts' }, { wwSeite: 'WWR' }).side).toBe(1);
  });
  it('warnt, wenn sich Rollen berühren', () => {
    expect(genDerive(cfg(), { teilung: 200, durchmesser: 265 }, {})!.warnings.length).toBeGreaterThan(0);
    expect(genDerive(cfg(), {}, {})!.warnings).toEqual([]);
  });
});

describe('Werte, Grenzen, Preis', () => {
  it('Werte werden auf Grenzen und Raster gebracht', () => {
    const p = ar.params.find((x) => x.key === 'rollen')!;
    expect(cleanValue(p, 20)).toBe(13);
    expect(cleanValue(p, '4,6')).toBe(5);
    expect(cleanValue(p, 'x')).toBe(7);
    expect(cleanValue(p, 3, { min: 5 })).toBe(5);
  });
  it('nicht einstellbare Werte bleiben auf dem Standard', () => {
    const c = cfg({ params: { teilung: { default: 1000, editable: false } } });
    expect(genValues(c, { teilung: 600, rollen: 3 })).toMatchObject({ teilung: 1000, rollen: 3 });
  });
  it('Preis = Grundpreis + Rollen × Preis je Rolle + Antriebe × Preis je Antrieb', () => {
    const c = cfg();
    expect(genExtraPrice(c, { rollen: 7, antrieb: 'zahnriemen' }, {})).toBe(7 * 100 + 3 * 1000);
    const a = asset(c);
    expect(machinePrice(a, new Map(), { gen: { cfg: c, values: { rollen: 4 }, at: 0 } })).toBe(5000 + 400 + 1000);
    // ohne Position: Standardmaße (7 Rollen, Kette)
    expect(machinePrice(a, new Map())).toBe(5000 + 700 + 1000);
    // ohne Generator wie bisher
    expect(machinePrice(asset(), new Map())).toBe(5000);
  });
  it('Kopie beim Platzieren: Katalogänderungen ändern die Position nicht', () => {
    const a = asset(cfg());
    const copy = snapshotGen(a)!;
    a.gen!.prices.rolle = 999;
    expect(genOf(a, { gen: copy })!.cfg.prices.rolle).toBe(100);
    expect(copy.values.rollen).toBe(7);
  });
});

describe('Aufbau-Bausteine (0.103)', () => {
  it('Aufbau kommt aus der Maschine, nicht aus den Werten der Position', () => {
    const c = cfg({ parts: { rolle: 'doppelkonisch', fuesse: 'keine' } });
    const v = genValues(c, { rolle: 'zylindrisch', rollen: 4 });
    expect(v).toMatchObject({ rolle: 'doppelkonisch', fuesse: 'keine', rahmen: 'wangen', antriebLage: 'seitlich', rollen: 4 });
  });
  it('unbekannte Auswahl = Standard', () => {
    expect(genValues(cfg({ parts: { rahmen: 'gibt-es-nicht' } })).rahmen).toBe('wangen');
  });
  it('Text zeigt nur Abweichungen vom Standard', () => {
    expect(partsText(cfg())).toBe('');
    expect(partsText(cfg({ parts: { rolle: 'doppelkonisch' } }))).toContain('Doppelkonisch');
    expect(partsText(cfg(), true).split(' · ').length).toBe(ar.parts!.length);
  });
  it('Bausteine ändern Länge und Preis nicht', () => {
    const a = genDerive(cfg(), {}, {})!;
    const b = genDerive(cfg({ parts: { rahmen: 'kasten', antriebLage: 'unten' } }), {}, {})!;
    expect(b.dims).toEqual(a.dims);
    expect(b.counts).toEqual(a.counts);
  });
  it('Schlüssel von Bausteinen und Werten überschneiden sich nicht', () => {
    for (const f of FAMILIES) {
      const keys = [...f.params.map((p) => p.key), ...(f.parts ?? []).map((p) => p.key)];
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});
