import { UI_ICONS } from '@/ui/icons';
import { errorText } from '@/core/errors';
import { routeParam, navigate } from '@/core/router';
import { newId, patchAsset, saveDrawSymbol, watchCatalog, watchColors, type Catalog } from '@/data/catalog-repo';
import { getGlobalColors, setGlobalColors, setProjectColors } from '@/ui/color-picker';
import type { DrawSymbol } from '@/domain/draw-symbols';
import { isAdmin } from '@/data/auth';
import type { ProcessDef } from '@/domain/simulation/process';
import { fileUrl } from '@/data/model-storage';
import { saveProject, watchProject, watchProjects } from '@/data/projects-repo';
import { mergeProject } from '@/domain/project-merge';
import { itemCode, withCodeParts } from '@/domain/machine-code';
import { connectionOk, onConnection } from '@/data/fs';
import { setPartOverride } from '@/render3d/generators/pa-parts';
import { adoptCurrent, catalogChanges, changedParts, frozenAssets, markReviewed, outdatedAssets, refreshPrices, withFrozen } from '@/domain/frozen';
import type { OfferLayout, OfferTemplate, OfferTemplates } from '@/domain/offer-layout';
import type { ExtraRates } from '@/domain/offer-extras';
import { extrasHtml, readExtras, sameExtras } from './offer-extras-ui';
import { LANGS, isForeign, langName, localeOf, type ForeignLang, type Lang } from '@/domain/offer-i18n';
import type { DesignAssets, Img } from './offer-layout-pdf';
import { catalogNgoSet, defaultNgoValue, displayName, firstLine, kennung, formatEuro, selectedChoices, isActive, isGroup, itemNgoSet, itemPrice, isItemFixed, hasAssetInfo, sawFloorZ, sawFloorT, machineBaseZ, snapshotNgos, type Asset, type Ngo, type NgoOwner, type Project, type ProjectItem } from '@/domain/catalog';
import { showTagHint, tagNewlineKey, tagRows, TAG_NEWLINE_HINT } from '@/ui/tag-input';
import { GRID_STEPS, isPrefixOnly, itemLabels, kurzPrefix, normalizeTag, normRot, tagLine, tagParts } from '@/domain/placement';
import { itemOptions, optTagId, splitTagId, tagOf, withTag } from '@/domain/option-tags';
import { moveItem, normalizePos, positionNumbers, targetForNumber } from '@/domain/positions';
import { anchorPoint, carry, chainParents, followers, prevDistance, refPoint, withParents } from '@/domain/chain';
import { areaGroups, areaOf, dissolveArea, editArea, isColor, moveManyToArea, moveToArea, normalizeAreas, rangeText, splitAt, type AreaGroup, type AreaState } from '@/domain/areas';
import { isDockFrame, nearestDir, portInfoText, type Port, type PortDir } from '@/domain/ports';
import { family, INSERT_NAME, ownMatches, relationAt } from '@/domain/rules';
import { FRONT_NAME, typeRelation } from '@/domain/type-gaps';
import { byUse, countPortUsage, useScore, type PortUsage } from '@/domain/port-usage';
import { esc, holdWhileEditing, onAction, toast } from '@/ui/dom';
import { applyUndoData, describeChange, sameData, undoData, type UndoStep } from '@/domain/undo-history';
import { bindStatusBar, statusBarHtml } from '@/ui/status-bar';
import { openDialog } from '@/ui/dialog';
import { bindThemeButton, sizeButtonHtml, themeButtonHtml } from '@/ui/theme';
import { versionHtml } from '@/ui/layout';
import { lineVersion } from '@/domain/line-vars';
import { openSettingsPopup } from './settings-popup';
import { familyOf, genDerive, genKey, genOf, setLineVars, snapshotGen } from '@/domain/generators';
import { presetAfter } from '@/domain/generators/pa';
import { lineKinds, openLineDialog } from './line-info';
import { myName, setMyName, startSoftLock, storedName, type LockMode } from './soft-lock';
import { createBackdropPanel } from './backdrop-panel';
import { createCloudPanel } from './cloud-panel';
import { CLOUD_DRAW_COLOR } from '@/domain/cloud';
import { createFencePanel } from './fence-panel';
import { createHallPanel } from './hall-panel';
import { createImportPanel } from './import-panel';
import { importName } from '@/domain/import3d';
import { createWalkwayPanel } from './walkway-panel';
import { createMirrorPanel } from './mirror-panel';
import { mirrorName } from '@/domain/mirror';
import { activeTwinSets, applyTwinShow, dropMirrors, makeTwins, replaceOrigins, TWIN_SHOWS, twinCounts, twinSetName, twinStates, type TwinSet, type TwinShow } from '@/domain/twin';
import { createSubstructurePanel } from './substructure-panel';
import { subName } from '@/domain/substructure';
import { laufArtOf, walkAssets, walkTags, type Box2 } from '@/domain/walkway';
import { withWalkways, walkName } from '@/domain/walkway-offer';
import { hallLayout } from '@/domain/hall';
import { hallName, hallsOf } from '@/domain/hall';
import { fenceAssets, fencePoints, fenceTags, insertTags, type Fence } from '@/domain/fence';
import { fenceDrawingCounts, withFences } from '@/domain/fence-offer';
import type { BomRow } from '@/domain/drawing-bom';
import type { Offer } from '@/domain/offer';
import { groupOffers, groupParts, openSaveGroupDialog, type GroupOffer } from './machine-group-support';
import { placeGroupItems, removeRun, replaceRun, runItems, runNeighbours } from '@/domain/machine-groups';
import { spaceMouse, type SpaceSpeed } from '@/render3d/space-mouse';
import { catKey, glassGroups, inKind, setGlass, typeKey } from '@/domain/glass';
import { passColor, routePath, routeStations, splitKey, type RouteGeo, type RouteStep } from '@/domain/route';
import { asConveyMode, cleanConveyor, CONVEY_MODES, itemConveyor, loopAncestors, loopPath, loops, loopTargets, loopUids, readSpeed } from '@/domain/loop';
import { createSideDock, dockHeadButtons } from './side-dock';
import { dockPopPanel } from './dock-pop';
import { createOfferLive } from './offer-live';
import { createRadialMenu, type RadialItem } from './radial-menu';
import { loadRadial, saveRadial, GROUP_ORDER, type PlantFn } from './plant-functions';
import { openRadialConfig } from './radial-config';
import { helpButtonHtml, setHelpRunner } from '@/features/hilfe/help';
import { clipPlay } from '@/domain/clip-link';
import type { VrHooks, VrInfo, VrMedia, VrNote, VrNoteTag, VrStation } from '@/render3d/vr-walk';
import type { VrMeasureRec } from '@/domain/vr-measures';
import type { NewSource, PlantScene, PortRef, SceneArea, SceneDisplay, SceneItem, SceneLink, SceneMove, ScenePanels, ToolAction } from '@/render3d/plant-scene';

const GRID_KEY = 'konfigurator.raster';
const ONLY_KEY = 'konfigurator.nur-erlaubte';
/** 0.060: Werkzeugwechselseite, die passen soll ('' = egal), gilt für alle Leisten */
/** 0.065: Auswahlleiste eingeklappt (sonst immer offen) */
const STRIP_KEY = 'konfigurator.leiste-zu';
/** Anzeige-Einstellungen (0.044): gelten für jede Anlage, gemerkt in diesem Browser */
const DISPLAY_KEY = 'konfigurator.anzeige';
/** 0.078 (Basti): ob Werkzeuge und Lage-Menü beim Start aufgeklappt sind – Einstellung im 👁-Menü */
const PANELS_KEY = 'konfigurator.aufgeklappt';
/** 0.095 (Basti): Optionen (NGO) nach dem Platzieren automatisch öffnen – Einstellung im 👁-Menü, Standard: ein */
const NGO_AUTO_KEY = 'konfigurator.ngo-auto';
/** 0.165: Fenster „Einstellungen“ auch bei Maschinen mit GO automatisch öffnen */
const GO_AUTO_KEY = 'konfigurator.go-auto';
/** 0.165: zugeklappte Bereiche im 👁-Menü (Überschriften) */
const VIEW_CLOSED_KEY = 'konfigurator.view-closed';
const DISPLAY_DEFAULT: SceneDisplay = { ports: { auto: true, cad: true, hand: true, ins: true }, labels: true, areas: true, axes: true, coords: true, gridLabels: true, gridArea: true, infos: true };
/** zugeklappte Bereiche in der Positionsliste (je Browser) */
const AREAS_CLOSED_KEY = 'konfigurator.bereiche-zu';
/** Angebot: Vorschaubilder zuletzt ein/aus (je Browser) */
const OFFER_PICS_KEY = 'konfigurator.angebot-bilder';
/** 0.129: zuletzt gewählte Abschnitte und Listen fürs Angebot (je Browser) */
const OFFER_PARTS_KEY = 'konfigurator.angebot-auswahl';
/** 0.404: Haken „Mit Briefpapier“ im Angebotsfenster */
const OFFER_LETTER_KEY = 'konfigurator.angebot-briefpapier';
/** 0.405: zuletzt gewählte Angebots-Vorlage */
const OFFER_TPL_KEY = 'konfigurator.angebot-vorlage';
type OfferOpts = { withAreas: boolean; pics: Set<string>; parts: Record<'cover' | 'summary' | 'table' | 'picture' | 'details' | 'capa', boolean>; lists: Set<string>; letter: boolean; /** 0.413: zweite Sprache (fehlt = nur Deutsch) */ lang?: ForeignLang };
/** 0.413: zuletzt gewählte zweite Sprache im Angebotsfenster */
const OFFER_LANG_KEY = 'konfigurator.angebot-sprache';
type OfferChoice = { parts: Record<string, boolean>; lists: Record<string, boolean> };
const OFFER_PARTS: { key: 'cover' | 'summary' | 'table' | 'picture' | 'details' | 'capa'; label: string; hint: string; def: boolean }[] = [
  { key: 'cover', label: 'Deckblatt', hint: 'Anlage als Zeichnung, Kunde + Standort, Layoutnummer', def: true },
  { key: 'summary', label: 'Zusammenfassung', hint: 'Verkaufs-Infos, Preise, Technik gesamt', def: true },
  { key: 'table', label: 'Positionsübersicht', hint: 'Tabelle aller Positionen mit Preisen', def: true },
  { key: 'picture', label: 'Gesamtansicht mit Positionsnummern', hint: 'Bild der Anlage, eigene Seite', def: false },
  { key: 'details', label: 'Positionen im Detail', hint: 'Je Position ein Kasten mit Optionen und Preisen', def: true },
  // 0.190 (Basti): Kapazität wie im Reiter 📊 Kapazität (Seitenfenster Kapa / Animation)
  { key: 'capa', label: 'Kapazität', hint: 'Takt, Stämme, Ausbeute, Mengen je Schicht/Tag/Woche/Monat/Jahr – eigene Seite', def: false },
];
const PORT_KINDS: { k: keyof SceneDisplay['ports']; color: string; text: string }[] = [
  { k: 'auto', color: 'linear-gradient(90deg,#dc2626 33%,#eab308 33% 66%,#94a3b8 66%)', text: 'automatisch (Flächenmitten): rot rechts/links · gelb vorne/hinten · grau oben/unten' },
  { k: 'cad', color: '#8b5cf6', text: 'lila · aus Solid Edge (DOCK_…)' },
  { k: 'hand', color: '#16a34a', text: 'grün · von Hand gesetzt' },
];
function loadJson<T extends object>(key: string, def: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (v && typeof v === 'object') {
      const out = { ...structuredClone(def), ...v };
      // Punkt-Arten einzeln ergänzen (neue Arten sind sichtbar)
      if ('ports' in def) out.ports = { ...(def.ports as object), ...(v.ports ?? {}) };
      return out;
    }
  } catch { /* egal */ }
  return structuredClone(def);
}
const saveJson = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* egal */ } };

/** Farben wie in der 3D-Ansicht: Maschinen rot, Fördertechnik gelb, sonst grau */
const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
const CAT_COLORS: Record<string, string> = { HM: '#ef4444', ZV: '#22c55e', MA: '#ef4444', FT: '#eab308' };
/** 0.474: Kategorie-Farben aus dem Admin (Category.color), sonst eingebaute, sonst grau */
let catColorMap = new Map<string, string>();
const catColor = (code: string | undefined): string => (code && (catColorMap.get(code) ?? CAT_COLORS[code])) || '#94a3b8';

/** Was die Kartenleiste gerade zeigt */
type Strip =
  | { kind: 'add'; cat: string | null }
  | { kind: 'plus'; target: PortRef; title: string; /** Schalter „nur passende“ für diese Leiste von Hand gesetzt */ only?: boolean }
  | { kind: 'swap'; uid: string; label: string }
  /** 0.251: ganze Maschinengruppe (ein Einfügen) gegen eine andere tauschen */
  | { kind: 'swapGroup'; run: string; label: string; only?: boolean };

/**
 * Eine Anlage bearbeiten (0.030 „Neue Platzierung“): Vollbild-3D, Kopfleiste oben, Dock unten.
 * ⊕ an freien Anschlusspunkten öffnet die Kartenleiste mit passenden Maschinen;
 * Karten antippen (setzt an) oder in die Anlage ziehen (rastet am nächsten Punkt ein).
 */
export function renderProjectPage(root: HTMLElement): () => void {
  const id = routeParam('id');
  if (!id) { navigate('/konfigurator'); return () => {}; }
  /** 0.136: Zeichnung gleich öffnen (Aufruf aus der Anlagenübersicht) */
  let wantDrawing = routeParam('zeichnung') === '1';

  let catalog: Catalog | null = null;
  /** 0.400: Katalog wie aus Firestore; `catalog` = wie diese Anlage ihn sieht (eingefrorene Stände, domain/frozen.ts) */
  let rawCatalog: Catalog | null = null;
  let catMemo: { raw: Catalog; frozen: Project['frozen']; c: Catalog } | null = null;
  function syncCatalog() {
    if (!rawCatalog) { catalog = null; return; }
    const frozen = project?.groupDraft ? undefined : project?.frozen;
    if (catMemo?.raw !== rawCatalog || catMemo.frozen !== frozen) {
      catMemo = { raw: rawCatalog, frozen, c: frozen ? { ...rawCatalog, assets: frozenAssets(rawCatalog.assets, frozen) } : rawCatalog };
    }
    catalog = catMemo.c;
    catColorMap = new Map(catalog.categories.filter((x) => x.color).map((x) => [x.code, x.color!]));
  }
  let project: Project | null = null;
  /** alle gespeicherten Anlagen (Verkaufs-Infos, 0.232 Nutzung je Anschlusspunkt) */
  let others: Project[] = [];
  let selected: string | null = null;
  let scene: PlantScene | null = null;
  let strip: Strip | null = null;
  /** 0.128 Soft Lock: Lesemodus, solange jemand anderes die Anlage bearbeitet */
  let readOnly = false;
  let query = '';
  /** 0.057: Filter Maschinenart in der Kartenleiste (Typ-Kürzel, z. B. „PS“; null = alle) */
  let typeFilter: string | null = null;
  /** 0.065: Leiste bleibt immer offen, außer der Nutzer klappt sie ein */
  let collapsed = false;
  try { collapsed = localStorage.getItem(STRIP_KEY) === '1'; } catch { /* egal */ }
  /** 0.060: Kategorie-Filter in der Leiste (gilt für Hinzufügen, ⊕ und Tauschen) */
  let catFilter: string | null = null;
  let wws: '' | 'WWR' | 'WWL' = '';
  let grid = 100;
  try { grid = Number(localStorage.getItem(GRID_KEY)) || 100; } catch { /* egal */ }
  if (!GRID_STEPS.includes(grid as never)) grid = 100;
  let onlyAllowed = false;
  try { onlyAllowed = localStorage.getItem(ONLY_KEY) === '1'; } catch { /* egal */ }
  let display = loadJson(DISPLAY_KEY, DISPLAY_DEFAULT);
  /** Standard beim Start (👁); Auf-/Zuklappen am Element gilt nur bis zum Neuladen */
  const panelsDefault = loadJson<ScenePanels>(PANELS_KEY, { tools: false, dims: false });
  const panels: ScenePanels = { ...panelsDefault };
  let ngoAuto = true;
  try { ngoAuto = localStorage.getItem(NGO_AUTO_KEY) !== '0'; } catch { /* egal */ }
  let goAuto = true;
  try { goAuto = localStorage.getItem(GO_AUTO_KEY) !== '0'; } catch { /* egal */ }

  root.innerHTML = `
    <div class="plant">
      <div class="plant-host" data-host><span class="plant-loading muted">3D wird geladen …</span></div>
      <header class="plant-top">
        <div class="tb-head">
        <a class="pill-btn round" href="#/konfigurator" data-back aria-label="Zurück zu allen Anlagen" title="Alle Anlagen">${UI_ICONS.back}</a>
        <div class="pill plant-title"><strong data-name>…</strong><span class="pt-ver" data-ver hidden></span><span class="pt-sum"><span class="muted hide-sm">Summe</span><strong data-sum>–</strong></span></div>
        <button type="button" class="pill-btn cat-upd" data-action="catalog-updates" hidden title="Im Katalog gibt es neuere Stände von Maschinen dieser Linie – ansehen und übernehmen">${UI_ICONS.redo}<span data-upd-n></span></button>
        <button type="button" class="pill-btn save-group" data-action="save-group" hidden title="Diese Aufstellung mit allen Optionen als Maschinengruppe in den Katalog speichern">${UI_ICONS.offer}<span>Als Maschinengruppe abspeichern</span></button>
          <span class="spacer"></span>
          <span class="tb-anim-slot" data-anim-slot></span>
          <div class="tb-sys"><div class="tb-row">
        <button type="button" class="pill-btn round hide-sm" data-action="hub" aria-pressed="false" title="Funktionszentrale: alle Fenster in einem eigenen Fenster (zweiter Bildschirm, Vollbild) – oben zwischen den Fenstern umschalten, das 3D hier ändert sich live" aria-label="Funktionszentrale">${UI_ICONS.hub}</button>
        <button type="button" class="pill-btn round hide-sm" data-action="window" title="In neuem Fenster öffnen (zweiter Bildschirm)" aria-label="In neuem Fenster öffnen">${UI_ICONS.window}</button>
        ${helpButtonHtml('pill-btn round')}
        <span class="pill-btn round theme">${sizeButtonHtml()}</span>
        <span class="pill-btn round theme">${themeButtonHtml()}</span>
        ${versionHtml()}
          </div></div>
        </div>
        <div class="tb-tools">
        <div class="tb-grp" data-grp="docs"><div class="tb-row">
        <button type="button" class="pill-btn round" data-action="line-info" title="Verkaufs-Infos: WW-Seite, Layoutnummer, Kunde, Geschwindigkeit, Linienart, Höhe" aria-label="Verkaufs-Infos">${UI_ICONS.info}</button>
        <button type="button" class="pill-btn round" data-action="offer" title="Angebot (PDF) herunterladen" aria-label="Angebot als PDF herunterladen">${UI_ICONS.offer}</button>
        <button type="button" class="pill-btn round" data-action="drawing" title="Zeichnung: Blatt mit Rahmen, Schriftkopf und Draufsicht – als PDF" aria-label="Zeichnung">${UI_ICONS.drawing}</button>
        <button type="button" class="pill-btn round" data-action="cad-export" title="3D-Export der ganzen Linie: STEP (Solid Edge), IFC (Tekla) oder GLB – mm, Nullpunkt Basis, Y = Förderrichtung, Z oben" aria-label="3D-Export STEP/IFC/GLB">${UI_ICONS.cadExport}</button>
        </div><span class="tb-cap">Dokumente</span></div>
        <div class="tb-grp" data-grp="edit"><div class="tb-row">
        <div class="pill-group">
          <button type="button" class="pill-btn round" data-action="undo" title="Rückgängig (Strg+Z)" aria-label="Rückgängig" disabled>${UI_ICONS.undo}</button>
          <button type="button" class="pill-btn round" data-action="redo" title="Wiederholen (Strg+Y)" aria-label="Wiederholen" disabled>${UI_ICONS.redo}</button>
          <div class="undo-menu" data-undo-menu>
            <button type="button" class="pill-btn undo-more" data-action="undo-list" aria-expanded="false" aria-haspopup="true" title="Verlauf: alle Schritte ansehen und zurückspringen" aria-label="Verlauf der Änderungen" disabled>${UI_ICONS.chevronDown}</button>
            <div class="view-pop undo-pop" data-undo-pop hidden role="dialog" aria-label="Verlauf"></div>
          </div>
        </div>
        <button type="button" class="pill-btn round" data-action="boxsel" aria-pressed="false" title="Rahmenauswahl (Taste B) – wie AutoCAD: von links nach rechts aufziehen = nur was ganz drin liegt, von rechts nach links = alles, was der Rahmen berührt. Ohne Knopf: Umschalt + Ziehen" aria-label="Rahmenauswahl">${UI_ICONS.boxsel}</button>
        <button type="button" class="pill-btn round" data-action="measure" aria-pressed="false" title="Messen: zwei Punkte an Maschinen oder Hintergründen anklicken (Ecken, Kanten, Mitten rasten ein) – Abstand und ΔX/ΔY/ΔZ" aria-label="Messen">${UI_ICONS.measure}</button>
        </div><span class="tb-cap">Bearbeiten</span></div>
        <div class="tb-grp" data-grp="view"><div class="tb-row">
        <div class="pill seg2" role="group" aria-label="Ansicht">
          <button type="button" data-view="3d" aria-pressed="true">3D</button>
          <button type="button" data-view="plan" aria-pressed="false">Grundriss</button>
        </div>
        <label class="pill raster" title="Raster beim freien Ziehen"><span class="muted hide-sm">Raster</span>
          <select data-grid aria-label="Raster beim Ziehen">${GRID_STEPS.map((s) => `<option value="${s}" ${s === grid ? 'selected' : ''}>${s.toLocaleString('de-DE')} mm</option>`).join('')}</select>
        </label>
        <div class="view-menu" data-view-menu>
          <button type="button" class="pill-btn round" data-action="view-menu" aria-expanded="false" aria-haspopup="true" title="Anzeige: Punkte und Kurzzeichen ein-/ausblenden" aria-label="Anzeige-Einstellungen">${UI_ICONS.eye}</button>
          <div class="view-pop" data-view-pop hidden role="dialog" aria-label="Anzeige">
            <h4>Anschluss- und Einfügepunkte</h4>
            ${PORT_KINDS.map((p) => `<label><input type="checkbox" data-show="${p.k}" ${display.ports[p.k] ? 'checked' : ''} /><span class="dot" style="background:${p.color}"></span>${p.text}</label>`).join('')}
            <label><input type="checkbox" data-show="ins" ${display.ports.ins ? 'checked' : ''} /><span class="dot" style="background:#f97316"></span>orange · Einfügepunkt YE</label>
            <h4>Beschriftung</h4>
            <label><input type="checkbox" data-show="labels" ${display.labels ? 'checked' : ''} />Kurzzeichen an den Maschinen</label>
            <label><input type="checkbox" data-show="infos" ${display.infos !== false ? 'checked' : ''} /><span class="ps-info-mini" aria-hidden="true">i</span>Info-Bubble (Datenblatt, Clip) an Maschinen mit Infos</label>
            <h4>Bereiche</h4>
            <label><input type="checkbox" data-show="areas" ${display.areas ? 'checked' : ''} />Bereiche farbig unter den Maschinen</label>
            <h4>Gläsern (durchsichtig)</h4>
            <div class="glass-box" data-glass-box></div>
            <h4>Koordinatensystem</h4>
            <label><input type="checkbox" data-show="axes" ${display.axes ? 'checked' : ''} />Achsen X/Y/Z am Nullpunkt der Anlage</label>
            <label><input type="checkbox" data-show="coords" ${display.coords ? 'checked' : ''} />Werte: Lage des ersten Elements ab Nullpunkt</label>
            <h4>Raster</h4>
            <label><input type="checkbox" data-show="gridArea" ${display.gridArea !== false ? 'checked' : ''} />Rasterfläche (Boden und Rasterlinien)</label>
            <label><input type="checkbox" data-show="gridLabels" ${display.gridLabels !== false ? 'checked' : ''} />Maßzahlen außen am Raster (alle 5 m)</label>
            <h4>Radialmenü</h4>
            <button type="button" class="btn small rad-cfg-btn" data-action="radial-config">${UI_ICONS.gear}<span>Radialmenü anpassen …</span></button>
            <h4>Menüs am gewählten Element</h4>
            <label><input type="checkbox" data-panel-default="tools" ${panelsDefault.tools ? 'checked' : ''} />Werkzeuge (oben) standardmäßig aufgeklappt</label>
            <label><input type="checkbox" data-panel-default="dims" ${panelsDefault.dims ? 'checked' : ''} />Lage-Menü (unten) standardmäßig aufgeklappt</label>
            <h4>Einstellungen</h4>
            <label><input type="checkbox" data-ngo-auto ${ngoAuto ? 'checked' : ''} />Fenster „Einstellungen“ beim Platzieren automatisch öffnen, wenn die Maschine NGO hat</label>
            <label><input type="checkbox" data-go-auto ${goAuto ? 'checked' : ''} />… auch, wenn die Maschine GO (grafische Optionen) hat</label>
            <h4>Dein Name</h4>
            <label class="my-name">Wird den anderen gezeigt, wenn du eine Anlage bearbeitest <input data-my-name maxlength="40" value="${esc(storedName())}" placeholder="Pflicht" required autocomplete="given-name" /></label>
            ${spaceMouse.supported ? `<h4>3D-Maus (SpaceMouse)</h4><div class="sm-box" data-sm></div>` : ''}
            <p class="note">Gilt für die ganze Anlage und wird in diesem Browser gemerkt. Ausgeblendete Punkte bekommen kein ⊕, beim Ziehen rastet die Maschine trotzdem dort ein.</p>
          </div>
        </div>
        <button type="button" class="pill-btn round" data-action="fit" title="Alles zeigen" aria-label="Alles zeigen">${UI_ICONS.fit}</button>
        <button type="button" class="pill-btn round" data-action="vr" title="In VR ansehen: Anlage in der VR-Brille begehen (Meta Quest 3/3S – diese Seite im Quest-Browser öffnen). Pinch halten + loslassen = springen, Hand wischen = 45° drehen" aria-label="In VR ansehen">${UI_ICONS.vr}</button>
        <button type="button" class="pill-btn round" data-action="mr" title="Mixed Reality: Anlage über der echten Umgebung (Passthrough der Meta Quest) – als Miniatur auf dem Tisch oder 1:1 in der Halle" aria-label="Mixed Reality">${UI_ICONS.mr}</button>
        </div><span class="tb-cap">Ansicht</span></div>
        <div class="tb-grp" data-grp="build"><div class="tb-row">
        <button type="button" class="pill-btn round" data-fence aria-expanded="false" title="Sicherheitszaun: Zaun-Verlauf im 3D zeichnen, Türen und Hydraulikelement ins Feld ziehen" aria-label="Sicherheitszaun">${UI_ICONS.fence}</button>
        <button type="button" class="pill-btn round" data-hall aria-expanded="false" title="Halle: Stützenraster und Sägeboden um die Linie (kein Dach) – Maße eintragen, die Halle baut sich sofort" aria-label="Halle">${UI_ICONS.hall}</button>
        <button type="button" class="pill-btn round" data-walk aria-expanded="false" title="Übergänge und Laufwege: Laufsteg oder Übergang im 3D zeichnen, Treppen mit Zwischenpodesten und Geländer anhängen" aria-label="Übergänge und Laufwege">${UI_ICONS.walk}</button>
        <button type="button" class="pill-btn round" data-sub aria-expanded="false" title="Fundament &amp; Stahlunterbau: Linienzug in der Draufsicht zeichnen – je Abschnitt Fundament (Wandscheiben) oder Stahlträger mit Stützen, Querlage obendrauf" aria-label="Fundament und Stahlunterbau">${UI_ICONS.sub}</button>
        <button type="button" class="pill-btn round" data-mirror aria-expanded="false" title="Linie spiegeln: ganze Linie über die Y-Achse (Kopie daneben, verschiebbar in X) oder über die X-Achse (verschiebbar in Y) – mit Namen, in der Zeichnung je Ansicht wählbar" aria-label="Linie spiegeln">${UI_ICONS.mirror}</button>
        </div><span class="tb-cap">Aufbauen</span></div>
        <div class="tb-grp" data-grp="refs"><div class="tb-row">
        <button type="button" class="pill-btn round" data-backdrops aria-expanded="false" title="Hintergründe: DWG/DXF (z. B. Hallen-Grundriss, Lageplan) unter die Anlage legen" aria-label="Hintergründe">${UI_ICONS.backdrop}</button>
        <button type="button" class="pill-btn round" data-clouds aria-expanded="false" title="Punktwolken: 3D-Scan (E57, LAS, PLY, XYZ) z. B. der Bestandshalle als Referenz in die Anlage legen" aria-label="Punktwolken">${UI_ICONS.cloud}</button>
        <button type="button" class="pill-btn round" data-imp aria-expanded="false" title="3D-Import: fremde 3D-Daten in die Anlage holen – IFC (z. B. Kundenhalle aus Tekla) oder STEP (z. B. Bestandsanlage aus Solid Edge), mehrere nacheinander" aria-label="3D-Import">${UI_ICONS.import3d}</button>
        </div><span class="tb-cap">Referenzen</span></div>
        <div class="tb-grp" data-grp="eval"><div class="tb-row">
        <button type="button" class="pill-btn round" data-action="fn-pos" aria-expanded="false" title="Positionen: Liste aller Maschinen der Anlage mit Bereichen und Preisen" aria-label="Positionen">${UI_ICONS.list}</button>
        <button type="button" class="pill-btn round" data-action="fn-anim" aria-expanded="false" title="Kapa / Animation: Stamm läuft durch die Linie, Kapazität, Schnittbilder" aria-label="Kapa / Animation">${UI_ICONS.capa}</button>
        </div><span class="tb-cap">Auswerten</span></div>
        </div>
      </header>
      ${statusBarHtml(`<button type="button" class="pill-btn save-state" data-save-state data-action="save-now" data-s="ok"><span class="ss-dot" aria-hidden="true"></span><span data-save-text>Gespeichert</span></button><span class="pill-btn save-state db-state" data-db-state data-s="ok" role="status"><span class="ss-dot" aria-hidden="true"></span><span data-db-text>Datenbank</span></span>`)}

      <div class="plant-empty" data-empty hidden>
        <p><strong>Die Anlage ist noch leer.</strong><br />Tippe auf das <b>＋</b> am Nullpunkt und wähle die erste Maschine. Danach geht es an den ⊕ der Maschinen weiter.</p>
      </div>

      <section class="plant-strip" data-strip hidden aria-label="Maschinen">
        <div class="strip-head">
          <label class="strip-search" title="Maschine suchen: Name, Kürzel, ID …"><span aria-hidden="true">🔍</span>
            <input type="search" placeholder="Maschine suchen – Name, Kürzel oder ID" aria-label="Maschinen durchsuchen" data-search /></label>
          <div class="wws" data-wws role="group" aria-label="Werkzeugwechselseite" title="Werkzeugwechselseite – aus den Verkaufs-Infos vorbelegt. Passende Maschinen bekommen ein grünes Häkchen" hidden>
            <span class="wws-l">WW-Seite</span><button type="button" data-wws-v="WWL">WWL</button><button type="button" data-wws-v="WWR">WWR</button><button type="button" data-wws-v="">alle</button>
          </div>
          <label class="only-allowed" data-only hidden title="Nur Maschinen zeigen, die laut Regelwerk oder Punkt-Namen hier passen">
            <input type="checkbox" data-only-input ${onlyAllowed ? 'checked' : ''} /> <span>nur passende</span></label>
          <button type="button" class="icon-btn" data-action="close-strip" aria-label="Leiste einklappen" title="Leiste einklappen">▾</button>
        </div>
        <div class="strip-chips">
          <button type="button" class="type-chip sug-toggle" data-sug-toggle aria-pressed="true"
            title="Passende Assets der aktiven Maschine nach Anschlusspunkten sortiert vorne zeigen"><b>⊕ Nur passende</b></button>
          <span class="strip-hint small muted" data-sug-hint hidden>zeigt, was an den gewählten Punkt passt</span>
          <span class="strip-lbl small muted">Kategorie</span>
          <div class="strip-cats" data-cats role="group" aria-label="Kategorie"></div>
          <div class="strip-types" data-types role="group" aria-label="Maschinenart" hidden></div>
        </div>
        <div class="strip-title"><strong data-strip-title></strong><span class="muted small hide-sm" data-strip-hint></span></div>
        <div class="strip-cards" data-cards></div>
      </section>
      <div class="strip-mini" data-strip-mini hidden>
        <button type="button" class="strip-expand" data-action="expand-strip" title="Maschinen-Auswahl ausklappen" aria-label="Maschinen-Auswahl ausklappen">+</button>
        <label class="strip-search" title="Maschine suchen – öffnet die Auswahl"><span aria-hidden="true">🔍</span>
          <input type="search" placeholder="Maschine suchen …" aria-label="Maschine suchen" data-mini-search autocomplete="off" /></label>
      </div>
      <div class="port-menu" data-port-menu role="menu" hidden></div>
      <div class="quick-add type-pick pts-pick" data-type-pick="points" hidden role="dialog" aria-label="An Anschlusspunkt ansetzen">
        <div class="quick-head">Anschlusspunkte</div>
        <div class="type-pick-list" data-type-pick-list></div>
      </div>
      <div class="quick-add type-pick" data-type-pick="types" hidden role="dialog" aria-label="Nach Typ ansetzen">
        <div class="quick-head">Nach Typ-Regel</div>
        <div class="type-pick-list" data-type-pick-list></div>
      </div>
      <div class="quick-add" data-quick hidden role="dialog" aria-label="Maschine am Punkt suchen">
        <div class="quick-head" data-quick-head></div>
        <input type="search" data-quick-input placeholder="Maschine suchen, z. B. Name oder Kürzel" aria-label="Maschine suchen" autocomplete="off" enterkeyhint="done" />
        <div class="quick-list" data-quick-list role="listbox"></div>
        <div class="quick-foot muted small" data-quick-foot></div>
      </div>

      <section class="plant-pos" data-pos aria-label="Positionen">
        <div class="pos-panel" data-pos-panel>
          <div class="pos-head">
            <input type="checkbox" class="pos-check" data-show-all title="Alle Positionen in 3D zeigen / ausblenden" aria-label="Alle zeigen" />
            <strong>Positionen (<span data-count>0</span>)</strong>
            <span class="spacer"></span>
            <button type="button" class="icon-btn pos-glass" data-action="glass-all" data-glass-all aria-label="Ganze Linie gläsern">◇</button>
            ${dockHeadButtons()}
          </div>
          <div class="pos-list" data-items></div>
        </div>
      </section>
      <div class="area-pop" data-area-pop hidden role="dialog"></div>
    </div>`;
  bindThemeButton(root);
  const plant = root.querySelector<HTMLElement>('.plant')!;
  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const host = $('[data-host]'), stripEl = $('[data-strip]'), cardsEl = $('[data-cards]');
  // 0.302 (Basti): Statusleiste unten (CAD-Look) – Auswahl, Ansicht, Raster, Elemente, Hinweise, Version
  const status = bindStatusBar(root);
  const gridText = (g: number) => `${g.toLocaleString('de-DE')} mm`;
  status.set('view', '3D');
  status.set('grid', gridText(grid));
  status.set('hint', 'Q Radialmenü · B Rahmen · Leertaste Einstellungen · Strg+K Hilfe');
  // 0.219 Hintergründe (DWG/DXF)
  const backdrops = createBackdropPanel({
    button: $<HTMLButtonElement>('[data-backdrops]'), host: plant, view: host, projectId: id,
    readOnly: () => readOnly,
    save: (list) => { if (project && !readOnly) persist({ ...project, backdrops: list }, { quiet: true, history: false }); },
  });
  // Punktwolken (3D-Scans)
  const clouds = createCloudPanel({
    button: $<HTMLButtonElement>('[data-clouds]'), host: plant, view: host, projectId: id,
    readOnly: () => readOnly,
    save: (list) => { if (project && !readOnly) persist({ ...project, clouds: list }, { quiet: true, history: false }); },
    onReadOnlyTry: () => readOnlyHint(),
    // Stufe 2: Kollisionswarnung – Außenmaße der Maschinen mit Kurzzeichen
    machines: () => {
      if (!scene || !project) return [];
      const labels = itemLabels(project.items, maps().byId, catalog ?? undefined);
      return [...scene.itemBoxes()].map(([uid, b]) => ({ uid, min: b.min, max: b.max, name: tagLine(labels.get(uid) ?? '') || undefined }));
    },
  });
  // 0.280 Sicherheitszaun
  const chainRoot = (): { uid: string; place: NonNullable<ProjectItem['place']> } | null => {
    if (!project?.items.length) return null;
    const par = chainParents(project.items);
    const r = project.items.find((x) => (par.get(x.uid) ?? null) === null);
    return r?.place ? { uid: r.uid, place: r.place } : null;
  };
  const fences = createFencePanel({
    button: $<HTMLButtonElement>('[data-fence]'), host: plant,
    readOnly: () => readOnly,
    assets: () => catalog?.assets ?? [],
    anchor: chainRoot,
    grid: () => grid,
    floorZ: () => sawFloorZ(project?.line),
    asOne: () => project?.fenceAsOne !== false, // 0.289: Standard = eine Position am Schluss
    setAsOne: (v) => { if (project && !readOnly) persist({ ...project, fenceAsOne: v }); },
    save: (list, o) => { if (project && !readOnly) persist({ ...project, fences: list }, o); },
    onSelectFence: (fid) => { if (fid && selected) { selected = null; scene?.select(null); drawProject(); } },
    onReadOnlyTry: () => readOnlyHint(),
  });
  // 0.309 (Basti): Halle – Stützenraster + Sägeboden, wandert mit dem ersten Element
  const hall = createHallPanel({
    button: $<HTMLButtonElement>('[data-hall]'), host: plant,
    readOnly: () => readOnly,
    halls: () => (project ? hallsOf(project) : []),
    origin: () => { const r = chainRoot(); return r ? { x: r.place.x, y: r.place.y } : null; },
    floor: () => ({ top: sawFloorZ(project?.line), t: sawFloorT(project?.line) }),
    save: (list) => {
      if (!project || readOnly) return;
      const next = { ...project, halls: list };
      delete next.hall; // 0.311: alte Einzel-Halle geht in die Liste über
      persist(next);
    },
    onReadOnlyTry: () => readOnlyHint(),
  });
  // 0.378 (Basti): fremde 3D-Daten (IFC/STEP) in die Anlage – mehrere nacheinander, je Import eine Zeile in der Positionsliste
  const imports = createImportPanel({
    button: $<HTMLButtonElement>('[data-imp]'), host: plant, view: host, projectId: id!,
    readOnly: () => readOnly,
    list: () => project?.imports3d ?? [],
    save: (list) => { if (project && !readOnly) persist({ ...project, imports3d: list }); },
    onReadOnlyTry: () => readOnlyHint(),
    // 0.388 (Basti): Kollisionsprüfung Anlage ↔ Importe, ein-/ausschaltbar
    checkOn: () => project?.imports3dCheck !== false,
    setCheck: (on) => { if (project && !readOnly) persist({ ...project, imports3dCheck: on ? undefined : false }); },
    machineLabel: (uid) => {
      const it = project?.items.find((x) => x.uid === uid);
      const a = it ? maps().byId.get(it.assetId) : undefined;
      const tag = project ? itemLabels(project.items, maps().byId, catalog ?? undefined).get(uid) : '';
      return [tag, a ? displayName(a) : ''].filter(Boolean).join(' · ') || 'Maschine';
    },
    selectMachine: (uid) => { selected = uid; fences.deselect(); scene?.select(uid); reshowTypePick(false); drawProject(); },
  });
  // 0.314 (Basti): Übergänge und Laufwege – Steg, Treppen, Podeste, Geländer; wandern mit dem ersten Element
  const walkOrigin = () => { const r = chainRoot(); return r ? { x: r.place.x, y: r.place.y } : { x: 0, y: 0 }; };
  const walkMachines = (): Box2[] => {
    if (!scene || !project) return [];
    const labels = itemLabels(project.items, maps().byId, catalog ?? undefined);
    return [...scene.itemBoxes()].map(([uid, b]) => ({ min: b.min, max: b.max, name: tagLine(labels.get(uid) ?? '') || undefined }));
  };
  const walk = createWalkwayPanel({
    button: $<HTMLButtonElement>('[data-walk]'), host: plant,
    readOnly: () => readOnly,
    walkways: () => project?.walkways ?? [],
    assets: () => catalog?.assets ?? [],
    origin: () => { const r = chainRoot(); return r ? { x: r.place.x, y: r.place.y } : null; },
    floorTop: () => sawFloorZ(project?.line),
    machines: walkMachines,
    snapPts: () => {
      if (!project) return [];
      const og = walkOrigin();
      return hallsOf(project).flatMap((h) => hallLayout(h, og, sawFloorZ(project!.line), sawFloorT(project!.line)).posts)
        .flatMap((b) => [[b.min[0], b.min[1]], [b.max[0], b.min[1]], [b.max[0], b.max[1]], [b.min[0], b.max[1]]] as [number, number][]);
    },
    grid: () => grid,
    clearMachine: () => scene?.select(null),
    save: (list) => { if (project && !readOnly) persist({ ...project, walkways: list }); },
    onReadOnlyTry: () => readOnlyHint(),
  });
  // 0.330 (Basti): Fundament & Stahlunterbau – Linienzug wie der Zaun; wandert mit dem ersten Element
  const sub = createSubstructurePanel({
    button: $<HTMLButtonElement>('[data-sub]'), host: plant,
    readOnly: () => readOnly,
    subs: () => project?.subs ?? [],
    origin: () => { const r = chainRoot(); return r ? { x: r.place.x, y: r.place.y } : null; },
    // Oberkante Scheiben/Träger = Unterkante Maschine (erstes Element bzw. aus den Verkaufs-Infos)
    top: () => { const r = chainRoot(); return r && r.place.z > 0 ? r.place.z : machineBaseZ(project?.line, catalog?.lineFields); },
    machines: walkMachines,
    snapPts: () => {
      if (!project) return [];
      const og = walkOrigin();
      return hallsOf(project).flatMap((h) => hallLayout(h, og, sawFloorZ(project!.line), sawFloorT(project!.line)).posts)
        .flatMap((b) => [[b.min[0], b.min[1]], [b.max[0], b.min[1]], [b.max[0], b.max[1]], [b.min[0], b.max[1]]] as [number, number][]);
    },
    grid: () => grid,
    clearMachine: () => scene?.select(null),
    save: (list) => { if (project && !readOnly) persist({ ...project, subs: list }); },
    onReadOnlyTry: () => readOnlyHint(),
  });
  // 0.338 (Basti): Linie spiegeln – Kopie der ganzen Linie über X/Y, frei verschiebbar, mit Namen für die Zeichnung
  const mirror = createMirrorPanel({
    button: $<HTMLButtonElement>('[data-mirror]'), host: plant,
    readOnly: () => readOnly,
    mirrors: () => project?.mirrors ?? [],
    lineBox: () => {
      const bs = scene ? [...scene.itemBoxes().values()] : [];
      if (!bs.length) return null;
      return { minX: Math.min(...bs.map((b) => b.min[0])), maxX: Math.max(...bs.map((b) => b.max[0])), minY: Math.min(...bs.map((b) => b.min[1])), maxY: Math.max(...bs.map((b) => b.max[1])) };
    },
    save: (list) => { if (project && !readOnly) persist({ ...project, mirrors: list }); },
    onReadOnlyTry: () => readOnlyHint(),
  });
  /** Zäune mit Eckpunkten wie heute (mit dem ersten Element mitgewandert) */
  const worldFences = (p: Project): Fence[] => {
    const a = p === project ? chainRoot() : null;
    return (p.fences ?? []).map((f) => ({ ...f, pts: fencePoints(f, f.anchor && a && f.anchor.uid === a.uid ? a.place : undefined) }));
  };
  // 0.314: Laufwege vor dem Zaun (der Zaun komplett steht am Schluss)
  const addFences = (offer: Offer, p: Project, allWalks = false): Offer => withFences(
    withWalkways(offer, p.walkways ?? [], walkAssets(catalog?.assets ?? []), p === project ? walkOrigin() : { x: 0, y: 0 }, sawFloorZ(p.line), allWalks),
    worldFences(p), fenceAssets(catalog?.assets ?? []), p.fenceAsOne !== false);
  const itemsEl = $('[data-items]'), emptyEl = $('[data-empty]');
  // 0.070: Positionsfenster setzt direkt auf der Auswahlleiste auf – Höhe der Leiste laufend mitführen
  const syncStripSpace = () => {
    // 0.302: ohne Auswahlleiste mindestens die Höhe der Statusleiste freihalten
    const stb = status.el.offsetHeight;
    const sb = stripEl.hidden ? stb : Math.max(stb, plant.getBoundingClientRect().bottom - stripEl.getBoundingClientRect().top);
    plant.style.setProperty('--sb', `${Math.round(sb)}px`);
  };
  new ResizeObserver(syncStripSpace).observe(stripEl);
  new MutationObserver(syncStripSpace).observe(stripEl, { attributes: true, attributeFilter: ['hidden'] });
  window.addEventListener('resize', syncStripSpace);
  // 0.326: bricht die Knopfleiste oben auf schmalen Bildschirmen in eine zweite Zeile um, rücken die Fenster darunter mit (--tb-x)
  const topEl = $('.plant-top');
  // 0.470: Knopfleiste = Kopfzeile + Block-Zeile; jede Höhe über der alten Einzelzeile (52 px) schiebt die Fenster darunter mit
  new ResizeObserver(() => {
    const x = Math.max(0, Math.round(topEl.offsetHeight - 52));
    plant.style.setProperty('--tb-x', `${x}px`);
  }).observe(topEl);

  // ---------- 0.297 (Basti): Fenster schweben als Karten über dem 3D (ersetzt 0.049 Positionsfenster); 0.464 ohne Seitenleiste ----------
  const posEl = $('[data-pos]');
  const dock = createSideDock(plant, (id) => { if (id === 'offer') offerLive.opened(); });
  dock.add({
    id: 'pos', label: 'Positionen', icon: UI_ICONS.list, el: posEl, busy: () => !!grip || !popEl.hidden, popWidth: 520,
    // 0.299 (Basti): Positionen auf eigenem Fenster – Klicks/Haken, die sonst die Seite abhört, dort ebenfalls anbinden
    bridge: (doc) => {
      const offAct = onAction(doc.body, actionHandlers);
      const onDown = (e: PointerEvent) => { uiDoc = doc; onDocDown(e); };
      const onKeyIn = () => { uiDoc = doc; };
      const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !popEl.hidden) closePop(); };
      doc.body.addEventListener('change', onShowChange);
      doc.addEventListener('pointerdown', onDown, true);
      doc.addEventListener('keydown', onKeyIn, true);
      doc.addEventListener('keydown', onEsc);
      return () => {
        offAct();
        doc.body.removeEventListener('change', onShowChange);
        doc.removeEventListener('pointerdown', onDown, true);
        doc.removeEventListener('keydown', onKeyIn, true);
        doc.removeEventListener('keydown', onEsc);
        // Menü (Bereich, Gläsern …) wieder ins Hauptfenster holen
        if (popEl.ownerDocument === doc) { closePop(); plant.append(popEl); }
        uiDoc = document;
      };
    },
  });
  // 0.318 (Basti): Sicherheitszaun, Halle, Übergänge/Laufwege und Hintergründe als Karten in der Seitenleiste – abdockbar wie Kapa
  const popOf = (cls: string) => plant.querySelector<HTMLElement>(`:scope > ${cls}`)!;
  const POP_DOCKS = [
    ['fence', 'Sicherheitszaun', UI_ICONS.fence, '.fence-pop', '[data-fence]', 380],
    ['hall', 'Halle', UI_ICONS.hall, '.hall-pop', '[data-hall]', 360],
    ['walk', 'Übergänge und Laufwege', UI_ICONS.walk, '.walk-pop', '[data-walk]', 400],
    ['sub', 'Fundament & Stahlunterbau', UI_ICONS.sub, '.sub-pop', '[data-sub]', 420],
    ['mirror', 'Linie spiegeln', UI_ICONS.mirror, '.mir-pop', '[data-mirror]', 380],
    ['imp', '3D-Import', UI_ICONS.import3d, '.imp-pop', '[data-imp]', 400],
    ['backdrops', 'Hintergründe', UI_ICONS.backdrop, '.bd-pop:not(.fence-pop):not(.hall-pop):not(.walk-pop):not(.sub-pop):not(.mir-pop):not(.cloud-pop):not(.imp-pop)', '[data-backdrops]', 360],
    ['clouds', 'Punktwolken', UI_ICONS.cloud, '.cloud-pop', '[data-clouds]', 400],
  ] as const;
  // 0.409 (Basti): Angebot als Karte mit Live-Vorschau – in der Seitenleiste und in der Funktionszentrale
  const offerLive = createOfferLive(plant, {
    dock, parts: OFFER_PARTS,
    ready: () => !!project?.items.length && !!catalog,
    templates: () => import('@/data/offer-layout-repo').then((r) => r.getOfferTemplates()),
    lists: async () => {
      if (!project || !catalog) return [];
      const { buildOffer } = await import('@/domain/offer');
      const { infoLists } = await import('@/domain/offer-lists');
      const fmtN = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 2 });
      return infoLists(addFences(buildOffer(project.items, catalog), project), project.items, catalog).map((l) => ({
        key: l.key, label: l.label, info: `${l.rows.length} ${l.rows.length === 1 ? 'Eintrag' : 'Einträge'}${l.numeric ? ` · gesamt ${fmtN(l.total)}${l.unit ? ` ${l.unit}` : ''}` : ''}`,
      }));
    },
    hasAreas: () => groups().length > 0,
    hasFences: () => !!project?.fences?.length,
    fenceAsOne: () => project?.fenceAsOne !== false,
    setFenceAsOne: (v) => { if (project && !readOnly) persist({ ...project, fenceAsOne: v }); else readOnlyHint(); },
    // 0.431 Montage/Elektrik/Fracht
    extras: () => project?.offerExtras,
    setExtras: (e) => { if (project && !readOnly) persist({ ...project, offerExtras: e }); else readOnlyHint(); },
    rates: () => loadExtraRates(),
    readOnly: () => readOnly,
    uids: async () => {
      if (!project || !catalog) return [];
      const { buildOffer } = await import('@/domain/offer');
      return addFences(buildOffer(project.items, catalog), project).positions.map((p) => p.uid);
    },
    build: (o, tpl, lang) => offerBytes(o, tpl, true, lang),
    save: (bytes, name) => { void import('./offer-pdf').then((m) => m.saveBytes(bytes, name)); },
  });
  const offPopDocks = POP_DOCKS.map(([pid, label, icon, cls, btn, width]) => dockPopPanel(dock, { id: pid, label, icon, pop: popOf(cls), button: $<HTMLButtonElement>(btn), width }));
  const posShow = (open: boolean) => { if (open) dock.open('pos', 'stay'); else dock.close('pos'); };
  const pressBtn = (q: string) => root.querySelector<HTMLButtonElement>(q)?.click();
  const isOn = (q: string, attr = 'aria-expanded') => root.querySelector(q)?.getAttribute(attr) === 'true';
  /** Kapa-Karte öffnen/schließen – lädt die Animation, falls sie noch nicht da ist */
  const toggleAnim = (force?: boolean) => {
    if (animBar) { if (force) dock.open('anim', 'stay'); else dock.toggle('anim'); return; }
    if (!project?.items.length) { toast('Kapa / Animation: erst Maschinen in die Anlage setzen'); return; }
    void ensureAnimation().then(() => { if (animBar) dock.open('anim', 'stay'); else toast('Kapa / Animation lädt noch – gleich noch einmal versuchen'); });
  };
  /**
   * 0.383 (Basti): EINE Liste aller Funktionen – obere Knopfleiste, Seitenleiste und Radialmenü bauen sich daraus,
   * damit jede Funktion überall erreichbar ist. Knöpfe ohne Karte drücken einfach den Knopf oben (gleiches Verhalten).
   */
  const topFn = (id: string, label: string, icon: string, group: PlantFn['group'], q: string, on?: () => boolean): PlantFn =>
    ({ id, label, icon, group, on, disabled: () => !!root.querySelector<HTMLButtonElement>(q)?.disabled, run: () => pressBtn(q) });
  const fns: PlantFn[] = [
    { id: 'pos', label: 'Positionen', icon: UI_ICONS.list, group: 'fenster', card: true, on: () => dock.isOpen('pos'), run: () => dock.toggle('pos') },
    { id: 'anim', label: 'Kapa / Animation', icon: UI_ICONS.capa, group: 'fenster', card: true, on: () => dock.isOpen('anim'), run: () => toggleAnim() },
    ...POP_DOCKS.map(([pid, label, icon]): PlantFn => ({ id: pid, label, icon, group: 'fenster', card: true, on: () => dock.isOpen(pid), run: () => dock.toggle(pid) })),
    topFn('measure', 'Messen', UI_ICONS.measure, 'werkzeug', '[data-action="measure"]', () => isOn('[data-action="measure"]', 'aria-pressed')),
    topFn('boxsel', 'Rahmenauswahl', UI_ICONS.boxsel, 'werkzeug', '[data-action="boxsel"]', () => isOn('[data-action="boxsel"]', 'aria-pressed')),
    topFn('view', 'Anzeige', UI_ICONS.eye, 'werkzeug', '[data-action="view-menu"]', () => isOn('[data-action="view-menu"]')),
    { id: 'plan', label: 'Grundriss / 3D umschalten', icon: UI_ICONS.plan, group: 'werkzeug', on: () => isOn('[data-view="plan"]', 'aria-pressed'),
      run: () => pressBtn(isOn('[data-view="plan"]', 'aria-pressed') ? '[data-view="3d"]' : '[data-view="plan"]') },
    topFn('fit', 'Alles zeigen', UI_ICONS.fit, 'werkzeug', '[data-action="fit"]'),
    // 0.483 (Basti): VR-Begehung in der Brille (WebXR)
    topFn('vr', 'In VR ansehen', UI_ICONS.vr, 'werkzeug', '[data-action="vr"]'),
    // 0.497 (Basti): Mixed Reality – Anlage über der echten Umgebung (Tisch-Miniatur oder 1:1 in der Halle)
    topFn('mr', 'Mixed Reality (Brille)', UI_ICONS.mr, 'werkzeug', '[data-action="mr"]'),
    // 0.494 (Basti): Notizen/Fotos, die in der VR angeheftet wurden
    { id: 'vr-notes', label: 'VR-Notizen & Maße', icon: UI_ICONS.vrNote, group: 'fenster', run: () => openVrNotes() },
    topFn('undo', 'Rückgängig', UI_ICONS.undo, 'werkzeug', '[data-action="undo"]'),
    topFn('redo', 'Wiederholen', UI_ICONS.redo, 'werkzeug', '[data-action="redo"]'),
    topFn('window', 'In neuem Fenster öffnen', UI_ICONS.window, 'werkzeug', '[data-action="window"]'),
    // 0.401 (Basti): alle Fenster zentral in EINEM eigenen Fenster (zweiter Bildschirm), 3D bleibt hier und ändert sich live
    topFn('hub', 'Funktionszentrale (zweiter Bildschirm)', UI_ICONS.hub, 'werkzeug', '[data-action="hub"]', () => isOn('[data-action="hub"]', 'aria-pressed')),
    topFn('help', 'Hilfe', UI_ICONS.help, 'werkzeug', '.plant-top [data-help-btn]'),
    topFn('line-info', 'Verkaufs-Infos', UI_ICONS.info, 'ausgabe', '[data-action="line-info"]'),
    { id: 'offer', label: 'Angebot (Vorschau)', icon: UI_ICONS.offer, group: 'ausgabe', card: true, on: () => dock.isOpen('offer'), run: () => dock.toggle('offer') },
    topFn('drawing', 'Zeichnung', UI_ICONS.drawing, 'ausgabe', '[data-action="drawing"]'),
    topFn('cad-export', '3D-Export', UI_ICONS.cadExport, 'ausgabe', '[data-action="cad-export"]'),
  ];
  const fnById = new Map(fns.map((f) => [f.id, f]));
  // Funktionszentrale: Karten als Reiter, alles andere als Knopf rechts – Reihenfolge wie diese Liste.
  for (const f of fns) dock.addAction({ id: f.id, label: f.label, icon: f.icon, run: () => f.run(), on: f.on, disabled: f.disabled });
  dock.setOrder(GROUP_ORDER.map((g) => fns.filter((f) => f.group === g).map((f) => f.id)));
  /** an/aus der Knöpfe (Seitenleiste ohne Karte, Positionen/Kapa oben) nachziehen, sobald sich oben oder an der Leiste etwas ändert */
  let fnSyncQueued = false;
  const syncFns = () => {
    fnSyncQueued = false;
    const hb = root.querySelector<HTMLElement>('[data-action="hub"]');
    if (hb && hb.getAttribute('aria-pressed') !== String(dock.hubOpen())) hb.setAttribute('aria-pressed', String(dock.hubOpen()));
    dock.refresh();
    for (const id of ['pos', 'anim']) {
      const b = root.querySelector<HTMLElement>(`[data-action="fn-${id}"]`);
      const on = String(dock.isOpen(id));
      if (b && b.getAttribute('aria-expanded') !== on) b.setAttribute('aria-expanded', on);
    }
  };
  const fnObs = new MutationObserver(() => { if (!fnSyncQueued) { fnSyncQueued = true; requestAnimationFrame(syncFns); } });
  fnObs.observe(plant, { subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-expanded', 'disabled'] });
  syncFns();
  // 0.297 (Basti): Radialmenü – Taste Q, Rechtsklick auf leeren 3D-Hintergrund, am Touch lange drücken.
  // 0.383 (Basti): Knöpfe stellt sich jeder selbst zusammen (⚙ im Radialmenü oder Auge → „Radialmenü anpassen“)
  const configureRadial = () => openRadialConfig({ fns, current: loadRadial(fns.map((f) => f.id)), onSave: (ids) => saveRadial(ids) });
  const radial = createRadialMenu((): RadialItem[] => loadRadial(fns.map((f) => f.id)).map((id) => fnById.get(id)!), { onConfigure: configureRadial });
  // 0.301 Hilfe: Funktionen, die die Seite selbst öffnet (Seitenleiste, Radialmenü)
  const offHelp = setHelpRunner((fid) => {
    if (fid === 'radial') { const r = host.getBoundingClientRect(); radial.open(r.left + r.width / 2, r.top + r.height / 2); return true; }
    if (fid === 'radial-config') { configureRadial(); return true; }
    if (fid === 'pos') { dock.open('pos', 'stay'); return true; }
    if (fid === 'anim') { toggleAnim(true); return true; }
    return false;
  });
  // 0.303 (Basti): echter Klick ins 3D (ohne Ziehen) schließt offene Fenster – Seitenleisten-Karten, Sicherheitszaun,
  // Hintergründe, Steuerleiste der Animation. Bleiben offen: abgedockte Karten (eigenes Fenster), das Fenster, in dem
  // gerade getippt wurde, und alles, wo der Klick ins 3D zur Funktion gehört (Zaun zeichnen, Punkt auf Basis, Messen,
  // Rahmenauswahl, Setzen – das meldet die 3D-Ansicht gar nicht erst als Klick).
  /** Eingabefeld, in dem beim Drücken ins 3D gerade getippt wurde (beim Loslassen ist der Fokus schon weg) */
  let typingAtDown: Element | null = null;
  host.addEventListener('pointerdown', () => {
    const a = document.activeElement;
    typingAtDown = a && a.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]), textarea, select, [contenteditable="true"]') ? a : null;
  }, true);
  const closeFloating = () => {
    const typing = typingAtDown;
    typingAtDown = null;
    dock.closeIdle(typing);
    animBar?.fold();
  };
  /** wo die Maus zuletzt über dem 3D war (für Taste Q) */
  let lastXY: { x: number; y: number } | null = null;
  host.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') lastXY = { x: e.clientX, y: e.clientY }; });
  host.addEventListener('pointerleave', () => { lastXY = null; });

  // ---------- Anzeige-Einstellungen ----------
  const viewPop = $('[data-view-pop]'), viewBtn = $('[data-action=view-menu]');
  foldViewSections(viewPop);
  const popEl = $('[data-area-pop]');
  /** 0.299: Fenster, in dem zuletzt geklickt/getippt wurde (für das Bereich-Menü bei abgedockten Positionen) */
  let uiDoc: Document = document;
  const showMenu = (open: boolean) => { viewPop.hidden = !open; viewBtn.setAttribute('aria-expanded', String(open)); if (open) drawGlassBox(); };
  // 0.081: 3D-Maus verbinden (WebHID in Chrome/Edge, 0.083 zusätzlich Gamepad-Weg)
  const smBox = viewPop.querySelector<HTMLElement>('[data-sm]');
  const drawSm = () => {
    if (!smBox) return;
    const inv = spaceMouse.invert;
    const err = spaceMouse.error ? `<p class="sm-warn">⚠ ${esc(spaceMouse.error)}</p>` : '';
    if (!spaceMouse.connected) {
      smBox.innerHTML = `${spaceMouse.canPick ? `<button type="button" class="pill-btn sm-connect" data-sm-on>🎮 3D-Maus verbinden</button>` : ''}
        <span class="note">${spaceMouse.canPick ? 'Antippen und im Fenster des Browsers die SpaceMouse wählen. Danach verbindet sie sich von selbst. ' : ''}Oder einfach die Kappe der 3D-Maus kurz bewegen – manche Browser erkennen sie dann von selbst.</span>${err}`;
      return;
    }
    // 0.083: zeigen, ob wirklich Bewegung ankommt
    const st = spaceMouse.status === 'ok'
      ? ['#22c55e', `${esc(spaceMouse.name)} verbunden · Bewegung kommt an ✓`]
      : spaceMouse.silent
        ? ['#ef4444', `${esc(spaceMouse.name)} verbunden, aber es kommt keine Bewegung an`]
        : ['#eab308', `${esc(spaceMouse.name)} verbunden – jetzt die Kappe bewegen`];
    const silent = spaceMouse.silent
      ? `<p class="sm-warn">⚠ Der Browser bekommt keine Werte. Meist hält der 3Dconnexion-Treiber (3DxWare) die 3D-Maus für sich fest. Zum Prüfen: 3DxWare unten rechts in der Taskleiste beenden, diese Seite neu laden und die Kappe bewegen.</p>`
      : '';
    smBox.innerHTML = `<div class="sm-status"><span class="dot" style="background:${st[0]}"></span><span class="grow" title="${st[1]}">${st[1]}</span>${spaceMouse.via === 'hid' ? '<button type="button" class="link-btn" data-sm-off>Trennen</button>' : ''}</div>
        ${silent}${err}
        <label class="sm-speed">Tempo <select data-sm-speed>${([[0.5, 'langsam'], [1, 'normal'], [2, 'schnell']] as const).map(([v, t]) => `<option value="${v}"${spaceMouse.speed === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <label><input type="checkbox" data-sm-inv="move"${inv.move ? ' checked' : ''} />Schieben/Zoomen umkehren</label>
        <label><input type="checkbox" data-sm-inv="turn"${inv.turn ? ' checked' : ''} />Drehen/Kippen umkehren</label>`;
  };
  drawSm();
  const offSm = spaceMouse.onChange(drawSm);
  smBox?.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-sm-on]')) void spaceMouse.connect();
    else if (t.closest('[data-sm-off]')) void spaceMouse.disconnect();
  });
  smBox?.addEventListener('change', (e) => {
    e.stopPropagation();
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    if (el.matches('[data-sm-speed]')) spaceMouse.setSpeed(Number(el.value) as SpaceSpeed);
    const k = (el as HTMLElement).dataset.smInv as 'move' | 'turn' | undefined;
    if (k) spaceMouse.setInvert(k, (el as HTMLInputElement).checked);
  });
  viewPop.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.glassKind) { glassKind(el.dataset.glassKind, el.checked); return; }
    if (el.matches('[data-ngo-auto]')) {
      ngoAuto = el.checked;
      try { localStorage.setItem(NGO_AUTO_KEY, ngoAuto ? '1' : '0'); } catch { /* egal */ }
      return;
    }
    if (el.matches('[data-go-auto]')) {
      goAuto = el.checked;
      try { localStorage.setItem(GO_AUTO_KEY, goAuto ? '1' : '0'); } catch { /* egal */ }
      return;
    }
    const pk = el.dataset.panelDefault as keyof ScenePanels | undefined;
    if (pk) {
      panelsDefault[pk] = el.checked;
      saveJson(PANELS_KEY, panelsDefault);
      panels[pk] = el.checked;
      scene?.setPanels({ ...panels });
      return;
    }
    const k = el.dataset.show;
    if (!k) return;
    display = k === 'labels' || k === 'areas' || k === 'axes' || k === 'coords' || k === 'gridLabels' || k === 'gridArea' || k === 'infos' ? { ...display, [k]: el.checked } : { ...display, ports: { ...display.ports, [k]: el.checked } };
    saveJson(DISPLAY_KEY, display);
    scene?.setDisplay(display);
  });
  const onDocDown = (e: PointerEvent) => {
    if (e.currentTarget === document) uiDoc = document;
    // 0.383: Knopf „Anzeige“ der Seitenleiste/des Radialmenüs schaltet selbst um (sonst zu und gleich wieder auf)
    if (!viewPop.hidden && !(e.target as HTMLElement).closest('[data-view-menu], [data-rail="view"], .radial')) showMenu(false);
    if (!popEl.hidden && !(e.target as HTMLElement).closest('[data-area-pop]')) closePop();
  };
  document.addEventListener('pointerdown', onDocDown, true);

  $<HTMLSelectElement>('[data-grid]').addEventListener('change', (e) => {
    grid = Number((e.target as HTMLSelectElement).value);
    try { localStorage.setItem(GRID_KEY, String(grid)); } catch { /* egal */ }
    scene?.setGrid(grid);
    status.set('grid', gridText(grid));
  });
  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => b.addEventListener('click', () => {
    root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    scene?.setView(b.dataset.view as '3d' | 'plan');
    status.set('view', b.dataset.view === 'plan' ? 'Grundriss' : '3D');
  }));
  $<HTMLInputElement>('[data-only-input]').addEventListener('change', (e) => {
    const on = (e.target as HTMLInputElement).checked;
    // gilt für diese Leiste; ohne Namens-Treffer wird es auch als Grundeinstellung gemerkt
    if (strip?.kind === 'swapGroup') { strip.only = on; drawCards(); return; }
    if (strip?.kind === 'plus') strip.only = on;
    onlyAllowed = on;
    try { localStorage.setItem(ONLY_KEY, onlyAllowed ? '1' : '0'); } catch { /* egal */ }
    drawCards();
  });
  // Positionsnummer und Kurzzeichen (0.120) von Hand: Enter oder Verlassen übernimmt, Esc verwirft, leer = wieder automatisch
  const handField = (e: Event) => (e.target as HTMLElement).closest<HTMLInputElement>('[data-pos-nr], [data-pos-kurz], [data-fence-kurz]');
  itemsEl.addEventListener('keydown', (e) => {
    const el = handField(e);
    if (!el) return;
    // 0.262 (Basti): Shift+Enter im Kurzzeichen = neue Zeile („Zv4“ / „VS“)
    // 0.296: auch Alt+Enter (wie Excel) und Strg+Enter, auch beim Zaun
    if ((el.dataset.posKurz || el.dataset.fenceKurz) && tagNewlineKey(e as KeyboardEvent, el)) return;
    if (e.key === 'Enter') { e.preventDefault(); el.blur(); }
    else if (e.key === 'Escape') { e.stopPropagation(); el.dataset.cancel = '1'; el.blur(); }
  });
  itemsEl.addEventListener('input', (e) => {
    const el = e.target as HTMLElement;
    if (el.tagName === 'TEXTAREA' && (el.dataset.posKurz || el.dataset.fenceKurz)) (el as HTMLTextAreaElement).rows = tagRows((el as HTMLTextAreaElement).value);
  });
  itemsEl.addEventListener('focusin', (e) => {
    const el = handField(e);
    if (el) { el.select(); if (el.dataset.posKurz || el.dataset.fenceKurz) showTagHint(el); }
  });
  itemsEl.addEventListener('focusout', (e) => {
    const el = handField(e);
    if (!el || !project) return;
    // 0.290: Kurzzeichen eines Zauns (SZ1) von Hand
    if (el.dataset.fenceKurz) { if (el.dataset.cancel) { delete el.dataset.cancel; drawProject(); return; } fences.setTag(el.dataset.fenceKurz, el.value); drawProject(); return; }
    const uid = splitTagId(el.dataset.posNr ?? el.dataset.posKurz!).uid;
    const it = project.items.find((x) => x.uid === uid);
    if (!it) return;
    if (el.dataset.cancel) { delete el.dataset.cancel; drawProject(); return; }
    if (el.dataset.posKurz) { setTag(el.dataset.posKurz, el.value); return; }
    const auto = positionNumbers(project.items.map((x) => (x.uid === uid ? { ...x, pos: undefined } : x)), (x) => maps().byId.has(x.assetId)).get(uid)?.pos;
    let v = normalizePos(el.value);
    if (v === auto) v = ''; // die automatische Nummer eingetippt = bleibt automatisch
    // 0.343 (Basti): reine Zahl eingetippt → Position wandert an diese Stelle, Nummern und Kurzzeichen laufen neu.
    // Nummern mit Buchstaben/Punkt (z. B. „A5“, „120.1“) bleiben wie bisher Nummern von Hand.
    if (/^\d+$/.test(v)) {
      const t = targetForNumber(project.items, uid, Number(v), (x) => maps().byId.has(x.assetId));
      const st0 = normalizeAreas(areaState());
      const area = t && st0.areas.length ? areaOf(st0.items, st0.areas).get(t.target) : undefined;
      let items = t ? moveItem(st0.items, uid, t.target, t.after, area) : st0.items;
      if (items === st0.items && !it.pos) { drawProject(); return; }
      items = items.map((x) => (x.uid === uid ? { ...x, pos: undefined } : x));
      const st = normalizeAreas({ items, areas: st0.areas });
      persist({ ...project, items: st.items, areas: st.areas });
      return;
    }
    if (v === (it.pos ?? '')) { drawProject(); return; }
    updateItem(uid, { pos: v || undefined });
  });
  $<HTMLInputElement>('[data-search]').addEventListener('input', (e) => {
    query = (e.target as HTMLInputElement).value.trim().toLowerCase();
    drawCards();
  });
  // 0.473 (Basti): Suche ist immer da – auch bei eingeklappter Leiste: tippen klappt die Auswahl auf und sucht gleich
  const miniSearch = $<HTMLInputElement>('[data-mini-search]');
  miniSearch.addEventListener('input', () => {
    const q = miniSearch.value;
    if (!q.trim()) return;
    miniSearch.value = '';
    setCollapsed(false);
    openStrip(null);
    drawProject();
    const main = $<HTMLInputElement>('[data-search]');
    main.value = q;
    query = q.trim().toLowerCase();
    drawCards();
    main.focus();
  });

  /** 0.251: Maschinengruppen stehen als Pseudo-Assets („grp:…“) mit in byId – nur für Leiste, Suche und Ansetzen */
  let mapsMemo: { c: Catalog; byId: Map<string, Asset>; groups: Map<string, GroupOffer> } | null = null;
  const maps = (): { byId: Map<string, Asset>; groups: Map<string, GroupOffer> } => {
    if (!catalog) return { byId: new Map(), groups: new Map() };
    if (mapsMemo?.c !== catalog) {
      const byId = new Map(catalog.assets.map((a) => [a.id, a]));
      const groups = groupOffers(catalog, byId, (it, a) => itemPrice(a, it.selections, byId, itemSetOf(it, a), it));
      for (const [k, o] of groups) byId.set(k, o.asset);
      mapsMemo = { c: catalog, byId, groups };
    }
    return mapsMemo;
  };
  /** 0.251: was in Leiste und Suche angeboten wird – aktive Assets ohne alte Maschinengruppen, dazu die neuen Gruppen */
  const offered = (): Asset[] => (catalog ? [...catalog.assets.filter((a) => isActive(a) && !isGroup(a) && !laufArtOf(a)), ...[...maps().groups.values()].map((o) => o.asset)] : []);
  /** Kennung für Titel/Hinweise; bei Gruppen nur „Maschinengruppe“ */
  const kenn = (a: Asset) => (maps().groups.has(a.id) ? `Maschinengruppe ${a.name}` : kennung(a));
  /** Gruppe → ihre erste Maschine (passt wie diese), sonst das Asset selbst */
  const leadOf = (a: Asset | undefined): Asset | undefined => (a ? maps().groups.get(a.id)?.lead ?? a : undefined);
  /**
   * Kurzzeichen von Hand setzen (0.120; 0.228 auch direkt im 3D am Schild). Leer oder das automatische = wieder automatisch.
   * Die übrigen automatischen Kurzzeichen ziehen nach (siehe itemLabels) – in Liste, 3D, Zeichnung und Angebot.
   */
  function setTag(id: string, raw: string) {
    if (!project) return;
    // 0.250: id = Maschine (uid) oder Option einer Maschine („uid#ngo:…“, siehe option-tags.ts) – gleiche Logik
    const { uid, key } = splitTagId(id);
    const it = project.items.find((x) => x.uid === uid);
    if (!it) return;
    if (readOnly) { readOnlyHint(); drawProject(); return; }
    const { byId } = maps();
    const src = catalog ?? undefined;
    const labelWith = (tag: string | undefined) => itemLabels(project!.items.map((x) => (x.uid === uid ? { ...x, ...withTag(x, key, tag) } : x)), byId, src).get(id);
    const auto = labelWith(undefined);
    let v = normalizeTag(raw);
    if (v === auto) v = ''; // das automatische Kurzzeichen eingetippt = bleibt automatisch
    // 0.231: neue Vorsilbe mit der Nummer, die sie automatisch bekäme (Ar3 → Av1) → nur die Vorsilbe merken,
    // dann zählt die Position in der Av-Reihe mit (nächstes „Av…“ wird Av2, Löschen rückt nach)
    const parts = v ? tagParts(v) : null;
    let note = '';
    const now = itemLabels(project.items, byId, src);
    if (parts && !parts.suffix && isPrefixOnly(parts.prefix)) {
      const inRow = labelWith(parts.prefix);
      const taken = [...now].some(([u, l]) => u !== id && l.toLowerCase() === v.toLowerCase());
      if (inRow === v) v = parts.prefix;
      // die Nummer gibt es schon → nächste freie in dieser Reihe
      else if (taken) { note = `${v} gibt es schon – `; v = parts.prefix; }
    }
    if (v === (tagOf(it, key) ?? '')) { if (note) toast(`${note}bleibt ${labelWith(v)}`); drawProject(); return; }
    const before = now;
    updateItem(uid, withTag(it, key, v || undefined));
    const after = itemLabels(project!.items, byId, src);
    const mine = after.get(id) ?? '';
    const clash = !!v && [...after].some(([u, l]) => u !== id && l.toLowerCase() === mine.toLowerCase());
    const moved = [...after].filter(([u, l]) => u !== id && before.get(u) !== l).length;
    const more = moved ? ` · ${moved} weitere${moved === 1 ? 's' : ''} nachgezogen` : '';
    toast(!v ? `Kurzzeichen wieder automatisch (${mine})${more}` : clash ? `${mine} gibt es schon – jetzt doppelt` : `${note}Kurzzeichen jetzt ${mine}${more}`, clash ? 'err' : undefined);
  }
  const noCatalog = { types: [], ngos: [] };
  /** 0.087: NGO einer Maschine laut Katalog bzw. einer Position (eigene Kopie) */
  const ngoSetOf = (a: Asset) => catalogNgoSet(a, catalog ?? noCatalog);
  const itemSetOf = (it: ProjectItem, a: Asset) => itemNgoSet(it, a, catalog ?? noCatalog);
  /** 0.087: beim Platzieren wird die NGO der Maschine (aus der Vorlage ihrer Maschinenart) kopiert */
  const ngoCopy = (a: Asset) => (catalog && a.ngoIds.length ? { ngo: snapshotNgos(a, catalog) } : {});
  /** 0.102: parametrisches Bauteil – Kopie der Einstellungen (Preise, Grenzen) mit Standardmaßen */
  const genCopy = (a: Asset) => { const gen = snapshotGen(a); return gen ? { gen } : {}; };


  // ---------- Punkt-Auswahl bei mehreren passenden Punkten (0.045, automatisch seit 0.050) ----------
  /** gleich gute freie Punkte, an die die Maschine per Name passt */
  function goCandidates(assetId: string): PortRef[] {
    if (!scene) return [];
    return scene.candidateTargets(assetId, selected).filter((t) => { const p = scene!.portOf(t); return !!p && !!relate(t.uid, p, assetId)?.byName; });
  }
  /**
   * 0.053: Punkte zur Auswahl beim Hinzufügen: zuerst die passenden (Regel/Name), dann alle übrigen
   * freien Punkte dieses Elements (sonst des gewählten bzw. letzten) – egal wie sie heißen.
   */
  function addTargets(assetId: string): { head: PortRef[]; all: PortRef[] } {
    if (!scene || !project?.items.length) return { head: [], all: [] };
    const c = goCandidates(assetId);
    const pref = c.length ? null : scene.preferredTarget(assetId, selected);
    const head: PortRef[] = c.length ? c : pref ? [pref] : [];
    const host = head[0]?.uid ?? selected ?? project.items[project.items.length - 1]?.uid ?? null;
    const rest = (host ? scene.freePoints(host) : []).filter((x) => !head.some((h) => h.uid === x.uid && h.port === x.port));
    return { head, all: [...head, ...rest] };
  }
  function goTag(g: { title: string; count: number; assetId: string } | undefined): string {
    if (!g) return '';
    if (g.count < 2) return `<span class="pcard-tag" title="Antippen setzt hier an">→ ${esc(g.title)}</span>`;
    return `<span class="pcard-tag pick" data-pick-port="${esc(g.assetId)}" role="button" tabindex="0"
      title="${g.count} passende Punkte – antippen zeigt die Liste"><span class="pick-txt">${g.count} Punkte</span><b class="pick-ico" aria-hidden="true">▾</b></span>`;
  }
  /** 0.123: Richtungswechsel gegenüber dem Vorschlag (bzw. dem Element am Punkt), leer = gleiche Richtung */
  const turnWord = (turn: number, base: number): string => {
    const d = (((turn - base) % 360) + 360) % 360;
    return d === 90 ? '↶ dreht 90° nach links' : d === 270 ? '↷ dreht 90° nach rechts' : d === 180 ? '⟲ dreht 180° (läuft zurück)' : '';
  };
  /** Richtung eines Punkts in Worten (wie die Maschine dort weiterbaut) */
  const DIR_WORD: Record<PortDir, string> = { vorne: 'nach vorne (+Y)', hinten: 'nach hinten (−Y)', rechts: 'nach rechts (+X)', links: 'nach links (−X)', oben: 'nach oben', unten: 'nach unten' };
  const dirWord = (p: Port) => DIR_WORD[nearestDir(p.dir)];

  interface Choice {
    cls: string; name: string; info?: string; sub: string; hl?: PortRef; /** Nummer wie im Bild (sonst laufend) */ num?: string;
    /** 0.123: Favorit (hervorgehoben) bzw. ausgegraut, aber wählbar */ fav?: boolean; dim?: boolean;
    /** 0.123: Richtungswechsel, z. B. „↶ dreht 90° nach links“ */ turn?: string;
  }
  /**
   * Liste zum Auswählen (0.050): klappt am Symbol auf (nach unten, wenn Platz ist, sonst nach oben).
   * Ergebnis = Nummer des Eintrags, null = daneben getippt / Esc.
   * `hint`: diese Punkte im Bild nummeriert zeigen, solange die Liste offen ist.
   */
  const menuEl = $('[data-port-menu]');
  let menuDone: ((i: number | null) => void) | null = null;
  function closePortMenu() {
    const d = menuDone;
    menuDone = null;
    menuEl.hidden = true;
    scene?.setHint(null);
    scene?.setActivePlus(strip?.kind === 'plus' ? strip.target : null);
    d?.(null);
  }
  function chooseFrom(anchor: DOMRect, head: string, list: Choice[], hint?: PortRef[]): Promise<number | null> {
    closePortMenu();
    menuEl.innerHTML = `<div class="port-menu-head">${esc(head)}</div>
      ${list.map((c, i) => `<button type="button" class="port-menu-item${c.fav ? ' fav' : ''}${c.dim ? ' dim' : ''}" data-port-pick="${i}" role="menuitem">
          <span class="num ${c.cls}">${esc(c.num ?? String(i + 1))}</span>
          <span class="txt"><strong>${esc(c.name)}${c.fav ? ' <span class="fav-tag">★ Vorschlag</span>' : ''}</strong><span class="muted small">${esc(c.sub)}</span>${c.turn ? `<span class="turn">${esc(c.turn)}</span>` : ''}${c.info ? `<span class="info pm-info" data-pm-info-text hidden>${esc(c.info)}</span>` : ''}</span>
          ${c.info ? '<span class="pm-info-btn" data-pm-info role="button" aria-expanded="false" aria-label="Info zum Punkt" title="Info – antippen lässt sie offen">ℹ</span>' : ''}
        </button>`).join('')}`;
    menuEl.hidden = false;
    const w = menuEl.offsetWidth, h = menuEl.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    menuEl.style.left = `${Math.max(8, Math.min(anchor.left + anchor.width / 2 - w / 2, vw - w - 8))}px`;
    // nach unten aufklappen; reicht der Platz nicht (Kartenleiste unten), nach oben
    const below = anchor.bottom + 6;
    menuEl.style.top = `${below + h <= vh - 8 ? below : Math.max(8, anchor.top - h - 6)}px`;
    if (hint && hint.length > 1) scene?.setHint(hint);
    // 0.125: Maus über dem ℹ zeigt die Info, solange sie drauf ist
    const pmText = (el: HTMLElement) => el.closest('[data-port-pick]')?.querySelector<HTMLElement>('[data-pm-info-text]');
    menuEl.onpointerout = (e) => {
      const inf = (e.target as HTMLElement).closest<HTMLElement>('[data-pm-info]');
      if (!inf || e.pointerType !== 'mouse' || inf.contains(e.relatedTarget as HTMLElement | null) || inf.classList.contains('on')) return;
      const t = pmText(inf);
      if (t) t.hidden = true;
    };
    menuEl.onpointerover = (e) => {
      const inf = (e.target as HTMLElement).closest<HTMLElement>('[data-pm-info]');
      if (inf && e.pointerType === 'mouse') { const t = pmText(inf); if (t) t.hidden = false; }
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-port-pick]');
      const hl = b ? list[Number(b.dataset.portPick)]?.hl : undefined;
      scene?.setActivePlus(hl ?? (strip?.kind === 'plus' ? strip.target : null));
    };
    (menuEl.querySelector<HTMLElement>('.port-menu-item.fav') ?? menuEl.querySelector<HTMLElement>('[data-port-pick]'))?.focus({ preventScroll: true });
    return new Promise((resolve) => {
      menuDone = resolve;
      menuEl.onclick = (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>('[data-port-pick]');
        if (!b) return;
        // 0.125: ℹ antippen/klicken heftet die Info an bzw. löst sie – wählt den Punkt nicht
        const inf = (e.target as HTMLElement).closest<HTMLElement>('[data-pm-info]');
        if (inf) {
          const on = !inf.classList.contains('on');
          inf.classList.toggle('on', on);
          inf.setAttribute('aria-expanded', String(on));
          b.querySelector<HTMLElement>('[data-pm-info-text]')!.hidden = !on;
          return;
        }
        menuDone = null;
        closePortMenu();
        resolve(Number(b.dataset.portPick));
      };
    });
  }
  /** Zielpunkte als Einträge (Name, Info, an welcher Maschine, Richtung) */
  const targetChoices = (c: PortRef[]): Choice[] => c.map((t) => {
    const p = scene!.portOf(t)!;
    return { cls: p.source, name: p.name, info: portInfoText(p) || undefined, sub: `an ${scene!.portTitle(t).split(' · ')[0]} · baut ${dirWord(p)}`, hl: t };
  });
  const onMenuDown = (e: PointerEvent) => {
    if (!menuEl.isConnected || menuEl.hidden) return;
    const t = e.target as HTMLElement;
    if (menuEl.contains(t)) return;
    closePortMenu();
  };
  const onMenuKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && menuEl.isConnected && !menuEl.hidden) { e.stopImmediatePropagation(); closePortMenu(); }
  };
  document.addEventListener('pointerdown', onMenuDown, true);
  document.addEventListener('keydown', onMenuKey, true);

  // ---------- 0.117 Suche direkt am ⊕ ----------
  /**
   * Antippen eines ⊕: am Punkt geht ein kleines Suchfeld auf. Es zeigt bis zu 3 Maschinen, die an diesen Punkt passen
   * (gleiche Logik wie die Kartenleiste: Punkt-Name im Maschinennamen, sonst Regelwerk; passt nichts, alle).
   * Die markierte steht als grüner Ghost am Punkt, antippen/Enter setzt sie dort an.
   */
  const QUICK_MAX = 5;
  const quickEl = $('[data-quick]'), quickInput = $<HTMLInputElement>('[data-quick-input]'), quickList = $('[data-quick-list]');
  /** fam (0.392): nur Maschinen dieses Typs (Namensanfang) – aus „Nach Typ ansetzen“ */
  let quick: { target: PortRef; anchor: DOMRect; list: Asset[]; idx: number; more: number; fam?: string } | null = null;
  function closeQuick() {
    if (!quick) return;
    quick = null;
    quickEl.hidden = true;
    scene?.previewAt(null);
    // 0.481: Suche zu (ohne Setzen oder nach dem Setzen) → Fenster der dann aktiven Maschine wieder zeigen
    requestAnimationFrame(() => { if (!quick && selected && !typePick) reshowTypePick(); });
  }
  function quickMatches(t: PortRef, q: string): { list: Asset[]; total: number; fitting: boolean } {
    const p = scene?.portOf(t);
    if (!p || !catalog) return { list: [], total: 0, fitting: false };
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const fam = quick?.target === t ? quick.fam : undefined;
    const all = offered().filter((a) => hasPorts(a) && (!fam || (!maps().groups.has(a.id) && family(a.name) === fam))).map((a) => ({ a, r: relate(t.uid, p, a.id) }));
    // wie in der Leiste: gibt es Namens-Treffer, zählen nur diese, sonst die laut Regelwerk erlaubten, sonst alle
    const byName = all.filter((x) => x.r?.byName), byRule = all.filter((x) => x.r);
    const pool = fam ? all : byName.length ? byName : byRule.length ? byRule : all;
    const fitting = !!fam || pool !== all;
    const hay = (a: Asset) => [displayName(a), kennung(a), a.kurz ?? '', a.type ?? '', a.id, a.description ?? ''].join(' ').toLowerCase();
    // 0.126: ohne Eingabe nur die passende Gruppe (z. B. alle CSMK am Punkt „CSMK“); mit Eingabe wird überall gesucht –
    // Treffer aus der passenden Gruppe stehen oben, danach alle übrigen
    const inPool = new Set(pool.map((x) => x.a.id));
    let hits = (words.length ? all : pool).filter((x) => words.every((w) => hay(x.a).includes(w)));
    if (wws) hits = hits.filter((x) => !x.a.wwSeite || x.a.wwSeite === wws);
    if (!fitting && !words.length) return { list: [], total: 0, fitting };
    const catOrder = new Map(catalog.categories.map((c, i) => [c.code, i]));
    const fine = (x: { r: ReturnType<typeof relate> }) => x.r?.byName?.replace(/\s+/g, '').length ?? 0;
    const starts = (a: Asset) => (words[0] && displayName(a).toLowerCase().startsWith(words[0]) ? 0 : 1);
    // 0.232: innerhalb gleich guter Treffer die meistgenutzten (alle Anlagen) zuerst
    const use = new Map(hits.map((x) => [x.a.id, useOf(t.uid, p, x.a.id)]));
    hits.sort((x, y) => Number(!inPool.has(x.a.id)) - Number(!inPool.has(y.a.id)) || Number(!x.r?.preferred) - Number(!y.r?.preferred) || fine(y) - fine(x) || starts(x.a) - starts(y.a)
      || byUse(use.get(x.a.id)!, use.get(y.a.id)!)
      || (catOrder.get(x.a.category) ?? 99) - (catOrder.get(y.a.category) ?? 99) || collator.compare(x.a.name, y.a.name) || x.a.id.localeCompare(y.a.id));
    return { list: hits.slice(0, QUICK_MAX).map((x) => x.a), total: hits.length, fitting };
  }
  /** at (0.395): Suche genau an diese Stelle (dort, wo das angeklickte Fenster stand) */
  function openQuick(t: PortRef, anchor: DOMRect, fam?: string, at?: { x: number; bottom: number }) {
    if (!scene || !catalog) return;
    closeTypePick();
    quick = { target: t, anchor, list: [], idx: 0, more: 0, fam };
    const p = scene.portOf(t);
    $('[data-quick-head]').textContent = fam
      ? `${fam} ${p?.source === 'ins' ? 'davor setzen an' : 'dahinter setzen an'} ${scene.portTitle(t)}`
      : `An ${scene.portTitle(t)} ansetzen`;
    quickInput.value = '';
    quickEl.hidden = false;
    drawQuick();
    // neben das ⊕, möglichst rechts davon; reicht der Platz nicht, links bzw. darüber
    const w = quickEl.offsetWidth, h = quickEl.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    const right = anchor.right + 12, left = anchor.left - w - 12;
    const x = at ? Math.max(8, Math.min(at.x, vw - w - 8)) : right + w <= vw - 8 ? right : left >= 8 ? left : Math.max(8, Math.min(anchor.left, vw - w - 8));
    const y = Math.max(8, Math.min(anchor.top - 10, vh - h - 8));
    quickEl.style.left = `${x}px`;
    // 0.397: aus den Fenstern unten mittig – Suche wächst von der gleichen Unterkante nach oben
    quickEl.style.top = at ? 'auto' : `${y}px`;
    quickEl.style.bottom = at ? `${Math.max(8, vh - at.bottom)}px` : '';
    // am Handy nicht sofort die Tastatur aufklappen – die Treffer stehen ja schon da
    if (window.matchMedia('(pointer: fine)').matches) quickInput.focus({ preventScroll: true });
  }
  function drawQuick() {
    if (!quick) return;
    const { list, total, fitting } = quickMatches(quick.target, quickInput.value);
    quick.list = list;
    quick.idx = Math.min(quick.idx, Math.max(0, list.length - 1));
    const p = scene?.portOf(quick.target);
    const { byId } = maps();
    quickList.innerHTML = list.map((a, i) => {
      const r = p ? relate(quick!.target.uid, p, a.id) : null;
      const n = p ? useOf(quick!.target.uid, p, a.id).port : 0;
      const sub = (r?.byType ? `<span class="q-ok">✓ Typ-Abstand ${esc(r.byType)} · ${esc(String(r.gap).replace('.', ','))} mm</span>` : r?.byName ? `<span class="q-ok">✓ passt (${esc(r.byName)})</span>` : r ? '<span class="q-ok">✓ erlaubt</span>' : maps().groups.has(a.id) ? '<span class="muted">Maschinengruppe</span>' : '')
        + (n ? (r || maps().groups.has(a.id) ? ' · ' : '') + `<span class="muted" title="So oft hängt diese Maschine in allen gespeicherten Anlagen an einem Punkt „${esc(p!.name)}“">${n}× genutzt</span>` : '');
      // 0.389 (Basti): breiteres Feld, je Zeile Name, Kurzzeichen, Id, Info-Text und WW-Seite direkt sichtbar
      const info = a.description?.trim();
      const kz = (a.kurz ?? '').trim() || a.type;
      const meta = [
        kz ? `<span class="q-tag" title="Kurzzeichen"><em>Kurz</em>${esc(kz)}</span>` : '',
        `<span class="q-tag" title="Id"><em>Id</em>${esc(a.id)}</span>`,
        `<span class="q-tag${a.wwSeite ? ' ww' : ''}" title="Werkzeugwechselseite"><em>WW-Seite</em>${esc(a.wwSeite ?? '–')}</span>`,
      ].join('');
      return `<button type="button" class="quick-item${i === quick!.idx ? ' on' : ''}" data-quick-pick="${i}" role="option" aria-selected="${i === quick!.idx}">
        <span class="q-thumb" style="--c:${catColor(a.category)}"><i></i></span>
        <span class="q-txt">
          <span class="q-row"><strong title="${esc(a.name)}">${esc(a.name)}</strong><span class="q-price small">${formatEuro(itemPrice(a, {}, byId, ngoSetOf(a)))}</span></span>
          <span class="q-meta">${meta}</span>
          ${info ? `<span class="q-desc small" title="${esc(info)}">${esc(info)}</span>` : ''}
          ${sub ? `<span class="small">${sub}</span>` : ''}
        </span>
      </button>`;
    }).join('');
    quickList.querySelectorAll<HTMLElement>('[data-quick-pick]').forEach((el) => {
      const a = list[Number(el.dataset.quickPick)];
      const pv = a && previewOf(a);
      if (pv) void pv.then((url) => { if (url && el.isConnected) el.querySelector('.q-thumb')!.innerHTML = `<img src="${esc(url)}" alt="" draggable="false" />`; });
    });
    const q = quickInput.value.trim();
    $('[data-quick-foot]').textContent = !list.length
      ? (q ? 'Nichts gefunden, das hier passt.' : 'Hier passt keine Maschine per Name – Suchbegriff eingeben.')
      : total > list.length ? `${total - list.length} weitere Treffer – genauer tippen oder Leiste unten · Enter setzt an`
      : fitting ? 'Antippen oder Enter setzt an · Pfeiltasten wählen' : 'Antippen oder Enter setzt an';
    // die Leiste unten sucht mit
    const sEl = $<HTMLInputElement>('[data-search]');
    if (sEl.value !== q) { sEl.value = q; query = q.toLowerCase(); drawCards(); }
    showQuickGhost();
  }
  function showQuickGhost() {
    if (!quick || !scene) return;
    const a = quick.list[quick.idx];
    scene.previewAt(a ? quick.target : null, a ? sourceOf(a) : undefined);
  }
  function setQuickIdx(i: number) {
    if (!quick || !quick.list.length) return;
    quick.idx = (i + quick.list.length) % quick.list.length;
    quickList.querySelectorAll<HTMLElement>('[data-quick-pick]').forEach((el, k) => {
      el.classList.toggle('on', k === quick!.idx);
      el.setAttribute('aria-selected', String(k === quick!.idx));
    });
    showQuickGhost();
  }
  function quickPlace(i: number) {
    if (!quick) return;
    const a = quick.list[i];
    const anchor = quick.anchor;
    if (!a || !strip || strip.kind !== 'plus') return;
    closeQuick();
    void pickCard(a, anchor);
  }
  quickInput.addEventListener('input', () => { if (quick) { quick.idx = 0; drawQuick(); } });
  quickInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setQuickIdx((quick?.idx ?? 0) + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setQuickIdx((quick?.idx ?? 0) - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (quick) quickPlace(quick.idx); }
  });
  quickList.addEventListener('pointerover', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-quick-pick]');
    if (b && quick && Number(b.dataset.quickPick) !== quick.idx) setQuickIdx(Number(b.dataset.quickPick));
  });
  quickList.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-quick-pick]');
    if (b) quickPlace(Number(b.dataset.quickPick));
  });
  const onQuickDown = (e: PointerEvent) => {
    if (!quick || quickEl.contains(e.target as Node)) return;
    closeQuick();
  };
  const onQuickKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && quick) { e.stopImmediatePropagation(); closeQuick(); }
  };
  document.addEventListener('pointerdown', onQuickDown, true);
  document.addEventListener('keydown', onQuickKey, true);

  // ---------- 0.392 Nach Typ ansetzen (Typ-Abstände Vorne → YE) ----------
  /**
   * Ist eine Maschine aktiv (angeklickt, kein Punkt gewählt), geht ein kleines Feld mit den passenden Typen auf:
   * „DV ▸ dahinter“ (Regel VZO → DV am freien Punkt Vorne) und „ZD ◂ davor“ (Regel ZD → VZO am freien YE).
   * Typ antippen → die Maschinen dieses Typs zum Auswählen (mit Suche); gibt es nur eine, wird sie gleich gesetzt.
   * Nur wo die Stelle frei ist. Ein ⊕ (grüner Punkt) antippen = Anschlusspunkt-Logik wie bisher.
   */
  /** by (0.482): Punkt ist belegt – uid der Maschine, die dort steht (Klick = diese tauschen) */
  type TypeOffer = { type: string; gap: number; back: boolean; target: PortRef; x: number; y: number; members: Asset[]; by?: string };
  type PointOffer = { ref: PortRef; port: Port; x: number; y: number; by?: string };
  /**
   * 0.394 (Basti): zwei kleine Fenster neben der aktiven Maschine, ohne sie zu verdecken –
   * links „Anschlusspunkte“ (alle freien Punkte, grün und grau; antippen = Suche wie am ⊕),
   * rechts „Nach Typ-Regel“ (dahinter an Vorne, davor an YE).
   */
  const typeEls = { points: $('[data-type-pick="points"]'), types: $('[data-type-pick="types"]') };
  let typePick: { uid: string; offers: TypeOffer[]; points: PointOffer[] } | null = null;
  /** für welche Maschine die Fenster zuletzt aufgingen – nach Esc erst bei einer anderen Auswahl wieder */
  let typeShownFor: string | null = null;
  let typeWait = 0;
  let typeTimer = 0;
  function closeTypePick() {
    if (!typePick) return;
    typePick = null;
    typeEls.points.hidden = true;
    typeEls.types.hidden = true;
    window.clearInterval(typeTimer);
    scene?.previewAt(null);
    scene?.setActivePlus(strip?.kind === 'plus' ? strip.target : null);
  }
  function typeOffersOf(uid: string): TypeOffer[] {
    const host = assetOfItem(uid);
    const gaps = catalog?.typeGaps;
    if (!scene || !host || !gaps?.length) return [];
    const fam = family(host.name);
    // „belegt“ heißt auch: etwas hängt an diesem Punkt (mit Abstand) oder die Maschine selbst hängt daran – siehe pointOffersOf.
    // 0.482 (Basti): belegte Stellen trotzdem zeigen – ausgegraut mit „belegt · …“, Klick tauscht die Maschine dort
    const all = pointOffersOf(uid);
    const front = all.find((p) => p.port.source === 'auto' && p.port.name === FRONT_NAME);
    const ye = all.find((p) => p.port.source === 'ins');
    const machines = offered().filter((a) => hasPorts(a) && !maps().groups.has(a.id) && (!wws || !a.wwSeite || a.wwSeite === wws));
    const membersOf = (type: string) => machines.filter((a) => family(a.name) === type)
      .sort((x, y) => collator.compare(x.name, y.name) || x.id.localeCompare(y.id));
    const out: TypeOffer[] = [];
    if (front) for (const g of gaps.filter((x) => x.from === fam)) {
      const members = membersOf(g.to);
      if (members.length) out.push({ type: g.to, gap: g.gap, back: false, target: front.ref, x: front.x, y: front.y, members, by: front.by });
    }
    if (ye) for (const g of gaps.filter((x) => x.to === fam)) {
      const members = membersOf(g.from);
      if (members.length) out.push({ type: g.from, gap: g.gap, back: true, target: ye.ref, x: ye.x, y: ye.y, members, by: ye.by });
    }
    return out;
  }
  /**
   * alle Punkte der Maschine: grüne/eigene zuerst, dann YE, dann die grauen automatischen.
   * 0.482 (Basti): belegte stehen mit drin (by = Maschine dort), ausgegraut – Klick tauscht diese Maschine.
   */
  function pointOffersOf(uid: string): PointOffer[] {
    if (!scene) return [];
    const items = project?.items ?? [];
    const self = items.find((x) => x.uid === uid);
    // wer hängt an diesem Punkt? (auch mit Abstand, dann berührt er ihn nicht)
    const hanging = (p: Port) => {
      const child = items.find((x) => x.parent === uid && x.parentPort === p.name);
      if (child) return child.uid;
      // die Maschine selbst hängt an ihrem Vorgänger: vorwärts mit YE, rückwärts (am YE des anderen) mit Vorne
      if (self?.parent && (p.source === 'ins' ? self.parentPort !== INSERT_NAME : p.source === 'auto' && p.name === FRONT_NAME && self.parentPort === INSERT_NAME)) return self.parent;
      return undefined;
    };
    const rank = (p: Port) => (p.source === 'auto' ? 2 : p.source === 'ins' ? 1 : 0);
    const out: PointOffer[] = scene.freeTargets(uid).map((p) => ({ ...p, by: hanging(p.port) }));
    const have = new Set(out.map((p) => p.ref.port));
    for (const u of scene.usedTargets(uid)) {
      if (have.has(u.ref.port)) continue;
      out.push({ ref: u.ref, port: u.port, x: 0, y: 0, by: hanging(u.port) ?? u.by });
    }
    return out.filter((p) => !p.by || items.some((x) => x.uid === p.by))
      .sort((a, b) => rank(a.port) - rank(b.port) || a.ref.port - b.ref.port);
  }
  /** 0.482: belegte Stelle angeklickt → die Maschine dort tauschen (wie Werkzeug ⇄ Tauschen) */
  function swapAt(by: string) {
    if (!project) return;
    closeTypePick();
    const labels = itemLabels(project.items, maps().byId, catalog ?? undefined);
    openStrip({ kind: 'swap', uid: by, label: labels.get(by) ?? '' });
    drawProject();
  }
  const usedTag = (by: string, labels: Map<string, string>) => `<span class="used-tag">belegt · ${esc(labels.get(by) ?? '?')}</span>`;
  const fmtGap = (n: number) => `${n.toLocaleString('de-DE')} mm`;
  function openTypePick(uid: string) {
    if (readOnly || !scene) return;
    const offers = typeOffersOf(uid), points = pointOffersOf(uid);
    if (!offers.length && !points.length) { closeTypePick(); return; }
    typePick = { uid, offers, points };
    typeEls.points.hidden = !points.length;
    const labels = itemLabels(project?.items ?? [], maps().byId, catalog ?? undefined);
    typeEls.points.querySelector<HTMLElement>('[data-type-pick-list]')!.innerHTML = points.map((p, i) => {
      const kind = p.port.source === 'auto' ? 'auto' : p.port.source === 'ins' ? 'ins' : 'own';
      const name = scene!.portTitle(p.ref).split(' · ').slice(1).join(' · ') || p.port.name;
      if (p.by) {
        const who = labels.get(p.by) ?? '';
        return `<button type="button" class="type-pick-item pt-item used" data-type-point="${i}" title="${esc(name)} ist belegt – hier steht ${esc(who)}. Antippen: ${esc(who)} tauschen">
          <i class="pt-dot ${kind}"></i><strong>${esc(name)}</strong>${usedTag(p.by, labels)}
        </button>`;
      }
      return `<button type="button" class="type-pick-item pt-item" data-type-point="${i}" title="An ${esc(name)} ansetzen – Maschine suchen">
          <i class="pt-dot ${kind}"></i><strong>${esc(name)}</strong>
          <span class="muted small">${kind === 'auto' ? 'automatisch' : kind === 'ins' ? 'Einfügepunkt' : 'Anschluss'}</span>
        </button>`;
    }).join('');
    typeEls.types.hidden = !offers.length;
    const section = (back: boolean) => {
      const list = offers.map((o, i) => ({ o, i })).filter((x) => x.o.back === back);
      if (!list.length) return '';
      return `<div class="tp-sec muted small">${back ? 'Davor setzen (an YE)' : 'Dahinter setzen (an Vorne)'}</div>` + list.map(({ o, i }) => `<button type="button" class="type-pick-item${o.back ? ' back' : ''}${o.by ? ' used' : ''}" data-type-offer="${i}"
          title="${esc(o.by ? `${o.back ? 'YE' : 'Vorne'} ist belegt – hier steht ${labels.get(o.by) ?? ''}. Antippen: ${labels.get(o.by) ?? ''} tauschen`
            : o.back ? `${o.type} davor setzen – sein Vorne ${fmtGap(o.gap)} vor YE` : `${o.type} dahinter setzen – YE ${fmtGap(o.gap)} hinter Vorne`)}">
          <strong>${esc(o.type)}</strong>
          <span class="small">${o.back ? '◂' : '▸'} ${esc(fmtGap(o.gap))}</span>
          ${o.by ? usedTag(o.by, labels) : `<span class="muted small">${o.members.length} Maschine${o.members.length === 1 ? '' : 'n'}</span>`}
        </button>`).join('');
    };
    typeEls.types.querySelector<HTMLElement>('[data-type-pick-list]')!.innerHTML = section(false) + section(true);
    placeTypePick(true);
    // dreht/schiebt man die Ansicht, wandern die Fenster mit der Maschine mit
    window.clearInterval(typeTimer);
    typeTimer = window.setInterval(() => { if (typePick) placeTypePick(); }, 300);
  }
  /**
   * 0.397 (Basti): beide Fenster fest unten mittig über der Leiste – nebeneinander, nie im Weg der Anlage.
   * Wird regelmäßig nachgezogen (Fenstergröße, Leiste auf/zu).
   */
  let typeLastRect = '';
  function placeTypePick(force = false) {
    if (!typePick) return;
    const area = host.getBoundingClientRect();
    const low = !stripEl.hidden ? stripEl.getBoundingClientRect().top : area.bottom;
    const els = [typeEls.points, typeEls.types].filter((el) => !el.hidden);
    const sep = 8, pad = 10;
    const sizes = els.map((el) => ({ w: el.offsetWidth, h: el.offsetHeight }));
    const w = sizes.reduce((a, x) => a + x.w, 0) + sep * (els.length - 1);
    const key = [area.left, area.right, low, w, ...sizes.map((x) => x.h)].map(Math.round).join(',');
    if (!force && key === typeLastRect) return;
    typeLastRect = key;
    let x = Math.max(area.left + pad, (area.left + area.right) / 2 - w / 2);
    els.forEach((el, k) => {
      el.style.left = `${Math.round(x)}px`;
      el.style.top = `${Math.round(Math.max(area.top + pad, low - pad - sizes[k].h))}px`;
      x += sizes[k].w + sep;
    });
  }
  /**
   * Nach jedem Zeichnen: hat sich die aktive Maschine geändert (Klick im 3D, in der Positionsliste, gerade eingefügt …),
   * die Fenster für sie öffnen – sobald sie im 3D steht (eine neu eingefügte wird erst noch geladen).
   */
  /**
   * 0.481 (Basti: „die Fenster kommen nicht immer“): die aktive Maschine erneut zeigen lassen – nach Esc,
   * nach geschlossener Suche, beim nochmaligen Antippen derselben Maschine oder Klick in der Positionsliste.
   * draw = false: der Aufrufer zeichnet gleich selbst (dort läuft syncTypePick mit).
   */
  function reshowTypePick(draw = true) {
    if (!selected || typePick?.uid === selected) return;
    typeShownFor = null;
    if (draw) syncTypePick();
  }
  function syncTypePick() {
    if (!selected) { typeShownFor = null; closeTypePick(); return; }
    if (selected === typeShownFor) return;
    typeShownFor = selected;
    closeTypePick();
    const uid = selected, wait = ++typeWait;
    const tryOpen = (n: number) => {
      if (wait !== typeWait || selected !== uid || !scene) return;
      // Suche noch offen: nicht aufgeben – beim Schließen der Suche wird neu versucht
      if (quick) { typeShownFor = null; return; }
      // große Modelle laden länger: bis zu 20 s warten (vorher 5 s – danach kam das Fenster nie mehr)
      if (!scene.freeTargets(uid).length && !scene.openPoints(uid)) { if (n < 80) setTimeout(() => tryOpen(n + 1), 250); return; }
      openTypePick(uid);
    };
    requestAnimationFrame(() => tryOpen(0));
  }
  function chooseTypeOffer(i: number) {
    const o = typePick?.offers[i];
    if (!o || !scene) return;
    if (o.by) { swapAt(o.by); return; }
    // das andere Fenster verschwindet, die Suche geht genau dort auf, wo das angeklickte stand
    const box = typeEls.types.getBoundingClientRect();
    closeTypePick();
    const anchor = new DOMRect(o.x - 12, o.y - 12, 24, 24);
    openStrip({ kind: 'plus', target: o.target, title: scene.portTitle(o.target) });
    drawProject();
    // nur eine Maschine dieses Typs → gleich setzen
    if (o.members.length === 1) { void pickCard(o.members[0], anchor); return; }
    openQuick(o.target, anchor, o.type, { x: box.left, bottom: box.bottom });
  }
  /** Punkt im Fenster antippen = wie das ⊕ im 3D antippen (Suche mit passenden Maschinen) */
  function choosePoint(i: number) {
    const p = typePick?.points[i];
    if (!p || !scene) return;
    if (p.by) { swapAt(p.by); return; }
    const now = scene.freeTargets(p.ref.uid).find((t) => t.ref.port === p.ref.port) ?? p;
    const box = typeEls.points.getBoundingClientRect();
    closeTypePick();
    openStrip({ kind: 'plus', target: p.ref, title: scene.portTitle(p.ref) });
    drawProject();
    openQuick(p.ref, new DOMRect(now.x - 12, now.y - 12, 24, 24), undefined, { x: box.left, bottom: box.bottom });
  }
  typeEls.types.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-type-offer]');
    if (b) chooseTypeOffer(Number(b.dataset.typeOffer));
  });
  typeEls.types.addEventListener('pointerover', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-type-offer]');
    const o = b ? typePick?.offers[Number(b.dataset.typeOffer)] : undefined;
    // Maus drüber: erste Maschine dieses Typs als Ghost an der Stelle
    if (o && scene) scene.previewAt(o.by ? null : o.target, o.by ? undefined : sourceOf(o.members[0]));
  });
  typeEls.types.addEventListener('pointerleave', () => scene?.previewAt(null));
  typeEls.points.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-type-point]');
    if (b) choosePoint(Number(b.dataset.typePoint));
  });
  typeEls.points.addEventListener('pointerover', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-type-point]');
    const p = b ? typePick?.points[Number(b.dataset.typePoint)] : undefined;
    // Maus drüber: den Punkt im 3D hervorheben
    if (p && scene) scene.setActivePlus(p.ref);
  });
  typeEls.points.addEventListener('pointerleave', () => scene?.setActivePlus(strip?.kind === 'plus' ? strip.target : null));
  const onTypeDown = (e: PointerEvent) => {
    // im 3D drehen/schieben lässt die Fenster offen (sie wandern mit) – Klick ins Leere wählt ab und schließt sie dann
    const t = e.target as Node;
    if (typePick && !typeEls.points.contains(t) && !typeEls.types.contains(t) && !host.contains(t)) closeTypePick();
  };
  const onTypeKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && typePick) { e.stopImmediatePropagation(); closeTypePick(); } };
  document.addEventListener('pointerdown', onTypeDown, true);
  document.addEventListener('keydown', onTypeKey, true);

  // ---------- Kartenleiste ----------
  /**
   * Leiste umschalten. null = zurück zur normalen Auswahl (Hinzufügen) – die Leiste bleibt offen (0.065),
   * nur eingeklappt ist sie weg; ein ausdrückliches Öffnen (⊕, Tauschen) klappt sie wieder aus.
   */
  function openStrip(s: Strip | null) {
    if (s) setCollapsed(false);
    if (!s && !collapsed) s = { kind: 'add', cat: null };
    strip = s;
    closeQuick();
    closePortMenu();
    scene?.setHint(null);
    query = '';
    typeFilter = null;
    catFilter = s?.kind === 'add' ? s.cat : null;
    $<HTMLInputElement>('[data-search]').value = '';
    scene?.setActivePlus(s?.kind === 'plus' ? s.target : null);
    drawCards();
  }
  function setCollapsed(on: boolean) {
    collapsed = on;
    try { localStorage.setItem(STRIP_KEY, on ? '1' : '0'); } catch { /* egal */ }
  }

  /** Kann das Asset überhaupt irgendwo andocken? (automatische, eigene oder Solid-Edge-Punkte) */
  const hasPorts = (a: Asset) => !a.noAutoPorts || !!a.ports?.length || !!a.model?.frames?.some((f) => isDockFrame(f.name));

  const previews = new Map<string, Promise<string>>();
  function previewOf(a: Asset): Promise<string> | null {
    const p = a.model?.previewPath;
    if (!p) return null;
    if (!previews.has(p)) previews.set(p, fileUrl(p).catch(() => ''));
    return previews.get(p)!;
  }

  /** Regelwerk: Maschine des Elements `uid` */
  const assetOfItem = (uid: string) => {
    const it = project?.items.find((x) => x.uid === uid);
    return it ? maps().byId.get(it.assetId) : undefined;
  };
  const relate = (uid: string, port: Port, assetId: string) => {
    const a = assetOfItem(uid), b = leadOf(maps().byId.get(assetId));
    if (!a || !b) return null;
    const r = relationAt(a, port, b);
    // 0.392: Typ-Abstand (Vorne → YE) am Punkt Vorne bzw. YE – außer eine Regel/ein Name nennt genau diesen Punkt
    const t = typeRelation(a, port, b, catalog?.typeGaps);
    return r && (r.byName || r.at === port.name) ? r : t ?? r;
  };
  /**
   * 0.232: Nutzung über alle Anlagen (welche Maschine hing wie oft an welchem Punkt) – aus der ohnehin geladenen
   * Anlagen-Liste, die offene Anlage zählt mit ihrem aktuellen Stand. Neu gezählt nur, wenn sich etwas geändert hat.
   */
  let useMemo: { others: Project[]; project: Project | null; u: PortUsage } | null = null;
  const portUsage = (): PortUsage => {
    if (useMemo && useMemo.others === others && useMemo.project === project) return useMemo.u;
    const list = project ? [project, ...others.filter((o) => o.id !== project!.id)] : others;
    useMemo = { others, project, u: countPortUsage(list) };
    return useMemo.u;
  };
  const useOf = (uid: string, port: Port, assetId: string) => useScore(portUsage(), assetOfItem(uid)?.id, port.name, assetId);

  /** 0.057: Knöpfe je Maschinenart (nur Arten, die in der aktuellen Auswahl vorkommen) */
  function drawTypes(list: Asset[]) {
    const el = $('[data-types]');
    if (!catalog) { el.hidden = true; return; }
    const count = new Map<string, number>();
    for (const a of list) if (a.type) count.set(a.type, (count.get(a.type) ?? 0) + 1);
    if (typeFilter && !count.has(typeFilter)) typeFilter = null;
    const catOrder = new Map(catalog.categories.map((c, i) => [c.code, i]));
    const names = new Map<string, { name: string; cat: string }>();
    for (const t of catalog.types) if (!names.has(t.code)) names.set(t.code, { name: t.name, cat: t.category });
    const codes = [...count.keys()].sort((a, b) => (catOrder.get(names.get(a)?.cat ?? '') ?? 99) - (catOrder.get(names.get(b)?.cat ?? '') ?? 99)
      || (catalog!.types.findIndex((t) => t.code === a) - catalog!.types.findIndex((t) => t.code === b)));
    el.hidden = codes.length < 2 && !typeFilter;
    if (el.hidden) return;
    const chip = (code: string | null, label: string, n: number) => {
      const on = typeFilter === code;
      const c = code ? catColor(names.get(code)?.cat) : 'var(--accent)';
      return `<button type="button" class="type-chip${on ? ' on' : ''}" data-type="${esc(code ?? '')}" aria-pressed="${on}"
        title="${esc(code ? `${label} (${n} Maschinen)` : `Alle Maschinenarten (${n} Maschinen)`)}" aria-label="${esc(code ? label : 'Alle Maschinenarten')}">
        <b style="--c:${c}">${esc(code ?? 'Alle Kategorien')}</b><i>${n}</i></button>`;
    };
    el.innerHTML = codes.map((c) => chip(c, names.get(c)?.name ?? c, count.get(c)!)).join('');
  }
  $('[data-types]').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-type]');
    if (!b) return;
    const code = b.dataset.type || null;
    typeFilter = typeFilter === code ? null : code;
    drawCards();
    cardsEl.scrollLeft = 0;
  });

  /** 0.060: Schalter Werkzeugwechselseite (nur, wenn es im Katalog Maschinen mit Seite gibt) */
  function drawWws() {
    const el = $('[data-wws]');
    el.hidden = !catalog?.assets.some((a) => a.wwSeite);
    el.querySelectorAll<HTMLButtonElement>('[data-wws-v]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.wwsV === wws)));
  }
  $('[data-wws]').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-wws-v]');
    if (!b) return;
    const v = b.dataset.wwsV;
    wws = v === 'WWR' || v === 'WWL' ? v : '';
    drawCards();
  });

  /** 0.060: Kategorien als Kürzel-Knöpfe in der Filterzeile (Name beim Darüberfahren) */
  function drawCats(list: Asset[]) {
    const el = $('[data-cats]');
    if (!catalog) return;
    const count = new Map<string, number>();
    for (const a of list) count.set(a.category, (count.get(a.category) ?? 0) + 1);
    if (catFilter && !count.has(catFilter) && strip?.kind !== 'add') catFilter = null;
    const cats = catalog.categories.filter((c) => count.has(c.code) || c.code === catFilter);
    const chip = (code: string | null, name: string, n: number) => {
      const on = catFilter === code;
      const c = code ? catColor(code) : 'var(--accent)';
      return `<button type="button" class="type-chip cat${code ? ' colored' : ''}${on ? ' on' : ''}" data-cat-f="${esc(code ?? '')}" aria-pressed="${on}"
        title="${esc(`${name} (${n} Maschinen)`)}" aria-label="${esc(name)}"><b style="--c:${c}">${esc(code ?? 'Alle')}</b></button>`;
    };
    el.innerHTML = chip(null, 'Alle Kategorien', list.length) + cats.map((c) => chip(c.code, c.name, count.get(c.code) ?? 0)).join('');
  }
  $('[data-cats]').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cat-f]');
    if (!b) return;
    const code = b.dataset.catF || null;
    catFilter = catFilter === code ? null : code;
    typeFilter = null;
    if (strip?.kind === 'add') strip.cat = catFilter;
    drawCards();
    cardsEl.scrollLeft = 0;
  });

  /**
   * 0.207: Ist eine Maschine aktiv, stehen vorne in der Leiste alle Assets, die an ihre freien Anschlusspunkte passen –
   * gruppiert je Punkt. Gleiche Logik wie die Suche am ⊕: gibt es Namens-Treffer, zählen nur diese, sonst die laut
   * Regelwerk erlaubten. Punkte, an die nichts passt, fehlen. Gruppen mit Namens-Treffern zuerst.
   */
  let sugTargets: PortRef[] = [];
  /** 0.212: Knopf „⊕ Passend“ – geht bei jeder neu angeklickten Maschine wieder an */
  let sugOn = true;
  /** 0.214/0.215: aufgeklappte Gruppen (uid|Punkt) – Standard zu, gilt bis eine andere Maschine angeklickt wird */
  const sugOpen = new Set<string>();
  $('[data-sug-toggle]').addEventListener('click', () => {
    sugOn = !sugOn;
    if (!sugOn) scene?.previewAt(null);
    drawCards();
    cardsEl.scrollLeft = 0;
    toast(sugOn ? 'Nur passende Assets je Anschlusspunkt' : 'Alle Assets');
  });
  let sugRetry: ReturnType<typeof setTimeout> | null = null;
  type SugGroup = { target: PortRef; title: string; byName: boolean; list: { a: Asset; r: NonNullable<ReturnType<typeof relate>> }[] };
  function suggestGroups(list: Asset[]): SugGroup[] {
    if (sugRetry) { clearTimeout(sugRetry); sugRetry = null; }
    if (!scene || !catalog || !selected || !project?.items.some((x) => x.uid === selected)) return [];
    const points = scene.openPoints(selected);
    // Maschine lädt noch: gleich nochmal versuchen
    if (!points) { sugRetry = setTimeout(() => { sugRetry = null; drawCards(); }, 300); return []; }
    const catOrder = new Map(catalog.categories.map((c, i) => [c.code, i]));
    const fine = (r: { byName?: string }) => r.byName?.replace(/\s+/g, '').length ?? 0;
    const cand = list.filter(hasPorts).filter((a) => !wws || !a.wwSeite || a.wwSeite === wws);
    const out: (SugGroup & { k: number })[] = [];
    points.forEach((t, k) => {
      const p = scene!.portOf(t);
      if (!p) return;
      const rows = cand.map((a) => ({ a, r: relate(t.uid, p, a.id) })).filter((x): x is SugGroup['list'][number] => !!x.r);
      const byName = rows.filter((x) => x.r.byName);
      const pool = byName.length ? byName : rows;
      if (!pool.length) return;
      const use = new Map(pool.map((x) => [x.a.id, useOf(t.uid, p, x.a.id)]));
      pool.sort((x, y) => Number(!x.r.preferred) - Number(!y.r.preferred) || fine(y.r) - fine(x.r) || byUse(use.get(x.a.id)!, use.get(y.a.id)!)
        || (catOrder.get(x.a.category) ?? 99) - (catOrder.get(y.a.category) ?? 99) || collator.compare(x.a.name, y.a.name) || x.a.id.localeCompare(y.a.id));
      out.push({ target: t, title: scene!.portTitle(t), byName: byName.length > 0, list: pool, k });
    });
    out.sort((x, y) => Number(!x.byName) - Number(!y.byName) || x.k - y.k);
    return out;
  }
  let cardsSel: string | null = null;
  let lastSugKey = '';

  function drawCards() {
    // 0.207: andere Maschine aktiv → Leiste wieder von vorne (dort stehen ihre Vorschläge)
    if (cardsSel !== selected) { cardsEl.scrollLeft = 0; sugOn = true; sugOpen.clear(); }
    cardsSel = selected;
    // 0.128 Lesemodus: keine Maschinen-Auswahl
    stripEl.hidden = !strip || readOnly;
    plant.classList.toggle('strip-open', !!strip && !readOnly);
    $('[data-strip-mini]').hidden = !!strip || readOnly;
    if (!strip || !catalog || readOnly) return;
    const { byId } = maps();
    let list = offered(); // 0.236: inaktive gar nicht anbieten; 0.251: mit Maschinengruppen
    if (strip.kind === 'swap') list = list.filter((a) => !maps().groups.has(a.id)); // tauschen nur gegen Einzelmaschinen
    // 0.251: Gruppe tauschen – nur Gruppen (außer der eigenen); passend = passt zu Vorgänger UND Nachfolger
    const swapRun = strip.kind === 'swapGroup' ? strip.run : null;
    const swapFit = new Map<string, boolean>();
    if (swapRun) {
      const own = project ? runItems(project.items, swapRun)[0]?.groupRun?.group : undefined;
      list = list.filter((a) => { const g = maps().groups.get(a.id); return !!g && g.group.id !== own; });
      for (const a of list) swapFit.set(a.id, groupFitsRun(swapRun, maps().groups.get(a.id)!));
    }
    if (strip.kind === 'plus') list = list.filter(hasPorts);
    if (query) list = list.filter((a) => [kennung(a), a.id].some((x) => x.toLowerCase().includes(query)));
    drawCats(list);
    if (catFilter) list = list.filter((a) => a.category === catFilter);
    drawTypes(list);
    if (typeFilter) list = list.filter((a) => a.type === typeFilter);
    const sugg = strip.kind === 'add' && sugOn ? suggestGroups(list) : [];
    // 0.212: passt etwas an die aktive Maschine, zeigt die Leiste NUR diese – alles andere erst über Kategorie, Suche oder „⊕ Passend“ aus
    const sugOnly = sugg.length > 0 && !query && !catFilter && !typeFilter;
    if (sugOnly) list = [];
    const sugBtn = $('[data-sug-toggle]');
    sugBtn.hidden = strip.kind !== 'add';
    $('[data-sug-hint]').hidden = sugBtn.hidden;
    sugBtn.classList.toggle('on', sugOn);
    sugBtn.setAttribute('aria-pressed', String(sugOn));
    // Regelwerk: beim ⊕ die erlaubten hervorheben (oder nur diese zeigen)
    const rel = new Map<string, ReturnType<typeof relate>>();
    const plusPort = strip.kind === 'plus' ? scene?.portOf(strip.target) ?? null : null;
    if (strip.kind === 'plus' && plusPort) for (const a of list) rel.set(a.id, relate(strip.target.uid, plusPort, a.id));
    const allowedCount = [...rel.values()].filter(Boolean).length;
    const nameCount = [...rel.values()].filter((r) => r?.byName).length;
    const catOrder = new Map(catalog.categories.map((c, i) => [c.code, i]));
    list.sort((a, b) => Number(!rel.get(a.id)) - Number(!rel.get(b.id)) || Number(!rel.get(a.id)?.byName) - Number(!rel.get(b.id)?.byName) || (catOrder.get(a.category) ?? 99) - (catOrder.get(b.category) ?? 99) || collator.compare(a.name, b.name) || (a.wwSeite ?? '').localeCompare(b.wwSeite ?? '') || a.id.localeCompare(b.id));
    // Hinzufügen: Maschinen, die per Name an einen freien Punkt der Anlage passen, zeigen wohin (antippen setzt dort an)
    // mehrere gleich gute Punkte (z. B. zwei „VZO“): ▾ öffnet die Auswahl (0.045)
    const goes = new Map<string, { title: string; count: number; assetId: string }>();
    if (strip.kind === 'add' && scene && project?.items.length) for (const a of list) {
      const c = goCandidates(a.id);
      if (c.length) goes.set(a.id, { title: scene.portTitle(c[0]), count: addTargets(a.id).all.length, assetId: a.id });
    }
    // 0.060: alle „passt“-Prüfungen gleich gekennzeichnet – grünes Häkchen, alle anderen ausgegraut (aber wählbar)
    // 1) Punkt/Regelwerk: gibt es Namens-Treffer (z. B. „VZO“), zählen nur diese, sonst die laut Regelwerk erlaubten
    const byPoint: ((id: string) => boolean) | null = swapRun ? (id) => !!swapFit.get(id) : strip.kind === 'plus'
      ? (nameCount > 0 ? (id) => !!rel.get(id)?.byName : allowedCount > 0 ? (id) => !!rel.get(id) : null)
      : goes.size ? (id) => goes.has(id) : null;
    // 2) Werkzeugwechselseite: Maschinen ohne Seite passen immer
    const byWws = wws ? (a: Asset) => !a.wwSeite || a.wwSeite === wws : null;
    const fits = (a: Asset) => (!byPoint || byPoint(a.id)) && (!byWws || byWws(a));
    const checking = !!byPoint || !!byWws;
    const fitCount = checking ? list.filter(fits).length : 0;
    const only = checking && (strip.kind === 'swapGroup' ? (strip.only ?? true) && fitCount > 0 : strip.kind === 'plus' ? strip.only ?? onlyAllowed : onlyAllowed);
    const onlyEl = $('[data-only]');
    onlyEl.hidden = !checking || sugOnly;
    onlyEl.querySelector('span')!.textContent = `nur passende (${fitCount})`;
    $<HTMLInputElement>('[data-only-input]').checked = only;
    if (only) list = list.filter(fits);
    list.sort((a, b) => Number(!fits(a)) - Number(!fits(b)));
    const top = (a: Asset) => checking && fits(a);
    const topCount = list.filter(top).length;
    const dim = checking;
    const key = [...rel.values()].find((r) => r?.byName && !r.reverse)?.byName;
    const title = strip.kind === 'plus' ? `Passt an ${strip.title}${key && only ? ` · nur „${key}“` : ''}`
      : strip.kind === 'swap' ? `${strip.label} tauschen gegen …`
      : strip.kind === 'swapGroup' ? `Maschinengruppe „${strip.label}“ tauschen gegen …`
      : catFilter ? `Hinzufügen · ${catalog.categories.find((c) => c.code === catFilter)?.name ?? catFilter}` : 'Hinzufügen';
    const hint = strip.kind === 'plus' ? 'Antippen setzt dort an · oder in die Anlage ziehen'
      : strip.kind === 'swap' ? 'Antippen tauscht, die Lage bleibt'
      : strip.kind === 'swapGroup' ? (fitCount ? 'Grün = passt zu Vorgänger und Nachfolger · Antippen tauscht die ganze Gruppe, die Maschinen dahinter rücken nach'
        : 'Laut Regelwerk/Punkt-Namen passt keine Gruppe sicher – alle gezeigt · Antippen tauscht, die Maschinen dahinter rücken nach')
      : sugOnly ? `Nur, was an ${sugg[0].title.split(' · ')[0]} passt – antippen setzt am Punkt an`
      : sugg.length ? `Zuerst, was an ${sugg[0].title.split(' · ')[0]} passt – antippen setzt am Punkt an · Ziehen setzt an einen Anschlusspunkt`
      : 'Antippen hängt hinten an · Ziehen setzt an einen Anschlusspunkt';
    $('[data-strip-title]').textContent = title;
    $('[data-strip-hint]').textContent = hint;
    // 0.207: Vorschläge für die aktive Maschine – je freiem Anschlusspunkt eine Gruppe, danach die Leiste wie bisher
    sugTargets = sugg.map((g) => g.target);
    const sugHtml = sugg.map((g, gi) => {
      const [who, ...rest] = g.title.split(' · ');
      // 0.214: bei mehreren Anschlusspunkten ist jede Gruppe einzeln ein-/ausklappbar (Kopf antippen)
      const key = `${g.target.uid}|${g.target.port}`;
      const foldable = sugg.length > 1, folded = foldable && !sugOpen.has(key);
      const n = `${g.list.length} ${g.list.length === 1 ? 'passt' : 'passen'}`;
      const inner = `<span class="small">an ${esc(who)}</span><strong>${esc(rest.join(' · ') || g.title)}</strong><span class="small">${n}</span>`;
      const head = foldable
        ? `<button type="button" class="sug-head fold${folded ? ' folded' : ''}" data-sug-fold="${esc(key)}" aria-expanded="${!folded}"
            title="${esc(`Passt an ${g.title} – antippen ${folded ? 'klappt auf' : 'klappt zu'}`)}">${inner}<b class="sug-fold-ico" aria-hidden="true">${folded ? '▸' : '◂'}</b></button>`
        : `<div class="sug-head" aria-hidden="true" title="${esc(`Passt an ${g.title}`)}">${inner}</div>`;
      return head + (folded ? '' : g.list.map(({ a, r }) => `<button type="button" class="pcard ok sug" data-card="${esc(a.id)}" data-sug="${gi}"
          title="${esc(`${kenn(a)}\nAntippen setzt an ${g.title}${a.description?.trim() ? `\n${a.description.trim()}` : ''}`)}">
          <span class="pcard-ok" title="passt" aria-label="passt">✓</span>
          <span class="pcard-tag">→ ${esc(rest.join(' · ') || g.title)}</span>
          <span class="pcard-thumb" style="--c:${catColor(a.category)}"><i></i></span>
          <strong class="one-line">${esc(displayName(a))}</strong>
          ${a.description?.trim() ? `<span class="pcard-info small one-line">${esc(a.description.trim())}</span>` : ''}
          <span class="muted small one-line">${esc(r.byName ? `passt per Name „${r.byName}“${r.reverse ? ' · rückwärts' : ''}` : `erlaubt${r.reverse ? ' · rückwärts' : ''}`)}</span>
          <span class="small price">${formatEuro(itemPrice(a, {}, byId, ngoSetOf(a)))}</span>
        </button>`).join(''));
    }).join('') + (sugOnly ? `<p class="muted small sug-more">Andere Assets: Kategorie oben wählen, suchen oder „⊕ Passend“ ausschalten.</p>`
      : sugg.length ? `<div class="strip-sep" aria-hidden="true"><span>alle</span></div>` : '');
    cardsEl.innerHTML = sugHtml + list.map((a, i) => {
      const r = rel.get(a.id);
      const ok = top(a);
      const cls = ok ? ' ok' : dim ? ' dim' : '';
      const sep = dim && i === topCount && i > 0
        ? `<div class="strip-sep" aria-hidden="true"><span>weitere</span></div>` : '';
      const info = r?.byName ? `passt per Name „${r.byName}“${r.reverse ? ' · rückwärts' : ''}`
        : r ? `Abstand ${r.gap.toLocaleString('de-DE')} mm${r.reverse ? ' · rückwärts' : ''}` : maps().groups.has(a.id) ? `Maschinengruppe · ${maps().groups.get(a.id)!.group.items.length} Maschinen` : kennung(a);
      // 0.062: Info aus dem Admin immer zeigen (falls vorhanden), abgeschnitten – ganz beim Darüberfahren
      const desc = a.description?.trim() ?? '';
      return `${sep}
      <button type="button" class="pcard${cls}" style="--cc:${catColor(a.category)}" data-card="${esc(a.id)}" title="${esc(kenn(a) + (desc ? `\n${desc}` : ''))}">
        ${ok ? '<span class="pcard-ok" title="passt" aria-label="passt">✓</span>' : ''}
        ${r ? `<span class="pcard-tag">${r.byName ? esc(r.byName) : 'erlaubt'}</span>` : goTag(goes.get(a.id))}
        <span class="pcard-thumb" style="--c:${catColor(a.category)}"><i></i></span>
        <strong class="one-line">${esc(displayName(a))}</strong>
        ${desc ? `<span class="pcard-info small one-line">${esc(desc)}</span>` : ''}
        <span class="muted small one-line">${esc(info)}</span>
        <span class="small price">${formatEuro(itemPrice(a, {}, byId, ngoSetOf(a)))}</span>
      </button>`;
    }).join('') || `<p class="muted strip-empty">${!catalog.assets.length ? 'Der Katalog ist noch leer. Assets legst du im Admin-Bereich an.'
      : !catalog.assets.some(isActive) ? 'Alle Assets sind im Admin-Katalog inaktiv geschaltet.'
      : only && !query ? 'Hier passt nichts. Schalter „nur passende“ ausschalten, um alle zu sehen.' : sugg.length ? '' : 'Nichts gefunden.'}</p>`;
    drawWws();
    cardsEl.querySelectorAll<HTMLElement>('[data-card]').forEach((el) => {
      const a = byId.get(el.dataset.card!);
      const p = a && previewOf(a);
      if (p) void p.then((url) => { if (url) el.querySelector('.pcard-thumb')!.innerHTML = `<img src="${esc(url)}" alt="" draggable="false" />`; });
    });
  }

  const sourceOf = (a: Asset): NewSource => {
    const g = maps().groups.get(a.id);
    if (g) {
      // 0.251: Gruppe – ein Objekt mit allen Maschinen, Punkte der ersten Maschine
      const parts = groupParts(g, maps().byId);
      return { id: a.id, key: `${a.id}|${g.group.updatedAt}`, label: a.name, asset: g.lead,
        build: async () => (await import('@/render3d/asset-object')).buildGroupObject(parts) };
    }
    return plainSource(a);
  };
  const plainSource = (a: Asset): NewSource => ({
    id: a.id,
    key: `${a.id}|${a.updatedAt}`,
    label: a.kurz?.trim() || a.type || a.id,
    asset: a,
    build: async () => (await import('@/render3d/asset-object')).buildAssetObject(a),
  });

  // 0.207: Maus über einem Vorschlag → grüner Ghost an seinem Punkt
  cardsEl.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse' || press?.dragged) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-sug]');
    const t = el ? sugTargets[Number(el.dataset.sug)] : undefined;
    const a = el ? maps().byId.get(el.dataset.card!) : undefined;
    if (t && a) scene?.previewAt(t, sourceOf(a));
  });
  cardsEl.addEventListener('pointerout', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-sug]');
    if (el && !el.contains(e.relatedTarget as Node) && !quick) scene?.previewAt(null);
  });

  // Karten: antippen = ansetzen, ziehen = in die Anlage ziehen
  let press: { id: string; x: number; y: number; pointer: number; type: string; dragged: boolean } | null = null;
  cardsEl.addEventListener('pointerdown', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-card]');
    if (!el || e.button !== 0 || (e.target as HTMLElement).closest('[data-pick-port]')) return;
    press = { id: el.dataset.card!, x: e.clientX, y: e.clientY, pointer: e.pointerId, type: e.pointerType, dragged: false };
  });
  cardsEl.addEventListener('pointermove', (e) => {
    if (!press || press.dragged || e.pointerId !== press.pointer || strip?.kind === 'swap' || strip?.kind === 'swapGroup') return;
    const dx = e.clientX - press.x, dy = e.clientY - press.y;
    if (Math.hypot(dx, dy) < 10) return;
    // mit dem Finger: waagerecht blättert die Leiste, nach oben ziehen holt die Maschine heraus
    if (press.type !== 'mouse' && Math.abs(dx) > Math.abs(dy)) { press = null; return; }
    const a = maps().byId.get(press.id);
    if (!a || !scene) return;
    press.dragged = true;
    plant.classList.add('dragging');
    try { (e.target as HTMLElement).releasePointerCapture?.(e.pointerId); } catch { /* egal */ }
    scene.dragNew(sourceOf(a), e);
    const done = () => { plant.classList.remove('dragging'); document.removeEventListener('pointerup', done); document.removeEventListener('pointercancel', done); };
    document.addEventListener('pointerup', done);
    document.addEventListener('pointercancel', done);
  });
  cardsEl.addEventListener('click', (e) => {
    const fold = (e.target as HTMLElement).closest<HTMLElement>('[data-sug-fold]');
    if (fold) {
      const k = fold.dataset.sugFold!;
      if (sugOpen.has(k)) sugOpen.delete(k); else sugOpen.add(k);
      const x = cardsEl.scrollLeft;
      drawCards();
      cardsEl.scrollLeft = x;
      return;
    }
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-card]');
    const wasDrag = press?.dragged;
    press = null;
    if (!el || wasDrag) return;
    const a = maps().byId.get(el.dataset.card!);
    // 0.207: Vorschlag → genau an diesem Punkt ansetzen
    const sug = el.dataset.sug !== undefined ? sugTargets[Number(el.dataset.sug)] : undefined;
    if (a && sug) { scene?.previewAt(null); void pickCard(a, el.getBoundingClientRect(), sug); return; }
    // mehrere passende Punkte: die Liste klappt am Symbol ▾ (bzw. an der Karte) von selbst auf
    const anchor = (el.querySelector<HTMLElement>('[data-pick-port]') ?? el).getBoundingClientRect();
    if (a) void pickCard(a, anchor);
  });

  /**
   * Karte angetippt. Gibt es mehrere gleich gute Punkte (z. B. zwei „VZO“ in der Anlage oder zwei eigene „VZO“
   * an der neuen Maschine), klappt automatisch die Liste auf – der angetippte Eintrag wird genommen (0.050).
   */
  async function pickCard(a: Asset, anchor: DOMRect, force?: PortRef) {
    if (!project || !strip) return;
    if (strip.kind === 'swapGroup') {
      const g = maps().groups.get(a.id), run = strip.run;
      openStrip(null);
      if (g) await replaceGroup(run, g);
      return;
    }
    if (strip.kind === 'swap') {
      const uid = strip.uid;
      openStrip(null);
      updateItem(uid, { assetId: a.id, selections: {}, ngo: undefined, gen: undefined, process: undefined, ...ngoCopy(a), ...genCopy(a) });
      toast(`Getauscht gegen ${displayName(a)}`);
      autoOptions(uid, a);
      return;
    }
    let place: ProjectItem['place'];
    let link: SceneLink | undefined;
    const wasPlus = strip.kind === 'plus';
    const src = sourceOf(a);
    /** false = Auswahl abgebrochen */
    const at = async (t: PortRef): Promise<boolean> => {
      const opts = await scene!.ownOptions(t, src);
      let own: number | undefined;
      // 0.392: Typ-Abstand – der eigene Punkt steht fest (YE bzw. rückwärts Vorne), keine Auswahl
      const tp0 = scene!.portOf(t);
      const typeRel = tp0 ? relate(t.uid, tp0, a.id) : null;
      if (typeRel?.byType) { /* bester Punkt = der aus der Regel */ }
      else if (opts.length > 1) {
        // 0.122/0.123: genau ein passender Punkt (Regel/Name) → ohne Nachfrage; Gleichstand oder kein Treffer → Auswahl
        const tp = scene!.portOf(t), host = assetOfItem(t.uid);
        const rel = tp ? relate(t.uid, tp, a.id) : null;
        const hits = host ? ownMatches(host, rel, opts.map((o) => o.port.name)) : [];
        if (hits.length === 1) own = opts[hits[0]].own;
        else {
          const tie = hits.length > 1;
          // Favoriten oben: bei Gleichstand die gleich guten, sonst der Einfügepunkt YE
          const favs = tie ? hits : opts.map((o, k) => (o.port.source === 'ins' || o.port.name === INSERT_NAME ? k : -1)).filter((k) => k >= 0).slice(0, 1);
          const order = [...favs, ...opts.map((_, k) => k).filter((k) => !favs.includes(k))];
          const base = favs.length ? opts[favs[0]].turn : 0;
          const i = await chooseFrom(anchor,
            tie ? `${hits.length} Punkte von ${displayName(a)} passen gleich gut – welcher?` : `Kein Punkt passt per Name – mit welchem Punkt von ${displayName(a)} ansetzen?`,
            order.map((k) => {
              const o = opts[k], fav = favs.includes(k);
              return { cls: o.port.source, name: o.port.name, info: portInfoText(o.port) || undefined, fav, dim: !fav,
                sub: `${o.port.source === 'ins' ? 'Einfügepunkt' : 'eigener Punkt'} · baut ${dirWord(o.port)}`, turn: turnWord(o.turn, base) };
            }));
          if (i === null) return false;
          own = opts[order[i]].own;
        }
      }
      place = (await scene!.attachPlace(t, src, own)) ?? undefined;
      const p = scene!.portOf(t);
      if (place && p) link = { parent: t.uid, parentPort: p.name };
      return true;
    };
    if (strip.kind === 'plus' && scene) {
      if (!(await at(strip.target))) return;
    } else if (force && scene) {
      // 0.207: Vorschlag der aktiven Maschine – der Punkt steht schon fest
      if (!(await at(force))) return;
      if (place) toast(`Angesetzt an ${scene.portTitle(force)}`);
    } else if (scene) {
      // Regelwerk: bevorzugter freier Anschlusspunkt (zuerst am gewählten Element)
      // auch automatisch per Name: Maschine „VZO …“ kommt an den freien Punkt „VZO“
      const { head, all } = addTargets(a.id);
      let t: PortRef | null = head[0] ?? null;
      // 0.053: Liste, sobald es mehr als einen freien Punkt gibt – egal wie sie heißen
      if (all.length > 1) {
        // ohne passenden Punkt bleibt „hinten anhängen“ wie bisher als erster Eintrag
        const auto = !t;
        const choices = targetChoices(all).map((ch, k) => ({ ...ch, num: String(k + 1), sub: k < head.length ? `${ch.sub} · passt` : ch.sub }));
        const i = await chooseFrom(anchor, `${displayName(a)} ansetzen an …`,
          auto ? [{ cls: 'auto', num: '↓', name: 'Hinten anhängen', sub: 'automatisch in Förderrichtung (wie bisher)' }, ...choices] : choices, all);
        if (i === null) return;
        t = auto ? (i === 0 ? null : all[i - 1]) : all[i];
      }
      if (t) {
        if (!(await at(t))) return;
        if (place) toast(`Angesetzt an ${scene.portTitle(t)}`);
      }
    }
    if (!project || !strip) return;
    const from = wasPlus ? (strip as { target: PortRef }).target : null;
    const first = !project.items.length;
    const uid = maps().groups.has(a.id) ? await addGroup(maps().groups.get(a.id)!, place, link) : addItem(a, place, link);
    // 0.058: nach dem Ansetzen am ⊕ bleibt die Leiste offen und springt zum nächsten freien Punkt der neuen Maschine
    // 0.061: ebenso nach der ersten Maschine (⊕ am Nullpunkt)
    if (wasPlus || first) {
      openStrip(null);
      if (uid) void continueAt(uid, from);
    }
  }

  /** Weiterbauen: sobald die neue Maschine im Bild steht, deren nächsten freien Punkt öffnen */
  async function continueAt(uid: string, from: PortRef | null) {
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (!scene || (strip && strip.kind !== 'add') || disposed || selected !== uid) return; // inzwischen etwas anderes gemacht
      const t = scene.nextPoint(uid, from);
      if (t) {
        openStrip({ kind: 'plus', target: t, title: scene.portTitle(t) });
        drawProject();
        return;
      }
    }
  }

  /**
   * 0.306 Anlagen-Vorschlag: neue Anlage aus einer Vorlage mit anderen Linienwerten (z. B. Max Holz 5200 → 6400).
   * Warten, bis alles mit den alten Werten steht, dann alle PA als „wird neu gerechnet“ markieren und die alten Werte löschen –
   * der Neuaufbau mit den neuen Werten schiebt die Nachfolger nach (wie beim Ändern in den Verkaufs-Infos).
   */
  let relining = false;
  /** 0.400 (Basti): Katalog-Stand neuer Positionen (und älterer Anlagen) einfrieren – die Linie ändert sich nicht von selbst */
  function freezeMissing(): boolean {
    if (!project || !rawCatalog || project.groupDraft) return false;
    const p = withFrozen(project, rawCatalog.assets, rawCatalog.parts);
    if (p === project) return false;
    persist(p, { history: false, quiet: true });
    return true;
  }

  /** 0.400 (Basti): neue Version einer Anlage – einmal die aktuellen Katalogpreise ziehen */
  function repriceOnce(): boolean {
    if (!project?.reprice || !rawCatalog) return false;
    const { reprice: _r, ...rest } = refreshPrices(project, rawCatalog.assets, rawCatalog);
    persist(rest as Project, { history: false, quiet: true });
    drawCards();
    toast('Neue Version: aktuelle Katalogpreise übernommen', 'ok');
    return true;
  }

  /** 0.400: Katalog-Updates dieser Anlage (Asset im Admin geändert, hier noch der alte Stand) */
  const updates = () => (project && rawCatalog && !project.groupDraft ? outdatedAssets(project, rawCatalog.assets, rawCatalog.parts) : []);

  /** 0.400 (Basti): neuen Katalog-Stand aktiv übernehmen – alle Positionen dieses Assets, Nachfolger rücken nach */
  function adoptUpdates(ids: string[]) {
    if (!project || !rawCatalog || !ids.length) return;
    if (readOnly) { readOnlyHint(); return; }
    const set = new Set(ids);
    for (const x of project.items) if (set.has(x.assetId)) scene?.resizing(x.uid);
    persist(adoptCurrent(project, ids, rawCatalog.assets, rawCatalog.parts));
    drawCards();
    toast(ids.length === 1 ? 'Neuer Katalog-Stand übernommen' : `${ids.length} neue Katalog-Stände übernommen`, 'ok');
  }

  /** 0.467: Änderungen je Update mit „geprüft“-Stand; Updates mit noch ungeprüften Änderungen zuerst */
  const updInfo = (only?: string) => {
    if (!project) return [];
    const p = project;
    return updates().filter((u) => !only || u.id === only)
      .map((u) => ({ u, changes: catalogChanges(p, u, rawCatalog?.parts) }))
      .map((x) => ({ ...x, fresh: x.changes.some((c) => !c.reviewed) }))
      .sort((a, b) => Number(b.fresh) - Number(a.fresh));
  };

  /** 0.467 (Basti): angesehen, aber bewusst nicht übernommen – merkt sich genau diese Änderungen */
  function reviewUpdates(ids: string[]) {
    if (!project || !ids.length) return;
    if (readOnly) { readOnlyHint(); return; }
    const set = new Set(ids);
    persist(markReviewed(project, updInfo().filter((x) => set.has(x.u.id)).map((x) => ({ id: x.u.id, changes: x.changes }))), { history: false, quiet: true });
    drawProject();
    toast(ids.length === 1 ? 'Als geprüft markiert' : `${ids.length} Updates als geprüft markiert`, 'ok');
  }

  function openUpdates(only?: string) {
    const list = updInfo(only);
    if (!project || !list.length) { toast('Alle Maschinen sind auf dem aktuellen Katalog-Stand.'); return; }
    const { byId } = maps();
    const labels = itemLabels(project.items, byId, catalog ?? undefined);
    const row = ({ u, changes, fresh }: (typeof list)[number]) => {
      const tags = project!.items.filter((x) => x.assetId === u.id).map((x) => labels.get(x.uid) ?? '').filter(Boolean);
      const chips = (changes.length ? changes : [{ label: 'Kleinigkeiten', sig: '', reviewed: true }])
        .map((c) => `<span class="upd-chip ${c.reviewed ? 'seen' : 'new'}">${c.reviewed ? '✓ geprüft' : '● neu'}: ${esc(c.label)}</span>`).join(' ');
      const price = u.frozen.price !== u.current.price
        ? `<br /><span class="muted small">Preis: ${formatEuro(u.frozen.price || 0)} → ${formatEuro(u.current.price || 0)}</span>` : '';
      return `<li class="upd-row${fresh ? ' fresh' : ' seen'}"><div class="grow"><b>${esc(kennung(u.current))}</b> <span class="muted small">${esc(u.current.name)}</span>
          <br /><span class="small">${tags.length ? `${tags.length}× in der Linie: ${esc(tags.join(', '))}` : 'nur als Bestandteil'}</span>
          <br /><span class="upd-chips">${chips}</span>${price}</div>
        <div class="upd-btns"><button type="button" class="btn small primary" data-adopt="${esc(u.id)}">Übernehmen</button>${fresh ? `<button type="button" class="btn small" data-review="${esc(u.id)}" title="Angesehen, bleibt beim alten Stand – wird erst wieder hervorgehoben, wenn sich im Katalog noch etwas ändert">✓ Geprüft</button>` : ''}</div></li>`;
    };
    const fresh = list.filter((x) => x.fresh);
    const dlg = openDialog({
      title: list.length === 1 ? 'Katalog-Update' : `${list.length} Katalog-Updates`,
      body: `<p class="small">Diese Maschinen wurden im Katalog geändert. Die Linie behält den alten Stand, bis du ihn hier übernimmst.
          Beim Übernehmen bekommen <b>alle</b> Positionen dieser Maschine den neuen Stand (Modell, Anschlusspunkte, Preis …), die Maschinen dahinter rücken nach.
          Mit <b>✓ Geprüft</b> bleibt der alte Stand, du musst aber nicht nochmal nachsehen – nur <b>neue</b> Änderungen werden wieder hervorgehoben.</p>
        ${fresh.length > 1 ? '<p><button type="button" class="btn small" data-review-all>✓ Alle neuen als geprüft markieren</button></p>' : ''}
        <ul class="upd-list">${list.map(row).join('')}</ul>`,
      submitLabel: list.length > 1 ? 'Alle übernehmen' : undefined,
      closeLabel: 'Schließen',
      onSubmit: list.length > 1 ? () => adoptUpdates(list.map((x) => x.u.id)) : undefined,
    });
    dlg.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const b = t.closest<HTMLElement>('[data-adopt]');
      const r = t.closest<HTMLElement>('[data-review]');
      if (b) adoptUpdates([b.dataset.adopt!]);
      else if (r) reviewUpdates([r.dataset.review!]);
      else if (t.closest('[data-review-all]')) reviewUpdates(fresh.map((x) => x.u.id));
      else return;
      dlg.close();
      dlg.remove();
    });
  }

  async function applyReline() {
    if (relining || !project?.reline) return;
    relining = true;
    try {
      const uids = project.items.filter((x) => x.place).map((x) => x.uid);
      for (const u of uids) if (!(await whenBuilt(u))) break;
      if (disposed || !project?.reline || readOnly) return;
      for (const x of project.items) if (x.gen) scene?.resizing(x.uid);
      const { reline: _r, ...rest } = project;
      persist(rest as Project, { history: false, quiet: true });
      toast('Werte der neuen Anlage übernommen – Maschinen mit Vorkonfiguration neu gerechnet');
    } finally { relining = false; }
  }

  /** 0.255: Abstand vom Vorgänger (Nullpunkt → Nullpunkt in Förderrichtung) bei Vorkonfigurationen merken; true = gespeichert */
  /**
   * 0.311 (Basti): Anlagen von vor 0.309 haben die erste Maschine noch auf „Oberkante Sägeboden“ stehen. Steht sie genau dort,
   * rückt die ganze Linie einmal auf Unterkante Stahlträger (Oberkante Sägeboden − Höhe Stahlträger − Höhe Sägeboden).
   */
  function fixFloorBase(): boolean {
    if (!project || !catalog || project.groupDraft || !project.line?.z) return false;
    const root = chainRoot();
    const oks = sawFloorZ(project.line);
    const base = machineBaseZ(project.line, catalog.lineFields);
    if (!root || root.place.z !== oks || base === oks) return false;
    const dz = base - oks;
    persist({ ...project, items: project.items.map((x) => (x.place ? { ...x, place: { ...x.place, z: x.place.z + dz } } : x)) }, { history: false });
    toast(`Linie auf Unterkante Stahlträger gesetzt: erste Maschine jetzt Z ${base.toLocaleString('de-DE')} (Oberkante Sägeboden ${oks.toLocaleString('de-DE')} − Stahlträger − Sägeboden)`, 'ok');
    return true;
  }

  function syncPrevDist(): boolean {
    if (!project) return false;
    const byUid = new Map(project.items.map((x) => [x.uid, x]));
    let changed = false;
    const items = project.items.map((x) => {
      if (!x.gen?.preset || !x.place) return x;
      const par = x.parent ? byUid.get(x.parent) : undefined;
      const d = par?.place ? prevDistance(par.place, x.place) : undefined;
      if (d === x.gen.prevDist || (d !== undefined && x.gen.prevDist !== undefined && Math.abs(d - x.gen.prevDist) < 0.5)) return x;
      changed = true;
      scene?.resizing(x.uid);
      const { prevDist: _old, ...gen } = x.gen;
      return { ...x, gen: d === undefined ? gen : { ...gen, prevDist: d } };
    });
    if (changed) persist({ ...project, items }, { history: false, quiet: true });
    return changed;
  }

  /**
   * 0.257: Kopie der PA in einer Position (ItemGen) ohne Vorkonfigurationen – z. B. vor 0.255 angelegt oder aus einer
   * Maschinengruppe – bekommt die Vorkonfigurationen der Maschine aus dem Katalog (nur diese, Maße/Elemente bleiben).
   */
  function withCatalogPresets(it: ProjectItem, a: Asset): ProjectItem {
    const presets = a.gen?.pa?.presets;
    if (!it.gen?.cfg.pa || it.gen.cfg.pa.presets?.length || !presets?.length) return it;
    return { ...it, gen: { ...it.gen, cfg: { ...it.gen.cfg, pa: { ...it.gen.cfg.pa, presets: structuredClone(presets) } } } };
  }

  /**
   * 0.256: Vorkonfiguration („automatisch nach ZD/ZD1“) auch für Maschinen aus einer Maschinengruppe.
   * Nur für die neuen Positionen `uids`, die noch keine gewählt haben (eine in der Gruppe gespeicherte bleibt).
   */
  function autoPresets(all: ProjectItem[], uids: string[]): ProjectItem[] {
    const { byId } = maps();
    const want = new Set(uids);
    const labels = itemLabels(all, byId);
    const byUid = new Map(all.map((x) => [x.uid, x]));
    const hits: string[] = [];
    const out = all.map((it) => {
      if (!want.has(it.uid) || it.gen?.preset) return it;
      const a = byId.get(it.assetId);
      const gen = a ? (withCatalogPresets(it, a).gen ?? snapshotGen(a)) : it.gen;
      const par = it.parent ? byUid.get(it.parent) : undefined;
      const pa = par && byId.get(par.assetId);
      const pre = gen?.cfg.pa?.presets?.length && pa ? presetAfter(gen.cfg.pa, kurzPrefix(pa), labels.get(par!.uid)) : undefined;
      if (!gen || !pre) return it;
      hits.push(`${labels.get(it.uid) ?? ''}: ${pre.name}`);
      return { ...it, gen: { ...gen, preset: pre.id } };
    });
    if (hits.length) toast(`Vorkonfiguration gewählt – ${hits.join(' · ')}`);
    return out;
  }

  /** Neue Position; Vorgänger = das Element, an dem sie eingerastet ist, sonst die letzte Position */
  function addItem(a: Asset, place?: ProjectItem['place'], link?: SceneLink): string | null {
    if (!project) return null;
    const last = project.items[project.items.length - 1]?.uid ?? null;
    // Bereich: wie die Maschine, an der sie hängt (sonst wie die letzte)
    const area = areaOf(project.items, project.areas ?? []).get(link?.parent ?? last ?? '');
    // 0.072: erstes Element steht auf der Höhe aus den Verkaufs-Infos
    // 0.309 (Basti): mit dem Nullpunkt auf Unterkante Stahlträger = Oberkante Sägeboden − Höhe Sägeboden − Höhe Stahlträger
    if (!project.items.length && project.line?.z) place = { ...(place ?? { x: 0, y: 0, z: 0, rot: 0 }), z: machineBaseZ(project.line, catalog?.lineFields) };
    const item: ProjectItem = { uid: newId('pos'), assetId: a.id, selections: {}, ...ngoCopy(a), ...genCopy(a), ...(place ? { place } : {}),
      parent: link?.parent ?? last, ...(link ? { parentPort: link.parentPort } : {}), ...(area ? { area } : {}) };
    // 0.255: passt eine Vorkonfiguration zum Vorgänger (z. B. „nach ZD“), wird sie gleich gewählt
    const prevIt = project.items.find((x) => x.uid === item.parent);
    const prevA = prevIt && maps().byId.get(prevIt.assetId);
    const pre = item.gen && prevA ? presetAfter(item.gen.cfg.pa, kurzPrefix(prevA), itemLabels(project.items, maps().byId).get(prevIt!.uid)) : undefined;
    if (item.gen && pre) { item.gen = { ...item.gen, preset: pre.id }; toast(`Vorkonfiguration „${pre.name}“ gewählt (passt zu ${itemLabels(project.items, maps().byId).get(prevIt!.uid) ?? kurzPrefix(prevA)}) – ändern unter ⚙ Einstellungen.`); }
    selected = item.uid;
    persist({ ...project, items: [...project.items, item] });
    scene?.select(item.uid);
    autoOptions(item.uid, a);
    return item.uid;
  }

  /**
   * 0.251: Maschinengruppe einfügen – die erste Maschine sitzt mit ihrem Einfügepunkt am Punkt, die übrigen kommen
   * starr mit. Danach sind es ganz normale Einzelmaschinen. Ergebnis = uid der letzten (dort wird weitergebaut).
   */
  async function addGroup(g: GroupOffer, place?: ProjectItem['place'], link?: SceneLink): Promise<string | null> {
    if (!project) return null;
    const last = project.items[project.items.length - 1]?.uid ?? null;
    if (!place && last && scene) {
      // „hinten anhängen“: am nächsten freien Punkt der letzten Maschine
      const t = scene.nextPoint(last, null);
      const p = t ? scene.portOf(t) : null;
      if (t && p) { place = (await scene.attachPlace(t, sourceOf(g.asset))) ?? undefined; if (place) link = { parent: t.uid, parentPort: p.name }; }
    }
    if (!project) return null;
    if (!place) {
      if (project.items.length) { toast('Kein freier Anschlusspunkt gefunden – Gruppe an ein ⊕ ziehen.', 'err'); return null; }
      place = { x: 0, y: 0, z: project.line?.z ? machineBaseZ(project.line, catalog?.lineFields) : g.leadItem.place?.z ?? 0, rot: 0 };
    }
    const area = areaOf(project.items, project.areas ?? []).get(link?.parent ?? last ?? '');
    const items = placeGroupItems(g.group, place, () => newId('pos'), link ?? null, last,
      { ...(area ? { area } : {}), groupRun: { run: newId('run'), group: g.group.id, name: g.group.name } });
    if (!items.length) return null;
    const end = items[items.length - 1].uid;
    selected = end;
    persist({ ...project, items: autoPresets([...project.items, ...items], items.map((x) => x.uid)) });
    scene?.select(end);
    toast(`Maschinengruppe „${g.group.name}“ eingefügt: ${items.length} Maschinen`);
    return end;
  }

  /** 0.251: Punkt eines Elements per Name (z. B. „Vorne“); null = Element noch nicht im 3D bzw. Punkt fehlt */
  function portRefByName(uid: string, name: string | undefined): PortRef | null {
    if (!scene || !name) return null;
    for (let i = 0; i < 500; i++) {
      const p = scene.portOf({ uid, port: i });
      if (!p) return null;
      if (p.name === name) return { uid, port: i };
    }
    return null;
  }
  /** 0.251: passt die Gruppe an die Stelle des Einfügens `run` – erste Maschine zum Vorgänger, letzte zu den Nachfolgern? */
  function groupFitsRun(run: string, g: GroupOffer): boolean {
    if (!project) return false;
    const nb = runNeighbours(project.items, run);
    if (!nb) return false;
    const { byId } = maps();
    if (nb.pred) {
      const t = portRefByName(nb.pred, nb.first.parentPort), p = t && scene?.portOf(t);
      if (!p || !relate(nb.pred, p, g.lead.id)) return false;
    }
    const lastNew = byId.get(g.group.items[g.group.items.length - 1].assetId);
    for (const s of nb.succ) {
      const t = portRefByName(nb.last.uid, s.parentPort), p = t && scene?.portOf(t), sa = byId.get(s.assetId);
      if (!p || !lastNew || !sa || !relationAt(lastNew, p, sa)) return false;
    }
    return true;
  }
  /** Quelle für das 3D einer vorhandenen Position (mit ihren Maßen) */
  const itemSource = (it: ProjectItem, a: Asset): NewSource => ({
    id: a.id, key: `${a.id}|${a.updatedAt}|${it.uid}`, label: a.kurz?.trim() || a.type || a.id, asset: a,
    build: async () => (await import('@/render3d/asset-object')).buildAssetObject(a, it),
  });
  /** wartet, bis das Element im 3D steht (Punkte bekannt) */
  async function whenBuilt(uid: string): Promise<boolean> {
    for (let i = 0; i < 60; i++) {
      if (disposed || !scene) return false;
      if (scene.portOf({ uid, port: 0 })) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  }

  /** 0.251: Menü am Werkzeug „Gruppe“ bzw. ▣ in der Positionsliste */
  // ---------- 0.273 (Basti): Elemente gläsern (durchsichtig), z. B. ganzer Schutzzaun ----------
  function setGlassFor(pick: ((it: ProjectItem) => boolean) | null, on: boolean, fencePick?: (f: Fence) => boolean) {
    if (!project) return;
    const items = setGlass(project.items, pick, on);
    // 0.291 (Basti): Zäune, die in einem Bereich stehen, schalten mit dem Bereich bzw. der Linie mit
    const fs = project.fences?.map((f) => (fencePick?.(f) && !!f.glass !== on ? (on ? { ...f, glass: true } : (({ glass: _g, ...r }) => r)(f)) : f));
    const fencesChanged = !!fs && fs.some((f, i) => f !== project!.fences![i]);
    if (items.every((x, i) => x === project!.items[i]) && !fencesChanged) return;
    persist({ ...project, items, ...(fencesChanged ? { fences: fs } : {}) }, { history: false });
  }
  /** 0.291: Zaun ist in einen (noch vorhandenen) Bereich einsortiert */
  const fenceArea = (f: Fence): string | null => (f.area && groups().some((g) => g.area.id === f.area) ? f.area : null);
  const assetById = (id: string) => maps().byId.get(id);
  /**
   * 0.274 (Basti): auch ganze Bereiche (`area:<id>`) und eingefügte Maschinengruppen (`run:<id>`) gläsern;
   * sonst Kategorie/Maschinenart (siehe domain/glass.ts)
   */
  function glassKind(key: string, on: boolean) {
    // 0.291 (Basti): alle Zäune ohne Bereich (Knopf an der Überschrift „Sicherheitszaun“)
    if (key === 'fence:free') { setGlassFor(() => false, on, (f) => !fenceArea(f)); return; }
    const uids = glassSetUids(key);
    const fp = key.startsWith('area:') ? (f: Fence) => fenceArea(f) === key.slice(5) : undefined;
    setGlassFor(uids ? (it) => uids.has(it.uid) : (it) => inKind(assetById(it.assetId), key), on, fp);
  }
  function glassSetUids(key: string): Set<string> | null {
    if (key.startsWith('area:')) return new Set(groups().find((g) => g.area.id === key.slice(5))?.uids ?? []);
    if (key.startsWith('run:')) return new Set(project ? runItems(project.items, key.slice(4)).map((x) => x.uid) : []);
    return null;
  }
  /** Bereiche und Maschinengruppen der Anlage mit Zählern (für Menü und 👁) */
  function glassSets(): { areas: { key: string; name: string; count: number; glass: number }[]; runs: { key: string; name: string; count: number; glass: number }[] } {
    if (!project) return { areas: [], runs: [] };
    const byUid = new Map(project.items.map((x) => [x.uid, x]));
    const count = (key: string, name: string, uids: string[]) => ({ key, name, count: uids.length, glass: uids.filter((u) => byUid.get(u)?.glass).length });
    const areas = groups().map((g) => count(`area:${g.area.id}`, g.title, g.uids));
    const runs = new Map<string, { name: string; uids: string[] }>();
    for (const it of project.items) if (it.groupRun) {
      const r = runs.get(it.groupRun.run) ?? { name: it.groupRun.name, uids: [] };
      r.uids.push(it.uid);
      runs.set(it.groupRun.run, r);
    }
    return { areas, runs: [...runs].map(([run, r]) => count(`run:${run}`, r.name, r.uids)) };
  }
  const glassList = () => (project && catalog ? glassGroups(project.items, assetById, catalog.categories, catalog.types) : []);
  /** Menü am Werkzeug „◇ Gläsern“: dieses Element, alle dieser Maschinenart, alle der Kategorie, alles wieder normal */
  function glassMenu(uid: string, anchor: DOMRect) {
    const it = project?.items.find((x) => x.uid === uid);
    const a = it && assetById(it.assetId);
    if (!project || !it || !a) return;
    const label = itemLabels(project.items, maps().byId, catalog ?? undefined).get(uid) ?? '';
    const g = glassList().find((x) => x.key === catKey(a.category));
    const t = g?.types.find((x) => x.key === typeKey(a.category, a.type));
    const kindBtn = (k: { key: string; name: string; count: number; glass: number }, what: string) => {
      const all = k.glass === k.count;
      return `<button type="button" class="pop-item" data-action="glass-kind" data-kind="${esc(k.key)}" data-on="${all ? '0' : '1'}">${all ? '◆' : '◇'} ${all ? 'Wieder normal:' : 'Gläsern:'} alle ${what} „${esc(k.name)}“ (${k.count})</button>`;
    };
    const any = project.items.filter((x) => x.glass).length;
    openPop(`
      <div class="pop-title">Gläsern – durchsichtig im 3D (auch in der Animation)</div>
      <button type="button" class="pop-item" data-action="glass-one" data-uid="${esc(uid)}">${it.glass ? '◆ Wieder normal' : '◇ Gläsern'}: nur ${esc(label || displayName(a))}</button>
      ${t && t.count > 1 ? kindBtn(t, 'der Art') : ''}
      ${g && g.count > (t?.count ?? 0) ? kindBtn(g, 'der Kategorie') : ''}
      ${(() => {
        const sets = glassSets();
        const area = areaOf(project.items, project.areas ?? []).get(uid);
        const ar = area ? sets.areas.find((x) => x.key === `area:${area}`) : undefined;
        const run = it.groupRun ? sets.runs.find((x) => x.key === `run:${it.groupRun!.run}`) : undefined;
        return (ar && ar.count > 1 ? kindBtn(ar, 'im Bereich') : '') + (run && run.count > 1 ? kindBtn(run, 'der Maschinengruppe') : '');
      })()}
      ${any ? `<hr /><button type="button" class="pop-item" data-action="glass-none">Alles wieder normal (${any} gläsern)</button>` : ''}
      <div class="pop-note muted small">Alle Arten auf einmal: 👁 Anzeige → „Gläsern“</div>`, anchor);
  }
  /** Abschnitt „Gläsern“ im 👁-Menü: je Kategorie und Maschinenart ein Haken */
  function drawGlassBox() {
    const box = viewPop.querySelector<HTMLElement>('[data-glass-box]');
    if (!box) return;
    const gs = glassList();
    if (!gs.length) { box.innerHTML = '<span class="note">Noch keine Elemente in der Anlage.</span>'; return; }
    const check = (k: { key: string; name: string; count: number; glass: number }, sub: boolean) =>
      `<label class="${sub ? 'glass-sub' : ''}"><input type="checkbox" data-glass-kind="${esc(k.key)}"${k.glass === k.count ? ' checked' : ''}${k.glass && k.glass < k.count ? ' data-glass-mixed' : ''}${readOnly ? ' disabled' : ''} />${esc(k.name)} <span class="muted">(${k.glass ? `${k.glass}/` : ''}${k.count})</span></label>`;
    const any = project?.items.filter((x) => x.glass).length ?? 0;
    const sets = glassSets();
    box.innerHTML = gs.map((g) => check(g, false) + (g.types.length > 1 ? g.types.map((t) => check(t, true)).join('') : '')).join('')
      + (sets.areas.length ? `<span class="glass-h">Bereiche</span>${sets.areas.map((x) => check(x, false)).join('')}` : '')
      + (sets.runs.length ? `<span class="glass-h">Maschinengruppen</span>${sets.runs.map((x) => check(x, false)).join('')}` : '')
      + `<span class="note">Haken = durchsichtig im 3D, z. B. alle Schutzzäune. Einzelne Elemente: Element antippen → ⋯ → ◇ Gläsern. Wird in der Anlage gespeichert.</span>`
      + (any ? `<button type="button" class="btn small" data-action="glass-none">Alles wieder normal (${any})</button>` : '');
    box.querySelectorAll<HTMLInputElement>('[data-glass-mixed]').forEach((c) => { c.indeterminate = true; });
  }

  function groupMenu(uid: string, anchor: DOMRect) {
    const it = project?.items.find((x) => x.uid === uid);
    const gr = it?.groupRun;
    if (!project || !gr) return;
    const n = runItems(project.items, gr.run).length;
    openPop(`
      <div class="pop-title">Maschinengruppe „${esc(gr.name)}“ · ${n} ${n === 1 ? 'Maschine' : 'Maschinen'}</div>
      <button type="button" class="pop-item" data-action="group-swap" data-run="${esc(gr.run)}">⇄ Ganze Gruppe tauschen …</button>
      <button type="button" class="pop-item" data-action="group-select" data-run="${esc(gr.run)}">☰ In der Liste markieren</button>
      <button type="button" class="pop-item danger" data-action="group-delete" data-run="${esc(gr.run)}">🗑 Ganze Gruppe löschen</button>
      <hr />
      <button type="button" class="pop-item" data-action="group-forget" data-run="${esc(gr.run)}" title="Die Maschinen bleiben stehen, gehören aber nicht mehr zusammen">Gruppe auflösen</button>`, anchor);
  }
  /**
   * Rundlauf (Basti 01.12.2026), Schritt A: „Schleife schließen“ am letzten Element des Rückwegs.
   * Offen → Liste, an welchem Element der Stamm wieder reinkommt. Geschlossen → Rückweg mit Förderart/Tempo, Ziel ändern, öffnen.
   */
  function loopMenu(uid: string, anchor: DOMRect) {
    if (!project) return;
    const { byId } = maps();
    const labels = itemLabels(project.items, byId, catalog ?? undefined);
    const nums = positionNumbers(project.items, (x) => byId.has(x.assetId));
    const byUid = new Map(project.items.map((x) => [x.uid, x]));
    const name = (u: string) => {
      const x = byUid.get(u), a = x ? byId.get(x.assetId) : undefined;
      return `${nums.get(u)?.pos ?? ''} ${labels.get(u) ?? ''} ${a ? displayName(a) : ''}`.replace(/\s+/g, ' ').trim();
    };
    const it = byUid.get(uid);
    const loop = loops(project.items).find((l) => l.closer === uid);
    const roHint = readOnly ? '<div class="pop-note muted small">Nur lesen – ändern geht erst nach dem Übernehmen.</div>' : '';
    if (loop && !loopPickAll) {
      const rows = loop.members.map((m) => {
        const x = byUid.get(m)!, a = byId.get(x.assetId);
        const cv = itemConveyor(x, a);
        const own = x.conveyor ?? {};
        return `<div class="loop-row">
          <span class="loop-name">${esc(name(m))}</span>
          <select data-conv-uid="${esc(m)}" data-conv-k="mode" title="Förderart (leer = wie im Katalog${a?.conveyor?.mode ? `: ${a.conveyor.mode === 'quer' ? 'quer' : 'längs'}` : ''})"${readOnly ? ' disabled' : ''}>
            <option value="">${a?.conveyor?.mode ? `Katalog (${a.conveyor.mode === 'quer' ? 'quer' : 'längs'})` : '– Förderart –'}</option>
            ${CONVEY_MODES.map((c) => `<option value="${c.id}"${own.mode === c.id ? ' selected' : ''} title="${esc(c.hint)}">${c.label}</option>`).join('')}
          </select>
          <label class="loop-speed" title="Tempo in m/min (leer = ${a?.conveyor?.speed ? `Katalog ${a.conveyor.speed}` : 'Vorschub der Linie'})"><input type="text" inputmode="decimal" data-conv-uid="${esc(m)}" data-conv-k="speed" value="${own.speed ?? ''}" placeholder="${cv.speed ?? 'Linie'}"${readOnly ? ' disabled' : ''} /> m/min</label>
        </div>`;
      }).join('');
      openPop(`
        <div class="pop-title">↺ Kreis (Rundlauf)</div>
        <div class="pop-note small">Raus bei <b>${esc(name(loop.branch!))}</b> · rein bei <b>${esc(name(loop.target))}</b></div>
        <div class="pop-note muted small">Rückweg (${loop.members.length}) – Förderart und Tempo gelten nur in dieser Anlage:</div>
        <div class="loop-rows">${rows}</div>
        ${roHint}
        <hr />
        <button type="button" class="pop-item" data-action="loop-from-pick" data-uid="${esc(uid)}"${readOnly ? ' disabled' : ''}>↺ Anderes Element zum Rausgehen wählen …</button>
        <button type="button" class="pop-item" data-action="loop-pick" data-uid="${esc(uid)}"${readOnly ? ' disabled' : ''}>↺ Anderes Element zum Reinkommen wählen …</button>
        <button type="button" class="pop-item danger" data-action="loop-open" data-uid="${esc(uid)}"${readOnly ? ' disabled' : ''}>✕ Schleife öffnen</button>`, anchor);
      return;
    }
    loopPickAll = false;
    const pickFrom = loopFromAll;
    loopFromAll = false;
    const { branch } = loopPath(project.items, uid, undefined, it?.loopFrom);
    if (!branch || pickFrom) {
      // Basti 02.12.: kein Abzweig erkannt (oder neu wählen) – Element wählen, an dem der Stamm rausgeht
      const ups = loopAncestors(project.items, uid).filter((u) => byId.has(byUid.get(u)?.assetId ?? ''));
      openPop(ups.length ? `
        <div class="pop-title">↺ Schleife schließen – wo geht der Stamm raus?</div>
        <div class="pop-note muted small">Wähle das Element der Linie, an dem der Rückweg anfängt. Alles zwischen dort und hier ist der Rückweg. Oben steht das nächste.</div>
        ${roHint}
        <div class="loop-cands">${ups.map((u) => `<button type="button" class="pop-item${branch === u ? ' on' : ''}" data-action="loop-from" data-uid="${esc(uid)}" data-from="${esc(u)}"${readOnly ? ' disabled' : ''}>${esc(name(u))}${branch === u ? ' ✓' : ''}</button>`).join('')}</div>` : `
        <div class="pop-title">↺ Schleife schließen</div>
        <div class="pop-note small">Dieses Element hängt an keinem anderen Element. Bitte den Rückweg zuerst an einem ⊕ der Linie ansetzen, dann hier die Schleife schließen.</div>`, anchor);
      return;
    }
    const here = it?.place;
    const dist = (u: string) => { const p = byUid.get(u)?.place; return here && p ? Math.hypot(p.x - here.x, p.y - here.y) : 1e12; };
    const cands = loopTargets(project.items, uid, it?.loopFrom).filter((u) => byId.has(byUid.get(u)?.assetId ?? '')).sort((a, b) => dist(a) - dist(b));
    openPop(`
      <div class="pop-title">↺ Schleife schließen – wo kommt der Stamm wieder rein?</div>
      <div class="pop-note muted small">Raus geht er bei <b>${esc(name(branch))}</b> <button type="button" class="loop-link" data-action="loop-from-pick" data-uid="${esc(uid)}">ändern</button>. Am nächsten liegt das oberste Element.</div>
      ${roHint}
      <div class="loop-cands">${cands.map((u, i) => `<button type="button" class="pop-item${loop?.target === u ? ' on' : ''}" data-action="loop-set" data-uid="${esc(uid)}" data-target="${esc(u)}"${readOnly ? ' disabled' : ''}>${esc(name(u))}${i === 0 ? ' <span class="muted small">· am nächsten</span>' : ''}${loop?.target === u ? ' ✓' : ''}</button>`).join('')}</div>`, anchor);
  }
  /** Rundlauf: geschlossene Schleifen im 3D als grüne gestrichelte Verbindung (wartet, bis die Modelle stehen) */
  /** Rundlauf (Basti 02.12.2026): Fahrweg zeichnen – solange an, hängt Antippen eines Elements es an den Weg statt es zu wählen */
  let routeTap: ((uid: string) => void) | null = null;
  let routeSeq = 0;
  async function drawRoute(steps: RouteStep[] | null) {
    const sc = scene;
    if (!sc) return;
    const seq = ++routeSeq;
    if (!steps?.length) { sc.setRouteLayer(null); return; }
    const [{ routeObject }] = await Promise.all([import('@/render3d/route-object'), sc.whenBuilt()]);
    if (seq !== routeSeq || scene !== sc) return;
    const boxes = sc.itemBoxes();
    // über der Mitte jedes Elements; jeder weitere Durchgang etwas höher und versetzt
    const pts = steps.flatMap((st, i) => {
      const b = boxes.get(st.uid);
      if (!b) return [];
      const o = (st.pass - 1) * 180; // auch seitlich versetzt, damit man im Grundriss beide Durchgänge sieht
      const at: [number, number, number] = [(b.min[0] + b.max[0]) / 2 + o, (b.min[1] + b.max[1]) / 2 + o, b.max[2] + 250 + o];
      return [{ at, color: passColor(st.pass), tap: st.tap, jump: st.jump, first: i === 0 }];
    });
    sc.setRouteLayer(routeObject(pts));
  }
  let loopSeq = 0;
  let loopKey = '';
  async function drawLoops() {
    const sc = scene, p = project;
    if (!sc || !p) return;
    const ls = loops(p.items.filter((x) => !x.off));
    const show = p.sim?.loopArrows !== false;
    const key = (show ? '' : 'aus|') + ls.map((l) => `${l.closer}>${l.target}`).join(',') + '|' + p.items.map((x) => x.place ? `${x.place.x},${x.place.y},${x.place.z},${x.place.rot}` : '').join(';');
    if (key === loopKey) return;
    loopKey = key;
    const seq = ++loopSeq;
    if (!ls.length || !show) { sc.setLoopLayer(null); return; }
    const [{ loopObject }] = await Promise.all([import('@/render3d/loop-object'), sc.whenBuilt()]);
    if (seq !== loopSeq || scene !== sc) return;
    const fi = new Map(sc.flowItems().map((f) => [f.uid, f]));
    const links = ls.flatMap((l) => {
      const c = fi.get(l.closer), t = fi.get(l.target);
      if (!c || !t) return [];
      const to = refPoint(t.ports, t.place);
      const from = anchorPoint(c.ports, c.place, undefined, to)?.wp.pos ?? refPoint(c.ports, c.place);
      return [{ from, to }];
    });
    sc.setLoopLayer(loopObject(links));
    // Modelle noch nicht alle in der Szene (erstes Öffnen) – gleich nochmal versuchen
    if (links.length < ls.length) { loopKey = ''; setTimeout(() => { if (seq === loopSeq) void drawLoops(); }, 800); }
  }
  /** „Anderes Element wählen“ zeigt beim nächsten Öffnen die Liste statt des Kreises */
  let loopPickAll = false;
  /** „Anderes Element zum Rausgehen“ zeigt beim nächsten Öffnen die Liste der Vorgänger */
  let loopFromAll = false;
  /** Förderart/Tempo im Kreis-Fenster geändert */
  function setConveyor(uid: string, k: 'mode' | 'speed', raw: string) {
    const it = project?.items.find((x) => x.uid === uid);
    if (!it || readOnly) return;
    const next = cleanConveyor({ ...it.conveyor, [k]: k === 'mode' ? asConveyMode(raw) : readSpeed(raw) });
    updateItem(uid, { conveyor: next });
  }

  /** 0.251: ganze Gruppe löschen – was dahinter hängt, bleibt stehen (Lücke) */
  function deleteGroup(run: string) {
    if (!project) return;
    const nb = runNeighbours(project.items, run);
    if (!nb) return;
    const name = nb.first.groupRun?.name ?? '';
    const n = runItems(project.items, run).length;
    selected = nb.pred ?? nb.succ[0]?.uid ?? null;
    if (strip && strip.kind !== 'add') openStrip(null);
    persist({ ...project, items: removeRun(project.items, run) });
    scene?.select(selected);
    toast(`Maschinengruppe „${name}“ gelöscht (${n} Maschinen) – Rückgängig mit Strg+Z`);
  }
  /**
   * 0.251: ganze Gruppe tauschen – die neue sitzt am selben Punkt des Vorgängers, die Maschinen dahinter
   * rücken an die letzte Maschine der neuen Gruppe nach (größer oder kleiner).
   */
  async function replaceGroup(run: string, g: GroupOffer) {
    if (!project || !scene) return;
    const nb = runNeighbours(project.items, run);
    if (!nb) return;
    let place = nb.first.place;
    let link: SceneLink | null = null;
    if (nb.pred) {
      const t = portRefByName(nb.pred, nb.first.parentPort);
      const pl = t ? await scene.attachPlace(t, sourceOf(g.asset)) : null;
      if (pl && t) { place = pl; link = { parent: nb.pred, parentPort: scene.portOf(t)!.name }; }
    }
    if (!project || !place) { toast('Die Gruppe konnte nicht getauscht werden (Lage unbekannt).', 'err'); return; }
    const fresh = placeGroupItems(g.group, place, () => newId('pos'), link, nb.pred,
      { ...(nb.first.area ? { area: nb.first.area } : {}), groupRun: { run: newId('run'), group: g.group.id, name: g.group.name } });
    const end = fresh[fresh.length - 1].uid;
    selected = end;
    persist({ ...project, items: autoPresets(replaceRun(project.items, run, fresh), fresh.map((x) => x.uid)) });
    scene.select(end);
    toast(`Getauscht gegen Maschinengruppe „${g.group.name}“`);
    // Maschinen dahinter an die letzte Maschine der neuen Gruppe ansetzen, ihre Nachfolger kommen starr mit
    if (!nb.succ.length || !(await whenBuilt(end))) return;
    const moves: SceneMove[] = [];
    let first: SceneLink | undefined;
    for (const s0 of nb.succ) {
      const s = project?.items.find((x) => x.uid === s0.uid);
      const sa = s && maps().byId.get(s.assetId);
      if (!s || !sa || !s.place || !scene) continue;
      const t = portRefByName(end, s.parentPort) ?? scene.nextPoint(end, null);
      const pl = t ? await scene.attachPlace(t, itemSource(s, sa)) : null;
      if (!pl || !t || !project) continue;
      const parents = chainParents(project.items);
      moves.push({ uid: s.uid, place: pl });
      for (const u of followers(s.uid, parents)) {
        const f = project.items.find((x) => x.uid === u);
        if (f?.place) moves.push({ uid: u, place: carry(s.place, pl, f.place) });
      }
      const pn = scene.portOf(t)?.name;
      if (!first && pn) first = { parent: end, parentPort: pn };
    }
    if (moves.length) applyMoves(moves, first);
  }

  /** 0.095: hat die neu platzierte (oder getauschte) Maschine Optionen, geht das Optionen-Fenster gleich auf (abschaltbar im 👁-Menü) */
  function autoOptions(uid: string, a: Asset) {
    // 0.165: auch bei GO (Schalter ja/nein einer PA), eigener Haken im 👁-Menü
    const g = genOf(a);
    const hasGo = !!g && !!familyOf(g.cfg)?.params.some((p) => p.kind === 'number' && p.toggle && g.cfg.params?.[p.key]?.editable !== false && p.editable !== false);
    if (!((ngoAuto && a.ngoIds.length) || (goAuto && hasGo))) return;
    // kurz warten, damit Szene und Liste zuerst die neue Position zeigen
    setTimeout(() => { if (project?.items.some((x) => x.uid === uid) && !document.querySelector('dialog[open]')) openSettings(uid); }, 50);
  }

  // ---------- Positionen ----------
  let areasClosed = new Set<string>();
  try { areasClosed = new Set(JSON.parse(localStorage.getItem(AREAS_CLOSED_KEY) ?? '[]') as string[]); } catch { /* egal */ }
  const areaState = (): AreaState => ({ items: project?.items ?? [], areas: project?.areas ?? [] });
  const setAreas = (st: AreaState) => { if (project) persist({ ...project, items: st.items, areas: st.areas }); };
  const groups = (): AreaGroup[] => (project ? areaGroups(project.items, project.areas ?? []) : []);

  function drawProject() {
    syncCatalog();
    // 0.335: eigene Farben dieser Anlage stehen in jeder Farbauswahl (Bereiche, Zeichnung, Hintergründe …)
    if (project) setProjectColors(project.areaColors ?? [], readOnly ? null : (c) => {
      if (!project || (project.areaColors ?? []).includes(c)) return;
      persist({ ...project, areaColors: [...(project.areaColors ?? []), c] });
    });
    // 0.253: Min/Max Holz und Geschwindigkeit der Anlage gelten in allen Formeln (Maschinengruppen-Raum: Testwerte)
    // 0.306: aus einer Vorlage übernommen – erst mit den Linienwerten der Vorlage aufbauen, dann neu rechnen (Nachfolger rücken nach)
    const reline = project && !project.groupDraft && !readOnly ? project.reline : undefined;
    setLineVars(project && !project.groupDraft ? (reline ?? project.line ?? {}) : null);
    if (reline) void applyReline();
    // 0.255: „Abstand Vorgänger“ der Positionen mit Vorkonfiguration nachführen (rechnet neu, Nachfolger rücken nach)
    if (project && !readOnly && fixFloorBase()) return;
    if (project && !readOnly && repriceOnce()) return;
    if (project && !readOnly && freezeMissing()) return;
    if (project && !readOnly && syncPrevDist()) return;
    void ensureAnimation();
    // 0.322 (Basti): Animation/Schnittbilder folgen dem gespeicherten Stand (anderes Fenster, Server nach Offline-Speicher)
    animBar?.syncStored();
    if (wantDrawing) setTimeout(maybeOpenDrawing, 0);
    backdrops.sync(project?.backdrops);
    clouds.sync(project?.clouds);
    clouds.check();
    fences.sync(project?.fences);
    hall.sync();
    imports.sync();
    walk.sync();
    sub.sync();
    mirror.sync();
    void drawLoops();
    if (!project || !catalog) return;
    // 0.207: andere Maschine aktiv oder Anlage geändert → Vorschläge in der Leiste neu
    const sugKey = `${selected}|${project.items.map((x) => `${x.uid}:${x.parentPort ?? ''}`).join(',')}`;
    if (strip?.kind === 'add' && (selected !== cardsSel || sugKey !== lastSugKey)) { lastSugKey = sugKey; drawCards(); }
    const { byId } = maps();
    const labels = itemLabels(project.items, byId, catalog ?? undefined);
    const nums = positionNumbers(project.items, (it) => byId.has(it.assetId));
    const parents = chainParents(project.items);
    const twins = twinStates(project.items);
    const tSets = activeTwinSets(project.twins, project.items);
    // 0.302: Statusleiste
    const selIt = selected ? project.items.find((x) => x.uid === selected) : undefined;
    const selA = selIt ? byId.get(selIt.assetId) : undefined;
    status.set('sel', selIt ? [labels.get(selIt.uid), selA?.id ? `ID ${selA.id}` : '', selA?.name].filter(Boolean).join(' · ') : 'nichts ausgewählt', selA ? `${selA.name} – Asset-ID ${selA.id}` : '');
    status.set('count', String(project.items.length));
    status.set('mode', readOnly ? 'Nur lesen' : '');
    // 0.101: oben steht die Layoutnummer (Verkaufs-Infos); fehlt sie, der Name der Anlage
    const layoutNr = project.line?.layout?.trim();
    const nameEl = $('[data-name]');
    nameEl.textContent = layoutNr || project.name;
    // 0.251: 3D-Raum einer Maschinengruppe – Speichern-Knopf statt Angebot/Zeichnung, zurück zum Admin
    const draft = !!project.groupDraft;
    plant.classList.toggle('group-draft', draft);
    $('[data-action="save-group"]').hidden = !draft;
    $('[data-action="offer"]').hidden = draft;
    $('[data-action="drawing"]').hidden = draft;
    const back = $<HTMLAnchorElement>('[data-back]');
    back.href = draft ? '#/admin?seite=groups' : '#/konfigurator';
    back.title = draft ? 'Zurück zum Admin (Maschinengruppen)' : 'Alle Anlagen';
    emptyEl.querySelector('p')!.innerHTML = draft
      ? '<strong>Neue Maschinengruppe</strong><br />Tippe auf das <b>＋</b> am Nullpunkt und wähle die erste Maschine – sie wird der Einfügepunkt der Gruppe. Danach an den ⊕ weiterbauen, NGO/GO einstellen und oben „Als Maschinengruppe abspeichern“.'
      : '<strong>Die Anlage ist noch leer.</strong><br />Tippe auf das <b>＋</b> am Nullpunkt und wähle die erste Maschine. Danach geht es an den ⊕ der Maschinen weiter.';
    nameEl.title = layoutNr ? `Layoutnummer ${layoutNr} · ${project.name}` : `${project.name} (noch keine Layoutnummer – über ℹ eintragen)`;
    // 0.326 (Basti): Version aus den Verkaufs-Infos gleich neben der Nummer (immer voll ausgeschrieben)
    // 0.400 (Basti): neuere Katalog-Stände nur anzeigen – übernommen wird aktiv
    // 0.467: ungeprüfte Änderungen auffällig, nur geprüfte dezent („✓ n geprüft“)
    const upd = updInfo();
    const nFresh = upd.filter((x) => x.fresh).length;
    const updBtn = $<HTMLButtonElement>('[data-action="catalog-updates"]');
    updBtn.hidden = !upd.length;
    updBtn.classList.toggle('all-seen', !!upd.length && !nFresh);
    $('[data-upd-n]').textContent = nFresh ? (nFresh === 1 ? '1 Katalog-Update' : `${nFresh} Katalog-Updates`) : `✓ ${upd.length} geprüft`;
    const verEl = $('[data-ver]');
    const ver = lineVersion(project.line, catalog.lineFields, catalog.lineLayout);
    verEl.hidden = !ver;
    verEl.textContent = /^\d/.test(ver) ? `V${ver}` : ver;
    verEl.title = `Version ${ver}`;
    let sum = 0;
    const row = (it: ProjectItem) => {
      const a = byId.get(it.assetId);
      const check = `<input type="checkbox" class="pos-check" data-show-uid="${esc(it.uid)}"${it.off ? '' : ' checked'} title="${it.off ? 'Ausgeblendet – anhaken: in 3D wieder zeigen' : 'In 3D zeigen – Haken weg: ausblenden (bleibt in der Anlage)'}" aria-label="In 3D zeigen" />`;
      const grip = `<span class="pos-grip" data-grip="${esc(it.uid)}" role="button" tabindex="0" title="Ziehen: in der Liste verschieben (Positionsnummern laufen neu) · auf eine Bereichs-Überschrift ziehen: in diesen Bereich · Antippen: Menü (Bereich)" aria-label="Verschieben oder Bereich wählen">⠿</span>`;
      if (!a) return `<div class="pos-row" data-row="${esc(it.uid)}">${check}${grip}<span class="grow err small">${esc(it.assetId)} gibt es nicht mehr im Katalog</span>
        <button type="button" class="icon-btn" data-action="remove" data-uid="${esc(it.uid)}" aria-label="Entfernen">✕</button></div>`;
      const set = itemSetOf(it, a);
      const opts = set.owner.ngoIds.map((nid) => set.ngos.get(nid)).filter((n): n is Ngo => !!n)
        .map((n) => `${n.name}: ${fmtValue(n, it.selections[n.id] ?? defaultNgoValue(n, set.owner), set.owner)}`).join(' · ');
      const nr = nums.get(it.uid)!;
      const fixedNow = isItemFixed(it, (parents.get(it.uid) ?? null) === null);
      const lock = `<button type="button" class="icon-btn pos-lock${fixedNow ? ' on' : ''}" data-action="lock" data-uid="${esc(it.uid)}" aria-pressed="${fixedNow}"
            aria-label="${fixedNow ? 'Fixiert – antippen löst es' : 'Lose – antippen fixiert es'}" title="${fixedNow ? 'Fixiert 🔒 – nicht verschiebbar. Antippen: lösen' : 'Lose 🔓 – frei verschiebbar. Antippen: fixieren'}">${fixedNow ? '🔒' : '🔓'}</button>`;
      // 0.274 (Basti): gläsern direkt in der Positionsliste umschalten (nur 3D/Animation, Zeichnung bleibt normal)
      const glassBtn = `<button type="button" class="icon-btn pos-glass${it.glass ? ' on' : ''}" data-action="glass-one" data-uid="${esc(it.uid)}" aria-pressed="${!!it.glass}"
            title="${it.glass ? 'Gläsern (durchsichtig im 3D) – antippen: wieder normal' : 'Antippen: im 3D gläsern (durchsichtig) zeigen – Zeichnung bleibt normal'}" aria-label="Gläsern">${it.glass ? '◆' : '◇'}</button>`;
      const nrTitle = nr.dup ? 'Diese Positionsnummer gibt es mehrfach. ' : '';
      // 0.356 (Basti): Spiegel-Variante – Spiegelung hat Nummer/Kurzzeichen des Ursprungs (nur dort änderbar)
      const tw = twins.get(it.uid);
      const twName = tw ? twinSetName(tSets, tw.set) : '';
      const twCls = tw ? ` twin${tw.mirror ? ' twin-mir' : ''}${tw.mode === 'off' ? ' twin-idle' : tw.mode === 'ghost' ? ' twin-ghost' : ''}` : '';
      const twRo = tw?.mirror ? ` readonly title="Nummer und Kurzzeichen kommen vom Ursprung – dort ändern"` : '';
      const twBadge = tw ? `<span class="pos-twin" role="button" tabindex="0" data-action="twin-menu" data-set="${esc(tw.set)}" title="${esc(`${tw.mirror ? 'Spiegelung' : 'Ursprung'} der Spiegel-Variante „${twName}“${tw.mode === 'off' ? ' – gerade nicht gezeigt, zählt nicht' : tw.mode === 'ghost' ? ' – nur zum Vergleichen, zählt nicht im Angebot' : ''} · antippen: Ursprung / Spiegelung / beide, Ursprung ersetzen`)}" aria-label="Spiegel-Variante">⇋</span>` : '';
      return `
        <div class="pos-row${it.uid === selected ? ' on' : ''}${it.off ? ' off' : ''}${twCls}" data-row="${esc(it.uid)}">
          ${check}${grip}
          <input class="pos-nr${nr.manual ? ' manual' : ''}${nr.dup ? ' dup' : ''}" data-pos-nr="${esc(it.uid)}" value="${esc(nr.pos)}" inputmode="numeric" maxlength="10"
            aria-label="Positionsnummer" ${twRo || `title="${nrTitle}${nr.manual ? 'Von Hand vergeben – leeren und Enter: wieder automatisch' : 'Positionsnummer (automatisch) – andere Nummer eintippen + Enter: Maschine wandert dorthin, alle Nummern laufen neu'}"`} />
          <textarea class="kurz pos-kurz${it.tag ? ' manual' : ''}" data-pos-kurz="${esc(it.uid)}" rows="${tagRows(labels.get(it.uid))}" maxlength="24" autocomplete="off" spellcheck="false"
            aria-label="Kurzzeichen" ${twRo || `title="${it.tag ? 'Kurzzeichen von Hand – leeren und Enter: wieder automatisch' : 'Kurzzeichen (automatisch) – zum Ändern hineinklicken, z. B. Ar7'} · ${TAG_NEWLINE_HINT}"`}>${esc(labels.get(it.uid))}</textarea>
          <button type="button" class="pos-main" data-action="select" data-uid="${esc(it.uid)}" title="${esc([a.id, specsOf(it, a), opts].filter(Boolean).join(' · '))}">
            ${twBadge}
            ${it.groupRun ? `<span class="pos-grp" role="button" tabindex="0" data-action="group-menu" data-uid="${esc(it.uid)}" title="${esc(`Eingefügt mit Maschinengruppe „${it.groupRun.name}“ – antippen: ganze Gruppe tauschen oder löschen`)}" aria-label="Maschinengruppe">▣</span>` : ''}
            <span class="grow one-line">${esc(displayName(a))}</span>
            ${a.codeParts ? `<span class="pos-code one-line" title="Maschinencode">${esc(itemCode(it, a, catalog!))}</span>` : ''}
          </button>
          ${glassBtn}
          ${lock}
          <button type="button" class="icon-btn" data-action="remove" data-uid="${esc(it.uid)}" aria-label="Position entfernen">✕</button>
        </div>${optRows(it, a)}`;
    };
    // 0.250 (Basti): Optionen (GO/NGO) mit eigenem Kurzzeichen unter ihrer Maschine – Kurzzeichen änderbar wie bei der Maschine
    const optRows = (it: ProjectItem, a: Asset) => itemOptions(it, a, catalog ?? undefined).map((o) => {
      const id = optTagId(it.uid, o.key);
      const own = !!it.optTags?.[o.key];
      return `<div class="pos-row pos-opt${it.off ? ' off' : ''}" data-opt-row="${esc(id)}">
          <span class="pos-opt-ind" aria-hidden="true">↳</span>
          <textarea class="kurz pos-kurz${own ? ' manual' : ''}" data-pos-kurz="${esc(id)}" rows="${tagRows(labels.get(id))}" maxlength="24" autocomplete="off" spellcheck="false"
            aria-label="Kurzzeichen ${esc(o.name)}" title="${own ? 'Kurzzeichen von Hand – leeren und Enter: wieder automatisch' : `Kurzzeichen der Option (automatisch, „${esc(o.kurz)}“ aus dem Katalog) – zum Ändern hineinklicken`} · ${TAG_NEWLINE_HINT}">${esc(labels.get(id))}</textarea>
          <button type="button" class="pos-main" data-action="select" data-uid="${esc(it.uid)}" title="${esc(`${o.go ? 'GO' : 'NGO'} an ${labels.get(it.uid) ?? ''}: ${o.name}`)}">
            <span class="grow one-line muted">${esc(o.name)}</span>
          </button>
        </div>`;
    }).join('');
    for (const it of project.items) {
      const a = byId.get(it.assetId);
      if (!a || !twinCounts(twins.get(it.uid))) continue; // 0.356: nicht gezählte Seite einer Spiegel-Variante
      sum += itemPrice(a, it.selections, byId, itemSetOf(it, a), it);
    }
    // 0.280: Zäune nach den Maschinen (eigene Überschrift), Nummern laufen weiter
    sum += fences.total();
    sum += walk.total(); // 0.314 Laufwege (nur die mit Haken „Im Angebot“)
    const fencePos = (f: Fence, i: number) => (project?.fenceAsOne !== false ? '' : f.pos?.trim() || String((nums.size + i + 1) * 10).padStart(3, '0'));
    // 0.290 (Basti): Zäune lassen sich per ⠿ in einen Bereich ziehen – dort stehen sie unter dessen Maschinen, die übrigen im Block „Sicherheitszaun“
    const inArea = (f: Fence) => !!f.area && gs.some((g) => g.area.id === f.area);
    const fenceRows = () => {
      const r = fences.listHtml(fencePos, (f) => !inArea(f));
      if (!r) return '';
      // 0.291 (Basti): ein Knopf schaltet alle Zäune ohne Bereich gläsern / wieder normal
      const free = (project!.fences ?? []).filter((f) => !inArea(f)), gl = free.filter((f) => f.glass).length, all = gl === free.length;
      const glass = `<button type="button" class="icon-btn pos-glass${all ? ' on' : gl ? ' mixed' : ''}" data-action="glass-kind" data-kind="fence:free" data-on="${all ? '0' : '1'}" aria-pressed="${all}"
        title="${all ? 'Alle Zäune ohne Bereich gläsern – antippen: wieder normal' : 'Antippen: alle Zäune ohne Bereich im 3D gläsern (durchsichtig) zeigen'}" aria-label="Zäune gläsern">${all ? '◆' : '◇'}</button>`;
      return `<div class="area-head fence-head" data-area-head="fence" style="--c:#64748b"><span class="area-name">Sicherheitszaun</span><span class="spacer"></span>${glass}</div>${r}`;
    };
    const areaFenceRows = (id: string) => fences.listHtml(fencePos, (f) => f.area === id);
    const cut = (uid: string) => `<div class="pos-cut"><button type="button" data-action="area-split" data-uid="${esc(uid)}" title="Ab dieser Maschine beginnt ein neuer Bereich">＋ Neuer Bereich ab hier</button></div>`;
    const rows = (list: ProjectItem[]) => list.map((it, i) => (i ? cut(it.uid) : '') + row(it)).join('');
    const gs = groups();
    const byUid = new Map(project.items.map((x) => [x.uid, x]));
    // 0.228: tippt man gerade eine Nummer / ein Kurzzeichen in der Liste, die Liste nicht neu aufbauen –
    // sonst ist das Eingabefeld weg und das Getippte verloren (kommt z. B. durch Nachrücken im 3D oder Speichern vor).
    // Beim Verlassen des Feldes wird ohnehin neu gezeichnet.
    // 0.452 (Basti): gilt jetzt für jedes Feld in der Liste (auch Bereich umbenennen) und in jedem Fenster (abgedockt);
    // nachgeholt wird, sobald das Feld verlassen ist.
    if (!holdWhileEditing(itemsEl, () => drawProject())) { /* Liste bleibt stehen */ }
    else if (!project.items.length && !project.fences?.length && !hallsOf(project).length && !project.walkways?.length && !project.mirrors?.length && !project.clouds?.length && !project.imports3d?.length) itemsEl.innerHTML = '<p class="muted small">Noch keine Positionen.</p>';
    else if (!gs.length) itemsEl.innerHTML = rows(project.items) + fenceRows() + walk.listHtml() + hall.listHtml() + clouds.listHtml() + imports.listHtml() + mirror.listHtml() + twinListHtml(tSets);
    else itemsEl.innerHTML = gs.map((g) => {
      const closed = areasClosed.has(g.area.id);
      const range = rangeText(g, (u) => nums.get(u)?.pos);
      const id = esc(g.area.id);
      const offs = g.uids.filter((u) => byUid.get(u)?.off).length;
      const allOff = offs === g.uids.length;
      return `
        <div class="area-head${closed ? ' closed' : ''}${allOff ? ' off' : ''}" data-area-head="${id}" style="--c:${esc(g.area.color)}">
          <input type="checkbox" class="pos-check" data-show-area="${id}"${allOff ? '' : ' checked'}${offs && !allOff ? ' data-mixed' : ''} title="Ganzen Bereich in 3D zeigen / ausblenden" aria-label="Bereich zeigen" />
          <button type="button" class="caret-btn" data-action="area-toggle" data-area="${id}" aria-expanded="${!closed}" title="${closed ? 'Aufklappen' : 'Zuklappen'}">▾</button>
          <button type="button" class="area-dot" data-action="area-color" data-area="${id}" title="Farbe wählen" aria-label="Farbe von ${esc(g.title)} wählen"></button>
          <span class="area-name" data-area-name="${id}" title="Doppelklick: umbenennen">${esc(g.title)}</span>
          <span class="area-range" title="Positionen ${esc(range)}">Pos ${esc(range)}${closed ? ` · ${g.uids.length} Masch.` : ''}</span>
          ${(() => {
            // 0.274: ganzen Bereich gläsern / wieder normal
            const af = (project!.fences ?? []).filter((f) => f.area === g.area.id);
            const gl = g.uids.filter((u) => byUid.get(u)?.glass).length + af.filter((f) => f.glass).length, all = gl === g.uids.length + af.length;
            return `<button type="button" class="icon-btn pos-glass${all ? ' on' : gl ? ' mixed' : ''}" data-action="glass-kind" data-kind="area:${id}" data-on="${all ? '0' : '1'}" aria-pressed="${all}"
              title="${all ? 'Ganzer Bereich gläsern – antippen: wieder normal' : 'Antippen: ganzen Bereich im 3D gläsern (durchsichtig) zeigen'}" aria-label="Bereich gläsern">${all ? '◆' : '◇'}</button>`;
          })()}
          <button type="button" class="icon-btn" data-action="area-menu" data-area="${id}" title="Bereich: umbenennen, Farbe, gläsern, auflösen" aria-label="Bereich-Menü">⋯</button>
        </div>
        <div class="area-items" ${closed ? 'hidden' : ''}>${rows(g.uids.map((u) => byUid.get(u)!))}${areaFenceRows(g.area.id)}</div>`;
    }).join('') + fenceRows() + walk.listHtml() + hall.listHtml() + clouds.listHtml() + imports.listHtml() + mirror.listHtml() + twinListHtml(tSets);
    // teils an, teils aus: Kästchen halb gefüllt
    itemsEl.querySelectorAll<HTMLInputElement>('[data-mixed]').forEach((c) => { c.indeterminate = true; });
    const offAll = project.items.filter((x) => x.off).length;
    const all = posEl.querySelector<HTMLInputElement>('[data-show-all]')!; // 0.299: posEl kann abgedockt sein
    all.hidden = !project.items.length;
    all.checked = offAll < project.items.length;
    all.indeterminate = offAll > 0 && offAll < project.items.length;
    {
      // 0.274 (Basti): ganze Linie gläsern / wieder normal
      const gl = project.items.filter((x) => x.glass).length, full = !!project.items.length && gl === project.items.length;
      const gb = posEl.querySelector<HTMLButtonElement>('[data-glass-all]')!;
      gb.hidden = !project.items.length;
      gb.textContent = full ? '◆' : '◇';
      gb.classList.toggle('on', full);
      gb.classList.toggle('mixed', !full && gl > 0);
      gb.setAttribute('aria-pressed', String(full));
      gb.title = full ? 'Ganze Linie gläsern – antippen: alles wieder normal' : `Antippen: ganze Linie im 3D gläsern (durchsichtig)${gl ? ` – ${gl} schon gläsern` : ''}`;
    }
    [...root.querySelectorAll('[data-count]'), ...(posEl.isConnected && !root.contains(posEl) ? posEl.querySelectorAll('[data-count]') : [])].forEach((el) => { el.textContent = String(project!.items.length + (project!.fences?.length ?? 0)); });
    $('[data-sum]').textContent = formatEuro(sum);
    emptyEl.hidden = project.items.length > 0 || !!project.fences?.length;
    if (!viewPop.hidden) drawGlassBox();
    syncScene();
    refreshDrawing();
    offerLive.changed();
    syncTypePick(); // 0.392/0.393: Typ-Fenster für die aktive Maschine
  }

  // ---------- Bereiche: Menü, Farbe, Umbenennen, Ziehen ----------
  function openPop(html: string, anchor: DOMRect) {
    // 0.299: Menü dort zeigen, wo zuletzt geklickt wurde (Hauptfenster oder abgedockte Positionen)
    const d = uiDoc.defaultView && !uiDoc.defaultView.closed ? uiDoc : document;
    if (popEl.ownerDocument !== d) (d === document ? plant : d.querySelector('.plant-undocked') ?? d.body).append(popEl);
    const { innerWidth, innerHeight } = d.defaultView ?? window;
    popEl.innerHTML = html;
    popEl.hidden = false;
    const w = popEl.offsetWidth, h = popEl.offsetHeight;
    const x = Math.min(Math.max(8, anchor.left), innerWidth - w - 8);
    const y = anchor.bottom + 6 + h > innerHeight - 8 ? Math.max(8, anchor.top - h - 6) : anchor.bottom + 6;
    popEl.style.left = `${x}px`;
    popEl.style.top = `${y}px`;
  }
  const closePop = () => { popEl.hidden = true; popEl.innerHTML = ''; };

  /** Menü an einer Maschine: in welchen Bereich, neuer Bereich, neuer Bereich ab hier */
  function rowMenu(uid: string, anchor: DOMRect) {
    if (!project) return;
    const labels = itemLabels(project.items, maps().byId, catalog ?? undefined);
    const cur = areaOf(project.items, project.areas ?? []).get(uid);
    const gs = groups();
    const first = project.items[0]?.uid === uid;
    openPop(`
      <div class="pop-title">${esc(labels.get(uid) || 'Maschine')} in Bereich …</div>
      ${gs.map((g) => `<button type="button" class="pop-item${g.area.id === cur ? ' on' : ''}" data-action="area-move" data-uid="${esc(uid)}" data-area="${esc(g.area.id)}" style="--c:${esc(g.area.color)}"><span class="dot"></span>${esc(g.title)}${g.area.id === cur ? ' ✓' : ''}</button>`).join('')}
      ${gs.length ? '<hr />' : ''}
      <button type="button" class="pop-item" data-action="area-move" data-uid="${esc(uid)}" data-area="">＋ Neuer Bereich (nur diese Maschine)</button>
      ${first && !gs.length ? '' : `<button type="button" class="pop-item" data-action="area-split" data-uid="${esc(uid)}">✂ Neuer Bereich ab hier</button>`}
      ${twinStates(project.items).has(uid) ? '' : `<hr /><button type="button" class="pop-item" data-action="twin-make" data-uid="${esc(uid)}" title="Seite wechseln an der Förderachse – als Spiegel-Variante (Ursprung, Spiegelung oder beide zeigen)">⇋ Spiegeln</button>`}`, anchor);
  }

  // ---------- 0.356 (Basti): Teile spiegeln (Spiegel-Varianten, siehe domain/twin.ts) ----------
  function makeTwin(uids: string[]) {
    if (!project || !catalog) return;
    if (readOnly) { readOnlyHint(); return; }
    const setId = newId('spv');
    const r = makeTwins(project.items, uids, { set: setId, show: 'mirror', byId: maps().byId, newUid: () => newId('pos'), copyFor: (b) => ({ ...ngoCopy(b), ...genCopy(b) }) });
    if (!r) { toast('Nichts zu spiegeln – die Maschine ist schon Teil einer Spiegel-Variante.'); return; }
    // Name aus den Kurzzeichen der gespiegelten Maschinen, z. B. „Ks1 gespiegelt“ (änderbar in der Positionsliste)
    const tags = itemLabels(project.items, maps().byId, catalog ?? undefined);
    const src = r.items.filter((x) => x.twin?.set === setId && !x.twin.of).map((x) => tags.get(x.uid) ?? '').filter(Boolean);
    const auto = src.length ? `${src.length > 3 ? `${src[0]} … ${src[src.length - 1]}` : src.join(', ')} gespiegelt` : '';
    const sets = [...activeTwinSets(project.twins, project.items), { id: setId, show: 'mirror' as TwinShow, ...(auto ? { name: tagLine(auto) } : {}) }];
    persist({ ...project, items: r.items, twins: sets });
    const name = twinSetName(sets, setId);
    toast(`${name}: ${r.count === 1 ? '1 Maschine' : `${r.count} Maschinen`} gespiegelt${r.swapped ? ` (${r.swapped}× WW-Gegenstück aus dem Katalog)` : ''}. Umschalten in der Positionsliste unter „Spiegel-Varianten“.`, 'ok');
  }
  function saveTwinSets(items: ProjectItem[], f: (list: TwinSet[]) => TwinSet[]) {
    if (!project) return;
    persist({ ...project, items, twins: f(activeTwinSets(project.twins, project.items)) });
  }
  function setTwinShow(id: string, show: TwinShow) {
    if (!project) return;
    saveTwinSets(applyTwinShow(project.items, id, show), (l) => l.map((x) => (x.id === id ? { ...x, show } : x)));
  }
  function twinRename(id: string, raw: string) {
    if (!project) return;
    const list = activeTwinSets(project.twins, project.items);
    const v = raw.trim();
    const auto = `Spiegel-Variante ${list.findIndex((x) => x.id === id) + 1}`;
    saveTwinSets(project.items, (l) => l.map((x) => (x.id === id ? { ...x, name: v && v !== auto ? v : undefined } : x)).map((x) => (x.name ? x : { id: x.id, show: x.show })));
  }
  function twinReplace(id: string) {
    if (!project) return;
    const name = twinSetName(activeTwinSets(project.twins, project.items), id);
    saveTwinSets(replaceOrigins(project.items, id), (l) => l.filter((x) => x.id !== id));
    toast(`${name}: Ursprung ersetzt – die Spiegelung hat jetzt Nummer und Kurzzeichen. Strg+Z holt den Ursprung zurück.`, 'ok');
  }
  function twinDrop(id: string) {
    if (!project) return;
    const name = twinSetName(activeTwinSets(project.twins, project.items), id);
    saveTwinSets(dropMirrors(project.items, id), (l) => l.filter((x) => x.id !== id));
    toast(`${name}: Spiegelung verworfen – der Ursprung bleibt. Strg+Z holt sie zurück.`, 'ok');
  }
  const twinSeg = (t: TwinSet, ro: string) => `<span class="twin-seg" role="group" aria-label="Was zeigen">${TWIN_SHOWS.map((x) =>
    `<button type="button" data-action="twin-show" data-set="${esc(t.id)}" data-show="${x.id}" class="${t.show === x.id ? 'on' : ''}" aria-pressed="${t.show === x.id}" title="${esc(x.title)}"${ro}>${x.label}</button>`).join('')}</span>`;
  /** Block „Spiegel-Varianten“ am Ende der Positionsliste */
  function twinListHtml(sets: TwinSet[]): string {
    if (!sets.length || !project) return '';
    const ro = readOnly ? ' disabled' : '';
    const st = twinStates(project.items);
    const rows = sets.map((t) => {
      const name = twinSetName(sets, t.id);
      const n = [...st.values()].filter((x) => x.set === t.id && x.mirror).length;
      return `<div class="pos-row twin-row" data-twin-row="${esc(t.id)}">
          <span class="twin-ico" aria-hidden="true">⇋</span>
          <input class="pos-hall-name" data-twin-name="${esc(t.id)}" value="${esc(name)}" maxlength="60" autocomplete="off" spellcheck="false"${ro} title="Name der Spiegel-Variante (${n === 1 ? '1 Maschine' : `${n} Maschinen`}) – hineinklicken und ändern, Enter übernimmt" aria-label="Name der Spiegel-Variante" />
          ${twinSeg(t, ro)}
          <button type="button" class="icon-btn" data-action="twin-menu" data-set="${esc(t.id)}" title="Ursprung ersetzen oder Spiegelung verwerfen" aria-label="${esc(name)}: weitere Aktionen">⋯</button>
        </div>`;
    }).join('');
    return `<div class="area-head hall-head" data-area-head="twin" style="--c:#db2777"><span class="area-name">Spiegel-Varianten</span><span class="spacer"></span></div>${rows}`;
  }
  function twinMenu(id: string, anchor: DOMRect) {
    if (!project) return;
    const sets = activeTwinSets(project.twins, project.items);
    const t = sets.find((x) => x.id === id);
    if (!t) return;
    const ro = readOnly ? ' disabled' : '';
    openPop(`
      <div class="pop-title">⇋ ${esc(twinSetName(sets, id))}</div>
      <div class="pop-sub">Zeigen</div>
      <div style="padding:2px 10px 8px">${twinSeg(t, ro)}</div>
      <hr />
      <button type="button" class="pop-item" data-action="twin-replace" data-set="${esc(id)}"${ro} title="Ursprung löschen – die Spiegelung rückt an seine Stelle (Nummer, Kurzzeichen, Bereich)">⇥ Ursprung ersetzen</button>
      <button type="button" class="pop-item" data-action="twin-drop" data-set="${esc(id)}"${ro} title="Spiegelung löschen – der Ursprung bleibt wie vorher">✕ Spiegelung verwerfen</button>
      <p class="muted small" style="margin:2px 10px 6px">Die Animation stellt sich nicht um – Bearbeitung, Drehung und Abtransport an der Spiegelung bitte von Hand einstellen.</p>`, anchor);
  }

  function colorMenu(id: string, anchor: DOMRect) {
    const a = project?.areas?.find((x) => x.id === id);
    if (!a) return;
    const own = (project?.areaColors ?? []).filter(isColor).filter((c) => !getGlobalColors().some((g) => g.c === c.toLowerCase()));
    const swatch = (list: [string, string][]) => list.map(([c, name]) =>
      `<button type="button" class="${c === a.color.toLowerCase() ? 'on' : ''}" data-action="area-set-color" data-area="${esc(id)}" data-color="${c}" style="--c:${c}" title="${esc(name)}" aria-label="${esc(name)}"></button>`).join('');
    openPop(`
      <div class="pop-title">Farbe für ${esc(groups().find((g) => g.area.id === id)?.title ?? 'Bereich')}</div>
      <div class="swatches">${swatch(getGlobalColors().map((x) => [x.c, x.name || x.c] as [string, string]))}</div>
      ${own.length ? `<div class="pop-sub">Eigene Farben dieser Anlage</div><div class="swatches">${swatch(own.map((c) => [c, `eigene Farbe ${c}`]))}</div>` : ''}
      <label class="own"><input type="color" data-own-color="${esc(id)}" value="${esc(a.color)}" /> Eigene Farbe …</label>
      <p class="muted small" style="margin:2px 10px 6px">Eigene Farben kommen in die Liste dieser Anlage und stehen überall in der Anlage zur Auswahl. Mehrere Bereiche dürfen dieselbe Farbe haben.</p>`, anchor);
  }

  function areaMenu(id: string, anchor: DOMRect) {
    openPop(`
      <button type="button" class="pop-item" data-action="area-rename" data-area="${esc(id)}">✎ Umbenennen</button>
      <button type="button" class="pop-item" data-action="area-color" data-area="${esc(id)}">● Farbe ändern</button>
      ${(() => {
        // 0.274 (Basti): ganzen Bereich gläsern (durchsichtig im 3D) bzw. wieder normal
        const a = glassSets().areas.find((x) => x.key === `area:${id}`);
        if (!a) return '';
        const all = a.glass === a.count;
        return `<button type="button" class="pop-item" data-action="glass-kind" data-kind="area:${esc(id)}" data-on="${all ? '0' : '1'}">${all ? '◆ Ganzen Bereich wieder normal' : '◇ Ganzen Bereich gläsern'}</button>`;
      })()}
      <hr />
      <button type="button" class="pop-item" data-action="area-dissolve" data-area="${esc(id)}" title="Die Maschinen kommen in den Bereich davor">✕ Bereich auflösen</button>`, anchor);
  }

  function startRename(id: string) {
    const el = itemsEl.querySelector<HTMLElement>(`[data-area-name="${CSS.escape(id)}"]`);
    const a = project?.areas?.find((x) => x.id === id);
    if (!el || !a) return;
    const inp = document.createElement('input');
    inp.className = 'area-name-input';
    inp.value = a.name ?? '';
    inp.placeholder = el.textContent ?? '';
    inp.maxLength = 60;
    inp.setAttribute('aria-label', 'Name des Bereichs');
    el.replaceWith(inp);
    inp.focus();
    let done = false;
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      // 0.452: Feld loslassen – sonst wartet die Liste mit dem Neuaufbau, bis woanders hingeklickt wird
      if (inp.ownerDocument.activeElement === inp) inp.blur();
      if (save && (inp.value.trim() || undefined) !== a.name) setAreas(editArea(areaState(), id, { name: inp.value }));
      else drawProject();
    };
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(true));
  }
  itemsEl.addEventListener('dblclick', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-area-name]');
    if (el) startRename(el.dataset.areaName!);
  });
  // Rechtsklick (oder lange drücken) auf eine Maschine: Bereich wählen
  itemsEl.addEventListener('contextmenu', (e) => {
    const r = (e.target as HTMLElement).closest<HTMLElement>('[data-row]');
    if (!r || (e.target as HTMLElement).closest('input')) return;
    e.preventDefault();
    rowMenu(r.dataset.row!, new DOMRect(e.clientX, e.clientY, 0, 0));
  });
  popEl.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    const id = el.dataset.ownColor;
    if (!id || !isColor(el.value) || !project) return;
    const c = el.value.toLowerCase();
    // 0.076: eigene Farbe kommt in die Farbliste dieser Anlage
    const known = new Set([...getGlobalColors().map((x) => x.c), ...(project.areaColors ?? [])]);
    const st = editArea(areaState(), id, { color: c });
    persist({ ...project, items: st.items, areas: st.areas, ...(known.has(c) ? {} : { areaColors: [...(project.areaColors ?? []), c] }) });
    const anchor = itemsEl.querySelector(`[data-area-head="${CSS.escape(id)}"] .area-dot`)?.getBoundingClientRect();
    if (anchor) colorMenu(id, anchor);
  });

  // Griff ⠿: ziehen = Position in der Liste verschieben (0.343, Nummern laufen neu) oder auf eine Bereichs-Überschrift
  // in einen anderen Bereich hängen; antippen = Menü. Die Lage in der Anlage bleibt in jedem Fall.
  type Slot = { uid: string; after: boolean; el: HTMLElement };
  let grip: { uid: string; x: number; y: number; pid: number; moved: boolean; over: string | null; slot: Slot | null; lastY: number } | null = null;
  let scrollTimer = 0;
  const areaUnder = (x: number, y: number): string | null => {
    const el = itemsEl.ownerDocument.elementFromPoint(x, y) as HTMLElement | null;
    const head = el?.closest<HTMLElement>('[data-area-head]');
    if (head) return head.dataset.areaHead!;
    const fr = el?.closest<HTMLElement>('[data-fence-row]');
    if (fr) { const f = fences.fences().find((x) => x.id === fr.dataset.fenceRow); return f?.area && groups().some((g) => g.area.id === f.area) ? f.area : 'fence'; }
    const r = el?.closest<HTMLElement>('[data-row]');
    return r && project ? areaOf(project.items, project.areas ?? []).get(r.dataset.row!) ?? null : null;
  };
  /** 0.343: Lücke zwischen zwei Maschinen, die der Finger/die Maus gerade am nächsten ist (Optionszeilen gehören zur Maschine darüber) */
  const slotAt = (y: number): Slot | null => {
    let best: Slot | null = null, bestD = Infinity;
    for (const r of itemsEl.querySelectorAll<HTMLElement>('[data-row]')) {
      if (!r.offsetParent) continue; // in einem zugeklappten Bereich
      let last: HTMLElement = r;
      for (let n = r.nextElementSibling as HTMLElement | null; n?.matches('[data-opt-row]'); n = n.nextElementSibling as HTMLElement | null) last = n;
      const top = r.getBoundingClientRect().top, bottom = last.getBoundingClientRect().bottom;
      const d = y < top ? top - y : y > bottom ? y - bottom : 0;
      if (d < bestD) {
        bestD = d;
        const after = y > (top + bottom) / 2;
        best = { uid: r.dataset.row!, after, el: after ? last : r };
      }
    }
    return best;
  };
  const rowOfGrip = (uid: string) => itemsEl.querySelector(uid.startsWith('fence:') ? `[data-fence-row="${CSS.escape(uid.slice(6))}"]` : `[data-row="${CSS.escape(uid)}"]`);
  const markDrop = (id: string | null) => itemsEl.querySelectorAll<HTMLElement>('[data-area-head]').forEach((h) => h.classList.toggle('drop', h.dataset.areaHead === id));
  const markSlot = (s: Slot | null) => {
    itemsEl.querySelectorAll('.drop-before, .drop-after').forEach((el) => el.classList.remove('drop-before', 'drop-after'));
    if (s) s.el.classList.add(s.after ? 'drop-after' : 'drop-before');
  };
  /** liegt die Lücke direkt an der gezogenen Maschine, ändert sich nichts → keine Linie */
  const slotChanges = (uid: string, s: Slot | null): boolean => {
    if (!s || !project || s.uid === uid) return false;
    const list = project.items, i = list.findIndex((x) => x.uid === uid), j = list.findIndex((x) => x.uid === s.uid);
    const sameArea = !(project.areas ?? []).length || areaOf(list, project.areas ?? []).get(uid) === areaOf(list, project.areas ?? []).get(s.uid);
    return !sameArea || !(s.after ? j === i - 1 : j === i + 1);
  };
  const stopScroll = () => { if (scrollTimer) { clearInterval(scrollTimer); scrollTimer = 0; } };
  /** beim Ziehen an den oberen/unteren Rand der Liste: Liste rollt mit */
  const autoScroll = () => {
    if (scrollTimer) return;
    scrollTimer = (itemsEl.ownerDocument.defaultView ?? window).setInterval(() => {
      if (!grip?.moved) { stopScroll(); return; }
      const r = itemsEl.getBoundingClientRect(), edge = 40, y = grip.lastY;
      const v = y < r.top + edge ? -Math.ceil((r.top + edge - y) / 3) : y > r.bottom - edge ? Math.ceil((y - (r.bottom - edge)) / 3) : 0;
      if (!v) { stopScroll(); return; }
      itemsEl.scrollTop += v;
      if (!grip.uid.startsWith('fence:') && !grip.over) { grip.slot = slotAt(y); markSlot(slotChanges(grip.uid, grip.slot) ? grip.slot : null); }
    }, 16);
  };
  itemsEl.addEventListener('pointerdown', (e) => {
    const g = (e.target as HTMLElement).closest<HTMLElement>('[data-grip]');
    if (!g || e.button > 0) return;
    e.preventDefault();
    grip = { uid: g.dataset.grip!, x: e.clientX, y: e.clientY, pid: e.pointerId, moved: false, over: null, slot: null, lastY: e.clientY };
    try { g.setPointerCapture(e.pointerId); } catch { /* egal */ }
  });
  itemsEl.addEventListener('pointermove', (e) => {
    if (!grip || e.pointerId !== grip.pid) return;
    if (!grip.moved && Math.hypot(e.clientX - grip.x, e.clientY - grip.y) < 6) return;
    if (!grip.moved) { grip.moved = true; rowOfGrip(grip.uid)?.classList.add('dragging'); itemsEl.classList.add('reordering'); }
    grip.lastY = e.clientY;
    const over = groups().length ? areaUnder(e.clientX, e.clientY) : null;
    if (grip.uid.startsWith('fence:')) {
      grip.over = over;
      markDrop(grip.over);
    } else {
      // 0.343: auf einer Bereichs-Überschrift → in diesen Bereich hängen (wie bisher); sonst in der Liste verschieben
      const head = (itemsEl.ownerDocument.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-area-head]');
      grip.over = head && over && over !== 'fence' ? over : null;
      markDrop(grip.over);
      grip.slot = grip.over ? null : slotAt(e.clientY);
      markSlot(slotChanges(grip.uid, grip.slot) ? grip.slot : null);
    }
    autoScroll();
  });
  const gripEnd = (e: PointerEvent) => {
    if (!grip || e.pointerId !== grip.pid) return;
    const g = grip;
    grip = null;
    stopScroll();
    markDrop(null);
    markSlot(null);
    itemsEl.classList.remove('reordering');
    rowOfGrip(g.uid)?.classList.remove('dragging');
    if (e.type === 'pointercancel') return;
    // 0.290: Zaun-Zeile → in den Bereich einsortieren („fence“ = zurück in den Block Sicherheitszaun)
    if (g.uid.startsWith('fence:')) {
      const fid = g.uid.slice(6);
      if (!g.moved) { fences.onListAction(itemsEl.querySelector<HTMLElement>(`[data-fence-pick="${CSS.escape(fid)}"]`) ?? itemsEl); return; }
      if (g.over) fences.setArea(fid, g.over === 'fence' ? null : g.over);
      return;
    }
    if (!g.moved) {
      const el = itemsEl.querySelector<HTMLElement>(`[data-grip="${CSS.escape(g.uid)}"]`);
      if (el) rowMenu(g.uid, el.getBoundingClientRect());
      return;
    }
    if (!project) return;
    const cur = areaOf(project.items, project.areas ?? []).get(g.uid);
    if (g.over) { if (g.over !== cur) setAreas(moveToArea(areaState(), g.uid, g.over, () => newId('ber'))); return; }
    // 0.343 (Basti): an die neue Stelle der Liste – im Bereich der Maschine, neben der sie landet
    if (!g.slot || !slotChanges(g.uid, g.slot)) return;
    const st0 = normalizeAreas(areaState()); // Bereiche fest gespeichert, damit die Nachbarn ihren Bereich behalten
    const area = st0.areas.length ? areaOf(st0.items, st0.areas).get(g.slot.uid) : undefined;
    const items = moveItem(st0.items, g.uid, g.slot.uid, g.slot.after, area);
    if (items === st0.items) return;
    const st = normalizeAreas({ items, areas: st0.areas });
    persist({ ...project, items: st.items, areas: st.areas });
  };
  itemsEl.addEventListener('pointerup', gripEnd);
  itemsEl.addEventListener('pointercancel', gripEnd);
  // 0.071: Positionen/Bereiche/alle in 3D ein- und ausblenden (nicht löschen)
  const setOff = (uids: Set<string> | null, on: boolean) => {
    if (!project) return;
    persist({ ...project, items: project.items.map((x) => (!uids || uids.has(x.uid) ? { ...x, off: on ? undefined : true } : x)) }, { history: false });
  };
  // 0.100: `root` bleibt beim Seitenwechsel bestehen → Listener beim Verlassen wieder entfernen
  const onShowChange = (e: Event) => {
    const c = e.target as HTMLInputElement;
    if (c.dataset.showUid) setOff(new Set([c.dataset.showUid]), c.checked);
    else if (c.dataset.showArea) setOff(new Set(groups().find((g) => g.area.id === c.dataset.showArea)?.uids ?? []), c.checked);
    else if (c.hasAttribute('data-show-all')) setOff(null, c.checked);
  };
  root.addEventListener('change', onShowChange);
  // 0.280: Zaun-Zeilen in der Positionsliste (wählen, gläsern, ein/aus, löschen)
  itemsEl.addEventListener('click', (e) => { if (fences.onListAction(e.target as HTMLElement) || hall.onListAction(e.target as HTMLElement) || clouds.onListAction(e.target as HTMLElement) || imports.onListAction(e.target as HTMLElement) || walk.onListAction(e.target as HTMLElement) || mirror.onListAction(e.target as HTMLElement)) e.stopPropagation(); });
  // 0.313 (Basti): Halle in der Positionsliste umbenennen
  itemsEl.addEventListener('change', (e) => {
    // 0.356: Name einer Spiegel-Variante
    const tn = (e.target as HTMLElement).closest<HTMLInputElement>('[data-twin-name]');
    if (tn) { twinRename(tn.dataset.twinName!, tn.value); return; }
    if (clouds.onListChange(e.target as HTMLElement)) return;
    if (imports.onListChange(e.target as HTMLElement)) return;
    if (!walk.onListChange(e.target as HTMLElement) && !mirror.onListChange(e.target as HTMLElement)) hall.onListChange(e.target as HTMLElement);
  });
  itemsEl.addEventListener('keydown', (e) => {
    const hn = (e.target as HTMLElement).closest<HTMLInputElement>('[data-hall-name], [data-cl-listname], [data-imp-name-list], [data-walk-name], [data-walk-stairname], [data-mir-listname], [data-twin-name]');
    if (hn && e.key === 'Enter') { e.preventDefault(); hn.blur(); return; }
    if (hn && e.key === 'Escape') { e.preventDefault(); hn.value = hn.defaultValue; hn.blur(); return; }
    const g = (e.target as HTMLElement).closest<HTMLElement>('[data-grip]');
    if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); rowMenu(g.dataset.grip!, g.getBoundingClientRect()); }
  });

  function syncScene() {
    if (!scene || !project || !catalog) return;
    const { byId } = maps();
    const labels = itemLabels(project.items, byId, catalog ?? undefined);
    const parents = chainParents(project.items);
    const twins = twinStates(project.items);
    const partStamp = Object.entries(project.frozenParts ?? {}).map(([id, x]) => `${id}:${x.updatedAt}`).sort().join(',');
    const items: SceneItem[] = [];
    for (const it of project.items) {
      const a = byId.get(it.assetId);
      if (!a) continue;
      // 0.356: Spiegel-Variante – nicht gezeigte Seite ist im 3D aus (die Zeichnung darf sie je Ansicht zeigen)
      const twinOff = twins.get(it.uid)?.mode === 'off';
      items.push({
        uid: it.uid,
        assetId: a.id,
        label: labels.get(it.uid) ?? '',
        // 0.250: Kurzzeichen der eingeschalteten Optionen (GO/NGO) neben dem Schild
        opts: itemOptions(it, a, catalog).map((o) => { const id = optTagId(it.uid, o.key); return { id, label: labels.get(id) ?? o.kurz, name: o.name }; }),
        // 0.465: neuer Baustein-Stand übernommen → PA neu aufbauen
        key: `${a.id}|${a.updatedAt}|${genKey(genOf(a, it))}${it.flip ? '|flip' : ''}${a.gen?.pa && partStamp ? `|${partStamp}` : ''}`,
        asset: a,
        place: it.place,
        params: !!genOf(a, it),
        info: hasAssetInfo(a),
        parent: parents.get(it.uid) ?? null,
        parentPort: it.parentPort,
        // erstes Element: fixiert, solange es nicht entsperrt ist (0.051); alle anderen lose, außer man fixiert sie (0.098)
        locked: isItemFixed(it, (parents.get(it.uid) ?? null) === null),
        off: !!it.off || twinOff,
        offByTwin: !it.off && twinOff,
        flip: !!it.flip,
        glass: !!it.glass,
        build: async () => (await import('@/render3d/asset-object')).buildAssetObject(a, it),
      });
    }
    scene.sync(items);
    // Bereiche: je zusammenhängendem Stück eine farbige Fläche
    const bands: SceneArea[] = [];
    for (const g of groups()) g.runs.forEach((r, k) => bands.push({
      key: `${g.area.id}#${k}`, color: g.area.color, uids: r,
      title: g.title, // 0.076: umbenannt = nur der Name (ohne „Bereich N“)
    }));
    scene.setAreas(bands);
  }

  // ---------- 3D ----------
  let disposed = false;
  void import('@/render3d/plant-scene').then(({ createPlantScene }) => {
    if (disposed) return;
    host.innerHTML = '';
    scene = createPlantScene(host, {
      // 0.058: Klick ins Leere schließt jede Leiste, Klick auf eine andere Maschine schließt ⊕/Tauschen
      onSelect: (uid) => {
        if (routeTap && uid) { routeTap(uid); scene?.select(null); return; }
        selected = uid; if (uid) fences.deselect(); if (strip && strip.kind !== 'add') openStrip(null); drawProject();
      },
      // 0.481 (Basti): dieselbe Maschine nochmals antippen öffnet Anschlusspunkte/Typ-Regel wieder (z. B. nach Esc)
      onReselect: () => { if (!routeTap) reshowTypePick(); },
      onCanvasClick: () => closeFloating(),
      // 0.338 (Basti): Spiegelung im 3D gezogen / angetippt
      onMirrorMove: (id, offset) => { if (project && !readOnly) persist({ ...project, mirrors: (project.mirrors ?? []).map((m) => (m.id === id ? { ...m, offset } : m)) }); },
      onMirrorPick: (id) => mirror.open(id),
      onMove: (moves, link) => applyMoves(moves, link),
      // 0.102: Nachrücken nach geänderten Maßen gehört zum selben Rückgängig-Schritt wie die Maße
      onResize: (moves) => {
        if (!project) return;
        const by = new Map(moves.map((m) => [m.uid, m.place]));
        persist({ ...project, items: project.items.map((x) => (by.has(x.uid) ? { ...x, place: by.get(x.uid)! } : x)) }, { history: false });
      },
      onAutoPlace: (uid, place, link) => updateItem(uid, { place, ...(link ? { parentPort: link.parentPort } : {}) }, { quiet: true, history: false }),
      onPlus: (target, title, anchor) => { openStrip({ kind: 'plus', target, title }); drawProject(); if (anchor) openQuick(target, anchor); },
      // 0.053: Element mit mehreren freien Punkten (egal wie sie heißen) – Liste aufklappen, der gewählte öffnet die passenden Maschinen
      onPlusGroup: (members, anchor) => {
        if (!scene) return;
        const at = scene.portTitle(members[0]).split(' · ')[0];
        void chooseFrom(anchor, `${members.length} freie Punkte an ${at} – welcher?`, targetChoices(members), members).then((i) => {
          if (i === null || !scene) return;
          const t = members[i];
          scene.pickPlus(t);
          openStrip({ kind: 'plus', target: t, title: scene.portTitle(t) });
          drawProject();
          openQuick(t, anchor);
        });
      },
      onTool: (uid, action) => tool(uid, action),
      onBackgroundMenu: (x, y, hold) => radial.open(x, y, hold),
      onBackgroundRelease: (x, y) => radial.release(x, y),
      onOriginPlus: () => { openStrip({ kind: 'add', cat: null }); drawProject(); },
      onDrop: (src, place, link) => { const g = maps().groups.get(src.id); if (g) void addGroup(g, place, link); else { const a = maps().byId.get(src.id); if (a) addItem(a, place, link); } },
      relate,
      display,
      panels,
      onPanels: (p) => Object.assign(panels, p),
      onMeasure: (on) => { $<HTMLButtonElement>('[data-action=measure]').setAttribute('aria-pressed', String(on)); },
      onMulti: (action, uids, anchor) => multiAction(action, uids, anchor),
      onBoxMode: (on) => {
        $<HTMLButtonElement>('[data-action=boxsel]').setAttribute('aria-pressed', String(on));
        if (on) toast('Rahmenauswahl an: Rahmen aufziehen – nach rechts = nur ganz drin, nach links = alles, was er berührt. Nochmal B = aus.', 'ok');
      },
      onLock: (uid, locked) => setFixed(uid, locked),
      onLockedTry: () => lockedHint(),
      onTagEdit: (uid, value) => setTag(uid, value),
      // 0.304 (Basti): ⓘ-Bubble – Karte mit Datenblatt und Clip der Maschine
      onInfo: (uid) => {
        const it = project?.items.find((x) => x.uid === uid);
        const a = it && maps().byId.get(it.assetId);
        if (!it || !a || !project) return;
        const label = itemLabels(project.items, maps().byId, catalog ?? undefined).get(uid) ?? '';
        void import('./info-card').then(({ openInfoCard }) => openInfoCard(a, label));
      },
      onReadOnlyTry: () => readOnlyHint(),
      isReadOnly: () => readOnly,
      groupOf: (uid) => project?.items.find((x) => x.uid === uid)?.groupRun?.name ?? null,
      updateOf: (uid) => {
        const id = project?.items.find((x) => x.uid === uid)?.assetId;
        const u = id ? updates().find((x) => x.id === id) : undefined;
        return u ? `Neuer Katalog-Stand (${[...changedParts(u.frozen, u.current), ...(u.parts?.length ? ['Bausteine (3D)'] : [])].join(', ') || 'Kleinigkeiten'}) – ansehen und übernehmen` : null;
      },
    });
    scene.setGrid(grid);
    backdrops.attach(scene);
    clouds.attach(scene);
    fences.attach(scene);
    hall.attach(scene);
    imports.attach(scene);
    walk.attach(scene);
    sub.attach(scene);
    mirror.attach(scene);
    if (selected) scene.select(selected);
    syncScene();
  });

  // ---------- Ändern, Rückgängig, Speichern ----------
  // 0.417 (Basti): jeder Schritt mit Text und Uhrzeit, Verlauf über ▾ neben den Pfeilen
  const undoPop = $('[data-undo-pop]'), undoListBtn = $<HTMLButtonElement>('[data-action=undo-list]');
  const undoStack: UndoStep[] = [];
  const redoStack: UndoStep[] = [];
  const stepName = (it: ProjectItem) => {
    const a = (it.assetId && (project?.frozen?.[it.assetId] ?? maps().byId.get(it.assetId))) || undefined;
    return a?.name ? (it.tag ? `${it.tag} ${a.name}` : a.name) : it.tag || 'Maschine';
  };
  const drawUndo = () => {
    const u = undoStack[undoStack.length - 1], r = redoStack[redoStack.length - 1];
    const ub = $<HTMLButtonElement>('[data-action=undo]'), rb = $<HTMLButtonElement>('[data-action=redo]');
    ub.disabled = !u; rb.disabled = !r;
    ub.title = u ? `Rückgängig: ${u.label} (Strg+Z)` : 'Rückgängig (Strg+Z) – noch nichts geändert';
    rb.title = r ? `Wiederholen: ${r.label} (Strg+Y)` : 'Wiederholen (Strg+Y)';
    $<HTMLButtonElement>('[data-action=undo-list]').disabled = !u && !r;
    if (!undoPop.hidden) drawUndoList();
  };
  let saveTimer = 0;
  let pending: Project | null = null;
  /** 0.328: letzter Stand vom Server (Grundlage fürs Zusammenführen) und ein neuerer, der während eigener Änderungen kam */
  let base: Project | null = null;
  let remoteNew: Project | null = null;
  /** 0.328 (Basti): eigene Änderungen mit einem zwischendurch angekommenen Stand vom Server zusammenführen */
  function mergedPending(q: Project): Project {
    const r = remoteNew;
    remoteNew = null;
    if (!r || !base) return q;
    const m = mergeProject(base, q, r);
    if (project === q) { project = m; drawProject(); }
    return m;
  }
  const persist = (p: Project, o: { quiet?: boolean; history?: boolean } = {}) => {
    // 0.128 Lesemodus: nichts speichern, Ansicht auf den gespeicherten Stand zurücksetzen
    if (readOnly) { readOnlyHint(); drawProject(); return; }
    if (project && o.history !== false) {
      const before = undoData(project), after = undoData(p);
      if (!sameData(before, after)) {
        const label = describeChange(before, after, stepName);
        const last = undoStack[undoStack.length - 1], now = Date.now();
        // Tippen in einem Feld o. Ä.: gleiche Änderung kurz hintereinander = ein Schritt
        if (last && last.label === label && now - last.at < 1200 && !redoStack.length) last.at = now;
        else undoStack.push({ data: before, label, at: now });
        if (undoStack.length > 100) undoStack.shift();
        redoStack.length = 0;
      }
    }
    drawUndo();
    // Kette fest speichern: jede Position kennt ihren Vorgänger (ältere Anlagen bekommen ihn hier)
    // Bereiche: jede Position kennt ihren Bereich, leere Bereiche fallen weg
    const st = normalizeAreas({ items: withParents(p.items), areas: p.areas ?? [] });
    p = { ...p, items: st.items, areas: st.areas };
    project = p;
    if (selected && !p.items.some((x) => x.uid === selected)) selected = null;
    drawProject();
    pending = p;
    edited = true;
    clearTimeout(saveTimer);
    if (saveState !== 'error') setSave('saving');
    saveTimer = window.setTimeout(() => { void writeNow(o.quiet).catch(() => {}); }, o.quiet ? 400 : 60);
  };
  /**
   * 0.465 (Basti): Speicherstand oben in der Leiste – gespeichert / speichert / nicht gespeichert. Klappt das Speichern
   * nicht (kein Netz, Server weg), bleibt der Stand vorgemerkt und wird von selbst wieder versucht (2 s, 4 s, 8 s … höchstens
   * alle 30 s, sofort sobald die Verbindung wieder da ist). Klick auf die Anzeige = jetzt speichern.
   */
  let saveState: 'ok' | 'saving' | 'error' = 'ok';
  /**
   * 0.466 (Basti): Speicherstand beim Schließen der Anlage (Zurück zur Übersicht, Tab/Browser zu) – nur wenn in dieser
   * Sitzung etwas geändert wurde, einmal je Sitzung. Je Anlage bleiben die letzten 3 (data/backups-repo.ts).
   */
  let edited = false, backedUp = false;
  function backupOnClose() {
    if (!edited || backedUp || readOnly || !project || project.groupDraft) return;
    backedUp = true;
    const p = project;
    void import('@/data/backups-repo').then((m) => m.writeBackup(p, myName())).catch((e) => console.warn('Rücksicherung fehlgeschlagen', e));
  }
  let savedAt = 0, saveErr = '', retryN = 0, retryTimer = 0;
  function setSave(st: typeof saveState) { saveState = st; drawSaveState(); }
  function drawSaveState() {
    const b = root.querySelector<HTMLButtonElement>('[data-save-state]');
    if (!b) return;
    const conn = connectionOk();
    const time = savedAt ? new Date(savedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
    const [st, text, title] = readOnly
      ? ['ro', 'Lesemodus', 'Lesemodus – jemand anderes bearbeitet diese Anlage. Hier wird nichts gespeichert.']
      : saveState === 'error'
        ? ['err', conn === false ? 'Keine Verbindung' : 'Nicht gespeichert', `Letzte Änderungen sind noch NICHT in der Datenbank${saveErr ? ` (${saveErr})` : ''}. Es wird automatisch weiter versucht – Klick = jetzt erneut versuchen.`]
        : saveState === 'saving'
          ? ['busy', 'Speichert …', 'Änderungen werden gerade in der Datenbank gespeichert.']
          : conn === false
            ? ['warn', 'Keine Verbindung', 'Keine Verbindung zur Datenbank – alles bis hier ist gespeichert, neue Änderungen werden nachgeholt, sobald sie wieder da ist.']
            : ['ok', 'Gespeichert', `Alles in der Datenbank gespeichert${time ? ` (zuletzt ${time} Uhr)` : ''}. Klick = jetzt speichern.`];
    b.dataset.s = st;
    b.title = title;
    b.setAttribute('aria-label', `Speicherstand: ${text}`);
    b.querySelector('[data-save-text]')!.textContent = text;
  }
  /** alles Vorgemerkte jetzt in die Datenbank; schlägt es fehl, bleibt es vorgemerkt und wird nachgeholt */
  async function writeNow(quiet = false): Promise<void> {
    clearTimeout(saveTimer);
    clearTimeout(retryTimer);
    const q0 = pending;
    pending = null;
    if (!q0) { if (saveState === 'saving') setSave('ok'); return; }
    const before = base;
    const q = mergedPending(q0);
    base = q;
    setSave('saving');
    try {
      await saveProject(q);
      retryN = 0; saveErr = ''; savedAt = Date.now();
      if (pending) setSave('saving'); else setSave('ok');
    } catch (e) {
      base = before;
      if (!pending) pending = q; // neuere Änderung enthält diese schon
      retryN++;
      saveErr = errorText(e);
      setSave('error');
      if (!quiet && retryN === 1) toast(`Speichern fehlgeschlagen: ${saveErr} – wird automatisch wiederholt.`, 'err');
      retryTimer = window.setTimeout(() => { void writeNow(true).catch(() => {}); }, Math.min(30_000, 2000 * 2 ** (retryN - 1)));
      throw e;
    }
  }
  /** 0.128: alles noch nicht Gespeicherte jetzt speichern (vor dem Übergeben an jemand anderen) */
  const flushSave = () => writeNow(true);
  /** 0.465 (Basti): Klick auf den Speicherstand = jetzt speichern (auch ohne Änderung – schreibt den Stand neu) */
  async function saveNow() {
    if (readOnly) { readOnlyHint(); return; }
    if (!project) return;
    if (!pending) pending = project;
    try { await writeNow(true); toast('Gespeichert', 'ok'); } catch { toast(`Nicht gespeichert: ${saveErr} – wird automatisch wiederholt.`, 'err'); }
  }
  /** 0.470 (Basti): Status der Datenbank-Verbindung eigene Anzeige – grün verbunden, rot getrennt (Änderungen warten dann) */
  function drawDbState() {
    const el = root.querySelector<HTMLElement>('[data-db-state]');
    if (!el) return;
    const c = connectionOk();
    const [st, text, title] = c === false
      ? ['err', 'Datenbank getrennt', 'Keine Verbindung zur Datenbank. Änderungen werden vorgemerkt und gespeichert, sobald sie wieder da ist.']
      : c === true
        ? ['ok', 'Datenbank verbunden', 'Verbindung zur Datenbank steht. Alle Änderungen werden live gespeichert und mit anderen abgeglichen.']
        : ['ro', 'Datenbank …', 'Verbindung zur Datenbank wird geprüft.'];
    el.dataset.s = st; el.title = title; el.setAttribute('aria-label', text);
    el.querySelector('[data-db-text]')!.textContent = text;
  }
  const offConn = onConnection((ok) => {
    drawDbState();
    if (ok && saveState === 'error' && pending) void writeNow(true).catch(() => {});
    else drawSaveState();
  });
  drawSaveState();
  drawDbState();
  /** noch nicht Gespeichertes: beim Schließen des Browsers nachfragen */
  const onBeforeUnload = (e: BeforeUnloadEvent) => { if (saveState === 'error' && pending) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onBeforeUnload);
  /** 0.328 (Basti): Tab/Fenster verlassen oder Seite schließen → alles sofort speichern (auch die Animation-Karte) */
  const onLeave = (e: Event) => {
    if (e.type === 'visibilitychange' && document.visibilityState !== 'hidden') return;
    animBar?.flush();
    void flushSave().catch(() => {});
    if (e.type === 'pagehide') backupOnClose();
  };
  document.addEventListener('visibilitychange', onLeave);
  window.addEventListener('pagehide', onLeave);
  // 0.465 (Basti): PA bauen ihre Bausteine aus dem eingefrorenen Stand dieser Anlage
  setPartOverride(() => project?.frozenParts);
  let roToldAt = 0;
  function readOnlyHint() {
    if (Date.now() - roToldAt < 3000) return;
    roToldAt = Date.now();
    toast('Lesemodus – jemand anderes bearbeitet diese Anlage gerade. Änderungen sind gesperrt.', 'err');
  }
  function updateItem(uid: string, patch: Partial<ProjectItem>, o?: { quiet?: boolean; history?: boolean }) {
    if (!project) return;
    persist({ ...project, items: project.items.map((x) => (x.uid === uid ? { ...x, ...patch } : x)) }, o);
  }
  /** Mehrere Positionen auf einmal verschieben (ein Schritt für Rückgängig); mit `link` hängt die erste an einen neuen Vorgänger */
  function applyMoves(moves: SceneMove[], link?: SceneLink) {
    if (!project || !moves.length) return;
    const by = new Map(moves.map((m) => [m.uid, m.place]));
    const head = moves[0].uid;
    persist({ ...project, items: project.items.map((x) => {
      const place = by.get(x.uid);
      if (!place) return x;
      return x.uid === head && link ? { ...x, place, parent: link.parent, parentPort: link.parentPort } : { ...x, place };
    }) });
  }
  /** 0.417: `n` Schritte zurück bzw. wieder vor – ein Speichervorgang */
  function undo(redo = false, n = 1) {
    if (!project || readOnly) return;
    const from = redo ? redoStack : undoStack, to = redo ? undoStack : redoStack;
    let cur = undoData(project), last: UndoStep | undefined, done = 0;
    for (let i = 0; i < n && from.length; i++) {
      last = from.pop()!;
      to.push({ data: cur, label: last.label, at: last.at });
      cur = last.data;
      done++;
    }
    if (!last) return;
    // 0.400: „Neuen Stand übernehmen“ lässt sich rückgängig machen (eingefrorene Stände gehören zum Schritt)
    persist(applyUndoData(project, cur), { history: false });
    scene?.select(selected);
    toast(done > 1 ? `${redo ? 'Wiederholt' : 'Rückgängig'}: ${done} Schritte` : `${redo ? 'Wiederholt' : 'Rückgängig'}: ${last.label}`, 'ok');
  }
  // ---------- 0.417 (Basti): Verlauf – Schritte nachvollziehen und zu einem Stand springen ----------
  const hhmm = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  function drawUndoList() {
    const fut = redoStack.map((s, j) => `<button type="button" class="undo-row fut" data-redo-to="${j}" title="Bis hierher wiederholen"><span class="ur-ic">${UI_ICONS.redo}</span><span class="ur-t">${esc(s.label)}</span><span class="ur-at">${hhmm(s.at)}</span></button>`);
    const past = undoStack.map((s, i) => `<button type="button" class="undo-row" data-undo-to="${i}" title="Diesen und alle späteren Schritte rückgängig machen"><span class="ur-ic">${UI_ICONS.undo}</span><span class="ur-t">${esc(s.label)}</span><span class="ur-at">${hhmm(s.at)}</span></button>`).reverse();
    undoPop.innerHTML = `<h4>Verlauf</h4>
      <div class="undo-list">${fut.join('')}<div class="undo-now"><span>● Aktueller Stand</span></div>${past.join('') || '<p class="muted small">Noch keine Änderung seit dem Öffnen.</p>'}</div>
      <p class="note">Antippen springt zu dem Stand <b>vor</b> diesem Schritt (oben = neuester). Gilt seit dem Öffnen der Anlage, bis zu 100 Schritte.</p>`;
  }
  const showUndoList = (open: boolean) => {
    undoPop.hidden = !open;
    undoListBtn.setAttribute('aria-expanded', String(open));
    if (open) drawUndoList();
  };
  undoListBtn.addEventListener('click', () => showUndoList(!!undoPop.hidden));
  undoPop.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-undo-to], [data-redo-to]');
    if (!b) return;
    if (b.dataset.undoTo !== undefined) undo(false, undoStack.length - Number(b.dataset.undoTo));
    else undo(true, redoStack.length - Number(b.dataset.redoTo));
  });
  const onUndoDocDown = (e: PointerEvent) => {
    if (!undoPop.hidden && !(e.target as HTMLElement).closest('[data-undo-menu]')) showUndoList(false);
  };
  document.addEventListener('pointerdown', onUndoDocDown, true);

  /** Hinweis, wenn man ein fixiertes Element bewegen will (höchstens alle paar Sekunden) */
  let lockedToldAt = 0;
  function lockedHint() {
    if (Date.now() - lockedToldAt < 4000) return;
    lockedToldAt = Date.now();
    toast('Dieses Element ist fixiert 🔒. Zum Verschieben im Lage-Menü oder in der Positionsliste auf 🔒 tippen.');
  }
  const isFirst = (it: ProjectItem) => (project ? (chainParents(project.items).get(it.uid) ?? null) === null : false);
  const isLocked = (it: ProjectItem) => isItemFixed(it, isFirst(it));
  /** 0.098: jedes Element fixieren oder lösen (erstes Element über `free`, alle anderen über `fixed`) */
  function setFixed(uid: string, fix: boolean) {
    const it = project?.items.find((x) => x.uid === uid);
    if (!it) return;
    const first = isFirst(it);
    updateItem(uid, first ? { free: fix ? undefined : true } : { fixed: fix ? true : undefined });
    const what = first ? 'Erstes Element' : itemLabels(project!.items, maps().byId, catalog ?? undefined).get(uid) || 'Element';
    toast(fix ? `${what} fixiert 🔒` : `${what} gelöst 🔓 – jetzt ziehen oder Werte eingeben.`, fix ? 'ok' : undefined);
  }

  // ---------- 0.298 (Basti): Aktionen für mehrere per Rahmen markierte Elemente ----------
  let multiUids: string[] = [];
  function multiAction(action: 'delete' | 'glass' | 'area' | 'twin', uids: string[], anchor: DOMRect) {
    if (!project) return;
    if (readOnly) { readOnlyHint(); return; }
    const set = new Set(uids.filter((u) => project!.items.some((x) => x.uid === u)));
    if (!set.size) return;
    // Fix 0.361: eine ausgewählte Maschine – Löschen und Bereich wie beim einzelnen Element
    const one = set.size === 1 ? [...set][0] : null;
    if (action === 'twin') makeTwin([...set]);
    else if (one && action === 'delete') tool(one, 'delete');
    else if (one && action === 'area') rowMenu(one, anchor);
    else if (action === 'glass') {
      const all = project.items.filter((x) => set.has(x.uid)).every((x) => x.glass);
      setGlassFor((it) => set.has(it.uid), !all);
    } else if (action === 'area') {
      multiUids = [...set];
      const gs = groups();
      openPop(`
        <div class="pop-title">${set.size} markierte in Bereich …</div>
        ${gs.map((g) => `<button type="button" class="pop-item" data-action="area-move-many" data-area="${esc(g.area.id)}" style="--c:${esc(g.area.color)}"><span class="dot"></span>${esc(g.title)}</button>`).join('')}
        ${gs.length ? '<hr />' : ''}
        <button type="button" class="pop-item" data-action="area-move-many" data-area="">＋ Neuer Bereich (nur die markierten)</button>`, anchor);
    } else {
      // wie einzelnes Löschen (0.042): Nachfolger bleiben stehen und hängen sich an den nächsten nicht gelöschten Vorgänger
      const parents = chainParents(project.items);
      const byUid = new Map(project.items.map((x) => [x.uid, x]));
      const up = (u: string): { parent: string | null; port?: string } => {
        let cur = u;
        let port = byUid.get(u)?.parentPort;
        let p = parents.get(cur) ?? null;
        while (p && set.has(p)) { port = byUid.get(p)?.parentPort; cur = p; p = parents.get(cur) ?? null; }
        return { parent: p, port };
      };
      const items = project.items.filter((x) => !set.has(x.uid)).map((x) => {
        const p = parents.get(x.uid) ?? null;
        if (!p || !set.has(p)) return x;
        const u = up(p);
        return { ...x, parent: u.parent, parentPort: u.port };
      });
      if (strip && strip.kind !== 'add') openStrip(null);
      selected = null;
      persist({ ...project, items });
      scene?.select(null);
      toast(`${set.size === 1 ? '1 Element' : `${set.size} Elemente`} gelöscht – Strg+Z holt ${set.size === 1 ? 'es' : 'sie'} zurück.`, 'ok');
    }
  }

  function tool(uid: string, action: ToolAction) {
    if (!project) return;
    const it = project.items.find((x) => x.uid === uid);
    if (!it) return;
    if (action === 'rotate' && isLocked(it)) { lockedHint(); return; }
    if (action === 'rotate') {
      // die Nachfolger schwenken mit (um den Nullpunkt des gedrehten Elements)
      if (!it.place) return;
      const to = { ...it.place, rot: normRot(it.place.rot + 90) };
      const parents = chainParents(project.items);
      const moves: SceneMove[] = [{ uid, place: to }];
      for (const u of followers(uid, parents)) {
        const f = project.items.find((x) => x.uid === u);
        if (f?.place) moves.push({ uid: u, place: carry(it.place, to, f.place) });
      }
      applyMoves(moves);
    } else if (action === 'duplicate') {
      // Kopie hängt direkt hinter dem Original (an dessen freiem Punkt)
      const copy: ProjectItem = { ...structuredClone(it), uid: newId('pos'), place: undefined, parent: uid, parentPort: undefined, free: undefined, fixed: undefined, groupRun: undefined, twin: undefined, loopTo: undefined, loopFrom: undefined };
      const i = project.items.indexOf(it);
      selected = copy.uid;
      persist({ ...project, items: [...project.items.slice(0, i + 1), copy, ...project.items.slice(i + 1)] });
      scene?.select(copy.uid);
    } else if (action === 'delete') {
      // 0.096 (Basti): danach ist das vorige Element in der Reihe aktiv (090 weg → 080, 040 weg → 030);
      // gibt es kein voriges (erstes gelöscht), wird das neue erste aktiv
      const at = project.items.indexOf(it);
      selected = (project.items[at - 1] ?? project.items[at + 1])?.uid ?? null;
      if (strip && strip.kind !== 'add') openStrip(null);
      // Nachfolger bleiben stehen (es entsteht eine Lücke) und hängen sich an den Vorgänger des gelöschten Elements;
      // ihr Maß gilt dann bis zu dessen Anschlusspunkt (Basti 0.042)
      const parents = chainParents(project.items);
      const up = parents.get(uid) ?? null;
      const by = new Map<string, Partial<ProjectItem>>();
      for (const c of project.items.filter((x) => parents.get(x.uid) === uid)) by.set(c.uid, { parent: up, parentPort: it.parentPort });
      // Rundlauf: Schleife zum gelöschten Element ist offen
      for (const x of project.items) if (x.loopTo === uid || x.loopFrom === uid) by.set(x.uid, { ...by.get(x.uid), loopTo: undefined, loopFrom: undefined });
      persist({ ...project, items: project.items.filter((x) => x.uid !== uid).map((x) => (by.has(x.uid) ? { ...x, ...by.get(x.uid) } : x)) });
      scene?.select(selected);
    } else if (action === 'twin') {
      makeTwin([uid]);
    } else if (action === 'group') {
      const b = document.querySelector<HTMLElement>('.ps-tools [data-tool="group"]');
      groupMenu(uid, (b ?? root).getBoundingClientRect());
    } else if (action === 'glass') {
      const b = document.querySelector<HTMLElement>('.ps-tools [data-tool="glass"]');
      glassMenu(uid, (b ?? root).getBoundingClientRect());
    } else if (action === 'loop') {
      const b = document.querySelector<HTMLElement>('.ps-tools [data-tool="loop"]');
      loopMenu(uid, (b ?? root).getBoundingClientRect());
    } else if (action === 'options' || action === 'params') openSettings(uid);
    else if (action === 'update') openUpdates(it.assetId);
    else if (action === 'swap') {
      const labels = itemLabels(project.items, maps().byId, catalog ?? undefined);
      openStrip({ kind: 'swap', uid, label: labels.get(uid) ?? '' });
    }
  }

  const actionHandlers: Record<string, (el: HTMLElement) => void> = {
    'close-strip': () => { setCollapsed(true); openStrip(null); drawProject(); },
    'expand-strip': () => { setCollapsed(false); openStrip(null); drawProject(); },
    remove: (el) => tool(el.dataset.uid!, 'delete'),
    lock: (el) => {
      const it = project?.items.find((x) => x.uid === el.dataset.uid);
      if (it) setFixed(it.uid, !isLocked(it));
    },
    select: (el) => { selected = el.dataset.uid!; scene?.select(selected); reshowTypePick(false); drawProject(); },
    'view-menu': () => showMenu(!!viewPop.hidden),
    // 0.383 (Basti): Positionen und Kapa auch oben in der Knopfleiste
    'fn-pos': () => dock.toggle('pos'),
    hub: () => dock.hub(true),
    'fn-anim': () => toggleAnim(),
    'radial-config': () => { showMenu(false); configureRadial(); },
    'save-now': () => { void saveNow(); },
    // 0.251: Aufstellung als Maschinengruppe speichern
    'save-group': () => {
      if (!project || !catalog) return;
      if (readOnly) { readOnlyHint(); return; }
      void flushSave().then(() => {
        if (!project || !catalog) return;
        const p = project;
        openSaveGroupDialog(p, catalog, (g) => {
          const cur = project;
          if (cur && (cur.groupDraft?.groupId !== g.id || cur.name !== g.name)) persist({ ...cur, name: g.name, groupDraft: { groupId: g.id } }, { quiet: true, history: false });
        });
      });
    },
    undo: () => undo(),
    redo: () => undo(true),
    fit: () => scene?.fitAll(),
    vr: () => enterVr(),
    mr: () => enterVr('ar'),
    measure: () => { if (scene) scene.setMeasure(!scene.measuring()); },
    boxsel: () => { if (scene) scene.setBoxMode(!scene.boxMode()); },
    window: () => window.open(location.href, '_blank', 'popup,width=1400,height=900'),
    offer: (el) => { void offerMenu(el); },
    drawing: () => { void openDrawing(); },
    'cad-export': () => { void cadExport(); },
    'offer-pics-all': (el) => {
      const on = el.dataset.on === '1';
      popEl.querySelectorAll<HTMLInputElement>('[data-offer-pic]').forEach((c) => { c.checked = on; });
    },
    'offer-go': () => {
      const withAreas = !!popEl.querySelector<HTMLInputElement>('[data-offer-areas]')?.checked;
      const checked = (sel: string) => !!popEl.querySelector<HTMLInputElement>(sel)?.checked;
      const parts = Object.fromEntries(OFFER_PARTS.map((x) => [x.key, checked(`[data-offer-part="${x.key}"]`)])) as Record<(typeof OFFER_PARTS)[number]['key'], boolean>;
      const withPics = parts.details && checked('[data-offer-pics]');
      const pics = new Set<string>();
      if (withPics) popEl.querySelectorAll<HTMLInputElement>('[data-offer-pic]').forEach((c) => { if (c.checked) pics.add(c.dataset.offerPic!); });
      const lists: Record<string, boolean> = {};
      popEl.querySelectorAll<HTMLInputElement>('[data-offer-list]').forEach((c) => { lists[c.dataset.offerList!] = c.checked; });
      const letterBox = popEl.querySelector<HTMLInputElement>('[data-offer-letter]');
      const letter = letterBox ? letterBox.checked : true;
      const langSel = popEl.querySelector<HTMLSelectElement>('[data-offer-lang]')?.value ?? '';
      const lang = isForeign(langSel) ? langSel : undefined;
      try {
        if (letterBox) localStorage.setItem(OFFER_LETTER_KEY, letter ? '1' : '0');
        localStorage.setItem(OFFER_LANG_KEY, lang ?? '');
        if (offerLayout) localStorage.setItem(OFFER_TPL_KEY, offerLayout.id);
        if (parts.details) localStorage.setItem(OFFER_PICS_KEY, withPics ? '1' : '0');
        const prev = loadOfferChoice();
        localStorage.setItem(OFFER_PARTS_KEY, JSON.stringify({ parts, lists: { ...prev.lists, ...lists } } satisfies OfferChoice));
      } catch { /* egal */ }
      // 0.430 (Basti): Zaun-Schalter auch im Angebotsfenster – gilt für die Anlage; Zaun-Bild folgt der neuen Position (fence:all ↔ je Zaun)
      // 0.431 (Basti): Montage/Elektrik/Fracht – gilt für die Anlage
      const ex = readExtras(popEl, project?.offerExtras);
      if (project && !readOnly && !sameExtras(ex, project.offerExtras)) persist({ ...project, offerExtras: ex });
      const asOneEl = popEl.querySelector<HTMLInputElement>('[data-offer-fence-asone]');
      if (asOneEl && project && !readOnly && asOneEl.checked !== (project.fenceAsOne !== false)) persist({ ...project, fenceAsOne: asOneEl.checked });
      if ([...pics].some((u) => u.startsWith('fence:'))) { pics.add('fence:all'); for (const f of project?.fences ?? []) pics.add(`fence:${f.id}`); }
      closePop();
      void makeOffer($<HTMLButtonElement>('[data-action=offer]'), { withAreas, pics, parts, letter, lang, lists: new Set(Object.keys(lists).filter((k) => lists[k])) });
    },
    // 0.464: Angebot-Vorschau (Karte) – war bis 0.463 über die Seitenleiste erreichbar
    'offer-live': () => { closePop(); dock.open('offer'); },
    'offer-all': (el) => {
      const on = el.dataset.on === '1';
      popEl.querySelectorAll<HTMLInputElement>('[data-offer-part], [data-offer-list]').forEach((c) => { c.checked = on; });
      syncOfferPop();
    },
    'line-info': () => lineInfo(),
    'catalog-updates': () => openUpdates(),
    'area-toggle': (el) => {
      const id = el.dataset.area!;
      if (areasClosed.has(id)) areasClosed.delete(id); else areasClosed.add(id);
      saveJson(AREAS_CLOSED_KEY, [...areasClosed]);
      drawProject();
    },
    'area-color': (el) => colorMenu(el.dataset.area!, (itemsEl.querySelector(`[data-area-head="${CSS.escape(el.dataset.area!)}"] .area-dot`) ?? el).getBoundingClientRect()),
    'area-set-color': (el) => { setAreas(editArea(areaState(), el.dataset.area!, { color: el.dataset.color! })); closePop(); },
    'area-menu': (el) => areaMenu(el.dataset.area!, el.getBoundingClientRect()),
    'area-rename': (el) => { closePop(); startRename(el.dataset.area!); },
    'area-dissolve': (el) => { closePop(); setAreas(dissolveArea(areaState(), el.dataset.area!)); },
    // 0.251 Maschinengruppe in der Anlage
    'group-menu': (el) => groupMenu(el.dataset.uid!, el.getBoundingClientRect()),
    // 0.356 (Basti): Spiegel-Varianten
    'twin-make': (el) => { closePop(); makeTwin([el.dataset.uid!]); },
    'twin-menu': (el) => twinMenu(el.dataset.set!, el.getBoundingClientRect()),
    'twin-show': (el) => { if (readOnly) { readOnlyHint(); return; } const keep = !popEl.hidden; setTwinShow(el.dataset.set!, el.dataset.show as TwinShow); if (keep) closePop(); },
    'twin-replace': (el) => { closePop(); if (readOnly) { readOnlyHint(); return; } twinReplace(el.dataset.set!); },
    'twin-drop': (el) => { closePop(); if (readOnly) { readOnlyHint(); return; } twinDrop(el.dataset.set!); },
    'group-delete': (el) => { closePop(); deleteGroup(el.dataset.run!); },
    'group-swap': (el) => {
      closePop();
      const it = project?.items.find((x) => x.groupRun?.run === el.dataset.run);
      if (it?.groupRun) openStrip({ kind: 'swapGroup', run: it.groupRun.run, label: it.groupRun.name });
      drawProject();
    },
    'group-select': (el) => {
      closePop();
      const list = project ? runItems(project.items, el.dataset.run!) : [];
      itemsEl.querySelectorAll<HTMLElement>('[data-row]').forEach((r) => r.classList.toggle('grp-mark', list.some((x) => x.uid === r.dataset.row)));
      if (list[0]) { selected = list[list.length - 1].uid; scene?.select(selected); }
      posShow(true);
    },
    'group-forget': (el) => {
      closePop();
      if (!project) return;
      const run = el.dataset.run!;
      persist({ ...project, items: project.items.map((x) => (x.groupRun?.run === run ? { ...x, groupRun: undefined } : x)) });
      toast('Gruppe aufgelöst – die Maschinen bleiben als Einzelmaschinen stehen');
    },
    // 0.273 gläsern
    'loop-set': (el) => {
      closePop();
      if (readOnly) { readOnlyHint(); return; }
      updateItem(el.dataset.uid!, { loopTo: el.dataset.target! });
      toast('Kreis geschlossen ↺ – der Stamm kommt dort wieder rein.', 'ok');
    },
    'loop-open': (el) => {
      closePop();
      if (readOnly) { readOnlyHint(); return; }
      updateItem(el.dataset.uid!, { loopTo: undefined, loopFrom: undefined });
      toast('Schleife geöffnet – Strg+Z holt sie zurück.');
    },
    'loop-from': (el) => {
      if (readOnly) { closePop(); readOnlyHint(); return; }
      updateItem(el.dataset.uid!, { loopFrom: el.dataset.from! });
      loopPickAll = true;
      const b = document.querySelector<HTMLElement>('.ps-tools [data-tool="loop"]');
      loopMenu(el.dataset.uid!, (b ?? root).getBoundingClientRect());
    },
    'loop-from-pick': (el) => {
      loopFromAll = true;
      const b = document.querySelector<HTMLElement>('.ps-tools [data-tool="loop"]');
      loopMenu(el.dataset.uid!, (b ?? root).getBoundingClientRect());
    },
    'loop-pick': (el) => {
      loopPickAll = true;
      const b = document.querySelector<HTMLElement>('.ps-tools [data-tool="loop"]');
      loopMenu(el.dataset.uid!, (b ?? root).getBoundingClientRect());
    },
    'glass-one': (el) => { closePop(); const it = project?.items.find((x) => x.uid === el.dataset.uid); if (it) setGlassFor((x) => x.uid === it.uid, !it.glass); },
    'glass-kind': (el) => { closePop(); glassKind(el.dataset.kind!, el.dataset.on === '1'); },
    'glass-none': () => { closePop(); setGlassFor(null, false); },
    'glass-all': () => { const full = !!project?.items.length && project.items.every((x) => x.glass) && (project.fences ?? []).filter((f) => fenceArea(f)).every((f) => f.glass); setGlassFor(null, !full, (f) => !!fenceArea(f)); },
    'area-split': (el) => { closePop(); setAreas(splitAt(areaState(), el.dataset.uid!, () => newId('ber'))); },
    'area-move-many': (el) => { closePop(); if (multiUids.length) setAreas(moveManyToArea(areaState(), multiUids, el.dataset.area || null, () => newId('ber'))); },
    'area-move': (el) => { closePop(); setAreas(moveToArea(areaState(), el.dataset.uid!, el.dataset.area || null, () => newId('ber'))); },
  };
  const offActions = onAction(root, actionHandlers);

  /** 0.144 Animation – ab 0.175 (Basti) immer da: Seitenfenster „Kapa / Animation“, kein Knopf oben mehr */
  let animBar: import('./animation-bar').AnimationBar | null = null;
  let animOpening = false;
  async function ensureAnimation() {
    if (animBar || !scene || !catalog || !project || animOpening || disposed) return;
    animOpening = true;
    try {
      const { openAnimation } = await import('./animation-bar');
      if (disposed || !scene) return;
      animBar = await openAnimation({
        host: plant,
        scene,
        stored: () => ({ sim: project?.sim, line: project?.line }),
        // Rundlauf: Schlüssel „uid#2“ = dieselbe Maschine im 2. Durchgang des Fahrwegs (eigene Funktionen, kein Katalog-Vorschlag)
        ownProcess: (key) => {
          const { uid, pass } = splitKey(key);
          const it = project?.items.find((x) => x.uid === uid);
          return pass > 1 ? it?.passProcess?.[pass] : it?.process;
        },
        catalogProcess: (key) => {
          const { uid, pass } = splitKey(key);
          const it = pass > 1 ? undefined : project?.items.find((x) => x.uid === uid);
          return it ? maps().byId.get(it.assetId)?.process : undefined;
        },
        // 0.145: Funktionen + Maße nur in dieser Anlage; Hinzufügen/Entfernen ist rückgängig machbar, Werte tippen nicht (sonst je Taste ein Schritt)
        setOwnProcess: (key, proc, structural) => {
          const { uid, pass } = splitKey(key);
          if (pass === 1) { updateItem(uid, { process: proc }, { quiet: true, history: structural }); return; }
          const it = project?.items.find((x) => x.uid === uid);
          const next = { ...(it?.passProcess ?? {}) };
          if (proc) next[pass] = proc; else delete next[pass];
          updateItem(uid, { passProcess: Object.keys(next).length ? next : undefined }, { quiet: true, history: structural });
        },
        toCatalog: (key, proc) => processToCatalog(splitKey(key).uid, proc),
        labelOf: (key) => {
          const { uid, pass } = splitKey(key);
          const it = project?.items.find((x) => x.uid === uid);
          const a = it ? maps().byId.get(it.assetId) : undefined;
          const tag = project && catalog ? itemLabels(project.items, maps().byId, catalog ?? undefined).get(uid) : '';
          return ([tag, a ? displayName(a) : ''].filter(Boolean).join(' · ') || uid) + (pass > 1 ? ` · Durchgang ${pass}` : '');
        },
        allMachines: () => (project ? machineList(project) : []),
        loopSkip: () => (project ? loopUids(project.items) : new Set<string>()),
        route: {
          steps: (taps) => (project ? routePath(project.items, taps) : []),
          pick: (tap) => {
            const was = !!routeTap;
            routeTap = tap;
            root.classList.toggle('route-drawing', !!tap);
            if (tap && !was) {
              if (selected) { selected = null; scene?.select(null); drawProject(); }
              toast('🧭 Fahrweg: im 3D die Elemente der Reihe nach antippen – nochmal dasselbe = nochmal durch den Kreis.');
            }
          },
          show: (steps) => void drawRoute(steps),
          setShift: (uid, mm) => {
            if (readOnly) return;
            updateItem(uid, { xferShift: mm ? Math.round(mm) : undefined }, { quiet: true, history: true });
          },
          setZShift: (uid, mm) => {
            if (readOnly) return;
            updateItem(uid, { zShift: mm ? Math.round(mm) : undefined }, { quiet: true, history: true });
          },
          stations: (taps, flow, shifts, zShifts) => routeStationsOf(taps, flow, shifts, zShifts),
        },
        readOnly: () => readOnly,
        categoryOf: (key) => { const it = project?.items.find((x) => x.uid === splitKey(key).uid); return it ? maps().byId.get(it.assetId)?.category : undefined; },
        // Lesemodus: Werte gelten nur hier, gespeichert wird nichts
        save: (sim) => { if (project && !readOnly) persist({ ...project, sim }, { quiet: true, history: false }); },
        capaPdf: (rep) => void capaPdf(rep),
        dock,
        onClose: () => { animBar = null; },
      });
    } finally { animOpening = false; }
  }

  /** 0.190 (Basti): Kapazität als eigenes PDF (Knopf im Reiter 📊 Kapazität) */
  async function capaPdf(rep: import('@/domain/simulation/capa-report').CapaReport) {
    if (!project || !catalog) return;
    toast('Kapazität wird erstellt …');
    try {
      const { offerHead } = await import('@/domain/offer');
      const { downloadCapaPdf } = await import('./offer-pdf');
      const head = offerHead(project.name, project.line, catalog.lineFields, catalog.lineLayout);
      const name = `Kapazität ${project.name}`.replace(/[\\/:*?"<>|]+/g, '-').trim();
      await downloadCapaPdf({ plantName: project.name, head, capa: rep }, `${name}.pdf`);
      toast('Kapazität heruntergeladen.', 'ok');
    } catch (e) {
      toast(`Kapazität fehlgeschlagen: ${errorText(e)}`, 'err');
    }
  }

  /**
   * 0.146: Funktionen + Maße einer Position als neuen Vorschlag in den Katalog (Admin → Bearbeitung).
   * Den Katalog darf nur der Admin ändern – alle anderen bekommen einen Hinweis.
   */
  async function processToCatalog(uid: string, proc: ProcessDef): Promise<boolean> {
    const it = project?.items.find((x) => x.uid === uid);
    const a = it ? maps().byId.get(it.assetId) : undefined;
    if (!a) return false;
    const n = proc.steps.length;
    const what = `${kennung(a)}: ${n} ${n === 1 ? 'Funktion' : 'Funktionen'}`;
    const save = async () => {
      await patchAsset(a.id, (x) => ({ ...x, process: proc.steps.length ? proc : undefined }));
      toast(`Im Katalog übernommen (${what}). Neue Anlagen starten mit diesen Werten.`);
    };
    if (isAdmin()) {
      if (!confirm(`Als neuen Vorschlag in den Katalog übernehmen?\n${what}\n\nAndere Anlagen bekommen es als Katalog-Update angeboten.`)) return false;
      try { await save(); return true; } catch (e) { toast(`Speichern fehlgeschlagen: ${errorText(e)}`, 'err'); return false; }
    }
    toast('Den Katalog darf nur der Admin ändern.', 'err');
    return false;
  }

  /** 0.485: fürs VR geladen (Preis/Optionen je Position) */
  let vrOffer: { mod: typeof import('@/domain/offer') | null; offer: import('@/domain/offer').Offer | null } = { mod: null, offer: null };
  /**
   * 0.484/0.485 (Basti): Infotafel in VR – Kurzzeichen, Name, Position, Kennung, Maße, Preis, NGO/GO,
   * Datenblätter (PDF als Bild) und Clips (hochgeladene Videos spielen, Links nur am PC)
   */
  function vrInfo(uid: string, vo?: { customer?: boolean }): VrInfo | null {
    const cust = !!vo?.customer; // 0.491: Kundenmodus – ohne Preise und Maschinencodes
    const p = project;
    const it = p?.items.find((x) => x.uid === uid);
    const { byId } = maps();
    const a = it && byId.get(it.assetId);
    if (!p || !it || !a) return null;
    const tag = itemLabels(p.items, byId, catalog ?? undefined).get(uid) ?? '';
    if (vrOffer.mod && !vrOffer.offer && catalog) vrOffer.offer = vrOffer.mod.buildOffer(p.items, catalog);
    const op = vrOffer.offer?.positions.find((x) => x.uid === uid);
    const pos = op?.pos ?? positionNumbers(p.items, (x) => byId.has(x.assetId)).get(uid)?.pos;
    const d = a.dims;
    const mm = (v: number) => Math.round(v).toLocaleString('de-DE');
    const lines = [
      pos ? `Position ${pos}` : '',
      `Kennung: ${kennung(a)}`,
      op?.code && !cust ? `Maschinencode: ${op.code}` : '',
      op?.specs ? firstLine(op.specs) : d ? `Maße L × B × H: ${mm(d.laenge)} × ${mm(d.breite)} × ${mm(d.hoehe)} mm` : '',
    ].filter(Boolean);
    const options = (op?.accessories ?? []).map((x) => `${x.go ? 'GO' : x.art}: ${firstLine(x.text)}${x.price && !cust ? ` · ${formatEuro(x.price)}` : ''}`);
    const price = op && !cust ? `Preis: ${formatEuro(op.total)}` : undefined;
    if (op?.accessoryPrice && !cust) lines.push(`Maschine ${formatEuro(op.machinePrice)} + Optionen ${formatEuro(op.accessoryPrice)}`);
    const fileUrl = (path: string) => import('@/data/model-storage').then((m) => m.fileUrl(path));
    const media: VrMedia[] = [
      ...(a.sheets ?? []).map((sh): VrMedia => ({
        kind: 'image',
        name: sh.fileName.replace(/\.(pdf|jpe?g|png|webp)$/i, ''),
        url: sh.mime === 'application/pdf'
          ? async () => {
            const url = await fileUrl(sh.path);
            const { pdfPageImage } = await import('@/ui/pdf-thumb');
            return pdfPageImage(`vr:${sh.path}`, () => fetch(url).then((r) => r.blob()), 0, 1400);
          }
          : () => fileUrl(sh.path),
      })),
      ...(a.clips ?? []).map((c): VrMedia => {
        if (c.path) return { kind: 'video', name: c.title, url: () => fileUrl(c.path!) };
        const play = c.url ? clipPlay(c.url) : null;
        return play?.kind === 'video' ? { kind: 'video', name: c.title, url: async () => play.src } : { kind: 'link', name: c.title, url: async () => null };
      }),
    ];
    return {
      title: `${firstLine(tag) ? `${firstLine(tag)} · ` : ''}${firstLine(displayName(a))}`,
      sub: [op?.subtitle, it.groupRun?.name ? `Gruppe: ${it.groupRun.name}` : ''].filter(Boolean).join(' · ') || undefined,
      lines,
      price,
      options,
      media,
    };
  }

  let vrCapa: { at: number; v: { label: string; value: string }[] | null } = { at: 0, v: null };
  /** 0.485: VR-Menü – Animation steuern, Kapa der Anlage */
  const vrHooks: VrHooks = {
    info: vrInfo,
    // 0.502 (Basti): Positionsmanager in der Brille – Bereiche + Maschinen mit Positionsnummer, Kurzzeichen, Name
    positions: () => {
      const p = project;
      if (!p) return { areas: [], items: [] };
      const { byId } = maps();
      const labels = itemLabels(p.items, byId, catalog ?? undefined);
      const nums = positionNumbers(p.items, (x) => byId.has(x.assetId));
      const areas = areaGroups(p.items, p.areas ?? []);
      const areaBy = new Map<string, string>();
      for (const g of areas) for (const u of g.uids) areaBy.set(u, g.area.id);
      return {
        areas: areas.map((g) => ({ id: g.area.id, name: g.title, color: g.area.color })),
        items: p.items.filter((it) => byId.has(it.assetId)).map((it) => {
          const a = byId.get(it.assetId)!;
          return { uid: it.uid, label: `${nums.get(it.uid)?.pos ?? ''} ${labels.get(it.uid) ?? ''} ${displayName(a)}`.replace(/\s+/g, ' ').trim(), area: areaBy.get(it.uid) };
        }),
      };
    },
    anim: () => {
      const b = animBar;
      if (!b) return null;
      return { playing: b.vr.playing, play: b.vr.play, reset: () => b.reset(), tempo: b.vr.tempo, step: b.vr.step, ride: b.vr.ride, riding: b.vr.riding, rideAt: b.vr.rideAt, settings: b.vr.settings, nudge: (k, d) => b.vr.nudge(k as Parameters<typeof b.vr.nudge>[0], d) };
    },
    animOpen: () => { void ensureAnimation(); },
    // 0.491: Rundgang-Stationen in der Anlage (Lesemodus = nur ansehen)
    tour: () => project?.vrTour ?? [],
    // 0.498: mehrere Personen in derselben Anlage (Name wie beim Soft Lock)
    people: {
      name: myName() || 'Gast',
      sync: async (me, leave) => {
        if (!project) return [];
        const { presenceSync } = await import('@/data/presence');
        return presenceSync(project.id, me, leave);
      },
    },
    // 0.494: Notizen/Fotos aus der VR
    notes: () => project?.vrNotes ?? [],
    get addNote() {
      return readOnly ? undefined : async (n: { at: [number, number, number]; tag: VrNoteTag; text: string; photo: Blob | null }) => {
        if (!project) return;
        const pid = project.id;
        const { uploadProjectPhoto } = await import('@/data/model-storage');
        const photo = n.photo ? await uploadProjectPhoto(pid, n.photo, `VR-Notiz ${new Date().toLocaleString('de-DE')}.jpg`) : undefined;
        if (!project || project.id !== pid) return;
        const note: VrNote = { id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, at: n.at, tag: n.tag, createdAt: Date.now(), ...(n.text ? { text: n.text } : {}), ...(photo ? { photo } : {}) };
        persist({ ...project, vrNotes: [...(project.vrNotes ?? []), note] }, { quiet: true, history: false });
      };
    },
    // 0.501 (Basti): Notizen in der VR bearbeiten, aus-/einblenden, löschen
    get updateNote() {
      return readOnly ? undefined : async (id: string, patch: { tag?: VrNoteTag; text?: string; hidden?: boolean; photo?: Blob | null }) => {
        if (!project) return;
        const pid = project.id;
        const { uploadProjectPhoto, deleteProjectPhoto } = await import('@/data/model-storage');
        const photo = patch.photo ? await uploadProjectPhoto(pid, patch.photo, `VR-Notiz ${new Date().toLocaleString('de-DE')}.jpg`) : undefined;
        if (!project || project.id !== pid) return;
        const old = project.vrNotes?.find((x) => x.id === id);
        if (!old) return;
        const { photo: _p, ...rest } = patch;
        const n: VrNote = { ...old, ...rest, ...(photo ? { photo } : {}) };
        if (patch.text !== undefined && !patch.text) delete n.text;
        if (!n.hidden) delete n.hidden;
        if (photo && old.photo) void deleteProjectPhoto(old.photo);
        persist({ ...project, vrNotes: (project.vrNotes ?? []).map((x) => (x.id === id ? n : x)) }, { quiet: true, history: false });
      };
    },
    get deleteNote() {
      return readOnly ? undefined : async (id: string) => {
        if (!project) return;
        const n = project.vrNotes?.find((x) => x.id === id);
        if (!n) return;
        if (n.photo) { const { deleteProjectPhoto } = await import('@/data/model-storage'); void deleteProjectPhoto(n.photo); }
        if (!project) return;
        persist({ ...project, vrNotes: (project.vrNotes ?? []).filter((x) => x.id !== id) }, { quiet: true, history: false });
      };
    },
    // 0.501 (Basti): Maße aus der VR bleiben gespeichert
    measures: () => project?.vrMeasures ?? [],
    get saveMeasures() {
      return readOnly ? undefined : (list: VrMeasureRec[]) => { if (project) persist({ ...project, vrMeasures: list }, { quiet: true, history: false }); };
    },
    // 0.496 (Basti): Planen in der VR – verschieben/drehen wie am PC (Nachfolger wandern mit), ein Rückgängig-Schritt je Bewegung
    get plan() {
      if (readOnly) return undefined;
      return {
        followers: (uid: string) => (project ? followers(uid, chainParents(project.items)) : []),
        place: (uid: string) => project?.items.find((x) => x.uid === uid)?.place ?? null,
        move: (uid: string, dx: number, dy: number, rot: number) => {
          const it = project?.items.find((x) => x.uid === uid);
          if (!project || !it?.place) return;
          const from = it.place;
          const to = { x: from.x + dx, y: from.y + dy, z: from.z, rot: normRot(from.rot + rot) };
          const fol = followers(uid, chainParents(project.items));
          const moves: SceneMove[] = [{ uid, place: to }];
          for (const u of fol) { const f = project.items.find((x) => x.uid === u); if (f?.place) moves.push({ uid: u, place: carry(from, to, f.place) }); }
          applyMoves(moves);
        },
      };
    },
    get saveTour() {
      return readOnly ? undefined : (list: VrStation[]) => { if (project) persist({ ...project, vrTour: list }, { quiet: true, history: false }); };
    },
    // Kapa-Rechnung höchstens alle 3 s (das Menü zeichnet sich zweimal pro Sekunde neu)
    capa: () => {
      const now = performance.now();
      if (now - vrCapa.at > 3000) vrCapa = { at: now, v: animBar?.capa()?.kpis.map((k) => ({ label: k.label, value: k.value })) ?? null };
      return vrCapa.v;
    },
  };

  /**
   * 0.483 (Basti): VR-Begehung – Anlage in der Brille (Meta Quest 3/3S) per WebXR. Die Anfrage an die Brille
   * muss direkt aus dem Klick kommen, darum ohne Warten davor.
   */
  function enterVr(mode: 'vr' | 'ar' = 'vr') {
    if (!scene) return;
    if (!project?.items.length) { toast('In VR ansehen: erst Maschinen in die Anlage setzen'); return; }
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr || !window.isSecureContext) {
      toast('In VR ansehen geht nur in einer VR-Brille: diese Seite im Browser der Meta Quest öffnen und dort den Knopf drücken', 'err');
      return;
    }
    const btn = root.querySelector<HTMLButtonElement>(`[data-action="${mode === 'ar' ? 'mr' : 'vr'}"]`);
    if (btn) btn.disabled = true;
    toast(mode === 'ar' ? 'Mixed Reality startet – Brille aufsetzen …' : 'VR startet – Brille aufsetzen …');
    scene.enterVr(() => { if (btn) btn.disabled = false; }, (t, k) => toast(t, k), vrHooks, mode).catch((e: unknown) => {
      if (btn) btn.disabled = false;
      const msg = e instanceof Error ? e.message : String(e);
      toast(/NotSupported|not supported|kein WebXR/i.test(msg)
        ? (mode === 'ar' ? 'Mixed Reality: dieser Browser kann kein Passthrough – bitte im Browser der Meta Quest öffnen' : 'In VR ansehen: dieser Browser kann kein VR – bitte im Browser der Meta Quest öffnen')
        : `VR konnte nicht starten: ${msg}`, 'err');
    });    // nach der Anfrage an die Brille: Angebots-Rechnung für Preis/Optionen auf den Tafeln nachladen
    vrOffer = { mod: null, offer: null };
    void import('@/domain/offer').then((m) => { vrOffer.mod = m; });
  }

  /**
   * 0.494 (Basti): VR-Notizen – Liste mit Foto, „Zeigen“ springt im 3D zur Stelle, Löschen.
   * 0.501: Art/Text ändern, aus-/einblenden (in der Brille), dazu die gespeicherten VR-Maße.
   */
  async function openVrNotes() {
    const { VR_NOTE_TAGS, VR_NOTE_ORDER, noteTitle } = await import('@/domain/vr-notes');
    const { measureLength } = await import('@/domain/vr-measures');
    const { projectPhotoUrl, deleteProjectPhoto } = await import('@/data/model-storage');
    const list = () => [...(project?.vrNotes ?? [])].sort((a, b) => b.createdAt - a.createdAt);
    const mlist = () => project?.vrMeasures ?? [];
    const when = (t: number) => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const mm = (v: number) => `${Math.round(v).toLocaleString('de-DE')} mm`;
    const title = () => `VR-Notizen (${list().length}) & Maße (${mlist().length})`;
    const body = () => {
      const l = list(), ms = mlist();
      const notes = !l.length
        ? '<p class="muted">Noch keine Notizen. In der VR-Brille: Ring öffnen → 📝 → mit der rechten Hand auf eine Stelle zeigen und pinchen.</p>'
        : `<div class="vrn-list">${l.map((n) => `
        <div class="vrn-row${n.hidden ? ' vrn-off' : ''}" data-note="${esc(n.id)}" style="--vrn:${(VR_NOTE_TAGS[n.tag] ?? VR_NOTE_TAGS.info).color}">
          ${n.photo ? `<a class="vrn-img" data-photo="${esc(n.id)}" target="_blank" rel="noopener"><img alt="Foto der Notiz" /></a>` : '<span class="vrn-img vrn-noimg">kein Foto</span>'}
          <div class="vrn-t"><b>${esc(noteTitle(n))}${n.hidden ? ' <small class="muted">(ausgeblendet)</small>' : ''}</b><small class="muted">${esc(when(n.createdAt))} · X ${Math.round(n.at[0])} · Y ${Math.round(n.at[1])} · Z ${Math.round(n.at[2])}</small>
            ${readOnly ? '' : `<span class="vrn-edit"><select data-tag="${esc(n.id)}" aria-label="Art der Notiz">${VR_NOTE_ORDER.map((t) => `<option value="${t}"${t === n.tag ? ' selected' : ''}>${VR_NOTE_TAGS[t].icon} ${esc(VR_NOTE_TAGS[t].label)}</option>`).join('')}</select>
            <button type="button" class="btn" data-text="${esc(n.id)}">Text ändern</button></span>`}</div>
          <div class="vrn-btns">
            <button type="button" class="btn" data-show="${esc(n.id)}">Zeigen</button>
            ${readOnly ? '' : `<button type="button" class="btn" data-hide="${esc(n.id)}">${n.hidden ? 'Einblenden' : 'Ausblenden'}</button>
            <button type="button" class="btn danger" data-del="${esc(n.id)}">Löschen</button>`}
          </div>
        </div>`).join('')}</div>`;
      const measures = !ms.length
        ? '<p class="muted">Noch keine Maße. In der VR-Brille: Ring öffnen → 📏 → zwei Punkte anpeilen und pinchen. Maße bleiben dann gespeichert.</p>'
        : `<div class="vrn-list">${ms.map((m, i) => `
        <div class="vrn-row vrm-row${m.hidden ? ' vrn-off' : ''}" style="--vrn:#eab308">
          <div class="vrn-t"><b>Maß ${i + 1}: ${esc(mm(measureLength(m)))}${m.hidden ? ' <small class="muted">(ausgeblendet)</small>' : ''}</b><small class="muted">${esc(when(m.createdAt))} · ΔX ${esc(mm(Math.abs(m.b[0] - m.a[0])))} · ΔY ${esc(mm(Math.abs(m.b[1] - m.a[1])))} · ΔZ ${esc(mm(Math.abs(m.b[2] - m.a[2])))}</small></div>
          <div class="vrn-btns">
            <button type="button" class="btn" data-mshow="${esc(m.id)}">Zeigen</button>
            ${readOnly ? '' : `<button type="button" class="btn" data-mhide="${esc(m.id)}">${m.hidden ? 'Einblenden' : 'Ausblenden'}</button>
            <button type="button" class="btn danger" data-mdel="${esc(m.id)}">Löschen</button>`}
          </div>
        </div>`).join('')}</div>`;
      return `<h3 class="vrn-h">📝 Notizen</h3>${notes}<h3 class="vrn-h">📏 Maße</h3>${measures}`;
    };
    const dlg = openDialog({ title: title(), body: body(), wide: true });
    const fill = () => {
      const b = dlg.querySelector<HTMLElement>('.dlg-body');
      if (!b) return;
      b.innerHTML = body();
      dlg.querySelector('.dlg-head h2')!.textContent = title();
      for (const n of list()) {
        if (!n.photo) continue;
        const a = b.querySelector<HTMLAnchorElement>(`[data-photo="${CSS.escape(n.id)}"]`);
        void projectPhotoUrl(n.photo).then((u) => { if (a) { a.href = u; a.querySelector('img')!.src = u; } }).catch(() => {});
      }
    };
    fill();
    const setNote = (id: string, f: (n: VrNote) => VrNote) => {
      if (!project || readOnly) return;
      persist({ ...project, vrNotes: (project.vrNotes ?? []).map((x) => (x.id === id ? f(x) : x)) }, { quiet: true, history: false });
      fill();
    };
    const setMeasures = (f: (l: VrMeasureRec[]) => VrMeasureRec[]) => {
      if (!project || readOnly) return;
      persist({ ...project, vrMeasures: f(project.vrMeasures ?? []) }, { quiet: true, history: false });
      fill();
    };
    dlg.addEventListener('change', (e) => {
      const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('[data-tag]');
      if (sel?.dataset.tag) setNote(sel.dataset.tag, (n) => ({ ...n, tag: sel.value as VrNoteTag }));
    });
    dlg.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const d = (k: string) => t.closest<HTMLElement>(`[data-${k}]`)?.getAttribute(`data-${k}`) ?? null;
      const show = d('show'), del = d('del'), hide = d('hide'), txt = d('text');
      const mshow = d('mshow'), mhide = d('mhide'), mdel = d('mdel');
      if (show) {
        const n = project?.vrNotes?.find((x) => x.id === show);
        if (n && scene) scene.zoomToPoint(n.at);
      } else if (hide) setNote(hide, (n) => { const { hidden, ...r } = n; return hidden ? r : { ...r, hidden: true }; });
      else if (txt) {
        const n = project?.vrNotes?.find((x) => x.id === txt);
        if (!n) return;
        const v = prompt('Text der Notiz', n.text ?? '');
        if (v === null) return;
        setNote(txt, (x) => { const { text: _t, ...r } = x; return v.trim() ? { ...r, text: v.trim() } : r; });
      } else if (del && project && !readOnly) {
        const n = project.vrNotes?.find((x) => x.id === del);
        if (!n || !confirm(`Notiz löschen?\n${noteTitle(n)}`)) return;
        if (n.photo) void deleteProjectPhoto(n.photo);
        persist({ ...project, vrNotes: (project.vrNotes ?? []).filter((x) => x.id !== del) }, { quiet: true, history: false });
        fill();
      } else if (mshow) {
        const m = mlist().find((x) => x.id === mshow);
        if (m && scene) scene.zoomToPoint([(m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2, (m.a[2] + m.b[2]) / 2], Math.max(2000, measureLength(m) / 2 + 500));
      } else if (mhide) setMeasures((l) => l.map((m) => { if (m.id !== mhide) return m; const { hidden, ...r } = m; return hidden ? r : { ...r, hidden: true }; }));
      else if (mdel) {
        const i = mlist().findIndex((x) => x.id === mdel);
        if (i < 0 || !confirm(`Maß ${i + 1} löschen?`)) return;
        setMeasures((l) => l.filter((m) => m.id !== mdel));
      }
    });
  }

  /** 0.305 (Basti): ganze Linie als STEP (Solid Edge) oder IFC (Tekla) */
  async function cadExport() {
    if (!project || !scene) return;
    const p = project;
    const { byId } = maps();
    const labels = itemLabels(p.items, byId, catalog ?? undefined);
    const items = new Map(p.items.map((it) => [it.uid, it]));
    const fTags = fenceTags(p.fences ?? []);
    const { openCadExport } = await import('./cad-export-dialog');
    openCadExport({
      scene, projectId: p.id, plantName: p.name || 'Anlage',
      labelOf: (uid) => {
        if (uid.startsWith('fence:')) { const id = uid.slice(6); return { tag: tagLine(fTags.get(id) ?? 'SZ'), name: 'Sicherheitszaun' }; }
        if (uid.startsWith('hall:')) return { tag: '', name: hallName(hallsOf(p), uid.slice(5)) };
        if (uid.startsWith('walk:')) { const w = (p.walkways ?? []).find((x) => x.id === uid.slice(5)); return { tag: tagLine(walkTags(p.walkways ?? []).get(uid.slice(5)) ?? 'LS'), name: w ? walkName(w) : 'Laufsteg' }; }
        // 0.330: Unterbau – eigene Objekte „Fundament“, „Stahlbau“, „Querlage“
        if (uid.startsWith('sub:')) { const [, id, part] = uid.split(':'); return { tag: '', name: `${({ fund: 'Fundament', steel: 'Stahlbau', cross: 'Querlage' } as Record<string, string>)[part] ?? 'Unterbau'} ${subName(p.subs ?? [], id)}` }; }
        const it = items.get(uid);
        const a = it ? byId.get(it.assetId) : undefined;
        return it ? { tag: tagLine(labels.get(uid) ?? ''), name: a ? firstLine(displayName(a)) : '' } : null;
      },
    });
  }

  /** 0.136: aus der Anlagenübersicht (📐 bei der Layoutnummer) gleich in die Zeichnung */
  function maybeOpenDrawing() {
    if (!wantDrawing || !project || !catalog || !scene) return;
    wantDrawing = false;
    history.replaceState(null, '', `#/anlage?id=${encodeURIComponent(id!)}`);
    void openDrawing();
  }

  /** 0.131 Zeichnung: Blatt, Maßstab, Draufsicht, Schriftkopf, PDF – Stand je Anlage gespeichert */
  /** 0.226 offene Zeichnung (evtl. in eigenem Fenster) – nicht doppelt öffnen */
  let drawingApi: import('@/features/zeichnung/drawing-editor').DrawingEditorApi | null = null;
  /** 0.228: Stand, den die offene Zeichnung zuletzt bekommen hat (nur bei Änderung neu schicken) */
  let drawingKey = '';
  // 0.233: Animation (Schnittbild, Stamm) gehört dazu – daraus kommen die Prozesssymbole
  const drawingKeyOf = (p: Project) => JSON.stringify([p.items.map(({ place: _p, ...r }) => r), p.areas ?? [], p.sim ?? null, p.fences ?? [], hallsOf(p), p.imports3d ?? [], p.walkways ?? [], p.subs ?? [], p.mirrors ?? [], p.twins ?? [], p.line?.z ?? 0, p.line?.floorT ?? 0]);
  /** 0.356: Spiegel-Varianten für die Zeichnung (je Ansicht umschaltbar) */
  const drawingTwins = (p: Project) => ({ sets: activeTwinSets(p.twins, p.items), items: p.items.map((x) => ({ uid: x.uid, twin: x.twin })) });
  async function openDrawing() {
    if (drawingApi?.isOpen()) { drawingApi.focus(); return; }
    if (!project || !catalog || !scene) return;
    const [{ openDrawingEditor }, { lineTexts }, { autoTitle }] = await Promise.all([
      import('@/features/zeichnung/drawing-editor'), import('@/domain/offer'), import('@/domain/drawing-sheet')]);
    const p = project, cat = catalog, sc = scene;
    const at = autoTitle(p.name, lineTexts(p.name, p.line, cat.lineFields, cat.lineLayout));
    // 0.136: Gezeichnet = TSE aus den Verkaufs-Infos; fehlt sie, der eigene Name
    const auto = { ...at, drawnBy: at.drawnBy || storedName() };
    const { marks, bom, procSyms } = await drawingData(p, cat);
    // 0.220: Hintergründe (DWG/DXF) in ihrer Farbe
    // 0.225: Teile mit eigener Farbe haben eigene Kennung bg:<id>:<Teil>
    const fixedColors = new Map((p.backdrops ?? []).filter((b) => b.toDrawing).flatMap((b) => [
      [`bg:${b.id}`, b.color] as [string, string],
      ...(b.groups ?? []).filter((g) => g.color).map((g) => [`bg:${b.id}:${g.key}`, g.color!] as [string, string]),
    ]));
    // Punktwolken (Stufe 2): Schnitt-Linien in ihrer Farbe
    for (const c of p.clouds ?? []) if (c.toDrawing) fixedColors.set(`cloud:${c.id}`, c.drawColor ?? CLOUD_DRAW_COLOR);
    // 0.429 (Basti): eingefärbte Zaunteile in ihrer Farbe
    for (const f of p.fences ?? []) {
      for (const c of [f.color, ...Object.values(f.segColors ?? {}), ...Object.values(f.fieldColors ?? {}), ...(f.inserts ?? []).map((x) => x.color)]) if (c) fixedColors.set(`fence:${f.id}~${c}`, c);
    }
    // 0.221: Namen der Hintergründe für „Elemente in dieser Ansicht“
    const wTags = walkTags(p.walkways ?? []);
    const fNames = fenceTags(p.fences ?? []);
    // 0.381 Teile der 3D-Importe (Name und Art)
    const impLabels = imports.partLabels();
    const ownerNames = new Map<string, string>([...hallsOf(p).map((h) => [`hall:${h.id}`, hallName(hallsOf(p), h.id)] as [string, string]),
      // 0.378 fremde 3D-Daten
      ...(p.imports3d ?? []).map((it) => [`imp:${it.id}`, importName(p.imports3d ?? [], it.id)] as [string, string]),
      ...impLabels.names,
      ...(p.clouds ?? []).map((c) => [`cloud:${c.id}`, c.name || 'Punktwolke'] as [string, string]),
      // 0.320 Zäune mit Namen in „Elemente“ der Zeichnung
      ...(p.fences ?? []).map((f) => [`fence:${f.id}`, `${fNames.get(f.id) ?? ''} Sicherheitszaun`.trim()] as [string, string]),
      ...(p.walkways ?? []).map((w) => [`walk:${w.id}`, `${wTags.get(w.id) ?? ''} ${walkName(w)}`] as [string, string]),
      ...(p.subs ?? []).flatMap((u) => (['fund', 'steel', 'cross'] as const).map((k) => [`sub:${u.id}:${k}`, `${({ fund: 'Fundament', steel: 'Stahlbau', cross: 'Querlage' })[k]} ${subName(p.subs ?? [], u.id)}`] as [string, string])), ...(p.backdrops ?? []).flatMap((b) => [
      [`bg:${b.id}`, b.name] as [string, string],
      ...(b.groups ?? []).filter((g) => g.color).map((g) => [`bg:${b.id}:${g.key}`, `${b.name} · ${g.name}`] as [string, string]),
    ])]);
    drawingKey = drawingKeyOf(p);
    drawingApi = openDrawingEditor({ projectId: p.id, plantName: p.name, autoTitle: auto, marks, bom, computeView: (k) => sc.projectView(k), readOnly, fixedColors, ownerNames, ownerKinds: impLabels.kinds, procSyms,
      mirrorNames: new Map((p.mirrors ?? []).map((m) => [m.id, mirrorName(p.mirrors ?? [], m.id)])),
      twins: drawingTwins(p),
      // 0.265 Symbol-Bibliothek (live aus dem Katalog); Admin darf Formen als Symbol speichern
      symbols: () => catalog?.drawSymbols ?? [], ...(isAdmin() ? { saveSymbol: (sym: DrawSymbol) => saveDrawSymbol(sym) } : {}),
      onClose: () => { drawingApi = null; } });
  }
  /** Kurzzeichen, Positionsnummer, Bereich und Stückliste je Maschine für die Zeichnung */
  async function drawingData(p: Project, cat: Catalog) {
    const [{ buildOffer }, { infoLists }] = await Promise.all([import('@/domain/offer'), import('@/domain/offer-lists')]);
    // 0.132: Kurzzeichen und Positionsnummer je Maschine für die Beschriftung der Ansichten
    const tags = itemLabels(p.items, maps().byId, catalog ?? undefined);
    // 0.314: in der Zeichnung auch die Laufwege, die nicht ins Angebot kommen (nur zeichnerisch)
    const offer = addFences(buildOffer(p.items, cat), p, true);
    const pos = new Map(offer.positions.map((x) => [x.uid, x.pos]));
    // 0.133: Bereich je Maschine (Name + Farbe) zum Einfärben
    const areaBy = new Map<string, { id: string; title: string; color: string }>();
    for (const g of groups()) for (const uid of g.uids) areaBy.set(uid, { id: g.area.id, title: g.title, color: g.area.color });
    // 0.250: Kurzzeichen der Optionen (GO/NGO) stehen in der Zeichnung unter dem der Maschine
    const optsOf = (it: ProjectItem) => itemOptions(it, maps().byId.get(it.assetId), cat).map((o) => { const id = optTagId(it.uid, o.key); return { id, tag: tags.get(id) ?? o.kurz }; });
    // 0.356: nicht gezählte Seite einer Spiegel-Variante steht nicht im Angebot – Nummer wie in der Positionsliste
    const nums = positionNumbers(p.items, (it) => maps().byId.has(it.assetId));
    const marks = new Map(p.items.map((it) => [it.uid, { tag: tags.get(it.uid) ?? '', pos: pos.get(it.uid) ?? nums.get(it.uid)?.pos ?? '', area: areaBy.get(it.uid), opts: optsOf(it) }]));
    // 0.314: Laufwege mit Kurzzeichen (LS1 …) und Positionsnummer
    for (const [wid, t] of walkTags(p.walkways ?? [])) marks.set(`walk:${wid}`, { tag: t, pos: pos.get(`walk:${wid}`) ?? '', area: undefined, opts: [] });
    // 0.280: Zäune bekommen ihr Kurzzeichen (SZ1 …) und ihre Positionsnummer in der Zeichnung
    // 0.286 (Basti): das Kurzzeichen des ganzen Zauns (SZ1) steht nicht mehr in der Zeichnung – nur noch die Türen/Hydraulik/Portale
    // 0.286: Kurzzeichen je Tür/Schiebetür/Hydraulik/Portal (SHy1 …) über ihrem Feld
    for (const [id, t] of insertTags(worldFences(p), fenceAssets(catalog?.assets ?? []))) marks.set(`fenceins:${id}`, { tag: t, pos: '', area: undefined, opts: [] });
    // 0.135 Stückliste: Positionen mit Name, Art, Maße, Zubehör, Preis und den Infofeldern (wie technische Listen)
    const lists = infoLists(offer, p.items, cat);
    const fieldText = new Map<string, Record<string, string>>();
    for (const l of lists) {
      const per = new Map<string, (number | string)[]>();
      for (const r of l.rows) { let a = per.get(r.uid); if (!a) per.set(r.uid, (a = [])); a.push(r.value); }
      for (const [uid, vals] of per) {
        const txt = l.numeric
          ? `${vals.reduce<number>((s, v) => s + (Number(v) || 0), 0).toLocaleString('de-DE', { maximumFractionDigits: 2 })}${l.unit ? ` ${l.unit}` : ''}`
          : [...new Set(vals.map(String))].join(', ');
        let f = fieldText.get(uid); if (!f) fieldText.set(uid, (f = {}));
        f[l.key] = txt;
      }
    }
    const bom: { fields: { key: string; label: string }[]; rows: BomRow[] } = {
      fields: lists.map((l) => ({ key: l.key, label: l.label })),
      rows: offer.positions.filter((x) => !x.uid.startsWith('fence:')).map((x) => {
        const acc = x.accessories.map((a) => (a.tag ? `${a.tag} ${firstLine(a.text)}` : firstLine(a.text))).join(', '); // 0.250: mit Kurzzeichen der Option
        const fields = fieldText.get(x.uid) ?? {};
        return { uid: x.uid, pos: x.pos, tag: tagLine(x.label), name: displayName(x.asset), type: x.subtitle, specs: x.specs ?? '', code: x.code ?? '', acc,
          area: areaBy.get(x.uid)?.title ?? '', price: x.total, fields, same: JSON.stringify([x.asset.id, x.specs ?? '', acc, fields, x.code ?? '']) };
      }),
    };
    // 0.286 (Basti): Zaun in der Stückliste nur als Zählzeilen (Türen, Zaunelemente, Schiebetüren, Hydraulikschaltwände)
    for (const c of fenceDrawingCounts(worldFences(p), fenceAssets(catalog?.assets ?? []))) {
      bom.rows.push({ uid: `fencebom:${c.key}`, pos: '', tag: '', name: c.name, type: 'Sicherheit · Schutzzaun', specs: '', acc: '', area: '', price: c.price, fields: {}, same: `fencebom:${c.key}`, qty: c.count });
    }
    return { marks, bom, procSyms: await procSymData(p) };
  }
  /** 0.347/0.348: alle Maschinen in Reihenfolge der Positionsliste mit Positionsnummer (📋 Maschinen, Stammweg nach Positionsnummer) */
  function machineList(p: Project): { uid: string; pos: string }[] {
    const byId = maps().byId;
    const nums = positionNumbers(p.items, (it) => byId.has(it.assetId));
    return p.items.filter((it) => byId.has(it.assetId)).map((it) => ({ uid: it.uid, pos: nums.get(it.uid)?.pos ?? '' }));
  }
  /** Rundlauf: Stammweg entlang des Fahrwegs (Animation, Prozesssymbole) – null = kein Weg */
  function routeStationsOf(taps: string[], flow: import('@/domain/simulation/flow').FlowItem[], shifts?: Map<string, number>, zShifts?: Map<string, number>) {
    if (!project || !scene || !catalog) return null;
    const steps = routePath(project.items, taps);
    if (!steps.length) return null;
    const boxes = scene.itemBoxes(), byUid = new Map(project.items.map((x) => [x.uid, x]));
    const geo = new Map<string, RouteGeo>();
    // 0.366 (Basti: Höhensprünge/schwebender Stamm im Rundlauf): der Stamm liegt auf der Oberkante JEDES Förderers,
    // Maschinen ohne eigene Auflage bekommen die Höhe der Förderer davor/dahinter (Ersatz: mittlere Förderhöhe)
    const isFT = (uid: string) => { const it = byUid.get(uid); return !!it && maps().byId.get(it.assetId)?.category === 'FT'; };
    const tops = flow.filter((f) => isFT(f.uid) && (f.top ?? 0) > 0).map((f) => f.top!).sort((a, b) => a - b);
    const midTop = tops.length ? tops[Math.floor(tops.length / 2)] : 800;
    for (const f of flow) {
      const b = boxes.get(f.uid), it = byUid.get(f.uid);
      if (!b || !it) continue;
      const ye = refPoint(f.ports, f.place);
      const own = isFT(f.uid) && (f.top ?? 0) > 0;
      const zShift = zShifts?.get(f.uid) ?? it.zShift ?? 0;
      geo.set(f.uid, {
        z: ye[2] + (own ? f.top! : midTop) + zShift, ...(own ? {} : { zSoft: true }), ...(zShift ? { zShift } : {}),
        c: [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, ye[2]], hx: (b.max[0] - b.min[0]) / 2, hy: (b.max[1] - b.min[1]) / 2,
        rot: f.place.rot, ye, quer: itemConveyor(it, maps().byId.get(it.assetId)).mode === 'quer',
        shift: shifts?.get(f.uid) ?? it.xferShift,
      });
    }
    const st = routeStations(steps, geo);
    return st.length ? st : null;
  }
  /** 0.233 Prozesssymbole: Querschnitt am Ausgang jeder Maschine der Hauptlinie (wie Animation/Kapazität) und Lage mittig über der Maschine */
  async function procSymData(p: Project) {
    const sc = scene;
    if (!sc) return undefined;
    const [{ simLine, buildPath, cleanSim }, { itemProcess }, { processSymbols }] = await Promise.all([
      import('@/domain/simulation/flow'), import('@/domain/simulation/process'), import('@/domain/simulation/process-symbol')]);
    // 0.235: erst rechnen, wenn alle Modelle stehen – sonst bricht die Linie an der ersten noch ladenden Maschine ab
    await sc.whenBuilt();
    const items = sc.flowItems();
    // 0.370 (Basti): hat das gezeigte Schnittbild einen Fahrweg, gilt er auch hier – je Durchgang ein Symbol („uid#2“)
    const shown = (p.sim?.patterns ?? []).find((e) => e.id === p.sim?.shown) ?? p.sim?.patterns?.[0];
    const viaRoute = shown?.route?.length ? routeStationsOf(shown.route, items) : null;
    const line = viaRoute ?? simLine(items, machineList(p).map((m) => m.uid), loopUids(p.items));
    const path = buildPath(line);
    const byId = maps().byId;
    const procOf = (key: string) => {
      const { uid, pass } = splitKey(key);
      const it = p.items.find((x) => x.uid === uid);
      return pass > 1 ? itemProcess(it?.passProcess?.[pass], undefined) : itemProcess(it?.process, it ? byId.get(it.assetId)?.process : undefined);
    };
    const proc = new Map(path.stations.map((st) => [st.uid, procOf(st.uid)]));
    const s = cleanSim(p.sim, p.line);
    const syms = processSymbols(path.stations, proc, (s.diaButt + s.diaTop) / 2);
    // 0.235 (Basti „mittig“): Mitte des Stammwegs durch die Maschine (dort läuft der Stamm), Höhe = Oberkante der Maschine
    const boxes = sc.itemBoxes();
    const tops = new Map<string, { x: number; y: number; z: number }>();
    for (const [uid, b] of boxes) tops.set(uid, { x: (b.min[0] + b.max[0]) / 2, y: (b.min[1] + b.max[1]) / 2, z: b.max[2] });
    for (const st of line) {
      const b = boxes.get(splitKey(st.uid).uid);
      if (!b) continue;
      // Stammweg auf die Maschine begrenzen (der Punkt zum Nachfolger kann außerhalb liegen)
      const cl = (v: number, i: number) => Math.min(b.max[i], Math.max(b.min[i], v));
      const a: [number, number] = [cl(st.from[0], 0), cl(st.from[1], 1)], e: [number, number] = [cl(st.to[0], 0), cl(st.to[1], 1)];
      tops.set(st.uid, { x: (a[0] + e[0]) / 2, y: (a[1] + e[1]) / 2, z: b.max[2] });
    }
    // 0.235: Maschinen mit Bearbeitung, die nicht in der Hauptlinie liegen (Abzweig, nicht angedockt) – werden im Menü genannt
    const inLine = new Set(path.stations.map((st) => splitKey(st.uid).uid));
    const outside = p.items.filter((it) => !inLine.has(it.uid) && (procOf(it.uid)?.steps.length ?? 0) > 0).map((it) => it.uid);
    // 0.370: laufende Nummer der Symbole mit Bearbeitung in Reihenfolge des Wegs (nur wenn es mehrere Durchgänge gibt)
    const multi = path.stations.some((st) => splitKey(st.uid).pass > 1);
    const seq = new Map<string, number>();
    if (multi) for (const st of path.stations) if (syms.get(st.uid)?.active) seq.set(st.uid, seq.size + 1);
    return { syms, tops, outside, ...(multi ? { seq } : {}) };
  }
  /** 0.228: offene Zeichnung (auch im eigenen Fenster) zieht geänderte Kurzzeichen/Positionen sofort nach */
  function refreshDrawing() {
    if (!drawingApi?.isOpen() || !project || !catalog) return;
    const key = drawingKeyOf(project);
    if (key === drawingKey) return;
    drawingKey = key;
    const p = project, cat = catalog;
    void drawingData(p, cat).then((d) => { if (drawingKey === key) drawingApi?.update({ ...d, mirrorNames: new Map((p.mirrors ?? []).map((m) => [m.id, mirrorName(p.mirrors ?? [], m.id)])), twins: drawingTwins(p) }); });
  }

  function loadOfferChoice(): OfferChoice {
    try {
      const v = JSON.parse(localStorage.getItem(OFFER_PARTS_KEY) ?? 'null') as OfferChoice | null;
      if (v && typeof v === 'object') return { parts: v.parts ?? {}, lists: v.lists ?? {} };
    } catch { /* egal */ }
    return { parts: {}, lists: {} };
  }

  /**
   * Vor dem Angebot fragen (0.052, erweitert 0.129): welche Abschnitte und welche technischen Listen.
   * Listen gibt es für jedes Infofeld, das in dieser Anlage einen Wert hat (Maschine oder gewählte Option).
   * Vorschaubilder: ein Haken für alle (Standard aus), darunter je Maschine einzeln abwählbar.
   * Der Browser merkt sich die letzte Wahl.
   */
  async function offerMenu(el: HTMLElement) {
    if (!project || !catalog) return;
    if (!project.items.length) { toast('Die Anlage ist noch leer.'); return; }
    const { buildOffer } = await import('@/domain/offer');
    const { infoLists } = await import('@/domain/offer-lists');
    const offer = addFences(buildOffer(project.items, catalog), project);
    const lists = infoLists(offer, project.items, catalog);
    const empty = catalog.fields.filter((f) => !lists.some((l) => l.key === f.key));
    const saved = loadOfferChoice();
    // 0.404: Angebots-Layout aus dem Admin (fehlt = bisheriges Angebot)
    // 0.405: mehrere Vorlagen – zuletzt gewählte (Browser) oder der Standard
    offerTemplates = await import('@/data/offer-layout-repo').then((r) => r.getOfferTemplates()).catch(() => null);
    await loadExtraRates();
    let lastTpl: string | null = null;
    try { lastTpl = localStorage.getItem(OFFER_TPL_KEY); } catch { /* egal */ }
    const { findTemplate } = await import('@/domain/offer-layout');
    offerLayout = findTemplate(offerTemplates, lastTpl);
    const hasLetter = !!offerTemplates?.items.some((t) => t.letterFirst || t.letterFollow);
    let letterOn = true;
    try { letterOn = localStorage.getItem(OFFER_LETTER_KEY) !== '0'; } catch { /* egal */ }
    let picsOn = false;
    try { picsOn = localStorage.getItem(OFFER_PICS_KEY) === '1'; } catch { /* egal */ }
    let lastLang = '';
    try { lastLang = localStorage.getItem(OFFER_LANG_KEY) ?? ''; } catch { /* egal */ }
    const rows = offer.positions.map((p) => {
      const has = !!p.asset.model?.previewPath || !!p.asset.photo || p.uid.startsWith('fence:');
      return `<label class="offer-pic"><input type="checkbox" data-offer-pic="${esc(p.uid)}" checked />
        <span><b>${esc(p.pos)}</b> ${esc(p.label)} <span class="muted small">${esc(displayName(p.asset))}</span>${has ? '' : '<br /><span class="muted small">kein 3D-Modell · Platzhalter</span>'}</span></label>`;
    }).join('');
    const fmtN = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 2 });
    const partRow = (x: (typeof OFFER_PARTS)[number]) => `<label><input type="checkbox" data-offer-part="${x.key}"${(saved.parts[x.key] ?? x.def) ? ' checked' : ''} />
      <span><b>${esc(x.label)}</b><br /><span class="muted small">${esc(x.hint)}</span></span></label>`;
    openPop(`
      <div class="offer-pop">
        <div class="offer-pop-head"><b>Angebot erstellen</b><span class="spacer"></span>
          <button type="button" class="link small" data-action="offer-live" title="Angebot als Fenster mit Live-Vorschau der Seiten öffnen">Vorschau</button>
          <button type="button" class="link small" data-action="offer-all" data-on="1">alle</button>
          <button type="button" class="link small" data-action="offer-all" data-on="0">keine</button></div>
        <div class="offer-pop-body">
        ${offerLayout && offerTemplates ? `<div class="offer-sec">Gestaltung</div>
        <label class="offer-tpl"><span><b>Vorlage</b></span><select data-offer-tpl>${offerTemplates.items.map((t) => `<option value="${esc(t.id)}"${t.id === offerLayout!.id ? ' selected' : ''}>${esc(t.name)}${t.id === offerTemplates!.def ? ' ★' : ''}</option>`).join('')}</select></label>
        <p class="muted small offer-note">Seiten, Texte und Reihenfolge kommen aus der Vorlage (Admin → Angebots-Layout). Beim Wechsel stellen sich die Haken nach der Vorlage ein.</p>
        ${hasLetter ? `<label><input type="checkbox" data-offer-letter${letterOn ? ' checked' : ''} /> <span><b>Mit Briefpapier</b><br /><span class="muted small">aus = ohne Briefpapier, z. B. zum Drucken auf vorgedrucktes Papier</span></span></label>` : ''}` : ''}
        <div class="offer-sec">Sprache</div>
        <label class="offer-tpl"><span><b>Zweite Sprache</b> <span class="muted small">Deutsch kommt immer</span></span><select data-offer-lang>
          <option value="">keine – nur Deutsch</option>${LANGS.map((l) => `<option value="${l.code}"${lastLang === l.code ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
        <div class="offer-sec">Abschnitte</div>
        ${OFFER_PARTS.filter((x) => x.key !== 'details' && x.key !== 'capa').map(partRow).join('')}
        ${partRow(OFFER_PARTS.find((x) => x.key === 'details')!)}
        <div class="offer-sub" data-offer-detail-opts>
          <label><input type="checkbox" data-offer-pics${picsOn ? ' checked' : ''} /> <span><b>Vorschaubilder</b><br /><span class="muted small">Bild der Maschine bei jeder Position</span></span></label>
          <div class="offer-piclist" data-offer-piclist${picsOn ? '' : ' hidden'}>
            <div class="offer-piclist-head"><span class="muted small">Bild bei</span>
              <button type="button" class="link small" data-action="offer-pics-all" data-on="1">alle</button>
              <button type="button" class="link small" data-action="offer-pics-all" data-on="0">keine</button></div>
            <div class="offer-piclist-rows">${rows}</div>
          </div>
        </div>
        ${partRow(OFFER_PARTS.find((x) => x.key === 'capa')!)}
        ${groups().length ? `<label><input type="checkbox" data-offer-areas /> <span><b>Nach Bereichen gliedern</b><br /><span class="muted small">Zwischensummen je Bereich; im Detail beginnt jeder Bereich auf einer neuen Seite</span></span></label>` : ''}
        ${project?.fences?.length ? `<label><input type="checkbox" data-offer-fence-asone${project.fenceAsOne !== false ? ' checked' : ''}${readOnly ? ' disabled' : ''} /> <span><b>Zaun als eine Position am Schluss</b><br /><span class="muted small">alle Zäune zusammen, ohne Pos.-Nr. (gleicher Schalter wie im Zaun-Fenster)</span></span></label>` : ''}
        <div class="offer-sec">Montage, Elektrik &amp; Fracht <span class="muted small">gilt für die Anlage</span></div>
        ${extrasHtml(project?.offerExtras, extraRates, 'oex-pop', readOnly)}
        <div class="offer-sec">Technische Listen <span class="muted small">je eine Seite</span></div>
        ${lists.map((l) => `<label><input type="checkbox" data-offer-list="${esc(l.key)}"${saved.lists[l.key] === false ? '' : ' checked'} />
          <span><b>${esc(l.label)}</b><br /><span class="muted small">${l.rows.length} ${l.rows.length === 1 ? 'Eintrag' : 'Einträge'}${l.numeric ? ` · gesamt ${esc(fmtN(l.total))}${l.unit ? ` ${esc(l.unit)}` : ''}` : ''}</span></span></label>`).join('')
          || '<p class="muted small offer-note">Keine Infowerte in dieser Anlage. Infofelder legt der Admin an (Reiter „Infofelder“), die Werte stehen bei den Maschinen und Optionen.</p>'}
        ${empty.length ? `<p class="muted small offer-note">Ohne Werte in dieser Anlage: ${empty.map((f) => esc(f.label)).join(', ')}</p>` : ''}
        </div>
        <button type="button" class="btn accent" data-action="offer-go">PDF erzeugen</button>
      </div>`, el.getBoundingClientRect());
    syncOfferPop();
  }

  /** Unteroptionen nur zeigen, wenn der Abschnitt an ist */
  function syncOfferPop() {
    const det = popEl.querySelector<HTMLInputElement>('[data-offer-part="details"]');
    const opts = popEl.querySelector<HTMLElement>('[data-offer-detail-opts]');
    if (det && opts) opts.hidden = !det.checked;
    const pics = popEl.querySelector<HTMLInputElement>('[data-offer-pics]');
    const list = popEl.querySelector<HTMLElement>('[data-offer-piclist]');
    if (pics && list) list.hidden = !pics.checked;
  }

  popEl.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.matches('[data-offer-pics], [data-offer-part]')) syncOfferPop();
    // 0.405: Vorlage gewechselt → Haken nach der Vorlage
    if (t.matches('[data-offer-tpl]')) {
      const tpl = offerTemplates?.items.find((x) => x.id === t.value);
      if (!tpl) return;
      offerLayout = tpl;
      void import('@/domain/offer-layout').then(({ templateParts }) => {
        for (const [k, on] of Object.entries(templateParts(tpl))) {
          const box = popEl.querySelector<HTMLInputElement>(`[data-offer-part="${k}"]`);
          if (box) box.checked = on;
        }
        syncOfferPop();
      });
    }
  });
  // Rundlauf: Förderart/Tempo im Kreis-Fenster
  popEl.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    if (t.dataset.convUid) setConveyor(t.dataset.convUid, t.dataset.convK === 'speed' ? 'speed' : 'mode', t.value);
  });

  /** 0.431: Sätze für Montage/Elektrik (Admin) – beim Öffnen von Angebotsfenster/-karte frisch geladen */
  let extraRates: ExtraRates | null = null;
  async function loadExtraRates(): Promise<ExtraRates> {
    const { DEFAULT_RATES } = await import('@/domain/offer-extras');
    extraRates = await import('@/data/offer-layout-repo').then((r) => r.getExtraRates()).catch(() => extraRates ?? DEFAULT_RATES);
    return extraRates;
  }

  /** 0.404: Angebots-Layout geladen beim Öffnen des Angebotsfensters */
  let offerLayout: OfferTemplate | null = null;
  let offerTemplates: OfferTemplates | null = null;

  /** 0.404: alles fürs Angebot nach Layout: Variablen, Logo, Bilder, Briefpapier */
  async function offerDesign(layout: OfferLayout, o: { drawing: string | null; overview: string | null; letter: boolean; total: number; count: number; lang?: Lang }): Promise<DesignAssets> {
    const { buildVars, layoutNeeds } = await import('@/domain/offer-layout');
    const { lineTexts } = await import('@/domain/offer');
    const repo = await import('@/data/offer-layout-repo');
    const { imgOf } = await import('./offer-layout-assets');
    const p = project!, c = catalog!;
    const needs = layoutNeeds(layout);
    const lang = o.lang ?? 'de';
    // 0.413: globale Variablen mit Wert der Angebotssprache (leer = deutscher Wert)
    const globals = (await repo.getGlobalVars().catch(() => [])).map((g) => (lang !== 'de' && g.tr?.[lang]?.trim() ? { ...g, value: g.tr[lang]! } : g));
    const line = lineTexts(p.name, p.line, c.lineFields, c.lineLayout);
    const vars = buildVars({
      system: {
        Standort: line.find((f) => /standort/i.test(f.label))?.value ?? '',
        Datum: new Date().toLocaleDateString(localeOf(lang), { day: '2-digit', month: '2-digit', year: 'numeric' }),
        Anlage: p.name, 'Summe netto': formatEuro(o.total), Positionen: String(o.count), Version: __APP_VERSION__,
      },
      line,
      globals,
    });
    const blob = (path: string | undefined) => (path ? repo.offerFile(path).catch(() => null) : Promise.resolve(null));
    const bytes = async (path: string | undefined) => { const b = await blob(path); return b ? new Uint8Array(await b.arrayBuffer()) : null; };
    const files = new Map<string, Img>();
    await Promise.all(needs.files.map(async (f) => { const b = await blob(f); const i = b ? await imgOf(b) : null; if (i) files.set(f, i); }));
    const logoBlob = needs.logo ? await blob(layout.logo?.path) : null;
    return {
      layout, vars, files,
      logo: logoBlob ? await imgOf(logoBlob) : null,
      drawing: o.drawing ? await imgOf(o.drawing) : null,
      overview: o.overview ? await imgOf(o.overview) : null,
      letter: o.letter ? { first: await bytes(layout.letterFirst?.path), follow: await bytes(layout.letterFollow?.path) } : null,
      fields: c.fields,
    };
  }

  /**
   * Angebot als PDF (0.040, neu 0.129): Deckblatt mit Zeichnung, Zusammenfassung, Positionsübersicht,
   * Gesamtansicht, Positionen im Detail und technische Listen – je nach Auswahl.
   */
  async function makeOffer(btn: HTMLButtonElement, o: OfferOpts) {
    if (!project || !catalog) return;
    if (!project.items.length) { toast('Die Anlage ist noch leer.'); return; }
    btn.disabled = true;
    toast('Angebot wird erstellt …');
    try {
      const { saveBytes } = await import('./offer-pdf');
      const r = await offerBytes(o, offerLayout);
      if (!r) return;
      saveBytes(r.bytes, r.name);
      // 0.413: zweites Dokument in der gewählten Sprache
      if (o.lang) {
        toast(`Angebot auf ${langName(o.lang)} wird erstellt …`);
        const r2 = await offerBytes(o, offerLayout, true, o.lang);
        if (r2) {
          await new Promise((res) => setTimeout(res, 400));
          saveBytes(r2.bytes, r2.name);
          if (r2.missing.length) toast(`${langName(o.lang)}: ${r2.missing.length} ${r2.missing.length === 1 ? 'Text fehlt' : 'Texte fehlen'} – dort steht Deutsch. Übersetzen unter Admin → Angebots-Layout → Sprachen.`);
        }
      }
      toast(o.lang ? 'Angebote heruntergeladen (Deutsch + ' + langName(o.lang) + ').' : 'Angebot heruntergeladen.', 'ok');
    } catch (e) {
      toast(`Angebot fehlgeschlagen: ${errorText(e)}`, 'err');
    } finally {
      btn.disabled = false;
    }
  }

  /** 0.409: Angebot erzeugen (Bytes + Dateiname) – fürs Herunterladen und die Live-Vorschau in der Funktionszentrale */
  async function offerBytes(o: OfferOpts, layout: OfferTemplate | null, quiet = false, lang: Lang = 'de'): Promise<{ bytes: Uint8Array; name: string; missing: string[] } | null> {
    if (!project || !catalog || !project.items.length) return null;
    {
      const { buildOffer, offerSections, offerHead } = await import('@/domain/offer');
      const { infoLists } = await import('@/domain/offer-lists');
      const offer = addFences(buildOffer(project.items, catalog), project);
      // 0.431: Montage/Elektrik pauschal x % vom Mechanik-Angebot
      const { extraLines } = await import('@/domain/offer-extras');
      const ex = extraLines(project.offerExtras, extraRates ?? await loadExtraRates(), offer.total);
      if (ex.length) offer.extras = ex;
      const tags = new Map(offer.positions.map((p) => [p.uid, p.pos]));
      const areas = o.withAreas ? project.areas ?? [] : undefined;
      const needs = layout ? (await import('@/domain/offer-layout')).layoutNeeds(layout) : null;
      const overview = o.parts.picture || needs?.overview ? scene?.overview(1600, 900, tags, o.withAreas) ?? null : null;
      const drawing = (layout ? needs?.drawing : o.parts.cover) ? scene?.drawing(2000, 1500) ?? null : null;
      const sections = areas ? offerSections(offer, project.items, areas) : undefined;
      // 0.280: Zäune gehören zu keinem Bereich – eigener Abschnitt am Ende
      const fencePos = offer.positions.filter((x) => x.uid.startsWith('fence:'));
      // 0.314: Laufwege eigener Abschnitt
      const walkPos = offer.positions.filter((x) => x.uid.startsWith('walk:'));
      if (sections && walkPos.length) sections.push({ title: 'Übergänge und Laufwege', range: walkPos.map((x) => x.pos).filter(Boolean).join(', '), color: '#e0a400', positions: walkPos, total: walkPos.reduce((s2, x) => s2 + x.total, 0) });
      if (sections && fencePos.length) sections.push({ title: 'Sicherheitszaun', range: fencePos.map((x) => x.pos).filter(Boolean).join(', '), color: '#64748b', positions: fencePos, total: fencePos.reduce((s2, x) => s2 + x.total, 0) });
      const allLists = infoLists(offer, project.items, catalog, areas);
      const lists = allLists.filter((l) => o.lists.has(l.key));
      const head = offerHead(project.name, project.line, catalog.lineFields, catalog.lineLayout);
      const images = new Map<string, string>();
      if (o.parts.details) await Promise.all(offer.positions.filter((p) => o.pics.has(p.uid)).map(async (p) => {
        // 0.249 (Basti): nur die Maschine, freigestellt ohne Hintergrund/Punkte/Raster; ohne geladenes Modell das gespeicherte Vorschaubild
        // 0.293 (Basti): Bild fürs Angebot (Prospekt) vor dem 3D-Bild. 0.430: Zaun immer Sinnbild (ein Feld + Tür, aus itemPicture)
        const photo = p.uid.startsWith('fence:') ? undefined : p.asset.photo;
        if (photo) {
          const ph = await fileUrl(photo.path).then(imageData).catch(() => null);
          if (ph) { images.set(p.uid, ph); return; }
        }
        const solo = scene?.itemPicture(p.uid, 900, 900) ?? null;
        if (solo) { images.set(p.uid, solo); return; }
        const url = await previewOf(p.asset);
        const data = url ? await imageData(url) : null;
        if (data) images.set(p.uid, data);
      }));
      const { offerPdfBytes } = await import('./offer-pdf');
      const name = `Angebot ${project.name}`.replace(/[\\/:*?"<>|]+/g, '-').trim();
      const capa = o.parts.capa ? animBar?.capa() ?? null : null;
      if (o.parts.capa && !capa && !quiet) toast('Kapazität: noch keine Linie – Seite bleibt weg.');
      const design = layout ? await offerDesign(layout, { drawing, overview, letter: o.letter, total: offer.total + ex.reduce((s2, e) => s2 + e.amount, 0), count: offer.positions.length, lang }) : undefined;
      const dict = lang !== 'de' ? await import('@/data/offer-layout-repo').then((m) => m.getLangDict(lang)).catch(() => null) : null;
      const missing: string[] = [];
      const bytes = await offerPdfBytes({ plantName: project.name, head, offer, parts: o.parts, drawing, overview, images, pictures: o.pics, sections, lists, sumLists: allLists, capa, design, lang, dict, missing });
      return { bytes, name: `${name}${lang !== 'de' ? ` (${lang.toUpperCase()})` : ''}.pdf`, missing: [...new Set(missing)] };
    }
  }

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, select, textarea, dialog')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(e.shiftKey); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); undo(true); }
    else if (e.key === 'Escape' && !popEl.hidden) closePop();
    else if (e.key === 'Escape' && !viewPop.hidden) showMenu(false);
    else if (e.key === 'Escape' && strip && strip.kind !== 'add') { openStrip(null); drawProject(); }
    // 0.297: Esc klappt die offene Karte (Positionen, Kapa/Animation) ein – nicht beim Messen (dort Esc = Messen zurück)
    else if (e.key === 'Escape' && dock.current() && !isOn('[data-action="measure"]', 'aria-pressed')) dock.closeLast();
    // 0.297 (Basti): Taste Q öffnet das Radialmenü an der Maus (sonst in der Mitte des 3D)
    else if (e.code === 'KeyQ' && !mod && !e.altKey && !e.repeat && !drawingApi && !document.querySelector('dialog[open]')
      && !(e.target as HTMLElement).closest('[contenteditable]')) {
      e.preventDefault();
      const r = host.getBoundingClientRect();
      const p = lastXY ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      radial.open(p.x, p.y);
    }
    // 0.275 (Basti): Animation nur noch per Taste S (Start/Stopp im Wechsel) und X (alles zurück auf Anfang) –
    // die Leertaste steuert die Animation nicht mehr. Nicht in Eingabefeldern/Fenstern/Zeichnung, dann bleibt es ein Buchstabe.
    else if ((e.code === 'KeyS' || e.code === 'KeyX') && !mod && !e.altKey && animBar && !drawingApi && !document.querySelector('dialog[open]')
      && !(e.target as HTMLElement).closest('[contenteditable]')) {
      e.preventDefault();
      if (e.repeat) return;
      if (e.code === 'KeyS') animBar.togglePlay(); else animBar.reset();
    }
    // 0.298 (Basti): Taste B = Rahmenauswahl ein/aus (in der Zeichnung hat die Zeichnung ihre eigene Taste B)
    else if (e.code === 'KeyB' && !mod && !e.altKey && scene && !drawingApi && !document.querySelector('dialog[open]')
      && !(e.target as HTMLElement).closest('[contenteditable]')) {
      e.preventDefault();
      if (!e.repeat) scene.setBoxMode(!scene.boxMode());
    }
    // 0.261: die bloße Leertaste öffnet beim aktiven Asset das Fenster „Einstellungen“ (wie Rechtsklick / ⚙).
    // Nicht in Eingabefeldern, nicht bei offenem Fenster und nicht in der Zeichnung (dort schiebt die Leertaste das Blatt)
    else if (e.code === 'Space' && !mod && !e.altKey && !drawingApi && !document.querySelector('dialog[open]')
      && !(e.target as HTMLElement).closest('[contenteditable]')) {
      const active = selected && project?.items.some((x) => x.uid === selected) ? selected : null;
      if (!active) return;
      e.preventDefault();
      // ein zuletzt geklickter Knopf soll nicht zusätzlich per Leertaste „gedrückt“ werden
      if ((e.target as HTMLElement).closest('button, a, [role="button"]')) (document.activeElement as HTMLElement | null)?.blur?.();
      if (e.repeat) return;
      openSettings(active);
    }
  };
  document.addEventListener('keydown', onKey);

  /**
   * 0.143: ein Fenster „Einstellungen“ je Position: Maße und GO (PA) und NGO, Preis mit Rechenweg.
   * Ersetzt die früheren Fenster „Optionen“ (0.087) und „Maße“ (0.102).
   */
  function openSettings(uid: string) {
    if (!project || !catalog) return;
    const { byId } = maps();
    const raw = project.items.find((x) => x.uid === uid);
    const asset: Asset | undefined = raw && byId.get(raw.assetId);
    // 0.257: ältere Kopie (z. B. Maschine in einer Maschinengruppe) bekommt die Vorkonfigurationen aus dem Katalog
    const it = raw && asset ? withCatalogPresets(raw, asset) : raw;
    if (!it || !asset) return;
    const set = itemSetOf(it, asset);
    const g = genOf(asset, it);
    if (!g && !set.owner.ngoIds.length && !asset.ngoIds.length) { toast('Für diese Maschine gibt es nichts einzustellen.'); return; }
    const cat = catalog;
    // 0.108: Vorgänger (für „Neigung vom Vorgänger übernehmen“)
    const linked = withParents(project.items);
    const pid = linked.find((x) => x.uid === uid)?.parent;
    const prev = pid ? project.items.find((x) => x.uid === pid) : undefined;
    const prevAsset = prev && byId.get(prev.assetId);
    const prevGen = prev && prevAsset ? genOf(prevAsset, prev) : undefined;
    openSettingsPopup({
      asset, item: it, byId, set,
      // Maschinencode (Basti 2026-12-08): live im Fenster, aus der Vorlage des (eingefrorenen) Assets
      codeOf: (draft) => itemCode(draft, asset, cat),
      ...(prevGen ? { prev: { cfg: prevGen.cfg, values: prevGen.values, name: kennung(prevAsset!) } } : {}),
      onSave: (r) => {
        const cur = project?.items.find((x) => x.uid === uid);
        if (!cur) return;
        const patch: Partial<ProjectItem> = {};
        if (r.values) {
          const gen = withCatalogPresets(cur, asset).gen ?? snapshotGen(asset);
          // 0.255: Vorkonfiguration und von Hand überschriebene Werte merken
          const pre = r.preset !== undefined ? { preset: r.preset || undefined, manual: r.manual?.length ? r.manual : undefined } : {};
          const next = gen ? { ...gen, values: r.values, ...pre } : undefined;
          if (gen && next && JSON.stringify(gen) !== JSON.stringify(next)) {
            const { preset, manual, ...rest } = next;
            patch.gen = { ...rest, ...(preset ? { preset } : {}), ...(manual ? { manual } : {}) };
            scene?.resizing(uid);
          }
        }
        if (r.selections) patch.selections = r.selections;
        if (r.copy) patch.ngo = r.copy;
        if (Object.keys(patch).length) updateItem(uid, patch);
      },
      onRefreshGen: () => {
        const fresh = snapshotGen(asset);
        if (!fresh) return;
        scene?.resizing(uid);
        // Maße bleiben, soweit sie in die neuen Grenzen passen
        updateItem(uid, { gen: { ...fresh, values: { ...fresh.values, ...(it.gen?.values ?? {}) } } });
        openSettings(uid);
      },
      // 0.087: Kopie dieser Position neu aus dem Katalog holen (Auswahl bleibt, soweit es den Eintrag noch gibt)
      onRefreshNgo: () => { updateItem(uid, { ngo: snapshotNgos(asset, cat) }); openSettings(uid); },
    });
  }
  const specsOf = (it: ProjectItem, a: Asset): string => {
    const g = genOf(a, it);
    return (g && genDerive(g.cfg, g.values, { wwSeite: a.wwSeite })?.summary) || '';
  };

  // ---------- Verkaufs-Infos (0.072) ----------
  const stopOthers = watchProjects((ps) => { others = ps.filter((p) => !p.groupDraft); });
  function lineInfo(first = false) {
    if (!project) return;
    const dlg = openLineDialog({
      title: first ? 'Verkaufs-Infos zur neuen Anlage' : 'Verkaufs-Infos',
      value: { name: project.name, line: project.line ?? {} },
      kinds: lineKinds(others),
      fields: catalog?.lineFields,
      layout: catalog?.lineLayout,
      // 0.086: wird bei jeder Eingabe automatisch gespeichert
      onSave: ({ name, line }) => {
        if (!project || readOnly) return;
        // Höhe geändert: die ganze Linie hebt/senkt sich mit (0.309: Nullpunkt erstes Element = Unterkante Stahlträger)
        const dz = machineBaseZ(line, catalog?.lineFields) - machineBaseZ(project.line, catalog?.lineFields);
        const items = dz ? project.items.map((x) => (x.place ? { ...x, place: { ...x.place, z: x.place.z + dz } } : x)) : project.items;
        // 0.255: Min/Max Holz oder Geschwindigkeit geändert – PA (Formeln, Vorkonfiguration) rechnen neu, Nachfolger rücken nach
        const l0 = project.line ?? {};
        if (l0.woodMin !== line.woodMin || l0.woodMax !== line.woodMax || l0.speed !== line.speed) {
          for (const x of project.items) if (x.gen) scene?.resizing(x.uid);
        }
        persist({ ...project, name, line, items }, { history: !!dz });
        // WW-Seite der Linie gleich als Filter in der Auswahlleiste
        if (line.ww && line.ww !== wws) {
          wws = line.ww;
          drawCards();
        }
      },
    });
    // 0.128 Lesemodus: nur ansehen
    if (readOnly) {
      dlg.querySelectorAll<HTMLInputElement>('.dlg-body input, .dlg-body select, .dlg-body textarea').forEach((el) => {
        if (el.matches('select, [type=checkbox], [type=radio]')) el.disabled = true; else el.readOnly = true;
      });
      dlg.querySelector('.dlg-body')?.insertAdjacentHTML('afterbegin', '<p class="lock-note">🔓 Lesemodus – jemand anderes bearbeitet die Anlage gerade, hier nur ansehen.</p>');
    }
  }
  let askedLine = false;

  // 0.335: Standardfarben (Admin) für alle Farbauswahlen
  const stopColors = watchColors((l) => { setGlobalColors(l); }, () => setGlobalColors(null));
  const stopCatalog = watchCatalog((c) => { rawCatalog = { ...c, assets: withCodeParts(c.assets, c.codeTemplates) }; syncCatalog(); if (!strip && !collapsed) strip = { kind: 'add', cat: null }; drawCards(); drawProject(); });
  let markedOpen = false;
  let wwInit = false;
  const stopProject = watchProject(id, (p) => {
    if (!p) { $('[data-name]').textContent = 'Anlage nicht gefunden'; return; }
    // 0.473 (Basti): WW-Seite der Auswahl kommt aus den Verkaufs-Infos der Anlage (einmal beim Öffnen; danach frei umschaltbar)
    if (!wwInit) { wwInit = true; wws = p.line?.ww === 'WWR' || p.line?.ww === 'WWL' ? p.line.ww : ''; drawCards(); }
    // 0.466 (Basti): für „Zuletzt geöffnet“ in der Anlagenübersicht merken (je Nutzer)
    if (!markedOpen && !p.groupDraft) { markedOpen = true; void import('@/data/recent-repo').then((m) => m.markOpened(p.id)).catch(() => {}); }
    // eigene Änderung ist noch nicht gespeichert – 0.328: neueren Stand merken und beim Speichern zusammenführen
    if (pending) { remoteNew = p; return; }
    project = p;
    base = p;
    if (selected && !p.items.some((x) => x.uid === selected)) selected = null;
    drawProject();
    // beim ersten Öffnen einer neuen, leeren Anlage ohne Verkaufs-Infos gleich danach fragen
    if (!askedLine && !readOnly && !p.line && !p.items.length && !p.groupDraft) { askedLine = true; lineInfo(true); }
    askedLine = true;
  });
  // ---------- 0.128 Soft Lock ----------
  // 0.200: aus der Übersicht „Nur lesen“ (modus=lesen) oder „Übernehmen anfragen“ (modus=anfrage); danach aus der Adresse nehmen
  const startMode = routeParam('modus');
  if (startMode) history.replaceState(null, '', `#/anlage?id=${encodeURIComponent(id)}${wantDrawing ? '&zeichnung=1' : ''}`);
  const softLock = startSoftLock({
    projectId: id,
    ...(startMode === 'lesen' ? { start: 'read' as const } : startMode === 'anfrage' ? { start: 'ask' as const } : {}),
    host: plant,
    flush: flushSave,
    onMode: (m: LockMode) => {
      readOnly = m === 'read';
      plant.classList.toggle('ro', readOnly);
      drawSaveState();
      if (readOnly) {
        undoStack.length = 0; redoStack.length = 0; drawUndo();
        openStrip(null);
        showMenu(false);
      }
      drawCards();
      drawProject();
    },
  });
  const nameIn = $<HTMLInputElement>('[data-my-name]');
  const onNameChange = () => {
    // 0.200: Name ist Pflicht – leer bleibt der alte
    if (!nameIn.value.trim()) { nameIn.value = storedName(); toast('Der Name darf nicht leer sein.', 'err'); return; }
    setMyName(nameIn.value); softLock.nameChanged(); toast(`Andere sehen dich jetzt als „${myName()}“.`);
  };
  nameIn.addEventListener('change', onNameChange);
  return () => {
    disposed = true;
    drawingApi?.();
    backdrops.dispose();
    clouds.dispose();
    fences.dispose();
    hall.dispose();
    imports.dispose();
    walk.dispose();
    mirror.dispose();
    sub.dispose();
    animBar?.close();
    offActions();
    root.removeEventListener('change', onShowChange);
    window.removeEventListener('resize', syncStripSpace);
    document.removeEventListener('pointerdown', onMenuDown, true);
    document.removeEventListener('pointerdown', onQuickDown, true);
    document.removeEventListener('keydown', onQuickKey, true);
    document.removeEventListener('pointerdown', onTypeDown, true);
    document.removeEventListener('keydown', onTypeKey, true);
    window.clearInterval(typeTimer);
    document.removeEventListener('keydown', onMenuKey, true);
    clearTimeout(saveTimer);
    clearTimeout(retryTimer);
    offConn();
    window.removeEventListener('beforeunload', onBeforeUnload);
    document.removeEventListener('visibilitychange', onLeave);
    window.removeEventListener('pagehide', onLeave);
    if (pending) { const q = mergedPending(pending); pending = null; project = q; void saveProject(q).catch(() => toast('Letzte Änderungen konnten nicht gespeichert werden.', 'err')); }
    backupOnClose();
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('pointerdown', onDocDown, true);
    document.removeEventListener('pointerdown', onUndoDocDown, true);
    offSm();
    offPopDocks.forEach((f) => f());
    offerLive.dispose();
    dock.dispose();
    radial.dispose();
    offHelp();
    fnObs.disconnect();
    softLock.stop();
    nameIn.removeEventListener('change', onNameChange);
    setPartOverride(null);
    stopCatalog(); stopColors(); setProjectColors([], null); stopProject(); stopOthers(); setLineVars(null);
    scene?.dispose();
  };
}

function fmtValue(n: Ngo, v: unknown, a: NgoOwner): string {
  if (n.kind === 'bool') return v ? 'ja' : 'nein';
  if (n.kind === 'number') return `${v}${n.unit ? ` ${n.unit}` : ''}`;
  return selectedChoices(n, v, a).map((c) => firstLine(c.label)).join(', ');
}

/** Bild laden und als JPEG-Daten-URL mit weißem Hintergrund liefern (für das PDF) */
function imageData(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const max = 600;
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d')!;
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * 0.165: Bereiche im 👁-Menü ein-/ausklappbar. Jede Überschrift (h4) wird mit ihrem Inhalt zu einem
 * aufklappbaren Bereich; zugeklappte Bereiche merkt sich der Browser.
 */
function foldViewSections(pop: HTMLElement): void {
  let closed: string[] = [];
  try { closed = JSON.parse(localStorage.getItem(VIEW_CLOSED_KEY) ?? '[]') as string[]; } catch { /* egal */ }
  for (const h of [...pop.querySelectorAll<HTMLElement>(':scope > h4')]) {
    const title = h.textContent?.trim() ?? '';
    const det = document.createElement('details');
    det.className = 'vp-sec';
    det.open = !closed.includes(title);
    const sum = document.createElement('summary');
    sum.textContent = title;
    det.append(sum);
    h.before(det);
    let n = h.nextElementSibling;
    while (n && n.tagName !== 'H4' && !n.classList.contains('note')) { const next = n.nextElementSibling; det.append(n); n = next; }
    h.remove();
    det.addEventListener('toggle', () => {
      closed = closed.filter((x) => x !== title);
      if (!det.open) closed.push(title);
      try { localStorage.setItem(VIEW_CLOSED_KEY, JSON.stringify(closed)); } catch { /* egal */ }
    });
  }
  // Alle auf/zu
  const bar = document.createElement('div');
  bar.className = 'vp-all';
  bar.innerHTML = '<button type="button" class="btn small" data-vp-all="1">Alle aufklappen</button><button type="button" class="btn small" data-vp-all="0">Alle zuklappen</button>';
  pop.prepend(bar);
  bar.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-vp-all]');
    if (!b) return;
    e.stopPropagation();
    pop.querySelectorAll<HTMLDetailsElement>('details.vp-sec').forEach((d) => { d.open = b.dataset.vpAll === '1'; });
  });
}
