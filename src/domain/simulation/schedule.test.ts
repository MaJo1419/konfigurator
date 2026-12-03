import { describe, expect, it } from 'vitest';
import { axisAt, buildPath, pointAt, type FlowPath, type SimSettings, type Station } from './flow';
import fixture from './fixtures/bastis-anlage-0379.json';
import { loopSchedule, logsBySchedule, type LoopRule, type LoopSchedule } from './schedule';

type V3 = [number, number, number];
const Y: V3 = [0, 1, 0];
const X: V3 = [1, 0, 0];
const k = (u: string, p: number) => (p > 1 ? `${u}#${p}` : u);

/** Bastis Anlage nachgebaut: Linie Ar1–Ar5, Rückweg Qm1, Qm2, Ar6–Ar10, Qm3, Qm4 zurück auf Ar1 (Rückkehrer fahren über dieselbe Linie) */
function basti(passes: number, landY = 3000) {
  const st: Station[] = [{ uid: 'zu', from: [0, -4000, 0], to: [0, 0, 0] }];
  for (let p = 1; p <= passes; p++) {
    const y0 = p === 1 ? 0 : landY;
    const line: [string, number, number][] = [['Ar1', y0, 4000], ['Ar2', 4000, 8000], ['Ar3', 8000, 12000], ['S1', 12000, 15000], ['Ar4', 15000, 19000], ['Ar5', 19000, 23000]];
    for (const [u, a, b] of line) st.push({ uid: k(u, p), from: [0, a, 0], to: [0, b, 0] });
    if (p === passes) { st.push({ uid: k('weiter', p), from: [0, 23000, 0], to: [0, 27000, 0] }); break; }
    st.push({ uid: k('Qm1', p), from: [0, 23000, 0], to: [1500, 23000, 0], axis: Y });
    st.push({ uid: k('Qm2', p), from: [1500, 23000, 0], to: [3000, 23000, 0], axis: Y });
    for (let i = 0; i < 5; i++) st.push({ uid: k(`Ar${6 + i}`, p), from: [3000, 23000 - i * 4000, 0], to: [3000, 19000 - i * 4000, 0], axis: Y });
    st.push({ uid: k('Qm3', p), from: [3000, landY, 0], to: [1500, landY, 0], axis: Y });
    st.push({ uid: k('Qm4', p), from: [1500, landY, 0], to: [0, landY, 0], axis: Y });
  }
  return buildPath(st);
}
const bastiLoop = new Set(['Qm1', 'Qm2', 'Ar6', 'Ar7', 'Ar8', 'Ar9', 'Ar10', 'Qm3', 'Qm4']);

/** Rückkehrer schleust auf A2 ein und zweigt nach A3 seitlich ab – vor dem Kreis bleibt Linie frei zum Stauen */
function branch() {
  const st: Station[] = [{ uid: 'zu', from: [0, -4000, 0], to: [0, 0, 0] }];
  for (const [u, a, b] of [['A1', 0, 4000], ['A2', 4000, 8000], ['A3', 8000, 12000], ['A4', 12000, 16000], ['A5', 16000, 20000], ['A6', 20000, 24000], ['A7', 24000, 28000]] as [string, number, number][]) st.push({ uid: u, from: [0, a, 0], to: [0, b, 0] });
  st.push({ uid: 'Q1', from: [0, 28000, 0], to: [3000, 28000, 0], axis: Y });
  for (let i = 0; i < 5; i++) st.push({ uid: `R${i + 1}`, from: [3000, 28000 - i * 4400, 0], to: [3000, 23600 - i * 4400, 0], axis: Y });
  st.push({ uid: 'Q2', from: [3000, 6000, 0], to: [0, 6000, 0], axis: Y });
  st.push({ uid: 'A2#2', from: [0, 6000, 0], to: [0, 8000, 0] }, { uid: 'A3#2', from: [0, 8000, 0], to: [0, 10000, 0] });
  st.push({ uid: 'X#2', from: [0, 10000, 0], to: [-3000, 10000, 0], axis: Y }, { uid: 'out#2', from: [-3000, 10000, 0], to: [-3000, 30000, 0] });
  return buildPath(st);
}
const branchLoop = new Set(['Q1', 'R1', 'R2', 'R3', 'R4', 'R5', 'Q2']);

