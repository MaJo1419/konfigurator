/**
 * 0.494 (Basti): Notizen + Fotos in der VR. Im Ring 📝 einschalten, mit der rechten Hand auf eine Stelle zeigen
 * + Pinch → Tafel „Notiz“: Art wählen (Problem, Frage, Ändern, OK, Hinweis), optional sprechen (wenn die Brille
 * Spracheingabe kann) und Foto (Blick aus der Brille). Gespeicherte Notizen stehen als Fähnchen in der Anlage
 * und erscheinen am PC unter „VR-Notizen“.
 */
import * as THREE from 'three';
import { VR_NOTE_ORDER, VR_NOTE_TAGS, type VrNote, type VrNoteTag } from '@/domain/vr-notes';
import { VrPanel, fit, panelBg, text } from './vr-panel';

export interface NoteDraft { at: THREE.Vector3; tag: VrNoteTag; text: string; photo: boolean }

type SpeechCtor = new () => {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null; onerror: (() => void) | null;
  start(): void; stop(): void;
};
function speechCtor(): SpeechCtor | null {
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Tafel zum Anlegen einer Notiz – 0.501 auch zum Bearbeiten (`edit` = vorhandene Notiz) */
export class NotePanel {
  readonly panel: VrPanel;
  readonly draft: NoteDraft;
  private listening = false;
  private rec: InstanceType<SpeechCtor> | null = null;
  saving = false;
  /** Löschen braucht einen zweiten Druck */
  private confirmDel = false;

  constructor(at: THREE.Vector3, private onAction: (id: string) => void, readonly edit: VrNote | null = null) {
    // beim Bearbeiten: altes Foto bleibt, „neues Foto“ ist aus
    this.draft = edit ? { at: at.clone(), tag: edit.tag, text: edit.text ?? '', photo: false } : { at: at.clone(), tag: 'problem', text: '', photo: true };
    this.panel = new VrPanel(900, 640, 0.7, (g, p) => this.draw(g, p));
  }

  get mesh(): THREE.Mesh { return this.panel.mesh; }

  private draw(g: CanvasRenderingContext2D, p: VrPanel) {
    const W = p.W, X = 40;
    panelBg(g, W, p.H, '#0ea5e9');
    if (!this.draft) return; // erster Aufruf aus dem VrPanel-Konstruktor
    text(g, this.edit ? `📝 Notiz bearbeiten${this.edit.hidden ? ' (ausgeblendet)' : ''}` : '📝 Notiz an dieser Stelle', X, 84, 48, '#fff', true, W - 180);
    p.button({ id: 'close', x: W - 110, y: 28, w: 80, h: 70, label: '✕' });
    const bw = (W - 2 * X - 4 * 14) / 5;
    VR_NOTE_ORDER.forEach((t, i) => {
      const d = VR_NOTE_TAGS[t];
      p.button({ id: `tag-${t}`, x: X + i * (bw + 14), y: 130, w: bw, h: 110, label: `${d.icon} ${d.label}`, on: this.draft.tag === t, tone: d.color });
    });
    // Text
    g.fillStyle = '#0b1220';
    g.beginPath(); g.roundRect(X, 270, W - 2 * X, 130, 16); g.fill();
    const tx = this.draft.text || (this.listening ? 'Ich höre zu …' : speechCtor() ? 'Kein Text – 🎤 drücken und sprechen' : 'Kein Text (Spracheingabe kann diese Brille nicht)');
    g.font = '32px system-ui, sans-serif';
    const words = tx.split(' ');
    let line = '', y = 318;
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (g.measureText(t).width > W - 2 * X - 30 && line) { text(g, line, X + 18, y, 32, this.draft.text ? '#fff' : '#94a3b8'); line = w; y += 40; if (y > 395) break; } else line = t;
    }
    if (y <= 395) text(g, fit(g, line, W - 2 * X - 30), X + 18, y, 32, this.draft.text ? '#fff' : '#94a3b8');
    const sr = !!speechCtor();
    p.button({ id: 'speak', x: X, y: 425, w: 260, h: 90, label: this.listening ? '⏹ fertig' : '🎤 sprechen', on: this.listening, off: !sr, tone: '#dc2626' });
    p.button({ id: 'clear', x: X + 280, y: 425, w: 160, h: 90, label: '⌫ Text', off: !this.draft.text });
    const photoLabel = this.edit
      ? (this.draft.photo ? '📷 neues Foto' : this.edit.photo ? '📷 Foto bleibt' : '📷 ohne Foto')
      : (this.draft.photo ? '📷 mit Foto' : '📷 ohne Foto');
    p.button({ id: 'photo', x: X + 460, y: 425, w: W - 2 * X - 460, h: 90, label: photoLabel, on: this.draft.photo, tone: '#0891b2' });
    if (!this.edit) {
      p.button({ id: 'save', x: X, y: 540, w: W - 2 * X, h: 80, label: this.saving ? 'speichert …' : '✔ Notiz speichern', on: true, off: this.saving, tone: '#16a34a' });
      return;
    }
    // 0.501: bearbeiten – speichern, aus-/einblenden, löschen (zweimal drücken)
    const cw = (W - 2 * X - 2 * 14) / 3;
    p.button({ id: 'save', x: X, y: 540, w: cw, h: 80, label: this.saving ? 'speichert …' : '✔ speichern', on: true, off: this.saving, tone: '#16a34a' });
    p.button({ id: 'hide', x: X + cw + 14, y: 540, w: cw, h: 80, label: this.edit.hidden ? '👁 einblenden' : '🚫 ausblenden', off: this.saving, tone: '#ca8a04' });
    p.button({ id: 'del', x: X + 2 * (cw + 14), y: 540, w: cw, h: 80, label: this.confirmDel ? '🗑 wirklich?' : '🗑 löschen', on: this.confirmDel, off: this.saving, tone: '#dc2626' });
  }

  press(id: string) {
    if (id === 'del' && !this.confirmDel) { this.confirmDel = true; this.panel.redraw(); return; }
    if (id !== 'del') this.confirmDel = false;
    if (id.startsWith('tag-')) this.draft.tag = id.slice(4) as VrNoteTag;
    else if (id === 'photo') this.draft.photo = !this.draft.photo;
    else if (id === 'clear') this.draft.text = '';
    else if (id === 'speak') this.toggleSpeech();
    else this.onAction(id);
    this.panel.redraw();
  }

  private toggleSpeech() {
    if (this.listening) { this.rec?.stop(); return; }
    const C = speechCtor();
    if (!C) return;
    const r = new C();
    r.lang = 'de-DE';
    r.interimResults = false;
    r.continuous = false;
    r.onresult = (e) => {
      const parts: string[] = [];
      for (let i = 0; i < e.results.length; i++) parts.push(e.results[i]![0]!.transcript);
      const said = parts.join(' ').trim();
      if (said) this.draft.text = this.draft.text ? `${this.draft.text} ${said}` : said;
      this.panel.redraw();
    };
    r.onend = r.onerror = () => { this.listening = false; this.rec = null; this.panel.redraw(); };
    try { r.start(); this.listening = true; this.rec = r; } catch { this.listening = false; }
  }

  dispose() { this.rec?.stop(); this.panel.dispose(); }
}

