import {
  db,
  collection, doc, Bytes,
} from './fs';
import { getDoc, getDocs, writeBatch } from './fs';
import { assetPdfs, type Asset, type PhotoRef, type SheetRef, type ClipRef, type Dims, type ModelFrame, type ModelRef, type Part, type PartBuild, type PdfRef, type Project } from '@/domain/catalog';
import { COLLECTIONS } from './collections';
import { deletePartDoc, patchAsset, saveAsset, savePart } from './catalog-repo';

/**
 * Dateiablage für 3D-Modelle – in Stücken < 1 MB in der Datenbank (große Teile ins Blob-Lager).
 *
 * Jede Datei wird mit gzip komprimiert und in Stücke < 1 MB zerlegt:
 *   modelFiles/{dateiId}              → Kopf: Typ, Größe, Anzahl Stücke
 *   modelFiles/{dateiId}/chunks/{n}   → Daten-Stück n
 * Die Datei-ID hat die Form <ASSET-ID>_<Version>_<Name>, z. B. FT-RG-0001_20261104T141500_modell.glb.
 * Der Kopf wird zuletzt geschrieben – ist er da, ist die Datei vollständig.
 */
const CHUNK = 900 * 1024;          // Firestore erlaubt max. 1 MiB je Dokument
const CHUNKS_PER_BATCH = 8;        // Firestore erlaubt ca. 10 MiB je Schreibvorgang
/** Höchstgröße je Datei nach dem Komprimieren */
export const MAX_FILE_BYTES = 15 * 1024 * 1024;

interface FileHead { mime: string; size: number; stored: number; chunks: number; gzip: boolean; createdAt: number }

const fileId = (assetId: string, version: string, name: string) => `${assetId}_${version}_${name}`;

