/**
 * Regelwerk: welche Maschine darf in welcher Richtung an welche (0.033).
 * Reine Regeln, keine Grafik.
 *
 * - Jede Maschine liegt in Förderrichtung Y: YE = Einlaufseite (hinten, −Y), YA = Auslaufseite (vorne, +Y).
 * - Jede Maschine hat genau einen Einfügepunkt auf YE (Name „YE“).
 * - Eine Regel steht bei Maschine A: „B darf vorne/hinten/links/rechts an A, an A's Anschlusspunkt P, mit Abstand d“.
 *   B setzt dann mit seinem Einfügepunkt (YE) im Abstand d vor P an.
 * - Umkehrung automatisch: Darf B an A, dann darf A hinten an B (rückwärts) –
 *   A's Anschlusspunkt P kommt im Abstand d an den Einfügepunkt (YE) von B.
 * - „Gleiche Art“ = gleicher Namensanfang (erstes Wort des Maschinennamens, z. B. CSMK).
 */
import type { Asset } from './catalog';
import { nearestDir, type Port } from './ports';

export type RuleDir = 'vorne' | 'hinten' | 'links' | 'rechts';

export const RULE_DIRS: { id: RuleDir; label: string; arrow: string }[] = [
  { id: 'vorne', label: 'vorne (YA, in Förderrichtung)', arrow: '↑' },
  { id: 'hinten', label: 'hinten (YE)', arrow: '↓' },
  { id: 'links', label: 'links', arrow: '←' },
  { id: 'rechts', label: 'rechts', arrow: '→' },
];

export interface Rule {
  dir: RuleDir;
  /** erlaubte Maschine (Nummer, z. B. 00012) */
  target: string;
  /** gesetzt = gilt für alle Maschinen mit diesem Namensanfang (z. B. CSMK) */
  prefix?: string;
  /** gesetzt = gilt für alle Maschinen mit diesem Kurzzeichen (z. B. Se) – 0.037 */
  kurz?: string;
  /** gesetzt = gilt genau für diese ausgewählten Maschinen (Nummern) – 0.037 */
  targets?: string[];
  /** Anschlusspunkt dieser Maschine, an den die andere ansetzt (Name; leer = der angeklickte) */
  port: string;
  /** Abstand in mm zwischen Anschlusspunkt und Einfügepunkt */
  gap: number;
}

/** Name des Einfügepunkts */
export const INSERT_NAME = 'YE';

/** Namensanfang = erstes Wort des Maschinennamens, z. B. „CSMK 285/266“ → „CSMK“ */
export function family(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}

/** Kurzzeichen, wie eingegeben (nur Leerzeichen am Rand entfernt) */
export const kurzOf = (b: Pick<Asset, 'kurz'>) => (b.kurz ?? '').trim();

type Ident = Pick<Asset, 'id' | 'name'> & Partial<Pick<Asset, 'kurz'>>;
type Named = Ident & { rules?: Rule[] };

/** Auswahl-Liste vor Namensanfang vor Kurzzeichen vor einzelner Maschine */
export function ruleMatches(r: Rule, b: Ident): boolean {
  if (r.targets?.length) return r.targets.includes(b.id);
  if (r.prefix) return family(b.name) === r.prefix;
  if (r.kurz) return kurzOf(b) === r.kurz;
  return r.target === b.id;
}

/** Richtung eines Anschlusspunkts (in Maschinen-Koordinaten); oben/unten = keine Regel-Richtung */
export function portRuleDir(p: Pick<Port, 'dir'>): RuleDir | null {
  const d = nearestDir(p.dir);
  return d === 'oben' || d === 'unten' ? null : d;
}

/** Wie eine neue Maschine B an A ansetzt */
export interface Relation {
  /** Punkt der neuen Maschine B, der ansetzt (YE oder bei Umkehrung ein Anschlusspunkt von B) */
  own: string;
  /** bevorzugter Punkt an A (leer = beliebiger in dieser Richtung) */
  at: string;
  gap: number;
  /** aus der Umkehrung einer Regel bei B */
  reverse: boolean;
}

/** Alle Regeln, nach denen B in Richtung `dir` an A darf (eigene Regeln von A zuerst, dann Umkehrungen) */
export function relations(a: Named, dir: RuleDir, b: Named): Relation[] {
  const out: Relation[] = [];
  for (const r of a.rules ?? []) {
    if (r.dir === dir && ruleMatches(r, b)) out.push({ own: INSERT_NAME, at: r.port, gap: r.gap, reverse: false });
  }
  // Umkehrung: B hat eine Regel für A → A steht mit seinem Einfügepunkt an B, also B hinten an A
  if (dir === 'hinten') {
    for (const r of b.rules ?? []) {
      if (ruleMatches(r, a)) out.push({ own: r.port, at: INSERT_NAME, gap: r.gap, reverse: true });
    }
  }
  return out;
}

/**
 * Passende Regel, wenn B am Punkt `port` von A angesetzt wird:
 * eine, die genau diesen Punkt nennt, sonst die erste in dieser Richtung. null = nicht in den Regeln.
 */
export function relationAt(a: Named, port: Pick<Port, 'name' | 'dir'>, b: Named): (Relation & { preferred: boolean }) | null {
  const dir = portRuleDir(port);
  if (!dir) return null;
  const list = relations(a, dir, b);
  if (!list.length) return null;
  const exact = list.find((r) => r.at === port.name);
  return exact ? { ...exact, preferred: true } : { ...list[0], preferred: !list[0].at };
}

/** Umkehrungen für die Anzeige im Admin: Regeln anderer Maschinen, die diese Maschine betreffen */
export function reverseRules(self: Ident, all: Named[]): { from: Named; rule: Rule }[] {
  const out: { from: Named; rule: Rule }[] = [];
  for (const o of all) for (const r of o.rules ?? []) if (ruleMatches(r, self)) out.push({ from: o, rule: r });
  return out;
}

/** Eingabe bereinigen */
export function cleanRule(r: { dir: string; target: string; prefix?: string; kurz?: string; targets?: string[]; port?: string; gap: unknown }): Rule | null {
  if (!RULE_DIRS.some((d) => d.id === r.dir) || !r.target) return null;
  const gap = Number(String(r.gap ?? '').replace(',', '.'));
  const targets = [...new Set((r.targets ?? []).map((t) => t.trim()).filter(Boolean))];
  const prefix = r.prefix?.trim(), kurz = r.kurz?.trim();
  return {
    dir: r.dir as RuleDir,
    target: r.target,
    // nur eine Art der Auswahl speichern
    ...(targets.length ? { targets } : prefix ? { prefix } : kurz ? { kurz } : {}),
    port: (r.port ?? '').trim(),
    gap: Number.isFinite(gap) ? Math.round(gap * 10) / 10 + 0 : 0,
  };
}
