import { layoutFields, type LineFieldView, type LineLayout } from './line-layout';
import type { LineFieldDef, LineInfo } from './catalog';

/**
 * 0.099 Variablen in den Verkaufs-Infos (Basti, 2026-11-11).
 * Ein Feld kann eine Vorlage haben, z. B. „{Layoutnummer}-V{Version}“. Jede {Variable} ist die
 * Bezeichnung eines anderen Felds (Groß/klein egal, auch der Kurzname oder der Standardname eines
 * umbenannten festen Felds). Das Feld wird daraus automatisch gefüllt und muss nicht ausgefüllt werden.
 * Felder mit Vorlage dürfen auf andere Felder mit Vorlage verweisen; Kreise ergeben „{?}“.
 * Reine Rechenregeln, keine Grafik und kein Firebase.
 */

/** Variablen in einer Vorlage, in der Reihenfolge des Auftretens */
export const VAR_RE = /\{([^{}]+)\}/g;

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Namen, unter denen ein Feld als Variable angesprochen werden kann */
function namesOf(f: LineFieldView): string[] {
  return [...new Set([f.label, f.short, f.base, f.key].map(norm).filter(Boolean))];
}

/** Wert als Text: Zahlen mit Komma, leer bleibt leer */
export function varText(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v).replace('.', ',') : '';
  return String(v).trim();
}

/** Feld zu einem Variablennamen (oder undefined) */
export function findVarField(fields: LineFieldView[], name: string): LineFieldView | undefined {
  const n = norm(name);
  return fields.find((f) => norm(f.label) === n) ?? fields.find((f) => namesOf(f).includes(n));
}

/** Variablen einer Vorlage, die es nicht gibt (für Hinweise im Designer) */
export function unknownVars(template: string, fields: LineFieldView[]): string[] {
  return [...template.matchAll(VAR_RE)].map((m) => m[1]).filter((n) => !findVarField(fields, n));
}

/** Hat das Feld eine Vorlage (= wird automatisch gefüllt)? */
export const isAutoField = (f: LineFieldView) => f.template !== undefined;

/**
 * Alle Felder mit Vorlage ausrechnen.
 * `raw` = eingetragene Werte je Feld-Schlüssel (name, layout, … und die eigenen Felder).
 * Ergebnis: Schlüssel → zusammengesetzter Text. Unbekannte Variablen bleiben als {Name} stehen.
 */
export function computeAutoValues(fields: LineFieldView[], raw: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  const busy = new Set<string>();
  const valueOf = (f: LineFieldView): string => {
    if (!isAutoField(f)) return varText(raw[f.key]);
    if (f.key in out) return out[f.key];
    if (busy.has(f.key)) return '{?}';
    busy.add(f.key);
    const v = (f.template ?? '').replace(VAR_RE, (all, name: string) => {
      const g = findVarField(fields, name);
      return g ? valueOf(g) : all;
    }).trim();
    busy.delete(f.key);
    out[f.key] = v;
    return v;
  };
  for (const f of fields) if (isAutoField(f)) valueOf(f);
  return out;
}

/**
 * Versionsnummer eins weiterzählen (für „Neue Version anlegen“):
 * 2 → 3, „3“ → „4“, „V01“ → „V02“, „A.9“ → „A.10“; ohne Zahl am Ende bleibt der Wert.
 */
export function bumpVersion(v: unknown): unknown {
  if (typeof v === 'number') return Number.isInteger(v) ? v + 1 : v;
  if (typeof v !== 'string') return v;
  const m = /^(.*?)(\d+)(\D*)$/.exec(v);
  if (!m) return v;
  const n = String(Number(m[2]) + 1).padStart(m[2].length, '0');
  return `${m[1]}${n}${m[3]}`;
}

/** Das Feld, das die Version enthält (Bezeichnung „Version“, „Versionsnummer“, „Rev“ …), ohne Vorlage */
export function versionField(fields: LineFieldView[]): LineFieldView | undefined {
  const own = fields.filter((f) => !isAutoField(f));
  return own.find((f) => /^(version|versionsnummer|versionsnr\.?|rev|revision|index)$/i.test(f.label.trim()))
    ?? own.find((f) => /version/i.test(f.label));
}

/** 0.326: Wert der Version einer Anlage als Text ('' = kein Feld oder leer) – für die Knopfleiste oben */
export function lineVersion(line: LineInfo | undefined, fields: LineFieldDef[], layout: LineLayout | null | undefined): string {
  const vf = versionField(layoutFields(layout, fields));
  if (!vf || !line) return '';
  const v = vf.fixed ? (line as Record<string, unknown>)[vf.key] : line.extra?.[vf.key];
  return v === undefined || v === null ? '' : String(v).trim();
}
