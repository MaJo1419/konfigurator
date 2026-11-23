/**
 * 0.265 Symbol-Bibliothek: SVG-Dateien bereinigen (nur Zeichnung, nichts Ausführbares, keine fremden Dateien)
 * und Formen aus der Zeichnung als Symbol speichern.
 */
import { geoBox, geoPath, mapGeo, type ShapeGeo } from '@/domain/drawing-shapes';
import { dashArray, type LineDash } from '@/domain/drawing-sheet';
import { parseViewBox } from '@/domain/draw-symbols';

const DROP = new Set(['script', 'foreignobject', 'iframe', 'image', 'a', 'audio', 'video', 'canvas', 'metadata', 'title', 'desc', 'animate', 'animatemotion', 'animatetransform', 'set', 'style']);
const PAINT = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'fill-opacity', 'stroke-opacity', 'opacity', 'fill-rule'] as const;
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'g', 'use']);
const MAX = 300_000;

/** SVG-Datei → bereinigter Inhalt + viewBox; Farben aus Stylesheets werden fest an die Elemente geschrieben */
export function cleanSvgFile(text: string): { svg: string; vb: number[] } {
  if (text.length > MAX * 3) throw new Error('Datei zu groß (höchstens etwa 900 KB)');
  const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = xml.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg' || xml.querySelector('parsererror')) throw new Error('Keine gültige SVG-Datei');
  const num = (v: string | null) => { const n = parseFloat(v ?? ''); return Number.isFinite(n) && n > 0 ? n : null; };
  const vb = parseViewBox(root.getAttribute('viewBox'))
    ?? (num(root.getAttribute('width')) && num(root.getAttribute('height')) ? [0, 0, num(root.getAttribute('width'))!, num(root.getAttribute('height'))!] : null);
  if (!vb) throw new Error('Die SVG-Datei hat keine Größe (viewBox fehlt)');

  // Stylesheets (Klassen) auswerten: im abgeschirmten Bereich (Shadow DOM) einsetzen und berechnete Farben übernehmen
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:200px;height:200px;overflow:hidden;';
  document.body.append(host);
  try {
    const shadow = host.attachShadow({ mode: 'closed' });
    const live = document.importNode(root, true) as unknown as SVGSVGElement;
    // nichts aus dem Netz laden lassen
    live.querySelectorAll('image, script, foreignObject').forEach((x) => x.remove());
    shadow.append(live);
    const all = [live, ...live.querySelectorAll('*')];
    for (const el of all) {
      const tag = el.nodeName.toLowerCase();
      if (!SHAPES.has(tag)) continue;
      const cs = getComputedStyle(el);
      for (const p of PAINT) {
        const v = cs.getPropertyValue(p).trim();
        if (v && !el.hasAttribute(p)) el.setAttribute(p, v);
      }
    }
    // bereinigen
    const walk = (el: Element) => {
      for (const c of [...el.children]) {
        if (DROP.has(c.nodeName.toLowerCase())) { c.remove(); continue; }
        walk(c);
      }
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase();
        if (n.startsWith('on') || n === 'class' || n === 'style') el.removeAttribute(a.name);
        else if ((n === 'href' || n === 'xlink:href') && !a.value.startsWith('#')) el.removeAttribute(a.name);
        else if (/url\(\s*['"]?(?!#)/i.test(a.value)) el.removeAttribute(a.name);
      }
    };
    walk(live);
    const ser = new XMLSerializer();
    const svg = [...live.childNodes].filter((n) => n.nodeType === 1).map((n) => ser.serializeToString(n)).join('')
      .replace(/ xmlns(:\w+)?="[^"]*"/g, '');
    if (!svg.trim()) throw new Error('In der SVG-Datei ist nichts zu zeichnen');
    if (svg.length > MAX) throw new Error('Symbol zu groß (zu viele Linien) – bitte vereinfachen');
    return { svg, vb };
  } finally { host.remove(); }
}

/** Formen (Blatt-mm) als Symbol: Ursprung oben links am Rahmen, viewBox in mm */
export function shapesToSymbol(list: { g: ShapeGeo; w: number; dash?: LineDash; color?: string }[]): { svg: string; vb: number[]; w: number } | null {
  if (!list.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const x of list) { const b = geoBox(x.g); minX = Math.min(minX, b.minX); minY = Math.min(minY, b.minY); maxX = Math.max(maxX, b.maxX); maxY = Math.max(maxY, b.maxY); }
  const pad = Math.max(...list.map((x) => x.w)) / 2 + 0.2;
  minX -= pad; minY -= pad; maxX += pad; maxY += pad;
  const w = maxX - minX, h = maxY - minY;
  if (!(w > 0 && h > 0)) return null;
  const svg = list.map((x) => {
    const d = geoPath(mapGeo(x.g, [1, 0, 0, 1, -minX, -minY]));
    const da = dashArray(x.dash ?? 'solid', x.w);
    return `<path d="${d}" fill="none" stroke="${x.color ?? '#000000'}" stroke-width="${x.w}" stroke-linecap="round" stroke-linejoin="round"${da ? ` stroke-dasharray="${da}"` : ''}/>`;
  }).join('');
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { svg, vb: [0, 0, r(w), r(h)], w: r(w) };
}
