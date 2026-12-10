/**
 * Maschinencode (Basti 2026-12-07/08): jede platzierte Maschine bekommt einen festen, lesbaren Code für Angebot,
 * Fertigung und SAP (max. 40 Zeichen). Seit 0.438 (Basti 2026-12-09) ist alles frei anzuordnen: Kurzzeichen, Name,
 * Asset-Nr., WW-Seite, Variablen, GO, NGO, Trenner und fester Text, z. B. „VZO-4000-M55“. Alte Vorlagen (ohne
 * Merker „free“) hatten das Kurzzeichen fest vorn – sie bekommen es als ersten Baustein (normCodeParts).
 * Eine NGO-Überschrift darf mehrmals vorkommen; jeder NGO-Baustein kann auf bestimmte Bausteine der Gruppe
 * beschränkt sein („only“), damit Teile einer Mehrfachauswahl an verschiedenen Stellen im Code stehen.
 * Gleiche Ausführung = gleicher Code. Eine Code-Vorlage gilt für mehrere Assets (z. B. alle VZO), geändert wird
 * sie einmal. Bausteine werden über den Namen der Variable/GO/NGO gefunden (Groß-/Kleinschreibung egal), damit
 * eine Vorlage zu allen Maschinen mit gleich benannten Variablen passt.
 * Gespeichert in settings/codeTemplates. Reine Rechenregeln, keine Grafik und kein Firebase.
 */
import { assetNgos, defaultNgoValue, firstLine, itemNgoSet, ngoOrigKey, selectedChoice, selectedChoices, type Asset, type Ngo, type NgoSource, type ProjectItem } from './catalog';
import { familyOf, genOf, paramLimits, PA_FAMILY_ID, type AssetGen, type GenValues } from './generators';
import { kurzPrefix } from './placement';

/** SAP-Materialnummer: höchstens 40 Zeichen (Basti) */
export const CODE_MAX = 40;
/** Zeichen für Sonderausführung (Text einer NGO an der Position von Hand geändert) */
export const SPECIAL_SUFFIX = '-S';

export type CodePart =
  /** Merker (unsichtbar): neue Vorlage – Kurzzeichen steht NICHT automatisch vorn (0.438) */
  | { id: string; kind: 'free' }
  /** Kurzzeichen des Assets (z. B. VZO) */
  | { id: string; kind: 'kurz' }
  /** Name des Assets (ohne Leer-/Sonderzeichen) */
  | { id: string; kind: 'name' }
  /** Asset-Nr. (z. B. 00012) */
  | { id: string; kind: 'nr' }
  /** Trenner, z. B. „-“ – steht nur zwischen zwei Teilen, die wirklich etwas schreiben */
  | { id: string; kind: 'sep'; text: string }
  /** fester Text */
  | { id: string; kind: 'text'; text: string }
  /** Werkzeugwechselseite des Assets (WWR/WWL) – WWR und WWL sind eigene Maschinen; leer, wenn das Asset keine hat */
  | { id: string; kind: 'ww' }
  /** Variable: Wert, optional mit Kürzel davor/dahinter (z. B. „R“ + 12 → R12) */
  | { id: string; kind: 'var'; name: string; prefix?: string; suffix?: string }
  /** GO (Schalter): Kürzel, wenn eingeschaltet, sonst nichts; fehlt das Kürzel = Kurzzeichen der GO */
  | { id: string; kind: 'go'; name: string; code?: string }
  /**
   * NGO: Auswahl → Kürzel des gewählten Bausteins (codes je Bezeichnung, fehlt = Kurzzeichen des Bausteins),
   * Ja/Nein → Kürzel bei „Ja“, Zahl → Kürzel + Zahl (nur > 0)
   */
  | { id: string; kind: 'ngo'; name: string; code?: string; codes?: Record<string, string>; /** nur diese Bausteine der Gruppe (choiceCodeKey); leer/fehlt = alle */ only?: string[] };

