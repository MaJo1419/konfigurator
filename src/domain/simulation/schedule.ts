/**
 * Eintakten im Rundlauf – mehrere Stämme gleichzeitig (0.368, neu gerechnet 0.376).
 *
 * 0.376 (Basti 02.12.2026 „Kollisionen beim Eintakten, erst müssen die Stämme in der Linie weg“):
 * Statt nur Zeitabstände an einzelnen Elementen zu prüfen, fährt jetzt jeder Stamm Schritt für Schritt im Grundriss.
 * Er belegt genau die Fläche, die die Animation zeichnet (Länge × Durchmesser, längs oder quer), und fährt nie in einen
 * anderen Stamm hinein – er hält dahinter an (längs Ende an Anfang + 5 cm, quer im eingestellten Abstand).
 * Darüber liegen die Regeln:
 * - Halte-Stelle der Zuführung: neue Stämme warten dort, bis sie dürfen.
 * - Tor am Anfang jedes Rundlaufs: hinein nur, wenn dort Platz ist (max. Stämme im Rundlauf).
 * - Warte-Platz am Ende jedes Rundlaufs (letzter Förderer): Rückkehrer warten dort, bis sie einschleusen dürfen.
 * - Auf der Linie stauen sich Stämme nur dort, wo kein Rückkehrer durch muss. Fährt der Rückkehrer über dieselbe Linie
 *   (Bastis Anlage), warten neue Stämme in der Zuführung, bis im Rundlauf ein Platz für sie frei ist.
 * Vorfahrt: Regel Rundlauf – die Zuführung wartet, bis ein zurückkommender Stamm sicher vorbei ist; Regel Linie/Füllen –
 * der Rückkehrer schleust nur ein, wenn er keinem Stamm der Linie in den Weg kommt.
 */
import { splitKey } from '../route';
import type { FlowPath, LogPose, SimSettings } from './flow';

export interface LoopSchedule {
  /** Halte-Stelle auf dem Weg (mm, Spitze): hier wartet die Zuführung */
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
  /** Regel Linie/Füllen: Abfahrt je Stamm an jeder Warte-Stelle (0 = Zuführung, w = Warte-Platz vor Durchgang w+1; Infinity = noch nicht) und Ankunft dort */
  rel?: number[][];
  arr?: number[][];
  /** Lage der Warte-Stellen (mm, Spitze) */
  waitAt?: number[];
  /** Plätze je Schleife (Index wie waitAt, 0 = Zuführung = unbegrenzt) */
  caps?: number[];
  /** 0.382: Zeiten, in denen der Rundlauf (Regel Füllen) leer gefahren wird: [von, bis] (bis = Infinity, solange es läuft) */
  drains?: [number, number][];
  /** Tor am Anfang jedes Rundlaufs: Durchfahrt (gp) und Ankunft (ga) je Stamm, Lage (mm, Spitze) */
  gp?: number[][];
  ga?: number[][];
  gateS?: number[];
  /** Stau-Abstand längs (mm, Spitze–Spitze) */
  lenStep?: number;
  /** Plätze auf dem Warte-Platz (Länge ÷ Abstand) */
  places?: number[];
  /** Warte-Platz (Element) je Warte-Stelle – gleiche Werte = derselbe Kreis */
  bufKey?: string[];
  /** Abstand der wartenden Stämme auf dem hinteren Querförderer (Mitte–Mitte) und wie viele dort Platz haben */
  sp?: number;
  cap?: number;
  /** 0.376: wie viele Stämme sich vor dem Tor auf der Linie stauen dürfen, ohne einem Rückkehrer im Weg zu liegen */
  room?: number[];
  /** 0.377: so viele Stämme passen dicht an dicht in den Rundlauf (je Warte-Stelle) */
  fit?: number[];
  /** Regel Füllen: Rundlauf voll und alles steht (Zeit, ab der es steht) */
  stall?: number;
  /** mittlere Wartezeit eines Stamms auf dem Warte-Platz (s, je Stamm über alle Durchgänge) */
  loopWait?: number;
  /** 0.376: Fahrt je Stamm (Knick-Punkte Zeit/Spitze), Zeit, ab der er raus ist, und wann er erscheint */
  traj?: { t: number[]; h: number[]; out: number; born: number }[];
}

