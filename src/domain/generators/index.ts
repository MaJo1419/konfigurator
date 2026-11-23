/**
 * Register der Generator-Familien (0.102) und Hilfen für Katalog, Anlage und Preis.
 * Neue Familie: Datei neben ar.ts anlegen und hier in FAMILIES eintragen
 * (dazu den 3D-Aufbau in src/render3d/generators/index.ts).
 */
import { AR_FAMILY } from './ar';
import { PA_FAMILY_ID, lineNames, lineVarsKey, paFamily, paNames, presetValues, prevDistNames, type PaNames } from './pa';
import type { AssetGen, GenContext, GenDerived, GenFamily, GenParamCfg, GenParamDef, GenPartDef, GenValue, GenValues, ItemGen } from './types';

export * from './types';
export { PA_FAMILY_ID, LINE_VARS, lineNames, setLineVars } from './pa';

export const FAMILIES: GenFamily[] = [AR_FAMILY];

export const genFamily = (id: string | undefined): GenFamily | undefined => FAMILIES.find((f) => f.id === id);

/** 0.105: Familie einer Einstellung – feste Generatoren aus FAMILIES, eigene PA aus ihren Variablen und Elementen */
export function familyOf(cfg: Pick<AssetGen, 'family' | 'pa'> | undefined): GenFamily | undefined {
  if (!cfg) return undefined;
  if (cfg.family === PA_FAMILY_ID) return paFamily(cfg.pa);
  return genFamily(cfg.family);
}

/** Grenzen und Standard eines Werts bei dieser Maschine (Admin-Einstellung vor Familie) */
export function paramLimits(p: GenParamDef, cfg?: GenParamCfg): { min: number; max: number; step: number } {
  if (p.kind !== 'number') return { min: 0, max: 0, step: 1 };
  const min = finite(cfg?.min) ?? p.min;
  const max = Math.max(min, finite(cfg?.max) ?? p.max);
  const step = finite(cfg?.step) && cfg!.step! > 0 ? cfg!.step! : p.step;
  return { min, max, step };
}
const finite = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Wert auf Grenzen und Raster bringen; ungültige Auswahl → Standard */
export function cleanValue(p: GenParamDef, v: unknown, cfg?: GenParamCfg): GenValue {
  const std = paramDefault(p, cfg);
  if (p.kind === 'choice') return typeof v === 'string' && p.options.some((o) => o.id === v) ? v : std;
  const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(',', '.')) : NaN;
  if (!Number.isFinite(x)) return std;
  const { min, max, step } = paramLimits(p, cfg);
  const snapped = Math.round((x - min) / step) * step + min;
  return Math.round(Math.min(max, Math.max(min, snapped)) * 1000) / 1000;
}

export function paramDefault(p: GenParamDef, cfg?: GenParamCfg): GenValue {
  if (p.kind === 'choice') {
    const d = cfg?.default;
    return typeof d === 'string' && p.options.some((o) => o.id === d) ? d : p.default;
  }
  const d = finite(cfg?.default) ?? p.default;
  const { min, max } = paramLimits(p, cfg);
  return Math.min(max, Math.max(min, d));
}

/** 0.103: gewählter Aufbau eines Bausteins (ungültig/fehlt = Standard der Familie) */
export function partValue(p: GenPartDef, cfg?: AssetGen): string {
  const v = cfg?.parts?.[p.key];
  return v && p.options.some((o) => o.id === v) ? v : p.default;
}

/**
 * Alle Werte einer Maschine/Position: eingestellt, sonst Standard; nicht einstellbare immer Standard.
 * Dazu der Aufbau (0.103) – immer aus der Einstellung, nie aus den Werten der Position.
 */
export function genValues(cfg: AssetGen, values?: GenValues): GenValues {
  const fam = familyOf(cfg);
  if (!fam) return {};
  const out: GenValues = {};
  for (const p of fam.params) {
    const c = cfg.params?.[p.key];
    const fixed = c?.editable === false || (p.kind === 'number' && p.editable === false);
    out[p.key] = fixed || values?.[p.key] === undefined ? paramDefault(p, c) : cleanValue(p, values[p.key], c);
  }
  for (const p of fam.parts ?? []) out[p.key] = partValue(p, cfg);
  return out;
}

