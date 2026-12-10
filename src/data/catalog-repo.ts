import { cleanColors, type NamedColor } from '@/domain/colors';
import {
  collection, deleteField as fsDeleteField, doc,
} from 'firebase/firestore';
import { deleteDoc, onSnapshot, runTransaction, setDoc, updateDoc, writeBatch, getDocs, getDoc } from './fs';
import {
  DEFAULT_CATEGORIES, DEFAULT_FIELDS, DEFAULT_LINE_FIELDS, formatAssetNr,
  type Asset, type AssetType, type Category, type FieldDef, type LineFieldDef, type Ngo, type NgoTemplate, type Part,
} from '@/domain/catalog';
import type { LineLayout } from '@/domain/line-layout';
import type { MachineGroup } from '@/domain/machine-groups';
import type { DrawSymbol } from '@/domain/draw-symbols';
import { migrateNgosToTypes } from '@/domain/ngo-migration';
import { cleanTypeGaps, type TypeGap } from '@/domain/type-gaps';
import { cleanCodeTemplates, withCodeParts, type CodePart, type CodeTemplate } from '@/domain/machine-code';
import { COLLECTIONS } from './collections';
import { getFirebase } from './firebase';

/** Alle Katalogdaten, live aus Firestore. */
export interface Catalog {
  categories: Category[];
  types: AssetType[];
  fields: FieldDef[];
  /** 0.084: Felder der Verkaufs-Infos */
  lineFields: LineFieldDef[];
  /** 0.085: Layout der Verkaufs-Infos, null = Standard */
  lineLayout: LineLayout | null;
  ngos: Ngo[];
  /** 0.090: NGO-Vorlagen mit eigenem Namen */
  ngoTemplates: NgoTemplate[];
  assets: Asset[];
  /** 0.113: Baustein-Bibliothek */
  parts: Part[];
  /** 0.251: Maschinengruppen (Schnell-Einfüger) */
  machineGroups: MachineGroup[];
  /** 0.265: Symbol-Bibliothek der Zeichnung */
  drawSymbols: DrawSymbol[];
  /** 0.392: Typ-Abstände (settings/typeGaps), z. B. VZO → DV 800 mm */
  typeGaps?: TypeGap[];
  /** Maschinencode: Code-Vorlagen (settings/codeTemplates) */
  codeTemplates?: CodeTemplate[];
}

type Key = Exclude<keyof Catalog, 'lineLayout' | 'typeGaps' | 'codeTemplates'>;
const SOURCES: [Key, string, string][] = [
  ['categories', COLLECTIONS.categories, 'code'],
  ['types', COLLECTIONS.assetTypes, 'id'],
  ['fields', COLLECTIONS.fieldDefs, 'key'],
  ['lineFields', COLLECTIONS.lineFields, 'key'],
  ['ngos', COLLECTIONS.ngos, 'id'],
  ['ngoTemplates', COLLECTIONS.ngoTemplates, 'id'],
  ['assets', COLLECTIONS.assets, 'id'],
  ['parts', COLLECTIONS.parts, 'id'],
  ['machineGroups', COLLECTIONS.machineGroups, 'id'],
  ['drawSymbols', COLLECTIONS.drawSymbols, 'id'],
];

