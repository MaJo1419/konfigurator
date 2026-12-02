/**
 * 0.368 (Basti 02.12.2026): Eintakten im Rundlauf – mehrere Stämme gleichzeitig.
 *
 * Regeln (Konzept rundlauf-konzept.md, Basti 01.12.):
 * - Hinter der Einschleus-Stelle läuft alles mit dem Vorschub durch, nichts hält an (Linie, Kreis).
 * - Kommt ein Stamm aus dem Kreis zurück, hat er Vorfahrt: die Zuführung davor hält an, bis er eingeschleust ist.
 * - Zwischen zwei Stämmen an einer Einschleus-Stelle liegt immer mindestens Stammlänge + Lücke.
 *
 * Rechnet nur Zeiten (kein 3D): wann jeder neue Stamm an der Halte-Stelle losfahren darf. Daraus folgen
 * die Lage jedes Stamms (Animation) und der Takt (Kapa).
 */
import { splitKey } from '../route';
import type { LogPose, SimSettings } from './flow';

export interface LoopSchedule {
  /** Halte-Stelle auf dem Weg (mm): hier wartet die Zuführung */
  hold: number;
  /** Abstand Spitze–Spitze (mm) und die Zeit dafür (s) */
  pitch: number;
  tau: number;
  /** Vorschub mm/s */
  v: number;
  /** Abfahrzeit an der Halte-Stelle je neuem Stamm (s ab Start) */
  admit: number[];
  /** Durchgänge */
  passes: number;
  /** Takt im Dauerbetrieb (s je neuem Stamm) */
  period: number;
  /** Zeit eines Stamms vom Anfang bis ganz raus (s, ohne Warten in der Zuführung) */
  through: number;
  /** mittlere Wartezeit eines neuen Stamms in der Zuführung im Dauerbetrieb (s) */
  wait: number;
  /** 0.371 Vorfahrt-Regel (fehlt = Rundlauf hat Vorfahrt) */
  rule?: LoopRule;
  /** 0.371 Regel Linie/Füllen: Zeit je Stamm an jeder Einschleus-Kreuzung (Index Durchgang−1, Infinity = noch nicht) */
  x?: number[][];
  /** 0.371 Ende Einschleus-Element je Durchgang (mm) und Warte-Stelle davor (Ende hinterer Querförderer) */
  cAt?: number[];
  waitS?: number[];
  /** 0.371 Abstand der wartenden Stämme auf dem hinteren Querförderer (Ø Stockende + 5 cm) und wie viele dort Platz haben */
  sp?: number;
  cap?: number;
  /** 0.371 Regel Füllen: Rundlauf voll, alles wartet auf „Rundlauf leer fahren“ (Zeit, ab der es steht) */
  stall?: number;
  /** 0.371 mittlere Wartezeit eines Stamms auf dem hinteren Querförderer (s, je Stamm über alle Durchgänge) */
  loopWait?: number;
}

/**
 * 0.371 (Basti 02.12.): wer hat Vorfahrt an der Einschleus-Stelle?
 * - 'loop': der Stamm aus dem Kreis (Zuführung wartet) – Standard
 * - 'line': die Linie; Rückkehrer warten auf dem hinteren Querförderer und schleusen in Lücken ein. Ist er voll, hält die Linie von selbst, bis Platz ist.
 * - 'fill': wie 'line', aber ist der Querförderer voll, steht alles, bis „Rundlauf leer fahren“ gedrückt wird; dann fahren alle Stämme aus dem Kreis raus, danach läuft die Linie wieder an.
 */
export type LoopRule = 'loop' | 'line' | 'fill';
/** Abstand der Stämme auf dem hinteren Querförderer: Ø + 5 cm (Basti) */
export const BUFFER_GAP = 50;

export interface LoopOpts {
  rule?: LoopRule;
  /** Regel Füllen: Zeitpunkte (s), zu denen „Rundlauf leer fahren“ gedrückt wurde */
  go?: number[];
  /** Regel Füllen: sobald voll, sofort leer fahren (für die Kapa – bester Fall) */
  autoGo?: boolean;
}

/**
 * Zeitplan für einen Weg mit mehreren Durchgängen. `stations` mit Schlüssel „uid#2“ für den 2. Durchgang (FlowPath.stations).
 * Gibt null zurück, wenn der Weg nur einen Durchgang hat.
 */
