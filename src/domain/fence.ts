/**
 * 0.280 (Basti): Sicherheitszaun. Man zeichnet im 3D einen Zaunverlauf (Linienzug), der Zaun wird Element für Element
 * daraufgesetzt. Türen und Hydraulikelement zieht man danach in ein Feld (ersetzt es), die übrigen Felder ordnen sich neu.
 *
 * Aufbau (Basti, 2026-11-24):
 *  - Jedes Element (Zaun, Tür, Hydraulik) hat EINEN Pfosten 50 × 50 mm, 2000 mm hoch, mit Grundplatte 200 × 200 mm.
 *  - Zaunelement Standard und Hydraulikelement: 2000 mm Pfostenmitte bis Pfostenmitte.
 *  - Feld dazwischen: Gitter 1600 mm hoch, 200 mm über dem Boden, Maschenweite 80 × 80 (Hydraulik: 25-mm-Platte).
 *  - Passfeld: genauso aufgebaut, Breite passt sich an; je gerader Strecke am Anfang oder Ende; kostet wie ein Standardelement.
 *  - Türen 1000/1200, Anschlag links/rechts: gleicher Aufbau + Sturz oben, Durchgangshöhe 2000 mm; Schwenkbereich sichtbar.
 *  - 0.281 Portal: wie ein Zaunelement, aber das Gitter ist nur 600 mm hoch und beginnt 1200 mm über dem Boden
 *    (darunter frei zum Durchfahren); Länge Pfostenmitte–Pfostenmitte frei, wird wie eine Tür ins Feld gezogen.
 *  - 0.281 Schiebetür links/rechts: Pfosten + Sturz wie die Tür, Breite 1000 oder 1200 (Basti); der Flügel läuft außen vor dem Zaun
 *    und schiebt (von innen gesehen) nach links bzw. rechts vor das Nachbarfeld – Schiebeweg am Boden sichtbar.
 *  - Verschiebt man die ganze Anlage (erstes Element), wandert der Zaun mit; einzelne Maschinen verschieben ihn nicht.
 *
 * Reine Rechenregeln, keine Grafik. Welt in mm, Z oben, Y = Förderrichtung.
 */
import type { Asset, AssetFence, Placement } from './catalog';

export type FencePt = [number, number];
/** gespeicherter Punkt (Firestore kann keine Listen in Listen) */
export interface FenceXY { x: number; y: number }
export const xy = (p: FenceXY): FencePt => [p.x, p.y];

/** eingesetztes Feld: Tür oder Hydraulikelement */
export interface FenceInsert {
  id: string;
  /** Strecke (0 = vom ersten zum zweiten Eckpunkt) */
  seg: number;
  /** so viele Standardfelder stehen auf dieser Strecke davor */
  slot: number;
  kind: 'door' | 'hyd' | 'portal' | 'slide';
  /** Pfostenmitte bis Pfostenmitte (Tür 1000/1200, Hydraulik 2000, Portal frei) */
  width: number;
  /** Tür: Anschlag (DIN: gesehen von der Seite, zu der die Tür aufgeht). Schiebetür: schiebt nach links/rechts (von innen gesehen) */
  hinge?: 'L' | 'R';
  /** Tür: geht nach innen (zur Anlage) oder nach außen auf. Schiebetür (0.285): Flügel innen oder außen (fehlt = außen) */
  swing?: 'in' | 'out';
  /** 0.429 (Basti): eigene Farbe dieser Tür/Hydraulik/… (Standard-Farbtabelle); fehlt = Farbe von Feld/Strecke/Zaun */
  color?: string;
}

export interface Fence {
  id: string;
  /** Eckpunkte in mm (Anlagen-Koordinaten zum Zeitpunkt von `anchor`) */
  pts: FenceXY[];
  /** geschlossen: letzter Punkt läuft zurück zum ersten */
  closed?: boolean;
  /** Standardbreite Pfostenmitte–Pfostenmitte (fehlt = 2000) */
  width?: number;
  /** Strecken, bei denen das Passfeld am Anfang sitzt (sonst am Ende) */
  passStart?: number[];
  inserts?: FenceInsert[];
  /** Kurzzeichen von Hand (fehlt = SZ1, SZ2 …) */
  tag?: string;
  /** Positionsnummer von Hand (fehlt = nach den Maschinen) */
  pos?: string;
  /** 0.290 (Basti): in der Positionsliste in diesen Bereich einsortiert (id aus Project.areas; fehlt = Block „Sicherheitszaun“ unten) */
  area?: string;
  glass?: boolean;
  off?: boolean;
  /** 0.429 (Basti): Farbe des ganzen Zauns (Pfosten, Rahmen, Gitter); fehlt = normales Grau */
  color?: string;
  /** 0.429: Farbe je Strecke (Schlüssel = Streckennummer) – geht vor der Zaunfarbe */
  segColors?: Record<string, string>;
  /** 0.429: Farbe je Feld (Schlüssel = {@link FenceField.key}) – geht vor Strecke und Zaun */
  fieldColors?: Record<string, string>;
  /** erstes Element der Anlage und seine Lage beim letzten Ändern – verschiebt man es, wandert der Zaun mit */
  anchor?: { uid: string; place: Placement };
}

export const FENCE = {
  post: 50,
  postH: 2000,
  plate: 200,
  plateT: 10,
  /** Gitter/Platte: Unterkante und Höhe */
  gridZ: 200,
  gridH: 1600,
  mesh: 80,
  hydT: 25,
  /** Portal: Gitter 600 hoch ab 1200 (darunter frei), Länge frei, ohne Angabe 2000 */
  portalZ: 1200,
  portalH: 600,
  portalMin: 300,
  /** Schiebetür: Flügel läuft so weit vor der Zaunlinie (außen) */
  slideOff: 70,
  /** Sturz über der Tür (Durchgang darunter = postH) */
  lintel: 50,
  stdWidth: 2000,
  /** kleiner darf ein Passfeld nicht werden – sonst teilen sich zwei Passfelder den Rest */
  minPass: 200,
  /** Fang beim Zeichnen (Eckpunkte), mm */
  snap: 250,
  /** kürzeste Strecke beim Zeichnen */
  minSeg: 100,
} as const;

