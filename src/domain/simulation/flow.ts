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
}

/** Ein Stück des Wegs durch eine Position: vom Einlauf (YE) zum Punkt, an dem die nächste Position hängt */
/** Rundlauf: `axis` = Lage der Stammachse (Fahrweg; im Querförderer bleibt der Stamm parallel), fehlt = Fahrrichtung */
export interface Station { uid: string; from: V3; to: V3; axis?: V3; xfer?: import('../route').RouteXfer; lvl?: import('../route').RouteLevel }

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
    let z = from[2];
    let a: V3 = [from[0], from[1], z];
    // 0.349 (Basti): innerhalb der Maschine immer geradeaus in Förderrichtung – egal, wo der Anschlusspunkt quer liegt
    // (unsymmetrische Maschine, verschobener Punkt „Vorne“); nur die Länge kommt vom Anschlusspunkt
    const along = Math.max(1, (to[0] - from[0]) * ahead[0] + (to[1] - from[1]) * ahead[1]);
    let b: V3 = [a[0] + ahead[0] * along, a[1] + ahead[1] * along, z];
    // 0.344 (Basti): die Lage gibt das erste Element vor und läuft gerade durch bis nach hinten (solange die Richtung gleich bleibt)
    const prev = out[out.length - 1];
    if (prev) {
      const d = sub(prev.to, prev.from), dl = Math.hypot(d[0], d[1]);
      const u = dl > 1 ? [d[0] / dl, d[1] / dl] : null;
      if (u && Math.abs(u[0] * ahead[0] + u[1] * ahead[1] - 1) < 1e-3) {
        const keep = (p: V3): V3 => {
          const k = (p[0] - prev.from[0]) * u[0] + (p[1] - prev.from[1]) * u[1];
          return [prev.from[0] + u[0] * k, prev.from[1] + u[1] * k, p[2]];
        };
        z = prev.to[2];
        a = keep([a[0], a[1], z]); b = keep([b[0], b[1], z]);
      }
    }
    out.push({ uid: cur.uid, from: a, to: b });
    cur = next as FlowItem;
  }
  return out;
}

/**
 * 0.354 (Basti): EIN gerader Stammweg durch die ganze Linie – grundsätzlich neu, ohne Sonderfälle.
 * „Ich möchte einfach einen Stamm durch die Linie schicken, an bestimmten Maschinen bearbeiten und abtransportieren;
 *  solange nichts abtransportiert wird, läuft alles geradeaus.“
 *
 * Regeln (bewusst einfach, damit verschobene Anschluss-/Nullpunkte nichts mehr durcheinanderbringen):
 *  1. Förderrichtung = Richtung, in die die meisten Maschinen zeigen (Drehung im 3D).
 *  2. Zur Linie gehört JEDE Maschine der Anlage (mit 3D) – egal ob angedockt, welche Positionsnummer,
 *     wie weit seitlich und wo ihre Anschlusspunkte sitzen. „Nicht im Stammweg“ gibt es nicht mehr.
 *  3. Reihenfolge = Lage in Förderrichtung (YE), bei Gleichstand nach Positionsnummer.
 *  4. Der Stamm startet im YE der vordersten Maschine (quer und Höhe) und läuft schnurgerade bis zum Ende der letzten.
 *     Jede Maschine beginnt dort, wo ihr YE auf der Linie liegt; die Funktionen sitzen in mm ab diesem Punkt.
 */
