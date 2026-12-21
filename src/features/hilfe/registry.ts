/**
 * 0.301 (Basti): zentrale Liste aller Funktionen, Tastenkürzel und Anleitungen für die Hilfe (Strg+K / ?).
 *
 * NEUE FUNKTION? → hier einen Eintrag in FEATURES ergänzen (und ggf. die Taste in SHORTCUTS),
 * dann findet die Suche sie automatisch. `target` ist der Knopf, der beim Sprung farbig aufleuchtet.
 */

/** Wo eine Funktion liegt */
export type HelpPlace = 'ueberall' | 'start' | 'anlagen' | 'anlage' | 'zeichnung' | 'admin' | 'asset' | 'pa';

export const PLACE_LABEL: Record<HelpPlace, string> = {
  ueberall: 'Überall',
  start: 'Übersicht',
  anlagen: 'Anlagen-Liste',
  anlage: 'Anlage (3D)',
  zeichnung: 'Zeichnung',
  admin: 'Admin · Katalog',
  asset: 'Admin · Asset bearbeiten',
  pa: 'PA-Editor · Skizze',
};

/** Reihenfolge der Gruppen in Listen */
export const PLACE_ORDER: HelpPlace[] = ['ueberall', 'anlage', 'zeichnung', 'anlagen', 'start', 'admin', 'asset', 'pa'];

export interface HelpFeature {
  id: string;
  title: string;
  place: HelpPlace;
  /** Suchwörter (auch Umgangssprache, Synonyme) */
  keywords: string[];
  /** ein Satz: was die Funktion macht */
  text: string;
  /** kurze Schritte, klickgenau */
  steps: string[];
  /** Knopf, der beim Sprung hervorgehoben wird (CSS-Selektor) */
  target?: string;
  /** erst diese Knöpfe drücken, damit das Ziel sichtbar wird (z. B. Menü aufklappen) */
  open?: string[];
  /** beim Sprung den Knopf auch gleich drücken (Funktion öffnen) – nur wenn er nicht schon an ist */
  press?: boolean;
  /** statt Knopf: Seite führt die Funktion selbst aus (siehe setHelpRunner) */
  run?: string;
  /** zugehörige Tasten (nur Anzeige) */
  keys?: string[];
}

/** Einträge der Tastenliste. `keys` = Alternativen, je Alternative „Strg+Z“ (mit + verbunden) */
export interface HelpShortcut {
  keys: string[];
  what: string;
  place: HelpPlace;
  /** Funktion, zu der der Eintrag springt */
  feature?: string;
}

export interface HelpFaq {
  id: string;
  q: string;
  steps: string[];
  feature?: string;
  keywords?: string[];
}

const ANIM_TAB = (t: string) => `[data-anim-panel] [data-tab="${t}"]`;

