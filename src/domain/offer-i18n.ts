/**
 * 0.413 (Basti): Angebot mehrsprachig – immer Deutsch, dazu wahlweise ein zweites Dokument in EN/FR/ES/SV.
 *
 * Übersetzt wird über Wörterbücher mit dem deutschen Text als Schlüssel:
 *  - `sys`: feste Wörter, die der Konfigurator selbst schreibt („Zusammenfassung“, „Seite {0} von {1}“ …).
 *    Vorbelegt hier im Code (SYS), im Admin je Wort änderbar (gespeichert wird nur die Änderung).
 *  - `cat`: Katalog- und Layout-Texte (Maschinennamen, Infotexte, Optionen, Infofelder, Spaltenköpfe …),
 *    pflegt der Admin selbst. Leer = deutscher Text bleibt (z. B. VZO, VM45).
 * Fehlt eine Übersetzung, bleibt der deutsche Text stehen und wird als „fehlt“ gemerkt (Hinweis beim Erstellen).
 * Zahlen/Datum je Sprache (Euro bleibt Euro).
 */

export type Lang = 'de' | 'en' | 'fr' | 'es' | 'sv';
export type ForeignLang = Exclude<Lang, 'de'>;
export const LANGS: { code: ForeignLang; name: string; locale: string; flag: string }[] = [
  { code: 'en', name: 'Englisch', locale: 'en-GB', flag: 'EN' },
  { code: 'fr', name: 'Französisch', locale: 'fr-FR', flag: 'FR' },
  { code: 'es', name: 'Spanisch', locale: 'es-ES', flag: 'ES' },
  { code: 'sv', name: 'Schwedisch', locale: 'sv-SE', flag: 'SV' },
];
export const isForeign = (v: unknown): v is ForeignLang => LANGS.some((l) => l.code === v);
export const langName = (l: Lang) => (l === 'de' ? 'Deutsch' : LANGS.find((x) => x.code === l)?.name ?? l);
export const localeOf = (l: Lang) => (l === 'de' ? 'de-DE' : LANGS.find((x) => x.code === l)?.locale ?? 'de-DE');

/** Wörterbuch einer Sprache (Firestore settings/offerLang_<code>) */
export interface LangDict {
  sys: Record<string, string>;
  cat: Record<string, string>;
  /** 0.415: Übersetzung von geändertem deutschen Text übernommen – neuer deutscher Text → bisheriger deutscher Text (zu prüfen) */
  check?: Record<string, string>;
}
export const emptyDict = (): LangDict => ({ sys: {}, cat: {} });

const strMap = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === 'string' && x.trim() && k.trim()) out[k] = x;
  return out;
};
export function cleanLangDict(v: unknown): LangDict {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const check = strMap(o.check);
  return { sys: strMap(o.sys), cat: strMap(o.cat), ...(Object.keys(check).length ? { check } : {}) };
}

/** 0.415: deutscher Text wurde geändert (von → nach) */
export interface TextMove { from: string; to: string }
const nk = (s: string | undefined) => (s ?? '').replace(/\r\n?/g, '\n').trim();
/** Änderung als Umzug, wenn sich wirklich etwas geändert hat */
export function textMove(from: string | undefined, to: string | undefined): TextMove[] {
  const f = nk(from), t = nk(to);
  return f && t && f !== t ? [{ from: f, to: t }] : [];
}
/**
 * Übersetzungen zum neuen deutschen Text mitnehmen und als „zu prüfen“ markieren.
 * Die alte Übersetzung bleibt stehen (derselbe Text kann noch woanders vorkommen). true = geändert.
 */
export function applyMoves(d: LangDict, moves: TextMove[]): boolean {
  let changed = false;
  for (const m of moves) {
    const old = d.cat[m.from];
    if (old === undefined || d.cat[m.to] !== undefined) continue;
    d.cat[m.to] = old;
    d.check = { ...d.check, [m.to]: d.check?.[m.from] ?? m.from };
    changed = true;
  }
  return changed;
}
/** geänderte Namen und Auswahl-Einträge von NGOs (gleiche Id bzw. gleiche Stelle in der Liste) */
export function ngoMoves(
  before: { id: string; name: string; choices?: { id?: string; label: string }[] }[],
  after: { id: string; name: string; choices?: { id?: string; label: string }[] }[],
): TextMove[] {
  const out: TextMove[] = [];
  for (const n of after) {
    const o = before.find((x) => x.id === n.id);
    if (!o) continue;
    out.push(...textMove(o.name, n.name));
    const oc = o.choices ?? [], nc = n.choices ?? [];
    nc.forEach((c, i) => {
      const prev = (c.id ? oc.find((x) => x.id === c.id) : undefined) ?? (oc.length === nc.length ? oc[i] : undefined);
      if (prev) out.push(...textMove(prev.label, c.label));
    });
  }
  return out;
}