async function gzip(b: Blob): Promise<Uint8Array> {
  return new Uint8Array(await new Response(b.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}
async function gunzip(parts: Uint8Array[], mime: string): Promise<Blob> {
  return new Response(new Blob(parts as BlobPart[]).stream().pipeThrough(new DecompressionStream('gzip'))).blob()
    .then((b) => new Blob([b], { type: mime }));
}

/** Speichert eine Datei komprimiert in Stücken. */
export async function putFile(id: string, blob: Blob | Uint8Array, mime: string, size = blob instanceof Blob ? blob.size : blob.byteLength, col: string = COLLECTIONS.modelFiles): Promise<number> {
  const data = blob instanceof Blob ? await gzip(blob) : blob;
  if (data.byteLength > MAX_FILE_BYTES) {
    throw new Error(`Die Datei ist auch komprimiert zu groß (${(data.byteLength / 1e6).toFixed(1).replace('.', ',')} MB, erlaubt sind ${MAX_FILE_BYTES / 1024 / 1024} MB). Bitte das Modell vereinfachen.`);
  }
  const n = Math.max(1, Math.ceil(data.byteLength / CHUNK));
  const head = doc(db, col, id);
  for (let i = 0; i < n; i += CHUNKS_PER_BATCH) {
    const batch = writeBatch(db);
    for (let j = i; j < Math.min(n, i + CHUNKS_PER_BATCH); j++) {
      batch.set(doc(head, 'chunks', String(j).padStart(4, '0')), { data: Bytes.fromUint8Array(data.subarray(j * CHUNK, (j + 1) * CHUNK)) });
    }
    await batch.commit();
  }
  const h: FileHead = { mime, size, stored: data.byteLength, chunks: n, gzip: true, createdAt: Date.now() };
  const batch = writeBatch(db);
  batch.set(head, h);
  await batch.commit();
  if (col === COLLECTIONS.modelFiles) headCache?.set(id, data.byteLength);
  return data.byteLength;
}

/** Liest eine gespeicherte Datei wieder ein. */
export async function getFile(id: string, col: string = COLLECTIONS.modelFiles): Promise<Blob> {
  const cached = await cacheGet(id);
  if (cached) return cached;
  const blob = await getFileFromDb(id, col);
  void cachePut(id, blob);
  return blob;
}

/**
 * 0.141: Dateien ändern sich nie (neue Version = neue Datei-ID). Darum werden sie im Browser
 * (Cache Storage) gemerkt und nur beim ersten Mal aus Firestore gelesen. Spart sehr viele Lesevorgänge
 * (Gratis-Tarif: 50.000 je Tag).
 */
const FILE_CACHE = 'konfigurator-modelfiles-v1';
const cacheKey = (id: string) => `/__modelfile/${encodeURIComponent(id)}`;
async function openCache(): Promise<Cache | null> {
  try { return typeof caches === 'undefined' ? null : await caches.open(FILE_CACHE); } catch { return null; }
}
async function cacheGet(id: string): Promise<Blob | null> {
  try {
    const r = await (await openCache())?.match(cacheKey(id));
    return r ? await r.blob() : null;
  } catch { return null; }
}
async function cachePut(id: string, b: Blob): Promise<void> {
  try { await (await openCache())?.put(cacheKey(id), new Response(b, { headers: { 'Content-Type': b.type || 'application/octet-stream' } })); } catch { /* egal */ }
}
async function cacheDelete(id: string): Promise<void> {
  try { await (await openCache())?.delete(cacheKey(id)); } catch { /* egal */ }
}

async function getFileFromDb(id: string, col: string): Promise<Blob> {
  const head = doc(db, col, id);
  const h = (await getDoc(head)).data() as FileHead | undefined;
  if (!h) throw new Error('Datei nicht gefunden');
  const snap = await getDocs(collection(head, 'chunks'));
  const parts = snap.docs.sort((a, b) => a.id.localeCompare(b.id)).slice(0, h.chunks)
    .map((d) => (d.get('data') as Bytes).toUint8Array());
  if (parts.length !== h.chunks) throw new Error('Datei ist unvollständig');
  return h.gzip ? gunzip(parts, h.mime) : new Blob(parts as BlobPart[], { type: h.mime });
}

const urlCache = new Map<string, Promise<string>>();

/** Lokale Adresse (blob:) einer gespeicherten Datei, z. B. für den 3D-Lader (zwischengespeichert). */
export function fileUrl(id: string, col: string = COLLECTIONS.modelFiles): Promise<string> {
  if (!urlCache.has(id)) {
    const p = getFile(id, col).then((b) => URL.createObjectURL(b));
    p.catch(() => urlCache.delete(id));
    urlCache.set(id, p);
  }
  return urlCache.get(id)!;
}

/**
 * Lädt ein neues Modell als neue Version hoch und setzt es beim Asset als aktuell.
 * Das bisherige Modell bleibt gespeichert und wandert in modelHistory.
 */
export async function uploadModel(asset: Asset, files: {
  glb: Blob; preview: Blob; step?: File; fileName: string; measured: Dims; frames?: ModelFrame[]; triangles?: number; ratio?: number;
  /** 0.390: Nullpunkt gleich mitspeichern (z. B. auf „ksy-fliencky“ gesetzt) */
  origin?: Asset['origin'];
  /** 0.422: Einstellungen des Hüllmodell-Werkzeugs gleich mitspeichern */
  hull?: Asset['hull'];
}): Promise<Asset> {
  if (!files.measured.laenge && !files.measured.breite && !files.measured.hoehe) {
    throw new Error('Das Modell ist leer (Maße 0 × 0 × 0) und wurde nicht gespeichert.');
  }
  const version = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, ''); // z. B. 20261104T141500
  const glbPath = fileId(asset.id, version, 'modell.glb');
  const previewPath = fileId(asset.id, version, 'vorschau.jpg');
  // STEP-Original nur, wenn es komprimiert unter die Grenze passt – sonst nur das GLB
  const stepZip = files.step ? await gzip(files.step) : undefined;
  const stepFits = !!stepZip && stepZip.byteLength <= MAX_FILE_BYTES;
  const stepPath = stepFits ? fileId(asset.id, version, 'original.step') : undefined;

  const stored = await putFile(glbPath, files.glb, 'model/gltf-binary');
  await putFile(previewPath, files.preview, files.preview.type || 'image/jpeg');
  if (stepFits && stepPath && files.step) await putFile(stepPath, stepZip!, 'application/step', files.step.size);

  const model: ModelRef = {
    version, glbPath, previewPath, stepPath, fileName: files.fileName,
    sizeBytes: files.glb.size, storedBytes: stored, uploadedAt: Date.now(), measured: files.measured, frames: files.frames, zeroKs: true,
    stepSkippedBytes: files.step && !stepFits ? files.step.size : undefined,
    triangles: files.triangles, simplified: files.ratio !== undefined && files.ratio < 1 ? files.ratio : undefined,
  };
  const history = asset.model ? [asset.model, ...(asset.modelHistory ?? [])] : asset.modelHistory ?? [];
  const updated: Asset = { ...asset, model, modelHistory: history, dims: asset.dims ?? files.measured, ...(files.origin ? { origin: files.origin } : {}), ...(files.hull ? { hull: files.hull } : {}) };
  await saveAsset(updated);
  return updated;
}

/**
 * 0.113: Modell eines Bausteins hochladen. Ersetzt das bisherige (dessen Dateien werden gelöscht –
 * alle PA mit diesem Baustein zeigen danach das neue Modell).
 */
export async function uploadPartModel(part: Part, files: { glb: Blob; preview: Blob; fileName: string; measured: Dims; triangles?: number; ratio?: number }): Promise<Part> {
  if (!files.measured.laenge && !files.measured.breite && !files.measured.hoehe) {
    throw new Error('Das Modell ist leer (Maße 0 × 0 × 0) und wurde nicht gespeichert.');
  }
  const version = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  const glbPath = fileId(part.id, version, 'modell.glb');
  const previewPath = fileId(part.id, version, 'vorschau.jpg');
  const stored = await putFile(glbPath, files.glb, 'model/gltf-binary');
  await putFile(previewPath, files.preview, files.preview.type || 'image/jpeg');
  const model: ModelRef = {
    version, glbPath, previewPath, fileName: files.fileName, sizeBytes: files.glb.size, storedBytes: stored, uploadedAt: Date.now(),
    measured: files.measured, triangles: files.triangles, simplified: files.ratio !== undefined && files.ratio < 1 ? files.ratio : undefined,
  };
  const old = part.model;
  const updated: Part = { ...part, model, updatedAt: Date.now() };
  await savePart(updated);
  // 0.465: Dateien, die eine Anlage eingefroren hat (Project.frozenParts), bleiben liegen
  if (old) { const keep = await filesInProjects(); for (const f of filesOf(old)) if (!keep.has(f)) await deleteFile(f).catch(() => {}); }
  return updated;
}

/**
 * 0.114: selbst gebauten Baustein speichern (Elemente + Vorschaubild). Ein vorher hochgeladenes Modell
 * und das alte Vorschaubild werden gelöscht.
 */
export async function savePartBuild(part: Part, build: { def: PartBuild['def']; measured: Dims; preview: Blob | null }): Promise<Part> {
  const version = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  let previewPath = part.build?.previewPath;
  if (build.preview) {
    previewPath = fileId(part.id, version, 'vorschau.png');
    await putFile(previewPath, build.preview, build.preview.type || 'image/png');
  }
  const oldModel = part.model;
  const oldPreview = part.build?.previewPath;
  const updated: Part = { ...part, build: { def: build.def, measured: build.measured, ...(previewPath ? { previewPath } : {}) }, updatedAt: Date.now() };
  delete updated.model;
  await savePart(updated);
  const keep = oldModel || oldPreview ? await filesInProjects() : new Set<string>();
  if (oldModel) for (const f of filesOf(oldModel)) if (!keep.has(f)) await deleteFile(f).catch(() => {});
  if (oldPreview && oldPreview !== previewPath && !keep.has(oldPreview)) await deleteFile(oldPreview).catch(() => {});
  return updated;
}

/** 0.113: Baustein samt Modell-Dateien löschen */
export async function deletePart(part: Part): Promise<void> {
  const keep = await filesInProjects();
  if (part.model) for (const f of filesOf(part.model)) if (!keep.has(f)) await deleteFile(f).catch(() => {});
  if (part.build?.previewPath && !keep.has(part.build.previewPath)) await deleteFile(part.build.previewPath).catch(() => {});
  await deletePartDoc(part.id);
}

/** Eine frühere Version wieder zur aktuellen machen (die aktuelle wandert in die Historie). */
export async function restoreModel(asset: Asset, version: string): Promise<Asset> {
  const old = asset.modelHistory?.find((m) => m.version === version);
  if (!old) return asset;
  const rest = (asset.modelHistory ?? []).filter((m) => m.version !== version);
  const updated: Asset = { ...asset, model: old, modelHistory: asset.model ? [asset.model, ...rest] : rest };
  await saveAsset(updated);
  return updated;
}

/** Modell vom Asset lösen (Dateien bleiben als Version erhalten). */
export async function removeModel(asset: Asset): Promise<Asset> {
  if (!asset.model) return asset;
  const updated: Asset = { ...asset, modelHistory: [asset.model, ...(asset.modelHistory ?? [])] };
  delete updated.model;
  await saveAsset(updated);
  return updated;
}

/** Alle Dateien eines Modell-Standes (GLB, Vorschau, STEP) */
const filesOf = (m: ModelRef) => [m.glbPath, m.previewPath, m.stepPath].filter((x): x is string => !!x);

/** Eine gespeicherte Datei samt aller Stücke löschen. */
export async function deleteFile(id: string, col: string = COLLECTIONS.modelFiles): Promise<void> {
  const head = doc(db, col, id);
  const chunks = await getDocs(collection(head, 'chunks'));
  const refs = [...chunks.docs.map((d) => d.ref), head];
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db);
    refs.slice(i, i + 400).forEach((r) => batch.delete(r));
    await batch.commit();
  }
  headCache?.delete(id);
  await cacheDelete(id);
  const url = urlCache.get(id);
  urlCache.delete(id);
  url?.then((u) => URL.revokeObjectURL(u)).catch(() => {});
}

