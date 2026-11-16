/**
 * 0.173 (Basti): 2D-Schnittbild – man zeichnet das Ergebnis (Hauptware + Seitenbretter) und die Bearbeitung der Linie
 * wird daraus automatisch eingestellt. Abtransport bleibt außen vor.
 *
 * Schnittbild im Querschnitt (Blick in Förderrichtung, u = quer, v = oben, mm ab Stammmitte):
 *  - Hauptware (Kantholz) w × h, aufgeteilt in nu Teile in der Breite und nv Teile in der Höhe (gleich groß, Fugen gehen ab)
 *  - Seitenbretter links/rechts (lr) und oben/unten (tb), je Brett Dicke t und Höhe w, von außen nach innen
 *  - eine Schnittfuge für alle Sägen
 *
 * Daraus wird eine Reihenfolge von Arbeitsgängen (Ops) wie in einer Profilierlinie:
 *  1. Spaner links/rechts → Profilieraggregat → Seitenwaresäge (Bretter links/rechts)
 *  2. (Eindrehen 90°, falls die Linie dafür eine Drehvorrichtung hat – sonst arbeiten die Werkzeuge oben/unten)
 *  3. Spaner oben/unten → Profilieraggregat → Seitenwaresäge (Bretter oben/unten)
 *  4. Nachschnittsäge / Horizontalkreissäge (Hauptware auftrennen)
 * Die Ops werden den Funktionen der Maschinen in Durchlaufreihenfolge zugeordnet (beste Übereinstimmung, wie ein Diff).
 * Reine Rechenregeln, keine Grafik.
 */
import { newStep, sortedSteps, type ProcessDef, type ProcessStep, type StepAxis, type StepKind } from './process';

export interface PatBoard { t: number; w: number }
export interface CutPattern {
  /** Hauptware: Breite (quer) × Höhe in mm */
  w: number;
  h: number;
  /** Teile in der Breite / in der Höhe */
  nu: number;
  nv: number;
  /** Seitenbretter links/rechts und oben/unten, von außen nach innen */
  lr: PatBoard[];
  tb: PatBoard[];
  /** Schnittfuge aller Sägen (mm) */
  kerf: number;
}

export const PATTERN_DEFAULT: CutPattern = { w: 150, h: 200, nu: 2, nv: 1, lr: [{ t: 25, w: 150 }], tb: [], kerf: 4 };

const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const cleanBoards = (v: unknown): PatBoard[] =>
  (Array.isArray(v) ? v : []).slice(0, 6).map((b) => ({ t: clamp(b?.t, 5, 300, 25), w: clamp(b?.w, 10, 2000, 150) }));

export function cleanPattern(v: Partial<CutPattern> | undefined): CutPattern {
  const d = PATTERN_DEFAULT;
  if (!v || typeof v !== 'object') return { ...d, lr: d.lr.map((b) => ({ ...b })), tb: [] };
  return {
    w: clamp(v.w, 10, 2000, d.w),
    h: clamp(v.h, 10, 2000, d.h),
    nu: Math.round(clamp(v.nu, 1, 20, d.nu)),
    nv: Math.round(clamp(v.nv, 1, 20, d.nv)),
    lr: v.lr === undefined ? d.lr.map((b) => ({ ...b })) : cleanBoards(v.lr),
    tb: cleanBoards(v.tb),
    kerf: clamp(v.kerf, 0, 50, d.kerf),
  };
}

/** Abstand der Spanerflächen: Hauptware + alle Bretter + Fugen einer Seite (beidseitig) */
export const spanWidth = (inner: number, boards: PatBoard[], kerf: number) => inner + 2 * boards.reduce((t, b) => t + b.t + kerf, 0);

/** Maß jedes Teils der Hauptware, wenn sie in n gleiche Teile aufgetrennt wird */
export const pieceSize = (total: number, n: number, kerf: number) => (total - (n - 1) * kerf) / n;

// ---------- Arbeitsgänge ----------

export type OpGroup = 'spaner' | 'profilieren' | 'seitenware' | 'saege' | 'eindrehen';
export interface Op {
  group: OpGroup;
  /** Wofür (für Hinweise), z. B. „Spaner links/rechts“ */
  label: string;
  /** bevorzugte Art (bei Gleichstand) */
  prefer?: StepKind;
  /** Werte in einen vorhandenen Schritt schreiben (id, at, note bleiben) */
  fill(st: ProcessStep): ProcessStep;
}

const GROUP_OF: Partial<Record<StepKind, OpGroup>> = {
  vorschnitt: 'spaner', nachschnitt: 'spaner', profilieren: 'profilieren', seitenware: 'seitenware',
  nachschnittsaege: 'saege', horizontal: 'saege', eindrehen: 'eindrehen',
};
export const groupOf = (k: StepKind): OpGroup | undefined => GROUP_OF[k];

/** Felder, die ein Schnittbild-Schritt nicht mitnimmt (alte Werte einer anderen Einstellung) */
function base(st: ProcessStep): ProcessStep {
  const { id, kind, at, note } = st;
  return { id, kind, at, ...(note ? { note } : {}) };
}

