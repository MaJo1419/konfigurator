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
  /** 0.373 Regel Linie/Füllen: Abfahrt je Stamm an jeder Warte-Stelle (0 = Zuführung, w = vor Durchgang w+1; Infinity = noch nicht) und Ankunft dort */
  rel?: number[][];
  arr?: number[][];
  /** 0.373 Lage der Warte-Stellen (mm): Halte-Stelle, dann Anfang des Einschleus-Elements je weiterem Durchgang */
  waitAt?: number[];
  /** 0.373 Plätze je Warte-Stelle (Index wie waitAt, 0 = Zuführung = unbegrenzt) */
  caps?: number[];
  /** 0.374 Plätze auf dem Warte-Platz (Länge ÷ Abstand) und Fahrzeit (s) von der Warte-Stelle davor bis zum Anfang des Rundlaufs */
  places?: number[];
  loopIn?: number[];
  /** 0.373 Warte-Platz (Element) je Warte-Stelle – gleiche Werte = derselbe Kreis, eine gemeinsame Reihe */
  bufKey?: string[];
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
  /** 0.374: Elemente der Rückwege (loopUids) – dort beginnt der Rundlauf für „max. Stämme im Rundlauf“ */
  loopMembers?: Set<string>;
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
 * 0.371/0.373 Regel Linie/Füllen. Jeder Durchgang ab dem 2. beginnt an seiner Einschleus-Stelle (erstes Element des Durchgangs);
 * davor liegt sein Warte-Platz (Element davor, z. B. hinterer Querförderer). Ein Stamm fährt von Warte-Stelle zu Warte-Stelle
 * (Zuführung → Warte-Platz 2 → Warte-Platz 3 …) ohne anzuhalten. An JEDEM Einschleus-Element (auch, wenn ein Stamm es nur
 * durchfährt, z. B. in einer 2. Schleife) liegen zwischen zwei Stämmen mindestens Stammlänge + Lücke.
 * In jede Schleife fahren höchstens so viele Stämme, wie auf ihren Warte-Platz passen (Länge ÷ (Ø + 5 cm)).
 */