/** Feste ids des Merkers und des Kurzzeichens alter Vorlagen – damit eingefrorene alte Stände gleich bleiben */
const FREE_ID = 'free', KURZ_ID = 'kurz';
/** Alte Vorlage (Kurzzeichen fest vorn) → neue Form mit Kurzzeichen als erstem Baustein; neue bleibt wie sie ist */
export function normCodeParts(parts: CodePart[]): CodePart[] {
  if (parts.some((p) => p.kind === 'free')) return parts;
  return [{ id: FREE_ID, kind: 'free' }, { id: KURZ_ID, kind: 'kurz' }, ...parts];
}
/** Deckt dieser NGO-Baustein den Baustein (Bezeichnung) der Gruppe ab? */
export const covers = (p: Extract<CodePart, { kind: 'ngo' }>, label: string): boolean => !p.only?.length || p.only.includes(choiceCodeKey(label));

export interface CodeTemplate {
  id: string;
  name: string;
  parts: CodePart[];
  /** zugeordnete Assets (id); ein Asset gehört höchstens zu einer Vorlage */
  assets: string[];
}

/** Was eine Maschine für den Code anbietet (nach Name, klein geschrieben) */
export type CodeSlot =
  | { kind: 'var'; name: string; values: (number | string)[]; /** größter/längster möglicher Wert (für die Länge) */ widest: string }
  | { kind: 'go'; name: string; kurz: string }
  | { kind: 'ngo-choice'; name: string; choices: { label: string; kurz: string }[]; multi?: boolean }
  | { kind: 'ngo-bool'; name: string; kurz: string }
  | { kind: 'ngo-number'; name: string; kurz: string; widest: string };

/** Ausgewählte Werte einer Position bzw. die Grundausführung (nach Name, klein geschrieben) */
export type CodeValue =
  | { kind: 'var'; value: number | string }
  | { kind: 'go'; on: boolean; kurz: string }
  | { kind: 'ngo-choice'; label: string; kurz: string }
  /** 0.435: „mehrere wählbar“ – alle gewählten Bausteine, ihre Kürzel stehen hintereinander */
  | { kind: 'ngo-multi'; picks: { label: string; kurz: string }[] }
  | { kind: 'ngo-bool'; on: boolean; kurz: string }
  | { kind: 'ngo-number'; value: number; kurz: string };

export interface CodeInput { kurz: string; name?: string; nr?: string; values: Map<string, CodeValue>; ww?: string; special?: boolean }

export const nameKey = (s: string) => s.trim().toLowerCase();
/** Bezeichnung eines NGO-Bausteins als Schlüssel für die Kürzel der Vorlage */
export const choiceCodeKey = (label: string) => nameKey(firstLine(label));

/** Nur Zeichen, die SAP sicher annimmt: Buchstaben, Ziffern, „-“, „_“, „.“; Groß-/Kleinschreibung bleibt */
export const cleanCodeText = (s: string): string => s.replace(/[^A-Za-z0-9\-_.]/g, '');

/** Zahl im Code: ganze Zahl wie sie ist, Komma wird zu „K“ (5,5 → 5K5) */
export function codeNumber(n: number): string {
  if (!Number.isFinite(n)) return '';
  const r = Math.round(n * 1000) / 1000;
  return String(r).replace('-', 'M').replace('.', 'K');
}

const valueText = (v: number | string): string => (typeof v === 'number' ? codeNumber(v) : cleanCodeText(v));

// ───────────────────────── Was bietet eine Maschine an ─────────────────────────

function genSlots(cfg: AssetGen): CodeSlot[] {
  const fam = familyOf(cfg);
  if (!fam) return [];
  const paVars = cfg.family === PA_FAMILY_ID ? new Map((cfg.pa?.vars ?? []).map((v) => [v.id, v])) : null;
  const out: CodeSlot[] = [];
  for (const p of fam.params) {
    const name = p.label.trim();
    if (!name) continue;
    if (p.kind === 'choice') {
      out.push({ kind: 'var', name, values: p.options.map((o) => o.label), widest: longest(p.options.map((o) => cleanCodeText(o.label))) });
      continue;
    }
    if (p.toggle) { out.push({ kind: 'go', name, kurz: (paVars?.get(p.key)?.kurz ?? '').trim() }); continue; }
    if (p.editable === false && !paVars) continue;
    const { min, max } = paramLimits(p, cfg.params?.[p.key]);
    out.push({ kind: 'var', name, values: [min, max], widest: longest([codeNumber(min), codeNumber(max)]) });
  }
  return out;
}

const longest = (xs: string[]) => xs.reduce((a, b) => (b.length > a.length ? b : a), '');