export function loopSchedule(stations: { uid: string; s0: number; s1?: number }[], pathLength: number, s: SimSettings, count = 240, opts: LoopOpts = {}): LoopSchedule | null {
  const passOf = stations.map((st) => splitKey(st.uid));
  const passes = passOf.reduce((m, p) => Math.max(m, p.pass), 1);
  if (passes < 2) return null;
  // Einschleus-Elemente: erstes Element jedes weiteren Durchgangs
  const merge = new Set<string>();
  for (let k = 2; k <= passes; k++) { const i = passOf.findIndex((p) => p.pass === k); if (i >= 0) merge.add(passOf[i].uid); }
  const end = (i: number) => stations[i].s1 ?? stations[i + 1]?.s0 ?? pathLength;
  // 0.370 (Basti-Video: Kollision): Bezug ist das ENDE des Einschleus-Elements – dort laufen alle Durchgänge gleich weiter.
  // Der Rückkehrer kommt seitlich irgendwo im Element an, der Anfang wäre für ihn ein anderer Ort.
  const cross = stations.flatMap((st, i) => (merge.has(passOf[i].uid) ? [{ e: passOf[i].uid, s0: st.s0, at: end(i) }] : []));
  // Halte-Stelle: vor dem Einschleus-Element – und so weit vor der Landestelle des Rückkehrers, dass der wartende Stamm frei bleibt
  let hold = Infinity;
  for (const e of merge) {
    const occ = cross.filter((c) => c.e === e);
    const first = occ[0];
    hold = Math.min(hold, first.s0);
    for (const c of occ.slice(1)) hold = Math.min(hold, first.at - (c.at - c.s0) - s.length / 2 - s.gap);
  }
  const v = (s.feed * 1000) / 60;
  const pitch = s.length + s.gap, tau = pitch / v;
  // 0.371: Linie hat Vorfahrt / Rundlauf füllen – eigene Rechnung mit Warte-Platz auf dem hinteren Querförderer
  if (opts.rule === 'line' || opts.rule === 'fill') {
    const r = bufferSchedule(stations, passOf, end, hold, pathLength, s, count, opts, passes);
    if (r) return r;
  }
  const offs = cross.map((c) => ({ e: c.e, dt: (c.at - hold) / v }));
  const occ = new Map<string, number[]>();
  const admit: number[] = [];
  for (let i = 0; i < count; i++) {
    // frühestens, wenn die Zuführung den nächsten Stamm herangebracht hat
    let t = i ? admit[i - 1] + tau : hold / v;
    for (let guard = 0; guard < 500; guard++) {
      let push = 0;
      for (const o of offs) {
        const c = t + o.dt;
        for (const f of occ.get(o.e) ?? []) if (Math.abs(f - c) < tau - 1e-6) push = Math.max(push, f + tau - c);
      }
      if (push <= 0) break;
      t += push;
    }
    admit.push(t);
    for (const o of offs) occ.set(o.e, [...(occ.get(o.e) ?? []), t + o.dt]);
  }
  const a = Math.floor(count / 3), b = count - 1;
  const period = b > a ? (admit[b] - admit[a]) / (b - a) : tau * passes;
  // Warten: tatsächlicher Abstand minus das, was die Zuführung ohnehin braucht
  const wait = Math.max(0, period - tau);
  return { hold, pitch, tau, v, admit, passes, period, through: (pathLength + s.length) / v, wait };
}

/**
 * 0.371 Regel Linie/Füllen: ein Kreis mit einer Einschleus-Stelle. Die Einschleus-Kreuzung (Ende des Einschleus-Elements)
 * nimmt höchstens alle tau einen Stamm. Rückkehrer warten in Reihenfolge auf dem hinteren Querförderer (Element davor).
 * Gibt null zurück, wenn der Weg dafür nicht passt (dann gilt die Standard-Rechnung).
 */
