/**
 * Rundlauf (Basti 02.12.2026): Fahrweg je Schnittbild.
 *
 * Man tippt im 3D die Elemente an, über die der Stamm fahren soll (Wegpunkte). Die Lücken dazwischen füllt die Wegsuche
 * über die Verbindungen der Anlage: angedockt (Vorgänger → Nachfolger) und „↺ Schleife“ (Schließer → Ziel).
 * Kommt der Stamm an ein Element, an dem er in diesem Durchgang schon war, beginnt ein neuer Durchgang.
 * So geht: 1× oder 2× Kreis und dann gerade weiter, oder nach dem Kreis zu einer anderen Gruppe, auch um Ecken.
 * Reine Rechenregeln, keine Grafik.
 */
import type { ProjectItem } from './catalog';
import { chainParents } from './chain';
import { loopUids } from './loop';
import type { V3 } from './ports';

type RouteItem = Pick<ProjectItem, 'uid' | 'parent' | 'loopTo'> & Partial<Pick<ProjectItem, 'loopFrom'>>;

/** Ein Schritt des Fahrwegs */
export interface RouteStep {
  uid: string;
  /** Durchgang (1 = erster) */
  pass: number;
  /** hier angetippt (Wegpunkt) */
  tap?: boolean;
  /** keine Verbindung gefunden – der Weg springt hierher (Hinweis zeigen) */
  jump?: boolean;
}

/** höchstens so viele Wegpunkte je Schnittbild */
export const MAX_ROUTE = 500;

/** gespeicherte Wegpunkte bereinigen; leer = undefined (dann gilt der gerade Stammweg) */
export function cleanRoute(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.filter((u): u is string => typeof u === 'string' && !!u).slice(0, MAX_ROUTE);
  return out.length ? out : undefined;
}

/** Nachbarn: in Fahrrichtung (angedockt + Schleife) und ohne Richtung (falls rückwärts angedockt wurde) */
function graph(items: RouteItem[]) {
  const uids = new Set(items.map((i) => i.uid));
  const fwd = new Map<string, string[]>(), any = new Map<string, string[]>();
  const add = (m: Map<string, string[]>, a: string, b: string) => { const l = m.get(a) ?? []; if (!l.includes(b)) l.push(b); m.set(a, l); };
  for (const [u, p] of chainParents(items)) if (p) { add(fwd, p, u); add(any, p, u); add(any, u, p); }
  for (const it of items) if (it.loopTo && it.loopTo !== it.uid && uids.has(it.loopTo)) { add(fwd, it.uid, it.loopTo); add(any, it.uid, it.loopTo); add(any, it.loopTo, it.uid); }
  return { fwd, any };
}

/** kürzester Weg a → b (ohne a, mit b); a = b: einmal im Kreis zurück. null = keiner */
function bfs(next: Map<string, string[]>, a: string, b: string): string[] | null {
  const prev = new Map<string, string>();
  const q: string[] = [];
  for (const n of next.get(a) ?? []) if (!prev.has(n)) { prev.set(n, a); q.push(n); }
  for (let i = 0; i < q.length; i++) {
    const c = q[i];
    if (c === b) {
      const path = [c];
      for (let p = prev.get(c)!; p !== a; p = prev.get(p)!) path.unshift(p);
      return path;
    }
    for (const n of next.get(c) ?? []) if (!prev.has(n) && n !== a) { prev.set(n, c); q.push(n); }
    if (b === a && (next.get(c) ?? []).includes(a)) {
      const path = [a];
      for (let p = c; p !== a; p = prev.get(p)!) path.unshift(p);
      return path;
    }
  }
  return null;
}

/**
 * Ganzer Fahrweg aus den angetippten Wegpunkten. Zuerst in Fahrrichtung, dann ohne Richtung,
 * sonst springt der Weg (jump) – z. B. lose stehende Maschine.
 */
