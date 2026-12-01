/**
 * Animation (ab 0.144): Weg des Stamms durch die Anlage und wo welcher Stamm zu welcher Zeit ist.
 * Reine Rechenregeln, keine Grafik – die 3D-Darstellung (render3d/log-animation.ts) zeigt nur an, was hier steht.
 * Phase 2 (Schnittbild, Kapazität) rechnet mit denselben Werten weiter (Vorschub, Stammlänge, Stammlücke, Takt).
 * Welt in mm, Z oben, Y = Förderrichtung.
 */
import { cleanCapa, type CapaTimes } from './capacity';
import { cleanEntries, cleanPattern, cleanTransport, newEntry, type CutPattern, type PatternEntry, type TransportSet } from './cut-pattern';
import type { LineInfo, Placement } from '../catalog';
import { anchorPoint, refPoint } from '../chain';
import { rotZ } from '../docking';
import type { Port, V3 } from '../ports';

/** Eine Position, wie sie für den Weg gebraucht wird */
export interface FlowItem {
  uid: string;
  parent: string | null;
  parentPort?: string;
  ports: Port[];
  place: Placement;
  /** Länge ab Einfügepunkt YE in Förderrichtung (mm) – fürs Ende ohne Nachfolger */
  length: number;
  /** Oberkante über dem Einfügepunkt (mm) – Fördertechnik: hier liegt der Stamm auf */
  top?: number;
  /** 0.154: Mitte der Maschine quer zur Förderrichtung, gemessen ab dem Bezugspunkt (mm, lokal X) – dort läuft der Stamm */
  cx?: number;
  /** 0.342: Höhenausgleich des Stamms in dieser Maschine (mm, + = höher) – aus dem Admin „Stammlage Höhe“ */
  cz?: number;
  /** 0.344: Quer-/Höhenlage im Admin eigens gesetzt – dann gibt diese Maschine die Lage neu vor (sonst läuft der Stamm gerade weiter) */
  ownX?: boolean;
  ownZ?: boolean;
}

/** Ein Stück des Wegs durch eine Position: vom Einlauf (YE) zum Punkt, an dem die nächste Position hängt */
export interface Station { uid: string; from: V3; to: V3 }

/**
 * Hauptlinie: vom ersten Element (ohne Vorgänger) jeweils weiter zum Nachfolger, der am geradesten weiterführt.
 * Abzweige (mehrere Nachfolger) bleiben in Phase 1 außen vor. Höhe: der Weg liegt auf der Höhe des Einfügepunkts.
 */
