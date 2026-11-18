/**
 * 0.233 (Basti): Prozesssymbol je Maschine für die Zeichnung – so kommt der Stamm (inkl. Seitenbretter) aus dieser Maschine.
 * Abgeleitet aus derselben Rechnung wie Animation/Kapazität: alle Funktionen der Linie in Durchlaufreihenfolge,
 * Querschnitt nach der letzten Funktion dieser Maschine. Abwürfe (Abtransport) und Eindrehen bekommen Pfeile.
 * Reine Rechenregeln; die Linien fürs Blatt baut `procSymbolSvg`.
 * Querschnitt: Blick in Förderrichtung, u nach rechts, v nach oben (mm ab Stammmitte).
 */
import { centroid, ejected, sections, sortedSteps, type P2, type ProcessDef, type ProcessStep } from './process';

export interface ProcSymbol {
  /** Stücke, die aus der Maschine herauskommen (Hauptware, Bretter, mitlaufende Seitenbretter) */
  pieces: { pts: P2[]; side: boolean }[];
  /** in dieser Maschine abgeworfene Stücke (Lage vor dem Abwurf) – werden nach unten versetzt mit Pfeil gezeichnet */
  drops: P2[][];
  /** Eindrehen in dieser Maschine (Grad, 0 = keins) */
  turn: number;
  /** noch rund (keine Fläche angespant) */
  round: boolean;
  /** Durchmesser, mit dem gerechnet wurde (mm) */
  dia: number;
  /** 0.234 Maschine hat eine eigene Bearbeitung (Funktionen) – für „alle mit Bearbeitung an/aus“ */
  active: boolean;
}

/** Prozesssymbol je Maschine der Hauptlinie (stations = Reihenfolge mit Lage auf dem Weg) */
export function processSymbols(stations: { uid: string; s0: number }[], proc: Map<string, ProcessDef | undefined>, dia: number): Map<string, ProcSymbol> {
  const all: { s: number; uid: string; step: ProcessStep }[] = [];
  for (const st of stations) for (const step of sortedSteps(proc.get(st.uid)?.steps ?? [])) all.push({ s: st.s0 + step.at, uid: st.uid, step });
  all.sort((a, b) => a.s - b.s);
  const steps = all.map((x, i) => ({ ...x.step, at: i }));
  const states = sections(steps, dia);
  const out = new Map<string, ProcSymbol>();
  for (const st of stations) {
    const own = all.map((x, k) => (x.uid === st.uid ? k : -1)).filter((k) => k >= 0);
    // ohne eigene Funktion: so, wie der Stamm hier vorbeikommt
    const idx = own.length ? own[own.length - 1] + 1 : all.filter((x) => x.s < st.s0).length;
    const s = states[idx];
    const drops: P2[][] = [];
    let turn = 0;
    for (const k of own) {
      const step = steps[k];
      if (step.kind === 'abtransport') for (const j of ejected(states[k], step)) drops.push(states[k].pieces[j].pts);
      if (step.kind === 'eindrehen') turn += step.angle ?? 0;
    }
    out.set(st.uid, { pieces: s.pieces.map((p) => ({ pts: p.pts, side: p.kind === 'side' })), drops, turn: ((turn % 360) + 360) % 360 > 0.5 ? turn : 0, round: s.round, dia, active: own.length > 0 });
  }
  return out;
}

const f2 = (n: number) => (Math.round(n * 100) / 100).toString();
const poly = (pts: P2[]) => `M${pts.map((p) => `${f2(p[0])} ${f2(p[1])}`).join('L')}Z`;

/**
 * Symbol als SVG-Teil (Blatt-mm, Mitte des Querschnitts bei 0/0, y nach unten). `size` = Breite bzw. Höhe des Stamms auf dem Blatt.
 * Seitenbretter rücken etwas nach außen (sonst sieht man die Schnittfuge im kleinen Symbol nicht), Abwürfe nach unten mit Pfeil,
 * Eindrehen mit gebogenem Pfeil darüber – wie Bastis Vorlage.
 */
