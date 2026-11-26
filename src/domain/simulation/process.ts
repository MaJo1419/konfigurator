/**
 * Bearbeitung in Hauptmaschinen (ab 0.144, Animation Schritt A2).
 * Je Maschine eine Liste von Schritten (Vorbild: Linck Profiliertechnik). Jeder Schritt sitzt an einer Werkzeugebene
 * (mm ab Einfügepunkt YE in Förderrichtung) und ändert den Querschnitt des Stamms.
 *
 * Querschnitt: Blick in Förderrichtung, u = quer (+ = rechts), v = oben, mm ab Stammmitte.
 * Er besteht aus Stücken (konvexe Vielecke): Hauptware, abgetrennte Seitenware, aufgetrennte Bretter.
 * Was weggespant wird, sind Hackschnitzel/Späne (fällt weg). Phase 2: das Schnittbild ersetzt bzw. erzeugt genau diese Stücke.
 * Reine Rechenregeln, keine Grafik.
 */

export type StepKind =
  | 'eindrehen' | 'entrinden' | 'vorschnitt' | 'nachschnitt' | 'profilieren' | 'seitenware' | 'nachschnittsaege' | 'horizontal' | 'messung'
  | 'abtransport';

/**
 * 0.151 (Basti): Abtransport der Seitenbretter. Sie laufen nach dem Abtrennen mit dem Stamm mit und werden erst an der
 * Maschine abgeworfen, an der die Funktion „Abtransport“ sitzt. Dann fahren sie diese Bewegungen nacheinander ab
 * (Richtungen bezogen auf die Maschine an der Abwurfstelle). Später: „auf Förderer übergeben“ (platzierte Maschine).
 */
export type MoveKind = 'fallen' | 'quer' | 'laengs' | 'kippen' | 'drehen' | 'warten';
export interface Move {
  kind: MoveKind;
  /** fallen: mm nach unten (− = heben) · quer: mm nach außen (− = nach innen) · laengs: mm nach vorne (− = nach hinten)
   *  · kippen: Grad um die Längsachse (+ = Oberkante nach außen) · drehen: Grad um die Hochachse · warten: Sekunden */
  d: number;
  /** Geschwindigkeit m/min (fallen/quer/laengs) bzw. Dauer in s (kippen/drehen); fehlt = Standard */
  v?: number;
  /** 0.155 (Basti) quer: nach außen (Standard, rechts gespiegelt) oder alle Bretter nach links / nach rechts (in Förderrichtung gesehen) */
  dir?: 'aussen' | 'links' | 'rechts';
  /** 0.185 (Basti) fallen: 'je' = eigene Tiefe je Teil (`ds`, Teil 1 = unten), 'ebene' = alle landen auf einer Höhe (d = Landehöhe Unterkante in mm über Boden, 0.187); fehlt = alle gleich weit */
  fall?: 'je' | 'ebene';
  ds?: number[];
  /** 0.188 (Basti) quer/laengs: Neigung in Grad, + = steigend, − = fallend (Rutsche, Schrägband); fehlt = waagrecht */
  a?: number;
}
/** Welche Seitenbretter abgeworfen werden */
/** 0.192 (Basti): auch die Hauptware abziehen ('haupt'), oder alles ('gesamt') – wichtig für spätere Rundlaufanlagen */
export type BoardPick = 'alle' | 'links' | 'rechts' | 'oben' | 'unten' | 'haupt' | 'gesamt';

export const MOVE_KINDS: { id: MoveKind; label: string; icon: string; unit: string; d: number; v: number; vUnit: string }[] = [
  { id: 'fallen', label: 'Fallen', icon: '⬇', unit: 'mm nach unten', d: 300, v: 30, vUnit: 'm/min' },
  { id: 'quer', label: 'Quer', icon: '↔', unit: 'mm', d: 1000, v: 30, vUnit: 'm/min' },
  { id: 'laengs', label: 'Längs', icon: '⬆', unit: 'mm nach vorne (− = hinten)', d: -5000, v: 60, vUnit: 'm/min' },
  { id: 'kippen', label: 'Kippen', icon: '⟳', unit: '° um die Längsachse', d: 90, v: 1, vUnit: 's' },
  { id: 'drehen', label: 'Drehen', icon: '↻', unit: '° um die Hochachse', d: 90, v: 1, vUnit: 's' },
  { id: 'warten', label: 'Warten', icon: '⏸', unit: 's', d: 2, v: 0, vUnit: '' },
];
export const moveInfo = (k: MoveKind) => MOVE_KINDS.find((m) => m.id === k)!;