export function mainLine(items: FlowItem[]): Station[] {
  const out: Station[] = [];
  // 0.347 (Basti „nur 3 Maschinen“): Linie robuster finden –
  // Anfang = Element ohne (vorhandenen) Vorgänger mit der längsten Kette dahinter; an Abzweigen geht es geradeaus,
  // außer dort endet es sofort und ein anderer Nachfolger führt weiter; lose (nicht angedockte) Maschine direkt am Ende wird angehängt
  const ids = new Set(items.map((i) => i.uid));
  const kids = new Map<string, FlowItem[]>();
  for (const i of items) if (i.parent && ids.has(i.parent)) kids.set(i.parent, [...(kids.get(i.parent) ?? []), i]);
  const depthMemo = new Map<string, number>();
  const depth = (uid: string, path = new Set<string>()): number => {
    const m = depthMemo.get(uid);
    if (m !== undefined) return m;
    if (path.has(uid)) return 0;
    path.add(uid);
    const d = 1 + Math.max(0, ...(kids.get(uid) ?? []).map((c) => depth(c.uid, path)));
    path.delete(uid);
    depthMemo.set(uid, d);
    return d;
  };
  const roots = items.filter((i) => !i.parent || !ids.has(i.parent));
  let cur = roots.reduce<FlowItem | undefined>((b, r) => (!b || depth(r.uid) > depth(b.uid) ? r : b), undefined) ?? items[0];
  const seen = new Set<string>();
  while (cur && !seen.has(cur.uid)) {
    seen.add(cur.uid);
    const from = refPoint(cur.ports, cur.place);
    const ahead = rotZ([0, 1, 0], cur.place.rot);
    let next: FlowItem | undefined, to: V3 | null = null, best = -Infinity;
    const cands = (kids.get(cur.uid) ?? []).filter((c) => !seen.has(c.uid));
    const goesOn = cands.some((c) => depth(c.uid) > 1);
    for (const c of cands) {
      if (goesOn && depth(c.uid) <= 1) continue;
      const a = anchorPoint(cur.ports, cur.place, c.parentPort, refPoint(c.ports, c.place));
      if (!a) continue;
      const d = sub(a.wp.pos, from);
      const len = Math.hypot(d[0], d[1]) || 1;
      const score = (d[0] * ahead[0] + d[1] * ahead[1]) / len;
      if (score > best) { best = score; next = c; to = a.wp.pos; }
    }
    if (!to) {
      to = [from[0] + ahead[0] * cur.length, from[1] + ahead[1] * cur.length, from[2]];
      // lose Maschine, deren Einlauf nah am Ende liegt (bis 1,5 m), gehört auch zur Linie
      let bd = 1500;
      for (const r of roots) {
        if (seen.has(r.uid) || r === cur) continue;
        const d = dist(refPoint(r.ports, r.place), to);
        if (d < bd) { bd = d; next = r; }
      }
    }
    // 0.154 (Basti): Stamm mittig auf der Maschine, auch wenn YE (oder der Nullpunkt) nicht in der Mitte sitzt
    const off = rotZ([cur.cx ?? 0, 0, 0], cur.place.rot);
    let z = from[2] + (cur.cz ?? 0);
    let a: V3 = [from[0] + off[0], from[1] + off[1], z];
    // 0.349 (Basti): innerhalb der Maschine immer geradeaus in Förderrichtung – egal, wo der Anschlusspunkt quer liegt
    // (unsymmetrische Maschine, verschobener Punkt „Vorne“); nur die Länge kommt vom Anschlusspunkt
    const along = Math.max(1, (to[0] - from[0]) * ahead[0] + (to[1] - from[1]) * ahead[1]);
    let b: V3 = [a[0] + ahead[0] * along, a[1] + ahead[1] * along, z];
    // 0.344 (Basti): die Lage gibt das erste Element vor und läuft gerade durch bis nach hinten –
    // solange die Richtung gleich bleibt und die Maschine keine eigene Stammlage hat (Admin → Bearbeitung)
    const prev = out[out.length - 1];
    if (prev) {
      const d = sub(prev.to, prev.from), dl = Math.hypot(d[0], d[1]);
      const u = dl > 1 ? [d[0] / dl, d[1] / dl] : null;
      if (u && Math.abs(u[0] * ahead[0] + u[1] * ahead[1] - 1) < 1e-3) {
        const keep = (p: V3): V3 => {
          const k = (p[0] - prev.from[0]) * u[0] + (p[1] - prev.from[1]) * u[1];
          return cur.ownX ? p : [prev.from[0] + u[0] * k, prev.from[1] + u[1] * k, p[2]];
        };
        if (!cur.ownZ) z = prev.to[2];
        a = keep([a[0], a[1], z]); b = keep([b[0], b[1], z]);
      }
    }
    out.push({ uid: cur.uid, from: a, to: b });
    cur = next as FlowItem;
  }
  return out;
}

/**
 * 0.348 (Basti): Stammweg nach Positionsnummer – jede Maschine folgt auf die mit der Nummer davor, egal wie sie angedockt ist.
 * `order` = uids in Reihenfolge der Positionsliste; Maschinen ohne 3D-Modell fallen weg.
 */
export function lineByOrder(items: FlowItem[], order: string[]): Station[] {
  const by = new Map(items.map((i) => [i.uid, i]));
  const list = order.map((u) => by.get(u)).filter((i): i is FlowItem => !!i);
  return mainLine(list.map((it, k) => ({ ...it, parent: k ? list[k - 1].uid : null, parentPort: undefined })));
}