function ngoSlot(n: Ngo, a?: Pick<Asset, 'ngoChoices'>): CodeSlot {
  if (n.kind === 'choice') {
    const allowed = a?.ngoChoices?.[n.id];
    const list = n.choices.filter((c) => !allowed || allowed.includes(c.id ?? c.label));
    return { kind: 'ngo-choice', name: n.name, choices: list.map((c) => ({ label: firstLine(c.label), kurz: (c.kurz ?? '').trim() })), ...(n.multi ? { multi: true } : {}) };
  }
  if (n.kind === 'bool') return { kind: 'ngo-bool', name: n.name, kurz: (n.kurz ?? '').trim() };
  return { kind: 'ngo-number', name: n.name, kurz: (n.kurz ?? '').trim(), widest: codeNumber(n.max ?? 99) };
}

/** Alle Bausteine, die eine Maschine im Katalog für den Code anbietet (Variablen, GO, NGO) */
export function assetSlots(a: Asset, src: NgoSource): CodeSlot[] {
  const out = a.gen ? genSlots(a.gen) : [];
  for (const n of assetNgos(a, src).filter((x) => a.ngoIds.includes(x.id))) out.push(ngoSlot(n, a));
  return out;
}

// ───────────────────────── Werte einer Position / Grundausführung ─────────────────────────

function genInput(cfg: AssetGen, values: GenValues, into: Map<string, CodeValue>): void {
  const fam = familyOf(cfg);
  if (!fam) return;
  const paVars = cfg.family === PA_FAMILY_ID ? new Map((cfg.pa?.vars ?? []).map((v) => [v.id, v])) : null;
  for (const p of fam.params) {
    const v = values[p.key];
    if (p.kind === 'choice') { into.set(nameKey(p.label), { kind: 'var', value: p.options.find((o) => o.id === v)?.label ?? String(v ?? '') }); continue; }
    if (p.toggle) { into.set(nameKey(p.label), { kind: 'go', on: (Number(v) || 0) >= 0.5, kurz: (paVars?.get(p.key)?.kurz ?? '').trim() }); continue; }
    into.set(nameKey(p.label), { kind: 'var', value: Number(v) || 0 });
  }
}

function ngoInput(n: Ngo, value: unknown, owner: Parameters<typeof defaultNgoValue>[1], into: Map<string, CodeValue>): void {
  const k = nameKey(n.name);
  if (n.kind === 'choice' && n.multi) {
    into.set(k, { kind: 'ngo-multi', picks: selectedChoices(n, value, owner).map((c) => ({ label: firstLine(c.label), kurz: (c.kurz ?? '').trim() })) });
  } else if (n.kind === 'choice') {
    const c = selectedChoice(n, value, owner);
    if (c) into.set(k, { kind: 'ngo-choice', label: firstLine(c.label), kurz: (c.kurz ?? '').trim() });
  } else if (n.kind === 'bool') into.set(k, { kind: 'ngo-bool', on: value === true, kurz: (n.kurz ?? '').trim() });
  else into.set(k, { kind: 'ngo-number', value: Number(value) || 0, kurz: (n.kurz ?? '').trim() });
}

/** Grundausführung eines Assets laut Katalog (Standardwerte, Standard-NGO) – für Vorschau und Doppel-Prüfung */
export function assetInput(a: Asset, src: NgoSource): CodeInput {
  const values = new Map<string, CodeValue>();
  const g = genOf(a);
  if (g) genInput(g.cfg, g.values, values);
  for (const n of assetNgos(a, src).filter((x) => a.ngoIds.includes(x.id))) ngoInput(n, defaultNgoValue(n, a), a, values);
  return { kurz: kurzPrefix(a), name: a.name, nr: a.id, values, ww: a.wwSeite };
}

/** Werte einer platzierten Position (eigene Kopie von Maßen und NGO) */
export function itemInput(it: ProjectItem, a: Asset, src: NgoSource): CodeInput {
  const values = new Map<string, CodeValue>();
  const g = genOf(a, it);
  if (g) genInput(g.cfg, g.values, values);
  const set = itemNgoSet(it, a, src);
  for (const id of set.owner.ngoIds) {
    const n = set.ngos.get(id);
    if (n) ngoInput(n, it.selections[id] ?? defaultNgoValue(n, set.owner), set.owner, values);
  }
  return { kurz: kurzPrefix(a), name: a.name, nr: a.id, values, ww: a.wwSeite, special: isSpecial(it) };
}