export const FEATURES: HelpFeature[] = [
  // ---------- Überall ----------
  { id: 'hilfe', title: 'Hilfe und Funktionssuche', place: 'ueberall', keywords: ['suchen', 'finden', 'tasten', 'kürzel', 'faq', 'anleitung', 'fragezeichen'],
    text: 'Diese Suche: Funktionen finden, Tastenkürzel nachschlagen, kurze Anleitungen.',
    steps: ['Strg+K oder ? drücken – oder oben auf den Knopf ? klicken.', 'Suchwort tippen, z. B. den Namen einer Funktion.', 'Treffer anklicken: die Funktion öffnet sich bzw. der Knopf leuchtet auf.'],
    target: '[data-help-btn]', keys: ['Strg+K', '?', 'F1'] },
  { id: 'theme', title: 'Hell / Dunkel umschalten', place: 'ueberall', keywords: ['dunkel', 'hell', 'nachtmodus', 'dark', 'farbe', 'design'],
    text: 'Wechselt zwischen heller und dunkler Darstellung.', steps: ['Oben rechts auf den Knopf ☾ / ☀ klicken.'], target: '[data-theme-toggle]' },
  { id: 'anzeige-groesse', title: 'Anzeigegröße (Klein bis Präsentation)', place: 'ueberall', keywords: ['größe', 'groß', 'klein', 'präsentation', 'beamer', 'tablet', 'touch', 'zoom', 'schrift', 'aa'],
    text: 'Stellt Schrift und Knopfgrößen ein: Klein (Maus, viel Platz), Normal, Groß (Tablet) und Präsentation (Beamer, 100-Zoll-Touch). Wird im Browser gemerkt.', steps: ['Oben rechts auf „Aa“ tippen – jedes Mal geht es eine Stufe weiter.'], target: '[data-size-toggle]' },
  { id: 'version', title: 'Versionsnummer', place: 'ueberall', keywords: ['version', 'stand', 'nummer', 'aktuell'],
    text: 'Die aktuelle Version steht immer oben rechts (z. B. v0.301).', steps: ['Oben rechts in der Kopfzeile nachsehen.'], target: '.ver-tag' },

  // ---------- Übersicht ----------
  { id: 'neue-anlage', title: 'Neue Anlage anlegen', place: 'anlagen', keywords: ['neu', 'anlage', 'erstellen', 'projekt', 'linie', 'konfigurieren', 'start'],
    text: 'Legt eine neue, leere Anlage an.', steps: ['Auf der Übersicht „Neue Anlage konfigurieren“ antippen.', 'Oben „+ Neue Anlage“ klicken und einen Namen eingeben.'],
    target: '[data-action="new"]' },
  { id: 'anlagen-vorschlag', title: 'Neue Anlage aus passender Bestandsanlage (Vorschlag)', place: 'anlagen',
    keywords: ['vorschlag', 'vorlage', 'ähnlich', 'passend', 'bestandsanlage', 'übernehmen', 'kopieren', 'treffer', 'score', 'punkte', 'grün', 'rot', 'max holz'],
    text: 'Vergleicht die Werte der neuen Anlage mit allen Anlagen und zeigt die passendsten (grün = passt, rot = weicht ab). Eine davon wird mit den neuen Werten übernommen.',
    steps: ['„+ Neue Anlage“ klicken und die Verkaufs-Infos ausfüllen.', '„Weiter: passende Anlagen →“ klicken.', 'Oben die Anzahl Treffer einstellen, mit ▾ filtern (z. B. nur WWR).', 'Zeile antippen und „Übernehmen“ – oder „Leer anlegen“.', 'Welche Felder zählen: Admin → Verkaufs-Infos → 🎯 am Feld.'],
    target: '[data-action="new"]' },
  { id: 'anlagen-liste', title: 'Alle Anlagen (Kacheln, Spalten, sortieren, filtern)', place: 'anlagen', keywords: ['anlagen', 'liste', 'kacheln', 'öffnen', 'sortieren', 'filter', 'übersicht', 'projekte', 'spalten', 'gruppieren', 'zuletzt', 'tabelle'],
    text: 'Alle Anlagen als Kacheln (oder als Tabelle). Oben stehen die zuletzt von dir geöffneten. Kachel antippen = aufklappen mit allen Infos.', steps: ['„Spalten nach“ wählen (z. B. Wickelwalze) = Kacheln je Wert in Spalten.', 'Knöpfe mit ▾ = filtern und sortieren wie in Excel; Suchfeld = nur noch Treffer.', 'Kachel aufklappen → „Öffnen“ oder „Neue Version“.', 'Oben rechts „Tabelle“ = alte Tabellenansicht.'],
    target: '[data-wrap], .content' },
  { id: 'ruecksicherung', title: 'Rücksicherung zurückholen (alter Stand)', place: 'anlagen', keywords: ['rücksicherung', 'zurückholen', 'wiederherstellen', 'alter stand', 'backup', 'sicherung', 'rückgängig', 'version'],
    text: 'Beim Schließen einer Anlage wird ihr Stand gesichert, wenn vorher etwas geändert wurde. Je Anlage bleiben die letzten 5 (der Admin stellt die Anzahl unter Einstellungen → Sicherung ein). Zwischenspeicherungen zählen nicht.', steps: ['Anlagenübersicht → Kachel der Anlage antippen (aufklappen).', 'Unten bei „Rücksicherungen“ den Stand mit Datum wählen → „↺ Zurückholen“.', 'Der jetzige Stand bleibt als Rücksicherung erhalten – man kann also wieder zurück.', 'Geht nur, wenn die Anlage gerade niemand geöffnet hat.'],
    target: '[data-wrap], .content' },
  { id: 'soft-lock', title: 'Wer bearbeitet gerade? (Schloss)', place: 'anlagen', keywords: ['schloss', 'gesperrt', 'lock', 'bearbeitet', 'nur lesen', 'übernehmen', 'kollege'],
    text: '🔓 = jemand bearbeitet die Anlage gerade, 🔒 = frei. Klick auf das Schloss: „Nur lesen“ oder „Übernehmen anfragen“.',
    steps: ['In der Anlagen-Liste ganz vorne auf das Schloss tippen.', '„Nur lesen“ öffnet ohne Änderungen, „Übernehmen“ fragt den anderen (60 s).'], target: '[data-action="lock"]' },
  { id: 'anlage-loeschen', title: 'Anlage löschen', place: 'anlagen', keywords: ['löschen', 'entfernen', 'papierkorb', 'anlage weg'],
    text: 'Löscht eine Anlage aus der Liste (mit Rückfrage).', steps: ['In der Anlagen-Liste ganz vorne auf 🗑 tippen.', 'Rückfrage bestätigen.'], target: '[data-action="del"]' },
  { id: 'admin-oeffnen', title: 'Admin-Bereich öffnen', place: 'start', keywords: ['admin', 'katalog', 'verwalten', 'pflegen', 'passwort'],
    text: 'Katalog pflegen: Maschinen, NGO, Kategorien … (eigenes Admin-Passwort).', steps: ['Auf der Startseite die Kachel „Admin-Bereich“ antippen – oder oben rechts „Admin“.', 'Admin-Passwort eingeben.', 'Dann „Assets“ oder „Einstellungen“ wählen.'], target: 'a[href="#/admin"]' },

  // ---------- Anlage (3D) ----------
  { id: 'radial', title: 'Radialmenü (Schnellmenü)', place: 'anlage', keywords: ['radial', 'kreis', 'schnellmenü', 'ring', 'q', 'rechtsklick'],
    text: 'Ring mit deinen wichtigsten Funktionen rund um die Maus – selbst zusammenstellbar (⚙ in der Mitte).', steps: ['Taste Q drücken – oder rechte Maustaste ins Leere halten – oder am Touch lange drücken.', 'Knopf anklicken oder in Richtung ziehen und loslassen. Ziffern 1–9 und 0 gehen auch.'],
    run: 'radial', keys: ['Q'] },
  { id: 'radial-anpassen', title: 'Radialmenü anpassen (eigene Knöpfe)', place: 'anlage', keywords: ['radial', 'anpassen', 'zusammenstellen', 'eigene', 'knöpfe', 'schnellmenü', 'konfigurieren', 'einstellen'],
    text: 'Welche Funktionen im Radialmenü liegen, stellst du selbst zusammen (2 bis 10 Knöpfe, gemerkt in diesem Browser).',
    steps: ['Radialmenü öffnen (Q) und unten in der Mitte auf ⚙ tippen – oder Auge-Menü → „Radialmenü anpassen …“.', 'Funktion von links in den Ring ziehen oder antippen. Im Ring ziehen = Reihenfolge, ✕ = entfernen.', '„Speichern“.'],
    run: 'radial-config' },
  { id: 'speicherstand', title: 'Speichern und Speicherstand', place: 'anlage', keywords: ['speichern', 'gespeichert', 'datenbank', 'verbindung', 'offline', 'sichern'],
    text: 'Jede Änderung wird sofort automatisch gespeichert. Unten links zeigt die Anzeige, ob alles in der Datenbank ist (grün), gerade gespeichert wird (blau) oder etwas fehlt (rot – wird automatisch wiederholt).',
    steps: ['Unten links in der Fußzeile auf „Gespeichert“ tippen = jetzt speichern. Daneben zeigt „Datenbank verbunden/getrennt“ die Verbindung.', 'Rot „Nicht gespeichert“: Verbindung prüfen; sobald sie wieder da ist, wird nachgeholt.'], target: '[data-save-state]' },
  { id: 'positionen', title: 'Positionen (Liste aller Maschinen)', place: 'anlage', keywords: ['positionen', 'liste', 'maschinen', 'stückliste', 'reihenfolge'],
    text: 'Seitenfenster mit allen Positionen der Anlage, Bereichen und Preisen.', steps: ['Oben in der Knopfleiste auf das Listen-Symbol „Positionen“ tippen.', 'Noch einmal antippen, ✕ oder Esc = zu.'],
    target: '[data-action="fn-pos"]', run: 'pos' },
  { id: 'animation', title: 'Kapa / Animation', place: 'anlage', keywords: ['animation', 'kapa', 'kapazität', 'stamm', 'abspielen', 'film', 'simulation'],
    text: 'Stamm läuft durch die Linie, Kapazität, Schnittbilder.', steps: ['Oben in der Kopfzeile (links neben Hilfe und „Aa“) auf das Film-Symbol tippen: klappt die Steuerung nach links aus, ▶ startet. Alle Einstellungen: Knopfleiste → Block „Auswerten“ → „Kapa / Animation“.', 'Taste S = Start/Stopp, Taste X = zurück auf Anfang.'],
    target: '[data-action="fn-anim"]', run: 'anim', keys: ['S', 'X'] },
  { id: 'kapazitaet', title: 'Kapazität berechnen', place: 'anlage', keywords: ['kapazität', 'leistung', 'ausbeute', 'schicht', 'festmeter', 'pro tag'],
    text: 'Leistung und Ausbeute je Schicht, Tag, Woche, Monat, Jahr.', steps: ['Oben in der Knopfleiste → „Kapa / Animation“.', 'Oben im Fenster den Reiter „📊 Kapazität“ antippen.'],
    run: 'anim', target: ANIM_TAB('capa'), press: true },
  { id: 'kapa-pdf', title: 'Kapazität als PDF', place: 'anlage', keywords: ['kapazität', 'pdf', 'herunterladen', 'drucken', 'bericht'],
    text: 'Kapazität mit Schnittbildern als eigenes PDF.', steps: ['„Kapa / Animation“ → Reiter „Kapazität“.', 'Unten „📄 Kapazität als PDF“ klicken.'],
    run: 'anim', open: [ANIM_TAB('capa')], target: '[data-a="capa-pdf"]' },
  { id: 'schnittbild', title: 'Schnittbild zeichnen', place: 'anlage', keywords: ['schnittbild', 'schnitt', 'bretter', 'seitenware', 'zuschnitt', 'muster'],
    text: 'Schnittbild zeichnen und auf die Maschinen der Linie übertragen (bis 8 Schnittbilder).', steps: ['„Kapa / Animation“ öffnen.', 'Reiter „✂ Schnittbild“ antippen.'],
    run: 'anim', target: ANIM_TAB('cut'), press: true },
  { id: 'schnittbild-erzeugt-an', title: 'Schnittbild: Maß an bestimmter Maschine erzeugen', place: 'anlage', keywords: ['erzeugt an', 'abgetrennt an', 'profiliert an', 'profilierer', 'brett', 'zuweisen', 'maschine', 'breite', 'höhe', 'seitenbretter', 'übertragen', 'schnittbild'],
    text: 'Je Block (Breite, Höhe, Auftrennen, Abtrennen der Seitenbretter) und je Seitenbrett (Profilieren) festlegen, an welcher Maschine es entsteht. Fehlt der Maschine die Funktion, bekommt sie sie beim Übertragen dazu.', steps: ['„Kapa / Animation“ → Reiter „✂ Schnittbild“.', 'Unter dem Block bei „erzeugt an“ bzw. je Brett bei „Profiliert an“ die Maschine wählen (Standard Automatisch).', '„⇣ Auf die Linie übertragen“ klicken.'],
    run: 'anim', target: ANIM_TAB('cut'), press: true },
  { id: 'maschinen-funktion', title: 'Was macht jede Maschine? (Maschinenliste)', place: 'anlage', keywords: ['funktion', 'bearbeitung', 'maschinenliste', 'prozess', 'abtransport'],
    text: 'Alle Maschinen der Linie mit ihren Funktionen – hier festlegen, was jede Maschine macht.', steps: ['„Kapa / Animation“ öffnen.', 'Reiter „📋 Maschinen“ antippen.'],
    run: 'anim', target: ANIM_TAB('list'), press: true },
  { id: 'einstellungen', title: 'Einstellungen einer Maschine (Maße, GO, NGO)', place: 'anlage', keywords: ['einstellungen', 'maße', 'optionen', 'go', 'ngo', 'zahnrad', 'leertaste', 'preis'],
    text: 'Fenster mit Maßen, grafischen und nicht-grafischen Optionen und Preis.', steps: ['Maschine im 3D antippen (wird aktiv).', 'Leertaste drücken – oder ⚙ am Element klicken.', 'Im Fenster: Leertaste = Übernehmen.'],
    keys: ['Leertaste'] },
  { id: 'maschine-setzen', title: 'Maschine anfügen (⊕ und Leiste unten)', place: 'anlage', keywords: ['hinzufügen', 'anfügen', 'einfügen', 'maschine', 'plus', 'asset', 'setzen', 'leiste'],
    text: 'Am ⊕ einer Maschine die nächste ansetzen; unten zeigt die Leiste passende Assets.', steps: ['Auf das ⊕ an einer Maschine tippen.', 'Unten in der Leiste eine Maschine wählen (⊕ Passend zeigt nur passende).', 'Oder: im Schnell-Einfüger Namen tippen, ↑/↓ und Enter.'],
    target: '[data-action="expand-strip"], [data-strip]' },
  { id: 'maschine-suchen', title: 'Maschine in der Leiste suchen', place: 'anlage', keywords: ['suchen', 'maschine', 'kürzel', 'name', 'katalog'],
    text: 'Suchfeld in der Maschinen-Leiste unten.', steps: ['Leiste unten ausklappen (+).', 'Ins Feld „Suchen“ tippen.'], open: ['[data-action="expand-strip"]'], target: '[data-search]' },
  { id: 'drehen', title: 'Maschine drehen', place: 'anlage', keywords: ['drehen', 'rotieren', '90 grad', 'r'],
    text: 'Gewählte Maschine um 90° drehen.', steps: ['Maschine antippen.', 'Taste R – oder im Werkzeugmenü am Element „Drehen“.'], keys: ['R'] },
  { id: 'verschieben', title: 'Maschine verschieben', place: 'anlage', keywords: ['verschieben', 'bewegen', 'pfeiltasten', 'raster', 'höhe', 'ziehen'],
    text: 'Pfeiltasten schieben im Raster in Bildschirmrichtung; Umschalt+↑/↓ = Höhe (Z).', steps: ['Maschine antippen.', 'Pfeiltasten drücken oder an den Pfeilen ziehen.', 'Raster oben einstellen (10 … 1000 mm).'], keys: ['Pfeiltasten', 'Umschalt+↑'] },
  { id: 'raster', title: 'Raster beim Ziehen', place: 'anlage', keywords: ['raster', 'schritt', 'mm', 'fang', 'grid'],
    text: 'Schrittweite beim freien Ziehen und mit den Pfeiltasten.', steps: ['Oben die Auswahl „Raster“ öffnen und z. B. 100 mm wählen.'], target: '[data-grid]' },
  { id: 'loeschen', title: 'Maschine löschen', place: 'anlage', keywords: ['löschen', 'entfernen', 'entf', 'weg'],
    text: 'Gewählte Maschine löschen (Kurzzeichen werden neu nummeriert).', steps: ['Maschine antippen.', 'Taste Entf – oder im Werkzeugmenü 🗑.'], keys: ['Entf'] },
  { id: 'undo', title: 'Rückgängig / Wiederholen', place: 'anlage', keywords: ['rückgängig', 'zurück', 'undo', 'wiederholen', 'redo', 'fehler'],
    text: 'Letzte Änderung zurücknehmen oder wiederholen.', steps: ['Strg+Z = rückgängig, Strg+Y = wiederholen.', 'Oder oben die Pfeil-Knöpfe.'], target: '[data-action="undo"]', keys: ['Strg+Z', 'Strg+Y'] },
  { id: 'rahmenauswahl', title: 'Rahmenauswahl (mehrere markieren)', place: 'anlage', keywords: ['rahmen', 'auswahl', 'mehrere', 'markieren', 'autocad', 'fenster', 'b'],
    text: 'Wie AutoCAD: nach rechts aufziehen = nur was ganz drin liegt, nach links = alles, was berührt wird.', steps: ['Oben auf den Rahmen-Knopf klicken oder Taste B.', 'Rahmen aufziehen (ohne Knopf: Umschalt + Ziehen).', 'Danach: Gläsern, Bereich, Verschieben oder Löschen.'],
    target: '[data-action="boxsel"]', press: true, keys: ['B', 'Umschalt+Ziehen'] },
  { id: 'vr-begehung', title: 'In VR ansehen (VR-Brille)', place: 'anlage', keywords: ['vr', 'brille', 'quest', 'meta', 'begehen', 'begehung', 'virtuell', 'webxr', 'rundgang', 'laufen', 'radialmenü', 'notiz', 'kundenmodus', 'mitfahren'],
    text: 'Zeigt die Anlage in einer VR-Brille (Meta Quest 3/3S) in echter Größe – frei herumlaufen, springen und drehen.',
    steps: ['In der Brille den Browser öffnen und den Konfigurator aufrufen, Anlage öffnen.', 'Oben unter „Ansicht“ auf die Brille tippen und „Zulassen“ bestätigen.', 'Springen (rechte Hand): hinzeigen, Daumen und Zeigefinger zusammen halten (grüner Ring), loslassen = hin. Der Strahl geht durch Maschinen durch, so kommt man auch darunter. Aus dem Keller an die Unterseite des Sägebodens zeigen (blauer Ring) = hoch.', 'Maschinen-Daten (linke Hand): auf eine Maschine zeigen (türkiser Rahmen), Pinch = Infotafel mit Preis, Optionen, Datenblättern, Videos und Aufschneiden. Nächster Pinch links = Tafel wieder aus.', 'Radialmenü wie ein Buch: Handflächen zusammenlegen (wie beten), dann wie ein Buch aufklappen (Handflächen nach oben, kleine Finger bleiben beieinander) – der Ring erscheint frei über den Händen und bleibt dort stehen. Knöpfe mit dem Zeigefinger antippen (oder zeigen + Pinch). Buch wieder zuklappen = Ring zu. Verschieben: Mitte des Rings (oder leere Stelle einer Tafel) pinchen, festhalten und ziehen. Mit Controller: Taste X bzw. ☰ am Controller.', 'Im Ring: 🎬 Animation (Start, Tempo, Stop, ⚙ Stamm/Vorschub, 🪵 mit dem Stamm mitfahren – Knopf „Mitfahren beenden“ schwebt dabei vor einem), 📏 Messen (rastet auf Ecken/Kanten ein; Maße bleiben gespeichert – Schild antippen = auswählen, ausblenden oder löschen; 📐 alle Maße ein/aus), 🚩 Rundgang (Stationen merken und anspringen), 📝 Notiz/Foto anheften (Schild einer Notiz antippen = bearbeiten, ausblenden, löschen; 📌 alle Notizen ein/aus; am PC unter „VR-Notizen & Maße“), ✋ Planen (Maschine greifen und verschieben, danach drehen ±15°/±90° – Nachfolger wandern mit, am PC sofort da), 📋 Positionen (Bereiche, Maschinen, Halle, Zaun, Laufwege, Unterbau, Importe, Hintergründe/DWG, Punktwolke je 👁 ein/aus und ◇ gläsern – gilt nur in der Brille, Start wie am PC), ☁ Punktwolke ein/aus, 🧊 Vorschau-Würfel (kleine Anlage im Glaswürfel mit rotem Punkt = ich; Seite antippen = von OBEN/VORNE/HINTEN/LINKS/RECHTS ansehen), 👔 Kundenmodus ohne Preise, 🧍 Mensch 1,80 m, 📊 Kapa, 🏠 Start, ✕ Beenden.', 'Punktwolken (Scans) und Hintergründe (DWG) kommen mit – auch wenn sie am PC aus sind (dann in der Brille über ☁ im Ring bzw. 📋 Positionen einschalten). Der ☁-Knopf erscheint nur, wenn die Anlage eine Punktwolke hat.', 'Mehrere Personen: Wer dieselbe Anlage gleichzeitig in einer Brille offen hat, erscheint als Figur mit Namen. Im Ring 👥 = zur Person springen.', 'Drehen um 45°: offene Hand schnell nach rechts oder links wischen. Mit Controller: Abzug = springen, Stick = drehen.'],
    target: '[data-action="vr"]' },
  { id: 'mixed-reality', title: 'Mixed Reality (Anlage in der echten Umgebung)', place: 'anlage', keywords: ['mixed reality', 'mr', 'ar', 'passthrough', 'miniatur', 'tisch', 'modell', 'halle', 'echt', 'brille', 'quest'],
    text: 'Wie „In VR ansehen“, aber die echte Umgebung bleibt sichtbar (Passthrough der Meta Quest). Die Anlage steht 1:1 im Raum – oder als Miniatur auf dem Tisch.',
    steps: ['In der Brille den Konfigurator öffnen, Anlage öffnen, oben auf den Mixed-Reality-Knopf (Brille mit Würfel) tippen.', '1:1 in der Halle: mit Springen (rechte Hand) und Drehen (Wischen) die Anlage an die richtige Stelle der echten Halle bringen.', 'Miniatur: Radialmenü öffnen → 🥽 Mixed Reality ▸ → 🔍 als Miniatur. 📍 = Modell vor mich stellen, ➕/➖ = Maßstab (1:10 bis 1:200), ⟳ = drehen.', 'In der Miniatur gehen Ansehen, Animation und Maschinen-Infos (auf Maschine zeigen + Pinch).', 'Die Miniatur gibt es auch in der normalen VR (🔍 Miniatur ▸).'],
    target: '[data-action="mr"]' },
  { id: 'messen', title: 'Messen', place: 'anlage', keywords: ['messen', 'abstand', 'maß', 'distanz', 'lineal', 'delta'],
    text: 'Zwei Punkte an Maschinen oder Hintergründen anklicken – Abstand und ΔX/ΔY/ΔZ.', steps: ['Oben auf das Lineal klicken.', 'Ersten Punkt, dann zweiten Punkt anklicken (Ecken, Kanten, Mitten rasten ein).', 'Esc = zurück.'],
    target: '[data-action="measure"]', press: true },
  { id: 'zaun', title: 'Sicherheitszaun', place: 'anlage', keywords: ['zaun', 'schutzzaun', 'sicherheitszaun', 'tür', 'schiebetür', 'portal', 'hydraulik', 'gitter'],
    text: 'Zaun-Verlauf im 3D zeichnen, Türen und Hydraulikelemente ins Feld ziehen.', steps: ['Oben auf den Zaun-Knopf klicken.', '„Zeichnen“: Punkte im 3D klicken, Enter = fertig.', 'Tür ins Feld ziehen, R = drehen.'],
    target: '[data-fence]', press: true, keys: ['Enter', 'R'] },
  { id: 'halle', title: 'Halle (Stützen + Sägeboden)', place: 'anlage', keywords: ['halle', 'stütze', 'stützen', 'pfeiler', 'raster', 'stützenraster', 'sägeboden', 'boden', 'gebäude', 'lichtes maß'],
    text: 'Halle um die Linie bauen: Stützen 800 × 600 im Raster (Anzahl + lichtes Maß), Breite links/rechts ab Mitte, Gesamthöhe, Sägeboden aus den Verkaufs-Infos – im 3D und in der Zeichnung ausblendbar.',
    steps: ['Oben auf den Hallen-Knopf (neben dem Zaun) klicken.', '„Halle anlegen“ antippen.', 'Anzahl Stützen, lichtes Maß, Breite links/rechts und Gesamthöhe eintragen – die Halle baut sich sofort.'],
    target: '[data-hall]', press: true },
  { id: 'laufwege', title: 'Übergänge und Laufwege (Steg, Treppe, Podest)', place: 'anlage', keywords: ['laufweg', 'laufsteg', 'steg', 'übergang', 'brücke', 'treppe', 'podest', 'zwischenpodest', 'geländer', 'handlauf', 'bühne', 'gitterrost', 'wartung'],
    text: 'Laufsteg oder Übergang im 3D zeichnen, Treppen an jede Seite oder die Enden hängen – Zwischenpodeste nach X Stufen (gerade, 90° oder 180° gewendelt), Geländer je Seite an/aus. Normwerte (ISO 14122) vorbelegt, alles änderbar. Im Angebot ein/aus.',
    steps: ['Oben auf den Laufwege-Knopf (neben der Halle) klicken.', '„Laufsteg zeichnen“: Punkte im 3D klicken, Doppelklick/Enter = fertig – oder „Übergang zeichnen“: Anfang und Ende klicken.', 'Unter „Treppen“ links/rechts/Anfang/Ende antippen, Stufen je Lauf und Wendung am Podest einstellen.'],
    target: '[data-walk]', press: true, keys: ['Enter', 'Esc'] },
  { id: 'podest-erzwingen', title: 'Treppenpodest an fester Stelle (nach X Stufen)', place: 'anlage', keywords: ['podest', 'zwischenpodest', 'erzwingen', 'stufen', 'treppe', 'nach', 'fest'],
    text: 'Im Feld „Podest nach Stufen“ eintragen, nach wie vielen Stufen von oben ein Podest kommen muss – mehrere mit Komma (z. B. 5, 12). Dazwischen gilt weiter „Stufen je Lauf“.',
    steps: ['Laufwege-Fenster öffnen, Treppe aufklappen.', 'Bei „Podest nach Stufen“ z. B. 5 eintragen, Enter.'],
    target: '[data-walk]', press: true },
  { id: 'treppe-abgaenge', title: 'Treppe teilt sich am Podest (mehrere Abgänge)', place: 'anlage', keywords: ['treppe', 'podest', 'abgang', 'abzweig', 'teilen', 'links', 'rechts', 'geradeaus', 'richtung'],
    text: 'Am Zwischenpodest kann die Treppe zusätzlich nach links, rechts oder geradeaus weitergehen – auch in zwei oder drei Richtungen.',
    steps: ['Laufwege-Fenster öffnen, Treppe aufklappen.', 'Unter „Am Podest“ die Hauptrichtung wählen.', 'Bei „Zusätzlich weiter“ die weiteren Richtungen anhaken (bei mehreren Podesten: an welchem).'],
    target: '[data-walk]', press: true },
  { id: 'laufweg-schieben', title: 'Laufweg / Übergang verschieben', place: 'anlage', keywords: ['laufweg', 'laufsteg', 'übergang', 'verschieben', 'schieben', 'pfeiltasten', 'ziehen', 'raster', 'höhe'],
    text: 'Laufweg im 3D anklicken (blaue Linie = gewählt), dann mit der Maus ziehen oder mit den Pfeiltasten im Raster schieben. Umschalt + ↑/↓ ändert die Höhe. Doppelklick öffnet die Einstellungen.',
    steps: ['Laufweg im 3D anklicken.', 'Gedrückt halten und ziehen – oder Pfeiltasten drücken (ein Rasterschritt je Druck).', 'Umschalt + ↑/↓ = höher/tiefer, Esc = fertig.'],
    keys: ['←', '→', '↑', '↓', 'Esc'] },
  { id: 'tuer-drehen', title: 'Tür / Schiebetür drehen', place: 'anlage', keywords: ['tür', 'drehen', 'anschlag', 'innen', 'außen', 'schiebetür'],
    text: 'Gesetzte Tür anklicken und R drücken – Anschlag/Richtung wechselt.', steps: ['Zaun-Fenster öffnen.', 'Tür im 3D anklicken.', 'Taste R drücken (auch schon beim Ziehen).'], target: '[data-fence]', keys: ['R'] },
  { id: 'hintergruende', title: 'Hintergründe (DWG/DXF, Hallenplan)', place: 'anlage', keywords: ['hintergrund', 'dwg', 'dxf', 'grundriss', 'halle', 'lageplan', 'autocad', 'plan'],
    text: 'DWG/DXF unter die Anlage legen, Maßstab einstellen.', steps: ['Oben auf den Ebenen-Knopf (Hintergründe) klicken.', 'Datei hochladen, Maßstab einstellen.'],
    target: '[data-backdrops]', press: true },
  { id: 'punktwolke', title: 'Punktwolke (3D-Scan) einfügen und ausrichten', place: 'anlage', keywords: ['punktwolke', 'scan', '3d-scan', 'laserscan', 'e57', 'las', 'ply', 'xyz', 'pts', 'bestand', 'halle', 'ausrichten', 'schnitt'],
    text: '3D-Scan (E57, LAS, PLY, XYZ/PTS) als Referenz in die Anlage legen – wird beim Einfügen ausgedünnt, auch Dateien mit mehreren GB gehen.',
    steps: ['Oben auf den Punktwolken-Knopf klicken, ＋ Scan einfügen.', 'Warten, bis die Datei gelesen ist (Boden liegt danach auf Z = 0).', '↕ An Wand ausrichten: zwei Punkte entlang einer Wand anklicken (von oben am genauesten).', '📍 Punkt auf Basis: z. B. eine Hallenecke anklicken.', 'Schnitt-Box: z. B. „Dach weg“ für den Blick von oben.'],
    target: '[data-clouds]', press: true },
  { id: 'punktwolke-zeichnung', title: 'Punktwolke in die Zeichnung, Kollisionswarnung', place: 'anlage', keywords: ['punktwolke', 'scan', 'zeichnung', 'grundriss', 'schnitt', 'schnitthöhe', 'kollision', 'rot', 'wand', 'stütze', 'bestand'],
    text: 'Schnitt durch den Scan als Linien in der Zeichnung (Grundriss in einstellbarer Höhe, Schnitt-Ansichten an ihrer Ebene). Maschinen, die in Scanpunkte ragen, werden rot markiert.',
    steps: ['Punktwolken-Knopf oben, bei der Wolke ▾ aufklappen.', '📐 In die Zeichnung übernehmen anhaken, Schnitthöhe (Standard 1000 mm) und Linienfarbe wählen.', 'Zeichnung öffnen (bei schon offener Zeichnung: Neu berechnen).', '⚠ Kollisionswarnung: ist an – rote Schilder und rote Punkte zeigen, wo eine Maschine in Wand, Stütze oder Bestand ragt. Haken weg = aus.'],
    target: '[data-clouds]', press: true },
  { id: 'anzeige', title: 'Anzeige (Punkte, Kurzzeichen, Raster …)', place: 'anlage', keywords: ['anzeige', 'auge', 'einblenden', 'ausblenden', 'sichtbar', 'punkte', 'koordinaten', 'achsen'],
    text: 'Anschlusspunkte, Kurzzeichen, Bereiche, Achsen und Raster ein-/ausblenden.', steps: ['Oben auf das Auge 👁 klicken.', 'Haken setzen oder entfernen.'], target: '[data-action="view-menu"]', press: true },
  { id: 'rundlauf', title: 'Rundlauf: Schleife schließen (Kreis)', place: 'anlage', keywords: ['rundlauf', 'kreis', 'schleife', 'rückführung', 'rückführband', 'querförderer', 'umlauf', 'abzweig', 'zurück'],
    text: 'Stamm geht seitlich raus, fährt über den Rückweg zurück und kommt an einem frei gewählten Element wieder rein.',
    steps: ['Rückweg seitlich an ein Element der Linie ansetzen (⊕ links oder rechts) – dort geht der Stamm raus.', 'Querförderer, Rückführband … wie gewohnt über ⊕ anbauen.', 'Letztes Element des Rückwegs anklicken → ⋯ → ↺ Schleife.', 'Element wählen, an dem der Stamm wieder reinkommt (das nächste steht oben).', 'Nochmal ↺ Schleife: Förderart und Tempo je Förderer, Ziel ändern oder Schleife öffnen.'],
    target: '.ps-tools [data-panel="tools"]' },
  { id: 'glaesern', title: 'Gläsern (durchsichtig machen)', place: 'anlage', keywords: ['gläsern', 'glas', 'durchsichtig', 'transparent', 'durchscheinend', 'ausblenden'],
    text: 'Einzelne Maschinen, Arten, Kategorien, Bereiche oder Zäune durchsichtig machen.', steps: ['Oben auf das Auge 👁 klicken.', 'Abschnitt „Gläsern“: Haken setzen.', 'Oder in den Positionen auf ◇ tippen.'],
    open: ['[data-action="view-menu"]'], target: '[data-glass-box]' },
  { id: 'kurzzeichen', title: 'Kurzzeichen ein-/ausblenden', place: 'anlage', keywords: ['kurzzeichen', 'beschriftung', 'label', 'rt1', 'magenta', 'nummer'],
    text: 'Magenta-Schilder (RT1, Ar2 …) an den Maschinen.', steps: ['Auge 👁 → „Beschriftung“ → Haken „Kurzzeichen“.'], open: ['[data-action="view-menu"]'], target: '[data-show="labels"]' },
  { id: 'info-bubble', title: 'Infos zur Maschine (ⓘ-Bubble: Datenblatt, Clip)', place: 'anlage', keywords: ['info', 'bubble', 'datenblatt', 'clip', 'video', 'katalog', 'produkt', 'i'],
    text: 'Maschinen mit Datenblatt oder Clip zeigen links am Kurzzeichen ein blaues ⓘ. Antippen öffnet die Karte.', steps: ['Auf das blaue ⓘ über der Maschine klicken.', 'Oben Datenblatt oder Clip wählen.', 'Ein-/ausblenden: Auge 👁 → „Beschriftung“ → Haken „Info-Bubble“.'], open: ['[data-action="view-menu"]'], target: '[data-show="infos"]' },
  { id: 'kurzzeichen-umbenennen', title: 'Kurzzeichen umbenennen', place: 'anlage', keywords: ['kurzzeichen', 'umbenennen', 'name', 'ändern', 'zusatzbuchstabe', 'vorsilbe'],
    text: 'Schild im 3D antippen und neuen Namen tippen; die anderen werden nachnummeriert.', steps: ['Auf das magentafarbene Schild tippen.', 'Neuen Namen eingeben, Enter. Umschalt+Enter = neue Zeile.'], keys: ['Enter', 'Umschalt+Enter'] },
  { id: 'bereiche', title: 'Bereiche (farbige Flächen)', place: 'anlage', keywords: ['bereich', 'farbe', 'fläche', 'gruppe', 'umbenennen', 'teilen'],
    text: 'Positionen zu farbigen Bereichen zusammenfassen, umbenennen, einfärben, teilen.', steps: ['Positionen öffnen.', 'Am Bereich auf ⋯ tippen: Umbenennen, Farbe, Teilen, Auflösen.'], run: 'pos', target: '[data-pos]' },
  { id: 'verkaufs-infos', title: 'Verkaufs-Infos (Kunde, WW-Seite, Höhe …)', place: 'anlage', keywords: ['verkauf', 'infos', 'kunde', 'ww', 'werkzeugwechselseite', 'layoutnummer', 'geschwindigkeit', 'höhe'],
    text: 'Kopfdaten der Anlage: Kunde, Layoutnummer, Linienart, Höhe …', steps: ['Oben links auf ⓘ klicken.'], target: '[data-action="line-info"]', press: true },
  { id: 'angebot', title: 'Angebot als PDF', place: 'anlage', keywords: ['angebot', 'pdf', 'preis', 'kunde', 'herunterladen', 'offerte'],
    text: 'Angebot mit Positionen, Bildern und Preisen als PDF.', steps: ['Oben auf „Angebot (PDF)“ klicken.', 'Teile auswählen, dann herunterladen.'], target: '[data-action="offer"]' },
  { id: 'zeichnung', title: 'Zeichnung öffnen', place: 'anlage', keywords: ['zeichnung', 'plan', 'blatt', 'cad', 'ansicht', 'pdf'],
    text: 'Blatt mit Rahmen, Schriftkopf und Ansichten aus dem 3D.', steps: ['Oben auf „Zeichnung“ klicken.'], target: '[data-action="drawing"]', press: true },
  { id: 'maschinengruppe-speichern', title: 'Als Maschinengruppe speichern', place: 'anlage', keywords: ['maschinengruppe', 'gruppe', 'speichern', 'vorlage', 'baugruppe'],
    text: 'Die Aufstellung mit allen Optionen als Maschinengruppe in den Katalog speichern (nur Admin, im Gruppen-Raum).', steps: ['Admin → Maschinengruppen → Gruppe im 3D-Raum bauen.', 'Oben „Als Maschinengruppe abspeichern“.'], target: '[data-action="save-group"]' },
  { id: 'grundriss', title: '3D / Grundriss umschalten', place: 'anlage', keywords: ['grundriss', 'draufsicht', 'oben', '2d', '3d', 'ansicht'],
    text: 'Zwischen 3D und Draufsicht (Grundriss) wechseln.', steps: ['Oben „3D“ oder „Grundriss“ antippen.'], target: '[data-view="plan"]' },
  { id: 'alles-zeigen', title: 'Alles zeigen (Zoom auf Anlage)', place: 'anlage', keywords: ['zoom', 'alles', 'einpassen', 'fit', 'ganze anlage'],
    text: 'Kamera so stellen, dass die ganze Anlage zu sehen ist.', steps: ['Oben auf „Alles zeigen“ klicken.'], target: '[data-action="fit"]' },
  { id: 'zentrale', title: 'Funktionszentrale (alle Fenster auf dem zweiten Bildschirm)', place: 'anlage', keywords: ['zentrale', 'funktionszentrale', 'zweiter bildschirm', 'monitor', 'vollbild', 'reiter', 'dialog', 'fenster'],
    text: 'Alle Fenster (Positionen, Kapa, Halle, Zaun …) in einem eigenen Fenster mit Reitern oben – das 3D im Hauptfenster ändert sich live.', steps: ['Oben das Symbol mit den zwei Bildschirmen drücken.', 'Fenster auf den zweiten Bildschirm, rechts oben Vollbild.', 'Oben zwischen den Reitern umschalten (Alt+1 … Alt+9).', '„Zurück ins Hauptfenster“ oder Fenster schließen – alles ist wieder wie vorher.'], target: '[data-action="hub"]' },
  { id: 'neues-fenster', title: 'Zweiter Bildschirm / abdocken', place: 'anlage', keywords: ['fenster', 'bildschirm', 'zweiter', 'abdocken', 'monitor', 'popout'],
    text: 'Anlage in neuem Fenster; Fenster (Positionen, Kapa …) mit ⧉ abdocken.', steps: ['Oben „In neuem Fenster öffnen“ – oder an einer Karte oben ⧉.'], target: '[data-action="window"]' },
  { id: 'mein-name', title: 'Dein Name (für die Kollegen)', place: 'anlage', keywords: ['name', 'benutzer', 'wer', 'kollege'],
    text: 'Wird den anderen gezeigt, wenn du eine Anlage bearbeitest.', steps: ['Auge 👁 → „Dein Name“.'], open: ['[data-action="view-menu"]'], target: '[data-my-name]' },
  { id: 'maschinengruppe-tauschen', title: 'Maschinengruppe einfügen / tauschen', place: 'anlage', keywords: ['maschinengruppe', 'tauschen', 'ersetzen', 'gruppe'],
    text: 'Gruppen aus dem Katalog einsetzen, in der Anlage tauschen oder lösen.', steps: ['Leiste unten → Kategorie „MG“.', 'An einer eingefügten Gruppe in den Positionen ⋯ → Tauschen.'] },

  { id: 'cad-export', title: '3D-Export (STEP / IFC)', place: 'anlage', keywords: ['step', 'stp', 'ifc', 'export', 'solid edge', 'tekla', 'bim', 'cad', 'kollision', '3d-datei'],
    text: 'Ganze Linie als 3D-Datei: STEP für Solid Edge, IFC für Tekla. mm, Nullpunkt Basis, Y = Förderrichtung, Z oben, Teile heißen wie ihr Kurzzeichen.',
    steps: ['Oben auf „3D-Export“ klicken.', 'Format (STEP oder IFC) und Detailstufe (Quader oder 3D-Modell) wählen.', '„Datei herunterladen“.'], target: '[data-action="cad-export"]', press: true },
  // ---------- Zeichnung ----------
  { id: 'drucken', title: 'Zeichnung drucken', place: 'zeichnung', keywords: ['drucken', 'drucker', 'print', 'papier', 'a4', 'a3'],
    text: 'In Originalgröße oder auf A4/A3 drucken.', steps: ['Zeichnung öffnen.', 'Oben links „Drucken“ – oder Strg+P.'], target: '[data-drw="print"]', press: true, keys: ['Strg+P'] },
  { id: 'zeichnung-pdf', title: 'Zeichnung als PDF', place: 'zeichnung', keywords: ['pdf', 'herunterladen', 'export', 'speichern'],
    text: 'Alle Blätter als PDF herunterladen.', steps: ['Zeichnung öffnen.', 'Oben links „PDF“.'], target: '[data-drw="pdf"]' },
  { id: 'ansichten', title: 'Ansichten aufs Blatt', place: 'zeichnung', keywords: ['ansicht', 'oben', 'vorne', 'seite', 'rechts', 'links', 'hinten'],
    text: 'Draufsicht, Seitenansichten aus dem 3D aufs Blatt.', steps: ['Menü „Ansichten“: Oben, Rechts, Links, Vorne, Hinten antippen.'], target: '.drw-grp[aria-label="Ansichten"]' },
  { id: 'schnitt', title: 'Schnitt in eine Ansicht legen', place: 'zeichnung', keywords: ['schnitt', 'schnittlinie', 'querschnitt'],
    text: 'Senkrechte Schnittlinie in eine Ansicht legen.', steps: ['Ansicht auf dem Blatt antippen.', 'Im Menü „Ansicht: …“ auf „Schnitt“.'] },
  { id: 'blatt-format', title: 'Blattformat und Maßstab', place: 'zeichnung', keywords: ['format', 'a0', 'a1', 'a2', 'a3', 'a4', 'maßstab', 'blatt', 'din', 'iso'],
    text: 'Format (DIN/ISO) und Maßstab des Blatts.', steps: ['Menü „Blatt“: Format und Maßstab wählen.', '„Maßstab passend“ / „Vorschlag“ rechnen es selbst.'], target: '[data-drw-format]' },
  { id: 'bemassen', title: 'Bemaßen (Maße setzen)', place: 'zeichnung', keywords: ['maß', 'bemaßung', 'bemaßen', 'länge', 'abstand', 'einheit', 'ø', 'radius'],
    text: '2 Punkte anklicken, Maßlinie hinziehen. Einheit mm/cm/m und Zeichen wie Ø, R einstellbar.', steps: ['Menü „Bemaßen“ → „Maß“.', 'Zwei Punkte anklicken, dann Maßlinie hinziehen.'], target: '[data-drw="dim-auto"]', press: true },
  { id: 'stueckliste', title: 'Stückliste aufs Blatt', place: 'zeichnung', keywords: ['stückliste', 'tabelle', 'bom', 'teile', 'liste'],
    text: 'Stückliste mit wählbaren Spalten aufs Blatt.', steps: ['Menü „Einfügen“ → „Stückliste“.'], target: '[data-drw="bom-add"], [data-drw="bom-pick"]' },
  { id: 'prozesssymbole', title: 'Prozesssymbole', place: 'zeichnung', keywords: ['prozess', 'symbol', 'stamm', 'schnittbild', 'pfeil'],
    text: 'Zeigt, wie der Stamm aus der Maschine kommt (aus dem Schnittbild).', steps: ['Menü „Einfügen“ → „Prozesssymbole“.'], target: '[data-drw="psym-panel"]', press: true },
  { id: 'schriftkopf', title: 'Schriftkopf bearbeiten', place: 'zeichnung', keywords: ['schriftkopf', 'titel', 'kopf', 'zeichner', 'datum'],
    text: 'Schriftfeld unten rechts ausfüllen.', steps: ['Menü „Einfügen“ → „Schriftkopf“.'], target: '[data-drw="title-panel"]', press: true },
  { id: 'symbol-bibliothek', title: 'Symbol-Bibliothek', place: 'zeichnung', keywords: ['symbol', 'bibliothek', 'zeichen', 'block'],
    text: 'Symbole aufs Blatt ziehen.', steps: ['Menü „Einfügen“ → „Bibliothek“.'], target: '[data-drw="lib-panel"]', press: true },
  { id: 'freitext', title: 'Text aufs Blatt', place: 'zeichnung', keywords: ['text', 'notiz', 'beschriften', 'schreiben'],
    text: 'Freitext aufs Blatt setzen.', steps: ['Menü „Einfügen“ → „Text“.'], target: '[data-drw="add-text"]' },
  { id: 'formen', title: 'Formen zeichnen und ändern', place: 'zeichnung', keywords: ['linie', 'rechteck', 'kreis', 'zeichnen', 'form', 'verschieben', 'kopieren', 'spiegeln'],
    text: 'Eigene Linien, Rechtecke, Kreise; ändern mit Verschieben, Kopieren, Drehen …', steps: ['Menü „Zeichnen“ bzw. „Ändern“.', 'Werte eintippen, Enter. Esc = zurück.'], target: '.drw-grp[aria-label="Zeichnen"]' },
  { id: 'einfaerben', title: 'Ansicht einfärben', place: 'zeichnung', keywords: ['farbe', 'einfärben', 'bereich', 'bunt'],
    text: 'Einfärben nach Bereich oder je Position.', steps: ['Ansicht antippen.', 'Menü „Ansicht: …“ → „Farben“.'] },
  { id: 'zuschneiden', title: 'Ansicht zuschneiden / Elemente ausblenden', place: 'zeichnung', keywords: ['ausschnitt', 'zuschneiden', 'crop', 'ausblenden', 'elemente'],
    text: 'Nur einen Teil der Ansicht zeigen oder einzelne Maschinen ausblenden.', steps: ['Ansicht antippen.', '„Ausschnitt“ (blaue Griffe ziehen) oder „Elemente“.'] },
  { id: 'zeichnung-glaesern', title: 'Zeichnung: Element gläsern / ausblenden', place: 'zeichnung', keywords: ['gläsern', 'glas', 'durchsichtig', 'verdeckt', 'verdeckte kanten', 'gestrichelt', 'ausblenden', 'laufweg', 'elemente'],
    text: 'Je Ansicht jedes Element sichtbar, gläsern (Kanten dahinter gestrichelt) oder ausgeblendet (Kanten darunter werden sichtbar) schalten – einzeln oder ganze Gruppe.', steps: ['Ansicht antippen.', 'Rechts „Elemente“ aufklappen.', 'Je Zeile Auge, Glas oder durchgestrichenes Auge wählen; die Zeile der Gruppe (z. B. Maschinen) gilt für alle.'] },
  { id: 'zeichnung-rahmen', title: 'Rahmenauswahl in der Zeichnung', place: 'zeichnung', keywords: ['rahmen', 'auswahl', 'mehrere', 'markieren'],
    text: 'Mehrere Teile auf dem Blatt markieren.', steps: ['Menü „Bearbeiten“ → „Rahmen“ oder Taste B.', 'Rahmen aufziehen.'], target: '[data-drw="box-mode"]', press: true, keys: ['B'] },
  { id: 'zeichnung-fenster', title: 'Zeichnung in eigenem Fenster', place: 'zeichnung', keywords: ['fenster', 'zweiter bildschirm', 'abdocken'],
    text: 'Zeichnung auf den zweiten Bildschirm ziehen.', steps: ['Oben rechts „Eigenes Fenster“.'], target: '[data-drw="undock"]' },
  { id: 'kurzzeichen-zeichnung', title: 'Kurzzeichen in der Zeichnung verschieben', place: 'zeichnung', keywords: ['kurzzeichen', 'verschieben', 'bezugslinie', 'hinweislinie'],
    text: 'Kurzzeichen ziehen; Doppelklick = zurück; Bezugslinie ausblendbar.', steps: ['Kurzzeichen auf dem Blatt anfassen und ziehen.', 'Doppelklick setzt es zurück.'] },

  // ---------- Admin ----------
  { id: 'katalog-assets', title: 'Katalog: Assets (Maschinen)', place: 'admin', keywords: ['katalog', 'asset', 'maschine', 'tabelle', 'excel', 'anlegen', 'neu'],
    text: 'Excel-artige Tabelle aller Maschinen: sortieren, filtern, Zellen direkt ändern.', steps: ['Admin → Assets → Kachel „Assets“.', '„+ Asset“ legt eine neue Maschine an.'], target: '[data-tab="assets"]', press: true },
  { id: 'asset-kopieren', title: 'Asset kopieren', place: 'admin', keywords: ['kopieren', 'duplizieren', 'kopie', 'doppeln'],
    text: 'Neue Maschine mit allen Einstellungen – Modell danach tauschen.', steps: ['Admin → Assets → Kachel „Assets“.', 'In der Zeile auf ⧉ klicken.'], open: ['[data-tab="assets"]'], target: '[data-action="copy"]' },
  { id: 'csv-import', title: 'CSV-Import (viele auf einmal)', place: 'admin', keywords: ['csv', 'import', 'excel', 'viele', 'liste', 'hochladen'],
    text: 'Viele Assets oder NGO auf einmal aus einer CSV-Datei anlegen.', steps: ['Admin → Assets → Kachel „Assets“.', 'Oben „⇪ CSV-Import“.'], open: ['[data-tab="assets"]'], target: '[data-action="csv-import"]' },
  { id: 'neue-pa', title: 'Neue PA (parametrisches Bauteil)', place: 'admin', keywords: ['pa', 'parametrisch', 'bauteil', 'skizze', 'editor', 'quader', 'zylinder'],
    text: 'Bauteil mit Variablen und Elementen komplett im Konfigurator bauen.', steps: ['Admin → Assets → Kachel „Assets“.', 'Oben „＋ Neue PA“.'], open: ['[data-tab="assets"]'], target: '[data-action="new-pa"]' },
  { id: 'aktiv-inaktiv', title: 'Asset aktiv / inaktiv', place: 'admin', keywords: ['aktiv', 'inaktiv', 'ausblenden', 'verstecken', 'deaktivieren'],
    text: 'Inaktive Assets sind im Konfigurator ausgeblendet.', steps: ['Admin → Assets → Kachel „Assets“.', 'Spalte „Aktiv“: Haken setzen/entfernen.'], target: '[data-tab="assets"]', press: true },
  { id: 'maschinengruppen', title: 'Maschinengruppen pflegen', place: 'admin', keywords: ['maschinengruppe', 'gruppe', 'mg', 'baugruppe'],
    text: 'Gruppen im 3D-Raum bauen und speichern.', steps: ['Admin → Assets → Kachel „Maschinengruppen“.'], target: '[data-tab="groups"]', press: true },
  { id: 'bausteine', title: 'Bausteine', place: 'admin', keywords: ['baustein', 'bibliothek', 'teil'],
    text: 'Bausteine für den PA-Editor.', steps: ['Admin → Assets → Kachel „Bausteine“.'], target: '[data-tab="parts"]', press: true },
  { id: 'zeichnungssymbole', title: 'Zeichnungssymbole', place: 'admin', keywords: ['symbol', 'zeichnung', 'bibliothek'],
    text: 'Symbol-Bibliothek der Zeichnung pflegen.', steps: ['Admin → Einstellungen → Kachel „Zeichnungssymbole“.'], target: '[data-tab="symbols"]', press: true },
  { id: 'ngo', title: 'NGO-Vorlagen (Optionen, Preisformeln)', place: 'admin', keywords: ['ngo', 'option', 'vorlage', 'preis', 'formel', 'aufpreis'],
    text: 'Nicht-grafische Optionen mit Preis oder Preisformel.', steps: ['Admin → Assets → Kachel „NGO-Vorlagen“.'], target: '[data-tab="ngo"]', press: true },
  { id: 'infofelder', title: 'Infofelder', place: 'admin', keywords: ['infofeld', 'feld', 'eigenschaft', 'spalte'],
    text: 'Eigene Felder je Asset (Zahl oder Text).', steps: ['Admin → Assets → Kachel „Infofelder“.'], target: '[data-tab="fields"]', press: true },
  { id: 'verkaufs-layout', title: 'Verkaufs-Infos (Layout)', place: 'admin', keywords: ['verkauf', 'layout', 'felder', 'kopfdaten'],
    text: 'Welche Felder in den Verkaufs-Infos erscheinen.', steps: ['Admin → Einstellungen → Kachel „Verkaufs-Infos“.'], target: '[data-tab="lineFields"]', press: true },
  { id: 'kategorien', title: 'Kategorien & Maschinenarten', place: 'admin', keywords: ['kategorie', 'maschinenart', 'art', 'typ'],
    text: 'Kategorien und Maschinenarten pflegen.', steps: ['Admin → Assets → Kachel „Kategorien & Maschinenarten“.'], target: '[data-tab="categories"]', press: true },
  { id: 'anschlusspunkte', title: 'Anschlusspunkte eines Assets', place: 'asset', keywords: ['anschlusspunkt', 'punkt', 'grün', 'einfügepunkt', 'übertragen', 'ziehen'],
    text: 'Punkte im 3D ziehen und auf andere Maschinen übertragen.', steps: ['Admin → Assets → Maschine öffnen.', 'Abschnitt „Anschlusspunkte“.'] },
  { id: '3d-modell-hochladen', title: '3D-Modell hochladen (GLB, STEP oder ZIP)', place: 'asset', keywords: ['3d', 'modell', 'glb', 'step', 'stp', 'zip', 'hochladen', 'upload', '3d-datei'],
    text: 'GLB oder STEP hochladen – oder eine ZIP mit beiden: Das GLB wird angezeigt, das STEP automatisch für den STEP/IFC-Export mitgespeichert.', steps: ['Admin → Assets → Maschine öffnen.', 'Reiter „3D-Datei“ → „3D-Modell hochladen“.', 'GLB, STEP oder ZIP (mit GLB + STEP) wählen.'] },
  { id: 'planungs-pdf', title: 'Planungs-PDF hochladen', place: 'asset', keywords: ['planung', 'pdf', 'hochladen'],
    text: 'Mehrere Planungs-PDFs je Asset, sichtbar im Fenster Einstellungen.', steps: ['Admin → Assets → Maschine öffnen.', 'Abschnitt „Planungs-PDF“.'] },
  { id: 'prospektbild', title: 'Bild fürs Angebot', place: 'asset', keywords: ['bild', 'foto', 'prospekt', 'angebot', 'jpg', 'png'],
    text: 'Eigenes Bild je Asset im Angebot (JPG/PNG/WebP).', steps: ['Admin → Assets → Maschine öffnen.', 'Reiter „Allgemein“ → Bild fürs Angebot.'] },
  { id: 'datenblatt-clip', title: 'Produktdatenblatt und Clip hinterlegen', place: 'asset', keywords: ['datenblatt', 'produktdatenblatt', 'clip', 'video', 'animation', 'youtube', 'info', 'katalog', 'prospekt'],
    text: 'Datenblätter (PDF/Bild) und Clips (Video oder Link) je Asset – im Konfigurator über die ⓘ-Bubble abrufbar.', steps: ['Admin → Asset öffnen → Reiter „Allgemein“.', 'Kasten „Produkt-Infos: Datenblatt & Clip“: Datenblatt hochladen, Video hochladen oder Link einfügen.'], target: '[data-info-box]' },
  { id: 'asset-speichern', title: 'Asset speichern', place: 'asset', keywords: ['speichern', 'sichern', 'strg+s'],
    text: 'Änderungen am Asset speichern.', steps: ['Unten „Speichern“ – oder Strg+S.'], keys: ['Strg+S'] },
  { id: 'skizzierer', title: 'Skizzierer (2D-Skizze im PA-Editor)', place: 'pa', keywords: ['skizze', 'skizzierer', 'linie', 'bogen', 'kreis', 'bemaßen', 'beziehung', 'extrudieren'],
    text: '2D-Skizze mit Beziehungen und Bemaßung, wird extrudiert.', steps: ['PA öffnen → Element „Skizze“.', 'Werkzeuge per Taste: L Linie, K Kreis, R Rechteck, M Bemaßen …'] },
];

