/**
 * 0.435 (Basti): Sammel-Import – viele Assets auf einmal aus einer Excel/CSV-Liste, je Zeile optional eine STEP-Datei.
 * Reine Logik (ohne Firebase/DOM): Spalten erkennen, Dateien zuordnen, Vorschau planen (neu / ergänzt / übersprungen / Fehler).
 * Gespeichert und umgewandelt wird im Admin (features/admin/asset-batch-import.ts).
 */
import type { Asset, FieldDef, NgoTemplate, WwSeite } from './catalog';
import { ASSET_COLUMNS, checkKurz, readRows, readWw, sameName, simple, type RowStatus } from './csv-import';
import type { CodeTemplate } from './machine-code';

export const BATCH_COLUMNS = {
  datei: ['Datei', 'STEP', 'STEP-Datei', 'Modell', '3D-Datei', '3D-Modell', 'Dateiname'],
  name: ASSET_COLUMNS.name,
  ww: ASSET_COLUMNS.ww,
  kurz: ASSET_COLUMNS.kurz,
  kategorie: ASSET_COLUMNS.kategorie,
  art: ASSET_COLUMNS.art,
  preis: ['Preis', 'Eigenpreis', 'Preis €', 'Preis EUR'],
  beschreibung: ['Beschreibung', 'Info', 'Text'],
  ngo: ['NGO-Vorlage', 'NGO', 'NGO Vorlage'],
  code: ['Code-Vorlage', 'Codevorlage', 'Maschinencode-Vorlage'],
} as const;
export type BatchCol = keyof typeof BATCH_COLUMNS;

/** Dateien, die als 3D-Modell in Frage kommen */
export const MODEL_FILE = /\.(step|stp)$/i;

/** Dateiname ohne Ordner und Endung, vereinfacht (für das Zuordnen) */
export const fileKey = (name: string) => simple(name.replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]{1,5}$/i, ''));

/** Zahl aus Excel/CSV lesen: „1.234,50“, „1234.5“, „12 €“ (leer = undefined, keine Zahl = NaN) */
export function readNumber(raw: string): number | undefined {
  let t = raw.replace(/[\s€]/g, '').replace(/EUR$/i, '');
  if (!t) return undefined;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return /^[-+]?\d*\.?\d+$/.test(t) ? Number(t) : NaN;
}

export interface BatchRow {
  line: number;
  name: string;
  ww?: WwSeite;
  kurz?: string;
  category: string;
  type: string;
  price?: number;
  description?: string;
  ngoTemplate?: string;
  codeTemplate?: string;
  /** Infofelder (FieldDef.key → Wert) */
  fields: Record<string, string | number>;
  /** Name der zugeordneten Modell-Datei */
  file?: string;
  status: RowStatus;
  note: string;
  /** vorhandenes Asset (Status „ergänzt“ = bekommt das neue 3D-Modell) */
  existingId?: string;
}

export interface BatchPlan {
  rows: BatchRow[];
  count: { neu: number; ergaenzt: number; skipped: number; errors: number; models: number };
  /** gewählte Modell-Dateien, die keiner Zeile gehören */
  unusedFiles: string[];
  /** Spalten, die nicht erkannt wurden (werden nicht übernommen) */
  ignored: string[];
  fileError?: string;
}

export interface BatchCtx {
  assets: Asset[];
  categories: { code: string }[];
  types: { category: string; code: string }[];
  groupCategory: string;
  ngoTemplates: NgoTemplate[];
  codeTemplates: CodeTemplate[];
  fields: FieldDef[];
  /** Namen der gewählten Modell-Dateien */
  files: string[];
  /** im Fenster gewählt (gilt, wenn die Zeile keine Kategorie/Maschinenart nennt) */
  category: string;
  type: string;
  /** vorhandene Assets (gleicher Name + WW-Seite) bekommen das neue 3D-Modell, sonst übersprungen */
  updateModels: boolean;
}

/** Spalten inkl. Infofelder („f:<key>“, erkannt an Bezeichnung oder Schlüssel) */
export function batchColumns(fields: FieldDef[]): Record<string, readonly string[]> {
  const cols: Record<string, readonly string[]> = { ...BATCH_COLUMNS };
  for (const f of fields) cols[`f:${f.key}`] = [f.label, f.key, ...(f.unit ? [`${f.label} (${f.unit})`, `${f.label} [${f.unit}]`] : [])];
  return cols;
}

/** Kopfzeile für die Muster-Excel */
export function batchSampleRows(fields: FieldDef[]): string[][] {
  const head = ['Datei', 'Name', 'Werkzeugwechselseite', 'Kurzzeichen', 'Kategorie', 'Maschinenart', 'Preis', 'Beschreibung', 'NGO-Vorlage', 'Code-Vorlage',
    ...fields.map((f) => (f.unit ? `${f.label} (${f.unit})` : f.label))];
  const ex = ['VM10_WWR.stp', 'VM10', 'WWR', 'ZD', '', '', '12500', '', '', '', ...fields.map(() => '')];
  return [head, ex];
}

