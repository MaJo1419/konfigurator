/**
 * Platzieren in der Anlage: Kurzzeichen, Raster.
 * Reine Rechenregeln, keine Grafik.
 */
import type { Asset, NgoSource, ProjectItem } from './catalog';
import { itemOptions, optTagId } from './option-tags';
import { TWIN_MARK, twinStates } from './twin';

/** Raster beim Ziehen (mm) */
/** 0.432 (Basti): auch 1, 5 und 240 mm */
export const GRID_STEPS = [1, 5, 10, 25, 50, 100, 240, 250, 500, 1000] as const;

/** Kurzzeichen-Vorsilbe eines Assets: eigenes Kurzzeichen, sonst das Typ-Kürzel */
export function kurzPrefix(a: Pick<Asset, 'kurz' | 'type'> | undefined): string {
  return a?.kurz?.trim() || a?.type || 'E';
}

/**
 * Erlaubte Schreibweise für Kurzzeichen: 1–6 Buchstaben, Groß-/Kleinschreibung bleibt genau wie eingegeben
 * (genormte Kurzzeichen wie Se, Zv). Keine Ziffern, die Nummer in der Anlage kommt automatisch.
 */
export function normalizeKurz(raw: string): string {
  return raw.replace(/[^A-Za-zÄÖÜäöüß]/g, '').slice(0, 6);
}

/**
 * Kurzzeichen aller Positionen, z. B. RT1, RT2, MA1.
 * Gezählt wird je Vorsilbe in der Reihenfolge der Positionen; wird eine gelöscht, rücken die folgenden nach.
 * 0.120: Kurzzeichen von Hand (`ProjectItem.tag`, z. B. „Ar7“) bleibt stehen; die Automatik überspringt
 * Nummern, die schon vergeben sind.
 * 0.228 (Basti): die folgenden automatischen Kurzzeichen derselben Vorsilbe zählen ab der Nummer von Hand weiter
 * (RT1, [RT5 von Hand], RT6, RT7 …) – wie bei den Positionsnummern. Kleinere Nummer von Hand (z. B. RT4 → RT2):
 * die anderen rücken aus, es gibt kein Kurzzeichen doppelt.
 * 0.230 (Basti): Zusatzbuchstabe nach der Zahl bleibt in der Zahlenlogik: Ar1, Ar2a, Ar2b, Ar3. Ar2a und Ar2b dürfen
 * nebeneinander stehen (nur genau gleiche Kurzzeichen sind doppelt); die Automatik vergibt die Zahl 2 dann nicht noch einmal.
 * 0.231 (Basti): eigene Vorsilbe ohne Zahl (`tag` = „Av“) – die Position zählt automatisch in der Reihe Av1, Av2 … mit
 * und rückt beim Löschen/Umbenennen nach wie jede automatische.
 */
export function itemLabels(items: ProjectItem[], byId: Map<string, Asset>, src?: NgoSource): Map<string, string> {
  // 0.250 (Basti): Optionen (GO/NGO) mit eigenem Kurzzeichen zählen in derselben Logik mit – direkt hinter ihrer Maschine,
  // Kennung „<uid>#<Option>“ (siehe option-tags.ts)
  // 0.356 (Basti): Spiegelung einer Spiegel-Variante zählt nicht selbst – sie bekommt das Kurzzeichen ihres Ursprungs
  // (bei „beide“ mit Strich: Ar1′), siehe domain/twin.ts
  const twins = twinStates(items);
  const slots: { id: string; tag?: string; prefix: string }[] = [];
  for (const it of items) {
    if (twins.get(it.uid)?.mirror) continue;
    const a = byId.get(it.assetId);
    slots.push({ id: it.uid, tag: it.tag, prefix: kurzPrefix(a) });
    for (const o of itemOptions(it, a, src)) slots.push({ id: optTagId(it.uid, o.key), tag: it.optTags?.[o.key], prefix: o.kurz });
  }
  const out = slotLabels(slots);
  for (const it of items) {
    const st = twins.get(it.uid);
    if (!st?.mirror) continue;
    const mark = st.mode === 'ghost' ? TWIN_MARK : '';
    const own = out.get(st.partner);
    if (own !== undefined) out.set(it.uid, own + mark);
    for (const o of itemOptions(it, byId.get(it.assetId), src)) {
      const l = out.get(optTagId(st.partner, o.key));
      out.set(optTagId(it.uid, o.key), (l ?? o.kurz) + (l ? mark : ''));
    }
  }
  return out;
}