export type FenceFieldKind = 'std' | 'pass' | 'door' | 'hyd' | 'portal' | 'slide';

export interface FenceField {
  seg: number;
  kind: FenceFieldKind;
  /** Anfang (hier steht der Pfosten des Elements) und Ende, Pfostenmitte */
  a: FencePt;
  b: FencePt;
  width: number;
  /** Tür/Hydraulik */
  insert?: FenceInsert;
  /** Standardfeld: laufende Nummer der Standardfelder auf der Strecke (für Einsetzen „an dieser Stelle“) */
  slot: number;
  /** 0.429: Schlüssel für die Feldfarbe: s<Strecke>n<Nr> (Standard), s<Strecke>p<Nr> (Passfeld), i<id> (Einsatz) */
  key: string;
}

export interface FenceSeg { a: FencePt; b: FencePt; len: number; dir: FencePt }

export interface FenceLayout {
  fields: FenceField[];
  /** alle Pfosten (je Element einer, beim offenen Zaun dazu der Endpfosten) */
  posts: FencePt[];
  /** offener Zaun: letzter Pfosten gehört zu keinem Element */
  endPost: boolean;
  length: number;
  /** Einsätze, die auf ihrer Strecke keinen Platz haben */
  dropped: FenceInsert[];
}

export const fenceWidth = (f: Pick<Fence, 'width'>): number => (f.width && f.width >= 300 ? f.width : FENCE.stdWidth);

export function fenceSegments(f: Pick<Fence, 'pts' | 'closed'>): FenceSeg[] {
  const out: FenceSeg[] = [];
  const n = f.pts.length;
  const last = f.closed && n > 2 ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = xy(f.pts[i]), b = xy(f.pts[(i + 1) % n]);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    out.push({ a, b, len, dir: len > 0 ? [(b[0] - a[0]) / len, (b[1] - a[1]) / len] : [1, 0] });
  }
  return out;
}

/** Felder und Pfosten des Zauns */
export function fenceLayout(f: Fence): FenceLayout {
  const W = fenceWidth(f);
  const segs = fenceSegments(f);
  const fields: FenceField[] = [];
  const dropped: FenceInsert[] = [];
  segs.forEach((s, si) => {
    if (s.len < 1) return;
    const ins = (f.inserts ?? []).filter((x) => x.seg === si).sort((x, y) => x.slot - y.slot);
    // passt nicht alles drauf: hinterste Einsätze fallen weg (bleiben aber gespeichert)
    let used = 0;
    const keep: FenceInsert[] = [];
    for (const x of ins) { if (used + x.width <= s.len + 0.5) { keep.push(x); used += x.width; } else dropped.push(x); }
    const rest0 = s.len - used;
    let n = Math.floor((rest0 + 0.5) / W);
    let rest = rest0 - n * W;
    const pass: number[] = [];
    if (rest > 0.5) {
      if (rest < FENCE.minPass && n > 0) { n -= 1; pass.push((rest + W) / 2, (rest + W) / 2); }
      else pass.push(rest);
    } else rest = 0;
    type Tok = { kind: FenceFieldKind; width: number; insert?: FenceInsert; slot: number };
    const toks: Tok[] = [];
    let k = 0;
    for (let i = 0; i <= n; i++) {
      for (const x of keep) if (Math.min(Math.max(0, Math.round(x.slot)), n) === i) toks.push({ kind: x.kind, width: x.width, insert: x, slot: i });
      if (i < n) toks.push({ kind: 'std', width: W, slot: k++ });
    }
    const passToks: Tok[] = pass.map((w) => ({ kind: 'pass', width: w, slot: -1 }));
    const seq = f.passStart?.includes(si) ? [...passToks, ...toks] : [...toks, ...passToks];
    let at = 0;
    let pj = 0;
    for (const t of seq) {
      const a: FencePt = [s.a[0] + s.dir[0] * at, s.a[1] + s.dir[1] * at];
      at += t.width;
      const b: FencePt = [s.a[0] + s.dir[0] * at, s.a[1] + s.dir[1] * at];
      const key = t.insert ? `i${t.insert.id}` : t.kind === 'pass' ? `s${si}p${pj++}` : `s${si}n${t.slot}`;
      fields.push({ seg: si, kind: t.kind, a, b, width: t.width, slot: t.slot, key, ...(t.insert ? { insert: t.insert } : {}) });
    }
  });
  const posts = fields.map((x) => x.a);
  const endPost = !f.closed && fields.length > 0;
  if (endPost) posts.push(fields[fields.length - 1].b);
  return { fields, posts, endPost, length: segs.reduce((s, x) => s + x.len, 0), dropped };
}

/** Fläche mit Vorzeichen (> 0 = gegen den Uhrzeigersinn) */
export function signedArea(pts: FencePt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}

/**
 * Richtung „innen“ (zur Anlage hin) an einem Feld, Einheitsvektor quer zur Strecke.
 * Geschlossener Zaun: die Innenseite des Umrisses. Offener Zaun: die Seite, auf der `center` liegt (Mitte der Anlage).
 */