/**
 * Arbeitsgänge für ein Schnittbild. `turn` = zwischen den beiden Seiten wird um 90° eingedreht
 * (dann arbeiten alle Werkzeuge links/rechts; sonst die zweite Seite oben/unten).
 */
export function patternOps(p: CutPattern, turn: boolean): Op[] {
  const k = p.kerf;
  const ops: Op[] = [];
  const side = (boards: PatBoard[], axis: StepAxis, inner: number, where: string, spanPrefer: StepKind) => {
    ops.push({
      group: 'spaner', label: `Spaner ${where}`, prefer: spanPrefer,
      fill: (st) => ({ ...base(st), axis, width: spanWidth(inner, boards, k) }),
    });
    if (!boards.length) return;
    ops.push({
      group: 'profilieren', label: `Profilieraggregat ${where}`,
      fill: (st) => ({ ...base(st), axis, boards: boards.map((b) => ({ t: b.t, w: b.w })), kerf: k }),
    });
    ops.push({
      group: 'seitenware', label: `Seitenwaresäge ${where}`,
      fill: (st) => ({ ...base(st), axis, boards: boards.map((b) => ({ t: b.t })), kerf: k }),
    });
  };
  side(p.lr, 'seiten', p.w, 'links/rechts', 'vorschnitt');
  if (turn) ops.push({ group: 'eindrehen', label: 'Eindrehen 90°', fill: (st) => ({ ...base(st), angle: 90 }) });
  side(p.tb, turn ? 'seiten' : 'obenunten', p.h, 'oben/unten', 'nachschnitt');
  // nach dem Eindrehen liegt die Breite des Schnittbilds senkrecht
  const split = (n: number, patAxisU: boolean, what: string) => {
    if (n < 2) return;
    const vertical = patAxisU !== turn; // Schnitte senkrecht = Positionen quer (u)
    const axis: StepAxis = vertical ? 'seiten' : 'obenunten';
    ops.push({
      group: 'saege', label: what, prefer: vertical ? 'nachschnittsaege' : 'horizontal',
      fill: (st) => ({ ...base(st), axis, count: n, kerf: k }),
    });
  };
  split(p.nu, true, `Hauptware in ${p.nu} Teile (Breite)`);
  split(p.nv, false, `Hauptware in ${p.nv} Teile (Höhe)`);
  return ops;
}

/** Ideale Schritte für die Vorschau (ohne Eindrehen, im Blick des Schnittbilds) */
export function patternSteps(p: CutPattern): ProcessStep[] {
  const kindFor: Record<OpGroup, StepKind> = { spaner: 'vorschnitt', profilieren: 'profilieren', seitenware: 'seitenware', saege: 'nachschnittsaege', eindrehen: 'eindrehen' };
  return patternOps(p, false).map((op, i) => op.fill(newStep(op.prefer ?? kindFor[op.group], `p${i}`, i)));
}

// ---------- Zuordnung zur Linie ----------

/** Eine Funktion einer Maschine der Linie (Durchlaufreihenfolge) */
export interface LineFn { uid: string; step: ProcessStep }

export interface Assignment {
  /** neue Bearbeitung je Position (nur geänderte) */
  procs: Map<string, ProcessDef>;
  /** zugeordnet: Position, Art, wofür */
  done: { uid: string; kind: StepKind; label: string; step: ProcessStep }[];
  /** Arbeitsgänge ohne passende Funktion in der Linie */
  missing: string[];
  /** Funktionen, die das Schnittbild nicht braucht (werden entfernt) */
  removed: { uid: string; kind: StepKind }[];
  /** mit Eindrehen um 90° zwischen den Seiten */
  turn: boolean;
}

/** Beste Zuordnung Ops → Funktionen (gewichtete längste gemeinsame Folge) */
function align(fns: LineFn[], ops: Op[]): { pairs: [number, number][]; score: number } {
  const n = fns.length, m = ops.length;
  const W = (i: number, j: number) => {
    if (groupOf(fns[i].step.kind) !== ops[j].group) return -1;
    return 100 + (ops[j].prefer === fns[i].step.kind ? 1 : 0);
  };
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    const w = W(i, j);
    dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1], w >= 0 ? w + dp[i + 1][j + 1] : -Infinity);
  }
  const pairs: [number, number][] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    const w = W(i, j);
    if (w >= 0 && dp[i][j] === w + dp[i + 1][j + 1]) { pairs.push([i, j]); i++; j++; }
    else if (dp[i][j] === dp[i + 1][j]) i++;
    else j++;
  }
  return { pairs, score: dp[0][0] };
}

/**
 * Schnittbild auf die Linie übertragen. `stations` in Durchlaufreihenfolge, `proc` = aktuelle Bearbeitung je Position.
 * Abtransport, Messung und Entrinden bleiben unberührt.
 */
