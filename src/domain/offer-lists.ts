/**
 * 0.129 Technische Listen im Angebot (Basti, 2026-11-13): je Infofeld eine Liste
 * (Motorleistung, Schmierstellen, Achsen, Transportfläche …), automatisch aus den Infofeldern
 * der Maschinen und der gewählten Optionen (NGO). Neues Infofeld = automatisch eine neue Liste.
 * Zahlen: einzeln, je Bereich und gesamt summiert. Text: nur aufgeführt.
 * Reine Rechenregeln, keine Grafik und kein Firebase.
 */
import { choiceKey, defaultNgoValue, firstLine, kennung, itemNgoSet, selectedChoices, type Asset, type AssetType, type FieldDef, type InfoValues, type Ngo, type NgoChoice, type NgoSet, type NgoTemplate, type ProjectItem } from './catalog';
import { areaGroups, type Area } from './areas';
import type { Offer } from './offer';

export interface InfoListRow {
  uid: string;
  /** 010, 020 … */
  pos: string;
  /** Kurzzeichen, z. B. ZD1 */
  label: string;
  /** Maschine (Kennung) */
  machine: string;
  /** leer = Wert der Maschine selbst, sonst die Option, z. B. „Motoren: Motor 5,5 kW“ */
  option: string;
  value: number | string;
  /** 0.130 nur bei „je Stück“: Anzahl und Wert je Stück (value = Anzahl × je Stück) */
  qty?: number;
  each?: number;
}

export interface InfoListSection {
  title: string;
  color: string;
  rows: InfoListRow[];
  /** nur bei Zahlen */
  total: number;
}

export interface InfoList {
  key: string;
  label: string;
  unit?: string;
  numeric: boolean;
  /** 0.130: Wert je Stück – Bezeichnung des Stückzahl-Felds (z. B. „Anzahl Motoren“) */
  perLabel?: string;
  rows: InfoListRow[];
  /** nur bei Zahlen: Summe aller Zeilen */
  total: number;
  /** Bereiche mit Zwischensumme (nur wenn nach Bereichen gegliedert) */
  sections?: InfoListSection[];
}

type Cat = { assets: Asset[]; fields: FieldDef[]; ngos?: Ngo[]; ngoTemplates?: NgoTemplate[]; types: AssetType[] };

/** Ist ein Wert gesetzt? (0 und leerer Text zählen nicht) */
const has = (v: unknown, numeric: boolean): boolean =>
  numeric ? Number.isFinite(Number(v)) && Number(v) !== 0 && v !== '' && v !== null && v !== undefined : typeof v === 'string' ? !!v.trim() : v !== undefined && v !== null && v !== '';

/** Zahlwert einer Maschine: eigener Wert + Bestandteile × Menge (wie beim Preis) */
function assetNumber(a: Asset, key: string, byId: Map<string, Asset>, seen = new Set<string>()): number {
  if (seen.has(a.id)) return 0;
  seen.add(a.id);
  let sum = Number(a.fields?.[key]) || 0;
  for (const c of a.components ?? []) {
    const child = byId.get(c.assetId);
    if (child) sum += c.qty * assetNumber(child, key, byId, new Set(seen));
  }
  return sum;
}

/**
 * 0.130 je Stück: Anzahl und Gesamtwert einer Maschine (Gruppen: Bestandteile × Menge).
 * Ohne Anzahl gilt 1 Stück.
 */
function assetPer(a: Asset, key: string, per: string, byId: Map<string, Asset>, seen = new Set<string>()): { qty: number; total: number } {
  if (seen.has(a.id)) return { qty: 0, total: 0 };
  seen.add(a.id);
  const each = Number(a.fields?.[key]) || 0;
  const q = each ? Number(a.fields?.[per]) || 1 : 0;
  let qty = q, total = q * each;
  for (const c of a.components ?? []) {
    const child = byId.get(c.assetId);
    if (!child) continue;
    const r = assetPer(child, key, per, byId, new Set(seen));
    qty += c.qty * r.qty; total += c.qty * r.total;
  }
  return { qty, total };
}

/** gewählte Optionen einer Position mit ihren Infowerten */
interface PickedOption { text: string; fields: InfoValues }

/**
 * Infowerte einer gewählten Option. In der Anlage liegt eine Kopie der NGO (Stand beim Platzieren);
 * Werte, die der Admin später eingetragen hat, kommen aus dem Katalog (gleiche NGO-id und Eintrag).
 */
