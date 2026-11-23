import { describe, expect, it } from 'vitest';
import { arShape } from './ar';
import { cleanValue, FAMILIES, familyOf, PA_FAMILY_ID, partsText, genDerive, genExtraPrice, genFamily, genOf, genValues, newAssetGen, snapshotGen, type AssetGen } from '.';
import { angleToHeight, evalExpr, evalFormula, exprText, heightToAngle, newExtrusion, num, paPortDefs, paBounds, paInstances, paPrices, paShown, polyArea, polySelfCrossing, sketchOutline, paNames, presetAfter, presetValues, setLineVars, type PaDef } from './pa';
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

describe('Eigene PA – Schritte 2 bis 5', () => {
  const vars: PaDef['vars'] = [
    { id: 'n', name: 'Anzahl Rollen', default: 10, min: 1, max: 40, step: 1 },
    { id: 't', name: 'Teilung', default: 100, min: 50, max: 300, step: 10 },
    { id: 'o', name: 'Antrieb', default: 0, min: 0, max: 1, step: 1, toggle: true },
  ];
  it('Variable ÷ Zahl', () => { expect(evalExpr({ ref: 't', op: '/', n: 4 }, { t: 100 })).toBe(25); expect(evalFormula('(Teilung : 2) + 10', { teilung: 100 })).toBe(60); });
  it('rechnet Formeln mit mehreren Variablen', () => {
    const names = { 'anzahl rollen': 10, teilung: 100 };
    expect(evalFormula('Anzahl Rollen * Teilung + 50', names)).toBe(1050);
    expect(evalFormula('(anzahl rollen - 1) × teilung / 2', names)).toBe(450);
    expect(evalFormula('0,5 * Teilung', names)).toBe(50);
    expect(evalFormula('Teilung +', names)).toBeNaN();
    expect(evalFormula('Unbekannt * 2', names)).toBeNaN();
    expect(evalExpr({ n: 0, f: 'Teilung * 2' }, {}, names)).toBe(200);
  });
  it('wiederholt in zwei Richtungen', () => {
    const def: PaDef = { vars, elements: [{ id: 'q', name: 'Q', shape: 'quader', visible: true, color: '#000000', size: { x: num(10), y: num(10), z: num(10) }, pos: { x: num(0), y: num(0), z: num(5) },
      repeat: { count: num(3), pitch: num(100), axis: 'x' }, repeat2: { count: { n: 0, f: 'Anzahl Rollen / 2' }, pitch: num(50), axis: 'y' } }] };
    expect(paInstances(def, { n: 10, t: 100, o: 0 })).toHaveLength(15);
    const b = paBounds(def, { n: 10, t: 100, o: 0 })!;
    expect(b.max[0]).toBe(205);
    expect(b.max[1]).toBe(205);
  });
  it('Ausschnitte zählen nicht zu den Außenmaßen, Kette als Schlaufe mit Rädern', () => {
    const def: PaDef = { vars, elements: [
      { id: 'c', name: 'Loch', shape: 'ausschnitt', cutForm: 'quader', visible: true, color: '#ff0000', size: { x: num(5000), y: num(10), z: num(10) }, pos: { x: num(0), y: num(0), z: num(0) } },
      { id: 'k', name: 'Kette', shape: 'kette', axis: 'y', visible: true, color: '#333333', size: { x: num(30), y: num(2000), z: num(20) }, pos: { x: num(0), y: num(1000), z: num(500) }, chain: { wheel: num(200), wheels: true } },
    ] };
    const list = paInstances(def, { n: 10, t: 100, o: 0 });
    expect(list.filter((i) => i.part === 'rad')).toHaveLength(2);
    expect(list.filter((i) => i.form === 'schlaufe')).toHaveLength(1);
    const b = paBounds(def, { n: 10, t: 100, o: 0 })!;
    expect(b.min[1]).toBe(1000 - 1000 - 100 - 10);
    expect(b.max[2]).toBe(500 + 110);
    expect(b.max[0]).toBe(15);
  });
  it('Option blendet ein, Preise je Stück zählen nur sichtbare', () => {
    const def: PaDef = { vars, elements: [
      { id: 'r', name: 'Rolle', shape: 'zylinder', axis: 'x', visible: true, color: '#cccccc', size: { x: num(50), y: num(500), z: num(0) }, pos: { x: num(0), y: num(0), z: num(400) }, repeat: { count: { ref: 'n', op: '*', n: 1 }, pitch: { ref: 't', op: '*', n: 1 }, axis: 'y' }, price: 20 },
      { id: 'a', name: 'Motor', shape: 'quader', visible: true, color: '#333333', size: { x: num(100), y: num(100), z: num(100) }, pos: { x: num(400), y: num(0), z: num(400) }, when: 'o', price: 500 },
    ] };
    const cfg: AssetGen = { family: PA_FAMILY_ID, params: {}, parts: {}, prices: paPrices(def), pa: def };
    expect(genExtraPrice(cfg, { n: 10, t: 100, o: 0 }, {})).toBe(200);
    expect(genExtraPrice(cfg, { n: 12, t: 100, o: 1 }, {})).toBe(740);
    expect(paShown(def.elements[1], { o: 0 })).toBe(false);
    expect(familyOf(cfg)!.params.find((p) => p.key === 'o')).toMatchObject({ toggle: true, default: 0, max: 1 });
    expect(genDerive(cfg, { n: 10, t: 100, o: 1 }, {})!.summary).toMatch(/Antrieb: ja/);
  });
  it('0.163 GO mit eigenem Aufpreis zählt nur, wenn eingeschaltet', () => {
    const goVars = vars.map((v) => (v.id === 'o' ? { ...v, price: 300 } : v));
    const def: PaDef = { vars: goVars, elements: [
      { id: 'r', name: 'Rolle', shape: 'zylinder', axis: 'x', visible: true, color: '#cccccc', size: { x: num(50), y: num(500), z: num(0) }, pos: { x: num(0), y: num(0), z: num(400) }, repeat: { count: { ref: 'n', op: '*', n: 1 }, pitch: { ref: 't', op: '*', n: 1 }, axis: 'y' }, price: 20 },
    ] };
    const cfg: AssetGen = { family: PA_FAMILY_ID, params: {}, parts: {}, prices: paPrices(def), pa: def };
    expect(genExtraPrice(cfg, { n: 10, t: 100, o: 0 }, {})).toBe(200);
    expect(genExtraPrice(cfg, { n: 10, t: 100, o: 1 }, {})).toBe(500);
    expect(familyOf(cfg)!.prices.find((p) => p.key === 'go-o')).toMatchObject({ formula: true });
  });
});