/** Dauer einer Bewegung in Sekunden */
export function moveTime(m: Move): number {
  const info = moveInfo(m.kind);
  if (m.kind === 'warten') return Math.max(0, m.d);
  if (m.kind === 'kippen' || m.kind === 'drehen') return Math.max(0.05, m.v ?? info.v);
  const v = Math.max(0.1, m.v ?? info.v) * 1000 / 60;
  // schräg: Tempo gilt entlang der geneigten Bahn
  return Math.abs(m.d) / Math.cos((slope(m) * Math.PI) / 180) / v;
}
/** 0.188: Neigung einer Quer-/Längsbewegung in Grad (−80 … 80, + = steigend) */
export const slope = (m: Move) => (m.kind === 'quer' || m.kind === 'laengs' ? Math.min(80, Math.max(-80, m.a ?? 0)) : 0);
export const movesTime = (ms: Move[] | undefined): number => (ms ?? []).reduce((t, m) => t + moveTime(m), 0);

/** Lage eines abgeworfenen Bretts nach `t` s (bezogen auf die Maschine: quer nach außen, oben, vorne) */
export interface MovePose {
  /** quer nach außen (je Seite gespiegelt) */
  out: number;
  /** 0.155: quer für alle gleich, + = rechts */
  right: number;
  up: number; ahead: number; tilt: number; turn: number;
}
export function poseAfter(ms: Move[] | undefined, t: number): MovePose {
  const p: MovePose = { out: 0, right: 0, up: 0, ahead: 0, tilt: 0, turn: 0 };
  let left = Math.max(0, t);
  for (const m of ms ?? []) {
    const T = moveTime(m);
    const f = T <= 0 ? 1 : Math.min(1, left / T);
    // schräg fördern: Höhe ändert sich mit dem Weg (+ Neigung = hinauf)
    if (slope(m)) p.up += Math.abs(m.d) * Math.tan((slope(m) * Math.PI) / 180) * f;
    switch (m.kind) {
      case 'fallen': p.up -= m.d * f; break;
      case 'quer':
        if (m.dir === 'links') p.right -= m.d * f;
        else if (m.dir === 'rechts') p.right += m.d * f;
        else p.out += m.d * f;
        break;
      case 'laengs': p.ahead += m.d * f; break;
      case 'kippen': p.tilt += m.d * f; break;
      case 'drehen': p.turn += m.d * f; break;
      case 'warten': break;
    }
    left -= T;
    if (left <= 0) break;
  }
  return p;
}

/** Seiten, an denen ein Werkzeug arbeitet: links+rechts (senkrechte Flächen) oder oben+unten (waagrechte Flächen) */
export type StepAxis = 'seiten' | 'obenunten';

export interface ProcessStep {
  id: string;
  kind: StepKind;
  /** Werkzeugebene: mm ab Einfügepunkt YE in Förderrichtung */
  at: number;
  /** Eindrehen: Winkel in Grad (+ = im Uhrzeigersinn, in Förderrichtung gesehen) */
  angle?: number;
  /** Spaner: Abstand der beiden Flächen (mm); Profilieren: Brettbreite (mm) */
  width?: number;
  /** Profilieren/Seitenware: Brettdicke (mm) */
  thick?: number;
  /** Profilieren/Seitenware: Bretter je Seite; Sägen: Anzahl Teile der Hauptware */
  count?: number;
  /**
   * 0.149 (Basti): Profilieraggregat/Seitenwaresäge – jedes Seitenbrett einzeln, von außen nach innen:
   * t = Dicke, w = Höhe (Brettbreite, nur Profilieren). Fehlt = count × thick/width (ältere Einträge).
   */
  boards?: Board[];
  /** 0.308 (Basti): Profilieren – außen schon belegt (mm je Seite inkl. Fugen), weil ein Aggregat davor die äußeren Bretter profiliert; fehlt = 0 */
  off?: number;
  axis?: StepAxis;
  /** freie Bezeichnung, z. B. „VPM 1“ */
  note?: string;
  /**
   * 0.156 (Basti) Sägen (Nachschnitt/Horizontal): wie tief die Schnitte von den Seiten her gehen.
   * Fehlt beides = komplett durch. depth = mm von jeder Seite, depthN = nur die äußeren n Stücke je Seite auftrennen.
   */
  depth?: number;
  depthN?: number;
  /** 0.161 (Basti) Sägen (Seitenware/Nachschnitt/Horizontal): Schnittfuge in mm, fehlt = 4 mm (KERF) */
  kerf?: number;
  /** 0.156 (Basti) Sägen: Maß jedes Stücks (mm) von links bzw. unten; der Rest ist das letzte Stück. Fehlt = count gleiche Teile */
  sizes?: number[];
  /** 0.151 Abtransport: welche Seitenbretter (Standard alle) und welches Brett von außen (1 = äußerstes, fehlt = alle) */
  pick?: BoardPick;
  nr?: number;
  /** 0.193 (Basti): mehrere Teile/Bretter auf einmal (z. B. 1 und 3 = beide äußeren von drei Stielen); hat Vorrang vor `nr` */
  nrs?: number[];
  moves?: Move[];
  /**
   * 0.197 (Basti): was die echte Maschine höchstens kann – Profilieraggregat/Seitenwaresäge: Bretter je Seite,
   * Nachschnitt-/Horizontalsäge: Teile der Hauptware. Fehlt = keine Grenze.
   */
  max?: number;
}