/** Alle Modell-Dateien, auf die diese Assets zeigen (aktuelles Modell und Versionen) */
export const modelFilesOf = (assets: Asset[]): Set<string> =>
  new Set(assets.flatMap((a) => [...[a.model, ...(a.modelHistory ?? [])].filter((m): m is ModelRef => !!m).flatMap(filesOf),
    ...assetPdfs(a).map((p) => p.path), ...(a.photo ? [a.photo.path] : []),
    ...(a.sheets ?? []).map((x) => x.path), ...(a.clips ?? []).flatMap((x) => (x.path ? [x.path] : []))]));

/** 0.271: Höchstgröße eines Planungs-PDFs (Speicher sparen – Gratis-Tarif 1 GB gesamt) */
export const MAX_PDF_BYTES = 10 * 1024 * 1024;

/**
 * 0.271 (Basti): PDF mit Planungs-Infos zum Asset hochladen. Liegt wie die 3D-Modelle kostenlos
 * in der Datenbank (modelFiles, nur Admin schreibt, alle lesen).
 * 0.272: mehrere PDFs je Asset – das neue kommt hinten an die Liste (Asset frisch gelesen, damit nichts überschrieben wird).
 */
export async function uploadPlanPdf(asset: Asset, file: File): Promise<PdfRef[]> {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!isPdf) throw new Error(`„${file.name}“ ist keine PDF-Datei.`);
  if (file.size > MAX_PDF_BYTES) {
    throw new Error(`„${file.name}“ ist zu groß (${(file.size / 1e6).toFixed(1).replace('.', ',')} MB, erlaubt sind ${MAX_PDF_BYTES / 1024 / 1024} MB). Tipp: In Acrobat „Datei → Als anderes speichern → Reduzierte PDF“.`);
  }
  const version = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  const path = fileId(asset.id, `${version}${Math.random().toString(36).slice(2, 6)}`, 'planung.pdf');
  const stored = await putFile(path, file, 'application/pdf');
  const pdf: PdfRef = { path, fileName: file.name, sizeBytes: file.size, storedBytes: stored, uploadedAt: Date.now() };
  let list: PdfRef[] = [];
  await patchAsset(asset.id, (a) => { list = [...assetPdfs(a), pdf]; return withPdfs(a, list); });
  return list;
}

