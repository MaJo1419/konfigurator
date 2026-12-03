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
 * - Automatisch per Name (0.043): Heißt ein eigener Anschlusspunkt (grün/lila) z. B. „VZO“, dann darf jede Maschine,
 *   in deren Namen „VZO“ als eigenes Wort steht, dort mit ihrem YE ansetzen – auch ohne Regel. Und umgekehrt:
 *   Hat die neue Maschine einen Punkt „VZO“, darf sie mit diesem Punkt an den YE einer VZO-Maschine.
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
type Named = Ident & { rules?: Rule[]; ports?: { name: string }[]; model?: { frames?: { name: string }[] } };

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
  /** passt automatisch über den Namen des Anschlusspunkts (z. B. „VZO“) */
  byName?: string;
  /** 0.392: aus einem Typ-Abstand, z. B. „VZO → DV“ */
  byType?: string;
}

// ---------- automatisch per Name (0.043) ----------

const WORD = 'A-Za-z0-9ÄÖÜäöüß';

/**
 * Suchwort eines Anschlusspunkts: Name ohne vorangestelltes „DOCK“ (Solid Edge), z. B. „DOCK_VZO“ → „VZO“.
 * null = taugt nicht (leer, nur Zahlen, Standardname „Punkt 3“).
 */
export function portKey(name: string): string | null {
  const k = name.replace(/^\s*dock(?![a-z])[\s_.\-]*/i, '').trim();
  if (!k || !/[A-Za-zÄÖÜäöüß]/.test(k) || /^punkt\s*\d+$/i.test(k) || k.toUpperCase() === INSERT_NAME) return null;
  return k;
}

/** Steht das Suchwort als eigenes Wort im Maschinennamen? (Groß/Klein egal; „VZO“ trifft „VZO 760“, nicht „VZO2“) */
export function nameHas(name: string, key: string): boolean {
  const q = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(^|[^${WORD}])${q}($|[^${WORD}])`, 'i').test(name);
}

/** Nur eigene Punkte (grün von Hand, lila aus Solid Edge) zählen – nicht die automatischen und nicht YE */
const ownPort = (p: { source?: string }) => p.source !== 'auto' && p.source !== 'ins';

/** Namen der eigenen Anschlusspunkte einer Maschine (von Hand + Solid Edge DOCK…) */
export function ownPortNames(b: Pick<Named, 'ports' | 'model'>): string[] {
  return [...(b.ports ?? []).map((p) => p.name), ...(b.model?.frames ?? []).map((f) => f.name).filter((n) => /^\s*dock/i.test(n))];
}

/** Passt B per Name an den Punkt `port` von A? */
export function nameRelation(a: Named, port: Pick<Port, 'name'> & Partial<Pick<Port, 'source'>>, b: Named): Relation | null {
  if (port.source === 'ins' || port.name === INSERT_NAME) {
    // umgekehrt: B hat einen Punkt, dessen Name im Namen von A steht → mit diesem Punkt an A's YE
    // der genaueste Treffer gewinnt („VZO 460-460“ vor „VZO“)
    const best = ownPortNames(b).map((n) => ({ n, k: portKey(n) })).filter((x): x is { n: string; k: string } => !!x.k && nameHas(a.name, x.k))
      .sort((x, y) => keyLen(y.k) - keyLen(x.k))[0];
    return best ? { own: best.n, at: INSERT_NAME, gap: 0, reverse: true, byName: best.k } : null;
  }
  if (!ownPort(port)) return null;
  const k = portKey(port.name);
  if (!k || !nameHas(b.name, k)) return null;
  // hat A einen genaueren Punkt für B (z. B. „VZO 460-460“ statt „VZO“), gehört B dorthin und nicht hierher
  const finer = ownPortNames(a).some((n) => { const o = portKey(n); return !!o && n !== port.name && keyLen(o) > keyLen(k) && nameHas(b.name, o); });
  return finer ? null : { own: INSERT_NAME, at: port.name, gap: 0, reverse: false, byName: k };
}

/** Wie genau ein Suchwort ist: Länge ohne Leerzeichen (ein längerer Treffer ist genauer) */
export const keyLen = (k: string) => k.replace(/\s+/g, '').length;

/** Alle Maschinen, deren Name zu diesem Anschlusspunkt passt (für die Anzeige im Admin) */
export function nameMatches<T extends Ident>(portName: string, all: T[], siblings: string[] = []): T[] {
  const k = portKey(portName);
  if (!k) return [];
  const finer = siblings.map(portKey).filter((o): o is string => !!o && keyLen(o) > keyLen(k));
  return all.filter((b) => nameHas(b.name, k) && !finer.some((o) => nameHas(b.name, o)));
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
 * 1. eine Regel, die genau diesen Punkt nennt (mit ihrem Abstand),
 * 2. sonst automatisch per Name (Punkt „VZO“ ↔ Maschine „VZO …“), Abstand 0,
 * 3. sonst die erste Regel in dieser Richtung. null = nicht erlaubt.
 */
export function relationAt(a: Named, port: Pick<Port, 'name' | 'dir'> & Partial<Pick<Port, 'source'>>, b: Named): (Relation & { preferred: boolean }) | null {
  const dir = portRuleDir(port);
  if (!dir) return null;
  const list = relations(a, dir, b);
  const exact = list.find((r) => r.at === port.name);
  if (exact) return { ...exact, preferred: true };
  const byName = nameRelation(a, port, b);
  if (byName) return { ...byName, preferred: true };
  if (!list.length) return null;
  return { ...list[0], preferred: !list[0].at };
}

/**
 * 0.122/0.123: Welche eigenen Punkte der neuen Maschine passen laut Regel/Name zum Zielpunkt?
 * `names` = Namen der eigenen Punkte (in Reihenfolge), Ergebnis = deren Nummern.
 *  - genau einer → wird ohne Nachfrage genommen
 *  - mehrere gleich gute (Gleichstand, z. B. zwei Punkte „VZO“) → Auswahl, diese hervorgehoben (0.122)
 *  - keiner (kein Namens-Treffer, keine Regel) → Auswahl mit YE als Favorit (0.123)
 */
export function ownMatches(host: Pick<Ident, 'name'>, rel: Pick<Relation, 'own' | 'reverse' | 'byName'> | null, names: string[]): number[] {
  if (!rel) return [];
  const idx = names.map((n, i) => ({ n, i }));
  if (rel.reverse && rel.byName) {
    const len = keyLen(rel.byName);
    return idx.filter(({ n }) => { const k = portKey(n); return !!k && keyLen(k) === len && nameHas(host.name, k); }).map((x) => x.i);
  }
  return idx.filter(({ n }) => n === rel.own).map((x) => x.i);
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