/** Abonniert den ganzen Katalog; ruft cb bei jeder Änderung mit dem vollständigen Stand. */
export function watchCatalog(cb: (c: Catalog) => void, onError?: (e: Error) => void): () => void {
  const { db } = getFirebase();
  const state: Catalog = { categories: [], types: [], fields: [], lineFields: [], lineLayout: null, ngos: [], ngoTemplates: [], assets: [], parts: [], machineGroups: [], drawSymbols: [] };
  const loaded = new Set<Key | 'lineLayout' | 'typeGaps' | 'codeTemplates'>();
  const ready = () => { if (loaded.size === SOURCES.length + 3) cb(sorted(state)); };
  const unsubs = SOURCES.map(([key, name]) =>
    onSnapshot(collection(db, name), (snap) => {
      (state[key] as unknown[]) = snap.docs.map((d) => d.data());
      loaded.add(key);
      ready();
    }, (e) => onError?.(e)),
  );
  unsubs.push(watchLineLayout((l) => { state.lineLayout = l; loaded.add('lineLayout'); ready(); }, onError));
  // 0.392: Typ-Abstände; fehlt das Dokument (oder ist es nicht lesbar), gilt einfach keiner
  unsubs.push(onSnapshot(doc(db, COLLECTIONS.settings, 'typeGaps'),
    (snap) => { state.typeGaps = snap.exists() ? cleanTypeGaps((snap.data() as { list?: unknown }).list) : []; loaded.add('typeGaps'); ready(); },
    () => { state.typeGaps = []; loaded.add('typeGaps'); ready(); }));
  // Maschinencode: Code-Vorlagen; fehlt das Dokument, gibt es noch keine
  unsubs.push(onSnapshot(doc(db, COLLECTIONS.settings, 'codeTemplates'),
    (snap) => { state.codeTemplates = snap.exists() ? cleanCodeTemplates((snap.data() as { list?: unknown }).list) : []; loaded.add('codeTemplates'); ready(); },
    () => { state.codeTemplates = []; loaded.add('codeTemplates'); ready(); }));
  return () => unsubs.forEach((u) => u());
}

function sorted(c: Catalog): Catalog {
  return {
    categories: [...c.categories].sort((a, b) => a.sort - b.sort || a.code.localeCompare(b.code)),
    types: [...c.types].sort((a, b) => a.id.localeCompare(b.id)),
    fields: [...c.fields].sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label)),
    lineFields: sortLineFields(c.lineFields),
    lineLayout: c.lineLayout,
    typeGaps: c.typeGaps ?? [],
    codeTemplates: [...(c.codeTemplates ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'de')),
    ngos: [...c.ngos].sort((a, b) => a.name.localeCompare(b.name)),
    ngoTemplates: [...c.ngoTemplates].sort((a, b) => a.name.localeCompare(b.name, 'de')),
    // 0.440: Code-Regel gehört zum Asset (Asset.codeParts); alte gemeinsame Vorlagen gelten nur noch für Assets ohne eigene Regel
    assets: withCodeParts([...c.assets], c.codeTemplates).sort((a, b) => a.id.localeCompare(b.id)),
    machineGroups: [...c.machineGroups].sort((a, b) => a.name.localeCompare(b.name, 'de') || a.id.localeCompare(b.id)),
    drawSymbols: [...c.drawSymbols].sort((a, b) => (a.group ?? '').localeCompare(b.group ?? '', 'de') || a.name.localeCompare(b.name, 'de')),
    parts: [...c.parts].sort((a, b) => (a.group ?? '').localeCompare(b.group ?? '', 'de') || a.name.localeCompare(b.name, 'de')),
  };
}

const sortLineFields = (l: LineFieldDef[]) => [...l].sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label, 'de'));

/** 0.084: nur die Verkaufs-Felder abonnieren (Anlagenübersicht) */
export function watchLineFields(cb: (l: LineFieldDef[]) => void, onError?: (e: Error) => void): () => void {
  return onSnapshot(collection(getFirebase().db, COLLECTIONS.lineFields),
    (snap) => cb(sortLineFields(snap.docs.map((d) => d.data() as LineFieldDef))), (e) => onError?.(e));
}

const ref = (name: string, id: string) => doc(getFirebase().db, name, id);

