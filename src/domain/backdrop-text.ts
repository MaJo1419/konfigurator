/**
 * 0.225 Texte aus DWG/DXF als Linien (Umriss einer Schrift, Droid Sans, Apache-2.0).
 * Die Schrift liegt als kleine Liste (render3d/backdrop-font.json) vor und wird nur im Lese-Prozess geladen.
 */

/** Schrift: Höhe der Großbuchstaben in Schrift-Einheiten, je Zeichen [Vorschub, Umriss „m x y l x y q …“] */
export interface StrokeFont {
  cap: number;
  glyphs: Record<string, [number, string]>;
}

type Pt = { x: number; y: number };
interface Glyph { adv: number; polys: Pt[][] }

const cache = new WeakMap<StrokeFont, Map<string, Glyph | null>>();

/** Umriss eines Zeichens in Linienzüge (Kurven in kleinen Schritten) */
export function glyphOf(font: StrokeFont, ch: string): Glyph | null {
  let m = cache.get(font);
  if (!m) { m = new Map(); cache.set(font, m); }
  if (m.has(ch)) return m.get(ch)!;
  const g = font.glyphs[ch] ?? (ch === '∅' ? font.glyphs['Ø'] : undefined);
  if (!g) { m.set(ch, null); return null; }
  const t = g[1] ? g[1].split(/\s+/) : [];
  const polys: Pt[][] = [];
  let cur: Pt[] | null = null;
  let last: Pt = { x: 0, y: 0 };
  for (let i = 0; i < t.length;) {
    const c = t[i++];
    const n = () => Number(t[i++]);
    if (c === 'm') {
      last = { x: n(), y: n() };
      cur = [last];
      polys.push(cur);
    } else if (c === 'l') {
      last = { x: n(), y: n() };
      cur?.push(last);
    } else if (c === 'q') {
      // Endpunkt, dann Kontrollpunkt
      const e = { x: n(), y: n() }, k = { x: n(), y: n() }, a = last;
      for (let s = 1; s <= 4; s++) {
        const u = s / 4, v = 1 - u;
        cur?.push({ x: v * v * a.x + 2 * v * u * k.x + u * u * e.x, y: v * v * a.y + 2 * v * u * k.y + u * u * e.y });
      }
      last = e;
    } else if (c === 'b') {
      const e = { x: n(), y: n() }, k1 = { x: n(), y: n() }, k2 = { x: n(), y: n() }, a = last;
      for (let s = 1; s <= 6; s++) {
        const u = s / 6, v = 1 - u;
        cur?.push({
          x: v * v * v * a.x + 3 * v * v * u * k1.x + 3 * v * u * u * k2.x + u * u * u * e.x,
          y: v * v * v * a.y + 3 * v * v * u * k1.y + 3 * v * u * u * k2.y + u * u * u * e.y,
        });
      }
      last = e;
    }
  }
  const out = { adv: g[0], polys: polys.filter((p) => p.length > 1) };
  m.set(ch, out);
  return out;
}

/** Breite einer Zeile bei Großbuchstaben-Höhe 1 */
export function lineWidth(font: StrokeFont, s: string): number {
  let w = 0;
  for (const ch of s) w += glyphOf(font, ch)?.adv ?? font.cap * 0.6;
  return w / font.cap;
}

/**
 * Eine Zeile als Linienstücke bei Großbuchstaben-Höhe 1, Grundlinie bei y = 0, links bei x = 0.
 * `emit` bekommt (x1, y1, x2, y2).
 */
export function lineSegs(font: StrokeFont, s: string, emit: (x1: number, y1: number, x2: number, y2: number) => void): void {
  const k = 1 / font.cap;
  let x = 0;
  for (const ch of s) {
    const g = glyphOf(font, ch);
    if (!g) { x += font.cap * 0.6; continue; }
    for (const p of g.polys) {
      for (let i = 1; i < p.length; i++) emit((x + p[i - 1].x) * k, p[i - 1].y * k, (x + p[i].x) * k, p[i].y * k);
    }
    x += g.adv;
  }
}

/** Sonderzeichen aus AutoCAD: %%c → Ø, %%d → °, %%p → ± (auch in TEXT) */
export function cadSpecials(s: string): string {
  return s
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%[uUoOkK]/g, '')
    .replace(/%%%/g, '%')
    .replace(/%%(\d{3})/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/\\U\+([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}

/**
 * MTEXT-Formatierung entfernen: \P = neue Zeile, {…} Gruppen, \f…; Schrift, \H…; Höhe, \C…; Farbe,
 * \S a^b; Bruch → „a/b“, \~ festes Leerzeichen, \\ \{ \} wörtlich. Liefert die Zeilen.
 */
export function mtextLines(raw: string): string[] {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '{' || c === '}') continue;
    if (c !== '\\') { out += c; continue; }
    const n = raw[i + 1];
    if (n === undefined) break;
    i++;
    if (n === 'P' || n === 'N') out += '\n';
    else if (n === '~') out += ' ';
    else if (n === '\\' || n === '{' || n === '}') out += n;
    else if (n === 'U' && raw[i + 1] === '+') { out += String.fromCharCode(parseInt(raw.slice(i + 2, i + 6), 16) || 63); i += 5; }
    else if (n === 'S') {
      const e = raw.indexOf(';', i);
      const body = raw.slice(i + 1, e < 0 ? undefined : e);
      out += body.replace(/[\^#/]/, '/');
      i = e < 0 ? raw.length : e;
    } else if ('fFcCHhTtQqWwAap'.includes(n)) {
      const e = raw.indexOf(';', i);
      i = e < 0 ? raw.length : e;
    }
    // \L \l \O \o \K \k \X: nur Unterstreichen o. Ä. – weglassen
  }
  return cadSpecials(out).split('\n');
}

/** Zeilen umbrechen, wenn eine Breite vorgegeben ist (Breite bei Höhe 1) */
export function wrapLines(font: StrokeFont, lines: string[], width: number): string[] {
  if (!(width > 0)) return lines;
  const res: string[] = [];
  for (const l of lines) {
    const words = l.split(' ');
    let cur = '';
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (cur && lineWidth(font, t) > width * 1.02) { res.push(cur); cur = w; } else cur = t;
    }
    res.push(cur);
  }
  return res;
}
