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

  it('Fix 0.396: Solid-Edge-Schreibweise „ksy-flienky“ (ohne c) wie in Bastis Hüllmodell', () => {
    expect(isZeroFrame('ksy-flienky')).toBe(true);
    expect(isZeroFrame('ksy-flincky')).toBe(true); // Bastis richtiger Name
    expect(isZeroFrame('KSY-Flincky:1')).toBe(true);
    expect(isZeroFrame('ksy-flienky test')).toBe(false); // Bauteil, kein Koordinatensystem
    const doc = new Document();
    const scene = doc.createScene();
    // wie im Hüllmodell: Wurzel −90° um X und ×0,001, Bauteil „ksy-flienky test“, KS unter „Koordinatensysteme“
    const root = doc.createNode('Huellmodell').setRotation([-Math.SQRT1_2, 0, 0, Math.SQRT1_2]).setScale([0.001, 0.001, 0.001]);
    const part = doc.createNode('ksy-flienky test').setMesh(doc.createMesh('m')).setTranslation([-500, -795.5, 0]);
    const group = doc.createNode('Koordinatensysteme');
    group.addChild(doc.createNode('Basis')).addChild(doc.createNode('ksy-flienky').setTranslation([116.0102, -795.4987, 0]));
    root.addChild(part).addChild(group);
    scene.addChild(root);
    const frames = readGlbFrames(doc);
    expect(frames.map((f) => f.name)).toEqual(['Basis', 'ksy-flienky']);
    const k = zeroFrameOf(frames, true)!;
    expect(k.name).toBe('ksy-flienky');
    k.origin.forEach((v, i) => expect(v).toBeCloseTo([116.01, -795.5, 0][i], 1));
  });
});