/** Sonderausführung: Text eines gewählten NGO-Bausteins wurde an der Position von Hand geändert (ItemNgo.orig) */
function isSpecial(it: ProjectItem): boolean {
  const orig = it.ngo?.orig;
  if (!it.ngo || !orig || !Object.keys(orig).length) return false;
  const owner = { ngoDefaults: it.ngo.defaults };
  for (const n of it.ngo.ngos) {
    if (n.kind !== 'choice') continue;
    for (const c of selectedChoices(n, it.selections[n.id] ?? defaultNgoValue(n, owner), owner)) {
      const was = orig[ngoOrigKey(n.id, c.id ?? c.label)];
      if (was !== undefined && was.trim() !== c.label.trim()) return true;
    }
  }
  return false;
}

// ───────────────────────── Code bilden ─────────────────────────

/** Text eines Bausteins bei diesen Werten ('' = schreibt nichts) */
export function partText(p: CodePart, input: Pick<CodeInput, 'kurz' | 'name' | 'nr' | 'values' | 'ww'>): string {
  if (p.kind === 'text') return cleanCodeText(p.text);
  if (p.kind === 'sep' || p.kind === 'free') return '';
  if (p.kind === 'ww') return cleanCodeText(input.ww ?? '');
  if (p.kind === 'kurz') return cleanCodeText(input.kurz);
  if (p.kind === 'name') return cleanCodeText(input.name ?? '');
  if (p.kind === 'nr') return cleanCodeText(input.nr ?? '');
  const v = input.values.get(nameKey(p.name));
  if (!v) return '';
  if (p.kind === 'var') {
    if (v.kind !== 'var' && v.kind !== 'ngo-number') return '';
    const t = valueText(v.value);
    return t ? cleanCodeText(p.prefix ?? '') + t + cleanCodeText(p.suffix ?? '') : '';
  }
  const own = cleanCodeText(p.code ?? '');
  if (p.kind === 'go') return (v.kind === 'go' || v.kind === 'ngo-bool') && v.on ? own || cleanCodeText(v.kurz) : '';
  // NGO
  if (v.kind === 'ngo-choice') {
    if (!covers(p, v.label)) return '';
    const set = p.codes?.[choiceCodeKey(v.label)];
    return cleanCodeText(set !== undefined ? set : v.kurz);
  }
  if (v.kind === 'ngo-multi') {
    return v.picks.filter((c) => covers(p, c.label)).map((c) => { const set = p.codes?.[choiceCodeKey(c.label)]; return cleanCodeText(set !== undefined ? set : c.kurz); }).join('');
  }
  if (v.kind === 'ngo-bool' || v.kind === 'go') return v.on ? own || cleanCodeText(v.kurz) : '';
  if (v.kind === 'ngo-number') return v.value > 0 ? (own || cleanCodeText(v.kurz)) + codeNumber(v.value) : '';
  return '';
}

/**
 * Code aus Vorlage und Werten. Trenner stehen nur zwischen zwei Teilen, die etwas schreiben
 * (keine doppelten oder hängenden Trenner, wenn z. B. eine GO aus ist). Ohne Vorlage = nur das Kurzzeichen.
 */
export function buildCode(tpl: Pick<CodeTemplate, 'parts'> | undefined, input: CodeInput): string {
  if (!tpl) return cleanCodeText(input.kurz) + (input.special ? SPECIAL_SUFFIX : '');
  let out = '';
  let sep = '';
  for (const p of normCodeParts(tpl.parts)) {
    if (p.kind === 'sep') { if (out) sep = cleanCodeText(p.text); continue; }
    const t = partText(p, input);
    if (!t) continue;
    out += sep + t;
    sep = '';
  }
  return input.special ? out + SPECIAL_SUFFIX : out;
}