/** 0.103: Aufbau als Text, z. B. „Rollen doppelkonisch · Kastenrahmen“ (nur was vom Standard abweicht, `all` = alles) */
export function partsText(cfg: AssetGen, all = false): string {
  const fam = familyOf(cfg);
  return (fam?.parts ?? []).filter((p) => all || partValue(p, cfg) !== p.default)
    .map((p) => `${p.label}: ${p.options.find((o) => o.id === partValue(p, cfg))?.label ?? ''}`).join(' · ');
}

/** Was an Generator-Daten für eine Position gilt: eigene Kopie, sonst wie im Katalog */
export function genOf(asset: { gen?: AssetGen }, item?: { gen?: ItemGen }): { cfg: AssetGen; values: GenValues } | null {
  if (item?.gen && familyOf(item.gen.cfg)) {
    const values = genValues(item.gen.cfg, item.gen.values);
    // 0.255: Vorkonfiguration rechnet ihre Werte aus (ohne Grenzen/Raster – die Formel gilt)
    if (item.gen.preset && item.gen.cfg.family === PA_FAMILY_ID) return { cfg: item.gen.cfg, values: presetValues(item.gen.cfg.pa, values, item.gen.preset, item.gen.manual, prevDistNames(item.gen.prevDist)) };
    return { cfg: item.gen.cfg, values };
  }
  if (asset.gen && familyOf(asset.gen)) return { cfg: asset.gen, values: genValues(asset.gen) };
  return null;
}

/**
 * 0.205 Werte nach Name für Formeln außerhalb der PA (z. B. NGO-Preisformel „Anzahl Rollen * 300“):
 * eigene PA = ihre Variablen, Generator = Bezeichnungen seiner Zahl-Parameter. Groß/klein egal.
 */
export function genNames(cfg: AssetGen, values: GenValues): PaNames {
  const v = genValues(cfg, values);
  if (cfg.family === PA_FAMILY_ID) return paNames(cfg.pa ?? { vars: [], elements: [] }, v);
  const out: PaNames = lineNames();
  for (const p of familyOf(cfg)?.params ?? []) {
    const n = Number(v[p.key]);
    if (p.kind === 'number' && Number.isFinite(n)) out[p.label.trim().toLowerCase()] = n;
  }
  return out;
}

export function genDerive(cfg: AssetGen, values: GenValues, ctx: GenContext): GenDerived | null {
  const fam = familyOf(cfg);
  return fam ? fam.derive(genValues(cfg, values), ctx) : null;
}

/** Aufpreis aus den Preisbausteinen (ohne Grundpreis), z. B. 7 Rollen × Preis je Rolle + 1 Antrieb × Preis je Antrieb */
export function genExtraPrice(cfg: AssetGen, values: GenValues, ctx: GenContext): number {
  const d = genDerive(cfg, values, ctx);
  if (!d) return 0;
  let sum = 0;
  for (const [k, qty] of Object.entries(d.counts)) sum += qty * (Number(cfg.prices?.[k]) || 0);
  return Math.round(sum * 100) / 100;
}

/** Kopie für eine neue Position (Werte = Standard) */
export function snapshotGen(asset: { gen?: AssetGen }): ItemGen | undefined {
  if (!asset.gen || !familyOf(asset.gen)) return undefined;
  return { cfg: JSON.parse(JSON.stringify(asset.gen)) as AssetGen, values: genValues(asset.gen), at: Date.now() };
}

/** Leere Einstellung für eine Familie (alles wie in der Familie, Preise 0) */
export function newAssetGen(family: GenFamily): AssetGen {
  return { family: family.id, params: {}, parts: {}, prices: Object.fromEntries(family.prices.map((p) => [p.key, 0])) };
}

/** Schlüssel, der sich ändert, sobald sich die Form ändert (3D neu aufbauen) */
export const genKey = (g: { cfg: AssetGen; values: GenValues } | null): string => (g ? `${g.cfg.family}:${JSON.stringify(g.values)}:${JSON.stringify(g.cfg.parts ?? {})}:${JSON.stringify(g.cfg.pa ?? null)}:${lineVarsKey()}` : '');