type Tr = Partial<Record<ForeignLang, string>>;
const tr = (en: string, fr: string, es: string, sv: string): Tr => ({ en, fr, es, sv });

/** feste Wörter – deutscher Text (mit {0}, {1} … als Platzhalter) → Übersetzungen */
export const SYS: Record<string, Tr> = {
  // allgemein
  'Angebot': tr('Quotation', 'Offre', 'Oferta', 'Offert'),
  'Kapazität': tr('Capacity', 'Capacité', 'Capacidad', 'Kapacitet'),
  'Seite {0} von {1}': tr('Page {0} of {1}', 'Page {0} sur {1}', 'Página {0} de {1}', 'Sida {0} av {1}'),
  'Datum': tr('Date', 'Date', 'Fecha', 'Datum'),
  'Erstellt mit': tr('Created with', 'Créé avec', 'Creado con', 'Skapad med'),
  'Konfigurator': tr('Configurator', 'Configurateur', 'Configurador', 'Konfigurator'),
  'Layout': tr('Layout', 'Plan', 'Plano', 'Layout'),
  'Anlage': tr('Plant', 'Installation', 'Instalación', 'Anläggning'),
  'Keine Abschnitte gewählt.': tr('No sections selected.', 'Aucune section sélectionnée.', 'No se ha seleccionado ninguna sección.', 'Inga avsnitt valda.'),
  'Keine Zeichnung (Anlage ohne 3D-Modelle)': tr('No drawing (plant without 3D models)', 'Pas de dessin (installation sans modèles 3D)', 'Sin dibujo (instalación sin modelos 3D)', 'Ingen ritning (anläggning utan 3D-modeller)'),
  // Abschnitte
  'Zusammenfassung': tr('Summary', 'Récapitulatif', 'Resumen', 'Sammanfattning'),
  'Positionsübersicht': tr('Item overview', 'Aperçu des positions', 'Resumen de posiciones', 'Positionsöversikt'),
  'Gesamtansicht': tr('General view', 'Vue d’ensemble', 'Vista general', 'Översiktsvy'),
  'Anlage mit Positionsnummern': tr('Plant with item numbers', 'Installation avec numéros de position', 'Instalación con números de posición', 'Anläggning med positionsnummer'),
  'Positionen im Detail': tr('Items in detail', 'Positions en détail', 'Posiciones en detalle', 'Positioner i detalj'),
  'Position': tr('item', 'position', 'posición', 'position'),
  'Positionen': tr('items', 'positions', 'posiciones', 'positioner'),
  'Bereiche': tr('Areas', 'Zones', 'Zonas', 'Områden'),
  'Bereich': tr('Area', 'Zone', 'Zona', 'Område'),
  // Preise
  'Gesamtpreis netto': tr('Total price net', 'Prix total net', 'Precio total neto', 'Totalpris netto'),
  'Maschinen': tr('Machines', 'Machines', 'Máquinas', 'Maskiner'),
  'Optionen': tr('Options', 'Options', 'Opciones', 'Tillval'),
  'Preise': tr('Prices', 'Prix', 'Precios', 'Priser'),
  'Summe netto': tr('Total net', 'Total net', 'Total neto', 'Summa netto'),
  'Summe netto ({0})': tr('Total net ({0})', 'Total net ({0})', 'Total neto ({0})', 'Summa netto ({0})'),
  // 0.431 Montage/Elektrik
  'Summe Mechanik': tr('Total mechanical', 'Total mécanique', 'Total mecánica', 'Summa mekanik'),
  'Summe Mechanik ({0})': tr('Total mechanical ({0})', 'Total mécanique ({0})', 'Total mecánica ({0})', 'Summa mekanik ({0})'),
  'Montage': tr('Installation', 'Montage', 'Montaje', 'Montage'),
  'Elektrik': tr('Electrical', 'Électricité', 'Electricidad', 'El'),
  '{0} ({1} % vom Mechanik-Angebot)': tr('{0} ({1} % of mechanical quotation)', '{0} ({1} % de l’offre mécanique)', '{0} ({1} % de la oferta mecánica)', '{0} ({1} % av mekanikofferten)'),
  'Gesamtsumme netto': tr('Grand total net', 'Total général net', 'Total general neto', 'Totalsumma netto'),
  'Zwischensumme {0}': tr('Subtotal {0}', 'Sous-total {0}', 'Subtotal {0}', 'Delsumma {0}'),
  'Summe {0}': tr('Total {0}', 'Total {0}', 'Total {0}', 'Summa {0}'),
  'Gesamt {0}': tr('Total {0}', 'Total {0}', 'Total {0}', 'Totalt {0}'),
  'Maschinenpreis': tr('Machine price', 'Prix machine', 'Precio de la máquina', 'Maskinpris'),
  'Gesamtpreis': tr('Total price', 'Prix total', 'Precio total', 'Totalpris'),
  'Gesamtpreis Pos. {0}': tr('Total price item {0}', 'Prix total pos. {0}', 'Precio total pos. {0}', 'Totalpris pos. {0}'),
  'Gesamtpreis Pos. {Pos}': tr('Total price item {Pos}', 'Prix total pos. {Pos}', 'Precio total pos. {Pos}', 'Totalpris pos. {Pos}'),
  'Technik gesamt': tr('Technical totals', 'Totaux techniques', 'Totales técnicos', 'Teknik totalt'),
  'Keine Verkaufs-Infos eingetragen.': tr('No sales information entered.', 'Aucune information commerciale saisie.', 'No se han introducido datos de venta.', 'Ingen säljinformation angiven.'),
  '{0} Position(en) ohne Maschine im Katalog wurden weggelassen.': tr('{0} item(s) without a machine in the catalogue were omitted.', '{0} position(s) sans machine au catalogue ont été omises.', 'Se omitieron {0} posición(es) sin máquina en el catálogo.', '{0} position(er) utan maskin i katalogen utelämnades.'),
  // Tabellen
  'Pos.': tr('Item', 'Pos.', 'Pos.', 'Pos.'),
  'Pos. {0}': tr('Item {0}', 'Pos. {0}', 'Pos. {0}', 'Pos. {0}'),
  'Pos. {Pos}': tr('Item {Pos}', 'Pos. {Pos}', 'Pos. {Pos}', 'Pos. {Pos}'),
  'Kurzz.': tr('Code', 'Code', 'Código', 'Kod'),
  'Maschine': tr('Machine', 'Machine', 'Máquina', 'Maskin'),
  'Gesamt': tr('Total', 'Total', 'Total', 'Totalt'),
  'Bild': tr('Picture', 'Image', 'Imagen', 'Bild'),
  'Name': tr('Name', 'Nom', 'Nombre', 'Namn'),
  'Beschreibung': tr('Description', 'Description', 'Descripción', 'Beskrivning'),
  'Maschine €': tr('Machine €', 'Machine €', 'Máquina €', 'Maskin €'),
  'Optionen €': tr('Options €', 'Options €', 'Opciones €', 'Tillval €'),
  'Gesamt €': tr('Total €', 'Total €', 'Total €', 'Totalt €'),
  'keine Optionen gewählt': tr('no options selected', 'aucune option choisie', 'ninguna opción seleccionada', 'inga tillval valda'),
  'kein Vorschaubild\n(kein 3D-Modell)': tr('no preview\n(no 3D model)', 'pas d’aperçu\n(pas de modèle 3D)', 'sin vista previa\n(sin modelo 3D)', 'ingen förhandsbild\n(ingen 3D-modell)'),
  'Schutzzaun': tr('Safety fence', 'Clôture de protection', 'Valla de protección', 'Skyddsstängsel'),
  'Sicherheitszaun': tr('Safety fence', 'Clôture de sécurité', 'Valla de seguridad', 'Säkerhetsstängsel'),
  'Übergänge und Laufwege': tr('Crossings and walkways', 'Passerelles et passages', 'Pasarelas y pasillos', 'Övergångar och gångvägar'),
  // technische Listen
  'Eintrag': tr('entry', 'entrée', 'entrada', 'post'),
  'Einträge': tr('entries', 'entrées', 'entradas', 'poster'),
  'gesamt': tr('total', 'total', 'total', 'totalt'),
  'Option': tr('Option', 'Option', 'Opción', 'Tillval'),
  'Technische Liste · {0}': tr('Technical list · {0}', 'Liste technique · {0}', 'Lista técnica · {0}', 'Teknisk lista · {0}'),
  'Maschine / Option': tr('Machine / option', 'Machine / option', 'Máquina / opción', 'Maskin / tillval'),
  'Herkunft': tr('Source', 'Origine', 'Origen', 'Ursprung'),
  'je Stück': tr('per piece', 'par pièce', 'por unidad', 'per styck'),
  'Je Bereich': tr('Per area', 'Par zone', 'Por zona', 'Per område'),
  // Kapazität
  'Leistung und Mengen der Linie': tr('Output and quantities of the line', 'Rendement et quantités de la ligne', 'Rendimiento y cantidades de la línea', 'Linjens kapacitet och mängder'),
  '{0} Schnittbilder nach Anteil': tr('{0} cutting patterns by share', '{0} schémas de coupe selon la part', '{0} patrones de corte según proporción', '{0} sågmönster efter andel'),
  'Die Linie macht noch kein Schnittholz (keine Spaner/Sägen mit Funktionen). Stämme und Rundholz stimmen trotzdem.': tr('The line does not produce sawn timber yet (no chippers/saws with functions). Logs and roundwood are still correct.', 'La ligne ne produit pas encore de sciages (pas de canters/scies avec fonctions). Grumes et bois rond restent corrects.', 'La línea aún no produce madera aserrada (sin perfiladoras/sierras con funciones). Troncos y madera en rollo son correctos.', 'Linjen producerar ännu inget sågat virke (inga reducerare/sågar med funktioner). Stockar och rundvirke stämmer ändå.'),
  'Arbeitszeit': tr('Working time', 'Temps de travail', 'Tiempo de trabajo', 'Arbetstid'),
  'Je Stamm': tr('Per log', 'Par grume', 'Por tronco', 'Per stock'),
  'Je Stamm (Durchschnitt)': tr('Per log (average)', 'Par grume (moyenne)', 'Por tronco (promedio)', 'Per stock (medel)'),
  'Mengen je Zeitraum': tr('Quantities per period', 'Quantités par période', 'Cantidades por período', 'Mängder per period'),
  'Schnittbilder': tr('Cutting patterns', 'Schémas de coupe', 'Patrones de corte', 'Sågmönster'),
  'Schnittbild': tr('Cutting pattern', 'Schéma de coupe', 'Patrón de corte', 'Sågmönster'),
  'Alle Schnittbilder im Vergleich': tr('All cutting patterns compared', 'Comparaison de tous les schémas', 'Comparación de todos los patrones', 'Alla sågmönster i jämförelse'),
  'Übersicht': tr('Overview', 'Aperçu', 'Resumen', 'Översikt'),
  'Anteil': tr('Share', 'Part', 'Proporción', 'Andel'),
  'Anteil an den Stämmen': tr('Share of logs', 'Part des grumes', 'Proporción de troncos', 'Andel av stockarna'),
  'Stamm': tr('Log', 'Grume', 'Tronco', 'Stock'),
  'Stämme': tr('Logs', 'Grumes', 'Troncos', 'Stockar'),
  'Stämme / h': tr('Logs / h', 'Grumes / h', 'Troncos / h', 'Stockar / h'),
  'Ausbeute': tr('Yield', 'Rendement', 'Rendimiento', 'Utbyte'),
  'Hauptware': tr('Main product', 'Produit principal', 'Producto principal', 'Huvudprodukt'),
  'Seitenware': tr('Side boards', 'Produits latéraux', 'Tablas laterales', 'Sidobräder'),
  'Schnittholz je Stamm': tr('Sawn timber per log', 'Sciages par grume', 'Madera aserrada por tronco', 'Sågat virke per stock'),
  'Schnittholz gesamt': tr('Sawn timber total', 'Sciages total', 'Madera aserrada total', 'Sågat virke totalt'),
  'Schnittholz / Rundholz': tr('Sawn timber / roundwood', 'Sciages / bois rond', 'Madera aserrada / madera en rollo', 'Sågat virke / rundvirke'),
  'Alle zusammen': tr('All together', 'Tous ensemble', 'Todos juntos', 'Alla tillsammans'),
  'je Stamm': tr('per log', 'par grume', 'por tronco', 'per stock'),
  'Rundholz': tr('Roundwood', 'Bois rond', 'Madera en rollo', 'Rundvirke'),
  'Rundholz/h': tr('Roundwood/h', 'Bois rond/h', 'Madera en rollo/h', 'Rundvirke/h'),
  'Hackschnitzel': tr('Wood chips', 'Plaquettes', 'Astillas', 'Flis'),
  'Späne': tr('Sawdust', 'Sciure', 'Serrín', 'Sågspån'),
  'Späne (Schnittfugen)': tr('Sawdust (kerfs)', 'Sciure (traits de scie)', 'Serrín (cortes)', 'Sågspån (sågsnitt)'),
  'Zopf': tr('Top end', 'Fin bout', 'Punta', 'Toppände'),
  'Stück': tr('pcs', 'pièces', 'uds.', 'st'),
  'Hauptware ({0} Stück)': tr('Main product ({0} pcs)', 'Produit principal ({0} pièces)', 'Producto principal ({0} uds.)', 'Huvudprodukt ({0} st)'),
  'Seitenware ({0} Stück)': tr('Side boards ({0} pcs)', 'Produits latéraux ({0} pièces)', 'Tablas laterales ({0} uds.)', 'Sidobräder ({0} st)'),
  '(Stockende / Zopf)': tr('(butt end / top end)', '(gros bout / fin bout)', '(base / punta)', '(rotände / toppände)'),
  'noch rund – keine Bearbeitung': tr('still round – no processing', 'encore rond – pas d’usinage', 'aún redondo – sin mecanizado', 'fortfarande rund – ingen bearbetning'),
  'Anteil = Anteil an den Stämmen. „Alle zusammen“ = Mengen je Stamm nach Anteil gemittelt, Ausbeute = Schnittholz aller Schnittbilder / Rundholz aller Schnittbilder.': tr(
    'Share = share of logs. “All together” = quantities per log averaged by share, yield = sawn timber of all patterns / roundwood of all patterns.',
    'Part = part des grumes. « Tous ensemble » = quantités par grume moyennées selon la part, rendement = sciages de tous les schémas / bois rond de tous les schémas.',
    'Proporción = proporción de troncos. «Todos juntos» = cantidades por tronco promediadas según proporción, rendimiento = madera aserrada de todos los patrones / madera en rollo de todos los patrones.',
    'Andel = andel av stockarna. ”Alla tillsammans” = mängder per stock viktade efter andel, utbyte = sågat virke för alla mönster / rundvirke för alla mönster.'),
  'Ausbeute = Schnittholz / Rundholz.': tr('Yield = sawn timber / roundwood.', 'Rendement = sciages / bois rond.', 'Rendimiento = madera aserrada / madera en rollo.', 'Utbyte = sågat virke / rundvirke.'),
  'Takt': tr('Cycle time', 'Cadence', 'Ciclo', 'Takt'),
  'Durchgänge': tr('Passes', 'Passages', 'Pasadas', 'Genomgångar'),
  'Stunden je Schicht': tr('Hours per shift', 'Heures par poste', 'Horas por turno', 'Timmar per skift'),
  'Schichten je Tag': tr('Shifts per day', 'Postes par jour', 'Turnos por día', 'Skift per dag'),
  'Arbeitstage je Woche': tr('Working days per week', 'Jours ouvrés par semaine', 'Días laborables por semana', 'Arbetsdagar per vecka'),
  'Arbeitswochen je Jahr': tr('Working weeks per year', 'Semaines ouvrées par an', 'Semanas laborables por año', 'Arbetsveckor per år'),
  'Verfügbarkeit': tr('Availability', 'Disponibilité', 'Disponibilidad', 'Tillgänglighet'),
  'Schicht': tr('Shift', 'Poste', 'Turno', 'Skift'),
  'Tag': tr('Day', 'Jour', 'Día', 'Dag'),
  'Woche': tr('Week', 'Semaine', 'Semana', 'Vecka'),
  'Monat': tr('Month', 'Mois', 'Mes', 'Månad'),
  'Jahr': tr('Year', 'An', 'Año', 'År'),
  'Linie wie eingestellt': tr('Line as set', 'Ligne telle que réglée', 'Línea según ajuste', 'Linjen enligt inställning'),
  'Zeit je Stamm (Einlauf bis raus)': tr('Time per log (infeed to exit)', 'Temps par grume (entrée à sortie)', 'Tiempo por tronco (entrada a salida)', 'Tid per stock (inmatning till utmatning)'),
  'Warten in der Zuführung': tr('Waiting in infeed', 'Attente à l’alimentation', 'Espera en la alimentación', 'Väntan i inmatningen'),
  'Warten im Rundlauf': tr('Waiting in the loop', 'Attente dans la boucle', 'Espera en el circuito', 'Väntan i slingan'),
  // Vorgaben im Angebots-Layout (Textbausteine, solange keine eigene Übersetzung eingetragen ist)
  'ANGEBOT': tr('QUOTATION', 'OFFRE', 'OFERTA', 'OFFERT'),
  'Angebot · {Anlage}': tr('Quotation · {Anlage}', 'Offre · {Anlage}', 'Oferta · {Anlage}', 'Offert · {Anlage}'),
  'Konfigurator {Version}': tr('Configurator {Version}', 'Configurateur {Version}', 'Configurador {Version}', 'Konfigurator {Version}'),
  'Layout {Layoutnummer}': tr('Layout {Layoutnummer}', 'Plan {Layoutnummer}', 'Plano {Layoutnummer}', 'Layout {Layoutnummer}'),
  'Seite {Seite} von {Seiten}': tr('Page {Seite} of {Seiten}', 'Page {Seite} sur {Seiten}', 'Página {Seite} de {Seiten}', 'Sida {Seite} av {Seiten}'),
  '{Datum} · Konfigurator {Version}': tr('{Datum} · Configurator {Version}', '{Datum} · Configurateur {Version}', '{Datum} · Configurador {Version}', '{Datum} · Konfigurator {Version}'),
};