/** Grundriss-Rechteck eines Stamms – wie die Animation ihn zeichnet (unabhängig von der Rechnung) */
function rect(path: FlowPath, s: SimSettings, head: number) {
  const c = head - s.length / 2;
  const p = pointAt(path, c).pos;
  const ax = axisAt(path, c) ?? pointAt(path, c).dir;
  const n = Math.hypot(ax[0], ax[1]) || 1;
  const u = [ax[0] / n, ax[1] / n], w = [-u[1], u[0]];
  return { c: [p[0], p[1]], u, w, hu: s.length / 2, hw: s.diaButt / 2 };
}
type Rect = ReturnType<typeof rect>;
function overlap(a: Rect, b: Rect, tol = 1) {
  for (const ax of [a.u, a.w, b.u, b.w]) {
    const proj = (r: Rect) => Math.abs(r.u[0] * ax[0] + r.u[1] * ax[1]) * r.hu + Math.abs(r.w[0] * ax[0] + r.w[1] * ax[1]) * r.hw;
    const d = Math.abs((a.c[0] - b.c[0]) * ax[0] + (a.c[1] - b.c[1]) * ax[1]);
    if (d >= proj(a) + proj(b) - tol) return false;
  }
  return true;
}
function firstCollision(path: FlowPath, s: SimSettings, sch: LoopSchedule, tEnd: number, dt = 0.5) {
  for (let t = 0; t < tEnd; t += dt) {
    const logs = logsBySchedule(sch, s, path.length, t).filter((l) => l.head - s.length < path.length);
    const r = logs.map((l) => ({ l, r: rect(path, s, l.head) }));
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++)
      if (overlap(r[i].r, r[j].r)) return { t, a: r[i].l, b: r[j].l };
  }
  return null;
}
const sim = { feed: 20, length: 4000, gap: 1000, diaButt: 400, diaTop: 300 } as SimSettings;
const outs = (sch: LoopSchedule) => sch.traj!.filter((o) => Number.isFinite(o.out)).length;
/** Stämme im 1. Rundlauf (Tor durchfahren, Warte-Platz noch nicht verlassen) */
const inLoop = (sch: LoopSchedule, t: number) => sch.gp!.filter((g, n) => sch.bufKey!.some((kk, w) => w > 0 && kk === sch.bufKey![1] && g[w] <= t && sch.rel![n][w] > t)).length;

