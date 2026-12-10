/**
 * 0.400 (Basti): Katalog-Stand je Anlage einfrieren.
 *
 * Eine Linie ändert sich nicht von selbst, wenn im Admin ein Asset geändert wird (neues 3D-Modell, andere
 * Anschlusspunkte, neuer Preis …). Beim Platzieren merkt sich die Anlage den Stand des Assets (`Project.frozen`,
 * je Asset-Id ein Stand für die ganze Linie). Gibt es im Katalog einen neueren Stand, zeigt der Konfigurator
 * „Katalog-Update“ – übernommen wird er nur, wenn man es aktiv anstößt („Neuen Stand übernehmen“).
 *
 * Ausnahme Preis: Beim Anlegen einer neuen Version der Anlage kommen die aktuellen Katalogpreise (refreshPrices).
 */
import type { Asset, Project } from './catalog';
import type { AssetGen } from './generators/types';
import { stableJson } from './project-merge';
import { normCodeParts } from './machine-code';

export type FrozenAssets = Record<string, Asset>;

/** Felder, die nichts am Stand ändern (Verwaltung im Katalog) */
const IGNORE = new Set<keyof Asset>(['updatedAt', 'createdAt', 'modelHistory', 'inactive', 'logX', 'logZ']);

/** Stand eines Assets zum Einfrieren (ohne frühere Modelle – die braucht die Anlage nicht) */
export function freezeAsset(a: Asset): Asset {
  const copy = JSON.parse(JSON.stringify(a)) as Asset;
  delete copy.modelHistory;
  return copy;
}

/** alle Asset-Ids, die eine Anlage braucht (Positionen + Bestandteile alter Maschinengruppen) */
export function usedAssetIds(items: Pick<Project['items'][number], 'assetId'>[], byId: Map<string, Asset>): Set<string> {
  const out = new Set<string>();
  const add = (id: string) => {
    if (out.has(id)) return;
    out.add(id);
    for (const c of byId.get(id)?.components ?? []) add(c.assetId);
  };
  for (const it of items) add(it.assetId);
  return out;
}

/**
 * Fehlende Stände einfrieren (neu platzierte Maschinen, ältere Anlagen) und nicht mehr gebrauchte entfernen.
 * Gibt `p` unverändert zurück, wenn nichts zu tun ist.
 */
export function withFrozen(p: Project, catalogAssets: Asset[]): Project {
  const raw = new Map(catalogAssets.map((a) => [a.id, a]));
  const frozen = p.frozen ?? {};
  // Bestandteile alter Gruppen: erst aus dem eingefrorenen Stand, sonst aus dem Katalog
  const look = new Map(raw);
  for (const [id, a] of Object.entries(frozen)) look.set(id, a);
  const used = usedAssetIds(p.items, look);
  const next: FrozenAssets = {};
  let changed = false;
  for (const id of used) {
    // Maschinencode: Stand von vor der Code-Vorlage bekommt die Vorlage beim ersten Mal dazu (vorher gab es keinen Code, der bleiben müsste)
    if (frozen[id] && !frozen[id].codeParts && raw.get(id)?.codeParts) { next[id] = { ...frozen[id], codeParts: raw.get(id)!.codeParts }; changed = true; }
    else if (frozen[id]) next[id] = frozen[id];
    else if (raw.has(id)) { next[id] = freezeAsset(raw.get(id)!); changed = true; }
  }
  for (const id of Object.keys(frozen)) if (!used.has(id)) changed = true;
  if (!changed) return p;
  return { ...p, frozen: next };
}

/**
 * Katalog, wie ihn diese Anlage sieht: eingefrorene Assets statt der aktuellen. Ein im Katalog gelöschtes Asset
 * bleibt so in der Anlage sichtbar (als inaktiv, wird nirgends mehr neu angeboten).
 */
export function frozenAssets(assets: Asset[], frozen: FrozenAssets | undefined): Asset[] {
  if (!frozen || !Object.keys(frozen).length) return assets;
  const seen = new Set<string>();
  const out = assets.map((a) => {
    const f = frozen[a.id];
    if (!f) return a;
    seen.add(a.id);
    // Maschinencode: eingefroren ohne Vorlage → aktuelle Vorlage (wird beim nächsten Speichern eingefroren, siehe withFrozen)
    return { ...f, inactive: a.inactive, modelHistory: a.modelHistory, ...(f.codeParts || !a.codeParts ? {} : { codeParts: a.codeParts }) };
  });
  for (const [id, f] of Object.entries(frozen)) if (!seen.has(id)) out.push({ ...f, inactive: true });
  return out;
}

const comparable = (a: Asset) => {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(a)) if (!IGNORE.has(k as keyof Asset)) o[k] = v;
  return stableJson(o);
};

/** Ist der Katalog-Stand anders als der eingefrorene? */
export const isOutdated = (frozen: Asset, current: Asset): boolean => comparable(withParts(frozen, current)) !== comparable(current);
/** Stand ohne Code-Vorlage zählt mit der aktuellen Vorlage (siehe withFrozen) – kein Katalog-Update nur dafür */
const withParts = (f: Asset, c: Asset): Asset => (f.codeParts ? { ...f, codeParts: normCodeParts(f.codeParts) } : !c.codeParts ? f : { ...f, codeParts: c.codeParts });