describe('0.242 Preisformel nur mit GO', () => {
  it('Anzahl Anlaufbleche × Preis zählt nur, wenn die GO Anlaufblech an ist', () => {
    const def: PaDef = {
      vars: [
        { id: 'a', name: 'Anzahl Anlaufbleche', default: 3, min: 0, max: 10, step: 1 },
        { id: 'g', name: 'Anlaufblech', default: 0, min: 0, max: 1, step: 1, toggle: true },
      ],
      elements: [],
      priceF: [{ id: 'p1', label: 'Anlaufbleche', f: 'Anzahl Anlaufbleche * 80', when: 'g' }, { id: 'p2', f: '100' }],
    };
    const cfg: AssetGen = { family: PA_FAMILY_ID, params: {}, parts: {}, prices: paPrices(def), pa: def };
    expect(genExtraPrice(cfg, { a: 3, g: 0 }, {})).toBe(100);
    expect(genExtraPrice(cfg, { a: 3, g: 1 }, {})).toBe(340);
  });
});

describe('Eigene PA – Drehung und Winkel (0.108)', () => {
  // Band 2000 lang, 100 hoch, 600 breit, Nullpunkt an der Einlaufkante unten
  const def: PaDef = {
    vars: [
      { id: 'L', name: 'Länge', default: 2000, min: 500, max: 5000, step: 10 },
      { id: 'w', name: 'Neigung', unit: '°', default: 0, min: -90, max: 90, step: 0.01, angle: { len: { ref: 'L', op: '*', n: 1 } } },
    ],
    elements: [{
      id: 'b', name: 'Band', shape: 'quader', visible: true, color: '#cccccc',
      size: { x: num(600), y: { ref: 'L', op: '*', n: 1 }, z: num(100) },
      pos: { x: num(0), y: { ref: 'L', op: '/', n: 2 }, z: num(50) },
    }],
    turn: { x: { ref: 'w', op: '*', n: 1 }, y: num(0), z: num(0) },
  };
  const cfg: AssetGen = { family: PA_FAMILY_ID, params: {}, parts: {}, prices: {}, pa: def };

  it('rechnet Winkel und Höhe um', () => {
    expect(angleToHeight(30, 2000)).toBeCloseTo(1000, 6);
    expect(heightToAngle(1000, 2000)).toBeCloseTo(30, 6);
    expect(heightToAngle(5000, 2000)).toBeCloseTo(90, 6);
    expect(evalFormula('sin(30) * Länge', { 'länge': 2000 })).toBeCloseTo(1000, 6);
    expect(evalFormula('asin(500 / 1000)', {})).toBeCloseTo(30, 6);
    expect(evalFormula('wurzel(16) + 1', {})).toBe(5);
  });
  it('ohne Winkel bleibt alles wie bisher', () => {
    const d = genDerive(cfg, { L: 2000, w: 0 }, {})!;
    expect(d.turn).toBeUndefined();
    expect(d.portBox).toEqual({ min: [-300, 0, 0], max: [300, 2000, 100] });
  });
  it('dreht die ganze PA um den Nullpunkt (Steigband)', () => {
    const v = { L: 2000, w: 30 };
    const [i] = paInstances(def, v);
    // Mitte des Bands: (0, 1000, 50) um X gedreht
    expect(i.center[1]).toBeCloseTo(1000 * Math.cos(Math.PI / 6) - 50 * 0.5, 6);
    expect(i.center[2]).toBeCloseTo(1000 * 0.5 + 50 * Math.cos(Math.PI / 6), 6);
    const d = genDerive(cfg, v, {})!;
    expect(d.turn).toHaveLength(9);
    // Punkte am ungedrehten Kasten, Außenmaße gedreht: Höhe = sin(30°) × 2000 + cos(30°) × 100
    expect(d.portBox).toEqual({ min: [-300, 0, 0], max: [300, 2000, 100] });
    expect(d.dims.hoehe).toBeCloseTo(1000 + 86.6, 0);
    const p = familyOf(cfg)!.params.find((x) => x.key === 'w')!;
    expect(p.kind === 'number' && p.angleLen?.(v)).toBe(2000);
  });
  it('dreht Elemente mit Variablen', () => {
    const d2: PaDef = { ...def, turn: undefined, elements: [{ ...def.elements[0], rotE: { x: num(0), y: num(0), z: { ref: 'w', op: '*', n: 1 } } }] };
    const b = paBounds(d2, { L: 2000, w: 90 })!;
    expect(b.max[0] - b.min[0]).toBeCloseTo(2000, 1);
  });
});

