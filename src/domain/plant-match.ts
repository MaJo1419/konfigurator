import { machineBaseZ, type LineFieldDef, type LineInfo, type Project } from './catalog';
import type { LineFieldView, LineLayoutItem } from './line-layout';

/**
 * 0.306 Anlagen-Vorschlag (Basti 2026-11-26): Beim Anlegen einer neuen Anlage werden die Bestandsanlagen
 * nach ihren Verkaufs-Infos mit den Werten der neuen Anlage verglichen. Jedes Feld kann ein Kriterium sein
 * (Admin, Verkaufs-Infos ✎ am Feld). Treffer = grün, Abweichung = rot, Punktwert „x von y“.
 *
 * Vergleich je Kriterium:
 * - 'eq'      genau gleich (Text ohne Groß/Klein, Zahl exakt)
 * - 'tol'     Zahl innerhalb ± Toleranz
 * - 'atleast' Vorlage kann mindestens so viel (Vorlage ≥ neu), z. B. Max Durchmesser
 */
export type MatchMode = 'eq' | 'tol' | 'atleast';
export interface MatchRule {
  /** zählt für den Vorschlag */
  on: boolean;
  mode?: MatchMode;
  /** nur bei 'tol': erlaubte Abweichung (in der Einheit des Felds) */
  tol?: number;
  /** Gewicht 1–3 (Standard 1) */
  weight?: number;
  /** eigener Hinweistext bei Abweichung; {vorlage} und {neu} werden ersetzt */
  hint?: string;
}

/** ein Kriterium = Feld + Regel */
export interface MatchCriterion { key: string; label: string; unit?: string; fixed: boolean; num: boolean; rule: Required<Pick<MatchRule, 'mode' | 'weight'>> & MatchRule }

/** Standard ohne Einstellung im Admin (Basti 2026-11-26: Felder aus seinem Bild, ohne „Höhe erstes Element“) */
export function defaultMatchRule(f: Pick<LineFieldView, 'key' | 'label' | 'base' | 'fixed' | 'type'>): MatchRule {
  if (f.fixed) {
    if (f.key === 'ww') return { on: true, mode: 'eq' };
    if (f.key === 'speed') return { on: true, mode: 'tol', tol: 10 };
    if (f.key === 'woodMin' || f.key === 'woodMax') return { on: true, mode: 'tol', tol: 500 };
    if (f.key === 'diaMax') return { on: true, mode: 'atleast' };
    return { on: false };
  }
  const l = `${f.label} ${f.base}`.toLowerCase();
  if (/linientyp|bogenfolg|seitenbrett|\bkh\b/.test(l)) return { on: true, mode: 'eq' };
  return { on: false };
}

/** Regel eines Felds im Layout (Einstellung oder Standard) */
export function ruleOf(item: LineLayoutItem | undefined, f: LineFieldView): MatchRule {
  return item?.match ?? defaultMatchRule(f);
}

/** Kriterien in Layout-Reihenfolge */
export function matchCriteria(entries: { item: LineLayoutItem; field: LineFieldView }[]): MatchCriterion[] {
  const out: MatchCriterion[] = [];
  for (const { item, field: f } of entries) {
    if (f.key === 'name' || f.type === 'auto' || f.template !== undefined) continue;
    const r = ruleOf(item, f);
    if (!r.on) continue;
    const num = f.type === 'number';
    const mode: MatchMode = !num && r.mode !== 'eq' ? 'eq' : r.mode ?? 'eq';
    out.push({ key: f.key, label: f.label, unit: f.unit, fixed: f.fixed, num, rule: { ...r, mode, weight: Math.min(3, Math.max(1, Math.round(r.weight ?? 1))) } });
  }
  return out;
}

/** Wert eines Kriteriums in den Verkaufs-Infos; leer / „noch offen“ = undefined */
export function critValue(c: Pick<MatchCriterion, 'key' | 'fixed' | 'num'>, line: LineInfo | undefined): string | number | undefined {
  const raw = c.fixed ? (line as Record<string, unknown> | undefined)?.[c.key] : line?.extra?.[c.key];
  if (raw === undefined || raw === null) return undefined;
  if (c.num) {
    const n = typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
    return Number.isFinite(n) && String(raw).trim() !== '' ? n : undefined;
  }
  const s = String(raw).trim();
  if (!s || /^noch offen$/i.test(s)) return undefined;
  return s;
}

export type CellState = 'ok' | 'bad' | 'skip';
export interface MatchCell { key: string; state: CellState; value?: string | number; hint?: string }
export interface MatchResult {
  project: Project;
  cells: MatchCell[];
  /** erreichte / mögliche Punkte (Gewichte) */
  score: number; max: number;
  /** Anzahl Treffer / Anzahl verglichene Kriterien (ohne Gewicht) */
  hits: number; total: number;
  /** kleiner = näher dran (Gleichstand auflösen) */
  dist: number;
  hints: string[];
}

const fmt = (v: string | number | undefined, unit?: string) =>
  v === undefined ? '–' : typeof v === 'number' ? `${v.toLocaleString('de-DE', { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ''}` : v;