describe('Rundlauf ohne Kollision (0.376)', () => {
  it('ohne Kreis kein Zeitplan', () => {
    const p = buildPath([{ uid: 'a', from: [0, 0, 0], to: [0, 4000, 0] }, { uid: 'b', from: [0, 4000, 0], to: [0, 8000, 0] }]);
    expect(loopSchedule(p, sim)).toBeNull();
  });
  for (const [name, mk, mem] of [['Bastis Anlage', () => basti(2), bastiLoop], ['Bastis Anlage, 3 Durchgänge', () => basti(3), bastiLoop], ['Abzweig', branch, branchLoop]] as const) {
    for (const rule of ['loop', 'line', 'fill'] as LoopRule[]) {
      it(`${name}, Regel ${rule}: nie zwei Stämme übereinander, alle kommen durch`, () => {
        const path = mk();
        const sch = loopSchedule(path, sim, 50, { rule, autoGo: true, loopMembers: mem })!;
        expect(firstCollision(path, sim, sch, 4000)).toBeNull();
        expect(outs(sch)).toBe(50);
        // an der Halte-Stelle fährt keiner dichter auf als Stammlänge + 5 cm
        const A = sch.admit.filter(Number.isFinite);
        for (let i = 1; i < A.length; i++) expect(A[i] - A[i - 1]).toBeGreaterThanOrEqual((sim.length + 25) / sch.v - 0.25);
        if (rule !== 'loop') for (let t = 0; t < 2000; t += 3) expect(inLoop(sch, t)).toBeLessThanOrEqual(sch.cap!);
      });
    }
  }
  it('Füllen: ohne Knopf steht der volle Rundlauf, Knopf fährt leer, danach füllt er wieder – ohne Kollision', () => {
    const path = basti(2);
    const stalled = loopSchedule(path, sim, 40, { rule: 'fill', loopMembers: bastiLoop })!;
    expect(stalled.stall).toBeDefined();
    expect(inLoop(stalled, stalled.stall! + 5)).toBe(stalled.cap);
    expect(stalled.rel!.every((r) => !Number.isFinite(r[1]))).toBe(true);
    const go = stalled.stall! + 10;
    const sch = loopSchedule(path, sim, 40, { rule: 'fill', go: [go], loopMembers: bastiLoop })!;
    expect(firstCollision(path, sim, sch, go + 600)).toBeNull();
    // beim Leerfahren fährt kein neuer Stamm in den Kreis, bis alle raus sind
    const lastOut = Math.max(...sch.rel!.slice(0, sch.cap!).map((r) => r[1]));
    expect(lastOut).toBeGreaterThan(go);
    const next = sch.gp!.map((g) => g[1]).filter((g) => g > go).sort((a, b) => a - b)[0];
    expect(next).toBeGreaterThanOrEqual(lastOut - 1e-6);
    expect(sch.stall).toBeGreaterThan(go);
  });
  it('Bastis Anlage: Rückkehrer fahren über die Linie – neue Stämme warten in der Zuführung, nicht auf der Linie', () => {
    const path = basti(2);
    const sch = loopSchedule(path, sim, 40, { rule: 'fill', loopMembers: bastiLoop })!;
    expect(sch.room![1]).toBe(0);
    // im Stillstand liegt auf der Linie (Ar1–Ar5) kein Stamm
    const onLine = logsBySchedule(sch, sim, path.length, sch.stall! + 5).filter((l) => l.head > sch.hold + 1 && l.head <= 27000);
    expect(onLine).toEqual([]);
  });
  it('Abzweig: ist der Rundlauf voll, wird die Linie davor weiter bestückt (Stau ohne Kollision)', () => {
    const path = branch();
    const sch = loopSchedule(path, sim, 40, { rule: 'fill', loopMembers: branchLoop })!;
    expect(sch.room![1]).toBeGreaterThan(0);
    expect(sch.stall).toBeDefined();
    const t = sch.stall! + 5;
    const queued = logsBySchedule(sch, sim, path.length, t).filter((l) => l.head > sch.hold + 1 && l.head <= sch.gateS![1] + 1);
    expect(queued.length).toBeGreaterThanOrEqual(sch.room![1]);
    // Stau längs: Ende an Anfang + 5 cm
    const hs = queued.map((l) => l.head).sort((a, b) => b - a);
    expect(hs[0] - hs[1]).toBeCloseTo(sim.length + 50, -1);
  });
  it('Warte-Platz quer: Abstand Mitte–Mitte wie eingestellt', () => {
    const path = basti(2);
    const s = { ...sim, loopPitch: 600 } as SimSettings;
    const sch = loopSchedule(path, s, 40, { rule: 'fill', loopMembers: bastiLoop })!;
    const t = sch.stall! + 5;
    const onQm = logsBySchedule(sch, s, path.length, t).map((l) => rect(path, s, l.head)).filter((r) => Math.abs(r.c[1] - 3000) < 1 && r.c[0] < 3001);
    const xs = onQm.map((r) => r.c[0]).sort((a, b) => a - b);
    expect(xs.length).toBeGreaterThan(1);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(600 - 1);
    expect(xs[1] - xs[0]).toBeLessThan(700);
  });
  it('Regel Rundlauf: der Rückkehrer hat Vorfahrt – die Zuführung wartet, Takt zwischen 2 und 3 Durchgängen je Stamm', () => {
    const sch = loopSchedule(basti(2), sim, 60, { rule: 'loop', loopMembers: bastiLoop })!;
    expect(sch.period).toBeGreaterThanOrEqual(1.5 * sch.tau);
    expect(sch.period).toBeLessThanOrEqual(4 * sch.tau);
    expect(sch.wait).toBeGreaterThan(0);
  });
  it('Kapa: Füllen ist langsamer als Linie, beide positiv', () => {
    const line = loopSchedule(basti(2), sim, 60, { rule: 'line', autoGo: true, loopMembers: bastiLoop })!;
    const fill = loopSchedule(basti(2), sim, 60, { rule: 'fill', autoGo: true, loopMembers: bastiLoop })!;
    expect(line.period).toBeGreaterThan(sim.length / ((sim.feed * 1000) / 60));
    expect(fill.period).toBeGreaterThanOrEqual(line.period - 1e-6);
    expect(line.through).toBeGreaterThan(0);
    expect(line.loopWait).toBeGreaterThanOrEqual(0);
  });
});