describe('Eigene PA – Handpunkte mit Formeln (0.109)', () => {
  const def: PaDef = { vars: [{ id: 'L', name: 'Länge', default: 2000, min: 500, max: 5000, step: 10 }], elements: [] };
  it('rechnet Formeln je Position aus, feste Zahlen bleiben', () => {
    const defs = [
      { name: 'Auslauf', pos: [0, 0, 0] as [number, number, number], dir: 'vorne' as const, f: ['', 'Länge', ''] as [string, string, string] },
      { name: 'Fest', pos: [10, 20, 30] as [number, number, number], dir: 'oben' as const },
      { name: 'Kaputt', pos: [1, 2, 3] as [number, number, number], dir: 'oben' as const, f: ['', 'Länge +', ''] as [string, string, string] },
    ];
    const out = paPortDefs(defs, def, { L: 3500 })!;
    expect(out[0].pos).toEqual([0, 3500, 0]);
    expect(out[1].pos).toEqual([10, 20, 30]);
    expect(out[2].pos).toEqual([1, 2, 3]);
    const fixed = defs.slice(1, 2);
    expect(paPortDefs(fixed, def, { L: 1 })).toBe(fixed);
  });
});

describe('Skizze und Extrusion (0.115)', () => {
  const L: [number, number][] = [[0, 0], [300, 0], [300, 20], [20, 20], [20, 200], [0, 200]]; // Winkelprofil
  const el = (patch: Partial<PaDef['elements'][number]> = {}): PaDef['elements'][number] => ({
    ...newExtrusion('Winkel'), pos: { x: num(100), y: num(0), z: num(0) }, size: { x: num(0), y: num(0), z: num(500) },
    sketch: { plane: 'xz', dir: 'plus', pts: L }, ...patch,
  });
  it('Vorderansicht, in Förderrichtung gezogen: Außenmaße und Lage', () => {
    const b = paBounds({ vars: [], elements: [el()] }, {})!;
    expect(b.min).toEqual([100, 0, 0]);
    expect(b.max).toEqual([400, 500, 200]);
  });
  it('Draufsicht beidseitig, Seitenansicht nach links', () => {
    const top = paBounds({ vars: [], elements: [el({ pos: { x: num(0), y: num(0), z: num(0) }, sketch: { plane: 'xy', dir: 'sym', pts: L } })] }, {})!;
    expect(top.min).toEqual([0, 0, -250]);
    expect(top.max).toEqual([300, 200, 250]);
    const side = paBounds({ vars: [], elements: [el({ pos: { x: num(0), y: num(0), z: num(0) }, sketch: { plane: 'yz', dir: 'minus', pts: L } })] }, {})!;
    expect(side.min).toEqual([-500, 0, 0]);
    expect(side.max).toEqual([0, 300, 200]);
  });
  it('Rundung: Quadrat mit Radius = halbe Seite ist ein Kreis', () => {
    const o = sketchOutline([[-50, -50], [50, -50], [50, 50], [-50, 50]], [50, 50, 50, 50], 16);
    for (const [u, v] of o) expect(Math.hypot(u, v)).toBeCloseTo(50, 6);
    expect(Math.abs(polyArea(o))).toBeGreaterThan(7700);
  });
  it('erkennt sich kreuzende Kanten und leere Skizzen', () => {
    expect(polySelfCrossing([[0, 0], [100, 100], [100, 0], [0, 100]])).toBe(true);
    expect(polySelfCrossing(L)).toBe(false);
    expect(paInstances({ vars: [], elements: [el({ sketch: { plane: 'xy', dir: 'plus', pts: [[0, 0], [1, 1]] } })] }, {})).toHaveLength(0);
  });
  it('Ausschnitt mit Skizze wird als Schneidkörper geführt', () => {
    const cut = { ...newExtrusion('Loch', true), sketch: { plane: 'xy' as const, dir: 'plus' as const, pts: L } };
    const list = paInstances({ vars: [], elements: [cut] }, {});
    expect(list).toHaveLength(1);
    expect(list[0].cut).toBe(true);
    expect(list[0].form).toBe('extrusion');
  });
});

