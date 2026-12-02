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
}

/**
 * Zeitplan für einen Weg mit mehreren Durchgängen. `stations` mit Schlüssel „uid#2“ für den 2. Durchgang (FlowPath.stations).
 * Gibt null zurück, wenn der Weg nur einen Durchgang hat.
 */
export function loopSchedule(stations: { uid: string; s0: number; s1?: number }[], pathLength: number, s: SimSettings, count = 240): LoopSchedule | null {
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

/** Lage aller Stämme zur Zeit t nach dem Zeitplan (Spitze in mm ab Weganfang) */
export function logsBySchedule(sch: LoopSchedule, s: SimSettings, pathLength: number, t: number): LogPose[] {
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
