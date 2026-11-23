/**
 * 0.265 (Basti): Symbol-Bibliothek für die Zeichnung. Symbole liegen im Katalog (Firestore drawSymbols, Admin pflegt)
 * und werden per Drag and Drop aufs Blatt gezogen. Ein Symbol ist ein Stück SVG mit viewBox und einer Standardbreite
 * in Blatt-mm (wie ein Stempel: gleich groß, egal welcher Maßstab). Beim Einfügen wird der Inhalt kopiert –
 * die Zeichnung bleibt so, auch wenn das Symbol in der Bibliothek später geändert wird.
 */

export interface DrawSymbol {
  id: string;
  name: string;
  /** Gruppe in der Bibliothek, z. B. „Sicherheit“ */
  group?: string;
  /** Inhalt (SVG ohne äußeres <svg>), bereinigt */
  svg: string;
  /** viewBox: x, y, Breite, Höhe */
  vb: number[];
  /** Standardbreite auf dem Blatt (mm) */
  w: number;
  /** eingebaut (nicht im Katalog, nicht löschbar) */
  builtin?: boolean;
  updatedAt?: number;
}

/** eingefügtes Symbol auf einem Blatt; Lage = Mitte (an Ansicht: Welt-mm, sonst Blatt-mm) */
export interface PlacedSymbol {
  id: string;
  /** Herkunft in der Bibliothek (nur zur Info) */
  sym: string;
  name: string;
  svg: string;
  vb: number[];
  /** Breite auf dem Blatt (mm) */
  w: number;
  x: number; y: number;
  view?: string;
  /** Drehung in Grad, gegen den Uhrzeigersinn */
  rot?: number;
  /** gespiegelt (links/rechts) */
  flip?: boolean;
}

const n3 = (v: number) => (Math.round(v * 1000) / 1000).toString();
export const symHeight = (s: Pick<PlacedSymbol, 'w' | 'vb'>) => (s.vb[2] > 0 ? (s.w * s.vb[3]) / s.vb[2] : s.w);

