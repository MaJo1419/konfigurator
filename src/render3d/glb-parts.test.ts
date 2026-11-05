import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { evaluateParts, newPart } from '@/domain/templates';
import { buildParts } from './parametric';
import { addGlbPart, glbObject } from './glb-parts';

/** Gestell: 2 Füße (je 100 mm lang) an den Enden, dazwischen ein Träger; Y von 0 bis 1000 */
function frame(): THREE.Group {
  const g = new THREE.Group();
  const add = (y0: number, y1: number, h: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(100, y1 - y0, h));
    m.position.set(0, (y0 + y1) / 2, h / 2);
    g.add(m);
  };
  add(0, 100, 500);
  add(100, 900, 50);
  add(900, 1000, 500);
  return g;
}

const box = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);

describe('GLB-Bauteile', () => {
  addGlbPart('gestell', frame());

  it('Dehnzone streckt nur den Bereich, die Enden bleiben gleich', () => {
    const o = glbObject('gestell', { axis: 'y', from: 100, to: 900, len: 3000 });
    o.updateMatrixWorld(true);
    expect(box(o).min.y).toBeCloseTo(0);
    expect(box(o).max.y).toBeCloseTo(3000);
    const [fuss1, traeger, fuss2] = o.children.map(box);
    expect(fuss1.max.y - fuss1.min.y).toBeCloseTo(100);
    expect(fuss2.max.y - fuss2.min.y).toBeCloseTo(100);
    expect(fuss2.min.y).toBeCloseTo(2900);
    expect(traeger.max.y - traeger.min.y).toBeCloseTo(2800);
  });

  it('stauchen geht auch', () => {
    const o = glbObject('gestell', { axis: 'y', from: 100, to: 900, len: 400 });
    expect(box(o).max.y).toBeCloseTo(400);
  });

  it('Bauteil mit Datei, Lage, Drehung und Wiederholung', () => {
    const v = {
      params: [{ key: 'l', label: 'Länge', kind: 'mm' as const, default: 2000 }],
      formulas: [], priceExpr: '',
      files: [{ key: 'gestell', name: 'gestell.glb', fileId: 'gestell', size: 1 }],
      parts: [{ ...newPart('Gestell'), shape: 'glb' as const, file: 'gestell', x: '500', y: '0', z: '0', count: '2', dx: '1000',
        stretchAxis: 'y' as const, stretchFrom: '100', stretchTo: '900', stretchLen: 'l', rot: '90' }],
    };
    const r = evaluateParts(v);
    expect(r.errors).toEqual({});
    expect(r.instances).toHaveLength(2);
    expect(r.instances[1].pos).toEqual([1500, 0, 0]);
    expect(r.instances[0].stretch).toEqual({ axis: 'y', from: 100, to: 900, len: 2000 });
    const g = buildParts(r.instances);
    const b = box(g);
    // um 90° gedreht: die Länge (Y) zeigt nach −X
    expect(b.min.x).toBeCloseTo(-1500);
    expect(b.max.x).toBeCloseTo(1500);
    expect(b.max.z).toBeCloseTo(500);
  });

  it('fehlende Datei wird gemeldet', () => {
    const r = evaluateParts({ params: [], formulas: [], priceExpr: '', parts: [{ ...newPart('X'), shape: 'glb', file: 'weg' }] });
    expect(r.errors[0]).toContain('gibt es nicht mehr');
  });
});