function bufferSchedule(stations: { uid: string; s0: number; s1?: number }[], passOf: { uid: string; pass: number }[], end: (i: number) => number,
  hold: number, pathLength: number, s: SimSettings, count: number, opts: LoopOpts, passes: number): LoopSchedule | null {
  // 0.372 (Basti: „füllt nicht“): Einschleus-Stelle je Durchgang = erstes Element dieses Durchgangs; im 1. Durchgang dasselbe
  // Element, sonst das erste Element des Wegs. Durchgänge dürfen an verschiedenen Elementen einschleusen.
  const firstOf = (k: number) => passOf.findIndex((p) => p.pass === k);
  const idx: number[] = [];
  for (let k = 2; k <= passes; k++) { const i = firstOf(k); if (i < 1) return null; idx[k - 1] = i; }
  const same = passOf.findIndex((p) => p.pass === 1 && p.uid === passOf[idx[1]].uid);
  idx[0] = same >= 0 ? same : 0;
  const cAt = idx.map((i) => end(i));
  const waitS = idx.map((i) => stations[i].s0);
  // Platz auf dem hinteren Querförderer: kürzestes Element vor einer Einschleus-Stelle
  const sp = s.diaButt + BUFFER_GAP;
  const bl = Math.min(...idx.slice(1).map((i) => end(i - 1) - stations[i - 1].s0));
  const cap = Math.max(1, Math.floor(bl / sp));
  const v = (s.feed * 1000) / 60, pitch = s.length + s.gap, tau = pitch / v;
  const dt1 = (cAt[0] - hold) / v;
  const run = (go: number[], autoGo: boolean) => {
    const admit: number[] = [], x: number[][] = [];
    const ready: number[][] = [];
    let queue: { n: number; k: number; ready: number }[] = [];
    let last = -Infinity, feedReady = hold / v, gi = 0, drain = false, drainFrom = -Infinity, stall: number | undefined;
    const cross = (q: { n: number; k: number; ready: number }, at: number) => {
      x[q.n][q.k] = at; last = at; queue.shift();
      if (q.k + 1 < passes) {
        const r = at + (cAt[q.k + 1] - cAt[q.k]) / v;
        ready[q.n][q.k + 1] = r;
        queue.push({ n: q.n, k: q.k + 1, ready: r });
        queue = queue.sort((a, b) => a.ready - b.ready);
      }
    };
    // frühester Zeitpunkt für den ersten Rückkehrer: frei, Abstand, und nach dem Knopf erst ab dann vom Warte-Platz los
    const rTime = (q: { k: number; ready: number }) => Math.max(q.ready, last + tau, drain ? drainFrom + (cAt[q.k] - waitS[q.k]) / v : -Infinity);
    for (let guard = 0; admit.length < count && guard < count * (passes + 2) * 4; guard++) {
      const fN = Math.max(feedReady + dt1, last + tau);
      const q = queue[0];
      if (drain) {
        if (q) { cross(q, rTime(q)); continue; }
        drain = false;
        continue;
      }
      // Knopf gedrückt, bevor der nächste neue Stamm losfährt → jetzt leer fahren
      if (opts.rule === 'fill' && gi < go.length && go[gi] <= fN - dt1) { drain = true; drainFrom = go[gi++]; continue; }
      if (queue.length < cap) {
        if (q && rTime(q) + tau <= fN) { cross(q, rTime(q)); continue; }
        const n = admit.length, a = fN - dt1;
        admit.push(a); x.push(Array(passes).fill(Infinity)); ready.push(Array(passes).fill(Infinity));
        x[n][0] = fN; ready[n][0] = fN; last = fN; feedReady = a + tau;
        const r = fN + (cAt[1] - cAt[0]) / v;
        ready[n][1] = r;
        queue.push({ n, k: 1, ready: r });
        queue = queue.sort((a2, b) => a2.ready - b.ready);
        continue;
      }
      // Querförderer voll
      if (opts.rule === 'line') { cross(q!, rTime(q!)); continue; }
      if (gi < go.length) { drain = true; drainFrom = Math.max(go[gi++], fN - dt1); continue; }
      if (autoGo) { drain = true; drainFrom = fN - dt1; continue; }
      stall = fN - dt1;
      break;
    }
    return { admit, x, ready, stall };
  };
  const cur = run(opts.go ?? [], !!opts.autoGo);
  // Takt im Dauerbetrieb: bei „Füllen“ so, als würde sofort leer gefahren, sobald voll
  const steady = opts.rule === 'fill' && !opts.autoGo ? run([], true) : cur;
  const A = steady.admit, a = Math.floor(A.length / 3), b = A.length - 1;
  const period = b > a ? (A[b] - A[a]) / (b - a) : tau * passes;
  const done = A.map((_, n) => n).filter((n) => n >= a && Number.isFinite(steady.x[n][passes - 1]));
  const mean = (f: (n: number) => number) => (done.length ? done.reduce((m, n) => m + f(n), 0) / done.length : 0);
  const inLoop = mean((n) => steady.x[n][passes - 1] - A[n]);
  const loopWait = mean((n) => steady.x[n].slice(1).reduce((m, xx, k) => m + (xx - steady.ready[n][k + 1]), 0));
  return {
    hold, pitch, tau, v, admit: cur.admit, passes, period, wait: Math.max(0, period - tau),
    through: hold / v + inLoop + (pathLength + s.length - cAt[passes - 1]) / v,
    rule: opts.rule, x: cur.x, cAt, waitS, sp, cap, loopWait, ...(cur.stall !== undefined ? { stall: cur.stall } : {}),
  };
}