/** 0.113 Bausteine */
export const savePart = (p: Part) => setDoc(ref(COLLECTIONS.parts, p.id), stripUndefined(p));
/** 0.251 Maschinengruppen */
export const saveMachineGroup = (g: MachineGroup) => setDoc(ref(COLLECTIONS.machineGroups, g.id), stripUndefined({ ...g, updatedAt: Date.now() }));
export const deleteMachineGroup = (id: string) => deleteDoc(ref(COLLECTIONS.machineGroups, id));
/** 0.265 Symbol-Bibliothek der Zeichnung */
export const saveDrawSymbol = (s: DrawSymbol) => setDoc(ref(COLLECTIONS.drawSymbols, s.id), stripUndefined({ ...s, updatedAt: Date.now() }));
export const deleteDrawSymbol = (id: string) => deleteDoc(ref(COLLECTIONS.drawSymbols, id));
export const deletePartDoc = (id: string) => deleteDoc(ref(COLLECTIONS.parts, id));
/** Einen Baustein einmal lesen (3D-Aufbau im Konfigurator); null = gibt es nicht (mehr) */
export async function getPart(id: string): Promise<Part | null> {
  const s = await getDoc(ref(COLLECTIONS.parts, id));
  return s.exists() ? (s.data() as Part) : null;
}
const stripUndefined = <T extends object>(o: T): T => JSON.parse(JSON.stringify(o)) as T;

export const saveCategory = (c: Category) => setDoc(ref(COLLECTIONS.categories, c.code), c);
export const deleteCategory = (code: string) => deleteDoc(ref(COLLECTIONS.categories, code));
export const saveType = (t: AssetType) => setDoc(ref(COLLECTIONS.assetTypes, t.id), t);
export const deleteType = (id: string) => deleteDoc(ref(COLLECTIONS.assetTypes, id));
/** Viele Schreibvorgänge in Paketen (Firestore erlaubt max. 500 je Paket). */
async function commitOps(ops: ((b: ReturnType<typeof writeBatch>) => void)[]): Promise<void> {
  const { db } = getFirebase();
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    ops.slice(i, i + 400).forEach((op) => op(batch));
    await batch.commit();
  }
}

/**
 * Kürzel einer Kategorie ändern (0.080): Kategorie, ihre Maschinenarten und alle Maschinen werden mitgezogen.
 * Die Nummern der Maschinen bleiben gleich.
 */
export async function renameCategory(oldCode: string, next: Category, c: Catalog): Promise<void> {
  const ops: ((b: ReturnType<typeof writeBatch>) => void)[] = [];
  ops.push((b) => b.set(ref(COLLECTIONS.categories, next.code), next));
  for (const t of c.types.filter((x) => x.category === oldCode)) {
    const nt: AssetType = { ...t, id: `${next.code}-${t.code}`, category: next.code };
    ops.push((b) => b.set(ref(COLLECTIONS.assetTypes, nt.id), nt));
    ops.push((b) => b.delete(ref(COLLECTIONS.assetTypes, t.id)));
  }
  const now = Date.now();
  for (const a of c.assets.filter((x) => x.category === oldCode)) {
    ops.push((b) => b.update(ref(COLLECTIONS.assets, a.id), { category: next.code, updatedAt: now }));
  }
  ops.push((b) => b.delete(ref(COLLECTIONS.categories, oldCode)));
  await commitOps(ops);
}