/** 0.272: ein Planungs-PDF entfernen (Datei wird gelöscht, außer eine Kopie des Assets nutzt sie noch) */
export async function removePlanPdf(asset: Asset, path: string): Promise<PdfRef[]> {
  let list: PdfRef[] = [];
  await patchAsset(asset.id, (a) => { list = assetPdfs(a).filter((p) => p.path !== path); return withPdfs(a, list); });
  await dropPdfFile(asset.id, path);
  return list;
}

/** 0.272: Reihenfolge der PDFs ändern (nur die Liste, Dateien bleiben) */
export async function orderPlanPdfs(asset: Asset, paths: string[]): Promise<PdfRef[]> {
  let list: PdfRef[] = [];
  await patchAsset(asset.id, (a) => {
    const all = assetPdfs(a);
    list = [...paths.map((p) => all.find((x) => x.path === p)).filter((x): x is PdfRef => !!x), ...all.filter((x) => !paths.includes(x.path))];
    return withPdfs(a, list);
  });
  return list;
}

function withPdfs(a: Asset, list: PdfRef[]): Asset {
  const u: Asset = { ...a, planPdfs: list };
  delete u.planPdf;
  if (!list.length) delete u.planPdfs;
  return u;
}

async function dropPdfFile(assetId: string, path: string): Promise<void> {
  const keep = await filesUsedByOthers([assetId]);
  if (!keep.has(path)) await deleteFile(path).catch(() => {});
}