export function routePath(items: RouteItem[], taps: string[]): RouteStep[] {
  const known = new Set(items.map((i) => i.uid));
  const pts = taps.filter((u) => known.has(u));
  if (!pts.length) return [];
  const { fwd, any } = graph(items);
  const out: RouteStep[] = [];
  let pass = 1, seen = new Set<string>();
  const push = (uid: string, tap: boolean, jump: boolean) => {
    if (seen.has(uid)) { pass++; seen = new Set(); }
    seen.add(uid);
    out.push({ uid, pass, ...(tap ? { tap } : {}), ...(jump ? { jump } : {}) });
  };
  push(pts[0], true, false);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (a === b && !bfs(fwd, a, b)) continue; // doppelt angetippt ohne Kreis – ignorieren
    const way = bfs(fwd, a, b) ?? bfs(any, a, b);
    if (!way) { push(b, true, true); continue; }
    way.forEach((u, k) => push(u, k === way.length - 1, false));
  }
  // Basti 02.12.: nach dem letzten Punkt läuft der Stamm den Rest der Linie bis zum Ende durch –
  // an Abzweigen geradeaus weiter (nicht in einen Rückweg), dort wo es am längsten weitergeht
  const kids = new Map<string, string[]>();
  for (const [u, p] of chainParents(items)) if (p) kids.set(p, [...(kids.get(p) ?? []), u]);
  const inLoop = loopUids(items);
  // Zweige, die in einen Rückweg führen (Vorgänger eines Elements mit ↺) – nur nehmen, wenn es sonst nicht weitergeht
  const parents = chainParents(items);
  const toLoop = new Set<string>();
  for (const it of items) if (it.loopTo) for (let u: string | null | undefined = it.uid; u && !toLoop.has(u); u = parents.get(u)) toLoop.add(u);
  const depth = (u: string, guard = new Set<string>()): number => {
    if (guard.has(u)) return 0;
    guard.add(u);
    return 1 + Math.max(0, ...(kids.get(u) ?? []).map((c) => depth(c, guard)));
  };
  for (let cur = out[out.length - 1].uid, n = 0; n < 500; n++) {
    const all = (kids.get(cur) ?? []).filter((c) => !seen.has(c) && (inLoop.has(cur) || !inLoop.has(c)));
    const line = all.filter((c) => !toLoop.has(c));
    const cand = line.length ? line : all;
    if (!cand.length) break;
    cur = cand.reduce((b, c) => (depth(c) > depth(b) ? c : b));
    push(cur, false, false);
  }
  return out;
}

/** Anzahl Durchgänge eines Fahrwegs (0 = kein Weg) */
export const routePasses = (steps: RouteStep[]) => steps.reduce((m, s) => Math.max(m, s.pass), 0);

/** Farben der Durchgänge (Durchgang 1 = blau, 2 = orange …) */
export const PASS_COLORS = ['#2563eb', '#ea580c', '#9333ea', '#0d9488', '#dc2626', '#ca8a04'];
export const passColor = (pass: number) => PASS_COLORS[(Math.max(1, pass) - 1) % PASS_COLORS.length];

// ---------- Animation: Fahrweg als Stammweg ----------

/** Schlüssel einer Station: Durchgang 1 = uid, weitere = „uid#2“ … (eigene Bearbeitung je Durchgang) */
export const passKey = (uid: string, pass: number) => (pass > 1 ? `${uid}#${pass}` : uid);
export function splitKey(key: string): { uid: string; pass: number } {
  const m = /^(.*)#(\d+)$/.exec(key);
  return m ? { uid: m[1], pass: Number(m[2]) } : { uid: key, pass: 1 };
}