export function planBatch(all: string[][], ctx: BatchCtx): BatchPlan {
  const count = { neu: 0, ergaenzt: 0, skipped: 0, errors: 0, models: 0 };
  const table = readRows(all, batchColumns(ctx.fields));
  const missing = (['name', 'kurz'] as const).filter((k) => table.missing.includes(k));
  if (missing.length) {
    return { rows: [], count, unusedFiles: ctx.files, ignored: table.ignored,
      fileError: `In der Kopfzeile fehlt: ${missing.map((k) => (k === 'name' ? '„Name“' : '„Kurzzeichen“')).join(', ')}. Am besten die Muster-Excel herunterladen und darin ausfüllen.` };
  }
  const fileByKey = new Map<string, string>();
  for (const f of ctx.files) if (!fileByKey.has(fileKey(f))) fileByKey.set(fileKey(f), f);
  const used = new Set<string>();
  const seen: { name: string; ww?: WwSeite }[] = [];
  const rows: BatchRow[] = [];
  const machines = ctx.assets.filter((a) => a.category !== ctx.groupCategory);

  for (const { line, v } of table.rows) {
    const category = v.kategorie ? ctx.categories.find((c) => sameName(c.code, v.kategorie))?.code ?? '' : ctx.category;
    const type = v.art ? ctx.types.find((t) => t.category === category && sameName(t.code, v.art))?.code ?? '' : ctx.type;
    const row: BatchRow = { line, name: v.name, category, type, fields: {}, status: 'neu', note: '' };
    const bad = (note: string) => { count.errors++; rows.push({ ...row, status: 'fehler', note }); };
    if (!v.name) { bad('Name fehlt'); continue; }
    const w = readWw(v.ww);
    if (w.err) { bad(w.err); continue; }
    row.ww = w.ww;
    const k = checkKurz(v.kurz);
    if (k.err) { bad(k.err); continue; }
    row.kurz = k.kurz;

    // Modell-Datei: Spalte „Datei“, sonst eine Datei, die so heißt wie die Maschine (z. B. „VM10 WWR.stp“ oder „VM10.stp“)
    if (v.datei) {
      const f = fileByKey.get(fileKey(v.datei));
      if (!f) { bad(`Datei „${v.datei}“ nicht dabei – bitte mit auswählen`); continue; }
      row.file = f;
    } else {
      row.file = fileByKey.get(fileKey(`${v.name} ${w.ww ?? ''}`)) ?? (w.ww ? undefined : fileByKey.get(fileKey(v.name)));
    }

    if (seen.some((s) => sameName(s.name, v.name) && s.ww === w.ww)) {
      count.skipped++;
      rows.push({ ...row, status: 'übersprungen', note: 'steht weiter oben in der Liste schon' });
      continue;
    }
    seen.push({ name: v.name, ww: w.ww });

    const old = machines.find((a) => sameName(a.name, v.name) && (a.wwSeite ?? undefined) === w.ww);
    if (old) {
      if (ctx.updateModels && row.file) {
        count.ergaenzt++; count.models++;
        used.add(row.file);
        rows.push({ ...row, status: 'ergänzt', existingId: old.id, note: `gibt es schon (${old.id}) – bekommt das neue 3D-Modell, alle anderen Werte bleiben` });
      } else {
        count.skipped++;
        rows.push({ ...row, status: 'übersprungen', note: `gibt es schon (${old.id})${row.file ? ' – Häkchen „vorhandene bekommen das neue Modell“ setzen, um nur das Modell zu tauschen' : ''}` });
      }
      continue;
    }
    if (!k.kurz) { bad('Kurzzeichen fehlt (nur Buchstaben, z. B. ZD)'); continue; }
    if (v.kategorie && !category) { bad(`Kategorie „${v.kategorie}“ gibt es nicht`); continue; }
    if (!category) { bad('Keine Kategorie gewählt'); continue; }
    if (v.art && !type) { bad(`Maschinenart „${v.art}“ gibt es in Kategorie ${category} nicht`); continue; }
    if (!type) { bad(`Keine Maschinenart für Kategorie ${category} gewählt`); continue; }

    const price = readNumber(v.preis ?? '');
    if (price !== undefined && Number.isNaN(price)) { bad(`Preis „${v.preis}“ ist keine Zahl`); continue; }
    row.price = price;
    if (v.beschreibung) row.description = v.beschreibung;
    if (v.ngo) {
      const t = ctx.ngoTemplates.find((x) => sameName(x.name, v.ngo));
      if (!t) { bad(`NGO-Vorlage „${v.ngo}“ gibt es nicht`); continue; }
      row.ngoTemplate = t.id;
    }
    if (v.code) {
      const t = ctx.codeTemplates.find((x) => sameName(x.name, v.code));
      if (!t) { bad(`Code-Vorlage „${v.code}“ gibt es nicht`); continue; }
      row.codeTemplate = t.id;
    }
    let fieldErr = '';
    for (const f of ctx.fields) {
      const raw = (v as Record<string, string>)[`f:${f.key}`] ?? '';
      if (!raw) continue;
      if (f.type === 'number') {
        const n = readNumber(raw);
        if (n === undefined || Number.isNaN(n)) { fieldErr = `${f.label}: „${raw}“ ist keine Zahl`; break; }
        row.fields[f.key] = n;
      } else row.fields[f.key] = raw;
    }
    if (fieldErr) { bad(fieldErr); continue; }

    count.neu++;
    if (row.file) { count.models++; used.add(row.file); }
    rows.push({ ...row, status: 'neu', note: `${category} / ${type}${row.file ? '' : ' · ohne 3D-Modell'}` });
  }
  return { rows, count, unusedFiles: ctx.files.filter((f) => !used.has(f)), ignored: table.ignored };
}

/** Code-Vorlagen nach dem Import: jedes Asset gehört höchstens zu einer Vorlage */
export function assignCodeTemplates(list: CodeTemplate[], add: { assetId: string; templateId: string }[]): CodeTemplate[] {
  if (!add.length) return list;
  const ids = new Set(add.map((x) => x.assetId));
  return list.map((t) => ({
    ...t,
    assets: [...t.assets.filter((a) => !ids.has(a)), ...add.filter((x) => x.templateId === t.id).map((x) => x.assetId)],
  }));
}
