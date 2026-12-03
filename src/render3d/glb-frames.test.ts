import { describe, expect, it } from 'vitest';
import { Document } from '@gltf-transform/core';
import { readGlbFrames } from './glb-frames';
import { isZeroFrame, zeroFrameOf } from '@/domain/catalog';

describe('0.390 Nullpunkt „ksy-fliencky“', () => {
  it('Name: Groß-/Kleinschreibung und Zusätze egal', () => {
    expect(isZeroFrame('ksy-fliencky')).toBe(true);
    expect(isZeroFrame('KSY-Fliencky_1')).toBe(true);
    expect(isZeroFrame('ksy_fliencky')).toBe(true);
    expect(isZeroFrame('Basis')).toBe(false);
    expect(isZeroFrame('ksy-flinckya')).toBe(false);
  });

  it('neue Modelle nehmen ksy-fliencky, alte weiter Basis', () => {
    const f = (name: string) => ({ name, origin: [0, 0, 0] as [number, number, number], x: [1, 0, 0] as [number, number, number], z: [0, 0, 1] as [number, number, number] });
    const frames = [f('Basis'), f('ksy-fliencky')];
    expect(zeroFrameOf(frames, true)?.name).toBe('ksy-fliencky');
    expect(zeroFrameOf(frames, undefined)?.name).toBe('Basis');
    expect(zeroFrameOf([f('Basis')], true)).toBeUndefined();
  });

  it('GLB: leerer Knoten wird Koordinatensystem in mm, Z oben', () => {
    const doc = new Document();
    const scene = doc.createScene();
    // Solid-Edge-typisch: Wurzel dreht Z oben → Y oben (−90° um X), darunter das Koordinatensystem
    const root = doc.createNode('root').setRotation([-Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
    const ks = doc.createNode('ksy-fliencky').setTranslation([0.1, 0.2, 0.3]); // in CAD: X 100, Y 200, Z 300 mm
    const body = doc.createNode('Körper').setMesh(doc.createMesh('m'));
    root.addChild(ks).addChild(body);
    scene.addChild(root);
    const frames = readGlbFrames(doc);
    expect(frames.map((f) => f.name)).toEqual(['ksy-fliencky']);
    const [k] = frames;
    k.origin.forEach((v, i) => expect(v).toBeCloseTo([100, 200, 300][i], 3));
    k.x.forEach((v, i) => expect(v).toBeCloseTo([1, 0, 0][i], 4));
    k.z.forEach((v, i) => expect(v).toBeCloseTo([0, 0, 1][i], 4));
  });
});