export function procSymbolSvg(sym: ProcSymbol, size: number, color: string, lineW = 0.25): string {
  const k = size / Math.max(1, sym.dia);
  const gap = 0.06 * sym.dia;
  const toSheet = (p: P2, du = 0, dv = 0): P2 => [(p[0] + du) * k, -(p[1] + dv) * k];
  /** Seitenbrett: je nach Lage (links/rechts/oben/unten) nach außen rücken, äußere weiter */
  const pushOut = (list: P2[][]) => {
    const cen = list.map(centroid);
    const rank = cen.map((c, i) => {
      const ax = Math.abs(c[0]) >= Math.abs(c[1]) ? 0 : 1;
      return cen.filter((d, j) => j !== i && (Math.abs(d[0]) >= Math.abs(d[1]) ? 0 : 1) === ax && Math.sign(d[ax]) === Math.sign(c[ax]) && Math.abs(d[ax]) < Math.abs(c[ax])).length;
    });
    return list.map((pts, i) => {
      const c = cen[i], ax = Math.abs(c[0]) >= Math.abs(c[1]) ? 0 : 1, d = Math.sign(c[ax]) * gap * (rank[i] + 1);
      return pts.map((p) => toSheet(p, ax === 0 ? d : 0, ax === 1 ? d : 0));
    });
  };
  const sides = pushOut(sym.pieces.filter((p) => p.side).map((p) => p.pts));
  const main = sym.pieces.filter((p) => !p.side).map((p) => p.pts.map((q) => toSheet(q)));
  // Abwürfe: nach außen wie oben, dazu ein Stück nach unten
  const drop = pushOut(sym.drops).map((pts) => pts.map((p) => [p[0], p[1] + 0.18 * sym.dia * k] as P2));
  const st = `stroke="${color}" stroke-width="${lineW}" fill="none"`;
  const parts: string[] = [];
  const shapes = [...main, ...sides, ...drop];
  if (shapes.length) parts.push(`<path d="${shapes.map(poly).join('')}" ${st}/>`);
  const head = (x: number, y: number, dx: number, dy: number) => {
    const l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, a = Math.max(0.9, size * 0.07), b = a * 0.45;
    return `<path d="M${f2(x)} ${f2(y)}L${f2(x - ux * a - uy * b)} ${f2(y - uy * a + ux * b)}L${f2(x - ux * a + uy * b)} ${f2(y - uy * a - ux * b)}Z" fill="${color}" stroke="none"/>`;
  };
  // Pfeil nach unten je Seite (links/rechts bzw. Mitte) unter den abgeworfenen Stücken
  if (drop.length) {
    const groups = new Map<number, { x: number; y: number; n: number }>();
    for (const pts of drop) {
      const c = centroid(pts), g = Math.abs(c[0]) < size * 0.05 ? 0 : Math.sign(c[0]);
      const low = Math.max(...pts.map((p) => p[1]));
      const e = groups.get(g) ?? { x: 0, y: -Infinity, n: 0 };
      groups.set(g, { x: e.x + c[0], y: Math.max(e.y, low), n: e.n + 1 });
    }
    for (const e of groups.values()) {
      const x = e.x / e.n, y0 = e.y + size * 0.1, y1 = y0 + size * 0.3;
      parts.push(`<path d="M${f2(x)} ${f2(y0)}L${f2(x)} ${f2(y1)}" ${st}/>`, head(x, y1, 0, 1));
    }
  }
  // Eindrehen: Bogen über dem Stamm, Pfeil in Drehrichtung (positiver Winkel = im Uhrzeigersinn, Blick in Förderrichtung)
  if (sym.turn) {
    const all = shapes.flat();
    const top = all.length ? Math.min(...all.map((p) => p[1])) : -size / 2;
    const r = size * 0.45, cy = top - size * 0.12 + r, a0 = (-115 * Math.PI) / 180, a1 = (-65 * Math.PI) / 180;
    const ccw = ((sym.turn % 360) + 360) % 360 > 180;
    const [s, e] = ccw ? [a1, a0] : [a0, a1];
    const p0: P2 = [r * Math.cos(s), cy + r * Math.sin(s)], p1: P2 = [r * Math.cos(e), cy + r * Math.sin(e)];
    parts.push(`<path d="M${f2(p0[0])} ${f2(p0[1])}A${f2(r)} ${f2(r)} 0 0 ${ccw ? 0 : 1} ${f2(p1[0])} ${f2(p1[1])}" ${st}/>`);
    // Tangente am Ende
    const tx = ccw ? Math.sin(e) : -Math.sin(e), ty = ccw ? -Math.cos(e) : Math.cos(e);
    parts.push(head(p1[0], p1[1], tx, ty));
  }
  return parts.join('');
}

/** Umfang des Symbols auf dem Blatt (für die Trefferfläche), Mitte bei 0/0 */
export const procSymbolBox = (size: number) => ({ w: size * 1.6, h: size * 1.8 });
