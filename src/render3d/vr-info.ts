/**
 * 0.485 VR: Infotafel einer Maschine – wie die ⓘ-Karte am Bildschirm, dazu Preis, NGO/GO, Datenblätter (PDF als Bild),
 * Clips (hochgeladene Videos spielen in der Brille; Links wie YouTube nur am PC) und Aufschneiden.
 */
import * as THREE from 'three';
import { VrPanel, panelBg, text } from './vr-panel';

export interface VrMedia {
  kind: 'image' | 'video' | 'link';
  name: string;
  /** Bild-/Video-Adresse (PDF schon als Bild); null = nicht verfügbar */
  url(): Promise<string | null>;
}

export interface VrInfo {
  title: string;
  sub?: string;
  lines: string[];
  /** Preis der Position (fertig formatiert) */
  price?: string;
  /** gewählte Optionen (NGO/GO), je Zeile „Art: Text · Preis“ */
  options?: string[];
  media: VrMedia[];
}

export type CutMode = 'none' | 'long' | 'cross';

const W = 1024, S = 0.7; // Pixel, mm je Pixel → ca. 0,72 m breit (0.486: etwas kleiner, rechts oben)
const MEDIA_H = 520;

export class InfoPanel {
  readonly panel: VrPanel;
  private idx = 0;
  private img: HTMLImageElement | null = null;
  private video: HTMLVideoElement | null = null;
  private vMesh: THREE.Mesh | null = null;
  private loading = '';
  private ticket = 0;
  private mediaTop = 0;
  cut: CutMode = 'none';

  constructor(readonly uid: string, readonly info: VrInfo, private onAction: (id: string) => void) {
    const opts = info.options ?? [];
    const lines = info.lines.length + (info.price ? 1 : 0);
    const H = 40 + 70 + (info.sub ? 48 : 0) + 20 + lines * 46 + (opts.length ? 56 + Math.min(opts.length, 10) * 40 : 0)
      + (info.media.length ? 90 + MEDIA_H : 0) + 130 + 30;
    this.panel = new VrPanel(W, H, S, (g, p) => this.draw(g, p));
    if (info.media.length) void this.load();
  }

  get mesh(): THREE.Mesh { return this.panel.mesh; }

  private draw(g: CanvasRenderingContext2D, p: VrPanel) {
    const H = p.H, X = 40, info = this.info;
    panelBg(g, W, H);
    let y = 40 + 52;
    text(g, info.title, X, y, 52, '#fff', true, W - X - 140);
    p.button({ id: 'close', x: W - 110, y: 28, w: 80, h: 70, label: '✕' });
    if (info.sub) { y += 48; text(g, info.sub, X, y, 32, '#94a3b8', false, W - 2 * X); }
    y += 20;
    for (const l of info.lines) { y += 46; text(g, l, X, y, 36, '#e5e7eb', false, W - 2 * X); }
    if (info.price) { y += 46; text(g, info.price, X, y, 38, '#facc15', true, W - 2 * X); }
    const opts = info.options ?? [];
    if (opts.length) {
      y += 56;
      text(g, `Optionen (${opts.length})`, X, y, 34, '#22d3ee', true);
      for (const o of opts.slice(0, 10)) { y += 40; text(g, `• ${o}`, X + 10, y, 30, '#e5e7eb', false, W - 2 * X - 10); }
      if (opts.length > 10) text(g, `… und ${opts.length - 10} weitere`, X + 500, y, 26, '#94a3b8');
    }
    const media = info.media;
    if (media.length) {
      y += 30;
      const m = media[this.idx];
      p.button({ id: 'prev', x: X, y, w: 90, h: 64, label: '◀', off: media.length < 2 });
      p.button({ id: 'next', x: W - X - 90, y, w: 90, h: 64, label: '▶', off: media.length < 2 });
      const kind = m.kind === 'video' ? '🎬' : m.kind === 'link' ? '🔗' : '📄';
      text(g, `${kind} ${m.name}  (${this.idx + 1}/${media.length})`, X + 110, y + 44, 30, '#fff', true, W - 2 * X - 220);
      y += 80;
      this.mediaTop = y;
      g.fillStyle = '#0b1220';
      g.fillRect(X, y, W - 2 * X, MEDIA_H);
      if (m.kind === 'link') {
        text(g, 'Dieser Clip ist ein Link (z. B. YouTube) –', X + 30, y + 80, 32, '#cbd5e1');
        text(g, 'in der Brille nicht abspielbar, bitte am PC über ⓘ.', X + 30, y + 126, 32, '#cbd5e1');
      } else if (m.kind === 'image' && this.img) {
        const k = Math.min((W - 2 * X) / this.img.width, MEDIA_H / this.img.height);
        const w = this.img.width * k, h = this.img.height * k;
        g.fillStyle = '#fff';
        g.fillRect(X + (W - 2 * X - w) / 2, y, w, h);
        g.drawImage(this.img, X + (W - 2 * X - w) / 2, y, w, h);
      } else if (m.kind === 'video' && this.video) {
        // Bild kommt als eigene Fläche darüber (Video-Textur)
        p.button({ id: 'vplay', x: X, y: y + MEDIA_H - 74, w: 200, h: 64, label: this.video.paused ? '▶ Abspielen' : '⏸ Pause' });
      } else text(g, this.loading || 'wird geladen …', X + 30, y + 80, 32, '#94a3b8');
      y += MEDIA_H;
    }
    y += 30;
    text(g, 'Aufschneiden:', X, y + 44, 32, '#94a3b8');
    p.button({ id: 'cut-long', x: X + 230, y, w: 230, h: 70, label: 'längs', on: this.cut === 'long' });
    p.button({ id: 'cut-cross', x: X + 480, y, w: 230, h: 70, label: 'quer', on: this.cut === 'cross' });
    p.button({ id: 'cut-none', x: X + 730, y, w: 214, h: 70, label: 'ganz', on: this.cut === 'none' });
  }

