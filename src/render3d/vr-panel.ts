/**
 * 0.485 VR: Tafel mit Knöpfen (Leinwand als Textur). In WebXR gibt es kein HTML – Tafeln werden gezeichnet,
 * Knöpfe per Strahl getroffen (Zeigen + Pinch bzw. Abzug). Maße in mm (Anlagen-Koordinaten).
 */
import * as THREE from 'three';

export interface PanelButton {
  id: string;
  x: number; y: number; w: number; h: number;
  label: string;
  on?: boolean;
  off?: boolean;
  /** Farbe des Knopfs */
  tone?: string;
  /** 0.489: runder Knopf (Radialmenü) – Symbol groß, Name darunter klein */
  round?: boolean;
  /** 0.489: kleiner Name unter dem Symbol (nur bei round) */
  sub?: string;
  /** 0.501: unsichtbar (nur Trefferfläche, z. B. ganzes Notiz-Schild) */
  ghost?: boolean;
}

export type PanelDraw = (g: CanvasRenderingContext2D, p: VrPanel) => void;

const _inv = new THREE.Matrix4();
const _ray = new THREE.Ray();
const _plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const _hit = new THREE.Vector3();

export class VrPanel {
  readonly mesh: THREE.Mesh;
  readonly canvas: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
  readonly tex: THREE.CanvasTexture;
  buttons: PanelButton[] = [];
  hover: string | null = null;

  /** `W`×`H` Pixel, `mmPerPx` = Größe in der Brille */
  constructor(readonly W: number, readonly H: number, readonly mmPerPx: number, private draw: PanelDraw) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.g = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(W * mmPerPx, H * mmPerPx),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, side: THREE.DoubleSide }));
    this.mesh.renderOrder = 16;
    this.redraw();
  }

  redraw(): void {
    this.buttons = [];
    this.g.clearRect(0, 0, this.W, this.H);
    this.draw(this.g, this);
    for (const b of this.buttons) if (!b.ghost) drawButton(this.g, b, b.id === this.hover);
    this.tex.needsUpdate = true;
  }

  /** Knopf anmelden (wird nach dem Zeichnen der Tafel darübergelegt) */
  button(b: PanelButton): void { this.buttons.push(b); }

  /** Strahl (Welt, mm) trifft die Tafel? → Abstand und Knopf darunter */
  hit(origin: THREE.Vector3, dir: THREE.Vector3): { dist: number; id: string | null } | null {
    if (!this.mesh.visible || !this.mesh.parent) return null;
    this.mesh.updateMatrixWorld();
    _inv.copy(this.mesh.matrixWorld).invert();
    _ray.set(origin, dir).applyMatrix4(_inv);
    if (!_ray.intersectPlane(_plane, _hit)) return null;
    const s = this.mmPerPx;
    const px = _hit.x / s + this.W / 2, py = this.H / 2 - _hit.y / s;
    if (px < 0 || py < 0 || px > this.W || py > this.H) return null;
    const wp = _hit.clone().applyMatrix4(this.mesh.matrixWorld);
    const id = this.buttons.find((b) => !b.off && px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h)?.id ?? null;
    return { dist: wp.distanceTo(origin), id };
  }

  /**
   * 0.503: Fingerspitze `p` (Welt, mm) an der Tafel? `depth` = Abstand vor der Tafel (mm, + = zum Betrachter hin,
   * − = durchgedrückt), `id` = Knopf darunter. null = nicht über der Tafel.
   */
  touch(p: THREE.Vector3): { depth: number; id: string | null } | null {
    if (!this.mesh.visible || !this.mesh.parent) return null;
    this.mesh.updateMatrixWorld();
    _inv.copy(this.mesh.matrixWorld).invert();
    _hit.copy(p).applyMatrix4(_inv);
    const s = this.mmPerPx;
    const px = _hit.x / s + this.W / 2, py = this.H / 2 - _hit.y / s;
    if (px < 0 || py < 0 || px > this.W || py > this.H) return null;
    const id = this.buttons.find((b) => !b.off && px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h)?.id ?? null;
    return { depth: _hit.z, id };
  }

  setHover(id: string | null): void {
    if (id === this.hover) return;
    this.hover = id;
    this.redraw();
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.tex.dispose();
  }
}