export const SHORTCUTS: HelpShortcut[] = [
  // Überall
  { keys: ['Strg+K', '?', 'F1'], what: 'Hilfe / Funktionssuche öffnen', place: 'ueberall', feature: 'hilfe' },
  { keys: ['Esc'], what: 'Fenster oder Menü schließen, Auswahl aufheben', place: 'ueberall' },
  { keys: ['Umschalt+Enter', 'Alt+Enter', 'Strg+Enter'], what: 'Neue Zeile im Kurzzeichen-Feld (Enter allein = übernehmen)', place: 'ueberall', feature: 'kurzzeichen-umbenennen' },
  { keys: ['Enter'], what: 'Eingabe übernehmen (Tabellenzelle, Name, Maß)', place: 'ueberall' },

  // Anlage
  { keys: ['Q'], what: 'Radialmenü an der Maus öffnen/schließen', place: 'anlage', feature: 'radial' },
  { keys: ['1 … 9, 0', 'Pfeiltasten', 'Enter'], what: 'Im Radialmenü: Knopf wählen und ausführen', place: 'anlage', feature: 'radial' },
  { keys: ['B'], what: 'Rahmenauswahl ein/aus', place: 'anlage', feature: 'rahmenauswahl' },
  { keys: ['Umschalt+Ziehen'], what: 'Rahmen aufziehen ohne Knopf', place: 'anlage', feature: 'rahmenauswahl' },
  { keys: ['S'], what: 'Animation Start / Stopp', place: 'anlage', feature: 'animation' },
  { keys: ['X'], what: 'Animation anhalten und zurück auf Anfang', place: 'anlage', feature: 'animation' },
  { keys: ['Leertaste'], what: 'Fenster „Einstellungen“ der aktiven Maschine öffnen', place: 'anlage', feature: 'einstellungen' },
  { keys: ['Leertaste'], what: 'Im Fenster „Einstellungen“: Übernehmen', place: 'anlage', feature: 'einstellungen' },
  { keys: ['Strg+Z'], what: 'Rückgängig', place: 'anlage', feature: 'undo' },
  { keys: ['Strg+Y', 'Strg+Umschalt+Z'], what: 'Wiederholen', place: 'anlage', feature: 'undo' },
  { keys: ['Pfeiltasten'], what: 'Gewählte Maschine(n) im Raster verschieben (Richtung wie am Bildschirm)', place: 'anlage', feature: 'verschieben' },
  { keys: ['Umschalt+↑', 'Umschalt+↓'], what: 'Gewählte Maschine(n) hoch / runter (Z)', place: 'anlage', feature: 'verschieben' },
  { keys: ['R'], what: 'Gewählte Maschine um 90° drehen', place: 'anlage', feature: 'drehen' },
  { keys: ['R'], what: 'Beim Ziehen einer Maschine: drehen', place: 'anlage', feature: 'drehen' },
  { keys: ['Tab'], what: 'Beim Ziehen: anderen eigenen Anschlusspunkt nehmen', place: 'anlage', feature: 'maschine-setzen' },
  { keys: ['Entf'], what: 'Gewählte Maschine bzw. alle markierten löschen', place: 'anlage', feature: 'loeschen' },
  { keys: ['Esc'], what: 'Auswahl aufheben, Ziehen abbrechen, offene Karte einklappen', place: 'anlage' },
  { keys: ['Klick ins 3D'], what: 'Offene Fenster schließen (Positionen, Kapa, Zaun, Hintergründe) – abgedockte und solche mit Eingabe bleiben', place: 'anlage' },
  { keys: ['↑', '↓', 'Enter', 'Esc'], what: 'Schnell-Einfüger am Punkt: wählen, einsetzen, schließen', place: 'anlage', feature: 'maschine-setzen' },
  { keys: ['Esc'], what: 'Messen: letzten Punkt zurück bzw. Messen beenden', place: 'anlage', feature: 'messen' },
  { keys: ['Enter'], what: 'Zaun zeichnen: fertig', place: 'anlage', feature: 'zaun' },
  { keys: ['Esc'], what: 'Zaun zeichnen: beenden (ab 2 Punkten wird er übernommen)', place: 'anlage', feature: 'zaun' },
  { keys: ['Rücktaste', 'Entf'], what: 'Zaun zeichnen: letzten Punkt entfernen', place: 'anlage', feature: 'zaun' },
  { keys: ['R'], what: 'Tür/Schiebetür drehen (beim Ziehen oder angeklickt)', place: 'anlage', feature: 'tuer-drehen' },
  { keys: ['Entf'], what: 'Gewählte Tür, Zaun-Ecke oder ganzen Zaun löschen', place: 'anlage', feature: 'zaun' },

  // Zeichnung
  { keys: ['Strg+P'], what: 'Zeichnung drucken', place: 'zeichnung', feature: 'drucken' },
  { keys: ['Strg+Z'], what: 'Rückgängig', place: 'zeichnung' },
  { keys: ['Strg+Y', 'Strg+Umschalt+Z'], what: 'Wiederholen', place: 'zeichnung' },
  { keys: ['B'], what: 'Rahmenauswahl ein/aus', place: 'zeichnung', feature: 'zeichnung-rahmen' },
  { keys: ['Strg+A'], what: 'Alles auf dem Blatt markieren', place: 'zeichnung' },
  { keys: ['Entf'], what: 'Markiertes löschen', place: 'zeichnung' },
  { keys: ['Pfeiltasten'], what: 'Markiertes verschieben (mit Umschalt: 10-fach)', place: 'zeichnung' },
  { keys: ['Leertaste+Ziehen'], what: 'Blatt verschieben (Hand)', place: 'zeichnung' },
  { keys: ['Esc'], what: 'Werkzeug beenden, Auswahl aufheben, dann Zeichnung schließen', place: 'zeichnung' },
  { keys: ['Ziffern', 'Enter'], what: 'Formen-Werkzeug: Wert eintippen und übernehmen', place: 'zeichnung', feature: 'formen' },
  { keys: ['Umschalt'], what: 'Formen-Werkzeug: gerade (waagrecht/senkrecht) halten', place: 'zeichnung', feature: 'formen' },

  // Admin
  { keys: ['Strg+S'], what: 'Asset speichern', place: 'asset', feature: 'asset-speichern' },
  { keys: ['Enter', 'Esc'], what: 'Katalog-Tabelle: Zelle übernehmen / verwerfen', place: 'admin', feature: 'katalog-assets' },
  { keys: ['↑', '↓'], what: 'Sortierliste: Eintrag am Griff ⠿ nach oben / unten', place: 'admin' },

  // Skizzierer
  { keys: ['L'], what: 'Linie', place: 'pa', feature: 'skizzierer' },
  { keys: ['Z'], what: 'Linienzug', place: 'pa', feature: 'skizzierer' },
  { keys: ['B'], what: 'Bogen', place: 'pa', feature: 'skizzierer' },
  { keys: ['G'], what: 'Bogen tangential', place: 'pa', feature: 'skizzierer' },
  { keys: ['K'], what: 'Kreis', place: 'pa', feature: 'skizzierer' },
  { keys: ['R'], what: 'Rechteck', place: 'pa', feature: 'skizzierer' },
  { keys: ['T'], what: 'Trimmen', place: 'pa', feature: 'skizzierer' },
  { keys: ['F'], what: 'Rundung', place: 'pa', feature: 'skizzierer' },
  { keys: ['V'], what: 'Verlängern', place: 'pa', feature: 'skizzierer' },
  { keys: ['I'], what: 'Teilen', place: 'pa', feature: 'skizzierer' },
  { keys: ['O'], what: 'Versatz', place: 'pa', feature: 'skizzierer' },
  { keys: ['A'], what: 'Fase', place: 'pa', feature: 'skizzierer' },
  { keys: ['S'], what: 'Spiegeln', place: 'pa', feature: 'skizzierer' },
  { keys: ['M'], what: 'Bemaßen', place: 'pa', feature: 'skizzierer' },
  { keys: ['H'], what: 'Gewählte Elemente zu Hilfslinien (und zurück)', place: 'pa', feature: 'skizzierer' },
  { keys: ['Entf'], what: 'Gewähltes löschen', place: 'pa', feature: 'skizzierer' },
  { keys: ['Enter'], what: 'Laufenden Befehl beenden', place: 'pa', feature: 'skizzierer' },
  { keys: ['Esc'], what: 'Befehl → Werkzeug → Auswahl beenden', place: 'pa', feature: 'skizzierer' },
  { keys: ['Strg+Z', 'Strg+Y'], what: 'Rückgängig / Wiederholen', place: 'pa', feature: 'skizzierer' },
];