export function innerNormal(f: Pick<Fence, 'pts' | 'closed'>, field: Pick<FenceField, 'a' | 'b'>, center?: FencePt | null): FencePt {
  const dx = field.b[0] - field.a[0], dy = field.b[1] - field.a[1];
  const l = Math.hypot(dx, dy) || 1;
  const left: FencePt = [-dy / l, dx / l];
  let leftIn = true;
  if (f.closed && f.pts.length > 2) leftIn = signedArea(f.pts.map(xy)) > 0;
  else if (center) {
    const m: FencePt = [(field.a[0] + field.b[0]) / 2, (field.a[1] + field.b[1]) / 2];
    const side = (center[0] - m[0]) * left[0] + (center[1] - m[1]) * left[1];
    if (Math.abs(side) > 1) leftIn = side > 0;
  }
  return leftIn ? left : [-left[0], -left[1]];
}

export interface DoorGeo {
  /** Drehpunkt (Pfostenmitte der Anschlagseite) */
  hinge: FencePt;
  /** Ende der geschlossenen Tür (andere Pfostenmitte) */
  closedEnd: FencePt;
  /** Ende der ganz geöffneten Tür (90°) */
  openEnd: FencePt;
  /** Seite, zu der sie aufgeht (Einheitsvektor) */
  side: FencePt;
  /** Türflügel-Länge (lichte Breite) */
  leaf: number;
}

/**
 * Tür: Drehpunkt und Schwenkbereich. Anschlag nach DIN: man steht auf der Seite, zu der die Tür aufgeht,
 * und schaut auf die Tür – „links“ = Bänder links.
 */
export function doorGeo(f: Pick<Fence, 'pts' | 'closed'>, field: FenceField, center?: FencePt | null): DoorGeo {
  const nin = innerNormal(f, field, center);
  const side: FencePt = (field.insert?.swing ?? 'in') === 'in' ? nin : [-nin[0], -nin[1]];
  // Blick auf die Tür = gegen `side`; rechts davon:
  const fwd: FencePt = [-side[0], -side[1]];
  const right: FencePt = [fwd[1], -fwd[0]];
  const da = field.a[0] * right[0] + field.a[1] * right[1], db = field.b[0] * right[0] + field.b[1] * right[1];
  const leftEnd = da <= db ? field.a : field.b, rightEnd = da <= db ? field.b : field.a;
  const hinge = (field.insert?.hinge ?? 'L') === 'L' ? leftEnd : rightEnd;
  const closedEnd = hinge === leftEnd ? rightEnd : leftEnd;
  const leaf = Math.max(100, field.width - FENCE.post);
  return { hinge, closedEnd, openEnd: [hinge[0] + side[0] * leaf, hinge[1] + side[1] * leaf], side, leaf };
}

export interface SlideGeo {
  /** Flügel geschlossen (vor der Öffnung, außen versetzt) */
  closed: [FencePt, FencePt];
  /** Flügel ganz offen (vor dem Nachbarfeld) */
  open: [FencePt, FencePt];
  /** Seite, auf der der Flügel läuft (Einheitsvektor) */
  out: FencePt;
}

/** Schiebetür: Flügel außen vor dem Zaun, schiebt von innen gesehen nach links bzw. rechts */
export function slideGeo(f: Pick<Fence, 'pts' | 'closed'>, field: FenceField, center?: FencePt | null): SlideGeo {
  const nin = innerNormal(f, field, center);
  const out: FencePt = [-nin[0], -nin[1]];
  // von innen gesehen (Blick nach außen = out): rechts davon
  const right: FencePt = [out[1], -out[0]];
  const da = field.a[0] * right[0] + field.a[1] * right[1], db = field.b[0] * right[0] + field.b[1] * right[1];
  const leftEnd = da <= db ? field.a : field.b, rightEnd = da <= db ? field.b : field.a;
  // 0.285 (Basti): Flügel innen oder außen am Zaun (fehlt = außen)
  const side: FencePt = field.insert?.swing === 'in' ? nin : out;
  const o = FENCE.slideOff;
  const off = (p: FencePt): FencePt => [p[0] + side[0] * o, p[1] + side[1] * o];
  const closed: [FencePt, FencePt] = [off(leftEnd), off(rightEnd)];
  const dir: FencePt = (field.insert?.hinge ?? 'L') === 'L'
    ? [leftEnd[0] - rightEnd[0], leftEnd[1] - rightEnd[1]] : [rightEnd[0] - leftEnd[0], rightEnd[1] - leftEnd[1]];
  const k = 1; // um eine ganze Breite
  const open: [FencePt, FencePt] = [[closed[0][0] + dir[0] * k, closed[0][1] + dir[1] * k], [closed[1][0] + dir[0] * k, closed[1][1] + dir[1] * k]];
  return { closed, open, out: side };
}

// ---------- mitwandern mit dem ersten Element ----------

const rot = (p: FencePt, deg: number): FencePt => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
};

/**
 * Eckpunkte in der Anlage heute: hat sich das erste Element seit dem letzten Ändern bewegt/gedreht,
 * geht der Zaun um genau das mit. `now` = heutige Lage des Ankers (undefined = Anker weg → bleibt stehen).
 */
export function fencePoints(f: Fence, now: Placement | undefined): FenceXY[] {
  const was = f.anchor?.place;
  if (!was || !now) return f.pts;
  const d = now.rot - was.rot;
  if (Math.abs(d) < 1e-9 && Math.abs(now.x - was.x) < 1e-9 && Math.abs(now.y - was.y) < 1e-9) return f.pts;
  return f.pts.map((p) => { const q = rot([p.x - was.x, p.y - was.y], d); return { x: q[0] + now.x, y: q[1] + now.y }; });
}