export interface Board {
  t: number;
  w?: number;
  /** 0.174 (Basti) Seitenwaresäge: Brett beim Abtrennen in n Teile schlitzen (quer zur Dicke, gleich groß, Fuge geht ab); fehlt = 1 */
  n?: number;
  /** 0.177 (Basti): eigene Breite je Teil beim Schlitzen (von unten/links, Rest = letztes Teil); fehlt = gleich */
  ns?: number[];
}

export interface ProcessDef { steps: ProcessStep[] }

/** Seitenbretter eines Schritts von außen nach innen (aus `boards` oder count × thick/width) */
export function stepBoards(st: ProcessStep): Board[] {
  if (st.boards?.length) return st.boards;
  return Array.from({ length: st.count ?? 1 }, () => ({ t: st.thick ?? 25, ...(st.kind === 'profilieren' ? { w: st.width ?? 100 } : {}) }));
}

export const STEP_KINDS: { id: StepKind; label: string; hint: string; axis: StepAxis }[] = [
  { id: 'eindrehen', label: 'Eindrehen', hint: 'Spanereinzug/Drehvorrichtung: Stamm um einen Winkel drehen', axis: 'seiten' },
  { id: 'entrinden', label: 'Entrinden', hint: 'Rinde ab', axis: 'seiten' },
  { id: 'vorschnitt', label: 'Vorschnittspaner', hint: '2 parallele Flächen, der Rest wird zu Hackschnitzeln', axis: 'seiten' },
  { id: 'nachschnitt', label: 'Nachschnittspaner', hint: '2 weitere Flächen → Kantholz (vorher um 90° eindrehen oder Seite oben/unten wählen)', axis: 'seiten' },
  { id: 'profilieren', label: 'Profilieraggregat', hint: 'Profil für die Seitenbretter fräsen (Kanten der Seitenware)', axis: 'seiten' },
  { id: 'seitenware', label: 'Seitenwaresäge', hint: 'Seitenbretter abtrennen – sie laufen mit, bis eine Funktion „Abtransport“ sie abwirft', axis: 'seiten' },
  { id: 'nachschnittsaege', label: 'Nachschnittsäge', hint: 'Hauptware in Teile auftrennen', axis: 'seiten' },
  { id: 'horizontal', label: 'Horizontalkreissäge', hint: 'Hauptware waagrecht auftrennen (z. B. Kreuzholz)', axis: 'obenunten' },
  { id: 'messung', label: 'Messung', hint: 'Vermessen – wird nur angezeigt, ändert nichts', axis: 'seiten' },
  { id: 'abtransport', label: 'Abtransport', hint: 'Hier gehen Seitenbretter oder die Hauptware raus – danach fahren sie die Bewegungen ab (fallen, quer, längs, kippen …)', axis: 'seiten' },
];
/** 0.161: Standard-Schnittfuge der Sägen (mm) */
export const KERF = 4;
/** Profilieraggregat: lässt Platz für die Fuge der folgenden Seitenwaresäge */
export const SAW_KINDS: StepKind[] = ['profilieren', 'seitenware', 'nachschnittsaege', 'horizontal'];
export const kerfOf = (st: ProcessStep): number => (SAW_KINDS.includes(st.kind) ? st.kerf ?? KERF : 0);

export const stepLabel = (k: StepKind) => STEP_KINDS.find((x) => x.id === k)?.label ?? k;

/** 0.197: wie viel ein Schritt verlangt (Bretter je Seite bzw. Teile) – für die Grenze `max` */
export function stepAmount(st: ProcessStep): number {
  if (st.kind === 'profilieren' || st.kind === 'seitenware') return stepBoards(st).length;
  if (st.kind === 'nachschnittsaege' || st.kind === 'horizontal') return st.sizes?.length ? st.sizes.length + 1 : st.count ?? 1;
  return 0;
}
/** 0.197: Einheit der Grenze */
export const maxUnit = (k: StepKind) => (k === 'profilieren' || k === 'seitenware' ? 'Bretter je Seite' : 'Teile');
/** 0.197: Hinweis, wenn der Schritt mehr verlangt, als die Maschine kann (sonst null) */
export function overMax(st: ProcessStep): string | null {
  if (!st.max || !SAW_KINDS.includes(st.kind)) return null;
  const n = stepAmount(st);
  return n > st.max ? `${n} ${maxUnit(st.kind)} eingestellt – die Maschine kann höchstens ${st.max}` : null;
}