describe('0.116 Preisformeln', () => {
  const def: PaDef = {
    vars: [{ id: 'v1', name: 'Länge', default: 3000, min: 1000, max: 9000, step: 100 }],
    elements: [],
    priceF: [
      { id: 'a', label: 'Mehrlänge', f: '(Länge - 2000) / 1000 * 700' },
      { id: 'b', f: '50' },
      { id: 'c', label: 'kaputt', f: 'Länge *' },
    ],
  };
  const cfgPa: AssetGen = { family: PA_FAMILY_ID, params: {}, parts: {}, prices: paPrices(def), pa: def };
  it('Summe der Formeln mit den Werten der Position, ungültige zählen 0', () => {
    expect(genExtraPrice(cfgPa, { v1: 3000 }, {})).toBe(700 + 50);
    expect(genExtraPrice(cfgPa, { v1: 5000 }, {})).toBe(2100 + 50);
    const d = genDerive(cfgPa, { v1: 3000 }, {})!;
    expect(d.warnings.some((w) => w.includes('kaputt'))).toBe(true);
  });
  it('Gesamtpreis = Grundpreis + Formeln', () => {
    expect(machinePrice(asset(cfgPa), new Map(), { gen: { cfg: cfgPa, values: { v1: 4000 }, at: 0 } })).toBe(5000 + 1400 + 50);
    expect(familyOf(cfgPa)!.prices.filter((p) => p.formula).map((p) => p.label)).toEqual(['Mehrlänge', 'Preisformel', 'kaputt']);
  });
});

