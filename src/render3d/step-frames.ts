import type { ModelFrame } from '@/domain/catalog';

/**
 * Liest benannte Koordinatensysteme (AXIS2_PLACEMENT_3D mit Namen) aus dem STEP-Text.
 * Arbeitet in zwei Durchläufen, damit auch sehr große Dateien (100 MB+) nicht den Speicher sprengen:
 *  1. benannte Koordinatensysteme sammeln und merken, welche Punkte/Richtungen sie brauchen
 *  2. nur diese Punkte/Richtungen auslesen
 * Hinweis: Werte gelten im Koordinatensystem des jeweiligen Teils. Ob Solid Edge die
 * Koordinatensysteme so exportiert, muss mit einem echten Modell geprüft werden.
 */
export function readStepFrames(text: string): ModelFrame[] {
  const scale = lengthScale(text);
  const placements: { name: string; o: string; z?: string; x?: string }[] = [];
  const need = new Set<string>();
  const ap = /AXIS2_PLACEMENT_3D\s*\(\s*'([^']*)'\s*,\s*#(\d+)\s*,\s*(?:#(\d+)|\$)\s*,\s*(?:#(\d+)|\$)\s*\)/g;
  for (const m of text.matchAll(ap)) {
    const name = m[1].trim();
    if (!name || /^(none|unnamed)$/i.test(name)) continue;
    placements.push({ name, o: m[2], z: m[3], x: m[4] });
    [m[2], m[3], m[4]].forEach((id) => id && need.add(id));
    if (placements.length >= 500) break;
  }
  if (!placements.length) return [];

  const vecs = new Map<string, number[]>();
  const pt = /#(\d+)\s*=\s*(?:CARTESIAN_POINT|DIRECTION)\s*\(\s*'[^']*'\s*,\s*\(([^()]*)\)\s*\)/g;
  for (const m of text.matchAll(pt)) {
    if (!need.has(m[1])) continue;
    vecs.set(m[1], m[2].split(',').map(Number));
    if (vecs.size === need.size) break;
  }
  const vec = (id: string | undefined, s = 1): [number, number, number] | null => {
    const n = id ? vecs.get(id) : undefined;
    return n && n.length >= 3 && n.every(Number.isFinite) ? [n[0] * s, n[1] * s, n[2] * s] : null;
  };
  const frames: ModelFrame[] = [];
  for (const p of placements) {
    const origin = vec(p.o, scale);
    if (!origin) continue;
    const z = vec(p.z) ?? [0, 0, 1];
    const x = vec(p.x) ?? [1, 0, 0];
    frames.push({ name: p.name, origin: origin.map(round) as [number, number, number], z: z.map(round4) as [number, number, number], x: x.map(round4) as [number, number, number] });
  }
  return frames;
}

function lengthScale(text: string): number {
  const head = text.slice(0, 2_000_000) + text.slice(-2_000_000); // Einheiten stehen am Anfang oder Ende
  if (/SI_UNIT\s*\(\s*\.MILLI\.\s*,\s*\.METRE\.\s*\)/.test(head)) return 1;
  if (/SI_UNIT\s*\(\s*\.CENTI\.\s*,\s*\.METRE\.\s*\)/.test(head)) return 10;
  if (/CONVERSION_BASED_UNIT\s*\(\s*'INCH'/i.test(head)) return 25.4;
  if (/SI_UNIT\s*\(\s*\$\s*,\s*\.METRE\.\s*\)/.test(head)) return 1000;
  return 1;
}

const round = (v: number) => Math.round(v * 100) / 100;
const round4 = (v: number) => Math.round(v * 10000) / 10000;