/** Werte eines neuen Schritts */
export function newStep(kind: StepKind, id: string, at: number): ProcessStep {
  const axis = STEP_KINDS.find((x) => x.id === kind)?.axis ?? 'seiten';
  const base: ProcessStep = { id, kind, at };
  switch (kind) {
    case 'eindrehen': return { ...base, angle: 90 };
    case 'vorschnitt': case 'nachschnitt': return { ...base, axis, width: 200 };
    case 'profilieren': return { ...base, axis, boards: [{ t: 25, w: 100 }] };
    case 'seitenware': return { ...base, axis, boards: [{ t: 25 }], kerf: KERF };
    case 'nachschnittsaege': return { ...base, axis, count: 2, kerf: KERF };
    case 'horizontal': return { ...base, axis, count: 2, kerf: KERF };
    case 'abtransport': return { ...base, pick: 'alle', moves: [{ kind: 'fallen', d: 300 }, { kind: 'quer', d: 1000 }] };
    default: return base;
  }
}

const KINDS = new Set(STEP_KINDS.map((k) => k.id));
const num = (v: unknown, lo: number, hi: number): number | undefined => {
  const n = Number(v);
  return v === undefined || v === null || v === '' || !Number.isFinite(n) ? undefined : Math.min(hi, Math.max(lo, n));
};

/**
 * Gespeicherte Bearbeitung bereinigen (unbekannte Arten fallen weg, Werte in sinnvollen Grenzen).
 * `keepEmpty` (je Position, 0.145): leere Liste bleibt stehen = „bewusst keine Bearbeitung“, nicht „wie im Katalog“.
 */
export function cleanProcess(v: unknown, keepEmpty = false): ProcessDef | undefined {
  const raw = (v as ProcessDef | undefined)?.steps;
  if (!Array.isArray(raw)) return undefined;
  const steps: ProcessStep[] = [];
  raw.forEach((s, i) => {
    if (!s || !KINDS.has(s.kind)) return;
    const st: ProcessStep = { id: String(s.id || `s${i + 1}`), kind: s.kind, at: num(s.at, -100000, 100000) ?? 0 };
    const angle = num(s.angle, -360, 360), width = num(s.width, 1, 5000), thick = num(s.thick, 1, 1000), count = num(s.count, 1, 20);
    if (angle !== undefined) st.angle = angle;
    if (width !== undefined) st.width = width;
    if (thick !== undefined) st.thick = thick;
    if (count !== undefined) st.count = Math.round(count);
    if (s.axis === 'seiten' || s.axis === 'obenunten') st.axis = s.axis;
    if (typeof s.note === 'string' && s.note.trim()) st.note = s.note.trim().slice(0, 60);
    if (SAW_KINDS.includes(s.kind)) {
      const k = num(s.kerf, 0, 50); if (k !== undefined) st.kerf = k;
      const mx = num(s.max, 1, 20); if (mx !== undefined) st.max = Math.round(mx);
    }
    if (s.kind === 'nachschnittsaege' || s.kind === 'horizontal') {
      const d = num(s.depth, 1, 5000), dn = num(s.depthN, 1, 20);
      if (dn !== undefined) st.depthN = Math.round(dn);
      else if (d !== undefined) st.depth = d;
      if (Array.isArray(s.sizes)) {
        const z = s.sizes.slice(0, 20).map((x) => num(x, 1, 5000)).filter((x): x is number => x !== undefined);
        if (z.length) st.sizes = z;
      }
    }
    if (s.kind === 'abtransport') {
      st.pick = (['alle', 'links', 'rechts', 'oben', 'unten', 'haupt', 'gesamt'] as const).includes(s.pick as BoardPick) ? s.pick : 'alle';
      const nr = num(s.nr, 1, 20);
      if (nr !== undefined) st.nr = Math.round(nr);
      if (Array.isArray(s.nrs)) {
        const ns = [...new Set(s.nrs.map((x: unknown) => Math.round(Number(x))).filter((x: number) => Number.isFinite(x) && x >= 1 && x <= 20))].sort((a, b) => a - b);
        if (ns.length) { st.nrs = ns; delete st.nr; }
      }
      const mk = new Set(MOVE_KINDS.map((m) => m.id));
      st.moves = (Array.isArray(s.moves) ? s.moves : []).slice(0, 30).filter((m) => m && mk.has(m.kind)).map((m) => {
        const lim = m.kind === 'kippen' || m.kind === 'drehen' ? 360 : m.kind === 'warten' ? 600 : 100000;
        const mv: Move = { kind: m.kind, d: num(m.d, m.kind === 'warten' ? 0 : -lim, lim) ?? moveInfo(m.kind).d };
        const v = num(m.v, m.kind === 'kippen' || m.kind === 'drehen' ? 0.05 : 0.1, 1000);
        if (v !== undefined && m.kind !== 'warten') mv.v = v;
        if (m.kind === 'quer' && (m.dir === 'links' || m.dir === 'rechts')) mv.dir = m.dir;
        if (m.kind === 'quer' || m.kind === 'laengs') { const a = num(m.a, -80, 80); if (a) mv.a = a; }
        if (m.kind === 'fallen' && m.fall === 'ebene') mv.fall = 'ebene';
        if (m.kind === 'fallen' && m.fall === 'je') {
          mv.fall = 'je';
          mv.ds = (Array.isArray(m.ds) ? m.ds : []).slice(0, 12).map((x) => num(x, -lim, lim) ?? mv.d);
          if (!mv.ds.length) mv.ds = [mv.d];
        }
        return mv;
      });
    }
    if (Array.isArray(s.boards)) {
      const b = s.boards.slice(0, 20).map((x) => {
        const n = s.kind === 'seitenware' ? num(x?.n, 1, 6) : undefined;
        const nn = n !== undefined ? Math.round(n) : 1;
        const ns = nn > 1 && Array.isArray(x?.ns) ? x.ns.slice(0, nn - 1).map((z: unknown) => num(z, 1, 5000)).filter((z: number | undefined): z is number => z !== undefined) : [];
        return { t: num(x?.t, 1, 1000) ?? 25, ...(num(x?.w, 1, 5000) !== undefined ? { w: num(x?.w, 1, 5000)! } : {}), ...(nn > 1 ? { n: nn } : {}), ...(ns.length ? { ns } : {}) };
      });
      if (b.length) st.boards = b;
    }
    if (s.kind === 'profilieren') { const off = num(s.off, 0, 2000); if (off) st.off = off; }
    steps.push(st);
  });
  return steps.length || keepEmpty ? { steps } : undefined;
}