describe('0.205 NGO-Preisformeln', () => {
  it('Formel mit den Variablen der Position, sonst fester Preis', async () => {
    const { ngoPrice, ngoSurcharge, readNgoPrice, itemNames } = await import('../catalog');
    expect(readNgoPrice('2000')).toEqual({ surcharge: 2000 });
    expect(readNgoPrice('Anzahl Rollen * 300')).toEqual({ surcharge: 0, surchargeF: 'Anzahl Rollen * 300' });
    expect(ngoPrice({ surcharge: 0, surchargeF: 'Anzahl Rollen * 300' }, { 'anzahl rollen': 6 })).toBe(1800);
    expect(ngoPrice({ surcharge: 50, surchargeF: 'Anzahl Rollen * 300' }, {})).toBe(50);
    const ngo = { id: 'n', name: 'Option', kind: 'bool' as const, surcharge: 0, surchargeF: '(Anzahl Rollen - 4) * 100' };
    expect(ngoSurcharge(ngo, true, undefined, { 'anzahl rollen': 7 })).toBe(300);
    expect(ngoSurcharge(ngo, false, undefined, { 'anzahl rollen': 7 })).toBe(0);
    const def: PaDef = { vars: [{ id: 'v1', name: 'Anzahl Rollen', default: 4, min: 4, max: 20, step: 1 }], elements: [] };
    const g: AssetGen = { family: PA_FAMILY_ID, params: {}, parts: {}, prices: {}, pa: def };
    expect(itemNames(asset(g), { gen: { cfg: g, values: { v1: 9 }, at: 0 } })).toMatchObject({ 'anzahl rollen': 9, 'max holz': 6000 });
  });
});

describe('0.205 Runden in Formeln', () => {
  it('abrunden, aufrunden, runden', () => {
    const n = { länge: 1700 };
    expect(evalFormula('abrunden(Länge / 500)', n)).toBe(3);
    expect(evalFormula('aufrunden(Länge / 500)', n)).toBe(4);
    expect(evalFormula('runden(3,5)', n)).toBe(4);
    expect(evalFormula('abrunden(Länge / 500) * 2500', n)).toBe(7500);
    expect(evalFormula('Abrunden( 6 / 3 )', n)).toBe(2);
  });
});

describe('Skizzen-Maße aus Variablen (0.218)', () => {
  it('Breite der Skizze folgt der Variable', () => {
    const el = newExtrusion('S');
    const g = el.sketch!.geo!;
    // untere Linie: Länge = B; Rechteck bleibt rechteckig (waagerecht/senkrecht)
    g.cons = [
      { id: 'c1', k: 'h', e: [g.ents[0].id] }, { id: 'c2', k: 'v', e: [g.ents[1].id] },
      { id: 'c3', k: 'h', e: [g.ents[2].id] }, { id: 'c4', k: 'v', e: [g.ents[3].id] },
    ] as never;
    g.dims = [{ id: 'd1', k: 'len', e: [g.ents[0].id], v: 400, x: 'B' }];
    const def: PaDef = { vars: [{ id: 'vB', name: 'B', unit: 'mm', default: 400, min: 100, max: 2000, step: 1, editable: true }], elements: [el] };
    const w = (b: number) => { const bx = paBounds(def, { vB: b })!; return Math.round(bx.max[0] - bx.min[0]); };
    expect(w(400)).toBe(400);
    expect(w(1000)).toBe(1000);
  });
});

describe('0.253 Linienwerte und max/min in Formeln', () => {
  it('max/min mit Semikolon', () => {
    expect(evalFormula('max(1500 - 500; 2000)', {})).toBe(2000);
    expect(evalFormula('max(3000 - 500; 2000)', {})).toBe(2500);
    expect(evalFormula('min(4; 2; 3) * 10', {})).toBe(20);
    expect(evalFormula('max(1)', {})).toBe(1);
    expect(Number.isNaN(evalFormula('max(1; )', {}))).toBe(true);
  });
  it('Min Holz / Max Holz / Geschwindigkeit aus der Anlage, PA-Variable hat Vorrang', () => {
    setLineVars({ woodMin: 1800, woodMax: 5200, speed: 120 });
    const def: PaDef = { vars: [{ id: 'v1', name: 'Teilung', default: 250, min: 0, max: 1000, step: 1 }], elements: [] };
    const n = paNames(def, { v1: 250 });
    expect(evalFormula('Max Holz + 2300', n)).toBe(7500);
    expect(evalFormula('max(Min Holz - 500; 2000)', n)).toBe(2000);
    expect(evalFormula('Geschwindigkeit / 60', n)).toBe(2);
    const own: PaDef = { vars: [{ id: 'v2', name: 'Max Holz', default: 1, min: 0, max: 10, step: 1 }], elements: [] };
    expect(evalFormula('Max Holz', paNames(own, { v2: 7 }))).toBe(7);
    setLineVars({});
    expect(evalFormula('Max Holz + 2300', paNames(def, { v1: 250 }))).toBe(2300);
    setLineVars(null);
    expect(evalFormula('Max Holz', paNames(def, { v1: 250 }))).toBe(6000);
  });
});