/** Lage eines Elements für den Weg (Welt, mm) */
export interface RouteGeo {
  /** Mitte (x, y) auf Höhe des Einfügepunkts (z) */
  c: V3;
  /** halbe Größe in x und y (Welt-Box) */
  hx: number;
  hy: number;
  /** Drehung um Z (Grad) */
  rot: number;
  /** Einfügepunkt YE */
  ye: V3;
  /** Querförderer: Stamm liegt quer zur Förderrichtung (Y) und bleibt beim Schieben parallel */
  quer?: boolean;
  /** Querförderer: Abzug-Stelle in Stammrichtung versetzt (mm, siehe ProjectItem.xferShift) */
  shift?: number;
  /** 0.366: Höhe, auf der der Stamm hier liegt (Welt-Z, Oberkante Fördertechnik); fehlt = c[2] */
  z?: number;
  /** 0.367: Höhe von Hand versetzt (mm, ist in `z` schon drin) – für die ziehbare Höhen-Fläche */
  zShift?: number;
  /** 0.366: Höhe nur geschätzt (Maschine ohne eigene Auflage) – dann zählen die Förderer davor und dahinter */
  zSoft?: boolean;
}

/** Querförderer-Stück: Mitte (ohne Versatz), Stammrichtung und Versatz – als ziehbare Fläche in der Animation */
export interface RouteXfer { uid: string; c: V3; dir: V3; shift: number; /** 0.367: Längsförderer – Stamm seitlich versetzt */ side?: boolean }

/** 0.367: Höhen-Fläche je Förderer – Mitte auf Auflagehöhe (Welt), Größe, Versatz von Hand */
export interface RouteLevel { uid: string; c: V3; size: number; shift: number }

/** Ein Stück des Stammwegs (wie flow.ts Station) – `axis` = Lage der Stammachse (bleibt im Querförderer gleich) */
export interface RouteStation { uid: string; from: V3; to: V3; axis: V3; xfer?: RouteXfer; lvl?: RouteLevel }

const dot2 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1];
const rotV = (v: [number, number], deg: number): V3 => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, 0];
};

/**
 * Stammweg entlang des Fahrwegs: je Element eine gerade Fahrlinie durch die Mitte (längs = eigene Achse, quer = quer dazu),
 * Ecken dort, wo sich die Fahrlinien zweier Nachbarn schneiden – so geht es ums Eck, in Z-Form und durch den Kreis.
 * Mehrere Querförderer nebeneinander (tragen den Stamm gemeinsam) zählen als ein Stück, das sie sich teilen.
 * Die Stammachse bleibt gleich (auch rückwärts auf dem Rückführband – das Stockende bleibt vorne), außer ein Längsförderer
 * liegt quer dazu (echte Ecke).
 */