/**
 * 0.371 (Basti 02.12.): wer hat Vorfahrt an der Einschleus-Stelle?
 * - 'loop': der Stamm aus dem Kreis (Zuführung wartet) – Standard
 * - 'line': die Linie; Rückkehrer warten auf dem hinteren Querförderer und schleusen in Lücken ein. Ist der Rundlauf voll, hält die Linie, bis Platz ist.
 * - 'fill': wie 'line', aber ist der Rundlauf voll, steht er, bis „Rundlauf leer fahren“ gedrückt wird; dann fahren alle Stämme aus dem Kreis raus, danach läuft die Linie wieder an.
 */
export type LoopRule = 'loop' | 'line' | 'fill';
/** Abstand der Stämme im Stau: 5 cm (Basti) */
export const BUFFER_GAP = 50;

export interface LoopOpts {
  rule?: LoopRule;
  /** Regel Füllen: Zeitpunkte (s), zu denen „Rundlauf leer fahren“ gedrückt wurde */
  go?: number[];
  /** Regel Füllen: sobald voll, sofort leer fahren (für die Kapa – bester Fall) */
  autoGo?: boolean;
  /** 0.374: Elemente der Rückwege (loopUids) – dort beginnt der Rundlauf */
  loopMembers?: Set<string>;
  /** nur zur Fehlersuche: Zustand ausgeben, wenn nichts mehr fährt */
  debug?: (s: string) => void;
}

/** Fläche eines Stamms im Grundriss (Mitte, Richtung längs/quer, halbe Länge/Breite) und ob er quer zur Fahrt liegt */
interface Rect { cx: number; cy: number; ux: number; uy: number; hu: number; hw: number; quer: boolean }

/** Grundriss des Wegs: Lage eines Stamms aus seiner Spitze – genau wie die Animation ihn zeichnet (Mitte, Achse aus dem Fahrweg) */
function footprint(path: FlowPath, s: SimSettings) {
  const { pts, cum, stations } = path;
  const anyAxis = stations.some((st) => st.axis);
  const L = s.length, hw = s.diaButt / 2;
  const seg = (c: number) => {
    let lo = 0, hi = Math.max(0, pts.length - 2);
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cum[m] <= c) lo = m; else hi = m - 1; }
    return lo;
  };
  // 0.376: gleiche Lage → gleiche Fläche (auf 1 mm gerundet, gemerkt)
  const memo = new Map<number, Rect>();
  return (head: number): Rect => {
    const key = Math.round(head);
    const got = memo.get(key);
    if (got) return got;
    if (memo.size > 300000) memo.clear();
    const r = calc(key);
    memo.set(key, r);
    return r;
  };
  function calc(head: number): Rect {
    const c = head - L / 2;
    let px = 0, py = c, dx = 0, dy = 1;
    if (pts.length >= 2) {
      const i = seg(c), a = pts[i], b = pts[i + 1];
      const len = cum[i + 1] - cum[i] || 1;
      dx = (b[0] - a[0]) / len; dy = (b[1] - a[1]) / len;
      const k = c - cum[i];
      px = a[0] + dx * k; py = a[1] + dy * k;
    } else if (pts.length === 1) { px = pts[0][0]; py = pts[0][1] + c; }
    let ux = dx, uy = dy;
    if (anyAxis) {
      let lo = 0, hi = stations.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (stations[m].s0 <= c) lo = m; else hi = m - 1; }
      const ax = stations[lo]?.axis;
      if (ax && Math.hypot(ax[0], ax[1]) > 1e-6) { const n = Math.hypot(ax[0], ax[1]); ux = ax[0] / n; uy = ax[1] / n; }
    }
    const dl = Math.hypot(dx, dy) || 1;
    const quer = Math.abs((ux * dx + uy * dy) / dl) < 0.5;
    return { cx: px, cy: py, ux, uy, hu: L / 2, hw, quer };
  }
}

/** Überlappen sich zwei Stämme? ml/mw = Zuschlag je Seite längs/quer (Abstand, der frei bleiben muss) */
function hit(a: Rect, b: Rect, ml: number, mwA: number, mwB: number) {
  const dx = a.cx - b.cx, dy = a.cy - b.cy;
  if (dx * dx + dy * dy > (a.hu + b.hu + 2 * ml + a.hw + b.hw + mwA + mwB) ** 2) return false;
  const ahu = a.hu + ml, ahw = a.hw + mwA, bhu = b.hu + ml, bhw = b.hw + mwB;
  const axes: [number, number][] = [[a.ux, a.uy], [-a.uy, a.ux], [b.ux, b.uy], [-b.uy, b.ux]];
  for (const [x, y] of axes) {
    const pa = Math.abs(a.ux * x + a.uy * y) * ahu + Math.abs(-a.uy * x + a.ux * y) * ahw;
    const pb = Math.abs(b.ux * x + b.uy * y) * bhu + Math.abs(-b.uy * x + b.ux * y) * bhw;
    if (Math.abs(dx * x + dy * y) >= pa + pb - 1e-6) return false;
  }
  return true;
}