/** 0.377 (Basti „sobald die Linie steht, läuft nichts mehr an“): viele Anlagen-Formen – nie festgefahren, nie Kollision */
function shaped(passes: number, landY: number, qLen: number) {
  const st: Station[] = [{ uid: 'zu', from: [0, -4000, 0], to: [0, 0, 0] }];
  for (let p = 1; p <= passes; p++) {
    const y0 = p === 1 ? 0 : landY;
    const line: [string, number, number][] = [['Ar1', 0, 4000], ['Ar2', 4000, 8000], ['Ar3', 8000, 12000], ['S1', 12000, 15000], ['Ar4', 15000, 19000], ['Ar5', 19000, 23000]];
    for (const [u, a0, b] of line) { const a = Math.max(a0, y0); if (b > a) st.push({ uid: k(u, p), from: [0, a, 0], to: [0, b, 0] }); }
    if (p === passes) { st.push({ uid: k('weiter', p), from: [0, 23000, 0], to: [0, 27000, 0] }); break; }
    st.push({ uid: k('Qm1', p), from: [0, 23000, 0], to: [qLen / 2, 23000, 0], axis: Y });
    st.push({ uid: k('Qm2', p), from: [qLen / 2, 23000, 0], to: [qLen, 23000, 0], axis: Y });
    const step = (23000 - landY) / 5;
    for (let i = 0; i < 5; i++) st.push({ uid: k(`Ar${6 + i}`, p), from: [qLen, 23000 - i * step, 0], to: [qLen, 23000 - (i + 1) * step, 0], axis: Y });
    st.push({ uid: k('Qm3', p), from: [qLen, landY, 0], to: [qLen / 2, landY, 0], axis: Y });
    st.push({ uid: k('Qm4', p), from: [qLen / 2, landY, 0], to: [0, landY, 0], axis: Y });
  }
  return buildPath(st);
}
describe('Nie festgefahren, nie Kollision – viele Anlagen-Formen (0.377)', () => {
  for (const passes of [2, 3]) for (const landY of [2000, 13000]) for (const qLen of [3000, 6000]) for (const loopMax of [undefined, 15]) {
    it(`${passes} Durchgänge, Einschleusen bei ${landY}, Querförderer ${qLen}, max ${loopMax ?? '–'}`, () => {
      const s = { ...sim, ...(loopMax ? { loopMax: { Qm4: loopMax } } : {}) } as SimSettings;
      const path = shaped(passes, landY, qLen);
      for (const mem of [bastiLoop, undefined]) for (const rule of ['loop', 'line', 'fill'] as LoopRule[]) {
        const sch = loopSchedule(path, s, 20, { rule, autoGo: true, loopMembers: mem })!;
        expect(outs(sch), `${rule} ${mem ? 'mit' : 'ohne'} Rückweg`).toBe(20);
        if (mem) expect(firstCollision(path, s, sch, 2500, 1), rule).toBeNull();
        if (rule === 'fill' && mem) {
          const st0 = loopSchedule(path, s, 20, { rule, loopMembers: mem })!;
          const go = [st0.stall! + 5, st0.stall! + 150];
          const sg = loopSchedule(path, s, 20, { rule, go, loopMembers: mem })!;
          expect(outs(sg) === 20 || (sg.stall ?? 0) > go[0]).toBe(true);
        }
      }
    }, 60000);
  }
});