function bufferSchedule(stations: { uid: string; s0: number; s1?: number }[], passOf: { uid: string; pass: number }[], end: (i: number) => number,
  hold: number, pathLength: number, s: SimSettings, count: number, opts: LoopOpts, passes: number): LoopSchedule | null {
  const firstOf = (k: number) => passOf.findIndex((p) => p.pass === k);
  const into: number[] = [];
  for (let k = 2; k <= passes; k++) { const i = firstOf(k); if (i < 1) return null; into[k - 1] = i; }
  // Warte-Stellen: 0 = Halte-Stelle der Zuführung, w = Anfang des Einschleus-Elements von Durchgang w+1
  const waitAt = [0, ...into.slice(1).map((i) => stations[i].s0)];
  // 0.374 (Basti): Abstand der Hölzer auf dem Warte-Platz einstellbar (Mitte zu Mitte), sonst Ø + 5 cm
  const sp = s.loopPitch ?? s.diaButt + BUFFER_GAP;
  // 0.373: Warte-Platz je Schleife (Element vor dem Einschleus-Element). Läuft ein Stamm mehrmals durch denselben Kreis,
  // teilen sich diese Durchgänge einen Warte-Platz – eine gemeinsame Reihe, gemeinsame Plätze
  const bufKey = ['', ...into.slice(1).map((i) => passOf[i - 1].uid)];
  const places = [Infinity, ...into.slice(1).map((i) => Math.max(1, Math.floor((end(i - 1) - stations[i - 1].s0) / sp)))];
  // 0.374 (Basti): max. Stämme im ganzen Rundlauf (Rückweg + Warte-Platz) je Schleife einstellbar, sonst = Plätze auf dem Warte-Platz
  const caps = places.map((p, w) => (w ? Math.max(1, s.loopMax?.[bufKey[w]] ?? p) : p));
  const v = (s.feed * 1000) / 60, pitch = s.length + s.gap, tau = pitch / v;
  // Kreuzungen je Abschnitt (von Warte-Stelle w bis zur nächsten): Ende jedes Einschleus-Elements, als Zeit ab Abfahrt
  // 0.373: Abstand überall, wo mehrere Durchgänge über dasselbe Element fahren (auch in einer 2. Schleife)
  const seen = new Map<string, number>();
  for (const p of passOf) seen.set(p.uid, (seen.get(p.uid) ?? 0) + 1);
  const mergeEl = new Set([...seen].filter(([, n]) => n > 1).map(([u]) => u));
  // 0.373: Halte-Stelle der Zuführung vor dem ersten Element, das sich der 1. Durchgang mit einem späteren teilt –
  // und vor der Landestelle eines Rückkehrers, der seitlich in ein Element des 1. Durchgangs einschleust
  {
    let h = Infinity;
    passOf.forEach((p, i) => { if (p.pass === 1 && mergeEl.has(p.uid)) h = Math.min(h, stations[i].s0); });
    for (const i of into.slice(1)) {
      const f = passOf.findIndex((p) => p.pass === 1 && p.uid === passOf[i].uid);
      if (f >= 0) h = Math.min(h, end(f) - (end(i) - stations[i].s0) - s.length / 2 - s.gap);
    }
    hold = Number.isFinite(h) ? h : stations[0].s0;
    waitAt[0] = hold;
  }
  // 0.374: wo der Rundlauf beginnt – erstes Element des Rückwegs vor dem Warte-Platz (sonst der Warte-Platz selbst);
  // loopIn[w] = Fahrzeit von der Warte-Stelle davor bis dorthin
  const mem = opts.loopMembers;
  const loopIn = waitAt.map((_, w) => {
    if (!w) return 0;
    let j = into[w] - 1;
    while (mem && j > 0 && passOf[j - 1].pass === passOf[j].pass && mem.has(passOf[j - 1].uid) && mem.has(passOf[j].uid)) j--;
    return Math.max(0, (stations[j].s0 - waitAt[w - 1]) / v);
  });
  const seg = waitAt.map((from, w) => {
    const to = w + 1 < waitAt.length ? waitAt[w + 1] : Infinity;
    return stations.flatMap((_, i) => (mergeEl.has(passOf[i].uid) && end(i) > from && end(i) <= to ? [{ e: passOf[i].uid, dt: (end(i) - from) / v }] : []));
  });
  const W = waitAt.length;
  const run = (go: number[], autoGo: boolean) => {
    const rel: number[][] = [], arr: number[][] = [];
    const occ = new Map<string, number[]>();
    const queues = new Map<string, { n: number; w: number; arrive: number }[]>(bufKey.slice(1).map((k) => [k, []]));
    // Ein- und Ausfahrten je Kreis (Zeiten, in Reihenfolge): der m-te Stamm darf erst in den Kreis, wenn der (m − Plätze)-te raus ist
    const ins = new Map<string, number[]>(bufKey.slice(1).map((k) => [k, []]));
    const outs = new Map<string, number[]>(bufKey.slice(1).map((k) => [k, []]));
    /** frühester Einfahrt-Zeitpunkt in Kreis nk; null = gerade kein Platz in Sicht. self = der Stamm fährt aus demselben Kreis aus */
    const slot = (nk: string, self: boolean): number | null => {
      const m = ins.get(nk)!.length, c = capOf.get(nk)!, o = outs.get(nk)!;
      if (m < c) return -Infinity;
      const i = m - c;
      if (i < o.length) return o[i];
      return self && i === o.length ? -Infinity : null;
    };
    const capOf = new Map<string, number>(bufKey.slice(1).map((k, i) => [k, caps[i + 1]]));
    let feedReady = hold / v, gi = 0, drain = false, drainFrom = -Infinity, stall: number | undefined;
    // frühester Zeitpunkt ab t0, an dem die Abfahrt von Warte-Stelle w an keinem gemeinsamen Element zu nah kommt
    const earliest = (w: number, t0: number) => {
      let t = t0;
      for (let guard = 0; guard < 500; guard++) {
        let push = 0;
        for (const o of seg[w]) {
          const c = t + o.dt;
          for (const f of occ.get(o.e) ?? []) if (Math.abs(f - c) < tau - 1e-6) push = Math.max(push, f + tau - c);
        }
        if (push <= 0) break;
        t += push;
      }
      return t;
    };
    const depart = (n: number, w: number, t: number) => {
      rel[n][w] = t;
      for (const o of seg[w]) occ.set(o.e, [...(occ.get(o.e) ?? []), t + o.dt]);
      if (w > 0) { queues.get(bufKey[w])!.shift(); outs.get(bufKey[w])!.push(t); }
      if (w + 1 < W) {
        const a = t + (waitAt[w + 1] - waitAt[w]) / v;
        arr[n][w + 1] = a;
        const q = queues.get(bufKey[w + 1])!;
        q.push({ n, w: w + 1, arrive: a });
        q.sort((x, y) => x.arrive - y.arrive);
        ins.get(bufKey[w + 1])!.push(t + loopIn[w + 1]);
      }
    };
    const total = () => [...ins].reduce((m, [k, l]) => m + l.length - outs.get(k)!.length, 0);
    for (let guard = 0; rel.length < count && guard < count * (W + 2) * 6; guard++) {
      // Rückkehrer, die losfahren dürfen (die nächste Schleife hat noch Platz)
      let best: { w: number; t: number; n: number } | null = null;
      for (const [k, q] of queues) {
        const h = q[0];
        if (!h) continue;
        let free = -Infinity;
        if (h.w + 1 < W) { const sl = slot(bufKey[h.w + 1], bufKey[h.w + 1] === k); if (sl === null) continue; free = sl - loopIn[h.w + 1]; }
        const t = earliest(h.w, Math.max(h.arrive, free, drain ? drainFrom : -Infinity));
        if (!best || t < best.t) best = { w: h.w, t, n: h.n };
      }
      if (drain) {
        if (best) { depart(best.n, best.w, best.t); continue; }
        if (total() === 0) { drain = false; continue; }
        break; // sollte nicht vorkommen
      }
      const feedSlot = W < 2 ? -Infinity : slot(bufKey[1], false);
      const tf0 = earliest(0, Math.max(feedReady, (feedSlot ?? -Infinity) - (W > 1 ? loopIn[1] : 0)));
      if (opts.rule === 'fill' && gi < go.length && go[gi] <= tf0) { drain = true; drainFrom = go[gi++]; continue; }
      const feedOk = feedSlot !== null;
      if (feedOk) {
        // Linie hat Vorfahrt: ein Rückkehrer nur, wenn er den nächsten neuen Stamm nicht aufhält
        if (best && best.t < tf0) {
          const trial = new Map([...occ].map(([k, l]) => [k, [...l]]));
          for (const o of seg[best.w]) trial.set(o.e, [...(trial.get(o.e) ?? []), best.t + o.dt]);
          let ok = true;
          for (const o of seg[0]) for (const f of trial.get(o.e) ?? []) if (Math.abs(f - (tf0 + o.dt)) < tau - 1e-6) ok = false;
          if (ok) { depart(best.n, best.w, best.t); continue; }
        }
        const n = rel.length;
        rel.push(Array(W).fill(Infinity)); arr.push(Array(W).fill(Infinity));
        arr[n][0] = tf0;
        depart(n, 0, tf0);
        feedReady = tf0 + tau;
        continue;
      }
      // erste Schleife voll
      if (opts.rule === 'line') { if (best) { depart(best.n, best.w, best.t); continue; } break; }
      if (gi < go.length) { drain = true; drainFrom = Math.max(go[gi++], tf0); continue; }
      if (autoGo) { drain = true; drainFrom = tf0; continue; }
      // alles steht bis „leer fahren“ – nur Rückkehrer in spätere Schleifen mit Platz fahren noch weiter? Nein: alles wartet
      stall = tf0;
      break;
    }
    return { rel, arr, stall };
  };
  const cur = run(opts.go ?? [], !!opts.autoGo);
  const steady = opts.rule === 'fill' && !opts.autoGo ? run([], true) : cur;
  const A = steady.rel.map((r) => r[0]), a = Math.floor(A.length / 3), b = A.length - 1;
  const period = b > a ? (A[b] - A[a]) / (b - a) : tau * passes;
  const done = A.map((_, n) => n).filter((n) => n >= a && Number.isFinite(steady.rel[n][W - 1]));
  const mean = (f: (n: number) => number) => (done.length ? done.reduce((m, n) => m + f(n), 0) / done.length : 0);
  const inSys = mean((n) => steady.rel[n][W - 1] - A[n]);
  const loopWait = mean((n) => steady.rel[n].slice(1).reduce((m, r, w) => m + (r - steady.arr[n][w + 1]), 0));
  return {
    hold, pitch, tau, v, admit: cur.rel.map((r) => r[0]), passes, period, wait: Math.max(0, period - tau),
    through: hold / v + inSys + (pathLength + s.length - waitAt[W - 1]) / v,
    rule: opts.rule, rel: cur.rel, arr: cur.arr, waitAt, sp, caps, places, loopIn, bufKey, cap: Math.min(...caps.slice(1)), loopWait,
    ...(cur.stall !== undefined ? { stall: cur.stall } : {}),
  };
}