/**
 * Zeitplan für einen Fahrweg mit mehreren Durchgängen (Stationen mit Schlüssel „uid#2“ für den 2. Durchgang).
 * Gibt null zurück, wenn der Weg nur einen Durchgang hat.
 */
export function loopSchedule(path: FlowPath, s: SimSettings, count = 240, opts: LoopOpts = {}): LoopSchedule | null {
  const stations = path.stations;
  const passOf = stations.map((st) => splitKey(st.uid));
  const passes = passOf.reduce((m, p) => Math.max(m, p.pass), 1);
  if (passes < 2) return null;
  const rule: LoopRule = opts.rule ?? 'loop';
  const report = rule === 'line' || rule === 'fill';
  // 0.379: Plätze je Rundlauf zählen bei ALLEN Regeln (sonst läuft ein Kreis voll, der über die Linie geschlossen ist)
  const buffered = true;
  const v = (s.feed * 1000) / 60, L = s.length, pitch = L + s.gap, tau = pitch / v;
  const end = (i: number) => stations[i].s1 ?? stations[i + 1]?.s0 ?? path.length;
  const rect = footprint(path, s);
  // Einschleus-Element je weiterem Durchgang (sein erstes Element) – der Warte-Platz ist das Element davor
  const into: number[] = [];
  for (let k = 2; k <= passes; k++) { const i = passOf.findIndex((p) => p.pass === k); if (i < 1) return null; into[k - 1] = i; }
  const W = passes; // Warte-Stellen: 0 = Zuführung, w = Warte-Platz vor Durchgang w+1
  // Anfang jedes Rundlaufs: erstes Element des Rückwegs (loopMembers) vor dem Warte-Platz, sonst der Warte-Platz selbst
  const mem = opts.loopMembers;
  const loopStart = [0, ...into.slice(1).map((i) => {
    let j = i - 1;
    while (mem && j > 0 && passOf[j - 1].pass === passOf[j].pass && mem.has(passOf[j - 1].uid) && mem.has(passOf[j].uid)) j--;
    return j;
  })];
  const inLoopRegion = (i: number) => loopStart.some((a, w) => w > 0 && i >= a && i < into[w]);
  // Stichproben der Lage (Spitze) entlang ausgewählter Elemente
  const samples = (pick: (i: number) => boolean) => {
    const out: Rect[] = [];
    stations.forEach((st, i) => {
      if (!pick(i)) return;
      for (let c = st.s0; c <= end(i) + 1e-6; c += 100) out.push(rect(c + L / 2));
    });
    return out;
  };
  const clearOf = (r: Rect, list: Rect[], ml = 25) => !list.some((x) => hit(r, x, ml, 25, 25));
  // Halte-Stelle: vor dem ersten Element, über das auch ein Rückkehrer fährt, und frei von allem, was aus dem Kreis kommt
  const seen = new Map<string, number>();
  for (const p of passOf) seen.set(p.uid, (seen.get(p.uid) ?? 0) + 1);
  const firstShared = passOf.findIndex((p) => p.pass === 1 && (seen.get(p.uid) ?? 0) > 1);
  const returners = samples((i) => i >= loopStart[1]);
  let hold = firstShared >= 0 ? stations[firstShared].s0 : stations[into[1]].s0;
  for (let k = 0; k < 400 && !clearOf(rect(hold), returners, s.gap / 2); k++) hold -= 100;
  const sp = s.loopPitch ?? s.diaButt + BUFFER_GAP;
  const lenStep = L + BUFFER_GAP;
  // Warte-Platz je Schleife: so weit vorn wie möglich, ohne in die Linie zu ragen
  const bufKey = ['', ...into.slice(1).map((i) => passOf[i - 1].uid)];
  const lineLane = (w: number) => samples((i) => i < loopStart[w] && !inLoopRegion(i));
  const waitAt = [hold, ...into.slice(1).map((i, k) => {
    const lane = lineLane(k + 1), lo = stations[i - 1].s0 + L / 2;
    let h = stations[i].s0;
    while (h > lo && !clearOf(rect(h), lane)) h -= 50;
    return Math.max(h, lo);
  })];
  const gateS = [0, ...loopStart.slice(1).map((j) => stations[j].s0)];
  const places = [Infinity, ...into.slice(1).map((i) => Math.max(1, Math.floor((end(i - 1) - stations[i - 1].s0) / sp)))];
  // 0.377: wie viele Stämme passen dicht an dicht in den Rundlauf (Warte-Platz zurück bis zum Tor)? Mehr lassen wir nicht hinein –
  // sonst staut er bis auf die Linie zurück und nichts läuft mehr (Basti: „sobald die Linie steht, läuft sie nicht mehr an“)
  const mwQ = Math.max(25, (sp - s.diaButt) / 2), mwOf = (r: Rect) => (r.quer ? mwQ : 25);
  const fit = waitAt.map((h0, w) => {
    if (!w) return Infinity;
    let n = 1, prev = rect(h0);
    for (let h = h0 - 20; h > gateS[w] && n < 999; h -= 20) {
      const r = rect(h);
      if (!hit(r, prev, 25, mwOf(r), mwOf(prev))) { n++; prev = r; }
    }
    return n;
  });
  const caps = places.map((p, w) => (w ? Math.max(1, Math.min(s.loopMax?.[bufKey[w]] ?? p, fit[w] - 1)) : p));
  // Stau vor dem Tor: nur dort, wo kein Rückkehrer durch muss (Warte-Platz, Einschleusen und alles danach)
  const room = gateS.map((g, w) => {
    if (!w) return 0;
    const later = samples((i) => i === into[w] - 1 || (i >= into[w] && !inLoopRegion(i)));
    let n = 0;
    for (let h = g; h >= waitAt[w - 1] + L && n < 200; h -= lenStep, n++) if (!clearOf(rect(h), later)) break;
    return n;
  });
  // Halte-Punkte je Stamm der Reihe nach: Zuführung, dann je Schleife Tor und Warte-Platz
  type Cp = { kind: 'hold' | 'gate' | 'buf'; w: number; s: number };
  const cps: Cp[] = [{ kind: 'hold', w: 0, s: hold }];
  for (let w = 1; w < W; w++) {
    if (buffered) cps.push({ kind: 'gate', w, s: Math.max(gateS[w], cps[cps.length - 1].s) });
    if (buffered) cps.push({ kind: 'buf', w, s: Math.max(waitAt[w], cps[cps.length - 1].s) });
  }
  const ctx = { path, s, count, rule, buffered, v, L, tau, rect, cps, bufKey, caps, room, into, loopStart, W, hold, sp, stations, passOf };
  const cur = simulate(ctx, opts.go ?? [], !!opts.autoGo, opts.debug);
  const steady = rule === 'fill' && !opts.autoGo ? simulate(ctx, [], true) : cur;
  const A = steady.rel.map((r) => r[0]).filter(Number.isFinite), a = Math.floor(A.length / 3), b = A.length - 1;
  const period = b > a + 2 ? (A[b] - A[a]) / (b - a) : tau * passes;
  const done = steady.traj.map((_, n) => n).filter((n) => n >= a && Number.isFinite(steady.traj[n].out) && Number.isFinite(steady.rel[n][0]));
  const mean = (f: (n: number) => number) => (done.length ? done.reduce((m, n) => m + f(n), 0) / done.length : 0);
  const through = Math.max(0, hold) / v + mean((n) => steady.traj[n].out - steady.rel[n][0]);
  const loopWait = report ? mean((n) => steady.rel[n].slice(1).reduce((m, r, w) => m + Math.max(0, r - steady.arr[n][w + 1]), 0)) : undefined;
  return {
    hold, pitch, tau, v, admit: cur.rel.map((r) => r[0]), passes, period, wait: Math.max(0, period - tau), through, rule: opts.rule,
    traj: cur.traj, waitAt, gateS, lenStep, sp, places, caps, room, fit,
    ...(report ? { rel: cur.rel, arr: cur.arr, gp: cur.gp, ga: cur.ga, bufKey, cap: Math.min(...caps.slice(1)), loopWait } : {}),
    ...(cur.stall !== undefined ? { stall: cur.stall } : {}),
    ...(report ? { drains: cur.drains } : {}),
  };
}