/** Stammweg je nach Einstellung: nach Verbindung (Standard) oder nach Positionsnummer */
/**
 * 0.351 (Basti): Stammweg folgt einfach der Linie im 3D – egal welche Positionsnummern und ob sauber angedockt.
 * Start wie bisher (Anfang der Kette); dann jeweils die nächste Maschine, deren Einfügepunkt YE in Förderrichtung voraus
 * auf der Linie liegt (quer bis 2 m daneben). Liegt keine voraus, geht es am angedockten Nachfolger weiter (Kurve/Drehung).
 */
export function lineByWalk(items: FlowItem[], order: string[] = []): Station[] {
  if (!items.length) return [];
  const startUid = mainLine(items)[0]?.uid;
  let cur = items.find((i) => i.uid === startUid) ?? items[0];
  // Liegt noch eine Maschine weiter vorne in derselben Linie (vor dem Einlauf), beginnt der Stamm dort
  {
    const p0 = refPoint(cur.ports, cur.place), u0 = rotZ([0, 1, 0], cur.place.rot);
    let back = 0;
    for (const c of items) {
      const v = sub(refPoint(c.ports, c.place), p0);
      const along = v[0] * u0[0] + v[1] * u0[1], lat = Math.abs(v[0] * u0[1] - v[1] * u0[0]);
      if (along < back - 1 && lat < 2000 && Math.abs(v[2]) < 3000) { back = along; cur = c; }
    }
  }
  const chain: FlowItem[] = [];
  const seen = new Set<string>();
  let p = refPoint(cur.ports, cur.place);
  let u = rotZ([0, 1, 0], cur.place.rot);
  while (cur && !seen.has(cur.uid)) {
    seen.add(cur.uid);
    chain.push(cur);
    let next: FlowItem | undefined, best = Infinity;
    for (const c of items) {
      if (seen.has(c.uid)) continue;
      const v = sub(refPoint(c.ports, c.place), p);
      const along = v[0] * u[0] + v[1] * u[1], lat = Math.abs(v[0] * u[1] - v[1] * u[0]);
      if (along > 1 && lat < 2000 && Math.abs(v[2]) < 3000 && along < best) { best = along; next = c; }
    }
    if (!next) next = items.find((c) => !seen.has(c.uid) && c.parent === cur.uid);
    // 0.353 (Basti „da bricht die Animation ab“): liegt nichts voraus und hängt nichts an, geht es mit der
    // nächsten Positionsnummer weiter, die weiter vorne steht – egal wie weit seitlich und wie sie verbunden ist
    if (!next && order.length) {
      const by = new Map(items.map((i) => [i.uid, i]));
      const k = order.indexOf(cur.uid);
      // nur nach vorne (in Förderrichtung, seitlich egal) – was hinter dem Ende steht, gehört nicht zur Linie
      next = order.slice(k + 1).map((u) => by.get(u)).find((c): c is FlowItem => {
        if (!c || seen.has(c.uid)) return false;
        const v = sub(refPoint(c.ports, c.place), p);
        return v[0] * u[0] + v[1] * u[1] > 1;
      });
    }
    if (!next) break;
    const np = refPoint(next.ports, next.place), nu = rotZ([0, 1, 0], next.place.rot);
    if (Math.abs(nu[0] * u[0] + nu[1] * u[1] - 1) < 1e-3) {
      const k = (np[0] - p[0]) * u[0] + (np[1] - p[1]) * u[1];
      p = [p[0] + u[0] * k, p[1] + u[1] * k, p[2]];
    } else { p = np; u = nu; }
    cur = next;
  }
  return mainLine(chain.map((it, k) => ({ ...it, parent: k ? chain[k - 1].uid : null, parentPort: undefined })));
}

