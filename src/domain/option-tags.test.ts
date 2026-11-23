import { describe, expect, it } from 'vitest';
import type { Asset, Ngo, ProjectItem } from './catalog';
import { itemLabels } from './placement';
import { itemOptions, optTagId, splitTagId, withTag } from './option-tags';
import { buildOffer } from './offer';
import { PA_FAMILY_ID } from './generators';
import { paPrices } from './generators/pa';

// 0.250 (Basti): GO und NGO mit eigenem Kurzzeichen zählen in der Kurzzeichen-Logik mit
const hoehe: Ngo = {
  id: 'ueb', name: 'Überwachung', kind: 'choice',
  choices: [{ id: 'ohne', label: 'ohne', surcharge: 0 }, { id: 'me', label: 'Höhenüberwachung', surcharge: 400, kurz: 'Me' }],
};
const lampe: Ngo = { id: 'la', name: 'Signallampe', kind: 'bool', surcharge: 50, kurz: 'Hl' };
const asset = (id: string, extra: Partial<Asset> = {}): Asset => ({
  id, category: 'TF', type: 'RT', name: `Ar${id}`, kurz: 'Ar', description: '', price: 1000, fields: {},
  ngoIds: ['ueb', 'la'], ngoDefaults: { ueb: 'ohne' }, createdAt: 0, updatedAt: 0, ...extra,
});
const def = {
  vars: [{ id: 'g', name: 'Lichtschranke', default: 0, min: 0, max: 1, step: 1, toggle: true, kurz: 'Bg' }],
  elements: [],
};
const pa = asset('00009', { ngoIds: [], kurz: 'Sb', gen: { family: PA_FAMILY_ID, params: {}, parts: {}, prices: paPrices(def), pa: def } as Asset['gen'] });
const me = asset('00005', { kurz: 'Me', ngoIds: [] }); // echtes Asset mit Kurzzeichen Me
const cat = { assets: [asset('00001'), me, pa], ngos: [hoehe, lampe], categories: [], types: [] };
const byId = new Map(cat.assets.map((a) => [a.id, a]));

describe('0.250 Kurzzeichen für GO und NGO', () => {
  it('gewählter NGO-Baustein und NGO „Ja“ bekommen eine Nummer, nicht gewählte nicht', () => {
    const items: ProjectItem[] = [
      { uid: 'a', assetId: '00001', selections: { ueb: 'me', la: true } },
      { uid: 'b', assetId: '00001', selections: {} },
      { uid: 'c', assetId: '00001', selections: { ueb: 'me' } },
    ];
    const l = itemLabels(items, byId, cat);
    expect([l.get('a'), l.get('b'), l.get('c')]).toEqual(['Ar1', 'Ar2', 'Ar3']);
    expect(l.get(optTagId('a', 'ngo:ueb'))).toBe('Me1');
    expect(l.get(optTagId('a', 'ngo:la'))).toBe('Hl1');
    expect(l.has(optTagId('b', 'ngo:ueb'))).toBe(false);
    expect(l.get(optTagId('c', 'ngo:ueb'))).toBe('Me2');
  });
  it('zählt mit echten Assets gleichen Kurzzeichens in einer Reihe (zwei Me drin → Me3)', () => {
    const items: ProjectItem[] = [
      { uid: 'm', assetId: '00005', selections: {} },
      { uid: 'a', assetId: '00001', selections: { ueb: 'me' } },
      { uid: 'b', assetId: '00001', selections: { ueb: 'me' } },
    ];
    const l = itemLabels(items, byId, cat);
    expect([l.get('m'), l.get(optTagId('a', 'ngo:ueb')), l.get(optTagId('b', 'ngo:ueb'))]).toEqual(['Me1', 'Me2', 'Me3']);
    // Option abwählen → die folgenden rücken nach
    const l2 = itemLabels(items.map((x) => (x.uid === 'a' ? { ...x, selections: { ueb: 'ohne' } } : x)), byId, cat);
    expect(l2.get(optTagId('b', 'ngo:ueb'))).toBe('Me2');
  });
  it('eingeschaltete GO einer eigenen PA bekommt ihr Kurzzeichen', () => {
    const items: ProjectItem[] = [{ uid: 'p', assetId: '00009', selections: {}, gen: { cfg: pa.gen!, values: { g: 1 }, at: 0 } }];
    expect(itemOptions(items[0], pa, cat).map((o) => o.key)).toEqual(['go:g']);
    expect(itemLabels(items, byId, cat).get(optTagId('p', 'go:g'))).toBe('Bg1');
    const off: ProjectItem = { uid: 'p', assetId: '00009', selections: {}, gen: { cfg: pa.gen!, values: { g: 0 }, at: 0 } };
    expect(itemOptions(off, pa, cat)).toEqual([]);
  });
  it('von Hand, Zusatzbuchstabe und eigene Vorsilbe wie bei Maschinen', () => {
    const base: ProjectItem[] = [
      { uid: 'a', assetId: '00001', selections: { ueb: 'me' } },
      { uid: 'b', assetId: '00001', selections: { ueb: 'me' } },
      { uid: 'c', assetId: '00001', selections: { ueb: 'me' } },
    ];
    const set = (uid: string, tag: string) => base.map((x) => (x.uid === uid ? { ...x, ...withTag(x, 'ngo:ueb', tag) } : x));
    const id = (u: string) => optTagId(u, 'ngo:ueb');
    let l = itemLabels(set('a', 'Me5'), byId, cat);
    expect([l.get(id('a')), l.get(id('b')), l.get(id('c'))]).toEqual(['Me5', 'Me6', 'Me7']);
    l = itemLabels(set('b', 'Me1a'), byId, cat);
    expect([l.get(id('a')), l.get(id('b')), l.get(id('c'))]).toEqual(['Me2', 'Me1a', 'Me3']);
    l = itemLabels(set('b', 'Mh'), byId, cat);
    expect([l.get(id('a')), l.get(id('b')), l.get(id('c'))]).toEqual(['Me1', 'Mh1', 'Me2']);
  });
  it('Kennung zerlegen und Kurzzeichen im Angebot', () => {
    expect(splitTagId('u1#ngo:x')).toEqual({ uid: 'u1', key: 'ngo:x' });
    expect(splitTagId('u1')).toEqual({ uid: 'u1' });
    const o = buildOffer([{ uid: 'a', assetId: '00001', selections: { ueb: 'me' } }], cat);
    expect(o.positions[0].accessories.map((x) => [x.text, x.tag])).toEqual([['Höhenüberwachung', 'Me1']]);
  });
});
