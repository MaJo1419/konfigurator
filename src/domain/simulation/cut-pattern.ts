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
import { cleanRoute } from '../route';
import { cleanProcess, newStep, overMax, sortedSteps, type ProcessDef, type ProcessStep, type StepAxis, type StepKind } from './process';

export interface PatBoard {
  t: number;
  w: number;
  /** 0.174: beim Abtrennen in n Teile schlitzen (links/rechts waagrecht, oben/unten senkrecht); fehlt = 1 */
  n?: number;
  /** 0.177 (Basti): eigene Breite je Teil beim Schlitzen (links/rechts von unten, oben/unten von links), Rest = letztes Teil; fehlt = gleich */
  ns?: number[];
  /** 0.308 (Basti): an dieser Maschine (Position uid) profiliert; fehlt = automatisch. Abgetrennt werden alle Bretter einer Seite an derselben Säge */
  pr?: string;
}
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
  /** 0.174: eigenes Maß je Teil (Breite von links / Höhe von unten); fehlt = gleich groß. Das letzte Teil bekommt immer den Rest */
  su?: number[];
  sv?: number[];
  /** 0.174: waagrecht nur die äußeren n Teile je Seite schlitzen (1–4); fehlt = komplett */
  hN?: number;
  /** 0.307 (Basti): je Block fest an eine Maschine (Position uid) statt automatisch; fehlt = automatisch */
  to?: Partial<Record<OpKey, string>>;
  /** 0.365 (Basti): weitere Drehungen 90° um die Längsachse, je fest an eine Maschine (auch „uid#2“ = 2. Durchgang) */
  turns?: string[];
}

/** 0.307: Blöcke des Schnittbilds, die man einer Maschine fest zuweisen kann */
/** Rundlauf (Basti 02.12.2026): `turn` = hier wird zwischen den Seiten 90° um die Längsachse gedreht */
export type OpKey = 'spLR' | 'prLR' | 'swLR' | 'spTB' | 'prTB' | 'swTB' | 'sU' | 'sV' | 'turn';
export const OP_KEYS: OpKey[] = ['spLR', 'prLR', 'swLR', 'spTB', 'prTB', 'swTB', 'sU', 'sV', 'turn'];

export const PATTERN_DEFAULT: CutPattern = { w: 150, h: 200, nu: 2, nv: 1, lr: [{ t: 25, w: 150 }], tb: [], kerf: 4 };

const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const cleanBoards = (v: unknown): PatBoard[] =>
  (Array.isArray(v) ? v : []).slice(0, 6).map((b) => {
    const n = Math.round(clamp(b?.n, 1, 4, 1));
    const ns = cleanSizes(b?.ns, n);
    const pr = typeof b?.pr === 'string' && b.pr ? b.pr : undefined;
    return { t: clamp(b?.t, 5, 300, 25), w: clamp(b?.w, 10, 2000, 150), ...(n > 1 ? { n } : {}), ...(ns ? { ns } : {}), ...(pr ? { pr } : {}) };
  });
function cleanSizes(v: unknown, n: number): number[] | undefined {
  return Array.isArray(v) && n > 1 ? Array.from({ length: n - 1 }, (_, i) => clamp(v[i], 5, 2000, 50)) : undefined;
}

export function cleanPattern(v: Partial<CutPattern> | undefined): CutPattern {
  const d = PATTERN_DEFAULT;
  if (!v || typeof v !== 'object') return { ...d, lr: d.lr.map((b) => ({ ...b })), tb: [] };
  const out: CutPattern = {
    w: clamp(v.w, 10, 2000, d.w),
    h: clamp(v.h, 10, 2000, d.h),
    nu: Math.round(clamp(v.nu, 1, 20, d.nu)),
    nv: Math.round(clamp(v.nv, 1, 20, d.nv)),
    lr: v.lr === undefined ? d.lr.map((b) => ({ ...b })) : cleanBoards(v.lr),
    tb: cleanBoards(v.tb),
    kerf: clamp(v.kerf, 0, 50, d.kerf),
  };
  const su = cleanSizes(v.su, out.nu), sv = cleanSizes(v.sv, out.nv);
  if (su) out.su = su;
  if (sv) out.sv = sv;
  const hN = Math.round(clamp(v.hN, 0, 4, 0));
  if (hN > 0 && out.nv > 1) out.hN = hN;
  if (v.to && typeof v.to === 'object') {
    const to: Partial<Record<OpKey, string>> = {};
    for (const k of OP_KEYS) { const u = (v.to as Record<string, unknown>)[k]; if (typeof u === 'string' && u) to[k] = u; }
    // 0.308: „Profilieren“ wird je Brett gewählt – alte Wahl für die ganze Seite auf die Bretter ohne eigene Wahl übertragen
    for (const [key, list] of [['prLR', out.lr], ['prTB', out.tb]] as const) {
      const u = to[key];
      if (!u) continue;
      for (const b of list) if (!b.pr) b.pr = u;
      delete to[key];
    }
    if (Object.keys(to).length) out.to = to;
  }
  if (Array.isArray(v.turns)) {
    const turns = v.turns.filter((u): u is string => typeof u === 'string' && !!u).slice(0, 8);
    if (turns.length) out.turns = turns;
  }
  return out;
}