// ---------- Querschnitt ----------

export type P2 = [number, number];
export type PieceKind = 'main' | 'side' | 'board';
export interface Piece {
  pts: P2[];
  kind: PieceKind;
  /** Seitenware: Nummer des Schritts (in Reihenfolge der Werkzeuge), der sie abgetrennt hat */
  from?: number;
}
/** 0.151: Seitenbretter, die ein Schritt „Abtransport“ aus dem Querschnitt `s` abwirft (Nummern in s.pieces) */
/** 0.193: ist Teil/Brett Nr. `n` gewählt? (nichts gewählt = alle) */
const wanted = (st: ProcessStep, n: number) => (st.nrs?.length ? st.nrs.includes(n) : !st.nr || st.nr === n);

export function ejected(s: Section, st: ProcessStep): number[] {
  if (st.kind !== 'abtransport') return [];
  const cen = s.pieces.map((p) => centroid(p.pts));
  const groups = new Map<string, number[]>();
  s.pieces.forEach((p, j) => {
    if (p.kind !== 'side') return;
    const [cx, cy] = cen[j];
    const g = Math.abs(cx) >= Math.abs(cy) ? (cx < 0 ? 'links' : 'rechts') : (cy < 0 ? 'unten' : 'oben');
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(j);
  });
  const out: number[] = [];
  // 0.192: Hauptware – Teile von links nach rechts, dann von unten nach oben (Nr. 1 = links unten)
  if (st.pick === 'haupt' || st.pick === 'gesamt') {
    const main = s.pieces.map((p, j) => (p.kind === 'side' ? -1 : j)).filter((j) => j >= 0)
      .sort((x, y) => (Math.abs(cen[x][0] - cen[y][0]) > 1 ? cen[x][0] - cen[y][0] : cen[x][1] - cen[y][1]));
    main.forEach((j, k) => { if (st.pick === 'gesamt' || wanted(st, k + 1)) out.push(j); });
    if (st.pick === 'haupt') return out.sort((a, b) => a - b);
  }
  for (const [g, list] of groups) {
    if (st.pick && st.pick !== 'alle' && st.pick !== 'gesamt' && st.pick !== g) continue;
    const i = g === 'links' || g === 'rechts' ? 0 : 1;
    // von außen nach innen
    list.sort((x, y) => Math.abs(cen[y][i]) - Math.abs(cen[x][i]));
    list.forEach((j, k) => { if (st.pick === 'gesamt' || wanted(st, k + 1)) out.push(j); });
  }
  return out.sort((a, b) => a - b);
}

export const centroid = (pts: P2[]): P2 => [pts.reduce((t, q) => t + q[0], 0) / pts.length, pts.reduce((t, q) => t + q[1], 0) / pts.length];

export interface Section {
  /** noch rund (keine Fläche angespant) – dann zeigt die Grafik einen Kegelstumpf */
  round: boolean;
  bark: boolean;
  /** gedreht um so viele Grad (fürs Rindenbild solange rund) */
  angle: number;
  pieces: Piece[];
  /** so viel Fläche ist bis hierher weggespant (mm²) – für Phase 2 (Verschnitt) */
  chips: number;
}

