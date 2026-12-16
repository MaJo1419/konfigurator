/**
 * 0.400 (Basti): Katalog-Stand je Anlage einfrieren.
 *
 * Eine Linie ändert sich nicht von selbst, wenn im Admin ein Asset geändert wird (neues 3D-Modell, andere
 * Anschlusspunkte, neuer Preis …). Beim Platzieren merkt sich die Anlage den Stand des Assets (`Project.frozen`,
 * je Asset-Id ein Stand für die ganze Linie). Gibt es im Katalog einen neueren Stand, zeigt der Konfigurator
 * „Katalog-Update“ – übernommen wird er nur, wenn man es aktiv anstößt („Neuen Stand übernehmen“).
 *
 * Ausnahme Preis: Beim Anlegen einer neuen Version der Anlage kommen die aktuellen Katalogpreise (refreshPrices).
 *
 * 0.465 (Basti): ebenso die Bausteine der Bibliothek, die in den PA der Anlage stecken (`Project.frozenParts`).
 * Ein geänderter Baustein zählt als Katalog-Update jedes Assets, das ihn nutzt („Bausteine (3D)“).
 */
import { assetNgos, choiceKey, type Asset, type ItemNgo, type Ngo, type NgoSource, type Part, type Project } from './catalog';
import type { AssetGen } from './generators/types';
import { stableJson } from './project-merge';
import { normCodeParts } from './machine-code';

export type FrozenAssets = Record<string, Asset>;
export type FrozenParts = Record<string, Part>;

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
export function withFrozen(p: Project, catalogAssets: Asset[], catalogParts?: Part[]): Project {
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
  const q = changed ? { ...p, frozen: next } : p;
  return catalogParts ? withFrozenParts(q, catalogParts) : q;
}

/** Bausteine, die in einer PA-Beschreibung stecken (auch in selbst gebauten Bausteinen, höchstens 5 Ebenen) */
function partIdsOf(elements: { shape: string; part?: { id: string } }[] | undefined, look: Map<string, Part>, out: Set<string>, depth = 0): void {
  if (!elements || depth > 5) return;
  for (const e of elements) {
    const id = e.shape === 'baustein' ? e.part?.id : undefined;
    if (!id || out.has(id)) continue;
    out.add(id);
    partIdsOf(look.get(id)?.build?.def.elements, look, out, depth + 1);
  }
}
/** alle Bausteine, die ein Asset (samt Kopie seiner PA in den Positionen) braucht */
function assetPartIds(a: Asset | undefined, items: Project['items'], look: Map<string, Part>): Set<string> {
  const out = new Set<string>();
  if (!a) return out;
  partIdsOf(a.gen?.pa?.elements, look, out);
  for (const it of items) if (it.assetId === a.id) partIdsOf(it.gen?.cfg?.pa?.elements, look, out);
  return out;
}
/** Baustein-Look-up: eingefrorene Stände zuerst, sonst Katalog */
const partLook = (p: Project, catalogParts: Part[]) => {
  const look = new Map(catalogParts.map((x) => [x.id, x]));
  for (const [id, x] of Object.entries(p.frozenParts ?? {})) look.set(id, x);
  return look;
};

/** 0.465: fehlende Bausteine einfrieren, nicht mehr gebrauchte entfernen; unverändert = gleiches Objekt */
export function withFrozenParts(p: Project, catalogParts: Part[]): Project {
  const look = partLook(p, catalogParts);
  const raw = new Map(catalogParts.map((x) => [x.id, x]));
  const used = new Set<string>();
  for (const a of Object.values(p.frozen ?? {})) for (const id of assetPartIds(a, p.items, look)) used.add(id);
  const have = p.frozenParts ?? {};
  const next: FrozenParts = {};
  let changed = false;
  for (const id of used) {
    if (have[id]) next[id] = have[id];
    else if (raw.has(id)) { next[id] = JSON.parse(JSON.stringify(raw.get(id))) as Part; changed = true; }
  }
  for (const id of Object.keys(have)) if (!used.has(id)) changed = true;
  if (!changed) return p;
  const { frozenParts: _old, ...rest } = p;
  return Object.keys(next).length ? { ...rest, frozenParts: next } : rest;
}