/** Zaun auf den heutigen Stand bringen (Punkte wie heute, Anker = heutige Lage) – vor jedem Ändern */
export function rebaseFence(f: Fence, anchor: { uid: string; place: Placement } | null): Fence {
  const pts = fencePoints(f, f.anchor && anchor && f.anchor.uid === anchor.uid ? anchor.place : undefined);
  const out: Fence = { ...f, pts };
  if (anchor) out.anchor = { uid: anchor.uid, place: { ...anchor.place } }; else delete out.anchor;
  return out;
}

// ---------- Katalog, Stückliste, Preis ----------

const norm = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');

export interface FenceAssets {
  std?: Asset;
  hyd?: Asset;
  /** Portal (Name mit „Portal“) */
  portal?: Asset;
  /** Schiebetüren je Richtung („L“) oder Breite und Richtung („1000|L“), falls der Name eine Breite trägt */
  slides: Map<string, Asset>;
  /** Türen je „Breite|Anschlag“, z. B. „1000|L“ */
  doors: Map<string, Asset>;
}
export const doorKey = (width: number, hinge: 'L' | 'R') => `${width}|${hinge}`;

/** Zaun-Art aus dem Namen (wie bis 0.283): „Zaunelement“, „Zaun Tür 1000 Anschlag links“, „Schiebetür rechts“, „Hydraulikelement“, „Portal“ */
export function fenceRoleFromName(name: string): AssetFence | null {
  const n = norm(name ?? '');
  const h = /links/.test(n) ? 'L' : /rechts/.test(n) ? 'R' : undefined;
  const wm = n.match(/(\d{3,4})/);
  const w = wm ? Number(wm[1]) : undefined;
  if (/portal/.test(n)) return { kind: 'portal' };
  if (/schiebe/.test(n)) return h ? { kind: 'slide', hinge: h, ...(w ? { width: w } : {}) } : null;
  if (/tuer/.test(n) && /zaun/.test(n)) return h && w ? { kind: 'door', width: w, hinge: h } : null;
  if (/hydraulik/.test(n) && /element/.test(n)) return { kind: 'hyd' };
  if (/zaun\s*-?element/.test(n) && !/pass|anpass/.test(n)) return { kind: 'std' };
  return null;
}

/** 0.284: Auswahl „Zaun-Art“ im Katalog (Wert → Text) */
export const ZAUN_ARTEN: [string, string][] = [
  ['std', 'Zaunelement'], ['door|L', 'Tür links'], ['door|R', 'Tür rechts'], ['slide|L', 'Schiebetür links'], ['slide|R', 'Schiebetür rechts'],
  ['hyd', 'Hydraulikelement'], ['portal', 'Portal'],
];
const artOf = (r: AssetFence): string => `${r.kind}${r.kind === 'door' || r.kind === 'slide' ? `|${r.hinge ?? 'L'}` : ''}`;

/** Zaun-Art eines Assets: gewählt (Breite aus dem Namen), sonst aus dem Namen erkannt (`auto`) */
export function fenceRoleOf(a: Pick<Asset, 'name' | 'zaunArt'>): (AssetFence & { auto?: boolean }) | null {
  if (a.zaunArt === 'none') return null;
  if (!a.zaunArt) { const r = fenceRoleFromName(a.name ?? ''); return r ? { ...r, auto: true } : null; }
  const [kind, hinge] = a.zaunArt.split('|') as [AssetFence['kind'], 'L' | 'R' | undefined];
  const wm = (a.name ?? '').match(/(\d{3,4})/);
  const width = wm ? Number(wm[1]) : undefined;
  if (kind === 'door' && !width) return null; // Tür ohne Breite im Namen → Warnung
  return { kind, ...(hinge ? { hinge } : {}), ...((kind === 'door' || kind === 'slide') && width ? { width } : {}) };
}

/** Wert für die Auswahl (gewählt oder vorbelegt aus dem Namen; '' = kein Zaunteil) */
export function zaunArtValue(a: Pick<Asset, 'name' | 'zaunArt'>): string {
  if (a.zaunArt) return a.zaunArt === 'none' ? '' : a.zaunArt;
  const r = fenceRoleFromName(a.name ?? '');
  return r ? artOf(r) : '';
}

/** Warnung: Tür gewählt, aber keine Breite im Namen (z. B. „Zaun Tür 900 …“) */
export const fenceNameUnknown = (a: Pick<Asset, 'name' | 'zaunArt'>): boolean => !!a.zaunArt && a.zaunArt !== 'none' && !fenceRoleOf(a);

/** Text für die Katalog-Spalte, z. B. „Tür 1000 links“ */
export function fenceRoleText(r: AssetFence | null): string {
  if (!r || r.kind === 'none') return '';
  const side = r.hinge === 'L' ? ' links' : r.hinge === 'R' ? ' rechts' : '';
  const w = r.width ? ` ${r.width}` : '';
  return { std: 'Zaunelement', hyd: 'Hydraulik', portal: 'Portal', door: `Tür${w}${side}`, slide: `Schiebetür${w}${side}`, none: '' }[r.kind];
}

/** Wert der Auswahl „Zaun-Art“ für ein Standardteil */
export const zaunArtOf = (r: AssetFence): string => artOf(r);