/** 0.174: Maße aller Teile (das letzte = Rest) bei gesamt `total`, n Teilen und Fuge; eigene Maße oder gleich groß */
export function pieceSizes(total: number, n: number, kerf: number, sizes?: number[]): number[] {
  if (!sizes?.length || n < 2) return Array.from({ length: n }, () => pieceSize(total, n, kerf));
  const first = sizes.slice(0, n - 1);
  return [...first, total - first.reduce((a, b) => a + b, 0) - (n - 1) * kerf];
}

/** Abstand der Spanerflächen: Hauptware + alle Bretter + Fugen einer Seite (beidseitig) */
export const spanWidth = (inner: number, boards: PatBoard[], kerf: number) => inner + 2 * boards.reduce((t, b) => t + b.t + kerf, 0);

/** Maß jedes Teils der Hauptware, wenn sie in n gleiche Teile aufgetrennt wird */
export const pieceSize = (total: number, n: number, kerf: number) => (total - (n - 1) * kerf) / n;

// ---------- Arbeitsgänge ----------

export type OpGroup = 'spaner' | 'profilieren' | 'seitenware' | 'saege' | 'eindrehen';
export interface Op {
  group: OpGroup;
  /** 0.307: Block für die feste Zuweisung (Rundlauf: Eindrehen = `turn`) */
  key?: OpKey;
  /** 0.308: fest an diese Maschine (je Brett gewählt); sonst gilt `to[key]` */
  uid?: string;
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
  const { id, kind, at, note, max } = st;
  // 0.197: die Grenze der Maschine bleibt (gehört zur Maschine, nicht zum Schnittbild)
  return { id, kind, at, ...(note ? { note } : {}), ...(max ? { max } : {}) };
}

/**
 * Arbeitsgänge für ein Schnittbild. `turn` = zwischen den beiden Seiten wird um 90° eingedreht
 * (dann arbeiten alle Werkzeuge links/rechts; sonst die zweite Seite oben/unten).
 */