/**
 * Fähnchen der gespeicherten Notizen. 0.501: Schild antippen (Zeigen + Pinch) = bearbeiten; ausgeblendete
 * Notizen nur im Notiz-Modus (blass), „Notizen ausblenden“ blendet alle aus (außer im Notiz-Modus).
 */
export class NotePins {
  readonly group = new THREE.Group();
  private key = '';
  /** Schilder – Knopf-Id `note:<id>` über das ganze Schild */
  boards: VrPanel[] = [];

  sync(all: VrNote[], o: { shown: boolean; editing: boolean } = { shown: true, editing: false }): void {
    const list = all.filter((n) => o.editing || (o.shown && !n.hidden));
    const key = `${o.editing}|${list.map((n) => `${n.id}:${n.tag}:${n.text ?? ''}:${n.hidden ? 1 : 0}:${n.photo ? 1 : 0}`).join('|')}`;
    if (key === this.key) return;
    this.key = key;
    this.clear();
    for (const n of list) {
      const d = VR_NOTE_TAGS[n.tag] ?? VR_NOTE_TAGS.info;
      const dim = !!n.hidden;
      const mat = () => new THREE.MeshBasicMaterial({ color: d.color, transparent: dim, opacity: dim ? 0.3 : 1 });
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 600, 8), mat());
      stick.rotation.x = Math.PI / 2;
      stick.position.set(n.at[0], n.at[1], n.at[2] + 300);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(30, 12, 8), mat());
      dot.position.set(n.at[0], n.at[1], n.at[2]);
      const b = new VrPanel(520, 110, 0.7, (g, p) => {
        g.fillStyle = 'rgba(17,24,39,0.9)';
        g.beginPath(); g.roundRect(0, 0, p.W, p.H, 20); g.fill();
        g.fillStyle = d.color; g.fillRect(0, 0, 12, p.H);
        text(g, `${dim ? '🚫 ' : ''}${d.icon} ${n.text || d.label}${n.photo ? '  📷' : ''}`, 28, 70, 40, dim ? '#94a3b8' : '#fff', true, p.W - 44);
        // ganzes Schild = ein unsichtbarer Knopf (antippen = bearbeiten)
        p.button({ id: `note:${n.id}`, x: 0, y: 0, w: p.W, h: p.H, label: '', ghost: true });
        if (p.hover) { g.strokeStyle = '#22d3ee'; g.lineWidth = 8; g.beginPath(); g.roundRect(4, 4, p.W - 8, p.H - 8, 18); g.stroke(); }
      });
      if (dim) (b.mesh.material as THREE.MeshBasicMaterial).opacity = 0.5;
      b.mesh.position.set(n.at[0], n.at[1], n.at[2] + 650);
      this.boards.push(b);
      this.group.add(stick, dot, b.mesh);
    }
  }

  /** Schilder zum Kopf drehen */
  face(head: THREE.Vector3): void {
    for (const b of this.boards) {
      const p = b.mesh.position;
      b.mesh.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(head.x - p.x, -(head.y - p.y)))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    }
  }

  private clear() {
    for (const b of this.boards) b.dispose();
    this.boards = [];
    for (const c of [...this.group.children]) {
      const m = c as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
      this.group.remove(c);
    }
  }

  dispose(): void { this.clear(); this.group.removeFromParent(); }
}