/** Kürzel einer Maschinenart ändern (0.080): alle Maschinen dieser Art werden mitgezogen. */
export async function renameType(old: AssetType, next: AssetType, c: Catalog): Promise<void> {
  const ops: ((b: ReturnType<typeof writeBatch>) => void)[] = [];
  ops.push((b) => b.set(ref(COLLECTIONS.assetTypes, next.id), next));
  const now = Date.now();
  for (const a of c.assets.filter((x) => x.category === old.category && x.type === old.code)) {
    ops.push((b) => b.update(ref(COLLECTIONS.assets, a.id), { type: next.code, updatedAt: now }));
  }
  if (old.id !== next.id) ops.push((b) => b.delete(ref(COLLECTIONS.assetTypes, old.id)));
  await commitOps(ops);
}
export const saveField = (f: FieldDef) => setDoc(ref(COLLECTIONS.fieldDefs, f.key), f);
export const deleteField = (key: string) => deleteDoc(ref(COLLECTIONS.fieldDefs, key));
/** 0.085: Layout der Verkaufs-Infos (null = Standard) */
export function watchLineLayout(cb: (l: LineLayout | null) => void, onError?: (e: Error) => void): () => void {
  return onSnapshot(doc(getFirebase().db, COLLECTIONS.settings, 'lineLayout'),
    (snap) => cb(snap.exists() ? (snap.data() as LineLayout) : null), (e) => onError?.(e));
}
/** 0.392: Typ-Abstände speichern (Admin) */
export const saveTypeGaps = (list: TypeGap[]) => setDoc(ref(COLLECTIONS.settings, 'typeGaps'), { list: cleanTypeGaps(list), updatedAt: Date.now() });
/** Maschinencode: alle Code-Vorlagen in einem Dokument (eine Schreibaktion, wenig Lesezugriffe) */
export const saveCodeTemplates = (list: CodeTemplate[]) => setDoc(ref(COLLECTIONS.settings, 'codeTemplates'), { list: stripUndefined(cleanCodeTemplates(list)), updatedAt: Date.now() });
export const saveLineLayout = (l: LineLayout) => setDoc(ref(COLLECTIONS.settings, 'lineLayout'), l);
/** 0.335 Standardfarben (Admin, mit Namen) – settings/colors { list }; null = noch nicht festgelegt */
export function watchColors(cb: (list: NamedColor[] | null) => void, onError?: (e: Error) => void): () => void {
  return onSnapshot(doc(getFirebase().db, COLLECTIONS.settings, 'colors'),
    (snap) => cb(snap.exists() ? cleanColors((snap.data() as { list?: unknown }).list) : null), (e) => onError?.(e));
}
export const saveColors = (list: NamedColor[]) => setDoc(ref(COLLECTIONS.settings, 'colors'), { list: cleanColors(list), updatedAt: Date.now() });
export const saveLineField = (f: LineFieldDef) => setDoc(ref(COLLECTIONS.lineFields, f.key), f);
export const deleteLineField = (key: string) => deleteDoc(ref(COLLECTIONS.lineFields, key));
/** 0.087: NGO-Vorlage einer Maschinenart speichern (nur dieses Feld) */
export const saveTypeNgos = (typeId: string, ngos: Ngo[]) =>
  updateDoc(ref(COLLECTIONS.assetTypes, typeId), { ngos: JSON.parse(JSON.stringify(ngos)) as Ngo[] });

/** 0.090: NGO-Vorlage (mit eigenem Namen) speichern / löschen */
export const saveNgoTemplate = (t: NgoTemplate) =>
  setDoc(ref(COLLECTIONS.ngoTemplates, t.id), JSON.parse(JSON.stringify(t)) as NgoTemplate);
export const deleteNgoTemplate = (id: string) => deleteDoc(ref(COLLECTIONS.ngoTemplates, id));

/**
 * 0.090: einmalig die Vorlagen je Maschinenart (0.087–0.089) in Vorlagen mit eigenem Namen umwandeln.
 * Name = Kürzel der Maschinenart; Maschinen dieser Art mit NGO bekommen die neue Vorlage zugeordnet.
 */
export async function migrateTypeTemplatesOnce(c: Catalog): Promise<boolean> {
  const { db } = getFirebase();
  const flag = doc(db, COLLECTIONS.counters, 'ngoTemplatesMigration');
  if ((await getDoc(flag)).exists()) return false;
  const ops: ((b: ReturnType<typeof writeBatch>) => void)[] = [];
  const now = Date.now();
  for (const t of c.types.filter((x) => x.ngos?.length)) {
    const tpl: NgoTemplate = { id: `tpl-${t.id}`, name: t.code, ngos: JSON.parse(JSON.stringify(t.ngos)) as Ngo[] };
    ops.push((b) => b.set(ref(COLLECTIONS.ngoTemplates, tpl.id), tpl));
    ops.push((b) => b.update(ref(COLLECTIONS.assetTypes, t.id), { ngos: [] }));
    for (const a of c.assets.filter((x) => `${x.category}-${x.type}` === t.id && !x.ngoTemplate && x.ngoIds?.length)) {
      ops.push((b) => b.update(ref(COLLECTIONS.assets, a.id), { ngoTemplate: tpl.id, updatedAt: now }));
    }
  }
  const n = ops.length;
  ops.push((b) => b.set(flag, { done: now, ops: n }));
  await commitOps(ops);
  return true;
}

