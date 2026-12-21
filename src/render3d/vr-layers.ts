/**
 * 0.502 (Basti): Positionsmanager in der VR – Bereiche, Maschinen und Ebenen (Halle, Zaun, Laufwege, Unterbau,
 * Importe, Hintergründe, Punktwolke) ein-/ausblenden oder gläsern schalten. Gilt nur in der Brille (der Stand am
 * PC bleibt, wie er ist); Startzustand = wie am PC.
 */
import * as THREE from 'three';
import { VrPanel, fit, panelBg, text } from './vr-panel';

export interface VrPosArea { id: string; name: string; color: string }
export interface VrPosItem { uid: string; /** „010 · AR1 Abrichte“ */ label: string; area?: string }
export interface VrPosData { areas: VrPosArea[]; items: VrPosItem[] }

/** Ebenen der Anlage (Schlüssel wie in plant-scene → layers) */
export const VR_LAYER_NAMES: Record<string, string> = {
  hall: '🏭 Halle',
  fence: '🚧 Sicherheitszaun',
  walk: '🪜 Laufwege / Übergänge',
  sub: '🧱 Fundament / Unterbau',
  imp: '📦 Importe (IFC/STEP)',
  mir: '🪞 Spiegelung',
  bg: '🗺 Hintergründe (DWG)',
  cloud: '☁ Punktwolke',
};
const LAYER_ORDER = ['hall', 'fence', 'walk', 'sub', 'imp', 'mir', 'bg', 'cloud'];

const GLASS = 0.22;

/** Material gläsern bzw. zurück (Original merkt sich das Material selbst) */
export function glassMaterial(m: THREE.Material, on: boolean): void {
  const orig = m.userData.vrGlass as { t: boolean; o: number; d: boolean } | undefined;
  if (on && !orig) {
    m.userData.vrGlass = { t: m.transparent, o: m.opacity, d: m.depthWrite };
    m.transparent = true;
    m.opacity = Math.min(m.opacity, GLASS);
    m.depthWrite = false;
    m.needsUpdate = true;
  } else if (!on && orig) {
    m.transparent = orig.t; m.opacity = orig.o; m.depthWrite = orig.d;
    delete m.userData.vrGlass;
    m.needsUpdate = true;
  }
}

function eachMat(o: THREE.Object3D, fn: (m: THREE.Material) => void) {
  const mm = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  if (!mm) return;
  for (const m of Array.isArray(mm) ? mm : [mm]) fn(m);
}

/** Sichtbarkeit + gläsern je Maschine (uid) und je Ebene (`L:<key>`) */
export class VrVisibility {
  readonly hidden = new Set<string>();
  readonly glass = new Set<string>();

  constructor(
    private owners: Map<string, THREE.Object3D[]>,
    private layers: Map<string, THREE.Object3D[]>,
    start: { hidden?: string[]; glass?: string[] } = {},
  ) {
    for (const u of start.hidden ?? []) this.hidden.add(u);
    for (const u of start.glass ?? []) this.glass.add(u);
    for (const u of new Set([...this.hidden, ...this.glass])) this.apply(u);
  }

  /** Objekte zu Maschine bzw. Ebene */
  objs(key: string): THREE.Object3D[] {
    return key.startsWith('L:') ? this.layers.get(key.slice(2)) ?? [] : this.owners.get(key) ?? [];
  }
  has(key: string): boolean { return this.objs(key).length > 0; }
  shown(key: string): boolean { return !this.hidden.has(key); }

  setHidden(keys: string[], on: boolean): void {
    for (const k of keys) { if (on) this.hidden.add(k); else this.hidden.delete(k); this.apply(k); }
  }
  setGlass(keys: string[], on: boolean): void {
    for (const k of keys) { if (on) this.glass.add(k); else this.glass.delete(k); this.apply(k); }
  }
  /** alles sichtbar, nichts gläsern */
  reset(): void {
    const keys = [...this.hidden, ...this.glass];
    this.hidden.clear();
    this.glass.clear();
    for (const k of keys) this.apply(k);
  }

  private apply(key: string) {
    const show = !this.hidden.has(key), gl = this.glass.has(key);
    for (const o of this.objs(key)) {
      o.visible = show;
      eachMat(o, (m) => glassMaterial(m, gl));
      if (gl) o.renderOrder = Math.max(o.renderOrder, 2);
    }
  }
}

type Row =
  | { kind: 'head'; text: string }
  | { kind: 'area'; area: VrPosArea | null; uids: string[]; open: boolean }
  | { kind: 'item'; item: VrPosItem }
  | { kind: 'layer'; key: string };

const ROW = 92, TOP = 150, ROWS = 11;

/** Tafel „Positionen“: Bereiche (aufklappbar) mit Maschinen, darunter die Ebenen */
export class PositionsPanel {
  readonly panel: VrPanel;
  private open = new Set<string>();
  private page = 0;
  private rows: Row[] = [];

  constructor(private data: () => VrPosData, private vis: VrVisibility, private layerKeys: () => string[], private onClose: () => void) {
    this.panel = new VrPanel(1000, TOP + ROWS * ROW + 130, 0.55, (g, p) => this.draw(g, p));
  }

  get mesh(): THREE.Mesh { return this.panel.mesh; }