/**
 * Foto aus der Brille: die Szene einmal mit einer normalen Kamera aus Kopfposition/-richtung in ein Bild rechnen
 * (WebXR selbst lässt sich nicht abfotografieren). Ergebnis: JPEG.
 */
export async function vrSnapshot(renderer: THREE.WebGLRenderer, scene: THREE.Scene, eye: THREE.Camera, hide: THREE.Object3D[] = []): Promise<Blob | null> {
  const W = 1280, H = 960;
  const cam = new THREE.PerspectiveCamera(75, W / H, 50, 800_000);
  eye.updateMatrixWorld(true);
  eye.matrixWorld.decompose(cam.position, cam.quaternion, new THREE.Vector3());
  cam.updateMatrixWorld(true);
  const rt = new THREE.WebGLRenderTarget(W, H, { colorSpace: THREE.SRGBColorSpace, samples: 4 });
  const xrOn = renderer.xr.enabled;
  const vis = hide.map((o) => o.visible);
  hide.forEach((o) => { o.visible = false; });
  const prev = renderer.getRenderTarget();
  try {
    renderer.xr.enabled = false;
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, cam);
    const px = new Uint8Array(W * H * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    const img = g.createImageData(W, H);
    // Zeilen umdrehen (WebGL zählt von unten)
    for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    g.putImageData(img, 0, 0);
    return await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.85));
  } finally {
    renderer.setRenderTarget(prev);
    renderer.xr.enabled = xrOn;
    hide.forEach((o, i) => { o.visible = vis[i]!; });
    rt.dispose();
  }
}
