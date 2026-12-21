import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { VrVisibility, glassMaterial } from './vr-layers';
import { cubeView } from './vr-cube';
import { bakeForVr } from './vr-bake';

const box = (color: number) => new THREE.Mesh(new THREE.BoxGeometry(100, 100, 100), new THREE.MeshStandardMaterial({ color }));

describe('VR-Positionsmanager (0.502)', () => {
  it('gläsern merkt sich das Original und stellt es wieder her', () => {
    const m = new THREE.MeshStandardMaterial({ opacity: 1 });
    glassMaterial(m, true);
    expect(m.transparent).toBe(true);
    expect(m.opacity).toBeLessThan(0.5);
    expect(m.depthWrite).toBe(false);
    glassMaterial(m, true); // zweimal schadet nicht
    glassMaterial(m, false);
    expect(m.transparent).toBe(false);
    expect(m.opacity).toBe(1);
    expect(m.depthWrite).toBe(true);
  });

  it('Start wie am PC, ein/aus und alles normal', () => {
    const a = box(0xff0000), b = box(0x00ff00), hall = box(0x888888);
    const v = new VrVisibility(new Map([['a', [a]], ['b', [b]]]), new Map([['hall', [hall]]]), { hidden: ['b'], glass: ['a'] });
    expect(b.visible).toBe(false);
    expect((a.material as THREE.Material).transparent).toBe(true);
    v.setHidden(['L:hall'], true);
    expect(hall.visible).toBe(false);
    v.reset();
    expect(b.visible && hall.visible).toBe(true);
    expect((a.material as THREE.Material).transparent).toBe(false);
  });

  it('Einbacken mit Ebenen: eigene Netze je Ebene, ausgeblendete Wurzel kommt mit', async () => {
    const machines = new THREE.Group(); machines.add(box(0xff0000));
    const hall = new THREE.Group(); hall.add(box(0x888888));
    const fence = new THREE.Group(); fence.add(box(0x888888)); fence.visible = false;
    const r = await bakeForVr([machines, hall, fence], { layers: ['', 'hall', 'fence'] });
    expect(r.layers.get('hall')?.length).toBe(1);
    expect(r.layers.get('fence')?.length).toBe(1);
    expect(r.layersHidden.has('fence')).toBe(true);
    expect(fence.visible).toBe(false); // Original unverändert
    // gleiche Farbe, aber verschiedene Ebenen → getrennte Netze
    expect(r.layers.get('hall')![0]).not.toBe(r.layers.get('fence')![0]);
  });
});

describe('Vorschau-Würfel (0.502)', () => {
  const b = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(10_000, 40_000, 5_000));
  it('VORNE steht vor dem Anfang der Linie und schaut in Förderrichtung (+Y)', () => {
    const v = cubeView('front', b)!;
    expect(v.at.y).toBeLessThan(0);
    expect(v.at.x).toBe(5_000);
    expect(v.yaw).toBeCloseTo(Math.PI / 2);
  });
  it('OBEN schwebt über der Anlage', () => {
    expect(cubeView('top', b)!.at.z).toBeGreaterThan(5_000);
  });
  it('RECHTS schaut nach −X', () => {
    const v = cubeView('right', b)!;
    expect(v.at.x).toBeGreaterThan(10_000);
    expect(Math.abs(v.yaw)).toBeCloseTo(Math.PI);
  });
});