/**
 * 0.239: Seit „Asset kopieren“ können sich mehrere Assets dieselben Modell-Dateien teilen (die Kopie
 * zeigt auf die Dateien des Originals, es wird nichts doppelt gespeichert). Darum vor dem Löschen
 * frisch nachsehen, welche Dateien andere Assets noch brauchen – die bleiben liegen.
 */
export async function filesUsedByOthers(exceptIds: string[]): Promise<Set<string>> {
  const snap = await getDocs(collection(db, COLLECTIONS.assets));
  const own = modelFilesOf(snap.docs.map((d) => d.data() as Asset).filter((a) => !exceptIds.includes(a.id)));
  return new Set([...own, ...(await filesInProjects())]);
}

/**
 * 0.400 (Basti): Anlagen frieren den Katalog-Stand ihrer Maschinen ein (Project.frozen) – deren Modell-Dateien
 * (auch frühere Versionen oder von gelöschten Assets) bleiben liegen, damit die Linie unverändert bleibt.
 */
export async function filesInProjects(): Promise<Set<string>> {
  const snap = await getDocs(collection(db, COLLECTIONS.projects));
  // 0.466: auch Rücksicherungen (Speicherstände beim Schließen) – deren Modelle müssen beim Zurückholen noch da sein
  const bk = await getDocs(collection(db, COLLECTIONS.projectBackups)).catch(() => null);
  const ps = [...snap.docs.map((d) => d.data() as Project), ...(bk?.docs ?? []).map((d) => (d.data() as { data: Project }).data).filter(Boolean)];
  const out = modelFilesOf(ps.flatMap((p) => Object.values(p.frozen ?? {})));
  // 0.465: eingefrorene Bausteine (Modell + Vorschau)
  for (const p of ps) for (const x of Object.values(p.frozenParts ?? {})) {
    if (x.model) for (const f of filesOf(x.model)) out.add(f);
    if (x.build?.previewPath) out.add(x.build.previewPath);
  }
  return out;
}

/** Eine frühere Version endgültig löschen (Dateien und Eintrag; von anderen Assets genutzte Dateien bleiben). */
export async function deleteModelVersion(asset: Asset, version: string): Promise<Asset> {
  const old = asset.modelHistory?.find((m) => m.version === version);
  if (!old) return asset;
  const updated: Asset = { ...asset, modelHistory: (asset.modelHistory ?? []).filter((m) => m.version !== version) };
  const keep = new Set([...(await filesUsedByOthers([asset.id])), ...modelFilesOf([updated])]);
  for (const f of filesOf(old)) if (!keep.has(f)) await deleteFile(f);
  await saveAsset(updated);
  return updated;
}