/** Mehrere Maschinen auf einmal ändern (z. B. NGO-Vorlage übertragen), je Maschine frisch gelesen */
export async function patchAssets(ids: string[], patch: (a: Asset) => Asset): Promise<void> {
  for (let i = 0; i < ids.length; i += 20) await Promise.all(ids.slice(i, i + 20).map((id) => patchAsset(id, patch)));
}

/**
 * 0.087: einmalig die globale NGO-Liste auf NGO-Vorlagen je Maschinenart umstellen (nur Admin).
 * Die alte Collection ngos bleibt als Sicherung stehen. Ein Merker in counters verhindert ein zweites Mal.
 */
export async function migrateNgosOnce(c: Catalog): Promise<boolean> {
  const { db } = getFirebase();
  const flag = doc(db, COLLECTIONS.counters, 'ngoTypesMigration');
  if ((await getDoc(flag)).exists()) return false;
  const next = migrateNgosToTypes(c.types, c.assets, c.ngos);
  const ops: ((b: ReturnType<typeof writeBatch>) => void)[] = next
    .filter((t, i) => t !== c.types[i])
    .map((t) => (b) => b.update(ref(COLLECTIONS.assetTypes, t.id), { ngos: JSON.parse(JSON.stringify(t.ngos ?? [])) as Ngo[] }));
  const changed = ops.length;
  ops.push((b) => b.set(flag, { done: Date.now(), types: changed, globalNgos: c.ngos.length }));
  await commitOps(ops);
  return true;
}
/** 0.236: viele Assets auf einmal aktiv/inaktiv schalten (ändert nur dieses Feld) */
export async function setAssetsActive(ids: string[], active: boolean): Promise<void> {
  const now = Date.now();
  await commitOps(ids.map((id) => (b) => b.update(ref(COLLECTIONS.assets, id), { inactive: !active, updatedAt: now })));
}
// codeParts hängt nur im Speicher am Asset (Maschinencode, siehe domain/machine-code.ts) – nie mitspeichern
export const saveAsset = (a: Asset) => setDoc(ref(COLLECTIONS.assets, a.id), { ...a, updatedAt: Date.now() });
/** 0.440 Maschinencode „Übertragen…“: nur die Code-Regel eines anderen Assets ersetzen (sonst nichts anfassen) */
export const saveAssetCode = (id: string, parts: CodePart[]) => updateDoc(ref(COLLECTIONS.assets, id), { codeParts: JSON.parse(JSON.stringify(parts)) as CodePart[], updatedAt: Date.now() });
export const deleteAsset = (id: string) => deleteDoc(ref(COLLECTIONS.assets, id));

/** 0.239: ein Asset frisch aus der Datenbank lesen (null = gibt es nicht mehr) */
export async function getAsset(id: string): Promise<Asset | null> {
  const snap = await getDoc(ref(COLLECTIONS.assets, id));
  return snap.exists() ? (snap.data() as Asset) : null;
}

/** Asset frisch lesen, ändern und speichern (damit nichts aus einem älteren Stand überschrieben wird) */
export async function patchAsset(id: string, patch: (a: Asset) => Asset): Promise<void> {
  const snap = await getDoc(ref(COLLECTIONS.assets, id));
  if (!snap.exists()) return;
  await saveAsset(patch(snap.data() as Asset));
}

/**
 * Legt ein neues Asset mit der nächsten freien Nummer an (z. B. 00146).
 * Es gibt einen einzigen Zähler für alle Maschinen und Gruppen.
 * Der Zähler wird in einer Transaktion hochgezählt, damit keine Nummer doppelt vergeben wird.
 */
