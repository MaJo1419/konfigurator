import { describe, expect, it } from 'vitest';
import type { Asset, Ngo, NgoSource, ProjectItem } from './catalog';
import { PA_FAMILY_ID } from './generators';
import { changedParts, frozenAssets, isOutdated, withFrozen } from './frozen';
import { paPrices } from './generators/pa';
import { normCodeParts, withCodeParts, itemCode, assetInput, buildCode, checkTemplate, cleanCodeTemplates, codeNumber, duplicateCodes, itemInput, maxCodeLength, type CodeTemplate } from './machine-code';

// Basti 2026-12-08: Code beginnt mit dem Kurzzeichen, Reihenfolge je Vorlage (Variablen, GO, NGO, Trenner)
const motor: Ngo = {
  id: 'mot', name: 'Motoren', kind: 'choice',
  choices: [{ id: 'm4', label: 'Motor 4 kW', surcharge: 0, kurz: 'M4' }, { id: 'm55', label: 'Motor 5,5 kW\nIE3', surcharge: 300, kurz: 'M55' }],
};
const lampe: Ngo = { id: 'la', name: 'Signallampe', kind: 'bool', surcharge: 50, kurz: 'Hl' };
const def = {
  vars: [
    { id: 'n', name: 'Anzahl Rollen', default: 8, min: 4, max: 20, step: 1 },
    { id: 'h', name: 'Höhenüberwachung', default: 0, min: 0, max: 1, step: 1, toggle: true, kurz: 'Me' },
  ],
  elements: [],
};
const asset = (id: string, extra: Partial<Asset> = {}): Asset => ({
  id, category: 'ZV', type: 'EZ', name: `VZO ${id}`, kurz: 'VZO', description: '', price: 1000, fields: {},
  ngoIds: ['mot', 'la'], ngoDefaults: { mot: 'm4' }, createdAt: 0, updatedAt: 0,
  gen: { family: PA_FAMILY_ID, params: {}, parts: {}, prices: paPrices(def), pa: def } as Asset['gen'], ...extra,
});
const src = { ngos: [motor, lampe], types: [] };
const tpl: CodeTemplate = {
  id: 't', name: 'VZO', assets: ['1'],
  parts: [
    { id: 'a', kind: 'sep', text: '-' }, { id: 'b', kind: 'var', name: 'anzahl rollen', prefix: 'R' },
    { id: 'c', kind: 'sep', text: '-' }, { id: 'd', kind: 'go', name: 'Höhenüberwachung' },
    { id: 'e', kind: 'sep', text: '-' }, { id: 'f', kind: 'ngo', name: 'Motoren' },
    { id: 'g', kind: 'sep', text: '-' }, { id: 'h', kind: 'ngo', name: 'Signallampe' },
  ],
};