/**
 * Alle Modell-Dateien eines Assets löschen (beim Löschen des Assets).
 * 0.239: Dateien, die ein anderes Asset noch nutzt (Kopie), bleiben. `keep` beim Löschen mehrerer auf
 * einmal einmal vorher ermitteln (filesUsedByOthers mit allen zu löschenden), sonst wird hier nachgesehen.
 */
export async function deleteAllModelFiles(asset: Asset, keep?: Set<string>): Promise<void> {
  keep ??= await filesUsedByOthers([asset.id]);
  for (const f of modelFilesOf([asset])) if (!keep.has(f)) await deleteFile(f);
}

/**
 * 0.141: Köpfe aller Dateien (ID → belegte Bytes) nur einmal je Sitzung lesen; Hochladen/Löschen
 * halten die Liste aktuell. Vorher wurden bei jeder Katalog-Änderung alle Köpfe neu gelesen.
 */
let headCache: Map<string, number> | null = null;
let headLoad: Promise<Map<string, number>> | null = null;
function loadHeads(): Promise<Map<string, number>> {
  if (headCache) return Promise.resolve(headCache);
  headLoad ??= getDocs(collection(db, COLLECTIONS.modelFiles)).then((snap) => {
    headCache = new Map(snap.docs.map((d) => [d.id, (d.get('stored') as number | undefined) ?? 0]));
    return headCache;
  }).finally(() => { headLoad = null; });
  return headLoad;
}

/** Speicherbelegung der 3D-Modelle und nicht mehr verwendete Dateien. */
export async function modelStorageUsage(assets: Asset[], parts: Part[] = []): Promise<{ used: number; unused: string[]; unusedBytes: number }> {
  const heads = await loadHeads();
  // 0.113: Modelle der Bausteine zählen als benutzt
  const referenced = new Set([...modelFilesOf(assets), ...(await filesInProjects()),
    ...parts.flatMap((p) => [...(p.model ? filesOf(p.model) : []), ...(p.build?.previewPath ? [p.build.previewPath] : [])])]);
  let used = 0;
  let unusedBytes = 0;
  const unused: string[] = [];
  for (const [id, stored] of heads) {
    used += stored;
    // 0.404: Dateien des Angebots-Layouts (Briefpapier, Logo, Bilder) gehören keinem Asset, sind aber in Gebrauch
    if (!referenced.has(id) && !id.startsWith(OFFER_FILE_PREFIX)) { unused.push(id); unusedBytes += stored; }
  }
  return { used, unused, unusedBytes };
}

/** 0.404: Datei-Ids des Angebots-Layouts beginnen so (werden beim Aufräumen nie als „nicht verwendet“ gelöscht) */
export const OFFER_FILE_PREFIX = 'offer_';

/** Kostenloser Firestore-Speicher (Spark-Tarif) */
export const FREE_BYTES = 1024 ** 3;

/**
 * 0.293 (Basti): Bild fürs Angebot (Prospekt) je Asset. Das Bild kommt schon verkleinert (JPEG, ca. 1200 px)
 * und liegt wie die Modelle kostenlos in Firestore (modelFiles). Ein vorheriges Bild wird ersetzt.
 */
export async function uploadAssetPhoto(asset: Asset, jpeg: Blob, fileName: string): Promise<PhotoRef> {
  const version = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  const path = fileId(asset.id, `${version}${Math.random().toString(36).slice(2, 6)}`, 'angebot.jpg');
  await putFile(path, jpeg, 'image/jpeg');
  const photo: PhotoRef = { path, fileName, sizeBytes: jpeg.size, uploadedAt: Date.now() };
  let old: PhotoRef | undefined;
  await patchAsset(asset.id, (a) => { old = a.photo; return { ...a, photo }; });
  if (old && old.path !== path) await dropAssetFile(asset.id, old.path);
  return photo;
}

/** 0.293: Bild fürs Angebot vom Asset entfernen (Datei wird gelöscht, außer eine Kopie des Assets nutzt sie noch) */
export async function removeAssetPhoto(asset: Asset): Promise<void> {
  let old: PhotoRef | undefined;
  await patchAsset(asset.id, (a) => { old = a.photo; const u = { ...a }; delete u.photo; return u; });
  if (old) await dropAssetFile(asset.id, old.path);
}