/** Lage aller Stämme zur Zeit t nach dem Zeitplan (Spitze in mm ab Weganfang) */
export function logsBySchedule(sch: LoopSchedule, s: SimSettings, pathLength: number, t: number): LogPose[] {
  if (sch.x) return logsByBuffer(sch, s, pathLength, t);
  const { hold, pitch, v, admit } = sch;
  // nächster Stamm, der noch nicht losgefahren ist
  let j = admit.findIndex((x) => x > t);
  if (j < 0) j = admit.length;
  // Zuführung: steht, sobald der nächste Stamm an der Halte-Stelle ist
  const feedHead = j === 0 ? Math.min(v * Math.max(0, t), hold) : hold + Math.min(v * (t - admit[j - 1]), pitch) - pitch;
  const out: LogPose[] = [];
  for (let n = 0; n < admit.length; n++) {
    const head = n < j ? hold + v * (t - admit[n]) : feedHead - (n - j) * pitch;
    if (head <= 0) break;
    if (head - s.length >= pathLength) continue;
    out.push({ n, head });
  }
  return out;
}

/** 0.371 Regel Linie/Füllen: Stämme warten im Kreis hintereinander auf dem hinteren Querförderer (Abstand Ø + 5 cm) */
function logsByBuffer(sch: LoopSchedule, s: SimSettings, pathLength: number, t: number): LogPose[] {
  const { hold, pitch, v, admit } = sch;
  const x = sch.x!, cAt = sch.cAt!, waitS = sch.waitS!, sp = sch.sp!, P = sch.passes;
  let j = admit.findIndex((a) => a > t);
  if (j < 0) j = admit.length;
  // Zuführung: steht, sobald der nächste Stamm an der Halte-Stelle ist (auch, wenn der Rundlauf voll ist und alles steht)
  const feedHead = j === 0 ? Math.min(v * Math.max(0, t), hold) : hold + Math.min(v * (t - admit[j - 1]), pitch) - pitch;
  const out: LogPose[] = [];
  // Stämme im Kreis: nach Ankunft am Warte-Platz sortiert, jeder bleibt Ø + 5 cm hinter dem davor
  const visits: { n: number; k: number; arrive: number }[] = [];
  for (let n = 0; n < j; n++) {
    let k = 0;
    while (k < P && x[n][k] <= t) k++;
    if (k === 0) { out.push({ n, head: hold + v * (t - admit[n]) }); continue; }
    if (k === P) { const head = cAt[P - 1] + v * (t - x[n][P - 1]); if (head - s.length < pathLength) out.push({ n, head }); continue; }
    visits.push({ n, k, arrive: x[n][k - 1] + (waitS[k] - cAt[k - 1]) / v });
  }
  visits.sort((a, b) => a.arrive - b.arrive);
  let prevU = Infinity;
  for (const vi of visits) {
    const free = v * (t - vi.arrive);
    const xk = x[vi.n][vi.k];
    const rel = Number.isFinite(xk) ? cAt[vi.k] - waitS[vi.k] - v * (xk - t) : -Infinity;
    const u = Math.min(free, Math.max(rel, Math.min(0, prevU - sp)));
    prevU = u;
    out.push({ n: vi.n, head: waitS[vi.k] + u });
  }
  for (let n = j; ; n++) {
    const head = feedHead - (n - j) * pitch;
    if (head <= 0) break;
    out.push({ n, head });
  }
  return out.sort((a, b) => a.n - b.n);
}