describe('Maschinencode', () => {
  it('Grundausführung: Kurzzeichen + Variablen + gewählte NGO, ausgeschaltete GO ohne doppelte Trenner', () => {
    expect(buildCode(tpl, assetInput(asset('1'), src))).toBe('VZO-R8-M4');
  });
  it('Position: eingeschaltete GO und NGO, Kürzel aus der Vorlage hat Vorrang', () => {
    const it0: ProjectItem = { uid: 'u', assetId: '1', selections: { mot: 'm55', la: true }, gen: { cfg: asset('1').gen!, values: { n: 12, h: 1 }, at: 0 } };
    expect(buildCode(tpl, itemInput(it0, asset('1'), src))).toBe('VZO-R12-Me-M55-Hl');
    const own = { ...tpl, parts: tpl.parts.map((p) => (p.kind === 'ngo' && p.name === 'Motoren' ? { ...p, codes: { 'motor 5,5 kw': 'MOT55' } } : p)) };
    expect(buildCode(own, itemInput(it0, asset('1'), src))).toBe('VZO-R12-Me-MOT55-Hl');
  });
  it('ohne Vorlage nur das Kurzzeichen; Sonderausführung bekommt -S', () => {
    expect(buildCode(undefined, assetInput(asset('1'), src))).toBe('VZO');
    const changed: ProjectItem = {
      uid: 'u', assetId: '1', selections: { mot: 'm4' },
      ngo: { ngos: [{ ...motor, choices: [{ ...motor.choices[0], label: 'Motor 4 kW blau lackiert' }, motor.choices[1]] }, lampe], defaults: { mot: 'm4' }, at: 0, orig: { 'mot|m4': 'Motor 4 kW' } },
    };
    expect(buildCode(tpl, itemInput(changed, asset('1'), src))).toBe('VZO-R8-M4-S');
    // anderer Baustein gewählt (nicht umbenannt) → kein -S
    expect(buildCode(tpl, itemInput({ ...changed, selections: { mot: 'm55' } }, asset('1'), src))).toBe('VZO-R8-M55');
  });
  it('Zahlen: Komma wird K, SAP-fremde Zeichen fallen weg', () => {
    expect(codeNumber(5.5)).toBe('5K5');
    expect(codeNumber(4000)).toBe('4000');
    expect(buildCode({ parts: [{ id: 'x', kind: 'text', text: '/A B,' }] }, { kurz: 'Ar', values: new Map() })).toBe('ArAB');
  });
  it('längster Code und Prüfung fehlender Bausteine', () => {
    // VZO + -R20 + -Me + -M55 + -Hl + -S = 3+4+3+4+3+2
    expect(maxCodeLength(tpl, asset('1'), src)).toBe(19);
    const r = checkTemplate({ parts: [...tpl.parts, { id: 'z', kind: 'var', name: 'Länge' }] }, asset('1', { ngoIds: ['mot'] }), src);
    expect(r.missing).toEqual(['Signallampe', 'Länge']);
  });
  it('doppelte Codes: gleiche Grundausführung verschiedener Assets wird gemeldet', () => {
    const d = duplicateCodes([asset('1'), asset('2')], [{ ...tpl, assets: ['1', '2'] }], src);
    expect([...d.values()]).toEqual([['1', '2']]);
  });
  it('WW-Seite als Baustein trennt WWR und WWL', () => {
    const t2 = { parts: [{ id: 'w0', kind: 'sep' as const, text: '-' }, { id: 'w', kind: 'ww' as const }, ...tpl.parts] };
    expect(buildCode(t2, assetInput(asset('1', { wwSeite: 'WWL' }), src))).toBe('VZO-WWL-R8-M4');
    expect(buildCode(t2, assetInput(asset('1'), src))).toBe('VZO-R8-M4');
    expect(duplicateCodes([asset('1', { wwSeite: 'WWR' }), asset('2', { wwSeite: 'WWL' })], [{ ...tpl, ...t2, assets: ['1', '2'] }], src).size).toBe(0);
  });
  it('Vorlage hängt am Asset (codeParts) und friert mit der Anlage ein', () => {
    const [a1, a2] = withCodeParts([asset('1'), asset('2')], [tpl]);
    expect(a1.codeParts).toEqual(normCodeParts(tpl.parts));
    expect(a2.codeParts).toBeUndefined();
    const it0: ProjectItem = { uid: 'u', assetId: '1', selections: {} };
    expect(itemCode(it0, a1, src)).toBe('VZO-R8-M4');
    expect(itemCode(it0, a2, src)).toBe('VZO');
    // geänderte Vorlage = Katalog-Update; Stand von vor der Vorlage bekommt sie ohne Update dazu
    expect(changedParts({ ...a1, codeParts: [] }, a1)).toContain('Maschinencode');
    expect(isOutdated(asset('1'), a1)).toBe(false);
    // alter eingefrorener Stand (Kurzzeichen fest vorn) = neue Form mit Kurzzeichen-Baustein → kein Update nötig
    expect(isOutdated(asset('1', { codeParts: tpl.parts }), a1)).toBe(false);
    const p = { id: 'p', name: 'p', items: [it0], frozen: { '1': asset('1') }, createdAt: 0, updatedAt: 0 } as unknown as import('./catalog').Project;
    expect(withFrozen(p, [a1]).frozen?.['1'].codeParts).toEqual(normCodeParts(tpl.parts));
    expect(frozenAssets([a1], p.frozen)[0].codeParts).toEqual(normCodeParts(tpl.parts));
  });
  it('gespeicherte Liste: ein Asset nur in einer Vorlage', () => {
    const l = cleanCodeTemplates([{ id: 'a', name: 'A', parts: [], assets: ['1', '2'] }, { id: 'b', name: 'B', parts: [], assets: ['2', '3'] }, { bad: 1 }]);
    expect(l.map((t) => t.assets)).toEqual([['1', '2'], ['3']]);
  });
});

describe('Maschinencode – Liste aller Codes und Angebot', () => {
  it('gleiche Ausführung in zwei Anlagen = eine Zeile, Anzahl 2; CSV mit Semikolon', async () => {
    const { codeList, codeListCsv } = await import('./machine-code-list');
    const { buildOffer } = await import('./offer');
    const c = { ...src, assets: [asset('1')], categories: [], codeTemplates: [tpl] };
    const p = (id: string) => ({ id, name: `Anlage ${id}`, items: [{ uid: `u${id}`, assetId: '1', selections: {} }], createdAt: 0, updatedAt: 0 }) as unknown as import('./catalog').Project;
    const rows = codeList([p('A'), p('B')], c);
    expect(rows.map((r) => [r.code, r.count, r.projects])).toEqual([['VZO-R8-M4', 2, ['Anlage A', 'Anlage B']]]);
    expect(codeListCsv(rows)).toContain('"VZO-R8-M4";"1"');
    // im Angebot nur mit Vorlage
    const [withTpl] = withCodeParts([asset('1')], [tpl]);
    expect(buildOffer([{ uid: 'x', assetId: '1', selections: {} }], { ...c, assets: [withTpl] }).positions[0].code).toBe('VZO-R8-M4');
    expect(buildOffer([{ uid: 'x', assetId: '1', selections: {} }], { ...c, assets: [asset('1')] }).positions[0].code).toBeUndefined();
  });
});