export function assignPattern(p: CutPattern, stations: { uid: string }[], proc: Map<string, ProcessDef | undefined>): Assignment {
  const fns: LineFn[] = [];
  for (const st of stations) for (const step of sortedSteps(proc.get(st.uid)?.steps ?? [])) if (groupOf(step.kind)) fns.push({ uid: st.uid, step });
  const hasTurn = fns.some((f) => f.step.kind === 'eindrehen');
  const tries = [false, ...(hasTurn ? [true] : [])].map((turn) => {
    const ops = patternOps(p, turn);
    const a = align(fns, ops);
    return { turn, ops, ...a, missing: ops.length - a.pairs.length };
  });
  // weniger Fehlendes zuerst, dann mehr Punkte; Gleichstand → mit Eindrehen (so arbeiten Profilierlinien)
  tries.sort((x, y) => x.missing - y.missing || y.score - x.score || Number(y.turn) - Number(x.turn));
  const best = tries[0];

  const byFn = new Map<number, number>(best.pairs.map(([i, j]) => [i, j]));
  const newSteps = new Map<number, ProcessStep | null>();
  const done: Assignment['done'] = [], removed: Assignment['removed'] = [];
  fns.forEach((f, i) => {
    const j = byFn.get(i);
    if (j !== undefined) {
      const step = best.ops[j].fill(f.step);
      newSteps.set(i, step);
      done.push({ uid: f.uid, kind: f.step.kind, label: best.ops[j].label, step });
    } else if (f.step.kind === 'eindrehen') {
      // nicht gebrauchtes Eindrehen bleibt, dreht aber nicht (vor dem ersten Schnitt egal, danach würde es verdrehen)
      newSteps.set(i, { ...f.step, angle: 0 });
    } else {
      newSteps.set(i, null);
      removed.push({ uid: f.uid, kind: f.step.kind });
    }
  });
  const procs = new Map<string, ProcessDef>();
  for (const st of stations) {
    const cur = proc.get(st.uid);
    if (!cur?.steps.length) continue;
    let changed = false;
    const steps: ProcessStep[] = [];
    for (const step of cur.steps) {
      const i = fns.findIndex((f) => f.step === step);
      if (i < 0) { steps.push(step); continue; }
      const nx = newSteps.get(i);
      if (nx === null) { changed = true; continue; }
      if (nx && JSON.stringify(nx) !== JSON.stringify(step)) changed = true;
      steps.push(nx ?? step);
    }
    if (changed) procs.set(st.uid, { steps });
  }
  const used = new Set(best.pairs.map(([, j]) => j));
  return { procs, done, missing: best.ops.filter((_, j) => !used.has(j)).map((o) => o.label), removed, turn: best.turn };
}

// ---------- Prüfen ----------

/** Rechtecke des Schnittbilds (Soll-Maße) im Querschnitt: [u0, v0, u1, v1] und Art */
export function patternRects(p: CutPattern): { r: [number, number, number, number]; kind: 'main' | 'side' }[] {
  const out: { r: [number, number, number, number]; kind: 'main' | 'side' }[] = [];
  const k = p.kerf, W = p.w / 2, H = p.h / 2;
  const pu = pieceSize(p.w, p.nu, k), pv = pieceSize(p.h, p.nv, k);
  for (let a = 0; a < p.nu; a++) for (let b = 0; b < p.nv; b++) {
    const u0 = -W + a * (pu + k), v0 = -H + b * (pv + k);
    out.push({ r: [u0, v0, u0 + pu, v0 + pv], kind: 'main' });
  }
  // links/rechts: von innen nach außen aufbauen (Liste ist von außen nach innen)
  let off = W;
  for (const b of [...p.lr].reverse()) {
    off += k;
    out.push({ r: [off, -b.w / 2, off + b.t, b.w / 2], kind: 'side' }, { r: [-off - b.t, -b.w / 2, -off, b.w / 2], kind: 'side' });
    off += b.t;
  }
  off = H;
  for (const b of [...p.tb].reverse()) {
    off += k;
    out.push({ r: [-b.w / 2, off, b.w / 2, off + b.t], kind: 'side' }, { r: [-b.w / 2, -off - b.t, b.w / 2, -off], kind: 'side' });
    off += b.t;
  }
  return out;
}

/** Kleinster Durchmesser, in den das Schnittbild ohne Baumkante passt (mm) */
export function minDiameter(p: CutPattern): number {
  let r = 0;
  for (const { r: [u0, v0, u1, v1] } of patternRects(p)) r = Math.max(r, Math.hypot(Math.max(Math.abs(u0), Math.abs(u1)), Math.max(Math.abs(v0), Math.abs(v1))));
  return 2 * r;
}

/** Hinweise zur Eingabe (zu viele Schnitte, Bretter oben/unten breiter als die Hauptware) */
export function patternWarnings(p: CutPattern): string[] {
  const w: string[] = [];
  const pu = pieceSize(p.w, p.nu, p.kerf), pv = pieceSize(p.h, p.nv, p.kerf);
  if (pu < 5 || pv < 5) w.push('Die Teile der Hauptware sind zu schmal für so viele Schnitte.');
  if (p.lr.length && p.tb.some((b) => b.w > p.w + 1)) w.push('Ein Brett oben/unten ist breiter als die Hauptware – nach dem Abtrennen der Bretter links/rechts ist dort kein Holz mehr.');
  return w;
}