export function straightLine(items: FlowItem[], order: string[] = []): Station[] {
  if (!items.length) return [];
  // 1. Förderrichtung: häufigste Drehung (bei Gleichstand die des Kettenanfangs)
  const startUid = mainLine(items)[0]?.uid;
  const rotKey = (r: number) => ((Math.round(r) % 360) + 360) % 360;
  const count = new Map<number, number>();
  for (const i of items) count.set(rotKey(i.place.rot), (count.get(rotKey(i.place.rot)) ?? 0) + 1);
  const startRot = rotKey(items.find((i) => i.uid === startUid)?.place.rot ?? 0);
  let rot = startRot;
  for (const [r, n] of count) if (n > (count.get(rot) ?? 0)) rot = r;
  const u = rotZ([0, 1, 0], rot);
  const along = (p: V3) => p[0] * u[0] + p[1] * u[1];
  const across = (p: V3) => p[0] * u[1] - p[1] * u[0];
  // 2. Bezug quer/Höhe: Kettenanfang (falls in Förderrichtung gedreht), sonst die vorderste Maschine
  const ye = new Map(items.map((i) => [i.uid, refPoint(i.ports, i.place)]));
  const aligned = items.filter((i) => rotKey(i.place.rot) === rot);
  const ref = (aligned.find((i) => i.uid === startUid) ?? aligned.reduce((b, i) => (along(ye.get(i.uid)!) < along(ye.get(b.uid)!) ? i : b)));
  const refP = ye.get(ref.uid)!;
  const pos = (uid: string) => { const k = order.indexOf(uid); return k < 0 ? 1e9 : k; };
  const line = [...items].sort((a, b) => along(ye.get(a.uid)!) - along(ye.get(b.uid)!) || pos(a.uid) - pos(b.uid));
  // 3./4. gerade Linie: Punkt auf der Linie bei Länge `a` (in Förderrichtung)
  const first = ye.get(line[0].uid)!;
  const a0 = along(first), c0 = across(refP), z0 = refP[2];
  const at = (a: number): V3 => [u[0] * a + u[1] * c0, u[1] * a - u[0] * c0, z0];
  const out: Station[] = [];
  line.forEach((it, k) => {
    const s = Math.max(along(ye.get(it.uid)!), k ? along(out[k - 1].to) : a0);
    const e = k < line.length - 1 ? Math.max(s, along(ye.get(line[k + 1].uid)!)) : s + Math.max(100, it.length);
    out.push({ uid: it.uid, from: at(s), to: at(e) });
  });
  return out;
}

/** Stammweg (0.354): immer ein gerader Weg durch alle Maschinen der Linie – siehe straightLine */
/** Rundlauf (Schritt A): Elemente des Rückwegs (`skip`, siehe domain/loop.ts) gehören nicht zum geraden Stammweg */
export const simLine = (items: FlowItem[], order?: string[], skip?: Set<string>): Station[] =>
  straightLine(skip?.size ? items.filter((i) => !skip.has(i.uid)) : items, order);

/** Weg als Linienzug mit laufender Länge */
export interface FlowPath {
  pts: V3[];
  /** Länge vom Anfang bis zu pts[i] (mm) */
  cum: number[];
  length: number;
  /** wo jede Position auf dem Weg anfängt und aufhört (mm ab Anfang) */
  stations: { uid: string; s0: number; s1: number; axis?: V3; xfer?: import('../route').RouteXfer; lvl?: import('../route').RouteLevel }[];
}

export function buildPath(st: Station[]): FlowPath {
  const pts: V3[] = [], cum: number[] = [], stations: FlowPath['stations'] = [];
  const push = (p: V3) => {
    const last = pts[pts.length - 1];
    if (last && dist(last, p) < 0.5) return;
    cum.push(last ? cum[cum.length - 1] + dist(last, p) : 0);
    pts.push(p);
  };
  // 0.379: überlappen sich zwei Maschinen, läge der Anfang der nächsten ein Stück hinter dem Ende der vorigen – der Weg ginge kurz rückwärts,
  // der Stamm „schöbe“ sich zurück in den Stamm hinter ihm (Basti-Anlage: 321 mm bei Ar4→Ar5, Stau hing dort für immer). Dann ohne Rückschritt weiter.
  const stepsBack = (p: V3) => {
    const n = pts.length;
    if (n < 2) return false;
    const a = pts[n - 2], b = pts[n - 1];
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [p[0] - b[0], p[1] - b[1], p[2] - b[2]];
    const dot = d[0] * v[0] + d[1] * v[1] + d[2] * v[2];
    return dot < 0 && Math.hypot(v[0], v[1], v[2]) < 1500;
  };
  for (const s of st) {
    if (!stepsBack(s.from)) push(s.from);
    const s0 = cum[cum.length - 1];
    push(s.to);
    stations.push({ uid: s.uid, s0, s1: cum[cum.length - 1], ...(s.axis ? { axis: s.axis } : {}), ...(s.xfer ? { xfer: s.xfer } : {}), ...(s.lvl ? { lvl: s.lvl } : {}) });
  }
  return { pts, cum, length: cum[cum.length - 1] ?? 0, stations };
}