/** Was an einem Baustein zählt (Verwaltung wie Zeitstempel nicht) */
const partComparable = (x: Part) => stableJson({ name: x.name, model: x.model, build: x.build });
/** Bausteine dieses Assets, die im Katalog einen neueren Stand haben */
function outdatedPartIds(p: Project, assetId: string, catalogParts: Part[]): string[] {
  const raw = new Map(catalogParts.map((x) => [x.id, x]));
  const f = p.frozen?.[assetId];
  if (!f || !p.frozenParts) return [];
  return [...assetPartIds(f, p.items, partLook(p, catalogParts))].filter((id) => {
    const a = p.frozenParts?.[id], c = raw.get(id);
    return !!a && !!c && partComparable(a) !== partComparable(c);
  });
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
export function outdatedAssets(p: Project, catalogAssets: Asset[], catalogParts?: Part[]): { id: string; frozen: Asset; current: Asset; parts?: string[] }[] {
  const raw = new Map(catalogAssets.map((a) => [a.id, a]));
  const out: { id: string; frozen: Asset; current: Asset; parts?: string[] }[] = [];
  const seen = new Set<string>();
  const ids = [...p.items.map((x) => x.assetId), ...Object.keys(p.frozen ?? {})];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const f = p.frozen?.[id], c = raw.get(id);
    const parts = catalogParts ? outdatedPartIds(p, id, catalogParts) : [];
    if (f && c && (isOutdated(f, c) || parts.length)) out.push({ id, frozen: f, current: c, ...(parts.length ? { parts } : {}) });
  }
  return out;
}

/** Neuen Katalog-Stand übernehmen (für die genannten Assets, samt Bestandteilen alter Gruppen) */
export function adoptCurrent(p: Project, ids: string[], catalogAssets: Asset[], catalogParts?: Part[]): Project {
  const raw = new Map(catalogAssets.map((a) => [a.id, a]));
  const frozen: FrozenAssets = { ...(p.frozen ?? {}) };
  const todo = new Set<string>();
  const add = (id: string) => { if (todo.has(id)) return; todo.add(id); for (const c of raw.get(id)?.components ?? []) add(c.assetId); };
  ids.forEach(add);
  for (const id of todo) { const c = raw.get(id); if (c) frozen[id] = freezeAsset(c); }
  // 0.465: Bausteine dieser Assets ebenfalls auf den Katalog-Stand (gilt für die ganze Anlage – je Baustein ein Stand)
  let q: Project = { ...p, frozen };
  if (catalogParts) {
    const look = new Map(catalogParts.map((x) => [x.id, x]));
    const fp: FrozenParts = { ...(p.frozenParts ?? {}) };
    for (const id of todo) for (const pid of assetPartIds(frozen[id], p.items, look)) { const c = look.get(pid); if (c) fp[pid] = JSON.parse(JSON.stringify(c)) as Part; }
    q = { ...q, frozenParts: fp };
  }
  if (q.reviewed) {
    const rv = { ...q.reviewed };
    for (const id of todo) delete rv[id];
    const { reviewed: _r, ...rest } = q;
    q = Object.keys(rv).length ? { ...rest, reviewed: rv } : (rest as Project);
  }
  return withFrozen(q, catalogAssets, catalogParts);
}

const priceOf = (g: AssetGen | undefined) => (g ? { prices: g.prices, priceF: g.pa?.priceF, go: (g.pa?.vars ?? []).filter((v) => v.toggle).map((v) => [v.id, v.price]) } : null);
function withGenPrices(g: AssetGen, from: AssetGen | undefined): AssetGen {
  if (!from || from.family !== g.family) return g;
  const out: AssetGen = { ...g, prices: { ...(from.prices ?? {}) } };
  if (g.pa) {
    // 0.465 (Basti): auch der Aufpreis der GO (Schalter) kommt neu – gleiche Variable, Preis aus dem Katalog
    const goPrice = new Map((from.pa?.vars ?? []).filter((v) => v.toggle).map((v) => [v.id, v.price]));
    const vars = g.pa.vars.map((v) => (v.toggle && goPrice.has(v.id) ? { ...v, price: goPrice.get(v.id) } : v));
    out.pa = { ...g.pa, vars, priceF: from.pa?.priceF };
  }
  return out;
}

/**
 * 0.465 (Basti): NGO-Kopie einer Position mit den Preisen von jetzt – gewählte Einträge, Texte und Haken bleiben,
 * nur Aufpreise und Preisformeln kommen aus dem Katalog (gleiche Überschrift / gleicher Eintrag).
 */