/** 0.284: die Zaun-Standardteile (Knopf im Admin legt fehlende an) */
export const FENCE_STANDARD_PARTS: { name: string; fence: AssetFence; kurz?: string }[] = [
  { name: 'Zaunelement Standart', fence: { kind: 'std' } },
  { name: 'Zaun Tür 1000 Anschlag links', fence: { kind: 'door', width: 1000, hinge: 'L' }, kurz: 'STü' },
  { name: 'Zaun Tür 1000 Anschlag rechts', fence: { kind: 'door', width: 1000, hinge: 'R' }, kurz: 'STü' },
  { name: 'Zaun Tür 1200 Anschlag links', fence: { kind: 'door', width: 1200, hinge: 'L' }, kurz: 'STü' },
  { name: 'Zaun Tür 1200 Anschlag rechts', fence: { kind: 'door', width: 1200, hinge: 'R' }, kurz: 'STü' },
  { name: 'Hydraulikelement Standart', fence: { kind: 'hyd' }, kurz: 'SHy' },
  { name: 'Schiebetür links', fence: { kind: 'slide', hinge: 'L' }, kurz: 'SSt' },
  { name: 'Schiebetür rechts', fence: { kind: 'slide', hinge: 'R' }, kurz: 'SSt' },
  { name: 'Zaun Portal', fence: { kind: 'portal' }, kurz: 'SPo' },
];

/** Standardteile, die im Katalog noch fehlen (gleiche Zaun-Art schon da → fehlt nicht) */
export function missingFenceParts(assets: Pick<Asset, 'name' | 'zaunArt'>[]): typeof FENCE_STANDARD_PARTS {
  const key = (r: AssetFence) => `${r.kind}|${r.width ?? ''}|${r.hinge ?? ''}`;
  const have = new Set(assets.map((a) => fenceRoleOf(a)).filter((r): r is AssetFence => !!r).map(key));
  const names = new Set(assets.map((a) => norm(a.name ?? '').trim()));
  return FENCE_STANDARD_PARTS.filter((p) => !have.has(key(p.fence)) && !names.has(norm(p.name)));
}

/** Zaun-Assets im Katalog (0.284: nach Zaun-Art; ohne gewählte Art wie bisher am Namen) */
export function fenceAssets(assets: Asset[]): FenceAssets {
  const out: FenceAssets = { doors: new Map(), slides: new Map() };
  const live = assets.filter((a) => !a.inactive);
  for (const a of [...live, ...assets.filter((x) => x.inactive)]) {
    const r = fenceRoleOf(a);
    if (!r) continue;
    if (r.kind === 'portal') out.portal ??= a;
    else if (r.kind === 'hyd') out.hyd ??= a;
    else if (r.kind === 'std') out.std ??= a;
    else if (r.kind === 'door') {
      if (r.width && r.hinge && !out.doors.has(doorKey(r.width, r.hinge))) out.doors.set(doorKey(r.width, r.hinge), a);
    } else if (r.kind === 'slide' && r.hinge) {
      const key = r.width ? doorKey(r.width, r.hinge) : r.hinge;
      if (!out.slides.has(key)) out.slides.set(key, a);
    }
  }
  return out;
}

/**
 * 0.283: Schiebetür-Breiten aus den Katalog-Namen (z. B. „Schiebetür 1500 links“);
 * Schiebetüren ohne Zahl im Namen gelten für die Standardbreiten 1000/1200.
 */
export function slideWidths(fa: FenceAssets): number[] {
  const keys = [...fa.slides.keys()];
  const ws = new Set(keys.filter((k) => k.includes('|')).map((k) => Number(k.split('|')[0])));
  if (!ws.size || keys.some((k) => !k.includes('|'))) { ws.add(1000); ws.add(1200); }
  return [...ws].sort((a, b) => a - b);
}

export function doorWidths(fa: FenceAssets): number[] {
  const ws = [...new Set([...fa.doors.keys()].map((k) => Number(k.split('|')[0])))].sort((a, b) => a - b);
  return ws.length ? ws : [1000, 1200];
}

export interface FenceBomLine { key: string; name: string; count: number; each: number; asset?: Asset; note?: string; /** 0.285: Kurzzeichen der Teile, z. B. SHy1, SHy2 */ tags?: string[] }

const DOOR_NAME = (w: number, h: 'L' | 'R') => `Zaun Tür ${w} Anschlag ${h === 'L' ? 'links' : 'rechts'}`;

/** Stückliste eines Zauns: Standard, Passfelder (Preis wie Standard), Türen, Hydraulik, Endpfosten */
export function fenceBom(f: Fence, fa: FenceAssets, tags?: Map<string, string>): FenceBomLine[] {
  const lay = fenceLayout(f);
  const lines = new Map<string, FenceBomLine>();
  let cur: FenceField | null = null;
  const add = (key: string, name: string, asset: Asset | undefined, note?: string) => {
    const t = cur?.insert ? tags?.get(cur.insert.id) : undefined;
    const l = lines.get(key);
    if (l) { l.count++; if (t) (l.tags ??= []).push(t); return; }
    lines.set(key, { key, name: asset?.name ?? name, count: 1, each: asset?.price ?? 0, ...(asset ? { asset } : {}), ...(note ? { note } : {}), ...(t ? { tags: [t] } : {}) });
  };
  const missing = 'nicht im Katalog';
  for (const x of lay.fields) {
    cur = x;
    if (x.kind === 'std') add('std', 'Zaunelement Standard', fa.std, fa.std ? undefined : missing);
    else if (x.kind === 'hyd') add('hyd', 'Hydraulikelement Standard', fa.hyd, fa.hyd ? undefined : missing);
    else if (x.kind === 'portal') {
      // Preis je Portal pauschal (Eigenpreis im Katalog), Länge steht dabei
      const w = Math.round(x.width);
      add(`portal|${w}`, `Zaun Portal ${w.toLocaleString('de-DE')} mm`, fa.portal, fa.portal ? undefined : missing);
      const l = lines.get(`portal|${w}`)!;
      if (fa.portal) l.name = `${fa.portal.name} ${w.toLocaleString('de-DE')} mm`;
    } else if (x.kind === 'slide') {
      const h = x.insert?.hinge ?? 'L', w = Math.round(x.width), a = fa.slides.get(doorKey(w, h)) ?? fa.slides.get(h);
      const label = `Schiebetür ${h === 'L' ? 'links' : 'rechts'}`;
      add(`slide|${w}|${h}`, `${label} ${w}`, a, a ? undefined : missing);
      if (a && !/\d{3,4}/.test(a.name ?? '')) lines.get(`slide|${w}|${h}`)!.name = `${a.name} ${w}`;
    } else if (x.kind === 'door') {
      const h = x.insert?.hinge ?? 'L';
      const a = fa.doors.get(doorKey(x.width, h));
      add(`door|${x.width}|${h}`, DOOR_NAME(x.width, h), a, a ? undefined : missing);
    }
  }
  const out = [...lines.values()];
  // Passfelder einzeln mit Maß (Montage), Preis wie Standardelement (Basti)
  const pass = lay.fields.filter((x) => x.kind === 'pass');
  if (pass.length) {
    const by = new Map<number, number>();
    for (const p of pass) { const w = Math.round(p.width); by.set(w, (by.get(w) ?? 0) + 1); }
    for (const [w, c] of [...by].sort((a, b) => b[0] - a[0])) {
      out.push({ key: `pass|${w}`, name: `Passfeld ${w.toLocaleString('de-DE')} mm (wie ${fa.std?.name ?? 'Zaunelement Standard'})`, count: c, each: fa.std?.price ?? 0, ...(fa.std ? { asset: fa.std } : {}) });
    }
  }
  if (lay.endPost) out.push({ key: 'endpost', name: 'Endpfosten 50 × 50 mit Grundplatte', count: 1, each: 0, note: 'Preis noch nicht im Katalog' });
  return out;
}