async function dropAssetFile(assetId: string, path: string): Promise<void> {
  const keep = await filesUsedByOthers([assetId]);
  if (!keep.has(path)) await deleteFile(path).catch(() => {});
}

/** 0.293: Bild fürs Angebot einer Anlage (Zaun-Position) – liegt bei den Anlagen-Dateien (backdropFiles, Zugang darf schreiben) */
export async function uploadProjectPhoto(projectId: string, jpeg: Blob, fileName: string): Promise<PhotoRef> {
  const version = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  const path = `${projectId}_${version}${Math.random().toString(36).slice(2, 6)}_angebot.jpg`;
  await putFile(path, jpeg, 'image/jpeg', jpeg.size, COLLECTIONS.backdropFiles);
  return { path, fileName, sizeBytes: jpeg.size, uploadedAt: Date.now() };
}
export const projectPhotoUrl = (p: PhotoRef) => fileUrl(p.path, COLLECTIONS.backdropFiles);
export const deleteProjectPhoto = (p: PhotoRef) => deleteFile(p.path, COLLECTIONS.backdropFiles).catch(() => {});
/** 0.293: beim Kopieren einer Anlage eigenes Bild mitkopieren (jede Anlage hat ihre eigene Datei) */
export async function copyProjectPhoto(p: PhotoRef, projectId: string): Promise<PhotoRef | null> {
  try { return { ...(await uploadProjectPhoto(projectId, await getFile(p.path, COLLECTIONS.backdropFiles), p.fileName)), uploadedAt: p.uploadedAt }; } catch { return null; }
}

// ---------- 0.304 (Basti): Produktdatenblatt + Animations-Clip je Asset (ⓘ-Bubble im Konfigurator) ----------

/** Höchstgröße je Datenblatt (PDF oder Bild) */
export const MAX_SHEET_BYTES = 10 * 1024 * 1024;
/** Höchstgröße je Video – Videos lassen sich kaum komprimieren, darum knapp unter der Dateigrenze (Gratis-Speicher 1 GB gesamt) */
export const MAX_CLIP_BYTES = 14 * 1024 * 1024;
const SHEET_TYPES: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const CLIP_TYPES: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' };
const extOf = (n: string) => (/\.([a-z0-9]+)$/i.exec(n)?.[1] ?? '').toLowerCase();
const mbText = (b: number) => (b / 1e6).toFixed(1).replace('.', ',');
const newVersion = () => `${new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '')}${Math.random().toString(36).slice(2, 6)}`;

/** Datenblatt (PDF/JPG/PNG/WebP, max. 10 MB) hochladen – kommt hinten an die Liste, wirkt sofort */
export async function uploadSheet(asset: Asset, file: File): Promise<SheetRef[]> {
  const ext = extOf(file.name);
  const mime = Object.values(SHEET_TYPES).includes(file.type) ? file.type : SHEET_TYPES[ext];
  if (!mime) throw new Error(`„${file.name}“ geht nicht – erlaubt sind PDF, JPG, PNG und WebP.`);
  if (file.size > MAX_SHEET_BYTES) throw new Error(`„${file.name}“ ist zu groß (${mbText(file.size)} MB, erlaubt sind ${MAX_SHEET_BYTES / 1024 / 1024} MB).`);
  const path = fileId(asset.id, newVersion(), `datenblatt.${mime === 'application/pdf' ? 'pdf' : ext || 'jpg'}`);
  const stored = await putFile(path, file, mime);
  const sheet: SheetRef = { path, fileName: file.name, mime, sizeBytes: file.size, storedBytes: stored, uploadedAt: Date.now() };
  let list: SheetRef[] = [];
  await patchAsset(asset.id, (a) => { list = [...(a.sheets ?? []), sheet]; return withList(a, 'sheets', list); });
  return list;
}