/** Längster möglicher Code eines Assets mit dieser Vorlage (Zeichen) – inkl. „-S“ */
export function maxCodeLength(tpl: Pick<CodeTemplate, 'parts'>, a: Asset, src: NgoSource): number {
  const slots = new Map(assetSlots(a, src).map((s) => [nameKey(s.name), s]));
  let len = 0;
  let pendingSep = 0;
  for (const p of normCodeParts(tpl.parts)) {
    if (p.kind === 'sep') { if (len) pendingSep = cleanCodeText(p.text).length; continue; }
    const n = p.kind === 'ww' ? cleanCodeText(a.wwSeite ?? '').length
      : p.kind === 'kurz' ? cleanCodeText(kurzPrefix(a)).length
        : p.kind === 'name' ? cleanCodeText(a.name).length
          : p.kind === 'nr' ? cleanCodeText(a.id).length : partMaxLen(p, slots);
    if (!n) continue;
    len += pendingSep + n;
    pendingSep = 0;
  }
  return len + SPECIAL_SUFFIX.length;
}

function partMaxLen(p: CodePart, slots: Map<string, CodeSlot>): number {
  if (p.kind === 'text') return cleanCodeText(p.text).length;
  if (p.kind === 'sep' || p.kind === 'ww' || p.kind === 'free' || p.kind === 'kurz' || p.kind === 'name' || p.kind === 'nr') return 0;
  const s = slots.get(nameKey(p.name));
  if (!s) return 0;
  const own = p.kind === 'var' ? '' : cleanCodeText(p.code ?? '');
  if (p.kind === 'var') {
    const w = s.kind === 'var' || s.kind === 'ngo-number' ? s.widest : '';
    return w ? cleanCodeText(p.prefix ?? '').length + w.length + cleanCodeText(p.suffix ?? '').length : 0;
  }
  if (s.kind === 'go' || s.kind === 'ngo-bool') return (own || cleanCodeText(s.kurz)).length;
  if (s.kind === 'ngo-choice') {
    const lens = s.choices.filter((c) => p.kind !== 'ngo' || covers(p, c.label))
      .map((c) => cleanCodeText(p.kind === 'ngo' && p.codes?.[choiceCodeKey(c.label)] !== undefined ? p.codes[choiceCodeKey(c.label)] : c.kurz).length);
    // Mehrfachauswahl: alle Kürzel hintereinander
    return s.multi ? lens.reduce((x, y) => x + y, 0) : Math.max(0, ...lens);
  }
  if (s.kind === 'ngo-number') return (own || cleanCodeText(s.kurz)).length + s.widest.length;
  return 0;
}

// ───────────────────────── Prüfungen für den Admin ─────────────────────────

export interface CodeCheck {
  /** Bausteine der Vorlage, die es bei der Maschine nicht gibt (Name) */
  missing: string[];
  /** NGO-Bausteine/GO ohne Kürzel (würden nichts schreiben) */
  noCode: string[];
  /** Baustein-Art passt nicht (z. B. GO-Baustein, aber die Maschine hat eine Variable dieses Namens) */
  wrongKind: string[];
  /** Bausteine einer NGO-Gruppe, die in keinem NGO-Baustein der Vorlage vorkommen („Gruppe: Baustein“) */
  uncovered: string[];
  /** Bausteine einer NGO-Gruppe, die in mehreren NGO-Bausteinen vorkommen */
  twice: string[];
  maxLen: number;
}

/** Prüft eine Vorlage gegen eine Maschine */
export function checkTemplate(tpl: Pick<CodeTemplate, 'parts'>, a: Asset, src: NgoSource): CodeCheck {
  const slots = new Map(assetSlots(a, src).map((s) => [nameKey(s.name), s]));
  const r: CodeCheck = { missing: [], noCode: [], wrongKind: [], uncovered: [], twice: [], maxLen: maxCodeLength(tpl, a, src) };
  /** je NGO-Gruppe: wie oft jeder Baustein abgedeckt ist */
  const hits = new Map<string, Map<string, number>>();
  for (const p of tpl.parts) {
    if (p.kind === 'sep' || p.kind === 'text' || p.kind === 'ww' || p.kind === 'free' || p.kind === 'kurz' || p.kind === 'name' || p.kind === 'nr') continue;
    const s = slots.get(nameKey(p.name));
    if (!s) { r.missing.push(p.name); continue; }
    const ok = p.kind === 'var' ? s.kind === 'var' || s.kind === 'ngo-number'
      : p.kind === 'go' ? s.kind === 'go' || s.kind === 'ngo-bool'
        : s.kind.startsWith('ngo') || s.kind === 'go';
    if (!ok) { r.wrongKind.push(p.name); continue; }
    const own = p.kind !== 'var' ? cleanCodeText(p.code ?? '') : '';
    if ((s.kind === 'go' || s.kind === 'ngo-bool') && !own && !cleanCodeText(s.kurz)) r.noCode.push(p.name);
    if (s.kind === 'ngo-choice' && p.kind === 'ngo') {
      const h = hits.get(nameKey(p.name)) ?? new Map<string, number>();
      hits.set(nameKey(p.name), h);
      for (const c of s.choices) {
        // nicht abgedeckt zählt nur, wenn der Baustein überhaupt ein Kürzel hat (z. B. „Standard“ ohne Kürzel nicht)
        if (!covers(p, c.label)) { if (cleanCodeText(c.kurz)) h.set(c.label, h.get(c.label) ?? 0); continue; }
        h.set(c.label, (h.get(c.label) ?? 0) + 1);
        const set = p.codes?.[choiceCodeKey(c.label)];
        if (!cleanCodeText(set !== undefined ? set : c.kurz)) r.noCode.push(`${p.name}: ${c.label}`);
      }
    }
  }
  for (const [g, h] of hits) {
    const name = slots.get(g)?.name ?? g;
    for (const [label, n] of h) {
      if (n === 0) r.uncovered.push(`${name}: ${label}`);
      else if (n > 1) r.twice.push(`${name}: ${label}`);
    }
  }
  return r;
}

