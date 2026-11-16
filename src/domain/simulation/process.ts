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
  | 'eindrehen' | 'entrinden' | 'vorschnitt' | 'nachschnitt' | 'profilieren' | 'seitenware' | 'nachschnittsaege' | 'horizontal' | 'messung';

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
  axis?: StepAxis;
  /** freie Bezeichnung, z. B. „VPM 1“ */
  note?: string;
}

export interface Board { t: number; w?: number }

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
  { id: 'seitenware', label: 'Seitenwaresäge', hint: 'Seitenbretter abtrennen – sie laufen zur Seite weg', axis: 'seiten' },
  { id: 'nachschnittsaege', label: 'Nachschnittsäge', hint: 'Hauptware in Teile auftrennen', axis: 'seiten' },
  { id: 'horizontal', label: 'Horizontalkreissäge', hint: 'Hauptware waagrecht auftrennen (z. B. Kreuzholz)', axis: 'obenunten' },
  { id: 'messung', label: 'Messung', hint: 'Vermessen – wird nur angezeigt, ändert nichts', axis: 'seiten' },
];
export const stepLabel = (k: StepKind) => STEP_KINDS.find((x) => x.id === k)?.label ?? k;

/** Werte eines neuen Schritts */
export function newStep(kind: StepKind, id: string, at: number): ProcessStep {
  const axis = STEP_KINDS.find((x) => x.id === kind)?.axis ?? 'seiten';
  const base: ProcessStep = { id, kind, at };
  switch (kind) {
    case 'eindrehen': return { ...base, angle: 90 };
    case 'vorschnitt': case 'nachschnitt': return { ...base, axis, width: 200 };
    case 'profilieren': return { ...base, axis, boards: [{ t: 25, w: 100 }] };
    case 'seitenware': return { ...base, axis, boards: [{ t: 25 }] };
    case 'nachschnittsaege': return { ...base, axis, count: 2 };
    case 'horizontal': return { ...base, axis, count: 2 };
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
    if (Array.isArray(s.boards)) {
      const b = s.boards.slice(0, 20).map((x) => ({ t: num(x?.t, 1, 1000) ?? 25, ...(num(x?.w, 1, 5000) !== undefined ? { w: num(x?.w, 1, 5000)! } : {}) }));
      if (b.length) st.boards = b;
    }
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
        let rest = p.pts;
        let a = lo, b = hi;
        for (const bd of boards) {
          const w = bd.w ?? 100;
          if (a + bd.t >= b - bd.t) break; // kein Platz mehr
          const [l, r1] = split(rest, i, a + bd.t);
          const [m, r] = split(r1, i, b - bd.t);
          for (const q of [trim(l, w), trim(r, w)]) if (q.length) next.push({ kind: p.kind, pts: q });
          rest = m; a += bd.t; b -= bd.t;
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
      const ts = stepBoards(st).map((x) => x.t);
      const cuts: number[] = [];
      let a = lo, b = hi;
      for (const t of ts) { if (a + t >= b - t) break; a += t; b -= t; cuts.push(a, b); }
      const inner: [number, number] = [a, b];
      pieces = cutAll(pieces, i, cuts, (q) => {
        const m = (Math.min(...q.map((x) => x[i])) + Math.max(...q.map((x) => x[i]))) / 2;
        return m < inner[0] || m > inner[1] ? 'side' : undefined;
      });
      round = false;
      break;
    }
    case 'nachschnittsaege': case 'horizontal': {
      const [lo, hi] = extent(pieces, i);
      const n = Math.max(1, st.count ?? 2);
      const cuts = Array.from({ length: n - 1 }, (_, k) => lo + ((k + 1) * (hi - lo)) / n);
      pieces = cutAll(pieces, i, cuts, () => (n > 1 ? 'board' : undefined));
      round = false;
      break;
    }
    case 'messung': break;
  }
  return { round, bark, angle, pieces, chips: s.chips + Math.max(0, before - keepArea(pieces)) };
}

/** Alle Stücke der Hauptware an den Linien x_i = cuts teilen; `kindOf` gibt die neue Art (undefined = bleibt) */
function cutAll(pieces: Piece[], i: number, cuts: number[], kindOf: (q: P2[]) => PieceKind | undefined): Piece[] {
  const out: Piece[] = [];
  for (const p of pieces) {
    if (p.kind === 'side') { out.push(p); continue; }
    let parts: P2[][] = [p.pts];
    for (const c of [...cuts].sort((x, y) => x - y)) parts = parts.flatMap((q) => split(q, i, c)).filter((q) => q.length);
    // 0.149: auch ungeteilte Stücke einordnen (z. B. vom Profilieraggregat schon getrennte Brett-Zonen)
    for (const q of parts) out.push({ pts: q, kind: cuts.length ? kindOf(q) ?? p.kind : p.kind });
  }
  return out;
}

/** Bearbeitung einer Position: eigene Werte der Anlage, sonst der Vorschlag aus dem Katalog (0.145) */
export const itemProcess = (own: ProcessDef | undefined, catalog: ProcessDef | undefined): ProcessDef | undefined => own ?? catalog;

/** Schritte in der Reihenfolge, in der der Stamm an den Werkzeugen vorbeikommt (gleiche Lage: wie in der Liste) */
export const sortedSteps = (steps: ProcessStep[]): ProcessStep[] =>
  steps.map((s, i) => ({ s, i })).sort((x, y) => x.s.at - y.s.at || x.i - y.i).map((x) => x.s);
