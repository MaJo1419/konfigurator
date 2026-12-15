import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { IfcAPI } from 'web-ifc';
import { ifcText, partsToDocument, readIfc, readStep, type IfcApiLike, type OcctLike } from './import-parse';
import { initialPlace, partGroups, toggleParts } from '@/domain/import3d';

const fx = (n: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`./__fixtures__/${n}`, import.meta.url))));

async function ifcApi(): Promise<IfcApiLike> {
  const api = new IfcAPI();
  await api.Init();
  return api as unknown as IfcApiLike;
}

describe('0.378 IFC-Import (Halle im Tekla-Stil, mm)', () => {
  it('liest alle Bauteile mit Typ und Namen, Koordinaten in mm und Z oben', async () => {
    const parts = readIfc(await ifcApi(), fx('halle.ifc'));
    expect(parts.length).toBe(26);
    const cols = parts.filter((p) => p.type === 'IFCCOLUMN');
    expect(cols.length).toBe(14);
    expect(cols.map((c) => c.name)).toContain('Stütze A1');
    // Stütze B7 steht bei x = 24000, y = 36000 und geht von 0 bis 9000 hoch
    const b7 = cols.find((c) => c.name === 'Stütze B7')!;
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < b7.pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b7.pos[i + k]); hi[k] = Math.max(hi[k], b7.pos[i + k]); }
    expect((lo[0] + hi[0]) / 2).toBeCloseTo(24000, 0);
    expect((lo[1] + hi[1]) / 2).toBeCloseTo(36000, 0);
    expect(lo[2]).toBeCloseTo(0, 0);
    expect(hi[2]).toBeCloseTo(9000, 0);
    const groups = partGroups(parts.map((p) => ({ name: p.name, type: p.type })));
    expect(groups[0]).toMatchObject({ name: 'Stützen' });
    expect(groups.map((g) => g.name)).toEqual(expect.arrayContaining(['Träger', 'Stäbe', 'Platten / Decken']));
  });

  it('glTF-Dokument: je Bauteil ein Knoten, Bezugspunkt Mitte unten', async () => {
    const parts = readIfc(await ifcApi(), fx('halle.ifc'));
    const { doc, base, min, max } = partsToDocument(parts);
    expect(doc.getRoot().listNodes().length).toBe(26);
    expect(doc.getRoot().listNodes()[0].getExtras()).toMatchObject({ i: 0 });
    // Bodenplatte 26 m × 38 m, 250 mm unter 0; Binder oben bei 9000 + 400
    expect(base[0]).toBeCloseTo(12000, -1);
    expect(base[2]).toBeCloseTo(-250, 0);
    expect(max[0] - min[0]).toBeCloseTo(26000, -1);
    expect(max[2]).toBeCloseTo(9200 + 250, -1); // Binder IPE400 mittig auf 9000
    expect(initialPlace(base)).toEqual({ x: Math.round(base[0] * 10) / 10, y: Math.round(base[1] * 10) / 10, z: -250 });
  });

  it('Landeskoordinaten bleiben genau, landen aber im Nullpunkt', async () => {
    const parts = readIfc(await ifcApi(), fx('halle-fern.ifc'));
    const { base, min, max } = partsToDocument(parts);
    expect(base[0]).toBeGreaterThan(3e10);
    expect(max[0] - min[0]).toBeCloseTo(26000, -1); // keine Rundung durch große Zahlen
    expect(initialPlace(base)).toEqual({ x: 0, y: 0, z: 0 });
  });
});

describe('0.378 STEP-Import (eigene Testanlage)', () => {
  it('liest Teile mit Namen in mm', async () => {
    const m = await import('occt-import-js');
    const occt = await ((m as { default?: unknown }).default as () => Promise<OcctLike>)();
    const parts = readStep(occt, fx('anlage.step'));
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.every((p) => p.name.length > 0)).toBe(true);
    const { max, min } = partsToDocument(parts);
    expect(max[1] - min[1]).toBeGreaterThan(1000); // Linie ist einige Meter lang
  });
});

describe('Hilfen', () => {
  it('IFC-Text mit Umlauten', () => {
    expect(ifcText('St\\X2\\00FC\\X0\\tze')).toBe('Stütze');
  });
  it('Teile an/aus', () => {
    expect(toggleParts([3, 1], [1, 2], true)).toEqual([1, 2, 3]);
    expect(toggleParts([1, 2, 3], [2], false)).toEqual([1, 3]);
  });
});

describe('0.462 dedupAccessorsFast', () => {
  it('legt gleiche Datenblöcke zusammen, verschiedene bleiben getrennt', async () => {
    const { Document } = await import('@gltf-transform/core');
    const doc = new Document();
    const buf = doc.createBuffer();
    const acc = (a: number[], t: 'VEC3' | 'SCALAR') => doc.createAccessor().setType(t).setBuffer(buf)
      .setArray(t === 'VEC3' ? new Float32Array(a) : (new Uint32Array(a) as never));
    const mk = (pos: number[]) => doc.createMesh().addPrimitive(doc.createPrimitive().setAttribute('POSITION', acc(pos, 'VEC3')).setIndices(acc([0, 1, 2], 'SCALAR')));
    const m = [mk([0, 0, 0, 1, 0, 0, 0, 1, 0]), mk([0, 0, 0, 1, 0, 0, 0, 1, 0]), mk([0, 0, 0, 2, 0, 0, 0, 1, 0])];
    const { dedupAccessorsFast } = await import('./import-parse');
    expect(dedupAccessorsFast(doc)).toBe(3); // 2. Netz: Punkte + Indizes, 3. Netz: Indizes
    const p = m.map((x) => x.listPrimitives()[0]);
    expect(p[1].getAttribute('POSITION')).toBe(p[0].getAttribute('POSITION'));
    expect(p[2].getAttribute('POSITION')).not.toBe(p[0].getAttribute('POSITION'));
    expect(p[2].getIndices()).toBe(p[0].getIndices());
  });
});