/** Was hat sich geändert – in Worten, für den Hinweis */
const GROUPS: [string, (keyof Asset)[]][] = [
  ['3D-Modell', ['model', 'dims']],
  ['Anschlusspunkte / Nullpunkt', ['ports', 'portInfo', 'noAutoPorts', 'insert', 'insertOffset', 'autoOffsets', 'origin']],
  ['Preis', ['price']],
  ['Parameter / Preisbausteine', ['gen']],
  ['Name / Kurzzeichen', ['name', 'kurz', 'wwSeite', 'category', 'type']],
  ['Optionen (NGO)', ['ngoIds', 'ngoTemplate', 'ngoChoices', 'ngoDefaults', 'ngoDefaultSets', 'ngoLocked']],
  ['Regeln', ['rules']],
  ['Bearbeitung (Animation)', ['process', 'conveyor']],
  ['Bestandteile', ['components']],
  ['Maschinencode', ['codeParts']],
];
export function changedParts(frozen: Asset, current: Asset): string[] {
  frozen = withParts(frozen, current);
  const f = frozen as unknown as Record<string, unknown>, c = current as unknown as Record<string, unknown>;
  const diff = (k: string) => stableJson(f[k]) !== stableJson(c[k]);
  const known = new Set<string>(GROUPS.flatMap(([, ks]) => ks as string[]));
  const out = GROUPS.filter(([, ks]) => ks.some((k) => diff(k))).map(([label]) => label);
  const keys = new Set([...Object.keys(f), ...Object.keys(c)]);
  if ([...keys].some((k) => !known.has(k) && !IGNORE.has(k as keyof Asset) && diff(k))) out.push('Infos / Datenblätter');
  return out;
}

/** Assets dieser Anlage, deren Katalog-Stand neuer ist (Reihenfolge wie in der Positionsliste) */
export function outdatedAssets(p: Project, catalogAssets: Asset[]): { id: string; frozen: Asset; current: Asset }[] {
  const raw = new Map(catalogAssets.map((a) => [a.id, a]));
  const out: { id: string; frozen: Asset; current: Asset }[] = [];
  const seen = new Set<string>();
  const ids = [...p.items.map((x) => x.assetId), ...Object.keys(p.frozen ?? {})];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const f = p.frozen?.[id], c = raw.get(id);
    if (f && c && isOutdated(f, c)) out.push({ id, frozen: f, current: c });
  }
  return out;
}

/** Neuen Katalog-Stand übernehmen (für die genannten Assets, samt Bestandteilen alter Gruppen) */
export function adoptCurrent(p: Project, ids: string[], catalogAssets: Asset[]): Project {
  const raw = new Map(catalogAssets.map((a) => [a.id, a]));
  const frozen: FrozenAssets = { ...(p.frozen ?? {}) };
  const todo = new Set<string>();
  const add = (id: string) => { if (todo.has(id)) return; todo.add(id); for (const c of raw.get(id)?.components ?? []) add(c.assetId); };
  ids.forEach(add);
  for (const id of todo) { const c = raw.get(id); if (c) frozen[id] = freezeAsset(c); }
  return withFrozen({ ...p, frozen }, catalogAssets);
}

const priceOf = (g: AssetGen | undefined) => (g ? { prices: g.prices, priceF: g.pa?.priceF } : null);
function withGenPrices(g: AssetGen, from: AssetGen | undefined): AssetGen {
  if (!from || from.family !== g.family) return g;
  const out: AssetGen = { ...g, prices: { ...(from.prices ?? {}) } };
  if (g.pa) out.pa = { ...g.pa, priceF: from.pa?.priceF };
  return out;
}

/**
 * Basti: neue Version einer Anlage → die aktuellen Katalogpreise ziehen (Grundpreis und Preisbausteine).
 * Form, Anschlusspunkte usw. bleiben eingefroren, bis man den neuen Stand aktiv übernimmt.
 */
export function refreshPrices(p: Project, catalogAssets: Asset[]): Project {
  const base = withFrozen(p, catalogAssets);
  const raw = new Map(catalogAssets.map((a) => [a.id, a]));
  const frozen: FrozenAssets = {};
  for (const [id, f] of Object.entries(base.frozen ?? {})) {
    const c = raw.get(id);
    if (!c) { frozen[id] = f; continue; }
    frozen[id] = { ...f, price: c.price, ...(f.gen ? { gen: withGenPrices(f.gen, c.gen) } : {}) };
  }
  const items = base.items.map((it) => {
    const c = raw.get(it.assetId);
    if (!it.gen || !c?.gen || stableJson(priceOf(it.gen.cfg)) === stableJson(priceOf(c.gen))) return it;
    return { ...it, gen: { ...it.gen, cfg: withGenPrices(it.gen.cfg, c.gen) } };
  });
  return { ...base, frozen, items };
}