/** Hinweistext bei Abweichung */
export function hintText(c: MatchCriterion, tpl: string | number | undefined, neu: string | number | undefined): string {
  const v = fmt(tpl, c.unit), n = fmt(neu, c.unit);
  const own = c.rule.hint?.trim();
  if (own) return own.replace(/\{vorlage\}/gi, v).replace(/\{neu\}/gi, n);
  if (tpl === undefined) return `${c.label} fehlt bei der Vorlage (neu: ${n})`;
  if (c.rule.mode === 'atleast') return `${c.label} zu klein (Vorlage: ${v}, neu: ${n})`;
  return `${c.label} weicht ab (Vorlage: ${v}, neu: ${n})`;
}

/** eine Bestandsanlage gegen die Werte der neuen Anlage vergleichen */
export function matchProject(p: Project, want: LineInfo, crits: MatchCriterion[]): MatchResult {
  const cells: MatchCell[] = [];
  const hints: string[] = [];
  let score = 0, max = 0, hits = 0, total = 0, dist = 0;
  for (const c of crits) {
    const neu = critValue(c, want);
    const tpl = critValue(c, p.line);
    if (neu === undefined) { cells.push({ key: c.key, state: 'skip', value: tpl }); continue; }
    let ok = false;
    if (tpl !== undefined) {
      if (c.num && typeof tpl === 'number' && typeof neu === 'number') {
        const d = tpl - neu;
        if (c.rule.mode === 'atleast') ok = d >= 0;
        else if (c.rule.mode === 'tol') ok = Math.abs(d) <= Math.max(0, c.rule.tol ?? 0) + 1e-9;
        else ok = Math.abs(d) < 1e-9;
        dist += Math.min(1, Math.abs(d) / Math.max(1, Math.abs(neu)));
      } else ok = String(tpl).trim().toLowerCase() === String(neu).trim().toLowerCase();
    } else dist += 1;
    total++; max += c.rule.weight;
    if (ok) { hits++; score += c.rule.weight; cells.push({ key: c.key, state: 'ok', value: tpl }); }
    else { const h = hintText(c, tpl, neu); hints.push(h); cells.push({ key: c.key, state: 'bad', value: tpl, hint: h }); }
  }
  return { project: p, cells, score, max, hits, total, dist, hints };
}

/**
 * Alle Bestandsanlagen bewerten, beste zuerst (Punkte, dann Nähe der Zahlen, dann zuletzt geändert).
 * Anlagen ohne einen einzigen Wert in den Kriterien und Maschinengruppen-Räume kommen nicht in den Vorschlag.
 */
export function rankProjects(projects: Project[], want: LineInfo, crits: MatchCriterion[]): MatchResult[] {
  return projects
    .filter((p) => !p.groupDraft && crits.some((c) => critValue(c, p.line) !== undefined))
    .map((p) => matchProject(p, want, crits))
    .sort((a, b) => (b.max ? b.score / b.max : 0) - (a.max ? a.score / a.max : 0) || a.dist - b.dist || b.project.updatedAt - a.project.updatedAt);
}

/** Linienwerte, die in Formeln stecken (Max Holz …) – für das Nachziehen nach der Übernahme */
export interface RelineFrom { woodMin?: number; woodMax?: number; speed?: number }
export const relineFrom = (line: LineInfo | undefined): RelineFrom => ({
  ...(line?.woodMin !== undefined ? { woodMin: line.woodMin } : {}),
  ...(line?.woodMax !== undefined ? { woodMax: line.woodMax } : {}),
  ...(line?.speed !== undefined ? { speed: line.speed } : {}),
});
export const relineDiffers = (a: RelineFrom, b: LineInfo | undefined) =>
  a.woodMin !== b?.woodMin || a.woodMax !== b?.woodMax || a.speed !== b?.speed;

/**
 * Anlage aus einer Vorlage übernehmen (ohne Speichern): neue Verkaufs-Infos, Höhe der Linie mitnehmen,
 * von Hand überschriebene Werte der Vorkonfiguration zurücksetzen (damit alles nachzieht, Basti f),
 * und die alten Linienwerte merken – beim ersten Öffnen wird zuerst mit ihnen aufgebaut, dann neu gerechnet.
 */
export function adoptFromTemplate(src: Project, line: LineInfo, fields: LineFieldDef[] = []): Pick<Project, 'items' | 'line' | 'reline'> {
  const dz = machineBaseZ(line, fields) - machineBaseZ(src.line, fields); // 0.309: Nullpunkt erstes Element = Unterkante Stahlträger
  const items = structuredClone(src.items).map((x) => {
    let it = x;
    if (dz && it.place) it = { ...it, place: { ...it.place, z: it.place.z + dz } };
    if (it.gen?.preset && it.gen.manual?.length) { const { manual: _m, ...gen } = it.gen; it = { ...it, gen }; }
    return it;
  });
  const from = relineFrom(src.line);
  return { items, line, ...(relineDiffers(from, line) ? { reline: from } : {}) };
}