export async function createAsset(data: Omit<Asset, 'id' | 'createdAt' | 'updatedAt'>): Promise<Asset> {
  const { db } = getFirebase();
  const counterRef = doc(db, COLLECTIONS.counters, 'global');
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(counterRef);
    const next = (snap.exists() ? (snap.data().last as number) : 0) + 1;
    const now = Date.now();
    const asset: Asset = { ...data, id: formatAssetNr(next), createdAt: now, updatedAt: now };
    tx.set(counterRef, { last: next });
    tx.set(doc(db, COLLECTIONS.assets, asset.id), asset);
    return asset;
  });
}

/** Legt Standard-Kategorien und -Infofelder an, falls die Datenbank noch leer ist. */
export async function seedDefaultsIfEmpty(): Promise<boolean> {
  const { db } = getFirebase();
  const existing = await getDocs(collection(db, COLLECTIONS.categories));
  if (!existing.empty) return false;
  const batch = writeBatch(db);
  DEFAULT_CATEGORIES.forEach((c) => batch.set(doc(db, COLLECTIONS.categories, c.code), c));
  DEFAULT_FIELDS.forEach((f) => batch.set(doc(db, COLLECTIONS.fieldDefs, f.key), f));
  await batch.commit();
  return true;
}

/**
 * 0.084: TSM, TPM, TSE einmalig anlegen (nur Admin). Ein Merker in counters sorgt dafür,
 * dass gelöschte Felder nicht wiederkommen.
 */
export async function seedLineFieldsOnce(): Promise<void> {
  const { db } = getFirebase();
  const flag = doc(db, COLLECTIONS.counters, 'lineFieldsSeed');
  if ((await getDoc(flag)).exists()) return;
  const existing = await getDocs(collection(db, COLLECTIONS.lineFields));
  const have = new Set(existing.docs.map((d) => d.id));
  const batch = writeBatch(db);
  DEFAULT_LINE_FIELDS.filter((f) => !have.has(f.key)).forEach((f) => batch.set(doc(db, COLLECTIONS.lineFields, f.key), f));
  batch.set(flag, { done: Date.now() });
  await batch.commit();
}

/**
 * 0.088 (Basti 2026-11-11): alle NGO löschen, Neustart mit eigenen Vorlagen je Maschinenart.
 * Vorher wird alles als Sicherung zurückgegeben (der Admin lädt sie als Datei herunter).
 * Gelöscht: alte globale Liste, alle Vorlagen, alle Zuweisungen der Maschinen,
 * in den Anlagen die NGO-Kopien und gewählten Optionen.
 */