export function patternOps(p: CutPattern, turn: boolean): Op[] {
  const k = p.kerf;
  const ops: Op[] = [];
  /** 0.177: Breiten der Teile für die Säge (sie misst von unten bzw. links; nach dem Eindrehen liegt „links“ oben → umdrehen) */
  const slitSizes = (b: PatBoard, flip: boolean): number[] | undefined => {
    if (!b.ns?.length || !b.n || b.n < 2) return undefined;
    let sz = pieceSizes(b.w, b.n, k, b.ns);
    if (flip) sz = [...sz].reverse();
    return sz.slice(0, b.n - 1);
  };
  const side = (boards: PatBoard[], axis: StepAxis, inner: number, where: string, spanPrefer: StepKind, flip = false) => {
    const sfx = where === 'links/rechts' ? 'LR' : 'TB';
    ops.push({
      group: 'spaner', key: `sp${sfx}`, label: `Spaner ${where}`, prefer: spanPrefer,
      fill: (st) => ({ ...base(st), axis, width: spanWidth(inner, boards, k) }),
    });
    if (!boards.length) return;
    // 0.308 (Basti): je Brett wählbar, an welchem Profilieraggregat es entsteht (z. B. Brett 1 an Profilierer 1, Brett 2 an Profilierer 2).
    // Aufeinanderfolgende Bretter an derselben Maschine profiliert ein Aggregat; innere bekommen den Abstand der äußeren (off).
    const runs: { pr?: string; from: number; list: PatBoard[] }[] = [];
    boards.forEach((b, i) => { const last = runs.at(-1); if (last && last.pr === b.pr) last.list.push(b); else runs.push({ pr: b.pr, from: i, list: [b] }); });
    for (const r of runs) {
      const nr = runs.length > 1 ? ` (Brett ${r.list.length > 1 ? `${r.from + 1}–${r.from + r.list.length}` : r.from + 1})` : '';
      const off = boards.slice(0, r.from).reduce((t, b) => t + b.t + k, 0);
      ops.push({
        group: 'profilieren', key: `pr${sfx}`, ...(r.pr ? { uid: r.pr } : {}), label: `Profilieraggregat ${where}${nr}`,
        fill: (st) => ({ ...base(st), axis, boards: r.list.map((b) => ({ t: b.t, w: b.w })), kerf: k, ...(off ? { off } : {}) }),
      });
    }
    // abgetrennt werden alle Bretter einer Seite an derselben Seitenwaresäge
    ops.push({
      group: 'seitenware', key: `sw${sfx}`, label: `Seitenwaresäge ${where}`,
      fill: (st) => ({ ...base(st), axis, boards: boards.map((b) => { const ns = slitSizes(b, flip); return { t: b.t, ...(b.n && b.n > 1 ? { n: b.n } : {}), ...(ns ? { ns } : {}) }; }), kerf: k }),
    });
  };
  side(p.lr, 'seiten', p.w, 'links/rechts', 'vorschnitt');
  if (turn) ops.push({ group: 'eindrehen', key: 'turn', label: 'Eindrehen 90°', fill: (st) => ({ ...base(st), angle: 90 }) });
  side(p.tb, turn ? 'seiten' : 'obenunten', p.h, 'oben/unten', 'nachschnitt', turn);
  // nach dem Eindrehen liegt die Breite des Schnittbilds senkrecht
  const split = (n: number, patAxisU: boolean, what: string, sizes?: number[], depthN?: number) => {
    if (n < 2) return;
    const vertical = patAxisU !== turn; // Schnitte senkrecht = Positionen quer (u)
    const axis: StepAxis = vertical ? 'seiten' : 'obenunten';
    // Säge misst von links bzw. unten; nach dem Eindrehen liegt „links im Schnittbild“ oben → Reihenfolge umdrehen
    let sz = sizes ? pieceSizes(patAxisU ? p.w : p.h, n, k, sizes) : undefined;
    if (sz && turn && patAxisU) sz = [...sz].reverse();
    ops.push({
      group: 'saege', key: patAxisU ? 'sU' : 'sV', label: what, prefer: vertical ? 'nachschnittsaege' : 'horizontal',
      fill: (st) => ({ ...base(st), axis, count: n, kerf: k, ...(sz ? { sizes: sz.slice(0, n - 1) } : {}), ...(depthN ? { depthN } : {}) }),
    });
  };
  split(p.nu, true, `Hauptware in ${p.nu} Teile (Breite)`, p.su);
  split(p.nv, false, p.hN ? `Hauptware waagrecht, äußere ${p.hN} je Seite` : `Hauptware in ${p.nv} Teile (Höhe)`, p.sv, p.hN);
  return ops;
}

/** Ideale Schritte für die Vorschau (ohne Eindrehen, im Blick des Schnittbilds) */
export function patternSteps(p: CutPattern): ProcessStep[] {
  const kindFor: Record<OpGroup, StepKind> = { spaner: 'vorschnitt', profilieren: 'profilieren', seitenware: 'seitenware', saege: 'nachschnittsaege', eindrehen: 'eindrehen' };
  return patternOps(p, false).map((op, i) => op.fill(newStep(op.prefer ?? kindFor[op.group], `p${i}`, i)));
}