/** Kreis als Vieleck */
export function circle(r: number, n = 48): P2[] {
  return Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [r * Math.cos(a), r * Math.sin(a)] as P2; });
}

/** Konvexes Vieleck auf die Halbebene a·u + b·v ≤ c beschneiden (Sutherland–Hodgman) */
export function clipHalf(pts: P2[], a: number, b: number, c: number): P2[] {
  const out: P2[] = [];
  const f = (p: P2) => a * p[0] + b * p[1] - c;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const fp = f(p), fq = f(q);
    if (fp <= 1e-9) out.push(p);
    if ((fp < -1e-9 && fq > 1e-9) || (fp > 1e-9 && fq < -1e-9)) {
      const t = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out.length >= 3 ? out : [];
}

export const area = (pts: P2[]): number => {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; s += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(s) / 2;
};
const rot = (p: P2, deg: number): P2 => {
  const r = (-deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
};
/** Koordinate entlang der Achse des Werkzeugs: u (seiten) oder v (oben/unten) */
const ax = (axis: StepAxis | undefined) => (axis === 'obenunten' ? 1 : 0);
/** Ausdehnung der Hauptware entlang einer Achse */
function extent(pieces: Piece[], i: number): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const p of pieces) if (p.kind !== 'side') for (const q of p.pts) { lo = Math.min(lo, q[i]); hi = Math.max(hi, q[i]); }
  return lo <= hi ? [lo, hi] : [0, 0];
}
/** Stück an der Linie x_i = c teilen: [Teil ≤ c, Teil ≥ c] */
function split(pts: P2[], i: number, c: number): [P2[], P2[]] {
  const a = i === 0 ? 1 : 0, b = i === 0 ? 0 : 1;
  return [clipHalf(pts, a, b, c), clipHalf(pts, -a, -b, -c)];
}

/**
 * Querschnitte des Stamms nach jedem Schritt: Ergebnis[0] = roh, Ergebnis[k] = nach den ersten k Schritten.
 * `dia` = Durchmesser, mit dem gerechnet wird (Mitte des Stamms).
 */
export function sections(steps: ProcessStep[], dia: number): Section[] {
  steps = sortedSteps(steps);
  let s: Section = { round: true, bark: true, angle: 0, pieces: [{ pts: circle(dia / 2), kind: 'main' }], chips: 0 };
  const out: Section[] = [s];
  steps.forEach((st, k) => {
    s = applyStep(s, st);
    s = { ...s, pieces: s.pieces.map((p) => (p.kind === 'side' && p.from === undefined ? { ...p, from: k } : p)) };
    out.push(s);
  });
  return out;
}