export async function purgeAllNgos(c: Catalog, saveBackup: (backup: unknown) => void): Promise<{ counts: { global: number; templates: number; types: number; assets: number; projects: number } }> {
  const { db } = getFirebase();
  const projSnap = await getDocs(collection(db, COLLECTIONS.projects));
  const projects = projSnap.docs.map((d) => d.data() as { id: string; items?: { uid: string; selections?: unknown; ngo?: unknown }[] });
  const types = c.types.filter((t) => t.ngos?.length);
  const assets = c.assets.filter((a) => a.ngoIds?.length || a.ngoChoices || a.ngoDefaults || a.ngoDefaultSets || a.ngoLocked?.length || a.ngoTemplate);
  const projs = projects.filter((p) => p.items?.some((it) => it.ngo || (it.selections && Object.keys(it.selections).length)));
  const backup = {
    at: new Date().toISOString(),
    globalNgos: c.ngos,
    typeNgos: types.map((t) => ({ id: t.id, ngos: t.ngos })),
    ngoTemplates: c.ngoTemplates,
    assets: assets.map((a) => ({ id: a.id, ngoTemplate: a.ngoTemplate ?? null, ngoIds: a.ngoIds, ngoChoices: a.ngoChoices ?? null, ngoDefaults: a.ngoDefaults ?? null, ngoDefaultSets: a.ngoDefaultSets ?? null, ngoLocked: a.ngoLocked ?? null })),
    projects: projs.map((p) => ({ id: p.id, items: (p.items ?? []).map((it) => ({ uid: it.uid, selections: it.selections ?? null, ngo: it.ngo ?? null })) })),
  };
  // Sicherung zuerst: als Datei beim Admin und zusätzlich in der Datenbank (settings/ngoBackup)
  saveBackup(backup);
  const json = JSON.stringify(backup);
  if (json.length < 900_000) await setDoc(ref(COLLECTIONS.settings, 'ngoBackup'), { at: backup.at, json });
  const ops: ((b: ReturnType<typeof writeBatch>) => void)[] = [];
  c.ngos.forEach((n) => ops.push((b) => b.delete(ref(COLLECTIONS.ngos, n.id))));
  c.ngoTemplates.forEach((t) => ops.push((b) => b.delete(ref(COLLECTIONS.ngoTemplates, t.id))));
  types.forEach((t) => ops.push((b) => b.update(ref(COLLECTIONS.assetTypes, t.id), { ngos: [] })));
  const now = Date.now();
  assets.forEach((a) => ops.push((b) => b.update(ref(COLLECTIONS.assets, a.id), { ngoIds: [], ngoChoices: fsDeleteField(), ngoDefaults: fsDeleteField(), ngoDefaultSets: fsDeleteField(), ngoLocked: fsDeleteField(), ngoTemplate: fsDeleteField(), updatedAt: now })));
  projs.forEach((p) => ops.push((b) => b.update(ref(COLLECTIONS.projects, p.id), {
    items: JSON.parse(JSON.stringify((p.items ?? []).map(({ ngo: _n, ...it }) => ({ ...it, selections: {} })))) as unknown[],
  })));
  await commitOps(ops);
  return { counts: { global: c.ngos.length, templates: c.ngoTemplates.length, types: types.length, assets: assets.length, projects: projs.length } };
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Reste des entfernten Baukastens (0.018–0.027): parametrische Assets und Vorlagen.
 * Nur noch zum einmaligen Aufräumen im Admin.
 */
let legacyIds: Promise<string[]> | null = null;
export async function legacyBaukasten(assets: Asset[]): Promise<{ assets: Asset[]; templateIds: string[] }> {
  // 0.141: nur einmal je Sitzung lesen (vorher bei jeder Katalog-Änderung)
  legacyIds ??= getDocs(collection(getFirebase().db, COLLECTIONS.legacyTemplates)).then((s) => s.docs.map((d) => d.id));
  legacyIds.catch(() => { legacyIds = null; });
  return { assets: assets.filter((a) => 'parametric' in a), templateIds: [...await legacyIds] };
}
export async function deleteLegacyTemplate(id: string): Promise<void> {
  await deleteDoc(ref(COLLECTIONS.legacyTemplates, id));
  legacyIds = legacyIds?.then((l) => l.filter((x) => x !== id)) ?? null;
}

/** 0.268 CSV-Import: Vorlagen und Assets frisch aus der Datenbank lesen (Prüfung auf Doppelte direkt vor dem Speichern) */
export async function getNgoTemplatesFresh(): Promise<NgoTemplate[]> {
  return (await getDocs(collection(getFirebase().db, COLLECTIONS.ngoTemplates))).docs.map((d) => d.data() as NgoTemplate);
}
export async function getAssetsFresh(): Promise<Asset[]> {
  return (await getDocs(collection(getFirebase().db, COLLECTIONS.assets))).docs.map((d) => d.data() as Asset);
}
/** 0.268 CSV-Import: bei vorhandenen Assets nur das Kurzzeichen nachtragen */
export async function setAssetKurz(list: { id: string; kurz: string }[]): Promise<void> {
  const now = Date.now();
  await commitOps(list.map((x) => (b) => b.update(ref(COLLECTIONS.assets, x.id), { kurz: x.kurz, updatedAt: now })));
}