  private build(): Row[] {
    const d = this.data();
    const out: Row[] = [];
    const known = new Set(d.areas.map((a) => a.id));
    const groups: { area: VrPosArea | null; items: VrPosItem[] }[] = d.areas.map((a) => ({ area: a, items: d.items.filter((i) => i.area === a.id) }));
    const loose = d.items.filter((i) => !i.area || !known.has(i.area));
    if (loose.length) groups.push({ area: null, items: loose });
    const withItems = groups.map((g) => ({ ...g, items: g.items.filter((i) => this.vis.has(i.uid)) })).filter((g) => g.items.length);
    if (withItems.length) out.push({ kind: 'head', text: 'Bereiche und Maschinen' });
    for (const g of withItems) {
      const id = g.area?.id ?? '__none';
      // nur ein Bereich ohne Namen → gleich aufgeklappt
      const open = this.open.has(id) || (withItems.length === 1 && !this.open.has(`-${id}`));
      out.push({ kind: 'area', area: g.area, uids: g.items.map((i) => i.uid), open });
      if (open) for (const it of g.items) out.push({ kind: 'item', item: it });
    }
    const lk = this.layerKeys();
    if (lk.length) {
      out.push({ kind: 'head', text: 'Anlage und Umgebung' });
      for (const k of LAYER_ORDER) if (lk.includes(k)) out.push({ kind: 'layer', key: k });
    }
    return out;
  }

  private draw(g: CanvasRenderingContext2D, p: VrPanel) {
    if (!this.vis) return; // erster Aufruf aus dem VrPanel-Konstruktor
    const W = p.W, X = 30;
    panelBg(g, W, p.H, '#64748b');
    text(g, '📋 Positionen', X, 80, 50, '#fff', true, W - 520);
    p.button({ id: 'reset', x: W - 470, y: 26, w: 330, h: 80, label: '↺ alles normal' });
    p.button({ id: 'close', x: W - 120, y: 26, w: 90, h: 80, label: '✕' });
    this.rows = this.build();
    const pages = Math.max(1, Math.ceil(this.rows.length / ROWS));
    this.page = Math.min(this.page, pages - 1);
    const slice = this.rows.slice(this.page * ROWS, (this.page + 1) * ROWS);
    slice.forEach((r, i) => {
      const y = TOP + i * ROW;
      const ri = this.page * ROWS + i;
      if (r.kind === 'head') { text(g, r.text, X, y + 58, 32, '#94a3b8', true, W - 2 * X); return; }
      const keys = this.keysOf(r);
      const allHidden = keys.every((k) => this.vis.hidden.has(k));
      const someHidden = keys.some((k) => this.vis.hidden.has(k));
      const allGlass = keys.every((k) => this.vis.glass.has(k));
      const someGlass = keys.some((k) => this.vis.glass.has(k));
      const indent = r.kind === 'item' ? 50 : 0;
      let label = '';
      if (r.kind === 'area') {
        g.fillStyle = r.area?.color ?? '#64748b';
        g.beginPath(); g.roundRect(X, y + 20, 14, ROW - 40, 6); g.fill();
        label = `${r.open ? '▾' : '▸'} ${r.area?.name ?? 'ohne Bereich'} (${r.uids.length})`;
        p.button({ id: `open:${ri}`, x: X + 24, y: y + 8, w: W - 2 * X - 24 - 260, h: ROW - 16, label: '', ghost: true });
      } else if (r.kind === 'item') label = r.item.label;
      else label = VR_LAYER_NAMES[r.key] ?? r.key;
      g.font = `${r.kind === 'area' ? 'bold ' : ''}34px system-ui, sans-serif`;
      g.fillStyle = allHidden ? '#64748b' : '#e5e7eb';
      g.fillText(fit(g, label, W - 2 * X - 24 - indent - 270), X + 24 + indent, y + 58);
      p.button({ id: `eye:${ri}`, x: W - X - 250, y: y + 8, w: 120, h: ROW - 16, label: allHidden ? '🚫' : someHidden ? '◐' : '👁', on: !allHidden, tone: '#0891b2' });
      p.button({ id: `glass:${ri}`, x: W - X - 120, y: y + 8, w: 120, h: ROW - 16, label: allGlass ? '◇' : someGlass ? '◈' : '◆', on: someGlass, tone: '#7c3aed', off: allHidden });
    });
    const yb = TOP + ROWS * ROW + 20;
    text(g, '👁 = ein/aus   ◇ = gläsern', X, yb + 60, 28, '#94a3b8', false, W - 420);
    if (pages > 1) {
      p.button({ id: 'up', x: W - X - 370, y: yb, w: 120, h: 90, label: '▲', off: this.page === 0 });
      text(g, `${this.page + 1}/${pages}`, W - X - 236, yb + 58, 30, '#cbd5e1', true, 100);
      p.button({ id: 'down', x: W - X - 120, y: yb, w: 120, h: 90, label: '▼', off: this.page >= pages - 1 });
    }
  }

  private keysOf(r: Row): string[] {
    if (r.kind === 'area') return r.uids;
    if (r.kind === 'item') return [r.item.uid];
    if (r.kind === 'layer') return [`L:${r.key}`];
    return [];
  }

  press(id: string): void {
    if (id === 'close') { this.onClose(); return; }
    if (id === 'reset') this.vis.reset();
    else if (id === 'up') this.page = Math.max(0, this.page - 1);
    else if (id === 'down') this.page++;
    else {
      const [what, n] = id.split(':');
      const r = this.rows[Number(n)];
      if (r) {
        const keys = this.keysOf(r);
        if (what === 'open' && r.kind === 'area') {
          const k = r.area?.id ?? '__none';
          if (r.open) { this.open.delete(k); this.open.add(`-${k}`); } else { this.open.add(k); this.open.delete(`-${k}`); }
        } else if (what === 'eye') this.vis.setHidden(keys, !keys.every((k) => this.vis.hidden.has(k)));
        else if (what === 'glass') this.vis.setGlass(keys, !keys.some((k) => this.vis.glass.has(k)));
      }
    }
    this.panel.redraw();
  }

  dispose(): void { this.panel.dispose(); }
}