export function applyStep(s: Section, st: ProcessStep): Section {
  const i = ax(st.axis);
  const a = i === 0 ? 1 : 0, b = i === 0 ? 0 : 1;
  const keepArea = (ps: Piece[]) => ps.reduce((t, p) => t + area(p.pts), 0);
  const before = keepArea(s.pieces);
  let pieces = s.pieces, round = s.round, bark = s.bark, angle = s.angle;
  switch (st.kind) {
    case 'eindrehen': {
      const g = st.angle ?? 0;
      angle += g;
      pieces = pieces.map((p) => ({ ...p, pts: p.pts.map((q) => rot(q, g)) }));
      break;
    }
    case 'entrinden': bark = false; break;
    case 'vorschnitt': case 'nachschnitt': {
      const h = (st.width ?? 200) / 2;
      pieces = pieces.map((p) => (p.kind === 'side' ? p : { ...p, pts: clipHalf(clipHalf(p.pts, a, b, h), -a, -b, h) })).filter((p) => p.pts.length);
      round = false;
      break;
    }
    case 'profilieren': {
      // 0.149: je Seitenbrett (von außen nach innen) eine Zone mit eigener Dicke; darin bleibt nur seine Höhe stehen
      const [lo, hi] = extent(pieces, i);
      const boards = stepBoards(st);
      const j = 1 - i, c = j === 0 ? 1 : 0, d = j === 0 ? 0 : 1;
      const trim = (q: P2[], w: number) => clipHalf(clipHalf(q, c, d, w / 2), -c, -d, w / 2);
      const next: Piece[] = [];
      for (const p of pieces) {
        if (p.kind === 'side') { next.push(p); continue; }
        // 0.308: äußere Bretter hat schon ein Aggregat davor profiliert – deren Zonen bleiben, wie sie sind
        const off = st.off ?? 0;
        if (off > 0) {
          const us = p.pts.map((x) => x[i]);
          if (Math.max(...us) <= lo + off + 0.01 || Math.min(...us) >= hi - off - 0.01) { next.push(p); continue; }
        }
        let rest = p.pts;
        let a = lo + off, b = hi - off;
        const k = kerfOf(st);
        for (const bd of boards) {
          const w = bd.w ?? 100;
          if (a + bd.t + k >= b - bd.t - k) break; // kein Platz mehr
          const [l, r1] = split(rest, i, a + bd.t);
          const [m, r] = split(r1, i, b - bd.t);
          for (const q of [trim(l, w), trim(r, w)]) if (q.length) next.push({ kind: p.kind, pts: q });
          // 0.161: der Streifen für die Schnittfuge gehört zur nächsten Zone (die Säge macht ihn zu Spänen)
          rest = m; a += bd.t + k; b -= bd.t + k;
        }
        if (rest.length) next.push({ kind: p.kind, pts: rest });
      }
      pieces = next;
      round = false;
      break;
    }
    case 'seitenware': {
      // Seitenbretter (von außen nach innen, je eigene Dicke) abtrennen
      const [lo, hi] = extent(pieces, i);
      const bs = stepBoards(st);
      const k = kerfOf(st);
      const cuts: Gap[] = [];
      /** 0.174: Bänder der Bretter (beide Seiten) mit ihrer Teilezahl fürs Schlitzen */
      const bands: [number, number, number, number[]?][] = [];
      let a = lo, b = hi;
      // 0.161: nach jedem Brett (nach innen) geht die Schnittfuge verloren
      for (const bd of bs) {
        const t = bd.t;
        if (a + t + k >= b - t - k) break;
        cuts.push([a + t, a + t + k], [b - t - k, b - t]);
        bands.push([a, a + t, bd.n ?? 1, bd.ns], [b - t, b, bd.n ?? 1, bd.ns]);
        a += t + k; b -= t + k;
      }
      const inner: [number, number] = [a, b];
      const midOf = (q: P2[], ax: number) => (Math.min(...q.map((x) => x[ax])) + Math.max(...q.map((x) => x[ax]))) / 2;
      const oldSide = new Set(pieces.filter((p) => p.kind === 'side'));
      pieces = cutAll(pieces, i, cuts, (q) => {
        const m = midOf(q, i);
        return m < inner[0] || m > inner[1] ? 'side' : undefined;
      });
      // 0.174 (Basti): Seitenbretter schlitzen – quer zur Dicke in n gleiche Teile
      if (bands.some((x) => x[2] > 1)) {
        const j = 1 - i;
        pieces = pieces.flatMap((p) => {
          if (p.kind !== 'side' || oldSide.has(p)) return [p];
          const m = midOf(p.pts, i);
          const band = bands.find(([b0, b1]) => m >= b0 - 0.01 && m <= b1 + 0.01);
          const n = band?.[2] ?? 1;
          if (n < 2) return [p];
          const vs = p.pts.map((x) => x[j]);
          const p0 = Math.min(...vs), p1 = Math.max(...vs);
          let gaps: Gap[];
          if (band?.[3]?.length) {
            // 0.177: eigene Breiten je Teil (von unten/links), Rest = letztes Teil
            gaps = [];
            let at = p0;
            for (const z of band[3].slice(0, n - 1)) { at += z; if (at + k >= p1 - 1) break; gaps.push([at, at + k]); at += k; }
            if (!gaps.length) return [p];
          } else {
            const w = (p1 - p0 - (n - 1) * k) / n;
            if (w <= 0) return [p];
            gaps = Array.from({ length: n - 1 }, (_, g) => { const c = p0 + (g + 1) * w + g * k; return [c, c + k] as Gap; });
          }
          return cutAll([{ ...p, kind: 'main' }], j, gaps, () => 'side').map((q) => ({ ...q, kind: 'side' as const }));
        });
      }
      round = false;
      break;
    }
    case 'nachschnittsaege': case 'horizontal': {
      const [lo, hi] = extent(pieces, i);
      const n = Math.max(1, st.count ?? 2);
      const kf = kerfOf(st);
      // 0.161: gleiche Teile – die Schnittfugen gehen vom Ganzen ab
      const w = (hi - lo - (n - 1) * kf) / n;
      let cuts: Gap[] = Array.from({ length: n - 1 }, (_, k) => { const c = lo + (k + 1) * w + k * kf; return [c, c + kf] as Gap; });
      // 0.156: eigene Maße je Stück (von links/unten), Rest = letztes Stück
      if (st.sizes?.length) {
        cuts = [];
        let at = lo;
        for (const z of st.sizes) { at += z; if (at + kf >= hi - 1) break; cuts.push([at, at + kf]); at += kf; }
      }
      const many = cuts.length > 0;
      // 0.156: Tiefe – nur Stücke, die von den Seiten her (quer zu den Schnitten) erreicht werden
      const j = 1 - i;
      const [lj, hj] = extent(pieces, j);
      const mid = (p: Piece) => { const v = p.pts.map((q) => q[j]); return (Math.min(...v) + Math.max(...v)) / 2; };
      let reach: (p: Piece) => boolean = () => true;
      if (st.depthN) {
        const main = pieces.filter((p) => p.kind !== 'side').sort((a, b) => mid(a) - mid(b));
        const lowSet = new Set<Piece>(), highSet = new Set<Piece>();
        // Stücke mit (fast) gleicher Lage quer gehören zu einer Spalte
        const cols: Piece[][] = [];
        for (const p of main) { const last = cols[cols.length - 1]; if (last && Math.abs(mid(last[0]) - mid(p)) < 1) last.push(p); else cols.push([p]); }
        cols.slice(0, st.depthN).forEach((c) => c.forEach((p) => lowSet.add(p)));
        cols.slice(Math.max(0, cols.length - st.depthN)).forEach((c) => c.forEach((p) => highSet.add(p)));
        reach = (p) => lowSet.has(p) || highSet.has(p);
      } else if (st.depth) {
        const d = st.depth;
        reach = (p) => { const m = mid(p); return m <= lj + d || m >= hj - d; };
      }
      const hit = pieces.filter((p) => p.kind !== 'side' && reach(p));
      const rest = pieces.filter((p) => !hit.includes(p));
      pieces = [...rest, ...cutAll(hit, i, cuts, () => (many ? 'board' : undefined))];
      round = false;
      break;
    }
    case 'messung': break;
    case 'abtransport': {
      const gone = new Set(ejected(s, st));
      return { round, bark, angle, pieces: pieces.filter((_, j) => !gone.has(j)), chips: s.chips };
    }
  }
  return { round, bark, angle, pieces, chips: s.chips + Math.max(0, before - keepArea(pieces)) };
}

