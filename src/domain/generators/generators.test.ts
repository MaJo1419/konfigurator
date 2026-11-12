import { describe, expect, it } from 'vitest';
import { arShape } from './ar';
import { cleanValue, FAMILIES, familyOf, PA_FAMILY_ID, partsText, genDerive, genExtraPrice, genFamily, genOf, genValues, newAssetGen, snapshotGen, type AssetGen } from '.';
import { evalExpr, exprText, num, paBounds, paInstances, type PaDef } from './pa';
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

describe('Eigene PA (0.105)', () => {
  const def: PaDef = {
    vars: [{ id: 'n', name: 'Anzahl Rollen', default: 13, min: 1, max: 40, step: 1 }, { id: 't', name: 'Teilung', default: 150, min: 100, max: 300, step: 10 }],
    elements: [{
      id: 'r', name: 'Rolle', shape: 'zylinder', axis: 'x', visible: true, color: '#cccccc',
      size: { x: num(60), y: num(1000), z: num(0) }, pos: { x: num(0), y: { ref: 't', op: '*', n: 0.5 }, z: num(500) },
      repeat: { count: { ref: 'n', op: '*', n: 1 }, pitch: { ref: 't', op: '*', n: 1 }, axis: 'y' },
    }],
  };
  const cfg: AssetGen = { family: PA_FAMILY_ID, params: {}, parts: {}, prices: {}, pa: def };

  it('rechnet Ausdrücke', () => {
    expect(evalExpr({ ref: 't', op: '*', n: 2 }, { t: 150 })).toBe(300);
    expect(evalExpr({ ref: 't', op: '-', n: 10 }, { t: 150 })).toBe(140);
    expect(evalExpr({ ref: 'fehlt', op: '+', n: 5 }, {})).toBe(5);
    expect(exprText({ ref: 't', op: '*', n: 2 }, def.vars)).toBe('Teilung × 2');
  });
  it('wiederholt entlang der Achse und misst die Außenmaße', () => {
    const v = genValues(cfg);
    expect(v).toEqual({ n: 13, t: 150 });
    expect(paInstances(def, v)).toHaveLength(13);
    const b = paBounds(def, v)!;
    expect(b.min[1]).toBe(75 - 30);
    expect(b.max[1]).toBe(75 + 12 * 150 + 30);
    expect(b.max[0] - b.min[0]).toBe(1000);
  });
  it('Variablen sind im Konfigurator einstellbar, Grenzen gelten', () => {
    const v = genValues(cfg, { n: 99, t: 200 });
    expect(v).toEqual({ n: 40, t: 200 });
    const d = genDerive(cfg, { n: 5, t: 200 }, {})!;
    expect(d.dims.laenge).toBe(4 * 200 + 60);
  });
  it('ausgeblendete Elemente zählen nicht', () => {
    const hidden: PaDef = { ...def, elements: [{ ...def.elements[0], visible: false }] };
    expect(paBounds(hidden, { n: 3, t: 150 })).toBeNull();
    expect(familyOf({ ...cfg, pa: hidden })!.derive({ n: 3, t: 150 }, {}).warnings[0]).toMatch(/keine sichtbaren/);
  });
  it('Drehung vergrößert den umschließenden Kasten', () => {
    const q: PaDef = { vars: [], elements: [{ id: 'q', name: 'Q', shape: 'quader', visible: true, color: '#000000', size: { x: num(100), y: num(100), z: num(10) }, pos: { x: num(0), y: num(0), z: num(0) }, rot: [0, 0, 45] }] };
    const b = paBounds(q, {})!;
    expect(b.max[0]).toBeCloseTo(70.7, 1);
  });
});
