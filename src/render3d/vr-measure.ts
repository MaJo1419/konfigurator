/**
 * 0.490 (Basti): Messen in der VR. Im Radialmenü 📏 einschalten, dann auf zwei Punkte zeigen + Pinch.
 * Der Punkt rastet auf Ecken und Kanten ein (gelb = Ecke, türkis = Kante, weiß = Fläche).
 * Angezeigt wird das Maß in mm, darunter ΔX / ΔY / ΔZ. Mehrere Maße bleiben stehen, bis man 📏 ausschaltet.
 */
import * as THREE from 'three';
import { firstHit } from './vr-target';
import { VrPanel, faceHead, text } from './vr-panel';

export type SnapKind = 'corner' | 'edge' | 'face';

/** Punkt `p` auf dem Dreieck a-b-c einrasten: Ecke (innerhalb `rCorner`), Kante (innerhalb `rEdge`), sonst Fläche */
export function snapOnTriangle(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, rCorner: number, rEdge: number): { at: THREE.Vector3; kind: SnapKind } {
  let best: THREE.Vector3 | null = null, bd = Infinity;
  for (const v of [a, b, c]) { const d = v.distanceTo(p); if (d < bd) { bd = d; best = v; } }
  if (best && bd <= rCorner) return { at: best.clone(), kind: 'corner' };
  const seg = new THREE.Line3(), q = new THREE.Vector3();
  let be: THREE.Vector3 | null = null, bed = Infinity;
  for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
    seg.set(u, v);
    seg.closestPointToPoint(p, true, q);
    const d = q.distanceTo(p);
    if (d < bed) { bed = d; be = q.clone(); }
  }
  if (be && bed <= rEdge) return { at: be, kind: 'edge' };
  return { at: p.clone(), kind: 'face' };
}

/** 1234.5 → „1.235 mm“ */
export function fmtMm(v: number): string {
  return `${Math.round(v).toLocaleString('de-DE')} mm`;
}

const COLORS: Record<SnapKind, number> = { corner: 0xfacc15, edge: 0x22d3ee, face: 0xffffff };

interface Measurement { a: THREE.Vector3; b: THREE.Vector3; line: THREE.Line; dots: THREE.Mesh[]; label: MeasureLabel }

export class VrMeasure {
  readonly group = new THREE.Group();
  private cursor: THREE.Mesh;
  private rubber: THREE.Line;
  private rubberLabel: MeasureLabel;
  private start: THREE.Vector3 | null = null;
  private startDot: THREE.Mesh | null = null;
  private list: Measurement[] = [];
  private hover: { at: THREE.Vector3; kind: SnapKind } | null = null;
  private readonly va = new THREE.Vector3();
  private readonly vb = new THREE.Vector3();
  private readonly vc = new THREE.Vector3();