// ---------- aktuelle Sprache beim Erzeugen (ein Angebot nach dem anderen) ----------

let cur: { lang: Lang; locale: string; sys: Record<string, string>; cat: Record<string, string>; missing: Set<string> } =
  { lang: 'de', locale: 'de-DE', sys: {}, cat: {}, missing: new Set() };

/** Sprache fürs folgende Erzeugen setzen (de = alles wie bisher) */
export function setOfferLang(lang: Lang, dict?: LangDict | null): void {
  cur = { lang, locale: localeOf(lang), sys: dict?.sys ?? {}, cat: dict?.cat ?? {}, missing: new Set() };
}
export const offerLang = () => cur.lang;
export const offerLocale = () => cur.locale;
/** fehlende Übersetzungen seit setOfferLang */
export const missingTexts = () => [...cur.missing];

const fill = (s: string, args: (string | number)[]) => s.replace(/\{(\d)\}/g, (m, i) => (args[Number(i)] !== undefined ? String(args[Number(i)]) : m));

/** festes Wort übersetzen (eigene Änderung > mitgeliefert > deutsch) */
export function T(de: string, ...args: (string | number)[]): string {
  if (cur.lang === 'de') return fill(de, args);
  const l = cur.lang;
  const s = cur.sys[de] ?? SYS[de]?.[l];
  if (s === undefined) cur.missing.add(de);
  return fill(s ?? de, args);
}