export function refreshNgoPrices(ngo: ItemNgo, current: Ngo[]): ItemNgo {
  const byId = new Map(current.map((n) => [n.id, n]));
  let changed = false;
  const ngos = ngo.ngos.map((n): Ngo => {
    const c = byId.get(n.id);
    if (!c || c.kind !== n.kind) return n;
    if (n.kind === 'choice' && c.kind === 'choice') {
      const cc = new Map(c.choices.map((x) => [choiceKey(x), x]));
      const choices = n.choices.map((x) => {
        const y = cc.get(choiceKey(x));
        if (!y || (y.surcharge === x.surcharge && (y.surchargeF ?? '') === (x.surchargeF ?? ''))) return x;
        changed = true;
        const { surchargeF: _f, ...rest } = x;
        return { ...rest, surcharge: y.surcharge, ...(y.surchargeF ? { surchargeF: y.surchargeF } : {}) };
      });
      return { ...n, choices };
    }
    if (n.kind === 'bool' && c.kind === 'bool') {
      if (c.surcharge === n.surcharge && (c.surchargeF ?? '') === (n.surchargeF ?? '')) return n;
      changed = true;
      const { surchargeF: _f, ...rest } = n;
      return { ...rest, surcharge: c.surcharge, ...(c.surchargeF ? { surchargeF: c.surchargeF } : {}) };
    }
    if (n.kind === 'number' && c.kind === 'number' && c.unitPrice !== n.unitPrice) { changed = true; return { ...n, unitPrice: c.unitPrice }; }
    return n;
  });
  return changed ? { ...ngo, ngos } : ngo;
}

/**
 * Basti: neue Version einer Anlage → die aktuellen Katalogpreise ziehen (Grundpreis und Preisbausteine).
 * Form, Anschlusspunkte usw. bleiben eingefroren, bis man den neuen Stand aktiv übernimmt.
 * 0.465 (Basti): alle Preise – auch GO-Aufpreise und die Preise der NGO je Position (`ngoSrc`). Alle Einstellungen
 * (gewählte Optionen, Variablen, Texte) bleiben wie in der Version davor.
 */
export function refreshPrices(p: Project, catalogAssets: Asset[], ngoSrc?: NgoSource): Project {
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
    let out = it;
    if (it.gen && c?.gen && stableJson(priceOf(it.gen.cfg)) !== stableJson(priceOf(c.gen))) out = { ...out, gen: { ...it.gen, cfg: withGenPrices(it.gen.cfg, c.gen) } };
    if (it.ngo && c && ngoSrc) {
      const ngo = refreshNgoPrices(it.ngo, assetNgos(c, ngoSrc));
      if (ngo !== it.ngo) out = { ...out, ngo };
    }
    return out;
  });
  return { ...base, frozen, items };
}


// ---------- 0.467 (Basti): Katalog-Änderungen als „geprüft“ markieren ----------
const sig = (v: unknown): string => {
  const t = stableJson(v);
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
  return `${t.length.toString(36)}${h.toString(36)}`;
};

export interface CatalogChange { label: string; sig: string; reviewed: boolean }

/**
 * Änderungen eines Katalog-Updates je Gruppe (wie changedParts) mit Kennung des AKTUELLEN Katalog-Stands.
 * „geprüft“ = die Kennung stimmt mit der gemerkten überein. Ändert sich eine Gruppe danach nochmal, passt die Kennung
 * nicht mehr → wieder neu; die übrigen Gruppen bleiben geprüft.
 */
export function catalogChanges(p: Project, u: { id: string; frozen: Asset; current: Asset; parts?: string[] }, catalogParts?: Part[]): CatalogChange[] {
  const frozen = withParts(u.frozen, u.current);
  const f = frozen as unknown as Record<string, unknown>, c = u.current as unknown as Record<string, unknown>;
  const diff = (k: string) => stableJson(f[k]) !== stableJson(c[k]);
  const known = new Set<string>(GROUPS.flatMap(([, ks]) => ks as string[]));
  const seen = p.reviewed?.[u.id] ?? {};
  const mk = (label: string, value: unknown): CatalogChange => { const s = sig(value); return { label, sig: s, reviewed: seen[label] === s }; };
  const out: CatalogChange[] = GROUPS.filter(([, ks]) => ks.some((k) => diff(k))).map(([label, ks]) => mk(label, ks.map((k) => c[k])));
  const keys = [...new Set([...Object.keys(f), ...Object.keys(c)])].filter((k) => !known.has(k) && !IGNORE.has(k as keyof Asset) && diff(k));
  if (keys.length) out.push(mk('Infos / Datenblätter', keys.map((k) => c[k])));
  if (u.parts?.length) {
    const look = new Map((catalogParts ?? []).map((x) => [x.id, x]));
    out.push(mk('Bausteine (3D)', u.parts.map((id) => { const x = look.get(id); return x ? partComparable(x) : id; })));
  }
  return out;
}

/** Alle jetzigen Änderungen dieser Assets als geprüft merken (bleiben als Update sichtbar, aber ohne Hervorhebung) */
export function markReviewed(p: Project, items: { id: string; changes: CatalogChange[] }[]): Project {
  const reviewed: Record<string, Record<string, string>> = { ...(p.reviewed ?? {}) };
  for (const it of items) reviewed[it.id] = Object.fromEntries(it.changes.map((c) => [c.label, c.sig]));
  return { ...p, reviewed };
}