describe('Maschinencode 0.438 – alles frei, NGO-Gruppe an mehreren Stellen', () => {
  const ngo: Ngo = { id: 'aus', name: 'Ausstattung', kind: 'choice', multi: true, choices: [
    { id: 'me', label: 'Messung', kurz: 'Me', surcharge: 0 },
    { id: 'ls', label: 'Laser', kurz: 'Ls', surcharge: 0 },
  ] } as Ngo;
  const values = (picks: string[]) => new Map([['ausstattung', { kind: 'ngo-multi' as const, picks: picks.map((k) => ({ label: k === 'Me' ? 'Messung' : 'Laser', kurz: k })) }]]);
  const free = (parts: CodeTemplate['parts']) => ({ parts: [{ id: 'f', kind: 'free' as const }, ...parts] });
  it('alte Vorlage behält Kurzzeichen vorn, neue fängt an, wo man will', () => {
    const input = { kurz: 'VZO', name: 'Zerspaner 4', nr: '00012', values: new Map(), ww: 'WWR' };
    expect(buildCode({ parts: [{ id: 's', kind: 'sep', text: '-' }, { id: 'w', kind: 'ww' }] }, input)).toBe('VZO-WWR');
    expect(buildCode(free([{ id: 'n', kind: 'name' }, { id: 's', kind: 'sep', text: '-' }, { id: 'k', kind: 'kurz' }, { id: 's2', kind: 'sep', text: '_' }, { id: 'r', kind: 'nr' }]), input)).toBe('Zerspaner4-VZO_00012');
    expect(buildCode(free([{ id: 's', kind: 'sep', text: '-' }, { id: 'w', kind: 'ww' }]), input)).toBe('WWR');
  });
  it('Gruppe zweimal mit verteilten Haken', () => {
    const tpl = free([
      { id: 'k', kind: 'kurz' }, { id: 's', kind: 'sep', text: '-' },
      { id: 'a', kind: 'ngo', name: 'Ausstattung', only: ['messung'] }, { id: 's2', kind: 'sep', text: '-' },
      { id: 't', kind: 'text', text: '4000' }, { id: 's3', kind: 'sep', text: '-' },
      { id: 'b', kind: 'ngo', name: 'Ausstattung', only: ['laser'] },
    ]);
    expect(buildCode(tpl, { kurz: 'VZO', values: values(['Me', 'Ls']) })).toBe('VZO-Me-4000-Ls');
    expect(buildCode(tpl, { kurz: 'VZO', values: values(['Ls']) })).toBe('VZO-4000-Ls');
  });
  it('Prüfung meldet nicht abgedeckte und doppelte Bausteine', () => {
    const a = asset('1', { ngoIds: ['aus'], ngoDefaults: {} });
    const s = { types: [], ngos: [ngo] } as unknown as NgoSource;
    const one = checkTemplate(free([{ id: 'a', kind: 'ngo', name: 'Ausstattung', only: ['messung'] }]), a, s);
    expect(one.uncovered).toEqual(['Ausstattung: Laser']);
    const two = checkTemplate(free([{ id: 'a', kind: 'ngo', name: 'Ausstattung' }, { id: 'b', kind: 'ngo', name: 'Ausstattung', only: ['laser'] }]), a, s);
    expect(two.twice).toEqual(['Ausstattung: Laser']);
  });
});

describe('Maschinencode 0.440 – Regel im Asset', () => {
  it('eigene Regel im Asset geht vor alter Vorlage, [] = nur Kurzzeichen', () => {
    const own = [{ id: 'f', kind: 'free' as const }, { id: 'n', kind: 'nr' as const }];
    const [a1, a2] = withCodeParts([asset('1', { codeParts: own }), asset('2', { codeParts: [] })], [{ ...tpl, assets: ['1', '2'] }]);
    expect(a1.codeParts).toBe(own);
    expect(buildCode({ parts: a1.codeParts! }, assetInput(a1, src))).toBe('1');
    expect(buildCode({ parts: a2.codeParts! }, assetInput(a2, src))).toBe('VZO');
  });
});
