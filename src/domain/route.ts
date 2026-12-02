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

type RouteItem = Pick<ProjectItem, 'uid' | 'parent' | 'loopTo'>;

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
export const MAX_ROUTE = 60;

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
  return out;
}

/** Anzahl Durchgänge eines Fahrwegs (0 = kein Weg) */
export const routePasses = (steps: RouteStep[]) => steps.reduce((m, s) => Math.max(m, s.pass), 0);

/** Farben der Durchgänge (Durchgang 1 = blau, 2 = orange …) */
export const PASS_COLORS = ['#2563eb', '#ea580c', '#9333ea', '#0d9488', '#dc2626', '#ca8a04'];
export const passColor = (pass: number) => PASS_COLORS[(Math.max(1, pass) - 1) % PASS_COLORS.length];