/** Vorlage eines Assets (über die Zuordnung) */
export const templateOfAsset = (id: string, list: CodeTemplate[] | undefined): CodeTemplate | undefined =>
  list?.find((t) => t.assets.includes(id));

/**
 * Doppelte Codes: verschiedene Assets, deren Grundausführung denselben Code ergibt
 * (z. B. zwei VZO mit gleichem Kurzzeichen, aber die Vorlage enthält nichts, was sie unterscheidet).
 * Ergebnis: Code → Asset-ids (nur Codes mit mindestens zwei Assets).
 */
export function duplicateCodes(assets: Asset[], list: CodeTemplate[], src: NgoSource): Map<string, string[]> {
  const by = new Map<string, string[]>();
  for (const a of assets) {
    const code = buildCode(templateOfAsset(a.id, list), assetInput(a, src));
    const k = code.toLowerCase();
    by.set(k, [...(by.get(k) ?? []), a.id]);
  }
  return new Map([...by].filter(([, ids]) => ids.length > 1));
}

/** Gespeicherte Liste bereinigen (fehlerhafte Einträge weg, ein Asset nur in einer Vorlage) */
export function cleanCodeTemplates(raw: unknown): CodeTemplate[] {
  const seen = new Set<string>();
  const out: CodeTemplate[] = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const t = x as Partial<CodeTemplate>;
    if (!t?.id || typeof t.name !== 'string') continue;
    const parts = (Array.isArray(t.parts) ? t.parts : []).filter((p): p is CodePart => !!p && typeof p === 'object' && typeof (p as CodePart).kind === 'string' && typeof (p as CodePart).id === 'string');
    const assets = (Array.isArray(t.assets) ? t.assets : []).filter((id): id is string => typeof id === 'string' && !seen.has(id));
    assets.forEach((id) => seen.add(id));
    out.push({ id: t.id, name: t.name, parts: normCodeParts(parts), assets });
  }
  return out;
}

/**
 * Bausteine der Vorlage an die Assets hängen (nur im Speicher, Asset.codeParts). So friert die Anlage sie mit dem
 * Asset ein (0.400): Ändert der Admin die Vorlage, bleiben fertige Codes, bis man das Katalog-Update übernimmt.
 */
export function withCodeParts(assets: Asset[], list: CodeTemplate[] | undefined): Asset[] {
  if (!list?.length) return assets;
  const by = new Map<string, CodePart[]>();
  for (const t of list) for (const id of t.assets) by.set(id, normCodeParts(t.parts));
  // eigene Regel im Asset (0.440) geht vor
  return assets.map((a) => (!a.codeParts && by.has(a.id) ? { ...a, codeParts: by.get(a.id) } : a));
}

/** Maschinencode einer platzierten Position (Vorlage aus dem – ggf. eingefrorenen – Asset) */
export const itemCode = (it: ProjectItem, a: Asset, src: NgoSource): string =>
  buildCode(a.codeParts ? { parts: a.codeParts } : undefined, itemInput(it, a, src));