export function routeStations(steps: RouteStep[], geo: Map<string, RouteGeo>): RouteStation[] {
  const list = steps.filter((s) => geo.has(s.uid));
  if (!list.length) return [];
  // Längsförderer und Maschinen: der Stamm läuft durch den Einfügepunkt YE (Stammmitte), nicht durch die Mitte der Box –
  // sonst knickt der Weg bei Maschinen mit einseitigem Aufbau (Motoren, Bühne)
  const G = list.map((s) => {
    const g = geo.get(s.uid)!;
    if (g.quer) return g;
    const y = rotV([0, 1], g.rot), k = dot2([g.c[0] - g.ye[0], g.c[1] - g.ye[1], 0], y);
    return { ...g, c: [g.ye[0] + y[0] * k, g.ye[1] + y[1] * k, g.c[2]] as V3 };
  });
  // Förderrichtung: Längsförderer = eigene Y-Achse (Solid Edge). Querförderer: die Achse (X oder Y), die quer zum Stamm liegt –
  // so egal, wie das Modell gezeichnet ist. `ld` = Richtung der Stammachse in diesem Element (für den Versatz der Abzug-Stelle)
  const fl = G.findIndex((g) => !g.quer);
  let logAx: V3 = rotV([0, 1], G[Math.max(0, fl)].rot);
  const B: V3[] = [], LD: V3[] = [];
  for (const g of G) {
    const y = rotV([0, 1], g.rot), x = rotV([1, 0], g.rot);
    if (!g.quer) { if (Math.abs(dot2(y, logAx)) < 0.5) logAx = y; B.push(y); LD.push(y); continue; }
    const yAcross = Math.abs(dot2(y, logAx)) <= Math.abs(dot2(x, logAx));
    B.push(yAcross ? y : x); LD.push(yAcross ? x : y);
  }
  // Stücke: aufeinanderfolgende Querförderer mit gleicher Fahrlinie (parallel) werden eins
  interface Leg { idx: number[]; c: V3; hx: number; hy: number; rot: number; ye: V3; quer: boolean; b: V3; ld: V3; shift?: number; z: number; soft: boolean; zShift: number; ft: boolean; sd: V3 }
  const legs: Leg[] = [];
  G.forEach((g, i) => {
    const last = legs[legs.length - 1];
    const b = B[i];
    if (last && last.quer && g.quer && Math.abs(dot2(last.b, b)) > 0.98) {
      const k = last.idx.length;
      last.idx.push(i);
      last.c = [(last.c[0] * k + g.c[0]) / (k + 1), (last.c[1] * k + g.c[1]) / (k + 1), last.c[2]];
      last.hx = Math.max(last.hx, g.hx); last.hy = Math.max(last.hy, g.hy);
      if (last.shift === undefined && g.shift !== undefined) last.shift = g.shift;
      return;
    }
    legs.push({ idx: [i], c: g.c, hx: g.hx, hy: g.hy, rot: g.rot, ye: g.ye, quer: !!g.quer, b, ld: LD[i], ...(g.shift !== undefined ? { shift: g.shift } : {}),
      z: g.z ?? g.c[2], soft: !!g.zSoft && g.z !== undefined, zShift: g.zShift ?? 0, ft: !g.zSoft,
      sd: g.quer ? LD[i] : rotV([1, 0], g.rot) });
  });
  // Abzug-Stelle: Querförderer-Stück in Stammrichtung (quer zur Fahrlinie) verschieben.
  // 0.367 (Basti): genauso am Längsförderer – Stamm seitlich (quer zur Fahrrichtung) versetzt
  const mid = new Map<Leg, V3>();
  for (const g of legs) {
    // 0.369 (Basti): an jedem Element (auch Maschinen und Förderer ohne Kategorie FT)
    mid.set(g, g.c);
    const d = g.sd, k = g.shift ?? 0;
    if (k) g.c = [g.c[0] + d[0] * k, g.c[1] + d[1] * k, g.c[2]];
  }
  const n = legs.length;
  // 0.366 (Basti: Höhensprünge im Rundlauf): Maschinen ohne eigene Auflage nehmen die Höhe der Förderer davor/dahinter
  const hard = legs.map((g, i) => (g.soft ? -1 : i)).filter((i) => i >= 0);
  if (hard.length) legs.forEach((g, i) => {
    if (!g.soft) return;
    const pv = [...hard].reverse().find((j) => j < i), nx = hard.find((j) => j > i);
    // von Hand versetzt: zur geschätzten Höhe dazu
    g.z = (pv !== undefined && nx !== undefined ? (legs[pv].z + legs[nx].z) / 2 : legs[pv ?? nx!].z) + g.zShift;
  });
  // Übergänge: an der Grenze zweier Stücke die mittlere Höhe – so geht es schräg rauf/runter statt mit Sprung
  const zIn = legs.map((g, i) => (i ? (legs[i - 1].z + g.z) / 2 : g.z));
  const zOut = legs.map((g, i) => (i + 1 < n ? (g.z + legs[i + 1].z) / 2 : g.z));
  // Fahrrichtung je Stück (Vorzeichen zum Nachbarn hin)
  const dirs: V3[] = legs.map((g, i) => {
    const next = legs[i + 1]?.c, prev = legs[i - 1]?.c;
    const want: V3 = next ? [next[0] - g.c[0], next[1] - g.c[1], 0] : prev ? [g.c[0] - prev[0], g.c[1] - prev[1], 0] : g.b;
    const d = dot2(g.b, want);
    const sgn = Math.abs(d) < 1e-6 ? 1 : Math.sign(d);
    return [g.b[0] * sgn, g.b[1] * sgn, 0];
  });
  const half = (i: number) => Math.abs(dirs[i][0]) * legs[i].hx + Math.abs(dirs[i][1]) * legs[i].hy;
  const ent: V3[] = [], ex: V3[] = [];
  legs.forEach((g, i) => {
    const d = dirs[i], h = half(i);
    // vorwärts längs: ab dem Einfügepunkt YE (dort sitzen die Funktionen), sonst ab der Kante
    const fwd = !g.quer && dot2(d, rotV([0, 1], g.rot)) > 0;
    const k0 = fwd ? Math.max(-h, Math.min(h, dot2([g.ye[0] - g.c[0], g.ye[1] - g.c[1], 0], d))) : -h;
    ent.push([g.c[0] + d[0] * k0, g.c[1] + d[1] * k0, zIn[i]]);
    ex.push([g.c[0] + d[0] * h, g.c[1] + d[1] * h, zOut[i]]);
  });
  // Ecken: Schnittpunkt der Fahrlinien zweier Nachbarn (nicht parallel, nicht zu weit weg)
  for (let i = 0; i + 1 < n; i++) {
    const a = legs[i].c, da = dirs[i], b = legs[i + 1].c, db = dirs[i + 1];
    const den = da[0] * db[1] - da[1] * db[0];
    if (Math.abs(den) < 0.2) continue;
    const t = ((b[0] - a[0]) * db[1] - (b[1] - a[1]) * db[0]) / den;
    const u = ((b[0] - a[0]) * da[1] - (b[1] - a[1]) * da[0]) / den;
    if (Math.abs(t) > 30000 || Math.abs(u) > 30000) continue;
    ex[i] = [a[0] + da[0] * t, a[1] + da[1] * t, zOut[i]];
    ent[i + 1] = [ex[i][0], ex[i][1], zIn[i + 1]];
  }
  // Stammachse: erster Längsförderer gibt sie vor; quer bleibt sie, längs dreht sie nur an einer echten Ecke
  const firstL = legs.findIndex((g) => !g.quer);
  let axis: V3 = firstL >= 0 ? dirs[firstL] : rotV([0, 1], legs[0].rot);
  const out: RouteStation[] = [];
  const seenLvl = new Set<string>();
  legs.forEach((g, i) => {
    if (!g.quer && Math.abs(dot2(dirs[i], axis)) < 0.5) axis = dirs[i];
    const m = g.idx.length, A = ent[i], B = ex[i];
    g.idx.forEach((j, k) => {
      const p = (f: number): V3 => [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f, A[2] + (B[2] - A[2]) * f];
      const c0 = mid.get(g);
      // die ziehbare Fläche gehört zum ersten Querförderer des Stücks
      const xfer = c0 && k === 0 ? { xfer: { uid: list[j].uid, c: [c0[0], c0[1], g.z] as V3, dir: g.sd, shift: g.shift ?? 0, ...(g.quer ? {} : { side: true }) } } : {};
      // Höhen-Fläche: je Förderer-Stück einmal (Maschinen ohne eigene Auflage folgen den Nachbarn), nur beim ersten Durchgang
      const mc = g.c;
      const lvl = k === 0 && !seenLvl.has(list[j].uid)
        ? { lvl: { uid: list[j].uid, c: [mc[0], mc[1], g.z] as V3, size: Math.max(400, Math.min(1200, 2 * Math.min(g.hx, g.hy))), shift: g.zShift } } : {};
      if (lvl.lvl) seenLvl.add(list[j].uid);
      out.push({ uid: passKey(list[j].uid, list[j].pass), from: p(k / m), to: p((k + 1) / m), axis: [...axis] as V3, ...xfer, ...lvl });
    });
  });
  return out;
}