/** Bastis Anlage aus den Videos (Grundriss), 3 Durchgänge, 2 Schleifen */
function real() {
  const st: Station[] = [];
  const L = (uid: string, p: number, a: [number, number], b: [number, number], axis?: V3) => st.push({ uid: k(uid, p), from: [a[0], a[1], 0], to: [b[0], b[1], 0], ...(axis ? { axis } : {}) });
  // Durchgang 1
  L('Ar1', 1, [0, 0], [4000, 0]); L('Ar2', 1, [4000, 0], [8300, 0]); L('Mach', 1, [8300, 0], [15100, 0]); L('Ar3', 1, [15100, 0], [19400, 0]); L('Ar4', 1, [19400, 0], [21400, 0]);
  const loop1 = (p: number) => {
    L('Qm1', p, [21400, 0], [21400, 5850], X); L('Qm2', p, [21400, 5850], [21400, 11600], X);
    L('Ar5', p, [21400, 11600], [19500, 11600]); L('Ar7', p, [19500, 11600], [15200, 11600]); L('Ar8', p, [15200, 11600], [10900, 11600]);
    L('DV1', p, [10900, 11600], [8900, 11600]); L('Ar9', p, [8900, 11600], [4500, 11600]); L('Ar10', p, [4500, 11600], [2300, 11600]);
    L('Qm3', p, [2300, 11600], [2300, 5850], X); L('Qm4', p, [2300, 5850], [2300, 0], X);
  };
  loop1(1);
  // Durchgang 2: ab Mitte Ar1 bis Ende Ar11, dann Schleife 2 (unterhalb) zurück auf Ar6
  L('Ar1', 2, [2300, 0], [4000, 0]); L('Ar2', 2, [4000, 0], [8300, 0]); L('Mach', 2, [8300, 0], [15100, 0]); L('Ar3', 2, [15100, 0], [19400, 0]); L('Ar4', 2, [19400, 0], [21400, 0]);
  L('Ar6', 2, [21400, 0], [26000, 0]); L('Ar11', 2, [26000, 0], [30500, 0]);
  L('Qm6', 2, [30500, 0], [30500, -5850], X); L('Qm5', 2, [30500, -5850], [30500, -11600], X);
  L('Ar12', 2, [30500, -11600], [26000, -11600]); L('Ar13', 2, [26000, -11600], [24000, -11600]);
  L('Qm7', 2, [24000, -11600], [24000, -5850], X); L('Qm8', 2, [24000, -5850], [24000, 0], X);
  // Durchgang 3
  L('Ar6', 3, [24000, 0], [26000, 0]); L('Ar11', 3, [26000, 0], [30500, 0]); L('weiter', 3, [30500, 0], [36000, 0]);
  return buildPath(st);
}
const loopMem = new Set(['Qm1', 'Qm2', 'Ar5', 'Ar7', 'Ar8', 'DV1', 'Ar9', 'Ar10', 'Qm3', 'Qm4', 'Qm6', 'Qm5', 'Ar12', 'Ar13', 'Qm7', 'Qm8']);