  /** Knopf gedrückt – Tafel-eigene Knöpfe hier, der Rest geht an `onAction` */
  press(id: string): void {
    const n = this.info.media.length;
    if (id === 'prev' || id === 'next') {
      this.idx = (this.idx + (id === 'next' ? 1 : n - 1)) % n;
      void this.load();
    } else if (id === 'vplay' && this.video) {
      if (this.video.paused) void this.video.play().catch(() => undefined); else this.video.pause();
      setTimeout(() => this.panel.redraw(), 50);
    } else this.onAction(id);
    this.panel.redraw();
  }

  private async load() {
    const t = ++this.ticket;
    this.stopVideo();
    this.img = null;
    this.loading = '';
    const m = this.info.media[this.idx];
    this.panel.redraw();
    if (m.kind === 'link') return;
    const url = await m.url().catch(() => null);
    if (t !== this.ticket) return;
    if (!url) { this.loading = 'Datei konnte nicht geladen werden'; this.panel.redraw(); return; }
    if (m.kind === 'image') {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => { if (t === this.ticket) { this.img = im; this.panel.redraw(); } };
      im.onerror = () => { if (t === this.ticket) { this.loading = 'Bild konnte nicht geladen werden'; this.panel.redraw(); } };
      im.src = url;
      return;
    }
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous';
    v.playsInline = true;
    v.loop = true;
    v.muted = false;
    v.src = url;
    v.onloadedmetadata = () => {
      if (t !== this.ticket) return;
      this.video = v;
      const tex = new THREE.VideoTexture(v);
      tex.colorSpace = THREE.SRGBColorSpace;
      const maxW = (W - 80) * S, maxH = (MEDIA_H - 84) * S;
      const k = Math.min(maxW / v.videoWidth, maxH / v.videoHeight);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(v.videoWidth * k, v.videoHeight * k), new THREE.MeshBasicMaterial({ map: tex, depthTest: false }));
      mesh.renderOrder = 17;
      // Mitte des Medienfelds (oberhalb der Knopfzeile), in Tafel-Koordinaten
      const cy = this.mediaTop + (MEDIA_H - 84) / 2;
      mesh.position.set(0, (this.panel.H / 2 - cy) * S, 1);
      this.panel.mesh.add(mesh);
      this.vMesh = mesh;
      this.panel.redraw();
    };
    v.onerror = () => { if (t === this.ticket) { this.loading = 'Video konnte nicht geladen werden'; this.panel.redraw(); } };
  }

  private stopVideo() {
    if (this.video) { this.video.pause(); this.video.removeAttribute('src'); this.video.load(); this.video = null; }
    if (this.vMesh) {
      this.vMesh.removeFromParent();
      this.vMesh.geometry.dispose();
      const mt = this.vMesh.material as THREE.MeshBasicMaterial;
      mt.map?.dispose();
      mt.dispose();
      this.vMesh = null;
    }
  }

  dispose(): void {
    this.ticket++;
    this.stopVideo();
    this.panel.dispose();
  }
}