/** 0.161: Schnitt mit Schnittfuge – alles zwischen [von, bis] (quer zur Achse i) wird zu Spänen */
type Gap = [number, number];
/** Alle Stücke der Hauptware an den Fugen `cuts` teilen; `kindOf` gibt die neue Art (undefined = bleibt) */
function cutAll(pieces: Piece[], i: number, cuts: Gap[], kindOf: (q: P2[]) => PieceKind | undefined): Piece[] {
  const out: Piece[] = [];
  const a = i === 0 ? 1 : 0, b = i === 0 ? 0 : 1;
  for (const p of pieces) {
    if (p.kind === 'side') { out.push(p); continue; }
    let parts: P2[][] = [p.pts];
    for (const [g0, g1] of [...cuts].sort((x, y) => x[0] - y[0])) {
      parts = parts.flatMap((q) => (g1 > g0 ? [clipHalf(q, a, b, g0), clipHalf(q, -a, -b, -g1)] : split(q, i, g0))).filter((q) => q.length >= 3);
    }
    // 0.149: auch ungeteilte Stücke einordnen (z. B. vom Profilieraggregat schon getrennte Brett-Zonen)
    for (const q of parts) out.push({ pts: q, kind: cuts.length ? kindOf(q) ?? p.kind : p.kind });
  }
  return out;
}

/** Bearbeitung einer Position: eigene Werte der Anlage, sonst der Vorschlag aus dem Katalog (0.145) */
export const itemProcess = (own: ProcessDef | undefined, catalog: ProcessDef | undefined): ProcessDef | undefined => (own ? withCatalogMax(own, catalog) : catalog);

/**
 * 0.199 (Basti): die Grenze „Maschine kann höchstens …“ gehört zur Maschine im Katalog – sie gilt immer, auch wenn die
 * Anlage eigene Werte hat. Je Funktion: gleiche Funktion im Katalog (gleiche id, sonst gleiche Art und Seite, sonst gleiche Art).
 */
export function withCatalogMax(own: ProcessDef, catalog: ProcessDef | undefined): ProcessDef {
  const cat = catalog?.steps ?? [];
  const steps = own.steps.map((st) => {
    if (!SAW_KINDS.includes(st.kind)) return st;
    const c = cat.find((x) => x.id === st.id && x.kind === st.kind)
      ?? cat.find((x) => x.kind === st.kind && (x.axis ?? 'seiten') === (st.axis ?? 'seiten'))
      ?? cat.find((x) => x.kind === st.kind);
    const { max: _old, ...rest } = st;
    return c?.max ? { ...rest, max: c.max } : rest;
  });
  return { ...own, steps };
}

/** Schritte in der Reihenfolge, in der der Stamm an den Werkzeugen vorbeikommt (gleiche Lage: wie in der Liste) */
export const sortedSteps = (steps: ProcessStep[]): ProcessStep[] =>
  steps.map((s, i) => ({ s, i })).sort((x, y) => x.s.at - y.s.at || x.i - y.i).map((x) => x.s);
