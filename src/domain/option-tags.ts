/**
 * 0.250 (Basti): Kurzzeichen für Optionen – GO (Schalter einer eigenen PA) und NGO (Baustein einer NGO-Vorlage)
 * können ein eigenes Kurzzeichen haben, z. B. „Me“ für die Höhenüberwachung am Ar. Ist die Option bei einer Position
 * eingeschaltet bzw. gewählt, zählt sie in derselben Kurzzeichen-Logik wie die Maschinen mit (Me1, Me2 …,
 * siehe itemLabels in placement.ts): Nachrücken beim Löschen, von Hand umbenennen, Zusatzbuchstabe, eigene Vorsilbe.
 * Reine Rechenregeln, keine Grafik.
 */
import { assetNgos, defaultNgoValue, firstLine, itemNgoSet, selectedChoice, selectedChoices, choiceKey, type Asset, type Ngo, type NgoSource, type ProjectItem } from './catalog';
import { genOf, PA_FAMILY_ID } from './generators';

/** Eine eingeschaltete Option mit Kurzzeichen an einer Position */
export interface ItemOption {
  /** Schlüssel je Position: „go:<Variable>“ oder „ngo:<NGO>“ */
  key: string;
  /** Kurzzeichen-Vorsilbe aus dem Katalog, z. B. „Me“ */
  kurz: string;
  /** Name der Option, z. B. „Höhenüberwachung“ */
  name: string;
  go?: boolean;
}

/** Trenner zwischen Position und Option in einer Kurzzeichen-Kennung: „<uid>#ngo:abc“ */
export const OPT_SEP = '#';
export const optTagId = (uid: string, key: string) => `${uid}${OPT_SEP}${key}`;
/** Kennung zerlegen: Maschine (nur uid) oder Option (uid + Schlüssel) */
export function splitTagId(id: string): { uid: string; key?: string } {
  const i = id.indexOf(OPT_SEP);
  return i < 0 ? { uid: id } : { uid: id.slice(0, i), key: id.slice(i + 1) };
}

const clean = (s?: string) => (s ?? '').trim();

/**
 * Optionen einer Position, die ein Kurzzeichen bekommen: eingeschaltete GO, gewählte NGO-Bausteine, NGO „Ja“
 * und NGO-Zahlen > 0 – jeweils nur, wenn im Katalog ein Kurzzeichen eingetragen ist.
 * Das Kurzzeichen kommt live aus dem Katalog (Katalog-Pflege wirkt sofort), sonst aus der Kopie der Position.
 */
export function itemOptions(it: ProjectItem, a: Asset | undefined, src?: NgoSource): ItemOption[] {
  if (!a) return [];
  const out: ItemOption[] = [];
  // GO = Schalter-Variablen einer eigenen PA
  const g = genOf(a, it);
  if (g && g.cfg.family === PA_FAMILY_ID && g.cfg.pa) {
    const live = new Map((a.gen?.pa?.vars ?? []).map((v) => [v.id, v]));
    for (const v of g.cfg.pa.vars) {
      if (!v.toggle || (Number(g.values[v.id]) || 0) < 0.5) continue;
      const kurz = clean(live.has(v.id) ? live.get(v.id)!.kurz : v.kurz);
      if (kurz) out.push({ key: `go:${v.id}`, kurz, name: clean(v.name) || 'GO', go: true });
    }
  }
  // NGO
  if (src) {
    const set = itemNgoSet(it, a, src);
    const live = new Map(assetNgos(a, src).map((n) => [n.id, n]));
    for (const id of set.owner.ngoIds) {
      const n = set.ngos.get(id);
      if (!n) continue;
      const ln: Ngo | undefined = live.get(id);
      const v = it.selections[id] ?? defaultNgoValue(n, set.owner);
      let kurz = '', name = n.name;
      if (n.kind === 'choice' && n.multi) {
        // 0.435: mehrere wählbar – jeder gewählte Baustein mit Kurzzeichen zählt einzeln
        for (const c of selectedChoices(n, v, set.owner)) {
          const lc = ln?.kind === 'choice' ? ln.choices.find((x) => choiceKey(x) === choiceKey(c)) : undefined;
          const k = clean(lc ? lc.kurz : c.kurz);
          if (k) out.push({ key: `ngo:${id}:${choiceKey(c)}`, kurz: k, name: firstLine(c.label) || n.name });
        }
        continue;
      } else if (n.kind === 'choice') {
        const c = selectedChoice(n, v, set.owner);
        if (!c) continue;
        const lc = ln?.kind === 'choice' ? ln.choices.find((x) => choiceKey(x) === choiceKey(c)) : undefined;
        kurz = clean(lc ? lc.kurz : c.kurz);
        name = firstLine(c.label) || n.name;
      } else if (n.kind === 'bool') {
        if (v !== true) continue;
        kurz = clean(ln ? (ln.kind === 'bool' ? ln.kurz : '') : n.kurz);
      } else {
        if (!(Number(v) > 0)) continue;
        kurz = clean(ln ? (ln.kind === 'number' ? ln.kurz : '') : n.kurz);
      }
      if (kurz) out.push({ key: `ngo:${id}`, kurz, name });
    }
  }
  return out;
}

/** Kurzzeichen von Hand einer Maschine (ohne key) oder einer Option */
export const tagOf = (it: Pick<ProjectItem, 'tag' | 'optTags'>, key?: string): string | undefined =>
  (key ? it.optTags?.[key] : it.tag);

/** Kurzzeichen von Hand setzen (undefined = wieder automatisch), liefert die geänderten Felder der Position */
export function withTag(it: Pick<ProjectItem, 'tag' | 'optTags'>, key: string | undefined, tag: string | undefined): Pick<ProjectItem, 'tag' | 'optTags'> {
  if (!key) return { tag, optTags: it.optTags };
  const optTags = { ...(it.optTags ?? {}) };
  if (tag) optTags[key] = tag; else delete optTags[key];
  return { tag: it.tag, optTags: Object.keys(optTags).length ? optTags : undefined };
}