/** Stammweg: 0.351 immer der Linie nach (Positionsnummern spielen keine Rolle) */
export const simLine = (items: FlowItem[], _s?: Pick<SimSettings, 'byPos'>, order?: string[]): Station[] => lineByWalk(items, order);

/** Weg als Linienzug mit laufender Länge */
export interface FlowPath {
  pts: V3[];
  /** Länge vom Anfang bis zu pts[i] (mm) */
  cum: number[];
  length: number;
  /** wo jede Position auf dem Weg anfängt und aufhört (mm ab Anfang) */
  stations: { uid: string; s0: number; s1: number }[];
}

export function buildPath(st: Station[]): FlowPath {
  const pts: V3[] = [], cum: number[] = [], stations: FlowPath['stations'] = [];
  const push = (p: V3) => {
    const last = pts[pts.length - 1];
    if (last && dist(last, p) < 0.5) return;
    cum.push(last ? cum[cum.length - 1] + dist(last, p) : 0);
    pts.push(p);
  };
  for (const s of st) {
    push(s.from);
    const s0 = cum[cum.length - 1];
    push(s.to);
    stations.push({ uid: s.uid, s0, s1: cum[cum.length - 1] });
  }
  return { pts, cum, length: cum[cum.length - 1] ?? 0, stations };
}

/** Punkt und Richtung auf dem Weg bei `s` mm ab Anfang (vor dem Anfang/nach dem Ende geradeaus weiter) */
export function pointAt(p: FlowPath, s: number): { pos: V3; dir: V3 } {
  const n = p.pts.length;
  if (n === 0) return { pos: [0, s, 0], dir: [0, 1, 0] };
  if (n === 1) return { pos: [p.pts[0][0], p.pts[0][1] + s, p.pts[0][2]], dir: [0, 1, 0] };
  let i = 0;
  while (i < n - 2 && s > p.cum[i + 1]) i++;
  const a = p.pts[i], b = p.pts[i + 1];
  const len = p.cum[i + 1] - p.cum[i] || 1;
  const dir = sub(b, a).map((v) => v / len) as V3;
  const k = s - p.cum[i];
  return { pos: [a[0] + dir[0] * k, a[1] + dir[1] * k, a[2] + dir[2] * k], dir };
}

/** Einstellungen der Animation je Anlage (gespeichert in Project.sim) */
export interface SimSettings {
  /** Vorschub in m/min */
  feed: number;
  /** Stammlänge in mm */
  length: number;
  /** Durchmesser am Stockende und am Zopf in mm */
  diaButt: number;
  diaTop: number;
  /** Stammlücke (Abstand Ende → nächster Anfang) in mm */
  gap: number;
  /** Höhe der Förderebene über dem Einfügepunkt in mm; fehlt = automatisch (Oberkante der Fördertechnik) */
  height?: number;
  /** 0.148: mehrere Seitenbretter einer Seite auseinanderziehen (nicht ganz echt, aber besser zu erkennen); fehlt = an */
  spread?: boolean;
  /** 0.151: Abtransport der Seitenbretter zeigen; aus = Seitenware nach der erzeugenden Maschine ausblenden. Fehlt = an */
  transport?: boolean;
  /** 0.166: Flächen der Werkzeuge/Abtransporte/Messungen zeigen (und ziehbar); fehlt = an */
  planes?: boolean;
  /** 0.170: Arbeitszeit für die Kapazitätsberechnung; fehlt = Standard */
  capa?: Partial<CapaTimes>;
  /** 0.173: 2D-Schnittbild dieser Anlage (überträgt sich auf die Bearbeitung der Linie); fehlt = noch keins */
  pattern?: CutPattern;
  /** 0.176: bis zu 8 Schnittbilder (ersetzt `pattern`); `shown` = das, was die Animation zeigt */
  patterns?: PatternEntry[];
  shown?: string;
  /** 0.179: Master-Abtransport (je Position) für alle Schnittbilder ohne eigenen Abtransport */
  transportMaster?: TransportSet;
  /** 0.348 (Basti): Stammweg nach Positionsnummer – alle Maschinen der Reihe nach, egal wie verbunden; fehlt = nach Verbindung */
  byPos?: boolean;
}