export const fencePrice = (bom: FenceBomLine[]): number => Math.round(bom.reduce((s, l) => s + l.count * l.each, 0) * 100) / 100;

/** Katalog-Asset zu einem Einsatz (Tür, Schiebetür, Hydraulik, Portal) */
export function insertAsset(fa: FenceAssets, ins: Pick<FenceInsert, 'kind' | 'width' | 'hinge'>): Asset | undefined {
  const h = ins.hinge ?? 'L', w = Math.round(ins.width);
  if (ins.kind === 'door') return fa.doors.get(doorKey(w, h));
  if (ins.kind === 'slide') return fa.slides.get(doorKey(w, h)) ?? fa.slides.get(h);
  if (ins.kind === 'hyd') return fa.hyd;
  if (ins.kind === 'portal') return fa.portal;
  return undefined;
}

/** 0.285: Vorsilbe, wenn im Katalog kein eigenes Kurzzeichen steht (oder nur das des ganzen Zauns, SZ) */
export const INSERT_KURZ: Record<FenceInsert['kind'], string> = { door: 'STü', slide: 'SSt', hyd: 'SHy', portal: 'SPo' };

/**
 * 0.285 (Basti): Kurzzeichen je Tür/Schiebetür/Hydraulik/Portal, z. B. SHy1, SHy2 – Vorsilbe = Kurzzeichen des Assets
 * im Katalog, durchnummeriert über alle Zäune der Anlage in Zaun- und Feld-Reihenfolge (rückt beim Löschen nach).
 * Schlüssel = Einsatz-id.
 */
export function insertTags(fences: Fence[], fa: FenceAssets): Map<string, string> {
  const out = new Map<string, string>();
  const n = new Map<string, number>();
  for (const f of fences) {
    for (const x of fenceLayout(f).fields) {
      if (!x.insert) continue;
      const k = insertAsset(fa, x.insert)?.kurz?.trim();
      // 0.286 (Basti): kein Kurzzeichen im Katalog (oder nur das alte SZ) = Teil bleibt ohne Kurzzeichen
      if (!k || k.toUpperCase() === 'SZ') continue;
      const pre = k;
      const i = (n.get(pre) ?? 0) + 1;
      n.set(pre, i);
      out.set(x.insert.id, `${pre}${i}`);
    }
  }
  return out;
}

/** Kurzzeichen SZ1, SZ2 … (von Hand überschreibbar) */
export function fenceTags(fences: Fence[]): Map<string, string> {
  const out = new Map<string, string>();
  const own = new Set(fences.map((f) => f.tag?.trim()).filter(Boolean) as string[]);
  let n = 0;
  for (const f of fences) {
    if (f.tag?.trim()) { out.set(f.id, f.tag.trim()); continue; }
    let t: string;
    do { t = `SZ${++n}`; } while (own.has(t));
    out.set(f.id, t);
  }
  return out;
}

/** Kurztext: „Länge 25,2 m · 4 Ecken · 1 Tür“ */
export function fenceSummary(f: Fence): string {
  const lay = fenceLayout(f);
  const m = (lay.length / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 });
  const corners = Math.max(0, f.closed ? f.pts.length : f.pts.length - 2);
  const doors = lay.fields.filter((x) => x.kind === 'door' || x.kind === 'slide').length;
  const portals = lay.fields.filter((x) => x.kind === 'portal').length;
  return [`Länge ${m} m`, `${lay.fields.length} Felder`, corners ? `${corners} Ecke${corners === 1 ? '' : 'n'}` : '', doors ? `${doors} Tür${doors === 1 ? '' : 'en'}` : '', portals ? `${portals} Portal${portals === 1 ? '' : 'e'}` : '', f.closed ? 'geschlossen' : '']
    .filter(Boolean).join(' · ');
}