/** Zählweise für Maschinen und Optionen gemeinsam (siehe itemLabels) */
function slotLabels(slots: { id: string; tag?: string; prefix: string }[]): Map<string, string> {
  /** belegte Zahlen je Vorsilbe, z. B. „ar|2“ – auch durch Ar2a */
  const used = new Set<string>();
  for (const it of slots) { const t = tagParts(it.tag?.trim() ?? ''); if (t) used.add(`${t.prefix.toLowerCase()}|${t.num}`); }
  const count = new Map<string, number>();
  const out = new Map<string, string>();
  for (const it of slots) {
    const own = it.tag?.trim();
    if (own && !isPrefixOnly(own)) {
      out.set(it.id, own);
      const t = tagParts(own);
      if (t) { const k = t.prefix.toLowerCase(); count.set(k, Math.max(count.get(k) ?? 0, t.num)); }
      continue;
    }
    const p = own || it.prefix;
    const k = p.toLowerCase();
    let n = (count.get(k) ?? 0) + 1;
    while (used.has(`${k}|${n}`)) n++;
    count.set(k, n);
    used.add(`${k}|${n}`);
    out.set(it.id, `${p}${n}`);
  }
  return out;
}

/** 0.231: Kurzzeichen nur aus Buchstaben (z. B. „Av“) = eigene Vorsilbe, Nummer kommt automatisch */
export const isPrefixOnly = (tag: string) => /^[A-Za-zÄÖÜäöüß]+$/.test(tag);

/** 0.230: Kurzzeichen zerlegen: Vorsilbe, Zahl, Zusatz – „Ar2a“ → Ar / 2 / a. Ohne Zahl: null */
export function tagParts(tag: string): { prefix: string; num: number; suffix: string } | null {
  // 0.262: bei „Zv4 VS“ (Leerzeichen/Zeilenumbruch) zählt nur das erste Wort
  const m = /^(.*?)(\d+)([A-Za-zÄÖÜäöüß]*)$/.exec(tag.trim().split(/\s/)[0] ?? '');
  return m ? { prefix: m[1], num: Number(m[2]), suffix: m[3] } : null;
}

/**
 * 0.120: Kurzzeichen von Hand bereinigen: Buchstaben, Ziffern, „-“ „_“ „.“. Leer = automatisch.
 * 0.262 (Basti): auch Leerzeichen und Zeilenumbruch („Zv4“ + neue Zeile „VS“), höchstens 3 Zeilen, 24 Zeichen.
 */
export function normalizeTag(raw: string): string {
  return raw.replace(/\r/g, '').split('\n')
    .map((l) => l.replace(/[^A-Za-z0-9ÄÖÜäöüß\-_. \t]/g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean).slice(0, 3).join('\n').slice(0, 24);
}
/** 0.262 Kurzzeichen in einer Zeile (Listen, Tabellen) */
export const tagLine = (tag: string) => tag.replace(/\s*\n\s*/g, ' ');

/** Wert auf das Raster runden (Raster ≤ 0 = auf 1 mm) */
export function snapTo(v: number, step: number): number {
  const s = step > 0 ? step : 1;
  return Math.round(v / s) * s;
}

/** Drehung auf 0 … 359 bringen */
export const normRot = (r: number) => ((Math.round(r) % 360) + 360) % 360;