/** Video (MP4/WebM/MOV, max. 14 MB) als Clip hochladen */
export async function uploadClip(asset: Asset, file: File): Promise<ClipRef[]> {
  const ext = extOf(file.name);
  const mime = file.type.startsWith('video/') && Object.values(CLIP_TYPES).includes(file.type) ? file.type : CLIP_TYPES[ext];
  if (!mime) throw new Error(`„${file.name}“ geht nicht – erlaubt sind Videos als MP4, WebM oder MOV.`);
  if (file.size > MAX_CLIP_BYTES) {
    throw new Error(`„${file.name}“ ist zu groß (${mbText(file.size)} MB, erlaubt sind ${MAX_CLIP_BYTES / 1024 / 1024} MB). Tipp: Video kürzer oder kleiner exportieren (z. B. 720p) – oder den Clip auf YouTube legen und hier nur den Link eintragen.`);
  }
  const path = fileId(asset.id, newVersion(), `clip.${ext || 'mp4'}`);
  const stored = await putFile(path, file, mime);
  const clip: ClipRef = { title: file.name.replace(/\.[a-z0-9]+$/i, ''), path, mime, sizeBytes: file.size, storedBytes: stored, uploadedAt: Date.now() };
  let list: ClipRef[] = [];
  await patchAsset(asset.id, (a) => { list = [...(a.clips ?? []), clip]; return withList(a, 'clips', list); });
  return list;
}

/** Clip als Link (YouTube, Vimeo, eigene Webseite …) – braucht keinen Speicher */
export async function addClipLink(asset: Asset, url: string, title: string): Promise<ClipRef[]> {
  const u = url.trim();
  if (!/^https?:\/\/\S+$/i.test(u)) throw new Error('Bitte einen vollständigen Link eingeben, der mit https:// beginnt.');
  const clip: ClipRef = { title: title.trim() || 'Clip', url: u, uploadedAt: Date.now() };
  let list: ClipRef[] = [];
  await patchAsset(asset.id, (a) => { list = [...(a.clips ?? []), clip]; return withList(a, 'clips', list); });
  return list;
}

/** Eintrag entfernen (Datei wird gelöscht, außer eine Kopie des Assets nutzt sie noch). `key` = path bzw. url */
export async function removeInfoEntry(asset: Asset, kind: 'sheets' | 'clips', key: string): Promise<{ sheets: SheetRef[]; clips: ClipRef[] }> {
  let out = { sheets: [] as SheetRef[], clips: [] as ClipRef[] };
  let gone: string | undefined;
  await patchAsset(asset.id, (a) => {
    const all = (a[kind] ?? []) as (SheetRef | ClipRef)[];
    const hit = all.find((x) => (x.path ?? (x as ClipRef).url) === key);
    gone = hit?.path;
    const u = withList(a, kind, all.filter((x) => x !== hit) as SheetRef[] & ClipRef[]);
    out = { sheets: u.sheets ?? [], clips: u.clips ?? [] };
    return u;
  });
  if (gone) await dropAssetFile(asset.id, gone);
  return out;
}

/** Reihenfolge ändern (Eintrag i mit j tauschen) */
export async function swapInfoEntries(asset: Asset, kind: 'sheets' | 'clips', i: number, j: number): Promise<{ sheets: SheetRef[]; clips: ClipRef[] }> {
  let out = { sheets: [] as SheetRef[], clips: [] as ClipRef[] };
  await patchAsset(asset.id, (a) => {
    const all = [...((a[kind] ?? []) as (SheetRef | ClipRef)[])];
    if (all[i] && all[j]) [all[i], all[j]] = [all[j], all[i]];
    const u = withList(a, kind, all as SheetRef[] & ClipRef[]);
    out = { sheets: u.sheets ?? [], clips: u.clips ?? [] };
    return u;
  });
  return out;
}

/** Titel eines Clips ändern */
export async function renameClip(asset: Asset, key: string, title: string): Promise<ClipRef[]> {
  let list: ClipRef[] = [];
  await patchAsset(asset.id, (a) => {
    list = (a.clips ?? []).map((c) => ((c.path ?? c.url) === key ? { ...c, title: title.trim() || c.title } : c));
    return withList(a, 'clips', list);
  });
  return list;
}

function withList<K extends 'sheets' | 'clips'>(a: Asset, kind: K, list: NonNullable<Asset[K]>): Asset {
  const u: Asset = { ...a, [kind]: list };
  if (!list.length) delete u[kind];
  return u;
}