/** 0.365: weitere Drehungen (90° um die Längsachse) – je eine feste Maschine */
export const extraTurnOps = (p: CutPattern): Op[] =>
  (p.turns ?? []).map((uid, i) => ({ group: 'eindrehen', uid, label: `Weitere Drehung ${i + 1} (90°)`, fill: (st) => ({ ...base(st), angle: 90 }) }));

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
  /** 0.197 (Basti): eingestellt, aber mehr als die Maschine kann (Grenze `max`) */
  over: { uid: string; kind: StepKind; label: string; text: string }[];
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
  // 0.307 (Basti): fest zugewiesene Blöcke – fehlt der Maschine die Funktion, bekommt sie sie dazu
  const uids = new Set(stations.map((s) => s.uid));
  const to = Object.fromEntries(Object.entries(p.to ?? {}).filter(([, u]) => u && uids.has(u))) as Partial<Record<OpKey, string>>;
  const pm = withForcedSteps(p, to, uids, proc);
  const fns: LineFn[] = [];
  for (const st of stations) for (const step of sortedSteps(pm.get(st.uid)?.steps ?? [])) if (groupOf(step.kind)) fns.push({ uid: st.uid, step });
  const hasTurn = fns.some((f) => f.step.kind === 'eindrehen');
  // Rundlauf: „Gedreht an“ fest gewählt → immer mit Drehen zwischen den Seiten
  const tries = (to.turn ? [true] : [false, ...(hasTurn ? [true] : [])]).map((turn) => {
    const ops = [...patternOps(p, turn), ...extraTurnOps(p)];
    // feste Blöcke direkt an ihre Maschine, der Rest wie bisher automatisch
    const forced: [number, number][] = [];
    const taken = new Set<number>();
    ops.forEach((op, j) => {
      const uid = forcedUid(op, to, uids);
      if (!uid) return;
      const cand = fns.map((f, i) => [f, i] as const).filter(([f, i]) => f.uid === uid && !taken.has(i) && groupOf(f.step.kind) === op.group);
      const pick = cand.find(([f]) => f.step.kind === op.prefer) ?? cand[0];
      if (!pick) return;
      taken.add(pick[1]);
      forced.push([pick[1], j]);
    });
    const fj = new Set(forced.map(([, j]) => j));
    const freeF = fns.map((_, i) => i).filter((i) => !taken.has(i)), freeO = ops.map((_, j) => j).filter((j) => !fj.has(j));
    const a = align(freeF.map((i) => fns[i]), freeO.map((j) => ops[j]));
    const pairs: [number, number][] = [...forced, ...a.pairs.map(([i, j]) => [freeF[i], freeO[j]] as [number, number])];
    return { turn, ops, pairs, score: a.score + forced.length * 100, missing: ops.length - pairs.length };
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
    const cur = pm.get(st.uid);
    if (!cur?.steps.length) continue;
    let changed = cur !== proc.get(st.uid);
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
  const over = done.flatMap((d) => { const text = overMax(d.step); return text ? [{ uid: d.uid, kind: d.kind, label: d.label, text }] : []; });
  return { procs, done, missing: best.ops.filter((_, j) => !used.has(j)).map((o) => o.label), removed, turn: best.turn, over };
}

/** feste Maschine eines Arbeitsgangs (je Brett oder je Block), nur wenn sie in der Linie ist */
function forcedUid(op: Op, to: Partial<Record<OpKey, string>>, uids: Set<string>): string | undefined {
  const u = op.uid ?? (op.key ? to[op.key] : undefined);
  return u && uids.has(u) ? u : undefined;
}

const GROUP_KIND: Record<OpGroup, StepKind> = { spaner: 'vorschnitt', profilieren: 'profilieren', seitenware: 'seitenware', saege: 'nachschnittsaege', eindrehen: 'eindrehen' };
const GROUP_RANK: Record<OpGroup, number> = { eindrehen: 0, spaner: 1, profilieren: 2, seitenware: 3, saege: 4 };

/**
 * 0.307: Fehlende Funktionen an fest zugewiesenen Maschinen anlegen (nur so viele, wie dort Blöcke derselben Art hinsollen).
 * Neue Schritte kommen hinter die vorhandenen, in der Reihenfolge Spaner → Profilieren → Seitenware → Säge.
 */
function withForcedSteps(p: CutPattern, to: Partial<Record<OpKey, string>>, uids: Set<string>, proc: Map<string, ProcessDef | undefined>): Map<string, ProcessDef | undefined> {
  const need = new Map<string, Op[]>();
  for (const o of [...patternOps(p, !!to.turn), ...extraTurnOps(p)]) { const u = forcedUid(o, to, uids); if (u) need.set(u, [...(need.get(u) ?? []), o]); }
  if (!need.size) return proc;
  const out = new Map(proc);
  for (const [uid, list] of need) {
    const cur = proc.get(uid)?.steps ?? [];
    const add: ProcessStep[] = [];
    for (const g of Object.keys(GROUP_RANK) as OpGroup[]) {
      const want = list.filter((o) => o.group === g);
      const have = cur.filter((s) => groupOf(s.kind) === g).length;
      for (let n = have; n < want.length; n++) add.push(newStep(want[n].prefer ?? GROUP_KIND[g], `cp-${g}-${n}`, 0));
    }
    if (!add.length) continue;
    const top = cur.reduce((m, s) => Math.max(m, s.at), -Infinity);
    const start = Number.isFinite(top) ? top + 10 : 0;
    out.set(uid, { steps: [...cur, ...add.map((s, i) => ({ ...s, at: start + i * 10 }))] });
  }
  return out;
}

// ---------- Prüfen ----------

/** Rechtecke des Schnittbilds (Soll-Maße) im Querschnitt: [u0, v0, u1, v1] und Art */
export function patternRects(p: CutPattern): { r: [number, number, number, number]; kind: 'main' | 'side' }[] {
  const out: { r: [number, number, number, number]; kind: 'main' | 'side' }[] = [];
  const k = p.kerf, W = p.w / 2, H = p.h / 2;
  const us = pieceSizes(p.w, p.nu, k, p.su), vs = pieceSizes(p.h, p.nv, k, p.sv);
  let u0 = -W;
  us.forEach((pu, a) => {
    // 0.174: waagrecht nur die äußeren hN Teile je Seite
    const cut = !p.hN || a < p.hN || a >= p.nu - p.hN;
    if (!cut) out.push({ r: [u0, -H, u0 + pu, H], kind: 'main' });
    else { let v0 = -H; for (const pv of vs) { out.push({ r: [u0, v0, u0 + pu, v0 + pv], kind: 'main' }); v0 += pv + k; } }
    u0 += pu + k;
  });
  /** Brett in n Teile geschlitzt (entlang der Achse ax) */
  const slit = (r: [number, number, number, number], b: PatBoard, ax: 0 | 1) => {
    const n = b.n ?? 1;
    if (n < 2) { out.push({ r, kind: 'side' }); return; }
    const lo = r[ax], hi = r[ax + 2];
    let at = lo;
    for (const w of pieceSizes(hi - lo, n, k, b.ns)) {
      const q: [number, number, number, number] = [...r];
      q[ax] = at; q[ax + 2] = at + w;
      out.push({ r: q, kind: 'side' });
      at += w + k;
    }
  };
  // links/rechts: von innen nach außen aufbauen (Liste ist von außen nach innen)
  let off = W;
  for (const b of [...p.lr].reverse()) {
    off += k;
    slit([off, -b.w / 2, off + b.t, b.w / 2], b, 1);
    slit([-off - b.t, -b.w / 2, -off, b.w / 2], b, 1);
    off += b.t;
  }
  off = H;
  for (const b of [...p.tb].reverse()) {
    off += k;
    slit([-b.w / 2, off, b.w / 2, off + b.t], b, 0);
    slit([-b.w / 2, -off - b.t, b.w / 2, -off], b, 0);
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
  const us = pieceSizes(p.w, p.nu, p.kerf, p.su), vs = pieceSizes(p.h, p.nv, p.kerf, p.sv);
  if (Math.min(...us, ...vs) < 5) w.push(p.su || p.sv ? 'Die eigenen Maße sind zusammen zu groß – für das letzte Teil bleibt nichts übrig.' : 'Die Teile der Hauptware sind zu schmal für so viele Schnitte.');
  if ([...p.lr, ...p.tb].some((b) => b.ns && Math.min(...pieceSizes(b.w, b.n ?? 1, p.kerf, b.ns)) < 5)) w.push('Bei einem geschlitzten Seitenbrett sind die eigenen Breiten zusammen zu groß – für das letzte Teil bleibt nichts übrig.');
  if (p.hN && p.hN * 2 >= p.nu && p.nu > 1) w.push(`Bei ${p.nu} Teilen in der Breite sind „äußere ${p.hN}“ schon alle – das ist wie komplett.`);
  if (p.lr.length && p.tb.some((b) => b.w > p.w + 1)) w.push('Ein Brett oben/unten ist breiter als die Hauptware – nach dem Abtrennen der Bretter links/rechts ist dort kein Holz mehr.');
  return w;
}

// ---------- 0.176: bis zu 8 Schnittbilder ----------

export const MAX_PATTERNS = 8;
/** Ein Schnittbild der Anlage mit eigenem Stamm, Anteil und den Maschinen-Einstellungen dafür */
export interface PatternEntry {
  id: string;
  name: string;
  /** in die Kapazität rechnen */
  on: boolean;
  /** Anteil an den Stämmen in % */
  share: number;
  /** Stamm: Länge und Durchmesser (mm) */
  length: number;
  diaButt: number;
  diaTop: number;
  pattern: CutPattern;
  /** Bearbeitung der Maschinen für dieses Schnittbild (je Position); fehlt = noch nie übertragen */
  procs?: Record<string, ProcessDef>;
  /** 0.179 (Basti): eigener Abtransport für dieses Schnittbild; fehlt = Master (gleicher Abtransport für alle) */
  ownTransport?: boolean;
  /** Rundlauf (Basti 02.12.2026): Fahrweg – angetippte Elemente in Reihenfolge (domain/route.ts); fehlt = gerade durch */
  route?: string[];
}
export interface LogDims { length: number; diaButt: number; diaTop: number }

export function cleanEntries(v: unknown, log: LogDims): PatternEntry[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  return v.slice(0, MAX_PATTERNS).flatMap((e, i): PatternEntry[] => {
    if (!e || typeof e !== 'object') return [];
    let id = String(e.id || `s${i + 1}`);
    while (seen.has(id)) id += 'x';
    seen.add(id);
    const out: PatternEntry = {
      id,
      name: typeof e.name === 'string' && e.name.trim() ? e.name.trim().slice(0, 40) : `Schnittbild ${i + 1}`,
      on: e.on !== false,
      share: clamp(e.share, 0, 100, 100),
      length: clamp(e.length, 500, 30000, log.length),
      diaButt: clamp(e.diaButt, 50, 2000, log.diaButt),
      diaTop: clamp(e.diaTop, 50, 2000, log.diaTop),
      pattern: cleanPattern(e.pattern),
    };
    if (e.procs && typeof e.procs === 'object') {
      const procs: Record<string, ProcessDef> = {};
      for (const [uid, pd] of Object.entries(e.procs as Record<string, unknown>)) { const c = cleanProcess(pd, true); if (c) procs[uid] = c; }
      out.procs = procs;
    }
    if (e.ownTransport === true) out.ownTransport = true;
    const route = cleanRoute(e.route);
    if (route) out.route = route;
    return [out];
  });
}

/** neues Schnittbild (Kopie der Werte eines anderen oder Standard) */
export function newEntry(list: PatternEntry[], log: LogDims, from?: PatternEntry): PatternEntry {
  let n = list.length + 1, id = `s${n}`;
  while (list.some((e) => e.id === id)) id = `s${++n}`;
  return {
    id, name: from ? `${from.name} (Kopie)`.slice(0, 40) : `Schnittbild ${list.length + 1}`, on: true, share: list.length ? 0 : 100,
    length: from?.length ?? log.length, diaButt: from?.diaButt ?? log.diaButt, diaTop: from?.diaTop ?? log.diaTop,
    pattern: cleanPattern(from?.pattern),
  };
}

// ---------- 0.179: Abtransport je Schnittbild oder Master für alle ----------

/** Abtransport-Funktionen je Position */
export type TransportSet = Record<string, ProcessStep[]>;

/** Abtransport-Funktionen der Linie herausziehen (nur Positionen, die welche haben) */
export function transportOf(procs: Map<string, ProcessDef | undefined> | Record<string, ProcessDef | undefined>): TransportSet {
  const out: TransportSet = {};
  const list = procs instanceof Map ? [...procs] : Object.entries(procs);
  for (const [uid, pd] of list) {
    const t = (pd?.steps ?? []).filter((x) => x.kind === 'abtransport');
    if (t.length) out[uid] = t.map((x) => ({ ...x }));
  }
  return out;
}

/** Bereinigen (gespeicherte Werte) */
export function cleanTransport(v: unknown): TransportSet | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: TransportSet = {};
  for (const [uid, steps] of Object.entries(v as Record<string, unknown>)) {
    const c = cleanProcess({ steps: Array.isArray(steps) ? steps : [] } as ProcessDef, true)?.steps.filter((x) => x.kind === 'abtransport');
    if (c?.length) out[uid] = c;
  }
  return out;
}

/** Abtransport der Linie durch `master` ersetzen (alle anderen Funktionen bleiben) – für alle `uids` */
export function withTransport(procs: Map<string, ProcessDef | undefined>, uids: string[], master: TransportSet): Map<string, ProcessDef> {
  const out = new Map<string, ProcessDef>();
  for (const uid of uids) {
    const steps = (procs.get(uid)?.steps ?? []).filter((x) => x.kind !== 'abtransport');
    const add = master[uid] ?? [];
    if (steps.length || add.length) out.set(uid, { steps: [...steps, ...add.map((x) => ({ ...x }))] });
  }
  return out;
}