/** Werte, solange nichts eingestellt ist – Vorschub und Durchmesser aus den Verkaufs-Infos, wenn dort etwas steht */
export function simDefaults(line?: LineInfo): SimSettings {
  const butt = pos(line?.diaMax) ?? pos(line?.woodMax) ?? 400;
  const top = Math.min(butt, pos(line?.woodMin) ?? Math.round(butt * 0.8));
  return { feed: pos(line?.speed) ?? 60, length: 4000, diaButt: butt, diaTop: top, gap: 1000 };
}

/** Gespeicherte Werte bereinigen (fehlende/kaputte Werte → Standard) */
export function cleanSim(v: Partial<SimSettings> | undefined, line?: LineInfo): SimSettings {
  const d = simDefaults(line);
  const s: SimSettings = {
    feed: clamp(v?.feed, 1, 1000, d.feed),
    length: clamp(v?.length, 500, 30000, d.length),
    diaButt: clamp(v?.diaButt, 50, 2000, d.diaButt),
    diaTop: clamp(v?.diaTop, 50, 2000, d.diaTop),
    gap: clamp(v?.gap, 0, 50000, d.gap),
  };
  if (s.diaTop > s.diaButt) s.diaTop = s.diaButt;
  const h = Number(v?.height);
  if (v?.height !== undefined && Number.isFinite(h) && h >= 0 && h <= 10000) s.height = h;
  if (v?.spread === false) s.spread = false;
  if (v?.transport === false) s.transport = false;
  if (v?.planes === false) s.planes = false;
  if (v?.byPos === true) s.byPos = true;
  if (v?.capa && typeof v.capa === 'object') s.capa = cleanCapa(v.capa);
  if (v?.pattern && typeof v.pattern === 'object') s.pattern = cleanPattern(v.pattern);
  const pats = cleanEntries(v?.patterns, s);
  // 0.176: ein einzelnes Schnittbild (0.173/0.174) wird zum ersten Eintrag
  if (!pats.length && s.pattern) pats.push({ ...newEntry([], s), pattern: s.pattern });
  if (pats.length) {
    s.patterns = pats;
    delete s.pattern;
    s.shown = pats.some((e) => e.id === v?.shown) ? v!.shown : pats[0].id;
    const tm = cleanTransport(v?.transportMaster);
    if (tm) s.transportMaster = tm;
  }
  return s;
}

/** Takt: alle so viele Sekunden kommt ein Stamm (Stammlänge + Lücke bei Vorschub) */
export const logPeriod = (s: SimSettings): number => (s.length + s.gap) / (s.feed * 1000 / 60);

/** Stamm `n` (laufende Nummer ab 0) mit Lage seiner Spitze auf dem Weg (mm ab Anfang) */
export interface LogPose { n: number; head: number }

/**
 * Alle Stämme, die zur Zeit `t` (Sekunden ab Start) auf dem Weg sind. Stamm 0 beginnt bei t = 0 am Anfang,
 * jeder weitere einen Takt später. Ein Stamm ist sichtbar, solange ein Stück von ihm auf dem Weg liegt.
 */
export function logsAt(s: SimSettings, pathLength: number, t: number): LogPose[] {
  const v = s.feed * 1000 / 60, pitch = s.length + s.gap;
  const run = v * Math.max(0, t);
  const out: LogPose[] = [];
  const first = Math.max(0, Math.ceil((run - pathLength - s.length) / pitch));
  for (let n = first; n * pitch < run; n++) {
    const head = run - n * pitch;
    if (head - s.length < pathLength) out.push({ n, head });
  }
  return out;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const pos = (v: unknown): number | undefined => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : undefined; };
const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return v === undefined || v === null || v === '' || !Number.isFinite(n) ? d : Math.min(hi, Math.max(lo, n));
};