describe('0.255 Vorkonfiguration je Standort', () => {
  const def: PaDef = {
    vars: [
      { id: 'len', name: 'Länge', default: 4000, min: 1000, max: 8000, step: 250 },
      { id: 'hue', name: 'Pos Höhenüberwachung', default: 0, min: 0, max: 10000, step: 1 },
      { id: 'rv', name: 'Pos RV', default: 0, min: 0, max: 10000, step: 1 },
      { id: 'go', name: 'Höhenüberwachung', default: 0, min: 0, max: 1, step: 1, toggle: true },
    ],
    elements: [],
    presets: [{ id: 'p1', name: 'Pos. 1 nach ZD1', after: 'ZD', set: [
      { v: 'len', f: 'Max Holz + 2300 - 400' },
      { v: 'hue', f: 'max(Min Holz - 500; 2000) - 400' },
      { v: 'rv', f: 'Max Holz + 300 - 400' },
      { v: 'go', f: '1' },
    ] }],
  };
  it('rechnet aus den Linienwerten, 0.256 begrenzt auf Min/Max', () => {
    setLineVars({ woodMin: 2000, woodMax: 7000, speed: 100 });
    const raw: Record<string, number> = {};
    const v = presetValues(def, { len: 4000, hue: 0, rv: 0, go: 0 }, 'p1', [], {}, raw);
    expect(v).toMatchObject({ len: 8000, hue: 1600, rv: 6900, go: 1 });
    expect(raw).toEqual({ len: 8900 });
    expect(presetValues(def, { len: 4000, hue: 0, rv: 0, go: 0 }, 'p1', ['len']).len).toBe(4000);
    expect(presetValues(def, { len: 4000 }, undefined).len).toBe(4000);
    setLineVars(null);
  });
  it('über genOf an der Position', () => {
    setLineVars({ woodMin: 3000, woodMax: 5000 });
    const g: AssetGen = { family: PA_FAMILY_ID, params: {}, parts: {}, prices: {}, pa: def };
    const r = genOf(asset(g), { gen: { cfg: g, values: { len: 4000 }, at: 0, preset: 'p1' } });
    expect(r?.values.len).toBe(6900);
    expect(r?.values.hue).toBe(2100);
    setLineVars(null);
  });
  it('passt zum Vorgänger-Kurzzeichen', () => {
    expect(presetAfter(def, 'ZD')?.id).toBe('p1');
    expect(presetAfter(def, 'ZD', 'ZD2')?.id).toBe('p1');
    // 0.256: mit Nummer nur genau dieses Kurzzeichen, genaue Nummer geht vor
    const two: PaDef = { ...def, presets: [{ id: 'a', name: 'alle', after: 'ZD', set: [] }, { id: 'b', name: 'nur 1', after: 'ZD1, ZD3', set: [] }] };
    expect(presetAfter(two, 'ZD', 'ZD1')?.id).toBe('b');
    expect(presetAfter(two, 'ZD', 'ZD3')?.id).toBe('b');
    expect(presetAfter(two, 'ZD', 'ZD2')?.id).toBe('a');
    const only1: PaDef = { ...def, presets: [{ id: 'b', name: 'nur 1', after: 'ZD1', set: [] }] };
    expect(presetAfter(only1, 'ZD', 'ZD2')).toBeUndefined();
    expect(presetAfter(def, 'EV')).toBeUndefined();
    expect(presetAfter(def, '')).toBeUndefined();
  });
});

describe('0.255 Abstand Vorgänger in der Vorkonfiguration', () => {
  it('Rollenanzahl aufgerundet', () => {
    setLineVars({ woodMax: 6000 });
    const def: PaDef = { vars: [{ id: 'n', name: 'Anzahl Rollen', default: 5, min: 1, max: 30, step: 1 }], elements: [],
      presets: [{ id: 'p', name: 'Pos. 1', set: [{ v: 'n', f: 'aufrunden((Max Holz + 2300 - Abstand Vorgänger) / 800)' }] }] };
    const g: AssetGen = { family: PA_FAMILY_ID, params: {}, parts: {}, prices: {}, pa: def };
    expect(genOf(asset(g), { gen: { cfg: g, values: {}, at: 0, preset: 'p', prevDist: 700 } })?.values.n).toBe(10); // 7600/800 = 9,5 → 10
    expect(genOf(asset(g), { gen: { cfg: g, values: {}, at: 0, preset: 'p', prevDist: 1700 } })?.values.n).toBe(9); // 6600/800 = 8,25 → 9
    setLineVars(null);
  });
});
