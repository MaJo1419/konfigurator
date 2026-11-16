// Ohne Browser: Canvas-Texturen werden nur angelegt, nicht gemalt
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createLogAnimation } from './log-animation';
import { buildPath, mainLine, cleanSim } from '@/domain/simulation/flow';
import { newStep, type ProcessDef } from '@/domain/simulation/process';

const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
(globalThis as any).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
describe('Abtransport-Animation', () => {
  it('0.185: Fallen je Teil / auf eine Höhe – unteres Teil fällt weiter, dauert länger', () => {
    const ports = [{ name: 'YE', source: 'ins', pos: [0, 0, 0], dir: [0, -1, 0] }, { name: 'out', source: 'cad', pos: [0, 3000, 0], dir: [0, 1, 0] }];
    const items = [{ uid: 'a', parent: null, ports, place: { x: 0, y: 0, z: 0, rot: 0 }, length: 3000 }] as never;
    const path = buildPath(mainLine(items));
    const run = (mv: object) => {
      const an = createLogAnimation();
      const proc = new Map<string, ProcessDef>([['a', { steps: [{ ...newStep('vorschnitt', 'v', 100), width: 200 }, { ...newStep('seitenware', 's', 500), boards: [{ t: 25, n: 2 }] }, { ...newStep('abtransport', 't', 1500), moves: [{ kind: 'fallen', d: 300, v: 30, ...mv }] }] }]]);
      an.setLine(path, proc, cleanSim({ length: 2000, diaButt: 400, diaTop: 400 }), 800);
      return an.extraLength();
    };
    const same = run({}), je = run({ fall: 'je', ds: [600, 300] }), eb = run({ fall: 'ebene' });
    expect(je).toBeGreaterThan(same);
    expect(eb).toBeGreaterThan(same);
  });
  it('0.189: nach Fallen auf eine Höhe + Kippen liegen alle Bretter auf derselben Höhe', () => {
    const ports = [{ name: 'YE', source: 'ins', pos: [0, 0, 0], dir: [0, -1, 0] }, { name: 'out', source: 'cad', pos: [0, 3000, 0], dir: [0, 1, 0] }];
    const items = [{ uid: 'a', parent: null, ports, place: { x: 0, y: 0, z: 0, rot: 0 }, length: 3000 }] as never;
    const path = buildPath(mainLine(items));
    const an = createLogAnimation();
    const proc = new Map<string, ProcessDef>([['a', { steps: [{ ...newStep('vorschnitt', 'v', 100), width: 300 }, { ...newStep('seitenware', 's', 500), boards: [{ t: 25, n: 2 }, { t: 25 }] },
      { ...newStep('abtransport', 't', 1500), moves: [{ kind: 'fallen', d: 422, v: 30, fall: 'ebene' }, { kind: 'kippen', d: 90, v: 1 }] }] }]]);
    const sim = cleanSim({ length: 2000, diaButt: 400, diaTop: 400 });
    an.setLine(path, proc, sim, 800);
    // Stammende 3 s hinter der Abwurfstelle: alle Bewegungen sind fertig
    an.draw([{ n: 0, head: 1500 + 2000 + 3 * sim.feed * 1000 / 60 }]);
    const lows: number[] = [];
    an.group.updateMatrixWorld(true);
    an.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry?.attributes?.position) return;
      const box = new THREE.Box3().setFromObject(m);
      if (box.max.z < 1300) lows.push(Math.round(box.min.z));
    });
    expect(lows.length).toBe(6); // außen waagrecht geschlitzt (2 Teile) + innen, je Seite
    for (const z of lows) expect(z).toBeCloseTo(422, -1);
  });
  it('0.192: Hauptware abziehen – fährt quer weg, Stamm danach ohne Hauptware', () => {
    const ports = [{ name: 'YE', source: 'ins', pos: [0, 0, 0], dir: [0, -1, 0] }, { name: 'out', source: 'cad', pos: [0, 3000, 0], dir: [0, 1, 0] }];
    const items = [{ uid: 'a', parent: null, ports, place: { x: 0, y: 0, z: 0, rot: 0 }, length: 3000 }] as never;
    const path = buildPath(mainLine(items));
    const an = createLogAnimation();
    const proc = new Map<string, ProcessDef>([['a', { steps: [{ ...newStep('vorschnitt', 'v', 100), width: 200 }, { ...newStep('nachschnitt', 'n', 200), axis: 'obenunten', width: 200 },
      { ...newStep('abtransport', 't', 1500), pick: 'haupt', moves: [{ kind: 'quer', d: 2000, v: 60 }] }] }]]);
    const sim = cleanSim({ length: 2000, diaButt: 400, diaTop: 400 });
    an.setLine(path, proc, sim, 800);
    expect(an.extraLength()).toBeGreaterThan(0);
    an.draw([{ n: 0, head: 1500 + 2000 + 2.5 * sim.feed * 1000 / 60 }]);
    an.group.updateMatrixWorld(true);
    const xs: number[] = [];
    an.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry?.attributes?.position && (m.parent?.type === 'Group')) { const b = new THREE.Box3().setFromObject(m); if (b.max.z < 1300 && b.min.z > 700) xs.push(b.max.x); } });
    expect(Math.max(...xs)).toBeGreaterThan(1900);
  });
});