/** Tafel so hinstellen, dass sie zum Kopf schaut (aufrecht, Z oben) */
export function faceHead(obj: THREE.Object3D, at: THREE.Vector3, head: THREE.Vector3): void {
  obj.position.copy(at);
  const dx = head.x - at.x, dy = head.y - at.y;
  // Ebene XY → aufrecht (XZ), Vorderseite schaut nach −Y, dann um Z zum Kopf drehen
  obj.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(dx, -dy))
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
}

export function panelBg(g: CanvasRenderingContext2D, W: number, H: number, accent = '#22d3ee'): void {
  g.fillStyle = 'rgba(17,24,39,0.93)';
  g.beginPath(); g.roundRect(0, 0, W, H, 28); g.fill();
  g.fillStyle = accent;
  g.fillRect(0, 0, 12, H);
}

export function text(g: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, color = '#e5e7eb', bold = false, maxW = 10000): void {
  g.font = `${bold ? 'bold ' : ''}${size}px system-ui, sans-serif`;
  g.fillStyle = color;
  g.fillText(fit(g, t, maxW), x, y);
}

export function fit(g: CanvasRenderingContext2D, t: string, w: number): string {
  if (g.measureText(t).width <= w) return t;
  let s = t;
  while (s.length > 1 && g.measureText(`${s}…`).width > w) s = s.slice(0, -1);
  return `${s}…`;
}

function drawButton(g: CanvasRenderingContext2D, b: PanelButton, hover: boolean): void {
  if (b.round) { drawRound(g, b, hover); return; }
  g.save();
  g.globalAlpha = b.off ? 0.35 : 1;
  g.fillStyle = b.on ? (b.tone ?? '#0891b2') : hover ? '#334155' : '#1f2937';
  g.strokeStyle = hover && !b.off ? '#22d3ee' : '#475569';
  g.lineWidth = hover ? 5 : 2;
  g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 16); g.fill(); g.stroke();
  g.fillStyle = '#fff';
  const size = Math.min(40, Math.round(b.h * 0.42));
  g.font = `bold ${size}px system-ui, sans-serif`;
  const t = fit(g, b.label, b.w - 20);
  g.fillText(t, b.x + (b.w - g.measureText(t).width) / 2, b.y + b.h / 2 + size * 0.36);
  g.restore();
}

/** 0.489: runder Knopf mit Schatten-Ring (Radialmenü in VR) */
function drawRound(g: CanvasRenderingContext2D, b: PanelButton, hover: boolean): void {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, r = Math.min(b.w, b.h) / 2 - 4;
  g.save();
  g.globalAlpha = b.off ? 0.35 : 1;
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath(); g.arc(cx, cy + 6, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = b.on ? (b.tone ?? '#0891b2') : hover ? '#334155' : '#1f2937';
  g.strokeStyle = hover && !b.off ? (b.tone ?? '#22d3ee') : '#475569';
  g.lineWidth = hover ? 8 : 3;
  g.beginPath(); g.arc(cx, cy, hover ? r : r - 6, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = '#fff';
  const size = Math.round(r * (b.sub ? 0.7 : 0.85));
  g.font = `bold ${size}px system-ui, sans-serif`;
  const t = fit(g, b.label, 2 * r - 16);
  g.fillText(t, cx - g.measureText(t).width / 2, cy + (b.sub ? 0 : size * 0.36));
  if (b.sub) {
    const s2 = Math.round(r * 0.3);
    g.font = `${s2}px system-ui, sans-serif`;
    g.fillStyle = '#cbd5e1';
    const u = fit(g, b.sub, 2 * r - 20);
    g.fillText(u, cx - g.measureText(u).width / 2, cy + r * 0.55);
  }
  g.restore();
}
