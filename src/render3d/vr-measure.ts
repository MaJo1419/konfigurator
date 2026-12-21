/**
 * 0.490 (Basti): Messen in der VR. Im Radialmenü 📏 einschalten, dann auf zwei Punkte zeigen + Pinch.
 * Der Punkt rastet auf Ecken und Kanten ein (gelb = Ecke, türkis = Kante, weiß = Fläche).
 * Angezeigt wird das Maß in mm, darunter ΔX / ΔY / ΔZ. Seit 0.501 bleiben Maße gespeichert in der Anlage.
 */
import * as THREE from 'three';
import { firstHit } from './vr-target';
import { VrPanel, faceHead, text } from './vr-panel';
import { newVrId, type VrMeasureRec } from '@/domain/vr-measures';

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

interface Measurement { rec: VrMeasureRec; a: THREE.Vector3; b: THREE.Vector3; line: THREE.Line; dots: THREE.Mesh[]; label: MeasureLabel }

const v3 = (p: [number, number, number]) => new THREE.Vector3(p[0], p[1], p[2]);
const arr = (v: THREE.Vector3): [number, number, number] => [Math.round(v.x), Math.round(v.y), Math.round(v.z)];
const keyOf = (l: VrMeasureRec[]) => l.map((m) => `${m.id}:${m.hidden ? 1 : 0}`).join('|');

/**
 * 0.501 (Basti): Maße bleiben stehen (gespeichert), auch wenn Messen aus ist. Beim Messen: auf ein Maß-Schild
 * zeigen + Pinch = auswählen → ausblenden/einblenden/löschen. Ausgeblendete sieht man nur beim Messen (blass).
 */
export class VrMeasure {
  readonly group = new THREE.Group();
  private cursor: THREE.Mesh;
  private rubber: THREE.Line;
  private rubberLabel: MeasureLabel;
  private start: THREE.Vector3 | null = null;
  private startDot: THREE.Mesh | null = null;
  private list: Measurement[] = [];
  private hover: { at: THREE.Vector3; kind: SnapKind } | null = null;
  private hoverLabel: Measurement | null = null;
  private sel: Measurement | null = null;
  private key = '';
  private _active = false;
  private _showAll = true;
  private readonly va = new THREE.Vector3();
  private readonly vb = new THREE.Vector3();
  private readonly vc = new THREE.Vector3();

