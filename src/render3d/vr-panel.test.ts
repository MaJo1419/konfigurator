import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { VrPanel, faceHead } from './vr-panel';

describe('VrPanel (0.485)', () => {
  it('Strahl trifft den Knopf an der richtigen Stelle', () => {
    // Tests laufen ohne Browser – Leinwand nur nachbilden (Zeichnen ist hier egal)
    const g = globalThis as unknown as { document?: unknown };
    const orig = g.document;
    const noop = () => undefined;
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : noop), set: () => true });
    g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
    try {
      const p = new VrPanel(200, 100, 1, (_g, pp) => pp.button({ id: 'ok', x: 0, y: 0, w: 100, h: 50, label: 'OK' }));
      const scene = new THREE.Scene();
      scene.add(p.mesh);
      // Tafel steht bei (0, 1000, 1500) und schaut zum Kopf bei (0, 0, 1500)
      faceHead(p.mesh, new THREE.Vector3(0, 1000, 1500), new THREE.Vector3(0, 0, 1500));
      const eye = new THREE.Vector3(0, 0, 1500);
      // linke obere Ecke der Tafel = Knopf „ok“: x −50 (links), z +25 (oben)
      const h = p.hit(eye, new THREE.Vector3(-50, 1000, 25).normalize());
      expect(h?.id).toBe('ok');
      expect(h?.dist).toBeGreaterThan(990);
      // rechts unten: kein Knopf
      expect(p.hit(eye, new THREE.Vector3(50, 1000, -25).normalize())?.id).toBeNull();
      // vorbei
      expect(p.hit(eye, new THREE.Vector3(500, 1000, 0).normalize())).toBeNull();
      // 0.503 Antippen: Fingerspitze 1 cm vor dem Knopf (zum Kopf hin) → depth +10, Knopf „ok“
      const t = p.touch(new THREE.Vector3(-50, 990, 1525));
      expect(t?.id).toBe('ok');
      expect(t?.depth).toBeCloseTo(10);
      // durchgedrückt (hinter der Tafel) → depth negativ
      expect(p.touch(new THREE.Vector3(-50, 1020, 1525))!.depth).toBeCloseTo(-20);
    } finally { g.document = orig; }
  });
});