/** SVG eines Symbols mit Mitte im Ursprung (Blatt-mm) – Standardwerte wie in einer SVG-Datei (Füllung schwarz, keine Linie) */
export function symbolInner(s: Pick<PlacedSymbol, 'svg' | 'vb' | 'w'>): string {
  const [vx, vy, vw, vh] = s.vb;
  const k = vw > 0 ? s.w / vw : 1;
  return `<g transform="scale(${n3(k)}) translate(${n3(-vx - vw / 2)} ${n3(-vy - vh / 2)})" fill="#000000" stroke="none" stroke-width="1">${s.svg}</g>`;
}
/** Lage auf dem Blatt (Mitte cx/cy) mit Drehung und Spiegelung */
export function symbolTransform(cx: number, cy: number, rot = 0, flip = false): string {
  return `translate(${n3(cx)} ${n3(cy)})${rot ? ` rotate(${n3(-rot)})` : ''}${flip ? ' scale(-1 1)' : ''}`;
}
/** Eckpunkte des gedrehten Rahmens → umschließendes Rechteck (Blatt-mm) */
export function symbolBox(cx: number, cy: number, s: Pick<PlacedSymbol, 'w' | 'vb' | 'rot'>): { x: number; y: number; w: number; h: number } {
  const h = symHeight(s), a = ((s.rot ?? 0) * Math.PI) / 180;
  const c = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
  const bw = s.w * c + h * sn, bh = s.w * sn + h * c;
  return { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
}

/** viewBox aus Text („0 0 20 10“) – null = unbrauchbar */
export function parseViewBox(v: string | null | undefined): number[] | null {
  if (!v) return null;
  const n = v.trim().split(/[\s,]+/).map(Number);
  return n.length === 4 && n.every(Number.isFinite) && n[2] > 0 && n[3] > 0 ? n : null;
}

/** eingebaute Symbole (immer da, Linien in mm) */
const L = 'fill="none" stroke="#000000" stroke-width="0.35" stroke-linecap="round" stroke-linejoin="round"';
export const BUILTIN_SYMBOLS: DrawSymbol[] = [
  { id: 'b-flow', name: 'Förderrichtung', group: 'Standard', w: 20, vb: [0, 0, 20, 8], builtin: true,
    svg: `<path d="M1 4H18" ${L}/><path d="M13.5 1.2L19 4L13.5 6.8Z" fill="#000000" stroke="none"/>` },
  { id: 'b-north', name: 'Nordpfeil', group: 'Standard', w: 12, vb: [0, 0, 12, 16], builtin: true,
    svg: `<circle cx="6" cy="10" r="5.5" ${L}/><path d="M6 4.5L8.2 12.5L6 11L3.8 12.5Z" fill="#000000" stroke="none"/><path d="M4 3.2V0.4L8 3.2V0.4" ${L}/>` },
  { id: 'b-estop', name: 'Not-Halt', group: 'Sicherheit', w: 8, vb: [0, 0, 10, 10], builtin: true,
    svg: `<circle cx="5" cy="5" r="4.6" fill="#facc15" stroke="#000000" stroke-width="0.35"/><circle cx="5" cy="5" r="2.6" fill="#dc2626" stroke="#000000" stroke-width="0.3"/>` },
  { id: 'b-light', name: 'Lichtschranke', group: 'Sicherheit', w: 20, vb: [0, 0, 20, 6], builtin: true,
    svg: `<rect x="0.5" y="1" width="3" height="4" ${L}/><rect x="16.5" y="1" width="3" height="4" ${L}/><path d="M3.5 3H16.5" ${L} stroke-dasharray="1.2 0.8"/>` },
  { id: 'b-fence', name: 'Schutzzaun', group: 'Sicherheit', w: 30, vb: [0, 0, 30, 4], builtin: true,
    svg: `<path d="M0.5 2H29.5" ${L}/><path d="M2 0.5L5 3.5M8 0.5L11 3.5M14 0.5L17 3.5M20 0.5L23 3.5M26 0.5L29 3.5" ${L}/>` },
  { id: 'b-door', name: 'Tür im Zaun', group: 'Sicherheit', w: 12, vb: [0, 0, 12, 12], builtin: true,
    svg: `<path d="M0.5 11.5H11.5" ${L}/><path d="M0.5 11.5V0.5" ${L}/><path d="M0.5 0.5A11 11 0 0 1 11.5 11.5" ${L} stroke-dasharray="1 0.8"/>` },
  { id: 'b-person', name: 'Bediener', group: 'Standard', w: 8, vb: [0, 0, 10, 10], builtin: true,
    svg: `<path d="M0.6 6.2C0.6 3.6 2.6 3 5 3S9.4 3.6 9.4 6.2Z" ${L}/><circle cx="5" cy="4.6" r="1.6" fill="#000000" stroke="none"/><path d="M2.2 3.6L1.6 0.8M7.8 3.6L8.4 0.8" ${L}/>` },
  { id: 'b-desk', name: 'Bedienpult', group: 'Elektro', w: 12, vb: [0, 0, 12, 8], builtin: true,
    svg: `<rect x="0.5" y="0.5" width="11" height="7" ${L}/><path d="M0.5 5H11.5" ${L}/><circle cx="3" cy="2.7" r="0.8" ${L}/><circle cx="6" cy="2.7" r="0.8" ${L}/>` },
  { id: 'b-cabinet', name: 'Schaltschrank', group: 'Elektro', w: 16, vb: [0, 0, 16, 6], builtin: true,
    svg: `<rect x="0.5" y="0.5" width="15" height="5" ${L}/><path d="M0.5 0.5L15.5 5.5" ${L}/>` },
  { id: 'b-height', name: 'Höhenkote', group: 'Standard', w: 14, vb: [0, 0, 14, 6], builtin: true,
    svg: `<path d="M0.5 5.5H13.5" ${L}/><path d="M4 5.5L2 2H6Z" fill="#000000" stroke="none"/><path d="M2 2H13" ${L}/>` },
];

/** Symbole der Bibliothek: eigene aus dem Katalog zuerst (nach Gruppe und Name), dann die eingebauten */
export function symbolLibrary(own: DrawSymbol[]): DrawSymbol[] {
  const ok = own.filter((s) => s && s.svg && parseViewBox(s.vb?.join(' ')) && s.w > 0);
  return [...ok.sort((a, b) => (a.group ?? '').localeCompare(b.group ?? '', 'de') || a.name.localeCompare(b.name, 'de')), ...BUILTIN_SYMBOLS];
}

/** gelesene eingefügte Symbole prüfen */
export function cleanPlacedSymbols(raw: unknown): PlacedSymbol[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = (raw as PlacedSymbol[]).filter((s) => s && typeof s.id === 'string' && typeof s.svg === 'string'
    && Array.isArray(s.vb) && s.vb.length === 4 && s.w > 0 && Number.isFinite(s.x) && Number.isFinite(s.y));
  return out.length ? out : undefined;
}