  constructor(private objs: THREE.Object3D[]) {
    this.cursor = new THREE.Mesh(new THREE.SphereGeometry(18, 16, 10), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
    this.cursor.renderOrder = 18;
    this.cursor.visible = false;
    this.rubber = makeLine();
    this.rubber.visible = false;
    this.rubberLabel = new MeasureLabel();
    this.rubberLabel.mesh.visible = false;
    this.group.add(this.cursor, this.rubber, this.rubberLabel.mesh);
  }

  /** je Bild: Strahl der zeigenden Hand (null = zeigt gerade auf keine Fläche / auf eine Tafel) */
  aim(origin: THREE.Vector3 | null, dir: THREE.Vector3 | null, head: THREE.Vector3): void {
    this.hover = null;
    if (origin && dir) {
      const h = firstHit(this.objs, origin, dir, 60_000);
      if (h?.face) {
        const pos = (h.object as THREE.Mesh).geometry.getAttribute('position') as THREE.BufferAttribute;
        const mw = h.object.matrixWorld;
        this.va.fromBufferAttribute(pos, h.face.a).applyMatrix4(mw);
        this.vb.fromBufferAttribute(pos, h.face.b).applyMatrix4(mw);
        this.vc.fromBufferAttribute(pos, h.face.c).applyMatrix4(mw);
        // Fangradius wächst mit dem Abstand (weit weg zielt man ungenauer)
        const r = Math.max(25, h.distance * 0.02);
        this.hover = snapOnTriangle(h.point, this.va, this.vb, this.vc, r * 1.6, r);
      }
    }
    this.cursor.visible = !!this.hover;
    if (this.hover) {
      this.cursor.position.copy(this.hover.at);
      (this.cursor.material as THREE.MeshBasicMaterial).color.setHex(COLORS[this.hover.kind]);
      this.cursor.scale.setScalar((this.hover.kind === 'face' ? 0.7 : 1.2) * farScale(this.hover.at.distanceTo(head)));
    }
    const s = this.start;
    const show = !!(s && this.hover);
    this.rubber.visible = show;
    this.rubberLabel.mesh.visible = show;
    if (s && this.hover) {
      setLine(this.rubber, s, this.hover.at);
      this.rubberLabel.set(s, this.hover.at);
      placeLabel(this.rubberLabel, s, this.hover.at, head);
    }
    for (const m of this.list) {
      placeLabel(m.label, m.a, m.b, head);
      for (const d of m.dots) d.scale.setScalar(farScale(d.position.distanceTo(head)));
    }
    if (this.startDot) this.startDot.scale.setScalar(farScale(this.startDot.position.distanceTo(head)));
  }

  /** 0.500: Maß für die Anzeige vor einem – die laufende Messung, sonst die letzte; null = noch keins */
  current(): { a: THREE.Vector3; b: THREE.Vector3; live: boolean } | null {
    if (this.start && this.hover) return { a: this.start, b: this.hover.at, live: true };
    const m = this.list[this.list.length - 1];
    return m ? { a: m.a, b: m.b, live: false } : null;
  }
  /** erster Punkt gesetzt, zweiter fehlt noch */
  get started(): boolean { return !!this.start; }

  /** Pinch: ersten bzw. zweiten Punkt setzen. true = etwas getroffen */
  click(): boolean {
    if (!this.hover) return false;
    const p = this.hover.at.clone();
    if (!this.start) {
      this.start = p;
      this.startDot = makeDot(p);
      this.group.add(this.startDot);
      return true;
    }
    if (p.distanceTo(this.start) < 1) return true;
    const line = makeLine();
    setLine(line, this.start, p);
    const label = new MeasureLabel();
    label.set(this.start, p);
    const dots = [this.startDot!, makeDot(p)];
    this.group.add(line, dots[1]!, label.mesh);
    this.list.push({ a: this.start, b: p, line, dots, label });
    this.start = null;
    this.startDot = null;
    return true;
  }

  /** angefangene Messung abbrechen, sonst letzte löschen */
  undo(): void {
    if (this.start) { this.startDot?.removeFromParent(); this.start = null; this.startDot = null; return; }
    const m = this.list.pop();
    if (m) { m.line.removeFromParent(); for (const d of m.dots) d.removeFromParent(); m.label.dispose(); }
  }

  get count(): number { return this.list.length; }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.list) m.label.dispose();
    this.rubberLabel.dispose();
    this.group.traverse((x) => { const m = x as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose?.(); });
    this.list = [];
  }
}

function makeLine(): THREE.Line {
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineBasicMaterial({ color: 0xfacc15, depthTest: false }));
  l.renderOrder = 17;
  l.frustumCulled = false;
  return l;
}
function setLine(l: THREE.Line, a: THREE.Vector3, b: THREE.Vector3) {
  const p = l.geometry.getAttribute('position') as THREE.BufferAttribute;
  p.setXYZ(0, a.x, a.y, a.z); p.setXYZ(1, b.x, b.y, b.z); p.needsUpdate = true;
}
function makeDot(p: THREE.Vector3): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(14, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfacc15, depthTest: false }));
  m.renderOrder = 17;
  m.position.copy(p);
  return m;
}
/** Maß-Schild: zeigt Abstand a–b und die Anteile in X/Y/Z */
class MeasureLabel extends VrPanel {
  a = new THREE.Vector3();
  b = new THREE.Vector3();
  constructor() {
    super(460, 140, 0.6, (g, pp) => {
      const me = pp as MeasureLabel;
      g.fillStyle = 'rgba(17,24,39,0.9)';
      g.beginPath(); g.roundRect(0, 0, pp.W, pp.H, 22); g.fill();
      g.fillStyle = '#facc15'; g.fillRect(0, 0, 10, pp.H);
      if (!me.a) return; // erster Aufruf aus dem Konstruktor
      text(g, fmtMm(me.a.distanceTo(me.b)), 30, 64, 52, '#fff', true);
      const dx = Math.abs(me.b.x - me.a.x), dy = Math.abs(me.b.y - me.a.y), dz = Math.abs(me.b.z - me.a.z);
      text(g, `X ${Math.round(dx)}  Y ${Math.round(dy)}  Z ${Math.round(dz)}`, 30, 116, 30, '#cbd5e1');
    });
  }
  set(a: THREE.Vector3, b: THREE.Vector3) { this.a.copy(a); this.b.copy(b); this.redraw(); }
}
const mid = new THREE.Vector3();
/** 0.500 (Basti): weiter weg = größer, damit man das Maß auch von Weitem lesen kann (ab 1,5 m, höchstens 8×) */
export const farScale = (dist: number): number => Math.min(8, Math.max(1, dist / 1500));
function placeLabel(p: VrPanel, a: THREE.Vector3, b: THREE.Vector3, head: THREE.Vector3) {
  mid.copy(a).add(b).multiplyScalar(0.5);
  const k = farScale(mid.distanceTo(head));
  p.mesh.scale.setScalar(k);
  mid.z += 90 * k;
  faceHead(p.mesh, mid, head);
}