/** festes Wort, wie es ohne Änderung im Admin lautet */
export const sysDefault = (de: string, l: ForeignLang) => SYS[de]?.[l] ?? '';

/**
 * Katalog-/Layout-Text übersetzen: eigene Übersetzung > festes Wort > deutsch (fehlt).
 * Mehrzeilig ohne Gesamt-Übersetzung: Zeile für Zeile.
 */
export function L(de: string | undefined | null): string {
  const s = de ?? '';
  if (cur.lang === 'de' || !s.trim()) return s;
  const key = s.trim();
  const hit = cur.cat[key] ?? cur.sys[key] ?? SYS[key]?.[cur.lang];
  if (hit !== undefined) return hit;
  if (key.includes('\n')) {
    const lines = key.split('\n');
    if (lines.length > 1) return lines.map((x) => (x.trim() ? L(x) : x)).join('\n');
  }
  // reine Zahlen/Kürzel ohne Buchstaben nicht als fehlend zählen
  if (/[A-Za-zÄÖÜäöüß]{2,}/.test(key)) cur.missing.add(key);
  return s;
}

/** Zahl im Format der Sprache */
export const num = (n: number, max = 2, min = 0) => n.toLocaleString(cur.locale, { minimumFractionDigits: min, maximumFractionDigits: max });
/** Euro im Format der Sprache */
export const euro = (n: number) => n.toLocaleString(cur.locale, { style: 'currency', currency: 'EUR' });
/** Datum (TT.MM.JJJJ bzw. Format der Sprache) */
export const dateText = (d = new Date()) => d.toLocaleDateString(cur.locale, { day: '2-digit', month: '2-digit', year: 'numeric' });