/** Lage aller Stämme zur Zeit t nach dem Zeitplan (Spitze in mm ab Weganfang) */
export function logsBySchedule(sch: LoopSchedule, s: SimSettings, pathLength: number, t: number): LogPose[] {
  if (sch.rel) return logsByBuffer(sch, s, pathLength, t);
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

/** 0.371/0.373 Regel Linie/Füllen: Stämme warten hintereinander auf dem Warte-Platz jeder Schleife (Abstand Ø + 5 cm) */
function logsByBuffer(sch: LoopSchedule, s: SimSettings, pathLength: number, t: number): LogPose[] {
  const { hold, pitch, v, admit } = sch;
  const rel = sch.rel!, arr = sch.arr!, waitAt = sch.waitAt!, sp = sch.sp!, W = waitAt.length;
  let j = admit.findIndex((a) => a > t);
  if (j < 0) j = admit.length;
  const feedHead = j === 0 ? Math.min(v * Math.max(0, t), hold) : hold + Math.min(v * (t - admit[j - 1]), pitch) - pitch;
  const out: LogPose[] = [];
  const waiting: { n: number; w: number; arrive: number }[] = [];
  for (let n = 0; n < j; n++) {
    let w = 0;
    while (w + 1 < W && rel[n][w + 1] <= t) w++;
    const head = waitAt[w] + v * (t - rel[n][w]);
    // unterwegs zur nächsten Warte-Stelle oder schon dort: unten in der Reihe einordnen
    if (w + 1 < W) { waiting.push({ n, w: w + 1, arrive: arr[n][w + 1] }); continue; }
    if (head - s.length < pathLength) out.push({ n, head });
  }
  // je Warte-Platz nach Ankunft: jeder bleibt Ø + 5 cm hinter dem davor (läuft er auf, steht er)
  const key = sch.bufKey ?? waitAt.map((_, w) => String(w));
  for (const k of new Set(key.slice(1))) {
    let prevU = Infinity;
    for (const vi of waiting.filter((x) => key[x.w] === k).sort((a, b) => a.arrive - b.arrive)) {
      const u = Math.min(v * (t - vi.arrive), Math.min(0, prevU - sp));
      prevU = u;
      out.push({ n: vi.n, head: waitAt[vi.w] + u });
    }
  }
  for (let n = j; ; n++) {
    const head = feedHead - (n - j) * pitch;
    if (head <= 0) break;
    out.push({ n, head });
  }
  return out.sort((a, b) => a.n - b.n);
}