type Ctx = {
  path: FlowPath; s: SimSettings; count: number; rule: LoopRule; buffered: boolean; v: number; L: number; tau: number;
  rect: (h: number) => Rect; cps: { kind: 'hold' | 'gate' | 'buf'; w: number; s: number }[]; bufKey: string[]; caps: number[]; room: number[];
  into: number[]; loopStart: number[]; W: number; hold: number; sp: number;
  stations: FlowPath['stations']; passOf: { uid: string; pass: number }[];
};

/** Schritt-für-Schritt-Fahrt aller Stämme (dt 0,2 s) */
function simulate(c: Ctx, go: number[], autoGo: boolean, dbg?: (s: string) => void) {
  const { v, L, tau, rect, cps, bufKey, caps, room, W, rule, buffered, path, s } = c;
  const dt = 0.2, d = v * dt, gap = s.gap;
  const mwQ = Math.max(25, (c.sp - s.diaButt) / 2);
  const AHEAD = L / 2 + gap, SWEEP_STEP = 500, NEAR_PATH = L * 2 + gap * 2 + AHEAD;
  const FAR2 = (2 * L + 2 * AHEAD + 2 * s.diaButt) ** 2;
  const spawnAt = Math.min(0, c.hold);
  type Log = { next: number; n: number; h: number; cp: number; ok: boolean; moved: boolean; slots: Set<string>; pend: string | null; r: Rect; t: number[]; hs: number[]; rate: number; out: number; born: number };
  const logs: Log[] = [], live: Log[] = [];
  const rel: number[][] = [], arr: number[][] = [], gp: number[][] = [], ga: number[][] = [];
  const keys = [...new Set(bufKey.slice(1))];
  const holders = new Map(keys.map((k) => [k, 0])), pending = new Map(keys.map((k) => [k, 0]));
  const capOf = (k: string) => (buffered ? caps[bufKey.indexOf(k)] : Infinity);
  const roomOf = (k: string) => room[bufKey.indexOf(k)] ?? 0;
  const k1 = bufKey[1];
  let mode = 'fill' as 'fill' | 'frozen' | 'drain', frozenAt = 0, stall: number | undefined, gi = 0, feedReady = 0, lastSpawn = -Infinity;
  let still = 0;
  const drains: [number, number][] = [];
  let prevMode = mode as string;
  // Abstand zwischen zwei Stämmen: nebeneinander quer = eingestellter Abstand Mitte–Mitte, sonst nur 5 cm
  const hitP = (a: Rect, b: Rect, ml = 25) => {
    // der Abstand gilt nur für Stämme auf demselben Querförderer (Mitte auf Mitte), nicht für quer kreuzende Stämme anderer Förderer
    const side = a.quer && b.quer && Math.abs((a.cx - b.cx) * a.ux + (a.cy - b.cy) * a.uy) < 600;
    const m = side ? mwQ : 25;
    return hit(a, b, ml, m, m);
  };
  // wer schon mit mir überlappt (Sonderfall Übergang), hält mich nicht fest – sonst stünden beide für immer
  const R2 = (L + 2 * s.diaButt + 4 * mwQ + 100) ** 2;
  const blockedBy = (me: Log, r: Rect) => {
    for (const o of live) {
      if (o === me) continue;
      const dx = o.r.cx - r.cx, dy = o.r.cy - r.cy;
      if (dx * dx + dy * dy > R2) continue;
      if (hitP(r, o.r) && !hitP(me.r, o.r)) return true;
    }
    return false;
  };
  // nächster Halt eines Stamms (Spitze), wenn er den aktuellen schon frei hat
  const stopAhead = (o: Log) => {
    for (let i = o.cp + (o.ok ? 1 : 0); i < cps.length; i++) {
      const cp = cps[i];
      if (cp.kind === 'gate' && o.slots.has(bufKey[cp.w])) continue;
      return cp.s;
    }
    return Infinity;
  };
  /** Kommt `me` (ab jetzt fahrend bis `meStop`) in den nächsten `H` s einem der `others` zu nah (Stammlänge + Lücke)? */
  const conflict = (me: Log, meStop: number, others: Log[], H: number, extra: Log[] = []) => {
    const reach = v * H + 2 * L + gap;
    const near = [...others, ...extra].filter((o) => o !== me && Math.hypot(o.r.cx - me.r.cx, o.r.cy - me.r.cy) < reach)
      .map((o) => { const ex = extra.includes(o); return { h: o.h, moving: true, stop: ex ? Infinity : stopAhead(o) }; });
    if (!near.length) return false;
    for (let tt = 0; tt <= H + 1e-9; tt += 0.5) {
      const r = rect(Math.min(me.h + v * tt, meStop));
      for (const o of near) {
        const oh = o.moving ? Math.min(o.h + v * tt, o.stop) : o.h;
        if (hitP(r, rect(oh), gap / 2)) return true;
      }
    }
    return false;
  };
  // Platz im nächsten Rundlauf: Plätze frei, oder Stau vor dem Tor ohne Rückkehrer im Weg
  const canEnter = (k: string) => {
    if (!buffered) return true;
    if (mode === 'frozen' && roomOf(k) === 0) return false;
    return holders.get(k)! + pending.get(k)! < capOf(k) + roomOf(k);
  };
  const enter = (me: Log, k: string) => {
    if (!buffered) return;
    if (roomOf(k) === 0 && holders.get(k)! < capOf(k)) { holders.set(k, holders.get(k)! + 1); me.slots.add(k); afterTake(k); }
    else { pending.set(k, pending.get(k)! + 1); me.pend = k; }
  };
  const afterTake = (k: string) => {
    if (rule === 'fill' && mode === 'fill' && k === k1 && holders.get(k)! >= capOf(k)) { mode = autoGo ? 'drain' : 'frozen'; frozenAt = now; }
  };
  const knot = (o: Log, t: number) => { o.t.push(t); o.hs.push(o.h); };
  let now = 0;
  const tMax = 40000;
  for (; now < tMax; now += dt) {
    // „Rundlauf leer fahren“
    while (gi < go.length && go[gi] <= now + 1e-9) { gi++; if (rule === 'fill') mode = 'drain'; }
    if (mode === 'frozen' && autoGo) mode = 'drain';
    // neuer Stamm in die Zuführung
    if (logs.length < c.count && now >= lastSpawn + tau - 1e-9) {
      const r = rect(spawnAt);
      if (!live.some((o) => hitP(r, o.r))) {
        const n = logs.length;
        const o: Log = { next: 0, n, h: spawnAt, cp: 0, ok: false, moved: false, slots: new Set(), pend: null, r, t: [], hs: [], rate: 0, out: Infinity, born: now };
        knot(o, now);
        logs.push(o); live.push(o); lastSpawn = now;
        rel.push(Array(W).fill(Infinity)); arr.push(Array(W).fill(Infinity)); gp.push(Array(W).fill(Infinity)); ga.push(Array(W).fill(Infinity));
      }
    }
    // Entscheidungen an den Halte-Punkten (wer vorn ist, zuerst)
    live.sort((a, b) => b.h - a.h);
    const lineOf = (w: number) => live.filter((o) => o.cp < cps.length && cps[o.cp].kind !== 'buf' && (cps[o.cp].w < w || (cps[o.cp].w === w && cps[o.cp].kind === 'gate' && !o.ok)) && (o.cp > 0 || o.ok));
    const holdLog = live.find((o) => o.cp === 0 && !o.ok && o.h >= c.hold - 0.5);
    const feedFree = () => holdLog !== undefined && now >= feedReady - 1e-9 && mode !== 'drain' && canEnter(k1);
    for (const o of live) {
      if (o.ok || o.cp >= cps.length) continue;
      const cp = cps[o.cp];
      if (o.h < cp.s - 0.5) continue;
      if (cp.kind !== 'gate') { if (now < o.next) continue; o.next = now + 0.6 - 1e-9; }
      if (cp.kind === 'hold') {
        if (!feedFree() || o !== holdLog) continue;
        if (rule === 'loop') {
          // Rückkehrer haben Vorfahrt: nur los, wenn keiner, der aus dem Kreis kommt, dem neuen Stamm zu nah kommt
          const back = live.filter((x) => x !== o && x.h > o.h && x.cp >= 0 && isReturner(c, x.h));
          const H = Math.min(60, (end(c, c.into[1]) - o.h + L + gap) / v);
          if (conflict(o, Infinity, back, Math.max(H, 2 * tau))) continue;
        }
        o.ok = true; rel[o.n][0] = Infinity; feedReady = now + tau;
        if (W > 1) enter(o, k1);
        continue;
      }
      const k = bufKey[cp.w];
      if (cp.kind === 'gate') {
        ga[o.n][cp.w] = Math.min(ga[o.n][cp.w], now);
        if (o.slots.has(k)) { o.ok = true; continue; }
        if (mode === 'frozen' || (mode === 'drain' && cp.w === 1)) continue;
        if (holders.get(k)! >= capOf(k)) continue;
        holders.set(k, holders.get(k)! + 1); o.slots.add(k);
        if (o.pend === k) { pending.set(k, pending.get(k)! - 1); o.pend = null; }
        o.ok = true; afterTake(k);
        continue;
      }
      // Warte-Platz: einschleusen
      arr[o.n][cp.w] = Math.min(arr[o.n][cp.w], now);
      // 0.382: bei „voll, wartet auf leer fahren“ leert sich der letzte Kreis trotzdem, sobald Platz da ist (nur bei mehreren Schleifen – eine einzige bleibt voll)
      if (mode === 'frozen' && !(W > 2 && cp.w === W - 1)) continue;
      const nextK = cp.w + 1 < W ? bufKey[cp.w + 1] : null;
      const leaving = nextK !== k;
      if (nextK && leaving && !canEnter(nextK)) continue;
      const H = Math.max(2 * tau, Math.min(60, (end(c, c.into[cp.w]) - o.h + L + gap) / v));
      const extra = mode !== 'drain' && feedFree() && holdLog && cp.w === 1 ? [holdLog] : [];
      if (rule !== 'loop' && conflict(o, Infinity, lineOf(cp.w), H, extra)) continue;
      o.ok = true;
      if (leaving) {
        o.slots.delete(k); holders.set(k, holders.get(k)! - 1);
        if (nextK) enter(o, nextK);
      }
      if (mode === 'drain' && holders.get(k1)! === 0 && pending.get(k1)! === 0) mode = 'fill';
    }
    if (mode === 'drain' && holders.get(k1)! === 0) mode = 'fill';
    if (mode === 'drain' && prevMode !== 'drain') drains.push([now, Infinity]);
    else if (mode !== 'drain' && prevMode === 'drain' && drains.length) drains[drains.length - 1][1] = now;
    prevMode = mode;
    // Fahren: jeder so weit, wie Halte-Punkt, Vordermann und Vorfahrt an Kreuzungen es zulassen
    let movedAny = false;
    // 0.378: Kreuzungen. Wer weiter vorn im Weg ist (z. B. ein Rückkehrer vor der Landestelle), hat Vorfahrt gegenüber einem Stamm,
    // der an anderer Stelle des Wegs auf dieselbe Fläche zufährt. Sonst blockieren sich beide an der Kreuzung (nichts läuft mehr an).
    const waitsAtStop = (o: Log) => o.cp < cps.length && !o.ok && o.h >= cps[o.cp].s - 0.5;
    const sweepOf = new Map<Log, Rect[]>();
    const sweep = (o: Log) => {
      let s0 = sweepOf.get(o);
      if (!s0) {
        s0 = [o.r];
        // wer gerade nicht fährt (steht hinter einem anderen), hat keinen Fahrweg vor sich, den ein anderer meiden müsste
        if (!waitsAtStop(o) && o.moved) {
          const stop = o.cp < cps.length && !o.ok ? cps[o.cp].s : Infinity, to = Math.min(o.h + AHEAD, stop);
          for (let h = o.h + SWEEP_STEP; h < to; h += SWEEP_STEP) s0.push(rect(h));
          if (to > o.h + 1) s0.push(rect(to));
        }
        sweepOf.set(o, s0);
      }
      return s0;
    };
    const overlapsAny = (r: Rect, list: Rect[]) => list.some((x) => hitP(r, x));
    const yields = (o: Log) => {
      if (waitsAtStop(o)) return false;
      const mine = sweep(o);
      for (const b of live) {
        if (b === o || waitsAtStop(b) || !(b.h > o.h || (b.h === o.h && b.n < o.n))) continue;
        if (b.h - o.h < NEAR_PATH) continue; // Schlange auf demselben Stück: das regelt der Abstand zum Vordermann
        const dx = b.r.cx - o.r.cx, dy = b.r.cy - o.r.cy;
        if (dx * dx + dy * dy > FAR2) continue;
        const theirs = sweep(b);
        if (overlapsAny(o.r, theirs)) continue; // steht schon im Weg des anderen – muss weg, nicht warten
        if (mine.some((r) => overlapsAny(r, theirs))) return true;
      }
      return false;
    };
    for (const o of live) {
      const h0 = o.h;
      let target = h0 + d;
      if (o.cp < cps.length && !o.ok) target = Math.min(target, cps[o.cp].s);
      if (target > h0 + 1e-6 && yields(o)) target = h0;
      if (target > h0 + 1e-6) {
        let r = rect(target);
        if (blockedBy(o, r)) {
          let lo = h0, hi = target;
          for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (blockedBy(o, rect(m))) hi = m; else lo = m; }
          target = lo; r = rect(target);
        }
        if (target > h0 + 1e-3) { o.h = target; o.r = r; }
      }
      // Halte-Punkte, die er jetzt hinter sich hat
      while (o.cp < cps.length && o.ok && o.h > cps[o.cp].s + 1e-6) {
        const cp = cps[o.cp];
        const tPass = now + dt * Math.min(1, Math.max(0, (cp.s - h0) / Math.max(1e-9, o.h - h0)));
        if (cp.kind === 'hold') rel[o.n][0] = tPass;
        else if (cp.kind === 'gate') { gp[o.n][cp.w] = tPass; ga[o.n][cp.w] = Math.min(ga[o.n][cp.w], tPass); }
        else { rel[o.n][cp.w] = tPass; arr[o.n][cp.w] = Math.min(arr[o.n][cp.w], tPass); }
        o.cp++; o.ok = false;
      }
      const rate = (o.h - h0) / dt;
      o.moved = rate > 1e-6;
      if (o.moved) movedAny = true;
      if (Math.abs(rate - o.rate) > 1e-6) { if (o.t[o.t.length - 1] < now - 1e-9) { o.t.push(now); o.hs.push(h0); } o.rate = rate; }
      if (o.h - L > path.length + 1) { o.out = now + dt; o.t.push(now + dt); o.hs.push(o.h); }
    }
    for (let i = live.length - 1; i >= 0; i--) if (Number.isFinite(live[i].out)) live.splice(i, 1);
    if (logs.length >= c.count && !live.length) break;
    // nichts bewegt sich mehr: Füllen = voll, wartet auf den Knopf; sonst festgefahren
    still = movedAny ? 0 : still + dt;
    if (still >= tau + dt && mode === 'frozen' && stall === undefined) stall = Math.max(frozenAt, now - still + dt);
    if (movedAny && mode !== 'frozen') stall = undefined;
    if (still > 120 && gi >= go.length) {
      if (dbg) {
        dbg(`STUCK mode ${mode} holders ${JSON.stringify([...holders])} pending ${JSON.stringify([...pending])}`);
        for (const o of live) {
          const tr = rect(Math.min(o.h + d, o.cp < cps.length && !o.ok ? cps[o.cp].s : Infinity));
          const culprit = live.filter((b) => b !== o && hitP(tr, b.r) && !hitP(o.r, b.r)).map((b) => 'n' + b.n);
          dbg(`n${o.n} h${Math.round(o.h)} cp${o.cp < cps.length ? cps[o.cp].kind + cps[o.cp].w + '@' + Math.round(cps[o.cp].s) : '-'} ok${o.ok} waits${waitsAtStop(o)} yields${yields(o)} blockedBy ${culprit.join(',')} rect ${Math.round(o.r.cx)},${Math.round(o.r.cy)} ${o.r.quer ? 'quer' : 'laengs'}`);
        }
      }
      break;
    }
    if (still > 5 && gi < go.length && mode === 'frozen') { now = Math.max(now, go[gi] - dt); }
  }
  for (const o of logs) if (!Number.isFinite(o.out)) { o.t.push(now); o.hs.push(o.h); }
  const traj = logs.map((o) => ({ t: o.t, h: o.hs, out: o.out, born: o.born }));
  return { rel, arr, gp, ga, stall, traj, drains };
}