// ---------- Texte, die übersetzt werden können (Admin: Was fehlt noch? / Excel) ----------

export interface TextEntry {
  /** deutscher Text = Schlüssel */
  de: string;
  /** Gruppe in der Übersicht */
  group: string;
  /** wo er vorkommt (z. B. „00012 Zerspaner“) */
  where: string;
}

type NgoLike = { id: string; name: string; kind?: string; choices?: { label?: string; offerText?: string }[] };
type CatLike = {
  assets: { id: string; name: string; description?: string; category?: string; type?: string; active?: boolean; gen?: unknown }[];
  categories?: { code: string; name: string }[];
  types?: { id: string; name: string; ngos?: NgoLike[] }[];
  ngos?: NgoLike[];
  ngoTemplates?: { ngos: NgoLike[] }[];
  fields?: { key: string; label: string }[];
  lineFields?: { key: string; label: string }[];
};

/** alle übersetzbaren Katalog- und Layout-Texte (doppelte nur einmal) */
export function collectTexts(c: CatLike, layoutTexts: { de: string; where: string }[] = []): TextEntry[] {
  const out = new Map<string, TextEntry>();
  const add = (de: string | undefined, group: string, where: string) => {
    const k = (de ?? '').replace(/\r\n?/g, '\n').trim();
    if (!k || !/[A-Za-zÄÖÜäöüß]{2,}/.test(k) || out.has(k)) return;
    out.set(k, { de: k, group, where });
  };
  for (const a of c.assets) {
    if (a.active === false) continue;
    add(a.name, 'Maschinennamen', `${a.id}`);
  }
  for (const a of c.assets) {
    if (a.active === false) continue;
    add(a.description, 'Infotexte', `${a.id} ${a.name}`);
  }
  const ngos = [...(c.types ?? []).flatMap((t) => t.ngos ?? []), ...(c.ngoTemplates ?? []).flatMap((t) => t.ngos), ...(c.ngos ?? [])];
  for (const n of ngos) {
    add(n.name, 'Optionen', 'Option');
    for (const ch of n.choices ?? []) { add(ch.label, 'Optionen', n.name); if (ch.offerText) add(ch.offerText, 'Optionen', n.name); }
  }
  // GO-Namen (grafische Optionen eigener PA)
  for (const a of c.assets) {
    const vars = (a.gen as { pa?: { vars?: { name?: string; toggle?: boolean }[] } } | undefined)?.pa?.vars ?? [];
    for (const v of vars) if (v.toggle) add(v.name, 'Optionen', `${a.id} ${a.name}`);
  }
  for (const f of c.fields ?? []) add(f.label, 'Infofelder', 'Infofeld');
  for (const f of c.lineFields ?? []) add(f.label, 'Verkaufs-Infos', 'Feldname');
  for (const x of c.categories ?? []) add(x.name, 'Kategorien und Typen', 'Kategorie');
  for (const x of c.types ?? []) add(x.name, 'Kategorien und Typen', 'Typ');
  for (const t of layoutTexts) add(t.de, 'Angebots-Layout', t.where);
  return [...out.values()];
}