  /** `onChange` = Liste speichern (fehlt = nur für diese Sitzung) */
  constructor(private objs: THREE.Object3D[], saved: VrMeasureRec[] = [], private onChange?: (list: VrMeasureRec[]) => void) {
    this.cursor = new THREE.Mesh(new THREE.SphereGeometry(18, 16, 10), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
    this.cursor.renderOrder = 18;
    this.cursor.visible = false;
    this.rubber = makeLine();
    this.rubber.visible = false;
    this.rubberLabel = new MeasureLabel();
    this.rubberLabel.mesh.visible = false;
    this.group.add(this.cursor, this.rubber, this.rubberLabel.mesh);
    this.sync(saved);
  }

  /** gespeicherte Liste übernehmen (z. B. am PC gelöscht) – nur wenn sie sich geändert hat */
  sync(list: VrMeasureRec[]): void {
    const k = keyOf(list);
    if (k === this.key) return;
    this.key = k;
    const selId = this.sel?.rec.id;
    for (const m of this.list) this.drop(m);
    this.list = [];
    this.sel = null;
    this.hoverLabel = null;
    for (const r of list) this.add({ ...r }, false);
    this.sel = this.list.find((m) => m.rec.id === selId) ?? null;
    this.refresh();
  }

  /** Messmodus (Zielkreuz, Pinch setzt Punkte, Schilder auswählbar) */
  get active(): boolean { return this._active; }
  set active(on: boolean) {
    this._active = on;
    if (!on) {
      if (this.start) { this.startDot?.removeFromParent(); this.start = null; this.startDot = null; }
      this.sel = null;
      this.hover = null;
      this.hoverLabel = null;
      this.cursor.visible = false;
      this.rubber.visible = false;
      this.rubberLabel.mesh.visible = false;
    }
    this.refresh();
  }
  /** alle Maße zeigen (Schalter im Ring); einzeln ausgeblendete bleiben aus */
  get showAll(): boolean { return this._showAll; }
  set showAll(on: boolean) { this._showAll = on; this.refresh(); }

  /** je Bild: Strahl der zeigenden Hand (null = zeigt gerade auf keine Fläche / auf eine Tafel) */
  aim(origin: THREE.Vector3 | null, dir: THREE.Vector3 | null, head: THREE.Vector3): void {
    this.hover = null;
    const prevHL = this.hoverLabel;
    this.hoverLabel = null;
    if (this._active && origin && dir) {
      const h = firstHit(this.objs, origin, dir, 60_000);
      // Schild eines Maßes getroffen (und näher als die Fläche dahinter)? → auswählen statt messen
      if (!this.start) {
        let best = Infinity;
        for (const m of this.list) {
          if (!m.label.mesh.visible) continue;
          const lh = m.label.hit(origin, dir);
          if (lh && lh.dist < best && (!h || lh.dist < h.distance + 50)) { best = lh.dist; this.hoverLabel = m; }
        }
      }
      if (!this.hoverLabel && h?.face) {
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
    if (prevHL !== this.hoverLabel) { prevHL?.label.mark(prevHL === this.sel ? 'sel' : null); this.hoverLabel?.label.mark(this.hoverLabel === this.sel ? 'sel' : 'hover'); }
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
      if (!m.line.visible) continue;
      placeLabel(m.label, m.a, m.b, head);
      for (const d of m.dots) d.scale.setScalar(farScale(d.position.distanceTo(head)));
    }
    if (this.startDot) this.startDot.scale.setScalar(farScale(this.startDot.position.distanceTo(head)));
  }

  /** Maß für die Anzeige vor einem – ausgewähltes, laufende Messung, sonst das letzte; null = noch keins */
  current(): { a: THREE.Vector3; b: THREE.Vector3; live: boolean } | null {
    if (this.sel) return { a: this.sel.a, b: this.sel.b, live: false };
    if (this.start && this.hover) return { a: this.start, b: this.hover.at, live: true };
    const m = this.list[this.list.length - 1];
    return m ? { a: m.a, b: m.b, live: false } : null;
  }
  /** erster Punkt gesetzt, zweiter fehlt noch */
  get started(): boolean { return !!this.start; }

  /** ausgewähltes Maß: Nummer (1…) und ob ausgeblendet; null = keins */
  get selected(): { no: number; hidden: boolean } | null {
    return this.sel ? { no: this.list.indexOf(this.sel) + 1, hidden: !!this.sel.rec.hidden } : null;
  }
  deselect(): void { if (this.sel) { const m = this.sel; this.sel = null; m.label.mark(null); } }
  toggleHidden(): void {
    if (!this.sel) return;
    this.sel.rec.hidden = !this.sel.rec.hidden || undefined;
    this.refresh();
    this.save();
  }
  deleteSelected(): void {
    const m = this.sel;
    if (!m) return;
    this.sel = null;
    this.drop(m);
    this.list = this.list.filter((x) => x !== m);
    this.save();
  }

  /** Pinch: Schild auswählen bzw. ersten/zweiten Punkt setzen. true = etwas getroffen */
  click(): boolean {
    if (this.hoverLabel) {
      const was = this.sel;
      this.sel = was === this.hoverLabel ? null : this.hoverLabel;
      was?.label.mark(null);
      this.sel?.label.mark('sel');
      return true;
    }
    if (!this.hover) return false;
    this.deselect();
    const p = this.hover.at.clone();
    if (!this.start) {
      this.start = p;
      this.startDot = makeDot(p);
      this.group.add(this.startDot);
      return true;
    }
    if (p.distanceTo(this.start) < 1) return true;
    this.startDot?.removeFromParent();
    this.add({ id: newVrId('m'), a: arr(this.start), b: arr(p), createdAt: Date.now() }, true);
    this.start = null;
    this.startDot = null;
    this.save();
    return true;
  }

  /** angefangene Messung abbrechen, sonst ausgewähltes bzw. letztes löschen */
  undo(): void {
    if (this.start) { this.startDot?.removeFromParent(); this.start = null; this.startDot = null; return; }
    if (this.sel) { this.deleteSelected(); return; }
    const m = this.list.pop();
    if (m) { this.drop(m); this.save(); }
  }

  get count(): number { return this.list.length; }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.list) m.label.dispose();
    this.rubberLabel.dispose();
    this.group.traverse((x) => { const m = x as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose?.(); });
    this.list = [];
  }