/** Feld, das einem Punkt am nächsten liegt (Abstand zur Mittellinie in mm) */
export function nearestField(lay: FenceLayout, p: FencePt): { index: number; dist: number; t: number } | null {
  let best: { index: number; dist: number; t: number } | null = null;
  lay.fields.forEach((x, i) => {
    const dx = x.b[0] - x.a[0], dy = x.b[1] - x.a[1];
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.min(1, Math.max(0, ((p[0] - x.a[0]) * dx + (p[1] - x.a[1]) * dy) / l2));
    const d = Math.hypot(p[0] - (x.a[0] + dx * t), p[1] - (x.a[1] + dy * t));
    if (!best || d < best.dist) best = { index: i, dist: d, t };
  });
  return best;
}

/**
 * Einsatz an ein Feld setzen (Tür/Hydraulik per Ziehen): ersetzt dort ein Standardfeld.
 * Liegt das Ziel-Feld auf einem Passfeld oder einem anderen Einsatz, kommt er direkt davor/dahinter.
 */
export function slotAt(lay: FenceLayout, fieldIndex: number): { seg: number; slot: number } {
  const x = lay.fields[fieldIndex];
  if (x.kind === 'std') return { seg: x.seg, slot: x.slot };
  // sonst: so viele Standardfelder, wie auf derselben Strecke davor stehen
  let before = 0;
  for (let i = 0; i < fieldIndex; i++) if (lay.fields[i].seg === x.seg && lay.fields[i].kind === 'std') before++;
  return { seg: x.seg, slot: before };
}

/** Einsatz verschieben/neu setzen: alte Lage weg, neue rein (gleiche id) */
export function placeInsert(f: Fence, ins: FenceInsert): Fence {
  return { ...f, inserts: [...(f.inserts ?? []).filter((x) => x.id !== ins.id), ins] };
}

/** Eckpunkt löschen (mind. 2 bleiben); die beiden Strecken daran werden eine, ihre Einsätze bleiben auf der neuen */
export function removeCorner(f: Fence, i: number): Fence {
  if (f.pts.length <= 2) return f;
  const n = f.pts.length;
  const pts = f.pts.filter((_, k) => k !== i);
  const closed = !!f.closed && pts.length > 2;
  // Strecke i-1 (endet an i) und i (beginnt an i) → eine Strecke i-1; dahinter eins weniger
  const map = (s: number): number => {
    if (f.closed) {
      if (i === 0) { if (s === n - 1 || s === 0) return pts.length - 1; return s - 1; }
      if (s < i) return s;
      if (s === i) return i - 1;
      return s - 1;
    }
    if (i === 0) return s - 1;
    if (i === n - 1) return s;
    return s < i ? s : s === i ? i - 1 : s - 1;
  };
  return remapColors({
    ...f, pts, closed,
    inserts: (f.inserts ?? []).map((x) => ({ ...x, seg: map(x.seg) })).filter((x) => x.seg >= 0 && x.seg < Math.max(1, closed ? pts.length : pts.length - 1)),
    passStart: [...new Set((f.passStart ?? []).map(map).filter((s) => s >= 0))],
  }, f, map);
}

/** Eckpunkt in eine Strecke einfügen (an Punkt `p`); Einsätze der Strecke bleiben auf dem vorderen Stück */
export function insertCorner(f: Fence, seg: number, p: FenceXY): Fence {
  const pts = [...f.pts];
  pts.splice(seg + 1, 0, p);
  const mv = (s: number) => (s > seg ? s + 1 : s);
  return remapColors({ ...f, pts, inserts: (f.inserts ?? []).map((x) => ({ ...x, seg: mv(x.seg) })), passStart: (f.passStart ?? []).map(mv) }, f, mv);
}

/**
 * 0.448 (Basti): Länge einer Strecke ändern. Der Endpunkt rückt in Streckenrichtung, alle Punkte dahinter wandern mit
 * (Form bleibt). Bei geschlossenem Zaun gleicht die Schlussstrecke aus – sie selbst ist nicht einstellbar.
 */
export function setSegLength(f: Fence, seg: number, len: number): Fence {
  const n = f.pts.length;
  if (seg < 0 || seg >= n - 1 || !(len >= FENCE.minSeg)) return f;
  const a = f.pts[seg], b = f.pts[seg + 1];
  const l0 = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = l0 > 0 ? (b.x - a.x) / l0 : 0, uy = l0 > 0 ? (b.y - a.y) / l0 : 1;
  const dx = ux * (len - l0), dy = uy * (len - l0);
  return { ...f, pts: f.pts.map((p, i) => (i > seg ? { x: Math.round((p.x + dx) * 10) / 10, y: Math.round((p.y + dy) * 10) / 10 } : p)) };
}

/** Teilstück eines Zauns: Punkte `from`..`to` (einschließlich), Strecken um `from` verschoben */
function slicePart(f: Fence, pts: FenceXY[], map: (s: number) => number): Fence {
  const out: Fence = { ...f, pts };
  delete out.closed;
  const segs = pts.length - 1;
  const ok = (s: number) => s >= 0 && s < segs;
  out.inserts = (f.inserts ?? []).map((x) => ({ ...x, seg: map(x.seg) })).filter((x) => ok(x.seg));
  out.passStart = [...new Set((f.passStart ?? []).map(map).filter(ok))];
  if (!out.inserts.length) delete out.inserts;
  if (!out.passStart.length) delete out.passStart;
  return remapColors(out, f, map);
}

/**
 * 0.448 (Basti): Strecke löschen. Offener Zaun: am Anfang/Ende wird er kürzer, in der Mitte zerfällt er in zwei Zäune
 * (der zweite bekommt `newId`, ohne Kurzzeichen/Pos.-Nr. von Hand). Geschlossener Zaun: wird an dieser Strecke geöffnet.
 * Teile mit weniger als 2 Punkten fallen weg (Ergebnis kann leer sein).
 */
