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
  /** 0.375 Abschnitte des Wegs (mm), in denen der Stamm quer liegt – dort stauen sich Stämme mit Abstand Mitte–Mitte, sonst Ende an Anfang */
  querSpans?: [number, number][];
  /** 0.375 Tor am Anfang jedes Rundlaufs: Durchfahrt (gp) und Ankunft (ga) je Stamm, Lage (mm), Stau-Abstand längs (mm) */
  gp?: number[][];
  ga?: number[][];
  gateS?: number[];
  lenStep?: number;
  /** 0.375 Zeiten an jedem gemeinsamen Element (Prüfung Abstand) */
  xing?: Record<string, number[]>;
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
  /** 0.375: Stationen (Schlüssel wie im Weg), in denen der Stamm quer zur Fahrrichtung liegt (Querförderer) */
  quer?: Set<string>;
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
  const W = waitAt.length;
  // 0.375 (Basti): am Anfang jedes Rundlaufs ein „Tor“: ist der Rundlauf voll, warten die Stämme davor auf der Linie –
  // die Linie wird so weit wie möglich weiter bestückt; gestaut wird ohne Kollision (längs Stammlänge + kleiner Abstand)
  const gateS = waitAt.map((_, w) => (w ? waitAt[w - 1] + loopIn[w] * v : 0));
  const accGap = Math.max(BUFFER_GAP, sp - s.diaButt), lenStep = s.length + accGap;
  const room = new Map<string, number>();
  for (let w = W - 1; w >= 1; w--) room.set(bufKey[w], Math.max(1, Math.floor((gateS[w] - waitAt[w - 1]) / lenStep)));
  const cross = (from: number, to: number) => stations.flatMap((_, i) => (mergeEl.has(passOf[i].uid) && end(i) > from && end(i) <= to ? [{ e: passOf[i].uid, dt: (end(i) - from) / v }] : []));
  // vor dem Tor (ab Warte-Stelle w) und danach (ab Tor bis zur nächsten Warte-Stelle)
  const pre = waitAt.map((from, w) => cross(from, w + 1 < W ? gateS[w + 1] : Infinity));
  const post = waitAt.map((_, w) => (w + 1 < W ? cross(gateS[w + 1], waitAt[w + 1]) : []));
  type Q = { n: number; w: number; arrive: number };
  const run = (go: number[], autoGo: boolean) => {
    const rel: number[][] = [], arr: number[][] = [], gp: number[][] = [], ga: number[][] = [];
    const occ = new Map<string, number[]>();
    const keys = [...new Set(bufKey.slice(1))];
    const mk = <T,>(f: () => T) => new Map(keys.map((k) => [k, f()]));
    const gateQ = mk<Q[]>(() => []), bufQ = mk<Q[]>(() => []);
    const toGate = mk<number[]>(() => []), passed = mk<number[]>(() => []), ins = mk<number[]>(() => []), outs = mk<number[]>(() => []);
    const lastGate = mk<number>(() => -Infinity);
    // Kreis, durch den ein Stamm mehrmals fährt: er zählt vom ersten Hineinfahren bis zum letzten Verlassen; neue Stämme
    // stauen sich dann nicht vor dem Kreis auf der Linie (die brauchen die Rückkehrer), sondern warten in der Zuführung
    const reent = new Set(keys.filter((k) => bufKey.slice(1).filter((x) => x === k).length > 1));
    const newIn = mk<number[]>(() => []);
    const capOf = new Map(keys.map((k) => [k, caps[bufKey.indexOf(k)]]));
    let feedReady = hold / v, gi = 0, mode: 'fill' | 'frozen' | 'drain' = 'fill', now = 0, stall: number | undefined, frozenAt = 0;
    let active = 0; // Stämme, die im (ersten) Rundlauf sind oder noch einen Durchgang vor sich haben
    const earliest = (list: { e: string; dt: number }[], t0: number) => {
      let t = t0;
      for (let guard = 0; guard < 500; guard++) {
        let push = 0;
        for (const o of list) { const c = t + o.dt; for (const f of occ.get(o.e) ?? []) if (Math.abs(f - c) < tau - 1e-6) push = Math.max(push, f + tau - c); }
        if (push <= 0) break;
        t += push;
      }
      return t;
    };
    const reserve = (list: { e: string; dt: number }[], t: number) => { for (const o of list) occ.set(o.e, [...(occ.get(o.e) ?? []), t + o.dt]); };
    const clash = (a: { e: string; dt: number }[], ta: number, b: { e: string; dt: number }[], tb: number) =>
      a.some((x) => b.some((y) => x.e === y.e && Math.abs(ta + x.dt - (tb + y.dt)) < tau - 1e-6));
    // FIFO-Plätze: der m-te darf erst, wenn der (m − Plätze)-te weiter ist (null = noch nicht absehbar)
    const slotOf = (inn: number[], out: number[], c: number): number | null => {
      const i = inn.length - c;
      return i < 0 ? -Infinity : i < out.length ? out[i] : null;
    };
    const lineSlot = (k: string) => slotOf(toGate.get(k)!, passed.get(k)!, room.get(k)!);
    const loopSlot = (k: string) => slotOf(ins.get(k)!, outs.get(k)!, capOf.get(k)!);
    const leave = (n: number, w: number, t: number) => {
      rel[n][w] = t;
      reserve(pre[w], t);
      if (w + 1 < W) {
        const k = bufKey[w + 1], a = t + (gateS[w + 1] - waitAt[w]) / v;
        ga[n][w + 1] = a;
        gateQ.get(k)!.push({ n, w: w + 1, arrive: a });
        toGate.get(k)!.push(t);
      } else if (w > 0) active--;
    };
    for (let guard = 0; rel.length < count && guard < count * (W + 2) * 8; guard++) {
      type Ev = { kind: 'F' | 'G' | 'R'; t: number; k?: string; q?: Q; list: { e: string; dt: number }[] };
      const evs: Ev[] = [];
      // Zuführung
      if (W > 1) {
        const k1 = bufKey[1];
        const sl = lineSlot(k1);
        const sl2 = reent.has(k1) ? slotOf(newIn.get(k1)!, outs.get(k1)!, capOf.get(k1)!) : -Infinity;
        const frozenNew = reent.has(k1) && mode !== 'fill';
        if (sl !== null && sl2 !== null && !frozenNew) {
          const t = earliest(pre[0], Math.max(feedReady, sl, sl2 - (gateS[1] - hold) / v, now));
          evs.push({ kind: 'F', t, list: pre[0] });
        }
      }
      for (const k of keys) {
        // Tor: in den Rundlauf
        const g = gateQ.get(k)![0];
        const closed = mode === 'frozen' || (mode === 'drain' && g?.w === 1);
        if (g && !closed) {
          const again = g.w > 1 && bufKey[g.w - 1] === k;
          const sl = again ? -Infinity : loopSlot(k);
          if (sl !== null) { const t = earliest(post[g.w - 1], Math.max(g.arrive, lastGate.get(k)! + lenStep / v, sl, now)); evs.push({ kind: 'G', t, k, q: g, list: post[g.w - 1] }); }
        }
        // Warte-Platz: raus aus dem Rundlauf
        const r = bufQ.get(k)![0];
        if (r && mode !== 'frozen') {
          const sl = r.w + 1 < W ? lineSlot(bufKey[r.w + 1]) : -Infinity;
          if (sl !== null) { const t = earliest(pre[r.w], Math.max(r.arrive, sl, now)); evs.push({ kind: 'R', t, k, q: r, list: pre[r.w] }); }
        }
      }
      const goT = opts.rule === 'fill' && gi < go.length ? go[gi] : Infinity;
      // Vorfahrt: Linie (Füllen/Linie) – ein Rückkehrer nur, wenn er den nächsten neuen Stamm nicht aufhält; beim Leerfahren umgekehrt
      const F = evs.find((e) => e.kind === 'F');
      const ok = evs.filter((e) => {
        if (!F || e === F) return true;
        if (e.kind !== 'R') return true;
        return mode === 'drain' || e.t >= F.t || !clash(e.list, e.t, F.list, F.t);
      }).filter((e) => {
        if (mode !== 'drain' || e.kind !== 'F') return true;
        return !evs.some((r) => r.kind === 'R' && r.t < e.t + tau && clash(r.list, r.t, e.list, e.t));
      });
      const best = ok.sort((x, y) => x.t - y.t)[0];
      if (Number.isFinite(goT) && goT <= (best?.t ?? Infinity)) {
        gi++; now = Math.max(now, goT);
        if (mode !== 'drain') mode = 'drain';
        continue;
      }
      if (!best) {
        if (autoGo && mode === 'frozen') { mode = 'drain'; continue; }
        stall = mode === 'frozen' ? frozenAt : now;
        break;
      }
      now = best.t;
      if (best.kind === 'F') {
        const n = rel.length;
        rel.push(Array(W).fill(Infinity)); arr.push(Array(W).fill(Infinity)); gp.push(Array(W).fill(Infinity)); ga.push(Array(W).fill(Infinity));
        leave(n, 0, best.t);
        if (W > 1 && reent.has(bufKey[1])) newIn.get(bufKey[1])!.push(best.t);
        feedReady = best.t + tau;
        continue;
      }
      const q = best.q!, k = best.k!;
      if (best.kind === 'G') {
        gateQ.get(k)!.shift();
        gp[q.n][q.w] = best.t; passed.get(k)!.push(best.t); lastGate.set(k, best.t);
        if (!(q.w > 1 && bufKey[q.w - 1] === k)) ins.get(k)!.push(best.t);
        reserve(best.list, best.t);
        if (q.w === 1) active++;
        const a = best.t + (waitAt[q.w] - gateS[q.w]) / v;
        arr[q.n][q.w] = a;
        bufQ.get(k)!.push({ n: q.n, w: q.w, arrive: a });
        bufQ.get(k)!.sort((x, y) => x.arrive - y.arrive);
        // Füllen: Rundlauf voll → alles steht (bis „leer fahren“)
        if (opts.rule === 'fill' && mode === 'fill' && k === bufKey[1] && ins.get(k)!.length - outs.get(k)!.length >= capOf.get(k)!) {
          mode = 'frozen'; frozenAt = best.t;
          if (autoGo) mode = 'drain';
        }
        continue;
      }
      // R: vom Warte-Platz weiter
      bufQ.get(k)!.shift();
      if (q.w + 1 >= W || bufKey[q.w + 1] !== k) outs.get(k)!.push(best.t);
      leave(q.n, q.w, best.t);
      if (mode === 'drain' && active === 0) mode = 'fill';
    }
    return { rel, arr, gp, ga, stall, occ };
  };
  const cur = run(opts.go ?? [], !!opts.autoGo);
  const steady = opts.rule === 'fill' && !opts.autoGo ? run([], true) : cur;
  const A = steady.rel.map((r) => r[0]), a = Math.floor(A.length / 3), b = A.length - 1;
  const period = b > a ? (A[b] - A[a]) / (b - a) : tau * passes;
  const done = A.map((_, n) => n).filter((n) => n >= a && Number.isFinite(steady.rel[n][W - 1]));
  const mean = (f: (n: number) => number) => (done.length ? done.reduce((m, n) => m + f(n), 0) / done.length : 0);
  const inSys = mean((n) => steady.rel[n][W - 1] - A[n]);
  const loopWait = mean((n) => steady.rel[n].slice(1).reduce((m, r, w) => m + (r - steady.arr[n][w + 1]), 0));
  const xing = Object.fromEntries([...cur.occ].map(([k, l]) => [k, [...l].sort((x, y) => x - y)]));
  return {
    hold, pitch, tau, v, admit: cur.rel.map((r) => r[0]), passes, period, wait: Math.max(0, period - tau),
    through: hold / v + inSys + (pathLength + s.length - waitAt[W - 1]) / v,
    rule: opts.rule, rel: cur.rel, arr: cur.arr, gp: cur.gp, ga: cur.ga, gateS, lenStep, xing, waitAt, sp, caps, places, loopIn, bufKey,
    // Warte-Plätze gelten immer als quer; dazu alle Querförderer aus dem Fahrweg
    querSpans: [...into.slice(1).map((i): [number, number] => [stations[i - 1].s0, end(i - 1)]),
      ...stations.flatMap((st, i): [number, number][] => (opts.quer?.has(st.uid) ? [[st.s0, end(i)]] : []))], cap: Math.min(...caps.slice(1)), loopWait,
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

/**
 * 0.371/0.375 Regel Linie/Füllen: Lage der Stämme. Vor jedem Warte-Platz eine Reihe (erst die im Rundlauf, dann die am Tor
 * davor auf der Linie): jeder hält hinter dem Vordermann an – liegt der quer (Querförderer), mit Abstand Mitte–Mitte,
 * liegt er längs, hinter seinem Ende (Stammlänge + kleiner Abstand). Keine Kollision im Stau.
 */
function logsByBuffer(sch: LoopSchedule, s: SimSettings, pathLength: number, t: number): LogPose[] {
  const { hold, pitch, v, admit } = sch;
  const rel = sch.rel!, gp = sch.gp!, ga = sch.ga!, arr = sch.arr!, waitAt = sch.waitAt!, gateS = sch.gateS!, sp = sch.sp!, W = waitAt.length;
  const lenStep = sch.lenStep ?? s.length + BUFFER_GAP;
  const spans = sch.querSpans ?? [];
  const isQuer = (x: number) => spans.some(([a, b]) => x > a + 1e-6 && x <= b + 1e-6);
  const key = sch.bufKey ?? waitAt.map((_, w) => String(w));
  let j = admit.findIndex((a) => a > t);
  if (j < 0) j = admit.length;
  const out: LogPose[] = [];
  type R = { n: number; w: number; inLoop: boolean; order: number; free: number; gate: number };
  const rows = new Map<string, R[]>();
  for (let n = 0; n < j; n++) {
    let w = 0;
    while (w + 1 < W && rel[n][w + 1] <= t) w++;
    const free = waitAt[w] + v * (t - rel[n][w]);
    if (w + 1 >= W) { if (free - s.length < pathLength) out.push({ n, head: free }); continue; }
    const inLoop = gp[n][w + 1] <= t;
    // Lage relativ zum Warte-Platz (≤ 0); vor dem Tor höchstens bis ans Tor
    const x = inLoop ? v * (t - arr[n][w + 1]) : free - waitAt[w + 1];
    const k = key[w + 1];
    if (!rows.has(k)) rows.set(k, []);
    rows.get(k)!.push({ n, w: w + 1, inLoop, order: inLoop ? arr[n][w + 1] : ga[n][w + 1], free: x, gate: gateS[w + 1] - waitAt[w + 1] });
  }
  for (const list of rows.values()) {
    list.sort((a, b) => (a.inLoop === b.inLoop ? a.order - b.order : a.inLoop ? -1 : 1));
    let prev: { x: number; w: number } | null = null;
    for (const r of list) {
      let x = Math.min(r.free, 0, r.inLoop ? Infinity : r.gate);
      if (prev) x = Math.min(x, prev.x - (isQuer(waitAt[prev.w] + prev.x) ? sp : lenStep));
      prev = { x, w: r.w };
      out.push({ n: r.n, head: waitAt[r.w] + x });
    }
  }
  // Zuführung: steht an der Halte-Stelle, Stämme dahinter mit Abstand
  const feedHead = j === 0 ? Math.min(v * Math.max(0, t), hold) : hold + Math.min(v * (t - admit[j - 1]), pitch) - pitch;
  for (let n = j; ; n++) {
    const head = feedHead - (n - j) * pitch;
    if (head <= 0) break;
    out.push({ n, head });
  }
  return out.sort((a, b) => a.n - b.n);
}
