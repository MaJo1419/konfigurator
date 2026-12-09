/**
 * 0.268 (Basti): CSV-Import im Admin – NGO-Bausteine und Assets „im Paket“ anlegen.
 * Reine Logik (ohne Firebase/DOM): Datei lesen, Spalten erkennen, Vorschau planen
 * (neu / ergänzt / übersprungen / Fehler). Gespeichert wird im Admin (features/admin/csv-import.ts).
 */
import { normalizeKurz } from './placement';
import type { Asset, Ngo, NgoChoice, NgoTemplate, WwSeite } from './catalog';

// ---------- Datei lesen ----------

/**
 * Text einer CSV-Datei aus Bytes: UTF-8 (mit oder ohne BOM); ist die Datei kein gültiges UTF-8
 * (Excel „CSV (Trennzeichen-getrennt)“ speichert ANSI), dann Windows-1252 – so bleiben Umlaute richtig.
 */
export function decodeCsv(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  return text.replace(/^﻿/, '');
}

/** Trennzeichen der Kopfzeile: ; oder , (oder Tab) – was außerhalb von Anführungszeichen am häufigsten vorkommt */
export function detectDelimiter(text: string): ';' | ',' | '\t' {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? '';
  const count = { ';': 0, ',': 0, '\t': 0 };
  let q = false;
  for (const ch of first) {
    if (ch === '"') q = !q;
    else if (!q && ch in count) count[ch as keyof typeof count]++;
  }
  if (count[';'] >= count[','] && count[';'] >= count['\t'] && count[';'] > 0) return ';';
  if (count['\t'] > count[',']) return '\t';
  return count[','] > 0 ? ',' : ';';
}