function pickedOptions(selections: Record<string, unknown>, set: NgoSet, live: Map<string, Ngo>): PickedOption[] {
  const out: PickedOption[] = [];
  for (const id of set.owner.ngoIds) {
    const n = set.ngos.get(id);
    if (!n) continue;
    const v = selections[id] ?? defaultNgoValue(n, set.owner);
    const cat = live.get(id);
    if (n.kind === 'choice') {
      for (const c of selectedChoices(n, v, set.owner)) {
        const fromCat: NgoChoice | undefined = cat?.kind === 'choice' ? cat.choices.find((x) => choiceKey(x) === choiceKey(c)) : undefined;
        const fields = { ...(fromCat?.fields ?? {}), ...(c.fields ?? {}) };
        if (Object.keys(fields).length) out.push({ text: `${n.name}: ${firstLine(c.label)}`, fields });
      }
    } else if (n.kind === 'bool') {
      if (v !== true) continue;
      const fields = { ...(cat?.kind === 'bool' ? cat.fields ?? {} : {}), ...(n.fields ?? {}) };
      if (Object.keys(fields).length) out.push({ text: n.name, fields });
    }
  }
  return out;
}

/** alle NGO des Katalogs nach id (Vorlagen, Maschinenarten, alte globale Liste) */
function liveNgos(c: Cat): Map<string, Ngo> {
  const m = new Map<string, Ngo>();
  for (const n of c.ngos ?? []) m.set(n.id, n);
  for (const t of c.types) for (const n of t.ngos ?? []) m.set(n.id, n);
  for (const t of c.ngoTemplates ?? []) for (const n of t.ngos ?? []) m.set(n.id, n);
  return m;
}

/**
 * Alle technischen Listen der Anlage in der Reihenfolge der Infofelder.
 * Nur Infofelder mit mindestens einem Wert (Maschine oder gewählte Option) ergeben eine Liste.
 * `areas` gesetzt = je Bereich Zwischensumme.
 */
export function infoLists(offer: Offer, items: ProjectItem[], c: Cat, areas?: Area[]): InfoList[] {
  const byId = new Map(c.assets.map((a) => [a.id, a]));
  const itemByUid = new Map(items.map((it) => [it.uid, it]));
  const live = liveNgos(c);
  const options = new Map<string, PickedOption[]>();
  for (const p of offer.positions) {
    const it = itemByUid.get(p.uid);
    if (it) options.set(p.uid, pickedOptions(it.selections ?? {}, itemNgoSet(it, p.asset, c), live));
  }
  const groups = areas?.length ? areaGroups(items, areas) : [];
  const out: InfoList[] = [];
  for (const f of [...c.fields].sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label))) {
    const numeric = f.type === 'number';
    const perDef = numeric && f.per ? c.fields.find((x) => x.key === f.per && x.type === 'number') : undefined;
    const rows: InfoListRow[] = [];
    for (const p of offer.positions) {
      const base = { uid: p.uid, pos: p.pos, label: p.label, machine: kennung(p.asset) };
      if (perDef) {
        // 0.130: Anzahl × je Stück
        const m = assetPer(p.asset, f.key, perDef.key, byId);
        if (m.total) rows.push({ ...base, option: '', value: m.total, qty: m.qty, each: m.total / m.qty });
        for (const o of options.get(p.uid) ?? []) {
          const each = Number(o.fields[f.key]) || 0;
          if (!each) continue;
          const qty = Number(o.fields[perDef.key]) || 1;
          rows.push({ ...base, option: o.text, value: qty * each, qty, each });
        }
        continue;
      }
      const own = numeric ? assetNumber(p.asset, f.key, byId) : p.asset.fields?.[f.key];
      if (has(own, numeric)) rows.push({ ...base, option: '', value: numeric ? Number(own) : String(own).trim() });
      for (const o of options.get(p.uid) ?? []) {
        const v = o.fields[f.key];
        if (has(v, numeric)) rows.push({ ...base, option: o.text, value: numeric ? Number(v) : String(v).trim() });
      }
    }
    if (!rows.length) continue;
    const sum = (rs: InfoListRow[]) => (numeric ? rs.reduce((s, r) => s + (Number(r.value) || 0), 0) : 0);
    let sections: InfoListSection[] | undefined;
    if (groups.length) {
      sections = groups.map((g) => {
        const set = new Set(g.uids);
        const rs = rows.filter((r) => set.has(r.uid));
        return { title: g.title, color: g.area.color, rows: rs, total: sum(rs) };
      }).filter((s) => s.rows.length);
      // Positionen ohne Bereich (sollte es nicht geben) hinten anhängen
      const inAny = new Set(sections.flatMap((s) => s.rows));
      const rest = rows.filter((r) => !inAny.has(r));
      if (rest.length) sections.push({ title: 'Ohne Bereich', color: '#57606a', rows: rest, total: sum(rest) });
    }
    out.push({ key: f.key, label: f.label, ...(f.unit ? { unit: f.unit } : {}), numeric, ...(perDef ? { perLabel: perDef.label } : {}), rows, total: sum(rows), ...(sections ? { sections } : {}) });
  }
  return out;
}