  private add(rec: VrMeasureRec, fresh: boolean) {
    const a = v3(rec.a), b = v3(rec.b);
    const line = makeLine();
    setLine(line, a, b);
    const label = new MeasureLabel();
    label.set(a, b);
    const dots = [makeDot(a), makeDot(b)];
    this.group.add(line, ...dots, label.mesh);
    const m: Measurement = { rec, a, b, line, dots, label };
    this.list.push(m);
    if (fresh) this.refresh();
  }
  private drop(m: Measurement) {
    m.line.removeFromParent(); m.line.geometry.dispose(); (m.line.material as THREE.Material).dispose();
    for (const d of m.dots) { d.removeFromParent(); d.geometry.dispose(); (d.material as THREE.Material).dispose(); }
    m.label.dispose();
    if (this.hoverLabel === m) this.hoverLabel = null;
  }
  /** sichtbar: beim Messen alle (ausgeblendete blass), sonst nur wenn „Maße zeigen“ an und nicht ausgeblendet */
  private refresh() {
    for (const m of this.list) {
      const show = this._active || (this._showAll && !m.rec.hidden);
      const dim = !!m.rec.hidden;
      m.line.visible = show; m.label.mesh.visible = show;
      for (const d of m.dots) d.visible = show;
      (m.line.material as THREE.LineBasicMaterial).opacity = dim ? 0.3 : 1;
      (m.line.material as THREE.LineBasicMaterial).transparent = dim;
      for (const d of m.dots) { const mt = d.material as THREE.MeshBasicMaterial; mt.opacity = dim ? 0.3 : 1; mt.transparent = dim; }
      (m.label.mesh.material as THREE.MeshBasicMaterial).opacity = dim ? 0.45 : 1;
      if (m.label.dim !== dim) { m.label.dim = dim; m.label.redraw(); }
    }
  }
  private save() {
    this.key = keyOf(this.list.map((m) => m.rec));
    this.onChange?.(this.list.map((m) => { const { hidden, ...r } = m.rec; return hidden ? { ...r, hidden: true } : r; }));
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
  dim = false;
  state: 'sel' | 'hover' | null = null;
  constructor() {
    super(460, 140, 0.6, (g, pp) => {
      const me = pp as MeasureLabel;
      g.fillStyle = 'rgba(17,24,39,0.9)';
      g.beginPath(); g.roundRect(0, 0, pp.W, pp.H, 22); g.fill();
      if (!me.a) return; // erster Aufruf aus dem Konstruktor
      g.fillStyle = me.dim ? '#64748b' : '#facc15'; g.fillRect(0, 0, 10, pp.H);
      if (me.state) { g.strokeStyle = me.state === 'sel' ? '#22d3ee' : '#ffffff'; g.lineWidth = me.state === 'sel' ? 10 : 5; g.beginPath(); g.roundRect(4, 4, pp.W - 8, pp.H - 8, 20); g.stroke(); }
      text(g, `${me.dim ? '🚫 ' : ''}${fmtMm(me.a.distanceTo(me.b))}`, 30, 64, 52, me.dim ? '#94a3b8' : '#fff', true);
      const dx = Math.abs(me.b.x - me.a.x), dy = Math.abs(me.b.y - me.a.y), dz = Math.abs(me.b.z - me.a.z);
      text(g, `X ${Math.round(dx)}  Y ${Math.round(dy)}  Z ${Math.round(dz)}`, 30, 116, 30, '#cbd5e1');
    });
  }
  set(a: THREE.Vector3, b: THREE.Vector3) { this.a.copy(a); this.b.copy(b); this.redraw(); }
  mark(s: 'sel' | 'hover' | null) { if (this.state !== s) { this.state = s; this.redraw(); } }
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