/** CSV in Zeilen und Zellen zerlegen (Anführungszeichen, "" als ", Zeilenumbrüche in Anführungszeichen). */
export function parseCsv(text: string, delim = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** Überschrift einer Spalte vereinfachen: klein, ohne Umlaute/Leerzeichen/Satzzeichen */
export const simple = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');

export interface CsvTable<K extends string> {
  /** je Datenzeile: Zeilennummer in der Datei (1 = Kopfzeile) und Werte je Spalte */
  rows: { line: number; v: Record<K, string> }[];
  /** Spalten, die in der Datei fehlen */
  missing: K[];
  /** unbekannte Spalten (werden ignoriert) */
  ignored: string[];
}

/** Kopfzeile den bekannten Spalten zuordnen (mehrere Schreibweisen je Spalte), leere Zeilen weglassen */
export function readTable<K extends string>(text: string, columns: Record<K, readonly string[]>): CsvTable<K> {
  return readRows(parseCsv(text), columns);
}

/** 0.435: wie readTable, aber aus fertigen Zeilen (z. B. aus einer Excel-Datei) */
export function readRows<K extends string>(all: string[][], columns: Record<K, readonly string[]>): CsvTable<K> {
  const headIdx = all.findIndex((r) => r.some((x) => x.trim()));
  const keys = Object.keys(columns) as K[];
  if (headIdx < 0) return { rows: [], missing: keys, ignored: [] };
  const head = all[headIdx].map((h) => simple(h));
  const pos = {} as Record<K, number>;
  for (const k of keys) pos[k] = head.findIndex((h) => columns[k].some((alias) => simple(alias) === h));
  const ignored = all[headIdx].filter((h, i) => h.trim() && !keys.some((k) => pos[k] === i)).map((h) => h.trim());
  const rows: CsvTable<K>['rows'] = [];
  all.slice(headIdx + 1).forEach((r, i) => {
    if (!r.some((x) => x.trim())) return;
    const v = {} as Record<K, string>;
    for (const k of keys) v[k] = pos[k] >= 0 ? (r[pos[k]] ?? '').trim() : '';
    rows.push({ line: headIdx + i + 2, v });
  });
  return { rows, missing: keys.filter((k) => pos[k] < 0), ignored };
}

/** gleicher Name? (Groß-/Kleinschreibung und Leerzeichen egal) */
export const sameName = (a: string, b: string): boolean =>
  a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();

/** Kurzzeichen prüfen: leer erlaubt; sonst nur Buchstaben, höchstens 6 (wie im Katalog) */
export function checkKurz(raw: string): { kurz?: string; err?: string } {
  if (!raw) return {};
  const kurz = normalizeKurz(raw);
  if (kurz !== raw.replace(/\s+/g, '')) return { err: `Kurzzeichen „${raw}“: nur Buchstaben, höchstens 6 (z. B. ZD)` };
  return { kurz };
}

export type RowStatus = 'neu' | 'ergänzt' | 'übersprungen' | 'fehler';

// ---------- NGO ----------

export const NGO_COLUMNS = {
  vorlage: ['Vorlage', 'NGO-Vorlage', 'Vorlagenname'],
  ueberschrift: ['Überschrift', 'Ueberschrift', 'Gruppe', 'NGO'],
  baustein: ['Baustein', 'Bezeichnung', 'Name'],
  kurz: ['Kurzzeichen', 'Kurzz', 'Kürzel'],
} as const;
export type NgoCol = keyof typeof NGO_COLUMNS;

export interface NgoPlanRow {
  line: number;
  vorlage: string;
  ueberschrift: string;
  baustein: string;
  kurz?: string;
  status: RowStatus;
  /** Erklärung (warum übersprungen / Fehler / was ergänzt wird) */
  note: string;
}

export interface NgoPlan {
  rows: NgoPlanRow[];
  /** fertige Vorlagen zum Speichern (nur die geänderten / neuen) */
  templates: { tpl: NgoTemplate; isNew: boolean }[];
  /** Zahlen für die Zusammenfassung */
  count: { newTpl: number; newHead: number; newEntry: number; skipped: number; errors: number };
  /** Fehler, die die ganze Datei betreffen (z. B. Spalte fehlt) */
  fileError?: string;
}

/**
 * Plan für NGO: Vorlage → Überschrift → Baustein.
 * - Vorlage gibt es (gleicher Name) → wird ergänzt, sonst neu angelegt.
 * - Überschrift gibt es in der Vorlage schon → wird NICHT doppelt angelegt, neue Bausteine kommen darunter.
 * - Baustein mit gleicher Bezeichnung unter derselben Überschrift gibt es schon (oder steht weiter oben in der Datei) → übersprungen.
 * `fixed` = Import in eine geöffnete Vorlage (Spalte Vorlage darf fehlen/leer sein).
 */
export function planNgoImport(table: CsvTable<NgoCol>, templates: NgoTemplate[], newId: (p: string) => string, fixed?: NgoTemplate): NgoPlan {
  const count = { newTpl: 0, newHead: 0, newEntry: 0, skipped: 0, errors: 0 };
  const need: NgoCol[] = fixed ? ['ueberschrift', 'baustein'] : ['vorlage', 'ueberschrift', 'baustein'];
  const miss = need.filter((k) => table.missing.includes(k));
  if (miss.length) {
    const names = { vorlage: 'Vorlage', ueberschrift: 'Überschrift', baustein: 'Baustein', kurz: 'Kurzzeichen' };
    return { rows: [], templates: [], count, fileError: `In der Kopfzeile fehlt: ${miss.map((k) => `„${names[k]}“`).join(', ')}. Am besten die Vorlage herunterladen und darin ausfüllen.` };
  }
  // Arbeitskopien der Vorlagen (nichts am Katalog ändern)
  const work = new Map<string, { tpl: NgoTemplate; isNew: boolean; changed: boolean }>();
  const findTpl = (name: string) => {
    for (const w of work.values()) if (sameName(w.tpl.name, name)) return w;
    const t = templates.find((x) => sameName(x.name, name));
    if (!t) return undefined;
    const w = { tpl: structuredClone(t) as NgoTemplate, isNew: false, changed: false };
    w.tpl.ngos ??= [];
    work.set(t.id, w);
    return w;
  };
  const rows: NgoPlanRow[] = [];
  const newHeads = new Set<string>();
  for (const { line, v } of table.rows) {
    const vorlage = fixed ? (v.vorlage && !sameName(v.vorlage, fixed.name) ? v.vorlage : fixed.name) : v.vorlage;
    const base = { line, vorlage, ueberschrift: v.ueberschrift, baustein: v.baustein };
    const bad = (note: string) => { count.errors++; rows.push({ ...base, status: 'fehler', note }); };
    if (fixed && v.vorlage && !sameName(v.vorlage, fixed.name)) { bad(`gehört zur Vorlage „${v.vorlage}“, hier ist „${fixed.name}“ offen – Zeile wird nicht übernommen`); continue; }
    if (!vorlage) { bad('Vorlage fehlt'); continue; }
    if (!v.ueberschrift) { bad('Überschrift fehlt'); continue; }
    if (!v.baustein) { bad('Baustein (Bezeichnung) fehlt'); continue; }
    const k = checkKurz(v.kurz);
    if (k.err) { bad(k.err); continue; }
    let w = findTpl(vorlage);
    const notes: string[] = [];
    if (!w) {
      const tpl: NgoTemplate = { id: newId('tpl'), name: vorlage.trim(), ngos: [] };
      w = { tpl, isNew: true, changed: true };
      work.set(tpl.id, w);
      count.newTpl++;
      notes.push(`neue Vorlage „${tpl.name}“`);
    }
    const ngos = w.tpl.ngos;
    const same = ngos.find((n) => sameName(n.name, v.ueberschrift));
    if (same && same.kind !== 'choice') { bad(`„${same.name}“ ist in dieser Vorlage schon eine Ja/Nein- oder Zahl-NGO`); continue; }
    let head = same as Extract<Ngo, { kind: 'choice' }> | undefined;
    if (!head) {
      head = { id: newId('ngo'), name: v.ueberschrift.trim(), kind: 'choice', choices: [] };
      // Überschriften bleiben vor den Ja/Nein- und Zahl-NGO
      const firstOther = ngos.findIndex((n) => n.kind !== 'choice');
      if (firstOther < 0) ngos.push(head); else ngos.splice(firstOther, 0, head);
      count.newHead++;
      newHeads.add(head.id);
      notes.push(`neue Überschrift „${head.name}“`);
    }
    const dup = head.choices.find((ch) => sameName(ch.label, v.baustein));
    if (dup) {
      count.skipped++;
      rows.push({ ...base, kurz: k.kurz, status: 'übersprungen', note: `gibt es unter „${head.name}“ schon` });
      continue;
    }
    const ch: NgoChoice = { id: newId('opt'), label: v.baustein.trim(), surcharge: 0, ...(k.kurz ? { kurz: k.kurz } : {}) };
    head.choices.push(ch);
    w.changed = true;
    count.newEntry++;
    const headIsOld = !newHeads.has(head.id);
    rows.push({
      ...base, kurz: k.kurz,
      status: headIsOld ? 'ergänzt' : 'neu',
      note: headIsOld ? `kommt unter die vorhandene Überschrift „${head.name}“` : notes.join(', ') || `unter der neuen Überschrift „${head.name}“`,
    });
  }
  return { rows, templates: [...work.values()].filter((w) => w.changed).map(({ tpl, isNew }) => ({ tpl, isNew })), count };
}

export const NGO_SAMPLE = [
  'Vorlage;Überschrift;Baustein;Kurzzeichen',
  'VZO;Motoren;Motor 5,5 kW;',
  'VZO;Motoren;Motor 7,5 kW;',
  'VZO;Überwachung;Höhenüberwachung;Me',
  'VZO;Überwachung;Lichtschranke;',
].join('\r\n');

// ---------- Assets ----------

export const ASSET_COLUMNS = {
  name: ['Name', 'Maschinenname', 'Maschine', 'Asset'],
  ww: ['Werkzeugwechselseite', 'WW-Seite', 'WWSeite', 'WW', 'Werkzeugwechsel'],
  kurz: ['Kurzzeichen', 'Kurzz', 'Kürzel'],
  kategorie: ['Kategorie'],
  art: ['Maschinenart', 'Art', 'Typ'],
  /** 0.284: optional – Zaun-Art (Zaunelement, Tür links, Schiebetür rechts, Hydraulikelement, Portal, kein); leer = automatisch am Namen */
  zaun: ['Zaun-Art', 'Zaunart', 'Zaun'],
} as const;
export type AssetCol = keyof typeof ASSET_COLUMNS;

/** Werkzeugwechselseite lesen: WWR/WWL, rechts/links, R/L; leer/keine/- = keine */
export function readWw(raw: string): { ww?: WwSeite; err?: string } {
  const s = simple(raw);
  if (!s || s === 'keine' || s === 'ohne' || s === 'nein') return {};
  if (['wwr', 'r', 'rechts', 'wwrechts'].includes(s)) return { ww: 'WWR' };
  if (['wwl', 'l', 'links', 'wwlinks'].includes(s)) return { ww: 'WWL' };
  return { err: `Werkzeugwechselseite „${raw}“ unbekannt – erlaubt: WWR, WWL oder leer` };
}

export interface AssetPlanRow {
  line: number;
  name: string;
  ww?: WwSeite;
  kurz?: string;
  /** 0.284: Zaun-Art (fehlt = automatisch) */
  zaun?: string;
  category: string;
  type: string;
  status: RowStatus;
  note: string;
  /** bei „ergänzt“: welches vorhandene Asset das Kurzzeichen bekommt */
  existingId?: string;
}

export interface AssetPlan {
  rows: AssetPlanRow[];
  count: { neu: number; ergaenzt: number; skipped: number; errors: number };
  fileError?: string;
}

/**
 * Plan für Assets: Name + Werkzeugwechselseite (+ Kurzzeichen).
 * - Gleicher Name mit gleicher Werkzeugwechselseite gibt es schon → übersprungen;
 *   fehlt dort noch das Kurzzeichen und die Datei hat eins → „ergänzt“ (nur das Kurzzeichen wird nachgetragen).
 * - Doppelte Zeilen in der Datei → nur die erste zählt.
 * - Kategorie/Maschinenart aus der Datei (Kürzel) oder sonst die im Fenster gewählte.
 */
export function planAssetImport(
  table: CsvTable<AssetCol>, assets: Asset[],
  ctx: { category: string; type: string; categories: { code: string }[]; types: { category: string; code: string }[]; groupCategory: string },
): AssetPlan {
  const count = { neu: 0, ergaenzt: 0, skipped: 0, errors: 0 };
  const miss = (['name', 'kurz'] as AssetCol[]).filter((k) => table.missing.includes(k));
  if (miss.length) {
    return { rows: [], count, fileError: `In der Kopfzeile fehlt: ${miss.map((k) => (k === 'name' ? '„Name“' : '„Kurzzeichen“')).join(', ')}. Am besten die Vorlage herunterladen und darin ausfüllen.` };
  }
  const seen: { name: string; ww?: WwSeite }[] = [];
  const rows: AssetPlanRow[] = [];
  const machines = assets.filter((a) => a.category !== ctx.groupCategory);
  for (const { line, v } of table.rows) {
    const category = v.kategorie ? ctx.categories.find((c) => sameName(c.code, v.kategorie))?.code ?? '' : ctx.category;
    const type = v.art ? ctx.types.find((t) => t.category === category && sameName(t.code, v.art))?.code ?? '' : ctx.type;
    const base = { line, name: v.name, category, type };
    const bad = (note: string) => { count.errors++; rows.push({ ...base, status: 'fehler', note }); };
    if (!v.name) { bad('Name fehlt'); continue; }
    const w = readWw(v.ww);
    if (w.err) { bad(w.err); continue; }
    const k = checkKurz(v.kurz);
    if (k.err) { bad(k.err); continue; }
    const zr = (v.zaun ?? '').trim().toLowerCase().replace(/ü/g, 'ue');
    const ZA: [RegExp, string][] = [[/^(nein|kein.*|-|0)$/, 'none'], [/^zaun\s*-?element/, 'std'], [/^schiebe.*links/, 'slide|L'], [/^schiebe.*rechts/, 'slide|R'],
      [/^(zaun\s*)?tuer.*links/, 'door|L'], [/^(zaun\s*)?tuer.*rechts/, 'door|R'], [/^hydraulik/, 'hyd'], [/^portal/, 'portal']];
    const zaun = !zr ? undefined : ZA.find(([re]) => re.test(zr))?.[1] ?? null;
    if (zaun === null) { bad(`Zaun-Art „${v.zaun}“ unbekannt – z. B. Zaunelement, Tür links, Schiebetür rechts, Hydraulikelement, Portal, kein`); continue; }
    const row = { ...base, ww: w.ww, kurz: k.kurz, ...(zaun !== undefined ? { zaun } : {}) };
    if (seen.some((s) => sameName(s.name, v.name) && s.ww === w.ww)) {
      count.skipped++;
      rows.push({ ...row, status: 'übersprungen', note: 'steht weiter oben in der Datei schon' });
      continue;
    }
    seen.push({ name: v.name, ww: w.ww });
    const old = machines.find((a) => sameName(a.name, v.name) && (a.wwSeite ?? undefined) === w.ww);
    if (old) {
      if (k.kurz && !(old.kurz ?? '').trim()) {
        count.ergaenzt++;
        rows.push({ ...row, status: 'ergänzt', existingId: old.id, note: `gibt es schon (${old.id}) – Kurzzeichen „${k.kurz}“ wird nachgetragen` });
      } else {
        count.skipped++;
        rows.push({ ...row, status: 'übersprungen', note: `gibt es schon (${old.id}${old.kurz ? `, Kurzzeichen ${old.kurz}` : ''})` });
      }
      continue;
    }
    // 0.286 (Basti): Zaun-Teile (Spalte Zaun-Art gesetzt) dürfen ohne Kurzzeichen sein
    if (!k.kurz && !(zaun && zaun !== 'none')) { bad('Kurzzeichen fehlt (nur Buchstaben, z. B. ZD)'); continue; }
    if (v.kategorie && !category) { bad(`Kategorie „${v.kategorie}“ gibt es nicht`); continue; }
    if (!category) { bad('Keine Kategorie gewählt'); continue; }
    if (v.art && !type) { bad(`Maschinenart „${v.art}“ gibt es in Kategorie ${category} nicht`); continue; }
    if (!type) { bad(`Keine Maschinenart für Kategorie ${category} gewählt`); continue; }
    count.neu++;
    rows.push({ ...row, status: 'neu', note: `${category} / ${type}` });
  }
  return { rows, count };
}

export const ASSET_SAMPLE = [
  'Name;Werkzeugwechselseite;Kurzzeichen',
  'VM10;WWR;ZD',
  'VM10;WWL;ZD',
  'Rollengang 3 m;;RT',
].join('\r\n');