describe('Bastis Anlage aus den Videos: 3 Durchgänge, 2 Schleifen, Abstand 2000, max 15/10 (0.378)', () => {
  const s = { feed: 60, length: 4000, gap: 1000, diaButt: 400, diaTop: 390, loopPitch: 2000, loopMax: { Qm4: 15, Qm8: 10 } } as SimSettings;
  for (const rule of ['loop', 'line', 'fill'] as LoopRule[]) {
    it(`Regel ${rule}: alle Stämme laufen durch, nie zwei übereinander`, () => {
      const path = real();
      const sch = loopSchedule(path, s, 40, { rule, autoGo: true, loopMembers: loopMem })!;
      expect(outs(sch)).toBe(40);
      expect(firstCollision(path, s, sch, 3000, 1)).toBeNull();
    }, 60000);
  }
  it('Füllen: ohne Knopf steht alles, mit Knopf läuft es danach weiter', () => {
    const path = real();
    const st0 = loopSchedule(path, s, 40, { rule: 'fill', loopMembers: loopMem })!;
    expect(st0.stall).toBeDefined();
    const sg = loopSchedule(path, s, 40, { rule: 'fill', go: [st0.stall! + 5], loopMembers: loopMem })!;
    expect(outs(sg)).toBeGreaterThan(outs(st0));
    expect(firstCollision(path, s, sg, 1500, 1)).toBeNull();
  }, 60000);
});


describe('Bastis echte Anlage (Fahrweg-Export 2026-12-03, 0.379)', () => {
  const j = fixture as unknown as { sim: SimSettings; loop: string[]; path: FlowPath };
  for (const rule of ['loop', 'line', 'fill'] as LoopRule[]) {
    it(`Regel ${rule}: bleibt nicht hängen`, () => {
      const sch = loopSchedule(j.path, { ...j.sim, loopRule: rule === 'loop' ? undefined : rule }, 40, { rule, autoGo: true, loopMembers: new Set(j.loop) })!;
      expect(outs(sch)).toBe(40);
    }, 60000);
  }
});

describe('Weg ohne Rückschritt bei überlappenden Maschinen (0.379)', () => {
  it('Anfang der nächsten Maschine hinter dem Ende der vorigen → Weg geht nicht zurück', () => {
    const p = buildPath([
      { uid: 'a', from: [0, 0, 0], to: [0, 1000, 0] },
      { uid: 'b', from: [0, 700, 0], to: [0, 2000, 0] },
    ] as Station[]);
    for (let i = 1; i < p.pts.length; i++) expect(p.pts[i][1]).toBeGreaterThanOrEqual(p.pts[i - 1][1]);
    expect(p.length).toBeCloseTo(2000, 0);
  });
});

describe('Füllen: mehrmals leer fahren (0.382)', () => {
  it('Nach jedem Leer-fahren füllt sich der Rundlauf wieder und lässt sich erneut leer fahren', () => {
    const j = fixture as unknown as { sim: SimSettings; loop: string[]; path: FlowPath };
    const s = { ...j.sim, loopRule: 'fill' } as SimSettings, mem = new Set(j.loop);
    let go: number[] = [], st = loopSchedule(j.path, s, 120, { rule: 'fill', loopMembers: mem })!.stall;
    let last = 0;
    for (let i = 0; i < 3; i++) {
      expect(st).toBeDefined();
      go = [...go, st! + 5];
      const sch = loopSchedule(j.path, s, 120, { rule: 'fill', go, loopMembers: mem })!;
      expect(sch.drains!.length).toBe(i + 1);
      expect(Number.isFinite(sch.drains![i][1])).toBe(true);
      const o = outs(sch);
      expect(o).toBeGreaterThan(last);
      last = o; st = sch.stall;
    }
  }, 60000);
});