/** Rundlauf: Lage der Stammachse bei `s` (null = Fahrrichtung) */
export function axisAt(p: FlowPath, s: number): V3 | null {
  if (!p.stations.some((st) => st.axis)) return null;
  let hit = p.stations[0];
  for (const st of p.stations) { if (st.s0 <= s) hit = st; else break; }
  return hit?.axis ?? null;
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
  /** 0.370 (Basti): Steuerkreuz (Pfeile zum Verschieben des Stamms) zeigen; fehlt = an */
  cross?: boolean;
  /** 0.399 (Basti): grüne Schleifen-Pfeile (Kreis schließen) im 3D zeigen; fehlt = an */
  loopArrows?: boolean;
  /** 0.371 (Basti): Rundlauf – wer hat Vorfahrt an der Einschleus-Stelle; fehlt = der Stamm aus dem Kreis */
  loopRule?: 'line' | 'fill';
  /** 0.374 (Basti): Abstand der Hölzer auf dem Warte-Platz (letzter Förderer im Rundlauf), Mitte zu Mitte in mm; fehlt = Ø + 5 cm */
  loopPitch?: number;
  /** 0.374 (Basti): max. Stämme im Rundlauf je Schleife (Schlüssel = Warte-Platz-Element), ganze Strecke; fehlt = Plätze auf dem Warte-Platz */
  loopMax?: Record<string, number>;
  /** 0.170: Arbeitszeit für die Kapazitätsberechnung; fehlt = Standard */
  capa?: Partial<CapaTimes>;
  /** 0.173: 2D-Schnittbild dieser Anlage (überträgt sich auf die Bearbeitung der Linie); fehlt = noch keins */
  pattern?: CutPattern;
  /** 0.176: bis zu 8 Schnittbilder (ersetzt `pattern`); `shown` = das, was die Animation zeigt */
  patterns?: PatternEntry[];
  shown?: string;
  /** 0.179: Master-Abtransport (je Position) für alle Schnittbilder ohne eigenen Abtransport */
  transportMaster?: TransportSet;
}

/**
 * 0.416 (Basti): „Max Holz“ aus den Verkaufs-Infos ist die Stammlänge überall (Animation, Kapa, Schnittbilder, Angebot).
 * Steht dort nichts, bleibt die Länge frei einstellbar (undefined).
 */
export function lineWood(line?: LineInfo): number | undefined {
  const n = pos(line?.woodMax);
  return n === undefined ? undefined : Math.min(30000, Math.max(500, Math.round(n)));
}

/** Werte, solange nichts eingestellt ist – Vorschub, Holzlänge (Max Holz) und Durchmesser aus den Verkaufs-Infos, wenn dort etwas steht */
export function simDefaults(line?: LineInfo): SimSettings {
  // 0.416: Max/Min Holz sind Längen, keine Durchmesser – Ø nur aus „Max Durchmesser“
  const butt = pos(line?.diaMax) ?? 400;
  const top = Math.round(butt * 0.8);
  return { feed: pos(line?.speed) ?? 60, length: lineWood(line) ?? 4000, diaButt: butt, diaTop: top, gap: 1000 };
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
  if (v?.cross === false) s.cross = false;
  if (v?.loopArrows === false) s.loopArrows = false;
  if (v?.loopRule === 'line' || v?.loopRule === 'fill') s.loopRule = v.loopRule;
  const lp = Number(v?.loopPitch);
  if (v?.loopPitch !== undefined && Number.isFinite(lp) && lp >= 50 && lp <= 5000) s.loopPitch = Math.round(lp);
  if (v?.loopMax && typeof v.loopMax === 'object') {
    const m = Object.fromEntries(Object.entries(v.loopMax).filter(([k, n]) => typeof k === 'string' && k.length <= 80 && Number.isInteger(n) && n >= 1 && n <= 999).slice(0, 20));
    if (Object.keys(m).length) s.loopMax = m as Record<string, number>;
  }
  if (v?.capa && typeof v.capa === 'object') s.capa = cleanCapa(v.capa);
  if (v?.pattern && typeof v.pattern === 'object') s.pattern = cleanPattern(v.pattern);
  // 0.416: Max Holz der Linie gilt für den Stamm und jedes Schnittbild
  const wood = lineWood(line);
  if (wood !== undefined) s.length = wood;
  const pats = cleanEntries(v?.patterns, s).map((e) => (wood !== undefined ? { ...e, length: wood } : e));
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