const end = (c: Ctx, i: number) => c.stations[i].s1 ?? c.stations[i + 1]?.s0 ?? c.path.length;
/** liegt die Spitze schon im Rückweg oder in einem späteren Durchgang? */
function isReturner(c: Ctx, h: number) {
  return h - c.L / 2 >= c.stations[c.loopStart[1]].s0 - 1e-6;
}

/** Lage aller Stämme zur Zeit t nach dem Zeitplan (Spitze in mm ab Weganfang) */
export function logsBySchedule(sch: LoopSchedule, s: SimSettings, pathLength: number, t: number): LogPose[] {
  const out: LogPose[] = [];
  const tr = sch.traj ?? [];
  for (let n = 0; n < tr.length; n++) {
    const o = tr[n];
    if (t < o.born) break;
    const T = o.t, H = o.h, m = T.length - 1;
    let head: number;
    if (t >= T[m]) head = H[m] + (Number.isFinite(o.out) ? sch.v * (t - T[m]) : 0);
    else {
      let lo = 0, hi = m;
      while (hi - lo > 1) { const k = (lo + hi) >> 1; if (T[k] <= t) lo = k; else hi = k; }
      const span = T[hi] - T[lo];
      head = span > 1e-9 ? H[lo] + ((H[hi] - H[lo]) * (t - T[lo])) / span : H[hi];
    }
    if (head <= 0 || head - s.length >= pathLength) continue;
    out.push({ n, head });
  }
  return out;
}