/** Kurze Anleitungen (FAQ). Weitere Texte folgen in einer späteren Stufe. */
export const FAQ: HelpFaq[] = [
  { id: 'faq-erste-anlage', q: 'Wie baue ich meine erste Anlage?', feature: 'neue-anlage', keywords: ['anfangen', 'start', 'neu'],
    steps: ['Übersicht → „Neue Anlage konfigurieren“ → „+ Neue Anlage“.', 'Im 3D auf das ＋ am Nullpunkt tippen und die erste Maschine wählen.', 'Am ⊕ der Maschine die nächste ansetzen.', 'Leertaste öffnet die Einstellungen der aktiven Maschine.'] },
  { id: 'faq-glaesern', q: 'Wie mache ich eine Maschine durchsichtig?', feature: 'glaesern', keywords: ['gläsern', 'transparent'],
    steps: ['Oben auf das Auge 👁 klicken.', 'Im Abschnitt „Gläsern“ den Haken bei der Maschine, Art oder Kategorie setzen.', 'Schneller: in den Positionen auf ◇ tippen.'] },
  { id: 'faq-zaun', q: 'Wie zeichne ich einen Sicherheitszaun?', feature: 'zaun',
    steps: ['Oben auf den Zaun-Knopf klicken.', '„Zeichnen“ antippen und die Eckpunkte im 3D anklicken.', 'Enter = fertig. Türen aus dem Fenster ins Zaunfeld ziehen, R = drehen.'] },
  { id: 'faq-drucken', q: 'Wie drucke ich die Zeichnung?', feature: 'drucken',
    steps: ['In der Anlage oben „Zeichnung“ öffnen.', 'Oben links „Drucken“ oder Strg+P.', 'Originalgröße oder A4/A3 wählen.'] },
  { id: 'faq-angebot', q: 'Wie erstelle ich ein Angebot?', feature: 'angebot',
    steps: ['In der Anlage oben „Angebot (PDF)“ klicken.', 'Gewünschte Teile anhaken (Bilder, Kapazität …).', 'Herunterladen.'] },
  { id: 'faq-mehrere', q: 'Wie verschiebe oder lösche ich mehrere Maschinen auf einmal?', feature: 'rahmenauswahl',
    steps: ['Taste B (oder Rahmen-Knopf oben).', 'Rahmen um die Maschinen aufziehen.', 'Pfeiltasten = verschieben, Entf = löschen.'] },
  { id: 'faq-kapa', q: 'Wie berechne ich die Kapazität?', feature: 'kapazitaet',
    steps: ['Oben in der Knopfleiste → „Kapa / Animation“.', 'Reiter „📋 Maschinen“: festlegen, was jede Maschine macht.', 'Reiter „📊 Kapazität“ ablesen, unten als PDF.'] },
  { id: 'faq-hallenplan', q: 'Wie lege ich den Hallenplan unter die Anlage?', feature: 'hintergruende',
    steps: ['Oben auf „Hintergründe“ klicken.', 'DWG/DXF hochladen.', 'Maßstab einstellen (z. B. eine bekannte Länge messen).'] },
  { id: 'faq-falsch', q: 'Ich habe etwas falsch gemacht – wie nehme ich es zurück?', feature: 'undo',
    steps: ['Strg+Z drücken (oder oben den Rückgängig-Pfeil).', 'Strg+Y holt es wieder.'] },
  { id: 'faq-neue-maschine', q: 'Wie lege ich eine neue Maschine im Katalog an?', feature: 'katalog-assets',
    steps: ['Startseite → „Admin-Bereich“ → Admin-Passwort.', '„Assets“ → Kachel „Assets“ → „+ Asset“ (oder ⧉ bei einer ähnlichen Maschine).', 'Name, Kurzzeichen, 3D-Modell eintragen, Strg+S.'] },
];

export const featureById = (id: string): HelpFeature | undefined => FEATURES.find((f) => f.id === id);