export function removeSegment(f: Fence, seg: number, newId: string): Fence[] {
  const n = f.pts.length;
  if (f.closed && n > 2) {
    if (seg < 0 || seg >= n) return [f];
    const k = seg + 1;
    const pts = [...f.pts.slice(k), ...f.pts.slice(0, k)];
    return [slicePart(f, pts, (s) => (s - k + n) % n)];
  }
  if (seg < 0 || seg >= n - 1) return [f];
  const parts: Fence[] = [];
  const A = f.pts.slice(0, seg + 1), B = f.pts.slice(seg + 1);
  if (A.length >= 2) parts.push(slicePart(f, A, (s) => (s < seg ? s : -1)));
  if (B.length >= 2) {
    const b = slicePart(f, B, (s) => (s > seg ? s - seg - 1 : -1));
    if (parts.length) { b.id = newId; delete b.tag; delete b.pos; }
    parts.push(b);
  }
  return parts;
}

/** 0.429: Strecken-/Feldfarben auf neue Streckennummern umschreiben (Strecken < 0 fallen weg) */
function remapColors(out: Fence, f: Fence, map: (s: number) => number): Fence {
  const segs = Math.max(1, out.closed ? out.pts.length : out.pts.length - 1);
  const ok = (s: number) => s >= 0 && s < segs;
  if (f.segColors) {
    const m: Record<string, string> = {};
    for (const [k, c] of Object.entries(f.segColors)) { const s = map(Number(k)); if (ok(s) && m[s] === undefined) m[s] = c; }
    if (Object.keys(m).length) out.segColors = m; else delete out.segColors;
  }
  if (f.fieldColors) {
    const m: Record<string, string> = {};
    for (const [k, c] of Object.entries(f.fieldColors)) {
      const r = /^s(\d+)(.*)$/.exec(k);
      if (!r) { m[k] = c; continue; }
      const s = map(Number(r[1]));
      if (ok(s)) m[`s${s}${r[2]}`] = c;
    }
    if (Object.keys(m).length) out.fieldColors = m; else delete out.fieldColors;
  }
  return out;
}

/** 0.429 (Basti): Farbe eines Felds – Einsatz, sonst Feld, Strecke, ganzer Zaun (undefined = normales Grau) */
export function fieldColor(f: Pick<Fence, 'color' | 'segColors' | 'fieldColors'>, x: Pick<FenceField, 'seg' | 'key' | 'insert'>): string | undefined {
  return x.insert?.color || f.fieldColors?.[x.key] || f.segColors?.[String(x.seg)] || f.color || undefined;
}

/** 0.429: hat der Zaun irgendwo eine Farbe? */
export const fenceHasColor = (f: Fence): boolean =>
  !!(f.color || (f.segColors && Object.keys(f.segColors).length) || (f.fieldColors && Object.keys(f.fieldColors).length) || f.inserts?.some((x) => x.color));

/**
 * 0.429 (Basti): offenen Zaun weiterzeichnen. `add` = neue Punkte in Zeichenrichtung (ohne den Endpunkt, an dem man ansetzt),
 * `atStart` = am ersten Punkt angesetzt. Am Anfang wird davor gesetzt: alle Strecken rücken um so viele nach hinten.
 */
export function extendFence(f: Fence, add: FenceXY[], atStart: boolean): Fence {
  if (!add.length || f.closed) return f;
  if (!atStart) return { ...f, pts: [...f.pts, ...add] };
  const k = add.length;
  const pts = [...[...add].reverse(), ...f.pts];
  return remapColors({
    ...f, pts,
    inserts: (f.inserts ?? []).map((x) => ({ ...x, seg: x.seg + k })),
    passStart: (f.passStart ?? []).map((s) => s + k),
  }, f, (s) => s + k);
}

/**
 * 0.429: neuer Linienzug setzt an einem Ende eines offenen Zauns an (Anfang oder Ende des Zugs liegt dort)?
 * Liefert, an welchem Zaun und wie man ihn verlängert. `world` = Eckpunkte der Zäune wie heute.
 */
export function joinTarget(fences: Fence[], world: (f: Fence) => FenceXY[], pts: FenceXY[], tol = 1): { id: string; atStart: boolean; add: FenceXY[] } | null {
  if (pts.length < 2) return null;
  const same = (a: FenceXY, b: FenceXY) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;
  for (const [line, rev] of [[pts, false], [[...pts].reverse(), true]] as [FenceXY[], boolean][]) {
    void rev;
    for (const f of fences) {
      if (f.closed) continue;
      const w = world(f);
      if (w.length < 2) continue;
      if (same(line[0], w[w.length - 1])) return { id: f.id, atStart: false, add: line.slice(1) };
      if (same(line[0], w[0])) return { id: f.id, atStart: true, add: line.slice(1) };
    }
  }
  return null;
}

/** Punkt auf Raster und Winkel einrasten: ab dem letzten Punkt in 0°/45°/90°…, Länge auf `step` mm */
export function snapNext(prev: FencePt | null, p: FencePt, step: number, angles = true): FencePt {
  const r = (v: number) => (step > 0 ? Math.round(v / step) * step : v);
  if (!prev) return [r(p[0]), r(p[1])];
  const dx = p[0] - prev[0], dy = p[1] - prev[1];
  const len = Math.hypot(dx, dy);
  if (!angles || len < 1) return [r(p[0]), r(p[1])];
  const ang = Math.atan2(dy, dx);
  const q = (Math.PI / 4);
  const sa = Math.round(ang / q) * q;
  // nur einrasten, wenn der Winkel nah dran ist (±6°); sonst frei, aber auf Raster
  if (Math.abs(ang - sa) > (6 * Math.PI) / 180) return [r(p[0]), r(p[1])];
  const L = r(len) || step;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return [r1(prev[0] + Math.cos(sa) * L), r1(prev[1] + Math.sin(sa) * L)];
}
