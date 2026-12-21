import { showTagHint, tagNewlineKey } from '@/ui/tag-input';
import { onInput } from '@/core/activity';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { applySpaceMouse, spaceMouse } from './space-mouse';
import type { Asset, ModelFrame, Placement } from '@/domain/catalog';
import { dockPlace, isPortFree, matchingPorts, portBlocker, rotZ, toWorld, withGap, type WBox, type WorldPort } from '@/domain/docking';
import { snapTo, normRot } from '@/domain/placement';
import { snapIndex, snapPlace, type SnapIndex } from '@/domain/backdrop-snap';
import { createPlantMeasure } from './plant-measure';
import { anchorPoint, carry, chainDims, followers, refPoint, shiftPlace } from '@/domain/chain';
import { portInfoText, portLabel, type Port, type PortDef, type V3 } from '@/domain/ports';
import { assetPorts, portClass, turnPorts } from './ports';
import { swapLR } from '@/domain/twin';
import { createViewCube } from './view-cube';
import { startVrWalk, type VrHooks } from './vr-walk';
import { contextAction, pickByBox, RIGHT_CLICK_PX } from './pick-box';
import { boxHits, isCrossing, rectFrom } from './box-select';

/** 0.297: so lange drücken (Touch) öffnet das Radialmenü */
const LONG_PRESS_MS = 550;
/** 0.297 (Basti): so lange die rechte Maustaste halten (ohne Bewegung) öffnet das Radialmenü */
const RIGHT_HOLD_MS = 250;
import { homeDir, plumbDir, stepRoll } from './view-roll';
export type { ProjectedView, ViewSpec } from './view-projection';
import type { FlowItem } from '@/domain/simulation/flow';
import { addPointAnchors, appendFlatLines, appendSegs2d, projectView, type ProjectedView, type ViewSpec } from './view-projection';
import { buildFence, fenceLook, type FenceTagPt } from './fence-object';

/**
 * Anlage in 3D (0.030 „Neue Platzierung“).
 * - Antippen wählt ein Element; an seinen freien Anschlusspunkten erscheinen ⊕ (alle 6 Richtungen).
 * - Elemente (und neue aus der Kartenleiste) zieht man frei über den Boden im Raster;
 *   nahe an einem freien Anschlusspunkt rastet die Maschine mit einem eigenen Punkt ein (Magnet),
 *   beim Weiterziehen springt sie zum nächsten Punkt. Tab, Mausrad oder zweiter Finger wechselt den eigenen Punkt.
 * Welt: mm, Z oben, Y = Förderrichtung. Jedes Element steht mit seinem Nullpunkt auf `place`.
 * Kette (0.041): jedes Element hängt an einem Vorgänger; die Maße X/Y/Z sind der Abstand
 * vom Anschlusspunkt des Vorgängers zum eigenen Einfügepunkt YE. Bewegt man ein Element, wandern alle Nachfolger mit.
 */
export type PortAsset = Pick<Asset, 'noAutoPorts' | 'ports' | 'insert' | 'insertOffset' | 'portInfo' | 'autoOffsets'> & { model?: { frames?: ModelFrame[] } };

/** Regel aus dem Regelwerk für einen Zielpunkt: mit welchem eigenen Punkt, welcher Abstand, bevorzugt? */
export interface SceneRelation { own: string; gap: number; preferred: boolean; /** passt automatisch über den Punkt-Namen, z. B. „VZO“ */ byName?: string }

export interface SceneItem {
  uid: string;
  /** Maschine (Nummer im Katalog) */
  assetId: string;
  /** Kurzzeichen, z. B. RT1 */
  label: string;
  /** 0.250: Kurzzeichen der eingeschalteten Optionen (GO/NGO) dieser Maschine, z. B. Me1 – id = „uid#Option“ */
  opts?: SceneOptTag[];
  /** ändert sich der Schlüssel, wird das 3D-Objekt neu aufgebaut */
  key: string;
  asset: PortAsset;
  place?: Placement;
  /** Vorgänger in der Kette (null = erstes Element) */
  parent: string | null;
  /** Anschlusspunkt des Vorgängers, an dem es hängt */
  parentPort?: string;
  /** fixiert (0.051 erstes Element, 0.098 jedes): nicht ziehen, Werte gesperrt */
  locked?: boolean;
  /** 0.071: in der Positionsliste ausgeschaltet – bleibt in der Anlage, wird aber nicht gezeigt */
  off?: boolean;
  /** 0.273: gläsern (durchsichtig) zeigen, z. B. Schutzzaun – man sieht in der Animation hinein */
  glass?: boolean;
  /** 0.102: parametrisches Bauteil – Werkzeug „Maße“ anbieten */
  params?: boolean;
  /** 0.304 (Basti): Maschine hat Datenblatt/Clip im Katalog – ⓘ-Bubble neben dem Kurzzeichen */
  info?: boolean;
  /** 0.356 (Basti): Modell in X gespiegelt (Teile spiegeln, siehe domain/twin.ts) – Punkte werden mitgespiegelt */
  flip?: boolean;
  /** 0.356: nur wegen einer Spiegel-Variante ausgeblendet – die Zeichnung darf es je Ansicht trotzdem zeigen */
  offByTwin?: boolean;
  build(): Promise<THREE.Object3D>;
}

/** 0.250: Kurzzeichen einer Option am Schild der Maschine */
/** 0.280: eigene Zeiger-Bedienung einer Ebene (Zaun). `machineAt` = Abstand zur getroffenen Maschine entlang des Strahls (Infinity = keine) */
export interface SceneInput {
  down(e: PointerEvent, ray: THREE.Ray, machineAt: number): boolean;
  /** Mauszeiger über der Leinwand: CSS-Cursor (null = egal) */
  hover(e: PointerEvent, ray: THREE.Ray): string | null;
  dblclick?(e: MouseEvent, ray: THREE.Ray): boolean;
}
export interface SceneOptTag { id: string; label: string; name: string }
/**
 * 0.338 (Basti): Spiegelung der Linie – Kopie von Maschinen/Zaun/Laufwegen/Unterbau mit eigener Matrix
 * (spiegeln + verschieben, siehe domain/mirror.ts). `axis` = Spiegelachse; verschoben wird quer dazu
 * ('y' → in X, 'x' → in Y). `skip` = Teile, die nicht mitkommen ('mach' | 'fence' | 'walk' | 'sub').
 */
export interface SceneMirror { id: string; axis: 'x' | 'y'; offset: number; visible: boolean; inDrawing: boolean; glass: boolean; skip: string[] }

/** Neue Lage eines Elements */
export interface SceneMove { uid: string; place: Placement }
/** Neuer Vorgänger (beim Einrasten an einem Anschlusspunkt) */
export interface SceneLink { parent: string; parentPort: string }

/** Neues Element, das aus der Kartenleiste in die Anlage gezogen wird */
export interface NewSource { id: string; key: string; label: string; asset: PortAsset; build(): Promise<THREE.Object3D> }

export interface PortRef { uid: string; port: number }

export type ToolAction = 'swap' | 'rotate' | 'options' | 'params' | 'duplicate' | 'delete' | 'group' | 'glass' | 'twin' | 'loop' | 'update';

/**
 * Anzeige-Einstellungen für die ganze Anlage (0.044): welche Punkt-Arten (Farben) und ob die Kurzzeichen zu sehen sind.
 * Nur die Anzeige – eingerastet wird weiterhin an allen Punkten.
 */
export interface SceneDisplay {
  /** Anschlusspunkte: grau = automatisch, lila = aus Solid Edge, grün = von Hand; orange = Einfügepunkt YE */
  ports: Record<Port['source'], boolean>;
  /** Kurzzeichen (RT1 …) an den Maschinen */
  labels: boolean;
  /** Bereiche als farbige Fläche unter den Maschinen (0.046) */
  areas: boolean;
  /** Achsenkreuz X/Y/Z am Nullpunkt der Anlage (0.051) */
  axes: boolean;
  /** Werte: Lage des ersten Elements ab dem Nullpunkt der Anlage als Maßkette im Bild (0.051) */
  coords: boolean;
  /** Maßzahlen außen am Raster (0.068) */
  gridLabels: boolean;
  /** 0.223 Rasterfläche: helle Bodenfläche und Rasterlinien (unabhängig von den Maßzahlen) */
  gridArea: boolean;
  /** 0.304 ⓘ-Bubble (Datenblatt/Clip) über Maschinen mit Infos; fehlt = an */
  infos?: boolean;
}
export const DEFAULT_DISPLAY: SceneDisplay = { ports: { auto: true, cad: true, hand: true, ins: true }, labels: true, areas: true, axes: true, coords: true, gridLabels: true, gridArea: true, infos: true };

/** Ein zusammenhängendes Stück eines Bereichs (0.046): farbige Fläche unter diesen Maschinen + Schild */
export interface SceneArea { key: string; color: string; title: string; uids: string[] }

/** Aufgeklappt am gewählten Element: Werkzeugleiste und Lage/Maße (0.044: sonst nur ein kleines Symbol) */
export interface ScenePanels { tools: boolean; dims: boolean }

export interface PlantSceneOptions {
  onSelect(uid: string | null): void;
  /** 0.481: dieselbe, schon aktive Maschine wurde nochmals angeklickt (onSelect kommt dann nicht) */
  onReselect?(uid: string): void;
  /** Element wurde verschoben, gedreht oder angedockt; `moves` enthält auch die mitgewanderten Nachfolger (zuerst das Element selbst) */
  onMove(moves: SceneMove[], link?: SceneLink): void;
  /** 0.251: Name der Maschinengruppe, mit der das Element eingefügt wurde (null = keine) – Werkzeug „Gruppe“ */
  groupOf?(uid: string): string | null;
  /** 0.400 (Basti): neuerer Katalog-Stand für dieses Element? Text für den Hinweis, sonst null */
  updateOf?(uid: string): string | null;
  /** 0.128 Lesemodus: nur wählen und ansehen, nichts verschieben */
  isReadOnly?(): boolean;
  /** Element ohne Lage wurde automatisch hinten angehängt */
  onAutoPlace(uid: string, place: Placement, link?: SceneLink): void;
  /** ⊕ an einem freien Anschlusspunkt angetippt */
  /** ⊕ an einem freien Anschlusspunkt angetippt; `anchor` = wo das ⊕ auf dem Bildschirm steht (0.117: Suche am Punkt) */
  onPlus(target: PortRef, title: string, anchor?: DOMRect): void;
  /** 0.054: Symbol „N Punkte ▾“ eines Elements angetippt (Punkte egal wie sie heißen) – Liste zeigen */
  onPlusGroup?(members: PortRef[], anchor: DOMRect): void;
  onTool(uid: string, action: ToolAction): void;
  /**
   * 0.297: rechte Maustaste auf dem leeren 3D-Hintergrund gedrückt halten (oder lange drücken am Touch) – Radialmenü an dieser Stelle.
   * `hold` = rechte Taste wird noch gehalten: Ziehen wählt, Loslassen führt aus (onBackgroundRelease).
   */
  onBackgroundMenu?(x: number, y: number, hold?: boolean): void;
  /** 0.297: rechte Taste nach dem Halten losgelassen */
  onBackgroundRelease?(x: number, y: number): void;
  /** 0.061: leere Anlage – ⊕ am Nullpunkt (0,0,0) angetippt: erste Maschine wählen */
  onOriginPlus?(): void;
  /** neues Element wurde in der Anlage losgelassen */
  onDrop(src: NewSource, place: Placement, link?: SceneLink): void;
  /** Regelwerk: darf die Maschine `assetId` am Punkt `port` von Element `uid` ansetzen? */
  relate?(uid: string, port: Port, assetId: string): SceneRelation | null;
  /** Werkzeugleiste oder Lage auf-/zugeklappt (zum Merken) */
  onPanels?(p: ScenePanels): void;
  /** erstes Element fixieren (true) oder entsperren (false) (0.051) */
  onLock?(uid: string, locked: boolean): void;
  /** man hat versucht, ein fixiertes Element zu bewegen */
  onLockedTry?(uid: string): void;
  /** 0.228: Kurzzeichen am Schild im 3D geändert (leer = wieder automatisch) */
  onTagEdit?(uid: string, value: string): void;
  /** 0.228: im Lesemodus etwas ändern wollen (Hinweis zeigen) */
  onReadOnlyTry?(): void;
  /** 0.304: ⓘ-Bubble über der Maschine angeklickt – Karte mit Datenblatt/Clip öffnen */
  onInfo?(uid: string, anchor: DOMRect): void;
  /** 0.102: Nachfolger sind nachgerückt, weil ein parametrisches Bauteil länger/kürzer wurde (siehe resizing) */
  onResize?(moves: SceneMove[]): void;
  panels?: ScenePanels;
  display?: SceneDisplay;
  /** 0.227 Messen wurde ein- oder ausgeschaltet (auch per Esc / ✕ im Messfenster) */
  onMeasure?(on: boolean): void;
  /** 0.298 Rahmenauswahl ein/aus (Knopf) */
  onBoxMode?(on: boolean): void;
  /** 0.298 Markierung per Rahmen geändert (Anzahl) */
  onMarked?(uids: string[]): void;
  /** 0.298 (Basti): Aktion für alle markierten Elemente (Knöpfe am Hinweis „N markiert“, Entf) */
  onMulti?(action: 'delete' | 'glass' | 'area' | 'twin', uids: string[], anchor: DOMRect): void;
  /**
   * 0.303 (Basti): echter Linksklick ins 3D (leerer Grund oder Element, ohne Ziehen/Drehen) im normalen Modus –
   * nicht beim Messen, Rahmen, Zaun zeichnen/Zaun anklicken, Hintergrund schieben oder Setzen eines neuen Elements.
   */
  onCanvasClick?(): void;
  /** 0.338: Spiegelung im 3D verschoben (neue Verschiebung quer zur Spiegelachse, mm) */
  onMirrorMove?(id: string, offset: number): void;
  /** 0.338: Spiegelung im 3D angeklickt (ohne Ziehen) */
  onMirrorPick?(id: string): void;
}

export interface PlantScene {
  sync(items: SceneItem[]): void;
  select(uid: string | null): void;
  setGrid(step: number): void;
  /** Anzeige-Einstellungen (Punkt-Arten, Kurzzeichen) für die ganze Anlage */
  setDisplay(d: SceneDisplay): void;
  /** 0.078: Werkzeuge/Lage am gewählten Element auf-/zuklappen */
  setPanels(p: ScenePanels): void;
  setView(v: '3d' | 'plan'): void;
  /** 0.332: 3D-Ansicht aus dieser Richtung (z. B. Seitenansicht +X) */
  lookFrom(dir: THREE.Vector3): void;
  /** Bereiche (0.046) */
  setAreas(list: SceneArea[]): void;
  /** alles zeigen; `extra` = zusätzlich diesen Bereich mit ins Bild nehmen (0.219: Hintergrund) */
  fitAll(extra?: THREE.Box3): void;
  /** 0.388 nur diesen Bereich zeigen (z. B. eine Kollision) */
  zoomTo(box: THREE.Box3): void;
  /** 0.494: um einen Punkt (mm) heranzoomen, `r` = halbe Kantenlänge des Bereichs */
  zoomToPoint(at: [number, number, number], r?: number): void;
  /** ⊕-Ziel hervorheben (solange die Kartenleiste dafür offen ist) */
  setActivePlus(t: PortRef | null): void;
  /**
   * 0.102: die Maße dieses Elements werden gleich geändert (parametrisches Bauteil). Nach dem Neuaufbau rücken die
   * Nachfolger um so viel nach, wie sich ihr Anschlusspunkt verschoben hat (über onResize, ohne eigenen Rückgängig-Schritt).
   */
  resizing(uid: string): void;
  /** 0.061: ⊕ am Nullpunkt als „offen“ markieren */
  setOriginActive(on: boolean): void;
  /** Ziehen einer Karte beginnen (Zeiger ist schon unten) */
  dragNew(src: NewSource, e: PointerEvent): void;
  /** Lage, in der ein neues Element an einem Anschlusspunkt sitzt (mit Abstand aus dem Regelwerk); `own` = eigener Punkt (Index), sonst der beste */
  attachPlace(target: PortRef, src: NewSource, own?: number): Promise<Placement | null>;
  /** 0.053: eigene Punkte des neuen Elements, die an diesen Zielpunkt passen (egal wie sie heißen), der beste zuerst; weniger als 2 = keine Wahl */
  ownOptions(target: PortRef, src: NewSource): Promise<{ own: number; port: Port; /** 0.123: Drehung gegenüber dem Element am Zielpunkt (0/90/180/270) */ turn: number }[]>;
  /** 0.053: freie eigene Punkte (nicht grau-automatisch) eines Elements, wie sie als ⊕ gezeigt werden */
  freePoints(uid: string): PortRef[];
  /**
   * 0.207: alle freien, sichtbaren Anschlusspunkte von `uid` (automatische, eigene und Einfügepunkt) –
   * für die Vorschläge in der Leiste. null = Maschine noch nicht geladen.
   */
  openPoints(uid: string): PortRef[] | null;
  /**
   * 0.392: alle freien Punkte von `uid` (auch die sonst ausgeblendeten automatischen) mit ihrer Lage auf dem Bildschirm
   * (Fenster-Koordinaten) – für „Nach Typ ansetzen“. Leer = Maschine noch nicht geladen oder ausgeblendet.
   */
  freeTargets(uid: string): { ref: PortRef; port: Port; x: number; y: number }[];
  /** 0.482: belegte Punkte von `uid` mit der Maschine, die davor steht (by = deren uid) – für „belegt · …“ */
  usedTargets(uid: string): { ref: PortRef; port: Port; by: string }[];
  /** 0.394: Umriss der Maschine auf dem Bildschirm (Fenster-Koordinaten), null = nicht geladen */
  screenRect(uid: string): DOMRect | null;
  /**
   * 0.058: nächster freier Punkt zum Weiterbauen an Element `uid` (null = noch nicht geladen oder keiner frei).
   * Bevorzugt die Richtung, in der angesetzt wurde (`from` = Punkt, an dem `uid` hängt), sonst Förderrichtung +Y.
   */
  nextPoint(uid: string, from?: PortRef | null): PortRef | null;
  /** 0.054: aus dem Symbol „N Punkte ▾“ diesen Punkt zeigen */
  pickPlus(t: PortRef): void;
  /** Freier Punkt, an den die Maschine laut Regelwerk bevorzugt kommt (zuerst am Element `uid`) */
  preferredTarget(assetId: string, uid: string | null): PortRef | null;
  /** Alle gleich guten freien Punkte dafür (z. B. zwei „VZO“), der erste = preferredTarget */
  candidateTargets(assetId: string, uid: string | null): PortRef[];
  /** Punkte zur Auswahl im Bild zeigen (nummeriert wie in der Liste), null = keine */
  setHint(list: PortRef[] | null): void;
  /**
   * 0.117: Ghost-Vorschau – die Maschine `src` halbdurchsichtig grün so zeigen, wie sie am Punkt `t` einrasten würde.
   * null = Vorschau weg.
   */
  previewAt(t: PortRef | null, src?: NewSource): void;
  /** Anschlusspunkt hinter einem Verweis */
  portOf(t: PortRef): Port | null;
  /** Titel eines Anschlusspunkts, z. B. „RT2 · Rechts“ */
  portTitle(t: PortRef): string;
  /** Gesamtbild der Anlage (schräg von oben, weißer Hintergrund) mit Beschriftung je Element, als JPEG-Daten-URL */
  overview(width: number, height: number, tags: Map<string, string>, withAreas?: boolean): string | null;
  /** 0.129: Anlage als Zeichnung (helle Flächen, dunkle Kanten), ohne Beschriftung und ohne Bereiche – fürs Deckblatt */
  drawing(width: number, height: number): string | null;
  /**
   * 0.249 Angebot: nur die Maschine einer Position, freigestellt (durchsichtiger Hintergrund, ohne Raster,
   * Anschlusspunkte, Koordinatensystem und Schilder), schräg von vorne, als PNG-Daten-URL; null = Modell nicht geladen
   */
  itemPicture(uid: string, width: number, height: number): string | null;
  /** 0.131/0.132 Zeichnung: Ansicht als 2D-Linien, sichtbar + verdeckt (wartet, bis alle Modelle geladen sind) */
  projectView(spec: ViewSpec): Promise<ProjectedView | null>;
  /** 0.144 Animation: geladene, sichtbare Positionen mit Punkten, Lage und Länge (für den Weg des Stamms) */
  flowItems(): FlowItem[];
  /** 0.234 Außenmaße jeder Maschine in der Welt (mm) – z. B. für Prozesssymbole mittig über der Maschine */
  itemBoxes(): Map<string, { min: V3; max: V3 }>;
  /** 0.388 Kollisionsprüfung: sichtbare Maschinen mit ihrem 3D-Objekt (Welt-Lage) */
  machineObjects(): { uid: string; obj: THREE.Object3D }[];
  /** 0.235 warten, bis alle Modelle aufgebaut sind (höchstens 30 s) */
  whenBuilt(): Promise<void>;
  /** 0.144 Animation: eigenes 3D dazulegen (null = wieder weg) */
  setLayer(o: THREE.Object3D | null): void;
  /** Rundlauf: Verbindungen „Schleife geschlossen“ (grün gestrichelt) als eigene Ebene, nicht anklickbar (null = keine) */
  setLoopLayer(o: THREE.Object3D | null): void;
  /** Rundlauf: Fahrweg des Schnittbilds (null = keiner) */
  setRouteLayer(o: THREE.Object3D | null): void;
  /** 0.219 Hintergründe (DWG/DXF): eigene Ebene unter der Anlage, nicht anklickbar, nicht im Angebotsbild (null = weg) */
  setBackdrop(o: THREE.Object3D | null): void;
  /**
   * Punktwolken (3D-Scans): eigene Ebene, nicht anklickbar, nicht im Angebotsbild (null = weg).
   * `pick` liefert beim Messen den vordersten Scanpunkt am Sichtstrahl.
   */
  setClouds(o: THREE.Object3D | null, pick?: (ray: THREE.Ray, tol: number) => THREE.Vector3 | null, draw?: CloudDraw): void;
  /** Punktwolken Stufe 2: Maschinen, die in Scanpunkte ragen (Schild rot) */
  setClash(uids: Iterable<string>): void;
  /**
   * 0.280 Sicherheitszaun: eigene Ebene (je Zaun eine Gruppe mit userData.uid „fence:<id>“) – kommt mit ins Angebotsbild,
   * in die Zeichnung und ins „Alles zeigen“. userData.normal(true) schaltet gläserne Zäune fürs Bild kurz normal.
   */
  setFence(o: THREE.Object3D | null): void;
  /** 0.280 Zaun: Zeiger-Bedienung (zeichnen, Ecken/Türen ziehen); `down` true = Zeiger gehört dem Zaun */
  setFenceInput(h: SceneInput | null): void;
  /**
   * 0.309/0.311 Hallen (Stützen + Sägeboden): Gruppe mit je Halle einem Kind (userData.uid „hall:<id>“). Kind `visible` = im 3D zu sehen,
   * userData.inDrawing = kommt in die Zeichnung (auch wenn im 3D ausgeblendet). null = keine Halle.
   */
  setHall(o: THREE.Object3D | null): void;
  /**
   * 0.378 (Basti): fremde 3D-Daten (IFC/STEP) – Gruppe mit je Import einem Kind (userData.uid „imp:<id>“, visible = im 3D,
   * userData.inDrawing = in die Zeichnung). Nicht anklickbar, nicht im Angebotsbild. null = keine.
   */
  setImports(o: THREE.Object3D | null): void;
  /**
   * 0.314 Übergänge und Laufwege: Gruppe mit je Laufweg einem Kind (userData.uid „walk:<id>“, visible = im 3D,
   * userData.inDrawing = in die Zeichnung, userData.tagPts = Kurzzeichen). null = keine.
   */
  setWalkways(o: THREE.Object3D | null): void;
  /** 0.314: Zeiger-Bedienung der Laufwege (Zeichnen, Eckpunkte ziehen) – kommt vor dem Zaun dran */
  setWalkInput(h: SceneInput | null): void;
  /**
   * 0.330 Fundament & Stahlunterbau: Gruppe mit je Unterbau einem Kind (visible = im 3D, userData.inDrawing), darin
   * „Fundament“/„Stahlbau“/„Querlage“ mit userData.uid „sub:<id>:fund|steel|cross“. null = keiner.
   */
  setSubs(o: THREE.Object3D | null): void;
  /** 0.330: Zeiger-Bedienung des Unterbaus – kommt vor den Laufwegen dran */
  setSubInput(h: SceneInput | null): void;
  /**
   * 0.338 (Basti): Spiegelungen der ganzen Linie – je Spiegelung eine Kopie (teilt Geometrie/Material), folgt der Linie
   * von selbst. Kommt in die Zeichnung (uid „mir:<id>:<Original>“), nicht ins Angebotsbild und nicht in den 3D-Export.
   */
  setMirrors(list: SceneMirror[]): void;
  /** 0.330: Fangpunkt an echten Maschinenkanten (Ecke, Kantenmitte, Kante …) unter dem Zeiger, Welt-mm; null = keiner */
  modelSnap(clientX: number, clientY: number): { p: THREE.Vector3; label: string } | null;
  /** 0.280: Bildschirmpunkt (clientX/Y) eines Weltpunkts */
  screenPos(p: THREE.Vector3): { x: number; y: number };
  /** 0.280: Fangpunkt auf Hintergründen (DWG/DXF) nahe (x, y), höchstens `tol` mm entfernt */
  backdropSnap(x: number, y: number, tol: number): { x: number; y: number } | null;
  /** 0.144 Animation: wird bei jedem Bild aufgerufen (dt in Sekunden); null = aus */
  onFrame(cb: ((dt: number) => void) | null): void;
  /**
   * 0.166 Animation: eigene Zeiger-Bedienung für die dazugelegte Ebene. `down` true = Zeiger gehört der Ebene
   * (keine Auswahl, kein Drehen der Ansicht); `hover` true = Zeiger steht über etwas Ziehbarem.
   */
  setLayerInput(h: { down(e: PointerEvent, ray: THREE.Ray): boolean; hover(ray: THREE.Ray): boolean } | null): void;
  /** 0.166: Sichtstrahl unter dem Bildschirmpunkt */
  rayAt(clientX: number, clientY: number): THREE.Ray;
  /** 0.144 Animation: Kamera folgt diesem Punkt (null = nicht mehr folgen) */
  follow(p: THREE.Vector3 | null): void;
  /** 0.227 Messen in der Anlage ein/aus (Punkte an Maschinen und Hintergründen) */
  setMeasure(on: boolean): void;
  measuring(): boolean;
  /** 0.298 Rahmenauswahl (wie AutoCAD) ein/aus – dreht die linke Maustaste dann nicht mehr */
  setBoxMode(on: boolean): void;
  boxMode(): boolean;
  /** 0.298: per Rahmen markierte Elemente (mehr als eins; eins = normale Auswahl) */
  marked(): string[];
  /**
   * 0.305 STEP/IFC-Export: alle sichtbaren Maschinen und Zäune. `frame` = Bezug (Lage in der Anlage, matrixWorld),
   * `content` = 3D-Inhalt darin; `key` = gleiche 3D-Form (gleiches Asset/Maße) → nur einmal exportieren.
   */
  exportObjects(): Promise<{ uid: string; key: string; frame: THREE.Object3D; content: THREE.Object3D }[]>;
  /**
   * 0.483 VR-Begehung: Anlage per WebXR in der Brille zeigen. Direkt aus dem Klick aufrufen (Browser verlangt
   * eine Nutzeraktion). Das 3D am Bildschirm ruht, solange die Brille läuft. `onEnd` = Brille wieder aus.
   */
  /** 0.497: mode 'ar' = Mixed Reality (Passthrough) */
  enterVr(onEnd?: () => void, onStatus?: (text: string, kind?: 'ok' | 'err') => void, hooks?: VrHooks, mode?: 'vr' | 'ar'): Promise<void>;
  vrActive(): boolean;
  dispose(): void;
}

/** Punktwolken Stufe 2: Schnitt für die Zeichnung */
export interface CloudDraw {
  cut(spec: ViewSpec): { uid: string; segs: number[] }[];
  pending(): number;
}

interface Node {
  uid: string;
  assetId: string;
  key: string;
  label: string;
  asset: PortAsset;
  group: THREE.Group;
  obj: THREE.Object3D | null;
  local: THREE.Box3 | null;
  ports: Port[];
  place?: Placement;
  parent: string | null;
  parentPort?: string;
  locked: boolean;
  /** 0.071: ausgeblendet */
  /** 0.273: gläsern gezeigt */
  glass?: boolean;
  off?: boolean;
  /** 0.356: Modell in X gespiegelt */
  flip?: boolean;
  /** 0.356: nur wegen Spiegel-Variante ausgeblendet */
  offByTwin?: boolean;
  /** 0.102: parametrisches Bauteil */
  params?: boolean;
  tag: HTMLElement;
  /** 0.250: Kurzzeichen der Optionen (neben dem Schild) */
  opts?: SceneOptTag[];
  /** 0.304: ⓘ-Bubble (nur bei Maschinen mit Datenblatt/Clip) */
  info?: HTMLElement;
  building: number;
}

interface Target { uid: string; port: number; wp: WorldPort; show: THREE.Vector3; title: string }

/** 0.356: Anschlusspunkt einer in X gespiegelten Maschine (Links/Rechts tauschen die Seite) */
const FLIP_WHERE: Record<string, string> = { links: 'rechts', rechts: 'links' };
function flipPort(p: Port): Port {
  const q: Port = { ...p, pos: [-p.pos[0] + 0, p.pos[1], p.pos[2]], dir: [-p.dir[0] + 0, p.dir[1], p.dir[2]] };
  if (p.source === 'auto') q.name = swapLR(p.name) ?? p.name;
  if (p.where) q.where = p.where.map((w) => (FLIP_WHERE[w] ?? w) as typeof w);
  return q;
}

const css = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

const MAGNET_PX = 70;   // so nah muss man an einen Punkt, damit er einrastet
const RELEASE_PX = 110; // so weit weg löst er sich wieder
/** 0.117 Snap-Vorschau: passende Punkte (Name/Regelwerk) ziehen schon von weiter weg an */
const FIT_PX = 170;
const FIT_RELEASE_PX = 210;

/** 0.117: Modell als Ghost zeigen – halbdurchsichtig, grün = rastet ein, blau = frei */
function ghostify(obj: THREE.Object3D): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.38, depthWrite: false });
  obj.traverse((c) => {
    const m = c as THREE.Mesh & { material?: THREE.Material | THREE.Material[] };
    if (!m.material) return;
    if (m.isMesh) {
      if (!m.userData.shared) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
      m.material = mat;
    } else for (const x of Array.isArray(m.material) ? m.material : [m.material]) { x.transparent = true; x.opacity = 0.35; }
  });
  return mat;
}
const GHOST_FREE = 0x3b82f6, GHOST_FIT = 0x16a34a;

/**
 * 0.273 (Basti): Element gläsern zeigen – Farbe bleibt, aber durchsichtig und ohne Tiefe zu verdecken,
 * so sieht man den Stamm und die Bearbeitung dahinter. Die Materialien der Modelle sind oft geteilt
 * (Zwischenspeicher) → je Original-Material eine gläserne Kopie, das Original merkt sich das Teil.
 */
const GLASS_OPACITY = 0.16, GLASS_LINE_OPACITY = 0.3;
const glassCopies = new WeakMap<THREE.Material, THREE.Material>();
function glassOf(m: THREE.Material, line: boolean): THREE.Material {
  let g = glassCopies.get(m);
  if (!g) {
    g = m.clone();
    g.transparent = true;
    g.opacity = Math.min(m.opacity ?? 1, line ? GLASS_LINE_OPACITY : GLASS_OPACITY);
    g.depthWrite = false;
    g.userData.glass = true;
    glassCopies.set(m, g);
  }
  return g;
}
/** gläsern an/aus an einem Modell (wiederholt aufrufbar, ändert nur, was nötig ist) */
export function setGlassObj(obj: THREE.Object3D, on: boolean): void {
  obj.traverse((c) => {
    const m = c as THREE.Mesh & { material?: THREE.Material | THREE.Material[] };
    if (!m.material || m.userData.glow) return;
    const orig = m.userData.glassOrig as THREE.Material | THREE.Material[] | undefined;
    if (on && !orig) {
      const line = !(m as THREE.Mesh).isMesh;
      m.userData.glassOrig = m.material;
      m.material = Array.isArray(m.material) ? m.material.map((x) => glassOf(x, line)) : glassOf(m.material, line);
    } else if (!on && orig) {
      m.material = orig;
      delete m.userData.glassOrig;
    }
  });
}

export function createPlantScene(container: HTMLElement, opts: PlantSceneOptions): PlantScene {
  container.classList.add('plant-scene');
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  // Punktwolken: Schnitt-Box über Schnittebenen je Material
  renderer.localClippingEnabled = true;
  container.append(renderer.domElement);
  const dom = renderer.domElement;

  const overlay = document.createElement('div');
  overlay.className = 'ps-overlay';
  container.append(overlay);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1e7);
  camera.up.set(0, 0, 1);
  let viewSize = 10000;
  const controls = new OrbitControls(camera, dom);
  controls.enableDamping = true;
  controls.zoomToCursor = true;
  // ein Finger dreht, zwei Finger zoomen/schieben
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

  scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(1, -2, 3);
  scene.add(sun);

  const world = new THREE.Group();
  scene.add(world);
  // 0.144 Animation
  let layer: THREE.Object3D | null = null;
  let loopLayer: THREE.Object3D | null = null;
  let routeLayer: THREE.Object3D | null = null;
  let backdrop: THREE.Object3D | null = null;
  let cloudRoot: THREE.Object3D | null = null;
  let cloudPick: ((ray: THREE.Ray, tol: number) => THREE.Vector3 | null) | null = null;
  let cloudDraw: CloudDraw | null = null;
  // 0.280 Sicherheitszaun
  let fenceRoot: THREE.Object3D | null = null;
  let fenceInput: SceneInput | null = null;
  let hallRoot: THREE.Object3D | null = null;
  let impRoot: THREE.Object3D | null = null;
  let walkRoot: THREE.Object3D | null = null;
  let walkInput: SceneInput | null = null;
  let subRoot: THREE.Object3D | null = null;
  let subInput: SceneInput | null = null;
  // 0.338 Spiegelungen
  let mirrors: SceneMirror[] = [];
  const mirRoot = new THREE.Group();
  mirRoot.name = 'mirrors';
  scene.add(mirRoot);
  let mirSig = '';
  let mirCheck = 0;
  let mirDrag: { id: string; axis: 'x' | 'y'; start: number; off: number; p0: THREE.Vector3; plane: THREE.Plane; pointer: number; sx: number; sy: number; moved: boolean; g: THREE.Object3D } | null = null;
  /** 0.330: Teile des Unterbaus mit eigener uid (Fundament/Stahlbau/Querlage); `all` = auch im 3D ausgeblendete */
  const subParts = (all = false) => (subRoot?.children ?? []).filter((u) => u.userData.subId && u.userData.subId !== '__draw' && (all || u.visible)).flatMap((u) => u.children.filter((c) => c.userData.uid));
  let bgIdx: { at: number; idx: SnapIndex | null } | null = null;
  let frameCb: ((dt: number) => void) | null = null;
  let layerInput: { down(e: PointerEvent, ray: THREE.Ray): boolean; hover(ray: THREE.Ray): boolean } | null = null;
  let followAt: THREE.Vector3 | null = null;
  /** Boden: helle Fläche, Raster und Bemaßung (eine Gruppe – fürs Angebotsbild ausblendbar) */
  let grid: THREE.Group | null = null;

  const nodes = new Map<string, Node>();
  let order: string[] = [];
  let selected: string | null = null;
  let activePlus: PortRef | null = null;
  /** Punkt-Auswahl aus der Leiste (0.045): diese ⊕ zusätzlich zeigen, nummeriert */
  let hint: PortRef[] | null = null;
  let gridStep = 100;
  let fitted = false;
  let view: '3d' | 'plan' = '3d';
  let display: SceneDisplay = structuredClone({ ...DEFAULT_DISPLAY, ...opts.display });
  const panels: ScenePanels = { tools: false, dims: false, ...opts.panels };
  const shows = (p: Port | undefined) => !!p && display.ports[p.source] !== false;

  // ---------- Größe und Kamera ----------
  /** 0.461: Bildfläche wurde geleert (Größe geändert, Vorschaubild) → im nächsten Bild sofort neu zeichnen */
  let forceDraw = true;
  const resize = () => {
    const w = container.clientWidth || 300;
    const h = container.clientHeight || 300;
    renderer.setSize(w, h, false);
    forceDraw = true;
    setFrustum(w / h);
  };
  function setFrustum(aspect: number) {
    camera.top = viewSize / 2; camera.bottom = -viewSize / 2;
    camera.left = (-viewSize / 2) * aspect; camera.right = (viewSize / 2) * aspect;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  let anim: { from: THREE.Vector3; to: THREE.Vector3; t0: number; spin?: number } | null = null;
  function turnTo(dir: THREE.Vector3) {
    const to = dir.clone().normalize();
    if (Math.abs(to.z) > 0.999) to.copy(plumbDir(to.z));
    anim = { from: camera.position.clone().sub(controls.target).normalize(), to, t0: performance.now() };
  }
  function turnBy(dx: number, dy: number) {
    const e = camera.matrixWorld.elements;
    const v = new THREE.Vector3(e[0] * dx + e[4] * dy, e[1] * dx + e[5] * dy, e[2] * dx + e[6] * dy);
    const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
    const i = a.indexOf(Math.max(...a));
    const axis = new THREE.Vector3();
    axis.setComponent(i, Math.sign(v.getComponent(i)));
    turnTo(axis);
  }
  /** ⟲/⟳ am Würfel: Ansicht 90° um die Hochachse drehen (wird gemerkt, 0.048) */
  function spinBy(delta: 1 | -1) {
    const a = stepRoll(delta);
    const from = camera.position.clone().sub(controls.target).normalize();
    anim = { from, to: from.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), a), t0: performance.now(), spin: a };
  }
  // 0.110: Schloss am Würfel – gesperrt nur Zoomen/Schieben, kein Drehen
  const cube = createViewCube(container, (d) => { if (view === 'plan') setView('3d', false); turnTo(d); }, () => { setView('3d', false); fitAll(); }, turnBy, spinBy, (l) => {
    controls.enableRotate = view === '3d' && !l;
    if (l) { anim = null; if (view === '3d') lockedDir = camera.position.clone().sub(controls.target).normalize(); }
  });
  /** Blickrichtung beim Sperren (3D), damit Grundriss → 3D wieder dorthin zurückkehrt */
  let lockedDir: THREE.Vector3 | null = null;

  // ---------- Außenmaße in der Welt ----------
  function wbox(n: Node, place = n.place): WBox | null {
    if (!n.local || !place) return null;
    const a = rotZ(n.local.min.toArray() as V3, place.rot);
    const b = rotZ(n.local.max.toArray() as V3, place.rot);
    return {
      min: [Math.min(a[0], b[0]) + place.x, Math.min(a[1], b[1]) + place.y, n.local.min.z + place.z],
      max: [Math.max(a[0], b[0]) + place.x, Math.max(a[1], b[1]) + place.y, n.local.max.z + place.z],
    };
  }
  const box3 = (b: WBox) => new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max));

  function sceneBox(withHall = true, withMirrors = false): THREE.Box3 {
    const b = new THREE.Box3();
    for (const n of nodes.values()) { const w = wbox(n); if (w && n.obj) b.union(box3(w)); }
    if (fenceRoot?.visible) for (const c of fenceRoot.children) if (c.visible) b.union(new THREE.Box3().setFromObject(c));
    if (withHall && hallRoot) for (const c of hallRoot.children) if (c.visible) b.union(new THREE.Box3().setFromObject(c));
    if (withHall && impRoot) for (const c of impRoot.children) if (c.visible && c.children.length) b.union(new THREE.Box3().setFromObject(c));
    if (walkRoot) for (const c of walkRoot.children) if (c.visible && c.userData.uid && c.userData.uid !== '__draw') b.union(new THREE.Box3().setFromObject(c));
    for (const c of subParts()) b.union(new THREE.Box3().setFromObject(c));
    // 0.338: sichtbare Spiegelungen
    if (withMirrors) for (const g of mirRoot.children) if (g.visible && g.children.length) b.union(new THREE.Box3().setFromObject(g));
    return b;
  }

  /** keep (0.394, Basti): beim Platzieren die aktuelle Blickrichtung behalten – nur Ausschnitt nachführen */
  function fitAll(extra?: THREE.Box3, keep = false) {
    const box = sceneBox(true, true);
    if (extra && !extra.isEmpty()) box.union(extra);
    if (box.isEmpty()) box.set(new THREE.Vector3(-2000, -2000, 0), new THREE.Vector3(2000, 2000, 1000));
    // Achsenkreuz sichtbar: den Nullpunkt der Anlage mit ins Bild nehmen (0.051)
    else if (display.axes) box.expandByPoint(new THREE.Vector3(0, 0, 0));
    frameBox(box, 6000, keep);
  }
  /** Ausschnitt auf diesen Bereich (mindestens `minR` mm groß) */
  function frameBox(box: THREE.Box3, minR: number, keep = false) {
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z, minR);
    camera.near = 1; camera.far = r * 200;
    anim = null;
    // gesperrte Ansicht (0.110): Blickrichtung behalten, nur Ausschnitt anpassen
    let dir = view === 'plan' ? plumbDir(1) : homeDir();
    if (view === '3d' && cube.locked && lockedDir) dir = lockedDir.clone();
    if (keep && view === '3d') dir = camera.position.clone().sub(controls.target);
    camera.position.copy(center).addScaledVector(dir.normalize(), r * 20);
    controls.target.copy(center);
    camera.zoom = 1;
    // Platz für Kopfleiste und Dock lassen
    viewSize = r * (view === 'plan' ? 1.45 : 1.05);
    setFrustum((container.clientWidth || 300) / (container.clientHeight || 300));
    // Anlage etwas über die Bildmitte schieben: unten liegen Dock und Kartenleiste
    camera.lookAt(center);
    camera.updateMatrixWorld(true);
    const e = camera.matrixWorld.elements;
    const shift = new THREE.Vector3(e[4], e[5], e[6]).multiplyScalar(-viewSize * (view === 'plan' ? 0.04 : 0.14));
    camera.position.add(shift);
    controls.target.add(shift);
    controls.update();
    updateGrid();
  }

  /** Gesamtbild für das Angebot: eigene Kamera, ohne Raster und Auswahlrahmen */
  /**
   * 0.129 Zeichnung: 1. Durchgang einheitlich helle Flächen (nur Licht und Schatten), 2. Durchgang Flächennormalen;
   * wo sich die Normale sprunghaft ändert (Kante, Umriss), wird eine dunkle Linie gezeichnet.
   */
  function drawingPasses(g: CanvasRenderingContext2D, cam: THREE.Camera, width: number, height: number): [number, number, number, number] | null {
    const clear = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    const before = scene.overrideMaterial;
    const fill = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const normal = new THREE.MeshNormalMaterial();
    const grab = () => {
      const c = document.createElement('canvas');
      c.width = width; c.height = height;
      const x = c.getContext('2d', { willReadFrequently: true })!;
      x.drawImage(renderer.domElement, 0, 0, width, height);
      return x.getImageData(0, 0, width, height);
    };
    try {
      renderer.setClearColor(0xffffff, 1);
      scene.overrideMaterial = fill;
      renderer.render(scene, cam);
      const shade = grab();
      renderer.setClearColor(0x000000, 1);
      scene.overrideMaterial = normal;
      renderer.render(scene, cam);
      const nrm = grab();
      const s = shade.data, n = nrm.data;
      const edge = new Uint8Array(width * height);
      const diff = (i: number, j: number) => Math.abs(n[i] - n[j]) + Math.abs(n[i + 1] - n[j + 1]) + Math.abs(n[i + 2] - n[j + 2]);
      let x0 = width, y0 = height, x1 = -1, y1 = -1;
      for (let y = 0; y < height - 1; y++) {
        for (let x = 0; x < width - 1; x++) {
          const i = (y * width + x) * 4;
          if (diff(i, i + 4) > 60 || diff(i, i + width * 4) > 60) {
            edge[y * width + x] = 1; edge[y * width + x + 1] = 1;
            if (x < x0) x0 = x; if (x + 1 > x1) x1 = x + 1; if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
        }
      }
      for (let p = 0, i = 0; p < width * height; p++, i += 4) {
        if (edge[p]) { s[i] = 40; s[i + 1] = 44; s[i + 2] = 52; s[i + 3] = 255; continue; }
        // Flächen aufhellen: Schattierung nur angedeutet
        const l = (s[i] + s[i + 1] + s[i + 2]) / 3;
        const v = Math.round(255 - (255 - l) * 0.35);
        s[i] = v; s[i + 1] = v; s[i + 2] = Math.min(255, v + 3); s[i + 3] = 255;
      }
      g.putImageData(shade, 0, 0);
      return x1 < 0 ? null : [x0, y0, x1, y1];
    } finally {
      scene.overrideMaterial = before;
      renderer.setClearColor(clear, alpha);
      fill.dispose(); normal.dispose();
    }
  }

  // ---------- 0.338 (Basti): Spiegelungen der Linie ----------
  /**
   * Kopie ohne userData-Kopie (Object3D.clone kopiert userData per JSON – gläserne Teile tragen dort Materialien).
   * Geometrie und Material werden geteilt, nichts davon darf beim Wegwerfen freigegeben werden.
   */
  function cloneLite(o: THREE.Object3D): THREE.Object3D | null {
    if (o.userData.glow) return null;
    let c: THREE.Object3D;
    const im = o as THREE.InstancedMesh, m = o as THREE.Mesh;
    if (im.isInstancedMesh) {
      const x = new THREE.InstancedMesh(im.geometry, im.material, im.count);
      x.instanceMatrix = im.instanceMatrix;
      if (im.instanceColor) x.instanceColor = im.instanceColor;
      x.frustumCulled = false;
      c = x;
    } else if (m.isMesh) c = new THREE.Mesh(m.geometry, m.material);
    else if ((o as THREE.LineSegments).isLineSegments) c = new THREE.LineSegments((o as THREE.LineSegments).geometry, (o as THREE.LineSegments).material);
    else if ((o as THREE.Line).isLine) c = new THREE.Line((o as THREE.Line).geometry, (o as THREE.Line).material);
    else if ((o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite) return null;
    else c = new THREE.Group();
    c.position.copy(o.position); c.quaternion.copy(o.quaternion); c.scale.copy(o.scale);
    c.matrixAutoUpdate = o.matrixAutoUpdate;
    if (!o.matrixAutoUpdate) c.matrix.copy(o.matrix);
    c.visible = o.visible;
    c.renderOrder = o.renderOrder;
    if (o.userData.toDrawing) c.userData.toDrawing = true;
    for (const k of o.children) { const kc = cloneLite(k); if (kc) c.add(kc); }
    return c;
  }
  /** was mitgespiegelt wird: Maschinen, Zaun, Laufwege, Unterbau (wie im 3D zu sehen) */
  function mirrorSources(): { uid: string; part: string; obj: THREE.Object3D; matrix: THREE.Matrix4 }[] {
    const out: { uid: string; part: string; obj: THREE.Object3D; matrix: THREE.Matrix4 }[] = [];
    for (const n of nodes.values()) {
      if (!n.obj || !n.place || n.off || !n.group.visible || n.uid === '__new') continue;
      const to = (n.group.userData.to as THREE.Vector3 | undefined) ?? n.group.position;
      out.push({ uid: n.uid, part: 'mach', obj: n.obj, matrix: new THREE.Matrix4().compose(to, n.group.quaternion, n.group.scale) });
    }
    const world = (c: THREE.Object3D) => { c.updateWorldMatrix(true, false); return c.matrixWorld.clone(); };
    if (fenceRoot?.visible) for (const c of fenceRoot.children) if (c.visible && c.userData.uid) out.push({ uid: c.userData.uid as string, part: 'fence', obj: c, matrix: world(c) });
    for (const c of walkRoot?.children ?? []) if (c.visible && String(c.userData.uid ?? '').startsWith('walk:')) out.push({ uid: c.userData.uid as string, part: 'walk', obj: c, matrix: world(c) });
    for (const c of subParts()) out.push({ uid: c.userData.uid as string, part: 'sub', obj: c, matrix: world(c) });
    return out;
  }
  /** Stand der Linie (billig): ändert er sich, werden die Spiegelungen neu aufgebaut */
  function mirrorSig(): string {
    if (!mirrors.length) return '';
    const parts: string[] = [JSON.stringify(mirrors)];
    for (const n of nodes.values()) {
      if (!n.obj || !n.place || n.off || !n.group.visible) continue;
      const to = (n.group.userData.to as THREE.Vector3 | undefined) ?? n.group.position;
      parts.push(`${n.obj.uuid}@${Math.round(to.x)},${Math.round(to.y)},${Math.round(to.z)},${n.group.rotation.z.toFixed(4)},${n.glass ? 1 : 0}`);
    }
    for (const root of [fenceRoot, walkRoot, subRoot]) {
      if (!root) continue;
      parts.push(`${root.uuid}:${root.visible ? 1 : 0}`);
      for (const c of root.children) parts.push(`${c.uuid}:${c.visible ? 1 : 0}:${c.children.length}`);
    }
    return parts.join('|');
  }
  const mirrorMat = (m: Pick<SceneMirror, 'axis' | 'offset'>) => (m.axis === 'y'
    ? new THREE.Matrix4().set(-1, 0, 0, m.offset, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)
    : new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, m.offset, 0, 0, 1, 0, 0, 0, 0, 1));
  function rebuildMirrors() {
    mirSig = mirrorSig();
    for (const g of [...mirRoot.children]) mirRoot.remove(g);
    if (!mirrors.length) return;
    const src = mirrorSources();
    for (const m of mirrors) {
      const g = new THREE.Group();
      g.matrixAutoUpdate = false;
      g.matrix.copy(mirrorMat(m));
      g.userData.mirrorId = m.id;
      g.userData.inDrawing = m.inDrawing;
      g.visible = m.visible;
      for (const s of src) {
        if (m.skip.includes(s.part)) continue;
        const c = cloneLite(s.obj);
        if (!c) continue;
        c.matrixAutoUpdate = false;
        c.matrix.copy(s.matrix);
        c.visible = true;
        c.userData.uid = `mir:${m.id}:${s.uid}`;
        g.add(c);
      }
      if (m.glass) setGlassObj(g, true);
      mirRoot.add(g);
    }
    mirRoot.updateMatrixWorld(true);
  }
  /** im Bild-Takt: Linie geändert → Spiegelungen nachziehen (höchstens alle 300 ms prüfen) */
  function checkMirrors(now: number) {
    if (!mirrors.length || mirDrag || now - mirCheck < 300) return;
    mirCheck = now;
    if (mirrorSig() !== mirSig) { rebuildMirrors(); updateGrid(); }
  }
  /** Spiegelung unter dem Zeiger (nur wenn keine Maschine davor liegt) */
  function mirrorAt(cx: number, cy: number): { id: string; g: THREE.Object3D; point: THREE.Vector3 } | null {
    const groups = mirRoot.children.filter((g) => g.visible);
    if (!groups.length) return null;
    const rc = rayAt(cx, cy);
    const hit = rc.intersectObjects(groups, true).find((h) => (h.object as THREE.Mesh).isMesh && h.object.visible);
    if (!hit) return null;
    const mh = rc.intersectObjects([...nodes.values()].filter((n) => n.group.visible).map((n) => n.group), true).find((h) => h.object.userData.uid && (h.object as THREE.Mesh).isMesh);
    if (mh && mh.distance < hit.distance) return null;
    let g: THREE.Object3D | null = hit.object;
    while (g && g.parent !== mirRoot) g = g.parent;
    return g ? { id: g.userData.mirrorId as string, g, point: hit.point.clone() } : null;
  }
  function startMirrorDrag(e: PointerEvent, h: { id: string; g: THREE.Object3D; point: THREE.Vector3 }): boolean {
    const m = mirrors.find((x) => x.id === h.id);
    if (!m) return false;
    // Ebene durch den Treffpunkt, die die Verschiebe-Achse enthält und möglichst zum Betrachter zeigt
    const a = m.axis === 'y' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const look = new THREE.Vector3();
    camera.getWorldDirection(look);
    const nrm = look.clone().addScaledVector(a, -look.dot(a));
    if (nrm.lengthSq() < 1e-6) nrm.set(0, 0, 1);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(nrm.normalize(), h.point);
    mirDrag = { id: m.id, axis: m.axis, start: m.offset, off: m.offset, p0: h.point, plane, pointer: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, g: h.g };
    controls.enabled = false;
    window.addEventListener('pointermove', onMirrorMove);
    window.addEventListener('pointerup', onMirrorUp);
    window.addEventListener('pointercancel', onMirrorUp);
    return true;
  }
  const onMirrorMove = (e: PointerEvent) => {
    const d = mirDrag;
    if (!d || e.pointerId !== d.pointer) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5) return;
    d.moved = true;
    dom.style.cursor = 'grabbing';
    const p = new THREE.Vector3();
    if (!rayAt(e.clientX, e.clientY).ray.intersectPlane(d.plane, p)) return;
    const delta = d.axis === 'y' ? p.x - d.p0.x : p.y - d.p0.y;
    // auf 10 mm (mit Strg auf ganze 100 mm)
    const step = e.ctrlKey || e.metaKey ? 100 : 10;
    d.off = Math.round((d.start + delta) / step) * step;
    d.g.matrix.copy(mirrorMat({ axis: d.axis, offset: d.off }));
    d.g.updateMatrixWorld(true);
  };
  const onMirrorUp = (e: PointerEvent) => {
    const d = mirDrag;
    if (!d || e.pointerId !== d.pointer) return;
    mirDrag = null;
    controls.enabled = true;
    dom.style.cursor = '';
    window.removeEventListener('pointermove', onMirrorMove);
    window.removeEventListener('pointerup', onMirrorUp);
    window.removeEventListener('pointercancel', onMirrorUp);
    if (d.moved && d.off !== d.start) {
      const m = mirrors.find((x) => x.id === d.id);
      if (m) m.offset = d.off;
      opts.onMirrorMove?.(d.id, d.off);
    } else if (!d.moved) opts.onMirrorPick?.(d.id);
  };

  async function viewOf(spec: ViewSpec): Promise<ProjectedView | null> {
    // bis zu 30 s warten, bis alle Modelle aufgebaut sind
    for (let i = 0; i < 120 && [...nodes.values()].some((n) => n.uid !== '__new' && n.place && !n.obj); i++) {
      await new Promise((r) => setTimeout(r, 250));
    }
    for (const n of nodes.values()) n.group.position.copy(n.group.userData.to ?? n.group.position);
    // 0.356 (Basti): Spiegel-Variante – die Ansicht darf die im 3D gerade nicht gezeigte Seite zeigen
    const twinOn = new Set(spec.on ?? []);
    const twinWas = new Map<THREE.Object3D, boolean>();
    for (const n of nodes.values()) if (n.off && n.offByTwin && twinOn.has(n.uid) && n.obj && n.place) { twinWas.set(n.group, n.group.visible); n.group.visible = true; }
    const items = [...nodes.values()].filter((n) => n.obj && n.place && n.group.visible && (!n.off || twinWas.has(n.group)) && n.uid !== '__new').map((n) => ({ uid: n.uid, obj: n.obj! }));
    // 0.280: Zäune (Pfosten, Rahmen, Platten, Sturz) wie Maschinen; Türbogen kommt als Linie dazu
    // 0.429 (Basti): eingefärbte Zaunteile als eigene Besitzer „fence:<id>~<Farbe>“ (feste Farbe in der Zeichnung);
    // ausgeblendet/gläsern gilt für den ganzen Zaun
    if (fenceRoot?.visible) for (const c of fenceRoot.children) {
      if (!c.visible || !c.userData.uid) continue;
      const uid = c.userData.uid as string;
      const parts = c.children.filter((p) => p.userData.color);
      if (!parts.length || spec.off?.includes(uid) || spec.glass?.includes(uid)) { items.push({ uid, obj: c }); continue; }
      for (const p of c.children) if (!(p as THREE.LineSegments).isLineSegments) items.push({ uid: p.userData.color ? `${uid}~${p.userData.color as string}` : uid, obj: p });
    }
    for (let i = 0; i < 120 && (backdrop?.userData.pending ?? 0) > 0; i++) await new Promise((r) => setTimeout(r, 250));
    // 0.220: Hintergründe mit Haken „in Zeichnung“ (Linien mit userData.toDrawing)
    // 0.225: Teile mit gleichem Besitzer (Hintergrund ohne eigene Farbe) zusammenfassen
    const byUid = new Map<string, { uid: string; parts: ArrayLike<number>[]; matrix: THREE.Matrix4 }>();
    backdrop?.traverse((o) => {
      const l = o as THREE.LineSegments;
      if (!l.isLineSegments || !l.userData.toDrawing) return;
      const uid = l.userData.uid as string;
      const f = byUid.get(uid);
      if (f) f.parts.push(l.geometry.getAttribute('position').array);
      else byUid.set(uid, { uid, parts: [l.geometry.getAttribute('position').array], matrix: l.matrix });
    });
    if (fenceRoot?.visible) {
      fenceRoot.updateMatrixWorld(true);
      for (const c of fenceRoot.children) {
        if (!c.visible) continue;
        c.traverse((o) => {
          const l = o as THREE.LineSegments;
          if (!l.isLineSegments || !l.userData.toDrawing) return;
          const uid = c.userData.uid as string;
          const f = byUid.get(uid);
          if (f) f.parts.push(l.geometry.getAttribute('position').array);
          else byUid.set(uid, { uid, parts: [l.geometry.getAttribute('position').array], matrix: l.matrixWorld });
        });
      }
    }
    const flat = [...byUid.values()].map((f) => {
      if (f.parts.length === 1) return { uid: f.uid, pos: f.parts[0], matrix: f.matrix };
      const pos = new Float32Array(f.parts.reduce((s, p) => s + p.length, 0));
      let at = 0;
      for (const p of f.parts) { pos.set(p, at); at += p.length; }
      return { uid: f.uid, pos, matrix: f.matrix };
    });
    // 0.309: Halle (Haken „In der Zeichnung“ – auch wenn sie im 3D ausgeblendet ist; nur für diesen Augenblick sichtbar)
    const walkKids = (walkRoot?.children ?? []).filter((c) => c.userData.uid && c.userData.uid !== '__draw');
    const subKids = (subRoot?.children ?? []).filter((u) => u.userData.subId && u.userData.subId !== '__draw');
    for (let i = 0; i < 120 && (impRoot?.userData.pending ?? 0) > 0; i++) await new Promise((r) => setTimeout(r, 250));
    const impKids = (impRoot?.children ?? []).filter((c) => c.userData.uid && c.children.length);
    const hallWas = new Map([...(hallRoot?.children ?? []), ...walkKids, ...subKids, ...impKids].map((c) => [c, c.visible]));
    for (const [g, v] of twinWas) hallWas.set(g, v);
    for (const c of hallRoot?.children ?? []) if (c.userData.inDrawing) { c.visible = true; items.push({ uid: c.userData.uid as string, obj: c }); }
    // 0.378: fremde 3D-Daten (Haken „In der Zeichnung“)
    // 0.381 (Basti): je Teil eine eigene Kennung „imp:<id>:<Teil>“ – in der Zeichnung je Teil und als Gruppe einfärb-/ausblendbar
    for (const c of impKids) {
      if (!c.userData.inDrawing) continue;
      c.visible = true;
      c.traverse((o) => { if (typeof o.userData.part === 'number' && o.visible) items.push({ uid: `${c.userData.uid as string}:${o.userData.part as number}`, obj: o }); });
    }
    // 0.314: Laufwege (Haken „In der Zeichnung“)
    for (const c of walkKids) if (c.userData.inDrawing) { c.visible = true; items.push({ uid: c.userData.uid as string, obj: c }); }
    // 0.330: Unterbau (Haken „In der Zeichnung“)
    for (const u of subKids) if (u.userData.inDrawing) { u.visible = true; for (const c of u.children) if (c.userData.uid) items.push({ uid: c.userData.uid as string, obj: c }); }
    // 0.338: Spiegelungen (Haken „In der Zeichnung“) – je gespiegeltes Element eine eigene uid „mir:<id>:<Original>“
    if (mirrors.length) {
      if (mirrorSig() !== mirSig) rebuildMirrors();
      for (const g of mirRoot.children) {
        hallWas.set(g, g.visible);
        if (!g.userData.inDrawing) continue;
        g.visible = true;
        for (const c of g.children) items.push({ uid: c.userData.uid as string, obj: c });
      }
    }
    const items0 = items.length ? projectView(renderer, scene, items, spec) : null;
    for (const [c, v] of hallWas) c.visible = v;
    // 0.286: Kurzzeichen der Zaun-Türen/Hydraulik/Portale (SHy1 …) über ihrem Feld
    const tagPts: { uid: string; p: THREE.Vector3 }[] = [];
    if (fenceRoot?.visible) for (const c of fenceRoot.children) if (c.visible) for (const t of (c.userData.tagPts ?? []) as FenceTagPt[]) if (t.uid.startsWith('fenceins:')) tagPts.push({ uid: t.uid, p: new THREE.Vector3(...t.p).applyMatrix4(c.matrixWorld) });
    // Punktwolken (Stufe 2): Schnitt durch den Scan (Grundriss in Schnitthöhe, Schnitt-Ansichten in ihrer Ebene)
    let view = appendFlatLines(items0, spec, flat);
    if (cloudDraw) {
      for (let i = 0; i < 120 && cloudDraw.pending() > 0; i++) await new Promise((r) => setTimeout(r, 250));
      view = appendSegs2d(view, cloudDraw.cut(spec));
    }
    return addPointAnchors(view, spec, tagPts);
  }

  /** 0.305 STEP/IFC-Export (siehe PlantScene.exportObjects) */
  async function exportObjects() {
    for (let i = 0; i < 120 && [...nodes.values()].some((n) => n.uid !== '__new' && n.place && !n.obj); i++) {
      await new Promise((r) => setTimeout(r, 250));
    }
    for (const n of nodes.values()) n.group.position.copy(n.group.userData.to ?? n.group.position);
    scene.updateMatrixWorld(true);
    const out = [...nodes.values()].filter((n) => n.obj && n.place && n.group.visible && !n.off && n.uid !== '__new')
      .map((n) => ({ uid: n.uid, key: `asset:${n.key}`, frame: n.group as THREE.Object3D, content: n.obj! }));
    if (fenceRoot?.visible) for (const c of fenceRoot.children) if (c.visible && c.userData.uid) out.push({ uid: c.userData.uid as string, key: c.userData.uid as string, frame: c, content: c });
    for (const c of hallRoot?.children ?? []) if (c.visible) out.push({ uid: c.userData.uid as string, key: c.userData.uid as string, frame: c, content: c });
    for (const c of walkRoot?.children ?? []) if (c.visible && String(c.userData.uid ?? '').startsWith('walk:')) out.push({ uid: c.userData.uid as string, key: c.userData.uid as string, frame: c, content: c });
    for (const c of subParts()) out.push({ uid: c.userData.uid as string, key: c.userData.uid as string, frame: c, content: c });
    return out;
  }

  function drawing(width: number, height: number): string | null {
    return overview(width, height, new Map(), false, true);
  }

  /** 0.430: Sinnbild Zaun fürs Angebot – ein Standardfeld (2000) und eine Tür 1000, ohne Schwenkbereich */
  let symFence: THREE.Object3D | null = null;
  function symbolFence(): THREE.Object3D {
    if (symFence) return symFence;
    const look = fenceLook();
    const f = { id: 'sym', pts: [{ x: 0, y: 0 }, { x: 3000, y: 0 }], inserts: [{ id: 'door', seg: 0, slot: 1, kind: 'door' as const, width: 1000, hinge: 'L' as const, swing: 'out' as const }] };
    const g = buildFence(f, f.pts, [1500, 3000], look).group;
    g.traverse((o) => { const m = (o as THREE.Mesh).material; if (m === look.swing || m === look.swingLine) o.visible = false; });
    return (symFence = g);
  }

  function itemPicture(uid: string, width: number, height: number): string | null {
    const n = nodes.get(uid);
    // 0.430 (Basti): Zaun im Angebot immer symbolisch – ein Zaunelement mit einer Tür, egal welcher Zaun
    const fenceObj: THREE.Object3D | null = uid.startsWith('fence:') ? symbolFence() : null;
    if (!n?.obj && !fenceObj) return null;
    // Kopie des Modells (teilt Geometrie und Material) in einer eigenen, leeren Szene – nur Licht, sonst nichts
    const solo = new THREE.Scene();
    solo.add(new THREE.HemisphereLight(0xffffff, 0x888888, 2));
    const light = new THREE.DirectionalLight(0xffffff, 1.5);
    light.position.set(1, -2, 3);
    solo.add(light);
    const copy = (n?.obj ?? fenceObj)!.clone(true);
    copy.traverse((o) => { if ((o as THREE.LineSegments).isLineSegments && o.userData.toDrawing) o.visible = false; });
    setGlassObj(copy, false); // 0.273: Bild im Angebot immer normal (nicht gläsern)
    solo.add(copy);
    solo.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(copy, true);
    if (box.isEmpty()) return null;
    const center = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() || 1000;
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, r * 200);
    cam.up.set(0, 0, 1);
    cam.position.copy(center).addScaledVector(homeDir(), r * 20);
    cam.lookAt(center);
    cam.updateMatrixWorld(true);
    const inv = cam.matrixWorldInverse;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const q = new THREE.Vector3(x, y, z).applyMatrix4(inv);
      x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
    }
    const aspect = width / height;
    let w = (x1 - x0) * 1.04, h = (y1 - y0) * 1.04;
    if (w / h > aspect) h = w / aspect; else w = h * aspect;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    cam.left = mx - w / 2; cam.right = mx + w / 2; cam.top = my + h / 2; cam.bottom = my - h / 2;
    cam.updateProjectionMatrix();

    const old = renderer.getSize(new THREE.Vector2());
    const oldRatio = renderer.getPixelRatio();
    const clear = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    try {
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      renderer.setClearColor(0x000000, 0);
      renderer.render(solo, cam);
      const out = document.createElement('canvas');
      out.width = width; out.height = height;
      const g = out.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(renderer.domElement, 0, 0, width, height);
      // durchsichtigen Rand abschneiden, damit die Maschine das Bildfeld füllt
      const d = g.getImageData(0, 0, width, height).data;
      let cx0 = width, cy0 = height, cx1 = -1, cy1 = -1;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (d[(y * width + x) * 4 + 3] < 8) continue;
        if (x < cx0) cx0 = x; if (x > cx1) cx1 = x; if (y < cy0) cy0 = y; if (y > cy1) cy1 = y;
      }
      if (cx1 < 0) return null;
      const cut = document.createElement('canvas');
      cut.width = cx1 - cx0 + 1; cut.height = cy1 - cy0 + 1;
      cut.getContext('2d')!.drawImage(out, cx0, cy0, cut.width, cut.height, 0, 0, cut.width, cut.height);
      return cut.toDataURL('image/png');
    } finally {
      solo.remove(copy);
      renderer.setClearColor(clear, alpha);
      renderer.setPixelRatio(oldRatio);
      renderer.setSize(old.x, old.y, false);
      resize();
    }
  }

  function overview(width: number, height: number, tags: Map<string, string>, withAreas = false, asDrawing = false): string | null {
    const list = [...nodes.values()].filter((n) => n.obj && n.place && n.group.visible && n.uid !== '__new');
    if (!list.length) return null;
    // 0.309: Halle nicht im Angebotsbild (verdeckt sonst die Maschinen)
    const box = sceneBox(false);
    const center = box.getCenter(new THREE.Vector3());
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1e7);
    cam.up.set(0, 0, 1);
    const r = box.getSize(new THREE.Vector3()).length() || 6000;
    cam.position.copy(center).addScaledVector(homeDir(), r * 20);
    cam.far = r * 200;
    cam.lookAt(center);
    cam.updateMatrixWorld(true);
    // Ausdehnung in Kamera-Koordinaten bestimmen, damit die Anlage das Bild füllt
    const inv = cam.matrixWorldInverse;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const q = new THREE.Vector3(x, y, z).applyMatrix4(inv);
      x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
    }
    const aspect = width / height;
    let w = (x1 - x0) * 1.08, h = (y1 - y0) * 1.2;
    if (w / h > aspect) h = w / aspect; else w = h * aspect;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    cam.left = mx - w / 2; cam.right = mx + w / 2; cam.top = my + h / 2; cam.bottom = my - h / 2;
    cam.updateProjectionMatrix();

    const old = renderer.getSize(new THREE.Vector2());
    const oldRatio = renderer.getPixelRatio();
    const hidden: THREE.Object3D[] = [grid, selBox, selShadow, axes, coordLine, backdrop, cloudRoot, hallRoot, impRoot, mirRoot].filter((o): o is NonNullable<typeof o> => !!o && o.visible);
    // Bereiche nur im Bild, wenn sie im Angebot eingeschaltet sind
    const shown = display.areas;
    display.areas = withAreas;
    drawAreas(container.clientWidth, container.clientHeight);
    display.areas = shown;
    hidden.forEach((o) => { o.visible = false; });
    for (const n of nodes.values()) n.group.position.copy(n.group.userData.to ?? n.group.position);
    // 0.273: Übersichtsbild (Angebot) immer normal – gläserne Elemente kurz zurückschalten
    const glassy = list.filter((n) => n.glass && n.obj);
    for (const n of glassy) setGlassObj(n.obj!, false);
    fenceRoot?.userData.normal?.(true);
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    const out = document.createElement('canvas');
    out.width = width; out.height = height;
    const g = out.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, width, height);
    let crop: [number, number, number, number] | null = null;
    if (asDrawing) crop = drawingPasses(g, cam, width, height);
    else {
      renderer.render(scene, cam);
      g.drawImage(renderer.domElement, 0, 0, width, height);
    }
    hidden.forEach((o) => { o.visible = true; });
    for (const n of glassy) if (n.glass && n.obj) setGlassObj(n.obj, true);
    fenceRoot?.userData.normal?.(false);
    renderer.setPixelRatio(oldRatio);
    renderer.setSize(old.x, old.y, false);
    resize();
    if (asDrawing) {
      drawAreas(container.clientWidth, container.clientHeight);
      if (!crop) return out.toDataURL('image/jpeg', 0.95);
      // weißen Rand abschneiden, damit die Zeichnung das Deckblatt füllt
      const pad = Math.round(Math.min(width, height) * 0.02);
      const [cx0, cy0, cx1, cy1] = [Math.max(0, crop[0] - pad), Math.max(0, crop[1] - pad), Math.min(width, crop[2] + pad), Math.min(height, crop[3] + pad)];
      const cut = document.createElement('canvas');
      cut.width = cx1 - cx0; cut.height = cy1 - cy0;
      cut.getContext('2d')!.drawImage(out, cx0, cy0, cut.width, cut.height, 0, 0, cut.width, cut.height);
      return cut.toDataURL('image/jpeg', 0.95);
    }

    // Beschriftung über jedem Element
    const fs = Math.round(height / 26);
    g.font = `bold ${fs}px Helvetica, Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const n of list) {
      const text = tags.get(n.uid);
      const b = wbox(n);
      if (!text || !b) continue;
      const q = new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]).project(cam);
      const px = (q.x + 1) / 2 * width, py = (1 - q.y) / 2 * height - fs * 1.2;
      const tw = g.measureText(text).width + fs * 0.8, th = fs * 1.4;
      g.strokeStyle = '#6b7280'; g.lineWidth = Math.max(1, fs / 12);
      g.beginPath(); g.moveTo(px, py + th / 2); g.lineTo(px, py + fs * 1.2); g.stroke();
      g.fillStyle = '#2563eb';
      g.beginPath(); g.roundRect(px - tw / 2, py - th / 2, tw, th, th / 4); g.fill();
      g.fillStyle = '#ffffff';
      g.fillText(text, px, py + 1);
    }
    // Schilder der Bereiche
    if (withAreas) for (const b of bands.values()) {
      if (!b.mesh.visible) continue;
      const p = b.mesh.position, sc = b.mesh.scale;
      const pts = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => new THREE.Vector3(p.x + i * sc.x / 2, p.y + j * sc.y / 2, 0).project(cam))
        .map((q) => ({ x: (q.x + 1) / 2 * width, y: (1 - q.y) / 2 * height }));
      const c = pts.reduce((m, q) => (q.x - q.y < m.x - m.y ? q : m));
      const text = b.area.title;
      const tw = g.measureText(text).width + fs * 0.8, th = fs * 1.4;
      const x = Math.min(Math.max(c.x, 4), width - tw - 4), y = Math.min(Math.max(c.y + 4, 4), height - th - 4);
      g.fillStyle = b.area.color;
      g.beginPath(); g.roundRect(x, y, tw, th, th / 2); g.fill();
      g.fillStyle = '#ffffff';
      g.textAlign = 'left';
      g.fillText(text, x + fs * 0.4, y + th / 2 + 1);
    }
    return out.toDataURL('image/jpeg', 0.9);
  }

  function setView(v: '3d' | 'plan', refit = true) {
    view = v;
    controls.enableRotate = v === '3d' && !cube.locked;
    container.classList.toggle('plan', v === 'plan');
    if (refit) {
      turnTo(v === 'plan' ? new THREE.Vector3(0, 0, 1) : cube.locked && lockedDir ? lockedDir : homeDir());
    }
  }

  // 0.064: Platzierungsfläche größer (mind. 40 m, 15 m Rand um die Anlage), hell abgesetzt vom dunkleren Umfeld;
  // feine Linien je 1 m, kräftigere je 5 m
  // 0.066: Bemaßung außen am Raster an jeder 5-m-Linie (ab Nullpunkt 0,0,0; + in Förderrichtung Y und nach rechts X)
  let gridLabels = new THREE.Group();
  /** 0.223 Bodenfläche + Rasterlinien (eigene Gruppe, damit sie ohne die Maßzahlen ausblendbar sind) */
  let gridArea = new THREE.Group();
  /**
   * Schrift am Raster (Höhe h in mm), als Schild, das sich zur Kamera dreht (0.069).
   * `at` = wo die Schrift entlang Y sitzt: Mitte, beginnt bei y (start) oder endet bei y (end)
   */
  function floorText(text: string, color: string, h: number, x: number, y: number, at: 'center' | 'start' | 'end', axis: 'x' | 'y') {
    const px = 64;
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d')!;
    ctx.font = `600 ${px}px system-ui, sans-serif`;
    const w = Math.ceil(ctx.measureText(text).width) + 8;
    c.width = w; c.height = px + 16;
    ctx.font = `600 ${px}px system-ui, sans-serif`;
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 4, c.height / 2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const ww = h * c.width / c.height;
    // 0.069: Schild dreht sich immer zur Kamera – von oben, von vorne und von der Seite lesbar
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.5 })); // 0.073: halbtransparent
    m.scale.set(ww, h, 1);
    m.position.set(x, at === 'start' ? y + ww / 2 : at === 'end' ? y - ww / 2 : y, h * 0.6);
    m.raycast = () => {};
    m.userData.axis = axis;
    gridLabels.add(m);
  }
  /**
   * 0.073 (Basti): nur die Maßzahlen zeigen, die zur Blickrichtung passen –
   * von vorne/hinten (Blick entlang Y) nur die X-Werte, von der Seite (Blick entlang X) nur die Y-Werte, schräg/von oben beide.
   */
  const viewDir = new THREE.Vector3();
  let labelAxes = '';
  function syncGridLabelAxes() {
    camera.getWorldDirection(viewDir);
    const ax = Math.abs(viewDir.x), ay = Math.abs(viewDir.y);
    const flat = Math.abs(viewDir.z) < 0.9;
    const show = !flat ? 'xy' : ay > ax * 2 ? 'x' : ax > ay * 2 ? 'y' : 'xy';
    if (show === labelAxes) return;
    labelAxes = show;
    gridLabels.children.forEach((o) => { o.visible = show.includes(o.userData.axis as string); });
  }
  /** 0.067 (Basti): feste Grundfläche Y −20 … +60 m, X −15 … +15 m ab Nullpunkt; wächst nur, wenn die Anlage hinausragt */
  const GROUND = { x0: -15000, x1: 15000, y0: -20000, y1: 60000 };
  function drawGridLabels(x0: number, x1: number, y0: number, y1: number) {
    const gap = 600, h = 900;
    const color = css('--muted', '#71717a');
    const fmt = (v: number) => `${v === 0 ? '0' : (v / 1000).toLocaleString('de-DE')} m`;
    // Y-Werte (Förderrichtung) an den beiden Längsrändern
    for (let y = y0; y <= y1; y += 5000) {
      floorText(fmt(y), color, h, x0 - gap - h / 2, y, 'center', 'y');
      floorText(fmt(y), color, h, x1 + gap + h / 2, y, 'center', 'y');
    }
    // X-Werte (quer) vorne und hinten
    for (let x = x0; x <= x1; x += 5000) {
      floorText(fmt(x), color, h, x, y0 - gap, 'end', 'x');
      floorText(fmt(x), color, h, x, y1 + gap, 'start', 'x');
    }
    floorText('Y Förderrichtung →', '#30a46c', h, x0 - gap - h * 2, y1, 'end', 'y');
    floorText('X quer', '#e5484d', h, x1 + gap + h * 2, y0 - gap - h * 4, 'end', 'x');
  }
  /** Linien alle `step` mm über das Rechteck */
  function gridLines(x0: number, x1: number, y0: number, y1: number, step: number, color: string, opacity: number, z: number) {
    const pts: number[] = [];
    for (let x = x0; x <= x1; x += step) pts.push(x, y0, z, x, y1, z);
    for (let y = y0; y <= y1; y += step) pts.push(x0, y, z, x1, y, z);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
    l.raycast = () => {};
    return l;
  }
  function updateGrid() {
    const box = sceneBox(true, true);
    const out = (v: number, dir: -1 | 1) => (dir < 0 ? Math.floor((v - 5000) / 5000) : Math.ceil((v + 5000) / 5000)) * 5000;
    const x0 = box.isEmpty() ? GROUND.x0 : Math.min(GROUND.x0, out(box.min.x, -1));
    const x1 = box.isEmpty() ? GROUND.x1 : Math.max(GROUND.x1, out(box.max.x, 1));
    const y0 = box.isEmpty() ? GROUND.y0 : Math.min(GROUND.y0, out(box.min.y, -1));
    const y1 = box.isEmpty() ? GROUND.y1 : Math.max(GROUND.y1, out(box.max.y, 1));
    const theme = document.documentElement.dataset.theme ?? '';
    const key = `${x0}/${x1}/${y0}/${y1}/${theme}`;
    if (grid && grid.userData.k === key) return;
    if (grid) {
      scene.remove(grid);
      grid.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!(o instanceof THREE.Sprite)) m.geometry?.dispose(); // Schilder teilen sich eine Geometrie
        const mat = m.material as THREE.MeshBasicMaterial | undefined;
        mat?.map?.dispose();
        mat?.dispose();
      });
    }
    grid = new THREE.Group();
    grid.userData.k = key;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0),
      new THREE.MeshBasicMaterial({ color: css('--scene-floor', css('--surface', '#fff')), side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    floor.position.set((x0 + x1) / 2, (y0 + y1) / 2, -1);
    floor.renderOrder = -1;
    floor.raycast = () => {};
    gridArea = new THREE.Group();
    gridArea.add(floor, gridLines(x0, x1, y0, y1, 1000, css('--scene-grid', css('--border', '#ccc')), 1, 0), gridLines(x0, x1, y0, y1, 5000, css('--scene-grid-major', css('--muted', '#999')), 0.35, 0.5));
    gridArea.visible = display.gridArea;
    grid.add(gridArea);
    gridLabels = new THREE.Group();
    labelAxes = '';
    gridLabels.visible = display.gridLabels;
    grid.add(gridLabels);
    drawGridLabels(x0, x1, y0, y1);
    scene.add(grid);
  }
  // Hell/Dunkel umgeschaltet: Fläche und Linien neu einfärben
  const themeWatch = new MutationObserver(() => updateGrid());
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // ---------- Koordinatensystem der Anlage (0.051) ----------
  // Achsenkreuz am Nullpunkt (X rot, Y grün = Förderrichtung, Z blau = oben), Farben wie die Maßfelder
  const AXIS_COLORS = [0xe5484d, 0x30a46c, 0x3e63dd];
  const axes = new THREE.Group();
  axes.renderOrder = 23;
  scene.add(axes);
  /** Maßkette vom Nullpunkt der Anlage zum Nullpunkt jedes ersten Elements */
  const coordLine = new THREE.Group();
  coordLine.renderOrder = 22;
  scene.add(coordLine);
  const axisLayer = document.createElement('div');
  overlay.prepend(axisLayer);
  /** HTML-Schilder mit Weltpunkt, werden in der Bildschleife nachgeführt */
  let axisTags: { el: HTMLElement; at: THREE.Vector3 }[] = [];
  let axisLen = 0;
  const fmtMm = (v: number) => (Math.round(v * 10) / 10).toLocaleString('de-DE');
  function clearGroup(g: THREE.Group) { for (const c of [...g.children]) { g.remove(c); disposeTree(c); } }
  function addTag(cls: string, html: string, at: THREE.Vector3, title = '', uid?: string) {
    const el = document.createElement('div');
    // Schild mit den Werten: antippen wählt das erste Element (dort sind X/Y/Z, Drehung und 🔒)
    if (uid) { el.dataset.pick = uid; el.addEventListener('pointerdown', (e) => e.stopPropagation()); el.addEventListener('click', () => { setSelected(uid); if (!panels.dims) { panels.dims = true; opts.onPanels?.({ ...panels }); updateSelection(); } }); }
    el.className = `ps-axis ${cls}`;
    el.innerHTML = html;
    if (title) el.title = title;
    axisLayer.append(el);
    axisTags.push({ el, at });
  }
  function drawAxes() {
    clearGroup(axes);
    clearGroup(coordLine);
    axisLayer.innerHTML = '';
    axisTags = [];
    const box = sceneBox();
    const size = box.isEmpty() ? 6000 : Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z);
    axisLen = Math.round(Math.min(4000, Math.max(1500, size * 0.12)) / 100) * 100;
    const o = new THREE.Vector3(0, 0, 0);
    if (display.axes) {
      ['X', 'Y', 'Z'].forEach((name, i) => {
        const dir = new THREE.Vector3().setComponent(i, 1);
        const a = new THREE.ArrowHelper(dir, o, axisLen, AXIS_COLORS[i], axisLen * 0.14, axisLen * 0.07);
        a.traverse((c) => {
          const m = (c as THREE.Mesh).material as THREE.Material | undefined;
          if (m) { m.depthTest = false; m.transparent = true; }
          c.renderOrder = 23;
        });
        axes.add(a);
        const label = name === 'Y' ? 'Y <small>Förderrichtung</small>' : name === 'Z' ? 'Z <small>oben</small>' : 'X <small>quer</small>';
        addTag(`ax ${name.toLowerCase()}`, label, dir.clone().multiplyScalar(axisLen * 1.12));
      });
      const dot = new THREE.Mesh(new THREE.SphereGeometry(axisLen * 0.035, 16, 10), new THREE.MeshBasicMaterial({ color: 0x111827, depthTest: false }));
      dot.renderOrder = 24;
      axes.add(dot);
      addTag('origin', '⌖ Nullpunkt Anlage', o, 'Nullpunkt der Anlage: X 0 · Y 0 · Z 0 (Y = Förderrichtung, Z = oben)');
    }
    if (!display.coords) return;
    // Werte: vom Nullpunkt der Anlage in X, dann Y, dann Z zum Nullpunkt des ersten Elements
    for (const n of nodes.values()) {
      if (n.parent || !n.place || !n.obj || n.uid === '__new' || n.uid === '__tmp') continue;
      const p = n.place;
      const v: V3 = [p.x, p.y, p.z];
      let at = o.clone();
      for (let i = 0; i < 3; i++) {
        if (Math.abs(v[i]) < 0.5) continue;
        const next = at.clone().setComponent(i, v[i]);
        const g = new THREE.BufferGeometry().setFromPoints([at, next]);
        const line = new THREE.Line(g, new THREE.LineDashedMaterial({ color: AXIS_COLORS[i], dashSize: axisLen * 0.08, gapSize: axisLen * 0.05, depthTest: false }));
        line.computeLineDistances();
        line.renderOrder = 22;
        coordLine.add(line);
        addTag(`val ${'xyz'[i]}`, `${'XYZ'[i]} ${fmtMm(v[i])}`, at.clone().lerp(next, 0.5));
        at = next;
      }
      const dot = new THREE.Mesh(new THREE.SphereGeometry(axisLen * 0.025, 12, 8), new THREE.MeshBasicMaterial({ color: 0x111827, depthTest: false }));
      dot.position.set(p.x, p.y, p.z);
      dot.renderOrder = 24;
      coordLine.add(dot);
      // 0.083 (Basti): kein eigenes Schild „🔒 Se1 · X … · Y …“ mehr unter der Maschine – Fixiert/Frei steht im Lage-Menü
    }
  }

  // ---------- 0.228 Kurzzeichen am Schild bearbeiten ----------
  let tagEdit: { n: Node; input: HTMLTextAreaElement } | null = null;
  /** 0.250: Schild neu füllen – Kurzzeichen der Maschine, daneben die der Optionen */
  function renderTag(n: Node) {
    n.tag.textContent = n.label;
    if (!n.opts?.length || n.uid === '__new') return;
    const box = document.createElement('span');
    box.className = 'ps-tag-opts';
    for (const o of n.opts) {
      const chip = document.createElement('span');
      chip.className = 'ps-tag-opt';
      chip.dataset.optId = o.id;
      chip.textContent = o.label;
      chip.title = `${o.name}${opts.onTagEdit ? ' – anklicken: Kurzzeichen ändern (leer = wieder automatisch)' : ''}`;
      box.append(chip);
    }
    n.tag.append(box);
  }
  function startTagEdit(n: Node, chip?: HTMLElement) {
    if (tagEdit?.n === n && !chip) return;
    const wantId = chip?.dataset.optId;
    if (tagEdit) tagEdit.input.blur();
    // das vorige Feld zu schließen baut das Schild neu – den angetippten Chip neu suchen
    if (wantId && !chip!.isConnected) chip = n.tag.querySelector<HTMLElement>(`[data-opt-id="${CSS.escape(wantId)}"]`) ?? undefined;
    if (wantId && !chip) return;
    if (drag?.active) return;
    if (selected !== n.uid) setSelected(n.uid);
    // 0.250: Auswählen kann das Schild neu aufbauen – Chip der Option wieder suchen
    if (wantId && !chip!.isConnected) chip = n.tag.querySelector<HTMLElement>(`[data-opt-id="${CSS.escape(wantId)}"]`) ?? undefined;
    if (wantId && !chip) return;
    if (opts.isReadOnly?.()) { opts.onReadOnlyTry?.(); return; }
    // 0.262 (Basti): Textfeld mit Zeilen – Shift+Enter = neue Zeile („Zv4“ / „VS“)
    const input = document.createElement('textarea');
    input.className = 'ps-tag-in';
    const optId = chip?.dataset.optId;
    const host = chip ?? n.tag;
    input.value = chip ? chip.textContent ?? '' : n.label;
    input.maxLength = 24;
    input.setAttribute('autocomplete', 'off');
    input.spellcheck = false;
    input.setAttribute('aria-label', 'Kurzzeichen');
    const fit = () => {
      const ls = input.value.split('\n');
      input.style.width = `${Math.max(3, ...ls.map((l) => l.length + 1))}ch`;
      input.rows = Math.min(3, ls.length);
    };
    fit();
    host.textContent = '';
    host.append(input);
    host.classList.add('editing');
    tagEdit = { n, input };
    let cancel = false;
    const finish = () => {
      if (tagEdit?.input !== input) return;
      tagEdit = null;
      host.classList.remove('editing');
      input.remove();
      renderTag(n);
      if (!cancel) opts.onTagEdit?.(optId ?? n.uid, input.value);
    };
    input.addEventListener('input', fit);
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (tagNewlineKey(e, input)) return; // 0.296: Shift/Alt/Strg+Enter = neue Zeile
      if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); cancel = true; input.blur(); }
    });
    input.addEventListener('blur', finish);
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    input.focus();
    input.select();
    showTagHint(input);
  }

  // ---------- Elemente ----------
  function applyPlace(n: Node, instant = false) {
    const p = n.place ?? { x: 0, y: 0, z: 0, rot: 0 };
    n.group.userData.to = new THREE.Vector3(p.x, p.y, p.z);
    if (instant || !n.group.visible) n.group.position.set(p.x, p.y, p.z);
    n.group.rotation.set(0, 0, (p.rot * Math.PI) / 180);
    n.group.visible = !!n.place && !!n.obj && !n.off;
    n.group.updateMatrixWorld(true);
  }

  function newNode(uid: string, assetId: string, label: string, asset: PortAsset): Node {
    const tag = document.createElement('div');
    tag.className = 'ps-tag';
    overlay.append(tag);
    const n: Node = { uid, assetId, key: '', label, asset, group: new THREE.Group(), obj: null, local: null, ports: [], parent: null, locked: false, tag, building: 0 };
    // 0.228 (Basti): Kurzzeichen direkt am Schild anklicken und umbenennen
    if (uid !== '__new' && opts.onTagEdit) {
      tag.classList.add('edit-able');
      tag.title = 'Kurzzeichen ändern – anklicken (leer = wieder automatisch)';
      tag.addEventListener('pointerdown', (e) => e.stopPropagation());
      tag.addEventListener('click', (e) => {
        e.stopPropagation();
        // 0.250: Kurzzeichen einer Option (Chip neben dem Schild) für sich bearbeiten
        const chip = (e.target as HTMLElement).closest<HTMLElement>('.ps-tag-opt');
        if (chip && !chip.classList.contains('editing')) startTagEdit(n, chip);
        else if (!chip) startTagEdit(n);
      });
      // Mausrad über dem Schild zoomt trotzdem die Ansicht
      tag.addEventListener('wheel', (e) => { if (tagEdit?.n !== n) { e.preventDefault(); dom.dispatchEvent(new WheelEvent('wheel', e)); } }, { passive: false });
    }
    n.group.userData.uid = uid;
    world.add(n.group);
    return n;
  }

  async function buildInto(n: Node, build: () => Promise<THREE.Object3D>): Promise<boolean> {
    const ticket = ++n.building;
    let obj: THREE.Object3D;
    try { obj = await build(); } catch { obj = new THREE.Group(); }
    if (ticket !== n.building || n.group.parent !== world) { disposeTree(obj); return false; }
    // 0.356 (Basti): gespiegelte Maschine – Modell in X spiegeln (three.js dreht die Flächen selbst um)
    const inner = obj;
    if (n.flip) { const w = new THREE.Group(); w.scale.x = -1; w.add(inner); w.userData.flip = true; obj = w; }
    if (n.obj) { n.group.remove(n.obj); setGlassObj(n.obj, false); disposeTree(n.obj); }
    n.obj = obj;
    obj.traverse((c) => { c.userData.uid = n.uid; });
    if (n.glass) setGlassObj(obj, true);
    n.group.add(obj);
    // Maße im eigenen Koordinatensystem messen: Gruppe kurz auf den Nullpunkt, sonst steckt die Lage
    // schon in den Punkten und wird beim Ansetzen ein zweites Mal dazugezählt (Fehler bis 0.073)
    n.group.position.set(0, 0, 0);
    n.group.rotation.set(0, 0, 0);
    n.group.updateMatrixWorld(true);
    n.local = new THREE.Box3().setFromObject(obj, true);
    if (n.local.isEmpty()) n.local.set(new THREE.Vector3(-500, -500, 0), new THREE.Vector3(500, 500, 1000));
    // 0.102: parametrische Bauteile haben einen eigenen Bezugskasten für die Punkte (ohne seitlichen Antrieb)
    const pb = inner.userData.portBox as THREE.Box3 | null | undefined;
    // Punkte wie beim ungespiegelten Modell rechnen, dann mitspiegeln
    const ownBox = n.flip ? new THREE.Box3(new THREE.Vector3(-n.local.max.x, n.local.min.y, n.local.min.z), new THREE.Vector3(-n.local.min.x, n.local.max.y, n.local.max.z)) : n.local;
    n.ports = turnPorts(assetPorts(n.asset, pb && !pb.isEmpty() ? pb : ownBox, (inner.userData.toAsset as THREE.Matrix4 | null) ?? null,
      (inner.userData.handPorts as PortDef[] | null | undefined) ?? undefined, undefined, undefined, (inner.userData.portPivot as V3 | null | undefined) ?? null),
      (inner.userData.portTurn as THREE.Matrix4 | null | undefined) ?? null);
    if (n.flip) n.ports = n.ports.map(flipPort);
    applyPlace(n, true);
    return true;
  }

  /** 0.102: Elemente, deren Maße gerade geändert werden (Nachfolger rücken nach dem Neuaufbau nach) */
  const resizeWait = new Set<string>();
  /** Anschlusspunkte, an denen die direkten Nachfolger hängen, in der Welt (vor dem Neuaufbau) */
  function childAnchors(n: Node): { uid: string; name: string; pos: V3 }[] {
    if (!n.place || !n.obj) return [];
    const out: { uid: string; name: string; pos: V3 }[] = [];
    for (const c of nodes.values()) {
      if (c.parent !== n.uid || !c.place || !c.obj) continue;
      const a = anchorPoint(n.ports, n.place, c.parentPort, refPoint(c.ports, c.place));
      if (a) out.push({ uid: c.uid, name: a.port.name, pos: a.wp.pos });
    }
    return out;
  }
  /** nach dem Neuaufbau: jeden direkten Nachfolger (samt dessen Nachfolgern) um die Verschiebung seines Punkts mitnehmen */
  function shiftChildren(n: Node, before: { uid: string; name: string; pos: V3 }[], moves: SceneMove[] = []) {
    if (!n.place || (!before.length && !moves.length)) return;
    const done = new Set<string>();
    const pm = parentMap();
    for (const b of before) {
      const p = n.ports.find((x) => x.name === b.name);
      if (!p) continue;
      const now = toWorld(p, n.place).pos;
      const d: V3 = [now[0] - b.pos[0], now[1] - b.pos[1], now[2] - b.pos[2]];
      if (Math.hypot(...d) < 0.05) continue;
      for (const u of [b.uid, ...followers(b.uid, pm)]) {
        const f = nodes.get(u);
        if (!f?.place || done.has(u)) continue;
        done.add(u);
        f.place = shiftPlace(f.place, d);
        applyPlace(f, true);
        moves.push({ uid: u, place: { ...f.place } });
      }
    }
    if (moves.length) opts.onResize?.(moves);
  }

  async function build(n: Node, item: SceneItem) {
    const resize = resizeWait.delete(n.uid) && !!n.obj;
    const before = resize ? childAnchors(n) : [];
    // 0.107: der eigene Einfügepunkt (YE) bleibt, wo er angedockt ist – das Element wächst von dort aus
    const selfBefore = resize && n.place ? refPoint(n.ports, n.place) : null;
    // 0.195 (Basti): nur ein NEUES Element darf die Ansicht verstellen – ein Neuaufbau (z. B. geänderte Werte) lässt Zoom und Ausschnitt in Ruhe
    const fresh = !n.obj;
    if (!(await buildInto(n, item.build))) return;
    if (resize) {
      const own: SceneMove[] = [];
      if (selfBefore && n.place) {
        const now = refPoint(n.ports, n.place);
        const d: V3 = [selfBefore[0] - now[0], selfBefore[1] - now[1], selfBefore[2] - now[2]];
        if (Math.hypot(...d) >= 0.05) {
          n.place = shiftPlace(n.place, d);
          applyPlace(n, true);
          own.push({ uid: n.uid, place: { ...n.place } });
        }
      }
      shiftChildren(n, before, own);
    }
    autoPlace();
    drawAxes();
    if (!fitted && [...nodes.values()].every((x) => x.obj)) { fitted = true; fitAll(); }
    // neues Element außerhalb des Bildes: alles zeigen – 0.394: Blickrichtung bleibt wie gerade aktiv
    else if (fitted && fresh && !inView(n)) fitAll(undefined, true);
    else updateGrid();
  }

  /** Liegt das Element ganz im Bild (mit Rand für Kopfleiste und Dock)? */
  function inView(n: Node): boolean {
    const b = wbox(n);
    if (!b) return true;
    const w = container.clientWidth, h = container.clientHeight;
    for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) {
      const q = toScreen(new THREE.Vector3(x, y, z));
      if (q.x < 20 || q.x > w - 20 || q.y < 80 || q.y > h - 130) return false;
    }
    return true;
  }

  /** Freie Anschlusspunkte aller Elemente (ohne `exclude`) */
  function targets(exclude?: string | Set<string>): Target[] {
    const skip = typeof exclude === 'string' ? new Set([exclude]) : exclude ?? new Set<string>();
    const list = [...nodes.values()].filter((n) => !skip.has(n.uid) && n.obj && n.place);
    const boxes = new Map(list.map((n) => [n.uid, wbox(n)!]));
    const out: Target[] = [];
    for (const n of list) {
      const others = list.filter((o) => o.uid !== n.uid).map((o) => boxes.get(o.uid)!);
      const b = boxes.get(n.uid)!;
      n.ports.forEach((p, i) => {
        const wp = toWorld(p, n.place!);
        if (!isPortFree(wp, others)) return;
        // ⊕ der seitlichen Punkte auf halber Höhe zeigen (der Punkt selbst liegt am Boden)
        const show = new THREE.Vector3(...wp.pos);
        if (Math.abs(wp.dir[2]) < 0.7 && p.source === 'auto') show.z = (b.min[2] + b.max[2]) / 2;
        if (n.off) return; // ausgeblendet: keine ⊕ (belegt aber weiter seine Punkte)
        out.push({ uid: n.uid, port: i, wp, show, title: `${n.label} · ${portLabel(p)}` });
      });
    }
    return out;
  }

  /** Elemente ohne Lage hinten an das vorherige hängen (an seinen freien Punkt in Förderrichtung) */
  function autoPlace() {
    for (const uid of order) {
      const n = nodes.get(uid);
      if (!n || n.place) continue;
      if (!n.obj || !n.local) return; // erst warten, bis Vorgänger fertig sind
      const r = appendPlace(n);
      n.place = r.place;
      applyPlace(n, true);
      opts.onAutoPlace(uid, n.place, r.link);
    }
  }
  /** an den Vorgänger hängen (an seinen freien Punkt in dessen Förderrichtung) */
  function appendPlace(n: Node): { place: Placement; link?: SceneLink } {
    const own = n.parent ? nodes.get(n.parent) : undefined;
    const prev = own?.place && own.obj ? own
      : order.slice(0, Math.max(0, order.indexOf(n.uid))).map((u) => nodes.get(u)).filter((x): x is Node => !!x && x !== n && !!x.place && !!x.obj).pop();
    if (!prev) return { place: { x: 0, y: 0, z: 0, rot: 0 } };
    const fwd = rotZ([0, 1, 0], prev.place!.rot);
    const free = targets(n.uid).filter((t) => t.uid === prev.uid && Math.abs(t.wp.dir[2]) < 0.7)
      .sort((a, b) => (b.wp.dir[0] * fwd[0] + b.wp.dir[1] * fwd[1]) - (a.wp.dir[0] * fwd[0] + a.wp.dir[1] * fwd[1]));
    for (const t of free) {
      const own = matchingPorts(n.ports, t.wp)[0];
      if (own !== undefined) {
        const p = dockPlace(n.ports[own], t.wp);
        if (p) return { place: p, link: { parent: prev.uid, parentPort: prev.ports[t.port].name } };
      }
    }
    const box = sceneBox();
    return { place: { x: 0, y: Math.round(box.max.y - n.local!.min.y), z: 0, rot: 0 } };
  }

  function sync(items: SceneItem[]) {
    order = items.map((i) => i.uid);
    const keep = new Set(order);
    for (const [uid, n] of nodes) {
      if (keep.has(uid)) continue;
      removeNode(n);
      nodes.delete(uid);
      if (selected === uid) setSelected(null, true);
    }
    if (multi.some((u) => !keep.has(u) || nodes.get(u)?.off)) setMulti(multi.filter((u) => keep.has(u) && !nodes.get(u)?.off));
    for (const it of items) {
      let n = nodes.get(it.uid);
      if (!n) { n = newNode(it.uid, it.assetId, it.label, it.asset); nodes.set(it.uid, n); }
      n.assetId = it.assetId;
      n.label = it.label;
      n.opts = it.opts;
      n.asset = it.asset;
      n.parent = it.parent;
      n.parentPort = it.parentPort;
      n.locked = !!it.locked;
      n.off = !!it.off;
      n.offByTwin = !!it.offByTwin;
      n.flip = !!it.flip;
      n.params = !!it.params;
      setInfo(n, !!it.info && it.uid !== '__new');
      if (n.glass !== !!it.glass) { n.glass = !!it.glass; if (n.obj) setGlassObj(n.obj, n.glass); }
      if (n.off && selected === it.uid) setSelected(null, true);
      if (tagEdit?.n !== n) renderTag(n);
      // erstes Element: Schloss am Kurzzeichen (🔒 fixiert, 🔓 frei beweglich)
      n.tag.classList.toggle('root', !it.parent);
      n.tag.classList.toggle('locked', n.locked);
      if (drag?.node !== n) { n.place = it.place ? { ...it.place } : undefined; applyPlace(n); }
      if (n.key !== it.key) { n.key = it.key; void build(n, it); }
    }
    autoPlace();
    drawPlus();
    updateSelection();
    if (multi.length) drawMulti();
    drawAxes();
  }
  function removeNode(n: Node) {
    if (tagEdit?.n === n) tagEdit = null;
    world.remove(n.group);
    if (n.obj) { setGlassObj(n.obj, false); disposeTree(n.obj); }
    n.tag.remove();
    n.info?.remove();
  }
  /** 0.304 (Basti): ⓘ-Bubble an/aus – eigene kleine Schaltfläche neben dem Kurzzeichen */
  function setInfo(n: Node, on: boolean) {
    if (!on) { n.info?.remove(); n.info = undefined; return; }
    if (n.info) return;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'ps-info';
    el.textContent = 'i';
    el.title = 'Infos zur Maschine: Datenblatt und Clip';
    el.setAttribute('aria-label', 'Infos zur Maschine (Datenblatt, Clip)');
    el.hidden = true;
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('click', (e) => { e.stopPropagation(); opts.onInfo?.(n.uid, el.getBoundingClientRect()); });
    el.addEventListener('wheel', (e) => { e.preventDefault(); dom.dispatchEvent(new WheelEvent('wheel', e)); }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    overlay.append(el);
    n.info = el;
  }

  // ---------- Auswahl: Rahmen, ⊕, Werkzeuge, Maße ----------
  const selBox = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color(css('--accent', '#2563eb')));
  (selBox.material as THREE.LineBasicMaterial).depthTest = false;
  selBox.renderOrder = 20;
  selBox.visible = false;
  scene.add(selBox);
  // 0.085: gewählte Maschine deutlicher – leicht transparenter roter Schein auf der Maschine + roter Schatten am Boden
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.22, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.FrontSide });
  let glowOn: { uid: string; obj: THREE.Object3D; meshes: THREE.Mesh[] } | null = null;
  const shadowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    r.addColorStop(0, 'rgba(239,68,68,0.55)');
    r.addColorStop(0.6, 'rgba(239,68,68,0.28)');
    r.addColorStop(1, 'rgba(239,68,68,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const selShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  selShadow.renderOrder = 1;
  selShadow.raycast = () => {};
  selShadow.visible = false;
  scene.add(selShadow);
  function clearGlow() {
    if (!glowOn) return;
    for (const g of glowOn.meshes) g.parent?.remove(g);
    glowOn = null;
  }
  function setGlow(n: Node | undefined) {
    if (glowOn && n && glowOn.uid === n.uid && glowOn.obj === n.obj) return;
    clearGlow();
    if (!n?.obj) return;
    const meshes: THREE.Mesh[] = [];
    const list: THREE.Mesh[] = [];
    n.obj.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh && !m.userData.glow && m.geometry) list.push(m); });
    for (const m of list) {
      const g = new THREE.Mesh(m.geometry, glowMat);
      g.userData.glow = true;
      g.userData.shared = true; // Geometrie gehört dem Modell, nicht dem Schein
      g.raycast = () => {};
      g.renderOrder = 2;
      m.add(g);
      meshes.push(g);
    }
    glowOn = { uid: n.uid, obj: n.obj, meshes };
  }

  const plusLayer = document.createElement('div');
  overlay.append(plusLayer);
  // 0.124: Info eines Anschlusspunkts – Maus über dem ⊕ zeigt sie, ℹ antippen/klicken lässt sie offen bis zum Wegtippen
  const infoTip = document.createElement('div');
  infoTip.className = 'ps-port-info';
  infoTip.hidden = true;
  overlay.append(infoTip);
  let infoHover: string | null = null, infoPin: string | null = null;
  const plusKey = (t: PortRef) => `${t.uid}|${t.port}`;
  // 0.061: leere Anlage – ein einzelnes ⊕ am Nullpunkt für die erste Maschine
  const originPlus = document.createElement('button');
  originPlus.type = 'button';
  originPlus.className = 'ps-plus origin';
  originPlus.textContent = '+';
  originPlus.title = 'Erste Maschine am Nullpunkt der Anlage platzieren';
  originPlus.setAttribute('aria-label', originPlus.title);
  originPlus.hidden = true;
  originPlus.addEventListener('click', (e) => { e.stopPropagation(); opts.onOriginPlus?.(); });
  overlay.append(originPlus);
  let plusList: Target[] = [];
  /** ⊕ wie gezeigt – 0.054: alle freien eigenen Punkte eines Elements als EIN Symbol mit Liste */
  let plusItems: { t: Target; group?: Target[] }[] = [];
  /** gewählter Punkt je Element (bleibt als ⊕ stehen, ▾ daneben öffnet die Liste wieder) */
  const plusPick = new Map<string, number>();
  /**
   * Punkte für die Auswahlliste: eigene Punkte (lila/grün). Graue automatische und der Einfügepunkt YE (orange)
   * stehen immer einzeln als ⊕ da (0.056: YE nie in der Liste).
   */
  const isOwn = (t: PortRef) => { const p = nodes.get(t.uid)?.ports[t.port]; return !!p && p.source !== 'auto' && p.source !== 'ins'; };
  /** 0.053: freie eigene Punkte eines Elements, wie sie als ⊕ gezeigt werden */
  function freeOwn(uid: string): Target[] {
    return targets().filter((t) => t.uid === uid && isOwn(t) && shows(nodes.get(uid)?.ports[t.port]));
  }

  const tools = document.createElement('div');
  tools.className = 'ps-tools';
  tools.hidden = true;
  const TOOLS: { a: ToolAction; icon: string; text: string }[] = [
    { a: 'swap', icon: '⇄', text: 'Tauschen' },
    { a: 'rotate', icon: '⟲', text: 'Drehen' },
    { a: 'duplicate', icon: '⧉', text: 'Kopie' },
    // 0.356 (Basti): Teile spiegeln – Spiegel-Variante (Seite wechseln an der Förderachse)
    { a: 'twin', icon: '⇋', text: 'Spiegeln' },
    // 0.273: durchsichtig schalten (dieses, alle dieser Art, alle der Kategorie)
    { a: 'glass', icon: '◇', text: 'Gläsern' },
    // Rundlauf (Basti 01.12.2026): am letzten Element des Rückwegs den Kreis schließen
    { a: 'loop', icon: '↺', text: 'Schleife' },
    { a: 'delete', icon: '🗑', text: 'Löschen' },
    // 0.251: nur bei Maschinen, die als Maschinengruppe eingefügt wurden
    { a: 'group', icon: '▣', text: 'Gruppe' },
  ];
  // 0.044: zugeklappt nur ein kleines Symbol, Antippen klappt Tauschen … Löschen aus
  // 0.208 (Basti): „Einstellungen“ (0.143: Maße, GO und NGO) sitzt immer sichtbar direkt neben dem Werkzeug-Knopf
  tools.innerHTML = `<button type="button" class="ps-mini" data-panel="tools" aria-expanded="false" title="Werkzeuge zeigen (Tauschen, Drehen, Kopie, Löschen)" aria-label="Werkzeuge zeigen"><span aria-hidden="true">⋯</span></button>`
    + `<button type="button" class="ps-mini ps-opt" data-tool="options" title="Einstellungen (auch per Rechtsklick auf das Element)" aria-label="Einstellungen"><span aria-hidden="true">⚙</span></button>`
    + `<button type="button" class="ps-mini ps-upd" data-tool="update" hidden aria-label="Neuer Katalog-Stand"><span aria-hidden="true">⟳</span></button>`
    + TOOLS.map((t) => `<button type="button" class="ps-tool${t.a === 'delete' ? ' danger' : ''}" data-tool="${t.a}"><span aria-hidden="true">${t.icon}</span><em>${t.text}</em></button>`).join('');
  overlay.append(tools);

  const dims = document.createElement('form');
  dims.className = 'ps-dims';
  dims.hidden = true;
  dims.innerHTML = `
    <button type="button" class="ps-mini" data-panel="dims" aria-expanded="false" title="Lage und Maße zeigen" aria-label="Lage und Maße zeigen"><span aria-hidden="true">⌖</span></button>
    <span class="ps-chip from" data-from></span>
    <label class="ps-chip x" data-tip="x">X <input name="x" inputmode="decimal" /></label>
    <label class="ps-chip y" data-tip="y">Y <input name="y" inputmode="decimal" /></label>
    <label class="ps-chip z" data-tip="z">Z <input name="z" inputmode="decimal" /></label>
    <span class="ps-chip size" data-size></span>
    <label class="ps-chip rot" data-rot-chip title="Drehung um Z (von oben gegen den Uhrzeigersinn)">⟲ <select name="rot" aria-label="Drehung">${[0, 90, 180, 270].map((r) => `<option value="${r}">${r}°</option>`).join('')}</select></label>
    <button type="button" class="ps-chip lock" data-lock></button>`;
  overlay.append(dims);
  for (const el of [tools, dims, plusLayer]) el.addEventListener('pointerdown', (e) => e.stopPropagation());
  tools.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tool]');
    if (b && selected) opts.onTool(selected, b.dataset.tool as ToolAction);
  });
  dims.addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('[data-lock]')) return;
    const n = selected ? nodes.get(selected) : undefined;
    if (!n) return;
    // nach dem Entsperren gleich ins Feld X springen (erstes Element)
    focusX = n.locked && !n.parent;
    opts.onLock?.(n.uid, !n.locked);
  });
  for (const el of [tools, dims]) el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-panel]');
    if (!b) return;
    const k = b.dataset.panel as keyof ScenePanels;
    panels[k] = !panels[k];
    opts.onPanels?.({ ...panels });
    updateSelection();
  });
  /** Auf-/zugeklappt anzeigen */
  function drawPanels() {
    tools.classList.toggle('open', panels.tools);
    dims.classList.toggle('open', panels.dims);
    for (const [el, k, what] of [[tools, 'tools', 'Werkzeuge'], [dims, 'dims', 'Lage und Maße']] as const) {
      const b = el.querySelector<HTMLElement>('[data-panel]')!; // nicht der ⚙-Knopf
      b.setAttribute('aria-expanded', String(panels[k]));
      b.title = panels[k] ? `${what} zuklappen` : `${what} zeigen`;
      b.setAttribute('aria-label', b.title);
      b.querySelector('span')!.textContent = panels[k] ? '✕' : k === 'tools' ? '⋯' : '⌖';
    }
  }
  plusLayer.addEventListener('click', (e) => {
    const inf = (e.target as HTMLElement).closest<HTMLElement>('[data-pinfo]');
    if (inf) {
      const it = plusItems[Number(inf.closest<HTMLElement>('[data-plus]')?.dataset.plus)];
      if (it) { const k = plusKey(it.t); infoPin = infoPin === k ? null : k; infoHover = null; drawInfo(); }
      return;
    }
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-plus]');
    if (!b) return;
    const it = plusItems[Number(b.dataset.plus)];
    if (!it) return;
    // 0.054: ein Symbol je Element – noch nichts gewählt oder ▾ angetippt → Liste aller Punkte; sonst wie ein einzelnes ⊕
    const picked = it.group && it.group.some((g) => g.port === plusPick.get(it.t.uid));
    if (it.group && opts.onPlusGroup && (!picked || (e.target as HTMLElement).closest('[data-more]'))) {
      opts.onPlusGroup(it.group.map((g) => ({ uid: g.uid, port: g.port })), b.getBoundingClientRect());
      return;
    }
    opts.onPlus({ uid: it.t.uid, port: it.t.port }, it.t.title, b.getBoundingClientRect());
  });
  plusLayer.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-plus]');
    const it = b ? plusItems[Number(b.dataset.plus)] : undefined;
    const k = it && b?.querySelector('[data-pinfo]') ? plusKey(it.t) : null;
    if (k !== infoHover) { infoHover = k; drawInfo(); }
  });
  plusLayer.addEventListener('pointerout', (e) => {
    if (e.pointerType !== 'mouse' || !infoHover) return;
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-plus]');
    if (b && b.contains(e.relatedTarget as HTMLElement | null)) return;
    infoHover = null;
    drawInfo();
  });
  // angeheftete Info: Tippen daneben schließt sie
  const onInfoDown = (e: PointerEvent) => {
    if (!infoPin) return;
    const t = e.target as HTMLElement;
    if (infoTip.contains(t) || t.closest?.('[data-pinfo]')) return;
    infoPin = null;
    drawInfo();
  };
  document.addEventListener('pointerdown', onInfoDown, true);
  /** Info-Blase zeigen (angeheftet geht vor Hover) */
  function drawInfo() {
    const k = infoPin ?? infoHover;
    const it = k ? plusItems.find((x) => plusKey(x.t) === k) : undefined;
    const p = it ? nodes.get(it.t.uid)?.ports[it.t.port] : undefined;
    const txt = p ? portInfoText(p) : '';
    plusLayer.querySelectorAll<HTMLElement>('[data-pinfo]').forEach((el) => {
      const on = !!infoPin && plusKey(plusItems[Number(el.closest<HTMLElement>('[data-plus]')!.dataset.plus)].t) === infoPin;
      el.classList.toggle('on', on);
    });
    if (!it || !p || !txt) { infoTip.hidden = true; infoTip.dataset.key = ''; return; }
    infoTip.innerHTML = `<strong>${esc(p.name)}</strong><span>${esc(txt)}</span>${infoPin ? '<em>Tippen daneben schließt</em>' : ''}`;
    infoTip.dataset.key = k!;
    infoTip.hidden = false;
    positionInfo();
  }
  function positionInfo() {
    if (infoTip.hidden) return;
    const i = plusItems.findIndex((x) => plusKey(x.t) === infoTip.dataset.key);
    const el = i >= 0 ? plusLayer.querySelector<HTMLElement>(`[data-plus="${i}"]`) : null;
    if (!el) { infoTip.hidden = true; return; }
    const r = el.getBoundingClientRect(), o = overlay.getBoundingClientRect();
    const w = infoTip.offsetWidth, h = infoTip.offsetHeight;
    let x = r.right - o.left + 10;
    if (x + w > o.width - 8) x = r.left - o.left - w - 10;
    const y = Math.max(8, Math.min(r.top - o.top + r.height / 2 - h / 2, o.height - h - 8));
    infoTip.style.left = `${Math.max(8, x)}px`;
    infoTip.style.top = `${y}px`;
  }
  const commitDims = (e?: Event) => {
    const n = selected ? nodes.get(selected) : undefined;
    if (!n?.place) return;
    if (n.locked) { opts.onLockedTry?.(n.uid); updateSelection(); return; }
    // Drehung (nur erstes Element): die ganze Anlage schwenkt um seinen Nullpunkt
    if ((e?.target as HTMLElement | undefined)?.matches?.('select[name=rot]')) {
      const rot = normRot(Number((dims.elements.namedItem('rot') as HTMLSelectElement).value));
      if (rot !== n.place.rot) moveTree(n, { ...n.place, rot });
      updateSelection();
      return;
    }
    // gezeigt werden die Maße zum Vorgänger (beim ersten Element die Lage in der Anlage)
    const cur = measure(n)?.dims ?? [n.place.x, n.place.y, n.place.z] as V3;
    const v = (k: 'x' | 'y' | 'z', i: number) => {
      const s = (dims.elements.namedItem(k) as HTMLInputElement).value.replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, '');
      const num = Number(s);
      return s !== '' && Number.isFinite(num) ? Math.round(num * 10) / 10 - cur[i] : 0;
    };
    const d: V3 = [v('x', 0), v('y', 1), v('z', 2)];
    if (Math.abs(d[0]) < 0.05 && Math.abs(d[1]) < 0.05 && Math.abs(d[2]) < 0.05) { updateSelection(); return; }
    moveTree(n, shiftPlace(n.place, d));
    updateSelection();
  };

  /** Element auf eine neue Lage bringen; alle Nachfolger wandern starr mit */
  function moveTree(n: Node, to: Placement, link?: SceneLink) {
    const from = n.place!;
    const moves: SceneMove[] = [{ uid: n.uid, place: { ...to } }];
    n.place = to;
    applyPlace(n);
    for (const u of followers(n.uid, parentMap())) {
      const f = nodes.get(u);
      if (!f?.place) continue;
      f.place = carry(from, to, f.place);
      applyPlace(f);
      moves.push({ uid: u, place: { ...f.place } });
    }
    drawAxes();
    opts.onMove(moves, link);
  }
  const parentMap = () => new Map(order.map((u) => [u, nodes.get(u)?.parent ?? null] as [string, string | null]));

  /** Maße eines Elements zu seinem Vorgänger: Anschlusspunkt des Vorgängers → eigener Einfügepunkt YE */
  function measure(n: Node): { from: Node; port: Port; anchor: V3; ref: V3; dims: V3 } | null {
    const p = n.parent ? nodes.get(n.parent) : undefined;
    if (!p?.place || !p.obj || !n.place || !n.obj) return null;
    const ref = refPoint(n.ports, n.place);
    const a = anchorPoint(p.ports, p.place, n.parentPort, ref);
    if (!a) return null;
    return { from: p, port: a.port, anchor: a.wp.pos, ref, dims: chainDims(a.wp.pos, ref) };
  }

  // Maßkette im Bild: vom Anschlusspunkt des Vorgängers in X, dann Y, dann Z zum YE (Farben wie die Felder)
  const dimLine = new THREE.Group();
  dimLine.renderOrder = 21;
  scene.add(dimLine);
  const DIM_COLORS = [0xe5484d, 0x30a46c, 0x3e63dd];
  function drawDimLine(m: ReturnType<typeof measure>) {
    for (const c of [...dimLine.children]) { dimLine.remove(c); disposeTree(c); }
    if (!m) return;
    let at = new THREE.Vector3(...m.anchor);
    const mark = (v: THREE.Vector3, color: number) => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(45, 12, 8), new THREE.MeshBasicMaterial({ color, depthTest: false }));
      s.position.copy(v);
      s.userData.dot = true;
      s.renderOrder = 22;
      dimLine.add(s);
    };
    mark(at, 0x64748b);
    for (let i = 0; i < 3; i++) {
      if (Math.abs(m.dims[i]) < 0.5) continue;
      const next = at.clone();
      next.setComponent(i, next.getComponent(i) + m.dims[i]);
      const g = new THREE.BufferGeometry().setFromPoints([at, next]);
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: DIM_COLORS[i], depthTest: false, linewidth: 2 }));
      line.renderOrder = 21;
      dimLine.add(line);
      at = next;
    }
    mark(new THREE.Vector3(...m.ref), 0xf97316);
  }
  dims.addEventListener('change', commitDims);
  dims.addEventListener('submit', (e) => { e.preventDefault(); (document.activeElement as HTMLElement)?.blur(); commitDims(); });

  function setSelected(uid: string | null, silent = false) {
    if (uid && multi.length) setMulti([]);
    if (uid === selected) { if (uid && !silent) opts.onReselect?.(uid); return; }
    selected = uid;
    updateSelection();
    if (!silent) opts.onSelect(uid);
  }
  function updateSelection() {
    drawChip();
    const n = selected ? nodes.get(selected) : undefined;
    for (const x of nodes.values()) x.tag.classList.toggle('on', x.uid === selected);
    const b = n && n.obj ? wbox(n) : null;
    drawPanels();
    if (!n || !b) { selBox.visible = false; selShadow.visible = false; clearGlow(); tools.hidden = true; dims.hidden = true; drawDimLine(null); drawPlus(); return; }
    selBox.box.copy(box3(b));
    selBox.visible = true;
    setGlow(n);
    {
      const pad = Math.max(300, 0.25 * Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]));
      selShadow.scale.set(b.max[0] - b.min[0] + 2 * pad, b.max[1] - b.min[1] + 2 * pad, 1);
      selShadow.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.min[2] + 2);
      selShadow.visible = true;
    }
    tools.hidden = !!drag?.active;
    { const gname = opts.groupOf?.(n.uid) ?? null; const gb = tools.querySelector<HTMLElement>('[data-tool="group"]'); if (gb) { gb.hidden = !gname; gb.title = gname ? `Maschinengruppe „${gname}“: ganze Gruppe tauschen oder löschen` : ''; } }
    { const ub = tools.querySelector<HTMLElement>('[data-tool="update"]'); const u = opts.updateOf?.(n.uid) ?? null; if (ub) { ub.hidden = !u; ub.title = u ?? ''; } }
    { const gl = tools.querySelector<HTMLElement>('[data-tool="glass"]'); if (gl) { gl.classList.toggle('on', !!n.glass); gl.setAttribute('aria-pressed', String(!!n.glass)); gl.title = n.glass ? 'Gläsern (durchsichtig) – antippen: wieder normal oder alle dieser Art' : 'Gläsern: durchsichtig zeigen – nur dieses, alle dieser Art oder der ganzen Kategorie (z. B. ganzer Schutzzaun)'; } }
    dims.hidden = !!drag?.active;
    // 0.143: „Maße“ steckt jetzt im Fenster „Einstellungen“
    const fmt = (v: number) => (Math.round(v * 10) / 10).toLocaleString('de-DE');
    const m = measure(n);
    const vals = m?.dims ?? [n.place!.x, n.place!.y, n.place!.z];
    (['x', 'y', 'z'] as const).forEach((k, i) => {
      const inp = dims.elements.namedItem(k) as HTMLInputElement;
      if (document.activeElement !== inp) inp.value = fmt(vals[i]);
      const what = k === 'x' ? 'quer (X)' : k === 'y' ? 'in Förderrichtung (Y)' : 'in der Höhe (Z)';
      inp.closest('label')!.title = m ? `Abstand ${what} von ${m.from.label} · ${m.port.name} bis Einfügepunkt YE` : `Lage ${what} in der Anlage`;
    });
    const from = dims.querySelector<HTMLElement>('[data-from]')!;
    from.textContent = m ? `ab ${m.from.label} · ${m.port.name}` : 'ab Nullpunkt Anlage';
    from.title = m ? 'Die Maße gelten vom Anschlusspunkt des Vorgängers bis zum Einfügepunkt YE. Ändern verschiebt alle Nachfolger mit.' : 'Erstes Element: Lage seines Nullpunkts ab dem Nullpunkt der Anlage (X 0 · Y 0 · Z 0). Ändern verschiebt die ganze Anlage.';
    // erstes Element: Drehung und Schloss (0.051); fixiert = Werte gesperrt
    const root = !n.parent;
    const lockBtn = dims.querySelector<HTMLButtonElement>('[data-lock]')!;
    const rotChip = dims.querySelector<HTMLElement>('[data-rot-chip]')!;
    rotChip.hidden = !root;
    dims.classList.toggle('locked', n.locked);
    // 0.055: entsperrtes erstes Element zeigt X/Y/Z und Drehung immer als Eingabefelder (auch wenn „Lage“ zugeklappt ist)
    dims.classList.toggle('root-free', root && !n.locked);
    if (root && !n.locked && focusX) {
      focusX = false;
      const x = dims.elements.namedItem('x') as HTMLInputElement;
      requestAnimationFrame(() => { x.focus(); x.select(); });
    }
    // 0.098: jedes Element hat das Schloss; Standard lose, nur das erste ist fixiert
    lockBtn.textContent = n.locked ? '🔒 Fixiert' : root ? '🔓 Frei' : '🔓 Lose';
    lockBtn.title = n.locked ? 'Element ist fixiert. Antippen löst es – dann per Werte oder Ziehen verschieben.' : 'Element ist frei beweglich (Werte oder Ziehen). Antippen fixiert es.';
    lockBtn.setAttribute('aria-pressed', String(n.locked));
    if (root) {
      const sel = dims.elements.namedItem('rot') as HTMLSelectElement;
      if (document.activeElement !== sel) sel.value = String(normRot(n.place!.rot));
      sel.disabled = n.locked;
    }
    (['x', 'y', 'z'] as const).forEach((k) => {
      const inp = dims.elements.namedItem(k) as HTMLInputElement;
      inp.readOnly = n.locked;
      if (n.locked) inp.closest('label')!.title = 'Fixiert – zum Ändern erst 🔒 antippen';
    });
    // die Maßkette im Bild gehört zur Lage – nur wenn aufgeklappt
    drawDimLine(drag?.active || !panels.dims ? null : m);
    const s = n.local!.getSize(new THREE.Vector3());
    dims.querySelector('[data-size]')!.textContent = `L ${fmt(s.y)} · B ${fmt(s.x)} · H ${fmt(s.z)} mm`;
    drawPlus();
  }

  /** 0.124: ℹ am ⊕, wenn der Punkt eine Info hat */
  const infoBadge = (p: Port) => (portInfoText(p) ? '<span class="ps-pinfo" data-pinfo role="button" aria-label="Info zum Punkt" title="Info – antippen lässt sie offen">ℹ</span>' : '');
  /** ⊕ an den freien Punkten des gewählten Elements */
  function drawPlus() {
    // ausgeblendete Punkt-Arten (Anzeige-Einstellungen) bekommen kein ⊕
    plusList = selected && !drag?.active ? targets().filter((t) => t.uid === selected && shows(nodes.get(t.uid)?.ports[t.port])) : [];
    const same = (a: PortRef, b: PortRef) => a.uid === b.uid && a.port === b.port;
    if (hint?.length && !drag?.active) {
      const free = targets();
      for (const h of hint) {
        const t = free.find((x) => same(x, h));
        if (t && !plusList.some((x) => same(x, t))) plusList.push(t);
      }
    }
    // 0.054: mehrere freie eigene Punkte an einem Element (egal wie sie heißen) → nur EIN Symbol „N Punkte ▾“;
    // ist einer gewählt, steht dieser als ⊕ da (▾ daneben öffnet die Liste wieder). Bei nummerierter Auswahl (hint) einzeln.
    plusItems = [];
    const groups = new Map<string, Target[]>();
    if (!hint?.length) for (const t of plusList) {
      if (!isOwn(t)) continue;
      groups.set(t.uid, [...(groups.get(t.uid) ?? []), t]);
    }
    const done = new Set<string>();
    for (const t of plusList) {
      const g = isOwn(t) ? groups.get(t.uid) : undefined;
      if (!g || g.length < 2) { plusItems.push({ t }); continue; }
      if (done.has(t.uid)) continue;
      done.add(t.uid);
      plusItems.push({ t: g.find((x) => x.port === plusPick.get(t.uid)) ?? g[0], group: g });
    }
    plusLayer.innerHTML = plusItems.map(({ t, group }, i) => {
      const p = nodes.get(t.uid)!.ports[t.port];
      const on = activePlus && (group ? group.some((g) => same(activePlus!, g)) : same(activePlus, t));
      const hi = hint ? hint.findIndex((h) => same(h, t)) : -1;
      if (group) {
        const picked = group.some((g) => g.port === plusPick.get(t.uid));
        const tip = picked ? `Hier anbauen: ${t.title} · ▾ zeigt alle ${group.length} Punkte` : `${group.length} freie Punkte – antippen zum Auswählen`;
        return `<button type="button" class="ps-plus ${picked ? portClass(p) : 'multi'} group${picked ? ' picked' : ''}${on ? ' on' : ''}" data-plus="${i}" title="${esc(tip)}" aria-label="${esc(tip)}">`
          + `${picked ? '+' : `<span class="ps-group-name">${group.length} Punkte</span>`}<b class="ps-more" data-more aria-hidden="true">▾</b>${picked ? infoBadge(p) : ''}</button>`;
      }
      const txt = hi >= 0 && hint!.length > 1 ? String(hi + 1) : '+';
      return `<button type="button" class="ps-plus ${portClass(p)}${on ? ' on' : ''}${hi >= 0 ? ' hint' : ''}" data-plus="${i}" title="Hier anbauen: ${esc(t.title)}" aria-label="Hier anbauen: ${esc(t.title)}">${txt}${infoBadge(p)}</button>`;
    }).join('');
    drawInfo();
  }

  // ---------- Bildschirm-Umrechnung ----------
  const toScreen = (v: THREE.Vector3) => {
    const p = v.clone().project(camera);
    return { x: (p.x + 1) / 2 * container.clientWidth, y: (1 - p.y) / 2 * container.clientHeight };
  };
  const rayAt = (cx: number, cy: number) => {
    const r = dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, camera);
    return rc;
  };
  const floorAt = (cx: number, cy: number, z = 0) => {
    const hit = new THREE.Vector3();
    return rayAt(cx, cy).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), hit) ? hit : null;
  };
  const screenOf = (cx: number, cy: number) => {
    const r = container.getBoundingClientRect();
    return { x: cx - r.left, y: cy - r.top };
  };

  // ---------- Regelwerk ----------
  function relOf(t: PortRef, assetId: string): SceneRelation | null {
    const n = nodes.get(t.uid);
    const p = n?.ports[t.port];
    return n && p && opts.relate ? opts.relate(t.uid, p, assetId) : null;
  }
  /** Eigene Punkte, die an den Zielpunkt passen; mit Regel zuerst der Punkt aus der Regel (meist der Einfügepunkt YE) */
  function ownOrder(ports: Port[], wp: WorldPort, rel: SceneRelation | null): number[] {
    const m = matchingPorts(ports, wp);
    const ri = rel ? ports.findIndex((p) => p.name === rel.own) : -1;
    return ri >= 0 && m.includes(ri) ? [ri, ...m.filter((i) => i !== ri)] : m;
  }
  /** Lage am Zielpunkt; mit Regel und deren Punkt im Abstand aus der Regel */
  function placeAt(ports: Port[], own: number, wp: WorldPort, rel: SceneRelation | null, rot = 0): Placement | null {
    const useGap = rel && ports[own]?.name === rel.own;
    return dockPlace(ports[own], useGap ? withGap(wp, rel.gap) : wp, rot);
  }

  // ---------- Ziehen mit Magnet ----------
  const ghostLayer = document.createElement('div');
  overlay.append(ghostLayer);
  const snapTag = document.createElement('div');
  snapTag.className = 'ps-snap';
  snapTag.hidden = true;
  overlay.append(snapTag);

  let drag: {
    node: Node; isNew: boolean; src?: NewSource; pointer: number;
    sx: number; sy: number; active: boolean;
    off: { x: number; y: number }; z: number; rot: number; start?: Placement;
    cands: Target[];
    rels: (SceneRelation | null)[];
    snap: { t: Target; own: number[]; i: number; rel: SceneRelation | null } | null;
    cx: number; cy: number;
    /** Nachfolger, die beim Ziehen mitwandern, mit ihrer Lage vorher */
    follow: { n: Node; start: Placement }[];
    /** 0.117: neue Maschine als Ghost (Farbe zeigt, ob sie einrastet) */
    ghost?: THREE.MeshBasicMaterial;
    /** 0.225 Punkte der sichtbaren Hintergründe (DWG/DXF) zum Fangen, und der gerade gefangene */
    bg?: SnapIndex | null;
    bgHit?: THREE.Vector3 | null;
  } | null = null;
  let downEmpty: { x: number; y: number } | null = null;
  /** gedrückt auf fixiertem Element: beim Ziehen einmal Hinweis geben */
  let lockedDown: { x: number; y: number; uid: string; told: boolean } | null = null;
  /** nach dem Entsperren das Feld X wählen */
  let focusX = false;

  function pick(cx: number, cy: number): string | undefined {
    const rc = rayAt(cx, cy);
    const hits = rc.intersectObjects([...nodes.values()].filter((n) => n.group.visible).map((n) => n.group), true);
    return hits.find((h) => h.object.userData.uid && (h.object as THREE.Mesh).isMesh)?.object.userData.uid;
  }

  function beginDrag() {
    if (!drag) return;
    drag.active = true;
    drag.follow = drag.isNew ? [] : followers(drag.node.uid, parentMap())
      .map((u) => nodes.get(u)).filter((f): f is Node => !!f?.place).map((f) => ({ n: f, start: { ...f.place! } }));
    // an sich selbst und die eigenen Nachfolger kann man nicht andocken (die wandern ja mit)
    drag.cands = targets(drag.isNew ? undefined : new Set([drag.node.uid, ...drag.follow.map((f) => f.n.uid)]));
    const id = drag.node.assetId;
    drag.rels = drag.cands.map((t) => relOf(t, id));
    drag.bg = backdropSnapIndex();
    controls.enabled = false;
    dom.style.cursor = 'grabbing';
    container.classList.add('dragging');
    updateSelection();
    drawGhostPorts();
  }

  /** 0.225 Fang-Weite in Pixeln für Punkte im Hintergrund */
  const BG_SNAP_PX = 14;
  /** Endpunkte aller sichtbaren Hintergrund-Linien (Welt, mm) */
  function backdropSnapIndex(): SnapIndex | null {
    if (!backdrop?.visible) return null;
    const pts: number[] = [];
    const v = new THREE.Vector3();
    backdrop.traverse((o) => {
      const l = o as THREE.LineSegments;
      // Texte nicht (zu viele Punkte in den Buchstaben)
      if (!l.isLineSegments || !l.visible || l.userData.key === 't') return;
      const a = l.geometry.getAttribute('position').array;
      const e = l.matrix.elements;
      for (let i = 0; i < a.length; i += 3) {
        v.set(a[i], a[i + 1], a[i + 2]);
        pts.push(e[0] * v.x + e[4] * v.y + e[12], e[1] * v.x + e[5] * v.y + e[13]);
      }
    });
    if (!pts.length) return null;
    // Rastergröße etwa die Fang-Weite in der Bildmitte
    const r = dom.getBoundingClientRect();
    const a = floorAt(r.left + r.width / 2, r.top + r.height / 2), b = floorAt(r.left + r.width / 2 + BG_SNAP_PX, r.top + r.height / 2);
    return snapIndex(pts, a && b ? Math.max(1, a.distanceTo(b)) : 100);
  }
  /** eigene Punkte einer Maschine zum Fangen: Nullpunkt, Ecken der Grundfläche, Anschlusspunkte (gedreht, relativ zur Lage) */
  function ownSnapPoints(n: Node, rotDeg: number): { x: number; y: number }[] {
    const r = (rotDeg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const loc: [number, number][] = [[0, 0]];
    if (n.local) for (const x of [n.local.min.x, n.local.max.x]) for (const y of [n.local.min.y, n.local.max.y]) loc.push([x, y]);
    for (const p of n.ports) loc.push([p.pos[0], p.pos[1]]);
    return loc.map(([x, y]) => ({ x: x * c - y * s, y: x * s + y * c }));
  }

  function dragTo(cx: number, cy: number) {
    const d = drag!;
    d.cx = cx; d.cy = cy;
    const n = d.node;
    if (!n.obj || !n.local) return;
    const s = screenOf(cx, cy);
    // 1) Magnet: nächster freier Punkt in der Nähe des Zeigers
    const dist = (t: Target) => { const q = toScreen(t.show); return Math.hypot(q.x - s.x, q.y - s.y); };
    if (d.snap && dist(d.snap.t) > (d.snap.rel ? FIT_RELEASE_PX : RELEASE_PX)) d.snap = null;
    // 0.117 Snap-Vorschau: passende Punkte (Name/Regelwerk) ziehen schon von weiter weg an,
    // bevorzugte aus dem Regelwerk am stärksten
    let best: Target | null = null, bd = Infinity, bi = -1;
    d.cands.forEach((t, i) => {
      if (d.snap && t === d.snap.t) return;
      const r = d.rels[i];
      const raw = dist(t);
      if (raw > (r ? FIT_PX : MAGNET_PX) || !matchingPorts(n.ports, t.wp).length) return;
      const k = raw / (r?.preferred ? 1.6 : r ? 1.3 : 1);
      if (k < bd) { bd = k; best = t; bi = i; }
    });
    // weiterziehen: ein anderer Punkt ist näher als der jetzige → dorthin springen
    if (best && (!d.snap || bd < dist(d.snap.t) - 8)) {
      const rel = d.rels[bi] ?? null;
      d.snap = { t: best, own: ownOrder(n.ports, (best as Target).wp, rel), i: 0, rel };
    }
    let place: Placement | null = null;
    if (d.snap) place = placeAt(n.ports, d.snap.own[d.snap.i], d.snap.t.wp, d.snap.rel, d.rot);
    // 2) frei im Raster
    if (!place) {
      d.snap = null;
      const f = floorAt(cx, cy, d.z);
      if (!f) return;
      place = { x: snapTo(f.x - d.off.x, gridStep), y: snapTo(f.y - d.off.y, gridStep), z: d.z, rot: d.rot };
      // 0.225 an Punkten der DWG/DXF fangen (Linienenden, Ecken) – geht vor dem Raster
      d.bgHit = null;
      if (d.bg) {
        const f2 = floorAt(cx + BG_SNAP_PX, cy, d.z);
        const tol = f2 ? f.distanceTo(f2) : 0;
        const hit = tol > 0 ? snapPlace(d.bg, { x: f.x - d.off.x, y: f.y - d.off.y }, ownSnapPoints(n, d.rot), tol) : null;
        if (hit) {
          place = { ...place, x: Math.round(hit.x * 10) / 10, y: Math.round(hit.y * 10) / 10 };
          d.bgHit = new THREE.Vector3(hit.hit.x, hit.hit.y, d.z);
        }
      }
    } else d.bgHit = null;
    n.place = place;
    applyPlace(n);
    d.ghost?.color.setHex(d.snap ? GHOST_FIT : GHOST_FREE);
    if (d.start) for (const f of d.follow) { f.n.place = carry(d.start, place, f.start); applyPlace(f.n); }
    updateSelection();
    drawGhostPorts();
    if (!n.parent && !d.isNew) drawAxes();
  }

  function cycleOwn() {
    if (!drag?.snap || drag.snap.own.length < 2) return;
    drag.snap.i = (drag.snap.i + 1) % drag.snap.own.length;
    dragTo(drag.cx, drag.cy);
  }

  /** Beim Ziehen: alle freien Punkte gestrichelt, der eingerastete grün mit Namen */
  function drawGhostPorts() {
    const d = drag;
    if (!d?.active) { ghostLayer.innerHTML = ''; snapTag.hidden = true; return; }
    // 0.117 Snap-Vorschau: passende Punkte (Punkt-Name passt zum Maschinennamen oder Regelwerk) leuchten grün,
    // gibt es solche, treten die übrigen zurück
    const anyFit = d.rels.some(Boolean);
    ghostLayer.innerHTML = d.cands.map((t, i) => {
      const r = d.rels[i];
      const p = nodes.get(t.uid)?.ports[t.port];
      // ausgeblendete Punkt-Arten nicht zeigen (eingerastet wird trotzdem); den eingerasteten und passende immer
      if (d.snap?.t !== t && !r && !shows(p)) return '';
      const name = r && p ? `<i>${esc(r.byName ?? p.name)}</i>` : '';
      return `<span class="ps-dot${r ? ' ok fit' : anyFit ? ' dim' : ''}${r?.preferred ? ' pref' : ''}${d.snap?.t === t ? ' on' : ''}" data-dot="${i}">${name}</span>`;
    }).join('');
    if (d.snap) {
      const own = d.node.ports[d.snap.own[d.snap.i]];
      const more = d.snap.own.length > 1 ? `<small>mit ${esc(own.name)} · Tab/Mausrad wechselt</small>` : `<small>mit ${esc(own.name)}</small>`;
      const rel = d.snap.rel;
      const rule = rel ? `<small class="ok">✓ ${rel.byName ? `passt (${esc(rel.byName)})` : 'erlaubt'}${rel.gap && own.name === rel.own ? ` · Abstand ${rel.gap.toLocaleString('de-DE')} mm` : ''}</small>` : '';
      snapTag.innerHTML = `🧲 ${d.isNew ? 'loslassen = hier einrasten' : 'rastet ein'}: ${esc(d.snap.t.title)}${more}${rule}`;
      snapTag.hidden = false;
    } else if (d.bgHit) {
      snapTag.innerHTML = '📍 Punkt im Hintergrund (DWG)';
      snapTag.hidden = false;
    } else snapTag.hidden = true;
  }

  function endDrag(cancel = false) {
    const d = drag;
    if (!d) return;
    drag = null;
    controls.enabled = true;
    dom.style.cursor = '';
    container.classList.remove('dragging');
    document.removeEventListener('pointermove', onDocMove);
    document.removeEventListener('pointerup', onDocUp);
    document.removeEventListener('pointercancel', onDocCancel);
    drawGhostPorts();
    if (d.isNew) {
      const r = container.getBoundingClientRect();
      const inside = d.cx >= r.left && d.cx <= r.right && d.cy >= r.top && d.cy <= r.bottom;
      const place = d.node.place;
      removeNode(d.node);
      if (!cancel && d.active && inside && place && d.node.obj && d.src) opts.onDrop(d.src, { ...place }, linkOf(d.snap));
    } else if (d.active) {
      const n = d.node;
      if (cancel && d.start) {
        n.place = d.start; applyPlace(n);
        for (const f of d.follow) { f.n.place = f.start; applyPlace(f.n); }
      } else if (n.place && d.start && JSON.stringify(n.place) !== JSON.stringify(d.start)) {
        opts.onMove([{ uid: n.uid, place: { ...n.place } }, ...d.follow.map((f) => ({ uid: f.n.uid, place: { ...f.n.place! } }))], linkOf(d.snap));
      }
    }
    updateSelection();
    updateGrid();
    drawAxes();
  }

  /** eingerastet → neuer Vorgänger ist das Element, an dessen Punkt es sitzt */
  function linkOf(snap: { t: Target } | null): SceneLink | undefined {
    const p = snap ? nodes.get(snap.t.uid)?.ports[snap.t.port] : undefined;
    return snap && p ? { parent: snap.t.uid, parentPort: p.name } : undefined;
  }

  const onDocMove = (e: PointerEvent) => {
    if (!drag) {
      return;
    }
    if (e.pointerId !== drag.pointer) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
      beginDrag();
    }
    e.preventDefault();
    dragTo(e.clientX, e.clientY);
  };
  const onDocUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    endDrag();
  };
  const onDocCancel = (e: PointerEvent) => { if (drag && e.pointerId === drag.pointer) endDrag(true); };
  const listenDoc = () => {
    document.addEventListener('pointermove', onDocMove);
    document.addEventListener('pointerup', onDocUp);
    document.addEventListener('pointercancel', onDocCancel);
  };

  // ---------- 0.298 Rahmenauswahl (wie AutoCAD) ----------
  // links → rechts (durchgezogen) = nur ganz im Rahmen; rechts → links (gestrichelt) = alles, was der Rahmen berührt
  let boxOn = false;
  let multi: string[] = [];
  let multiGlow: THREE.Mesh[] = [];
  let boxDrag: { pointer: number; sx: number; sy: number; x: number; y: number; moved: boolean; el: HTMLDivElement } | null = null;
  const markChip = document.createElement('div');
  markChip.className = 'ps-marked';
  markChip.hidden = true;
  markChip.addEventListener('pointerdown', (e) => e.stopPropagation());
  markChip.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-unmark]')) { if (multi.length) setMulti([]); else setSelected(null); return; }
    const b = t.closest<HTMLElement>('[data-multi]');
    const uids = chipUids();
    if (b && uids.length) opts.onMulti?.(b.dataset.multi as 'delete' | 'glass' | 'area' | 'twin', uids, b.getBoundingClientRect());
  });
  container.append(markChip);
  function setBoxMode(on: boolean) {
    if (on === boxOn) return;
    boxOn = on;
    if (on && meter.active) meter.setActive(false);
    container.classList.toggle('box-mode', on);
    if (!on && boxDrag) endBox(null);
    opts.onBoxMode?.(on);
  }
  function drawMulti() {
    for (const g of multiGlow) g.parent?.remove(g);
    multiGlow = [];
    const set = new Set(multi);
    for (const x of nodes.values()) x.tag.classList.toggle('marked', set.has(x.uid));
    const list: THREE.Mesh[] = [];
    for (const uid of multi) nodes.get(uid)?.obj?.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh && !m.userData.glow && m.geometry) list.push(m); });
    // erst nach dem Durchlaufen anhängen (sonst laufen die neuen Kinder mit)
    for (const m of list) {
      const g = new THREE.Mesh(m.geometry, glowMat);
      g.userData.glow = true;
      g.userData.shared = true; // Geometrie gehört dem Modell
      g.raycast = () => {};
      g.renderOrder = 2;
      m.add(g);
      multiGlow.push(g);
    }
    drawChip();
  }
  /**
   * Fix 0.361 (Basti): die Leiste (Gläsern, Bereich, Spiegeln, Löschen) gibt es auch für EINE ausgewählte Maschine,
   * nicht nur ab zwei markierten. Mehrere markiert → die markierten, sonst die ausgewählte.
   */
  function chipUids(): string[] {
    if (multi.length >= 2) return [...multi];
    const n = selected ? nodes.get(selected) : undefined;
    return n && n.obj && n.uid !== '__new' ? [n.uid] : [];
  }
  let chipKey = '';
  function drawChip() {
    const uids = chipUids();
    const single = multi.length < 2;
    const allGlass = uids.length > 0 && uids.every((u) => nodes.get(u)?.glass);
    const key = `${uids.join(',')}|${single}|${allGlass}`;
    markChip.hidden = !uids.length || (single && !!drag?.active);
    markChip.classList.toggle('pm-single', single);
    if (key === chipKey) return;
    chipKey = key;
    markChip.innerHTML = !uids.length ? '' : `<span class="pm-count">${single ? '<b>1</b> ausgewählt' : `<b>${uids.length}</b> markiert`}</span>
      <button type="button" class="pm-act" data-multi="glass" aria-pressed="${allGlass}" title="${allGlass ? `${single ? 'Die Maschine' : 'Alle markierten'} wieder normal zeigen` : `${single ? 'Die Maschine' : 'Alle markierten'} gläsern (durchsichtig) zeigen`}">◇ Gläsern</button>
      <button type="button" class="pm-act" data-multi="area" title="${single ? 'Die Maschine' : 'Alle markierten'} in einen Bereich legen">▦ Bereich</button>
      <button type="button" class="pm-act" data-multi="twin" title="${single ? 'Die Maschine' : 'Alle markierten'} spiegeln (Seite wechseln an der Förderachse) – als Spiegel-Variante: Ursprung, Spiegelung oder beide zeigen">⇋ Spiegeln</button>
      <button type="button" class="pm-act pm-del" data-multi="delete" title="${single ? 'Die Maschine' : 'Alle markierten'} löschen (Entf) – Strg+Z holt sie zurück">🗑 Löschen</button>
      <button type="button" data-unmark title="${single ? 'Auswahl aufheben' : 'Markierung aufheben'} (Esc)" aria-label="${single ? 'Auswahl aufheben' : 'Markierung aufheben'}">✕</button>
      ${single ? '' : '<span class="pm-hint">Ziehen an einem markierten Element oder Pfeiltasten = alle zusammen verschieben</span>'}`;
  }
  function setMulti(list: string[]) {
    const same = list.length === multi.length && list.every((u, i) => u === multi[i]);
    multi = list;
    if (!same) { drawMulti(); opts.onMarked?.([...multi]); }
  }
  /** 0.298: markierte Elemente samt ihren Nachfolgern (die wandern wie beim einzelnen Verschieben mit) */
  function multiGroup(): Node[] {
    const pm = parentMap();
    const set = new Set(multi);
    for (const u of multi) for (const f of followers(u, pm)) set.add(f);
    return [...set].map((u) => nodes.get(u)).filter((n): n is Node => !!n?.place);
  }
  /** 0.298: fixierte unter den markierten? Dann nicht verschieben (wie beim einzelnen Element) */
  function multiLocked(): boolean {
    if (opts.isReadOnly?.()) { opts.onReadOnlyTry?.(); return true; }
    const l = multi.map((u) => nodes.get(u)).find((n) => n?.locked);
    if (l) { opts.onLockedTry?.(l.uid); return true; }
    return false;
  }
  /** 0.298: alle markierten (samt Nachfolgern) um d verschieben – live; commit = speichern */
  function shiftMulti(list: Node[], from: Map<string, Placement>, d: { x: number; y: number; z: number }, commit: boolean) {
    const moves: SceneMove[] = [];
    for (const n of list) {
      const f = from.get(n.uid)!;
      n.place = { ...f, x: f.x + d.x, y: f.y + d.y, z: f.z + d.z };
      applyPlace(n);
      moves.push({ uid: n.uid, place: { ...n.place } });
    }
    drawAxes();
    if (commit && moves.length) opts.onMove(moves);
  }
  let groupDrag: { pointer: number; z: number; start: THREE.Vector3; list: Node[]; from: Map<string, Placement>; moved: boolean; d: { x: number; y: number; z: number } } | null = null;
  function startGroupDrag(e: PointerEvent, n: Node) {
    e.stopImmediatePropagation();
    e.preventDefault();
    if (multiLocked()) return;
    const start = floorAt(e.clientX, e.clientY, n.place!.z);
    if (!start) return;
    const list = multiGroup();
    groupDrag = { pointer: e.pointerId, z: n.place!.z, start, list, from: new Map(list.map((x) => [x.uid, { ...x.place! }])), moved: false, d: { x: 0, y: 0, z: 0 } };
    document.addEventListener('pointermove', onGroupMove);
    document.addEventListener('pointerup', onGroupUp);
    document.addEventListener('pointercancel', onGroupUp);
  }
  const onGroupMove = (e: PointerEvent) => {
    const g = groupDrag;
    if (!g || e.pointerId !== g.pointer) return;
    const f = floorAt(e.clientX, e.clientY, g.z);
    if (!f) return;
    const d = { x: snapTo(f.x - g.start.x, gridStep), y: snapTo(f.y - g.start.y, gridStep), z: 0 };
    if (d.x === g.d.x && d.y === g.d.y) return;
    g.d = d;
    g.moved = true;
    dom.style.cursor = 'grabbing';
    shiftMulti(g.list, g.from, d, false);
  };
  const onGroupUp = (e: PointerEvent) => {
    const g = groupDrag;
    if (!g || e.pointerId !== g.pointer) return;
    groupDrag = null;
    document.removeEventListener('pointermove', onGroupMove);
    document.removeEventListener('pointerup', onGroupUp);
    document.removeEventListener('pointercancel', onGroupUp);
    dom.style.cursor = '';
    if (e.type === 'pointercancel') { shiftMulti(g.list, g.from, { x: 0, y: 0, z: 0 }, false); return; }
    if (g.moved) shiftMulti(g.list, g.from, g.d, true);
  };
  /** Ergebnis eines Rahmens: ein Element = normale Auswahl, mehrere = markiert */
  function applyBox(hits: string[], add: boolean) {
    const base = add ? (multi.length ? multi : selected ? [selected] : []) : [];
    const list = [...new Set([...base, ...hits])];
    if (list.length === 1) { setMulti([]); setSelected(list[0]); return; }
    if (selected) setSelected(null);
    setMulti(list);
  }
  const boxItems = () => [...nodes.values()].filter((n) => n.uid !== '__new' && n.obj && n.place && n.local && n.group.visible && !n.off)
    .map((n) => ({ uid: n.uid, box: n.local!, matrixWorld: n.group.matrixWorld }));
  function startBox(e: PointerEvent) {
    e.stopImmediatePropagation(); // Kamera nicht drehen
    e.preventDefault();
    const r = dom.getBoundingClientRect();
    const el = document.createElement('div');
    el.className = 'ps-box';
    el.hidden = true;
    container.append(el);
    boxDrag = { pointer: e.pointerId, sx: e.clientX - r.left, sy: e.clientY - r.top, x: e.clientX - r.left, y: e.clientY - r.top, moved: false, el };
    document.addEventListener('pointermove', onBoxMove);
    document.addEventListener('pointerup', onBoxUp);
    document.addEventListener('pointercancel', onBoxCancel);
  }
  const onBoxMove = (e: PointerEvent) => {
    if (!boxDrag || e.pointerId !== boxDrag.pointer) return;
    const r = dom.getBoundingClientRect();
    boxDrag.x = Math.max(0, Math.min(r.width, e.clientX - r.left));
    boxDrag.y = Math.max(0, Math.min(r.height, e.clientY - r.top));
    if (!boxDrag.moved && Math.hypot(boxDrag.x - boxDrag.sx, boxDrag.y - boxDrag.sy) < 5) return;
    boxDrag.moved = true;
    const q = rectFrom({ x: boxDrag.sx, y: boxDrag.sy }, boxDrag);
    const c = container.getBoundingClientRect();
    const el = boxDrag.el;
    el.hidden = false;
    el.classList.toggle('cross', isCrossing({ x: boxDrag.sx }, boxDrag));
    Object.assign(el.style, { left: `${q.x0 + r.left - c.left}px`, top: `${q.y0 + r.top - c.top}px`, width: `${q.x1 - q.x0}px`, height: `${q.y1 - q.y0}px` });
  };
  const onBoxUp = (e: PointerEvent) => { if (boxDrag && e.pointerId === boxDrag.pointer) endBox(e); };
  const onBoxCancel = (e: PointerEvent) => { if (boxDrag && e.pointerId === boxDrag.pointer) endBox(null); };
  function endBox(e: PointerEvent | null) {
    const d = boxDrag;
    if (!d) return;
    boxDrag = null;
    d.el.remove();
    document.removeEventListener('pointermove', onBoxMove);
    document.removeEventListener('pointerup', onBoxUp);
    document.removeEventListener('pointercancel', onBoxCancel);
    if (!e) return;
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    if (d.moved) {
      const r = dom.getBoundingClientRect();
      camera.updateMatrixWorld();
      world.updateMatrixWorld(true);
      applyBox(boxHits(boxItems(), rectFrom({ x: d.sx, y: d.sy }, d), isCrossing({ x: d.sx }, d), camera, r.width, r.height), boxOn && add);
      return;
    }
    // Klick ohne Ziehen: Element dazu bzw. wieder weg; ins Leere = Markierung aufheben
    const uid = pick(e.clientX, e.clientY);
    if (!uid || !nodes.get(uid)?.place) { setMulti([]); setSelected(null); return; }
    const cur = multi.length ? multi : selected ? [selected] : [];
    const list = cur.includes(uid) ? cur.filter((u) => u !== uid) : [...cur, uid];
    if (list.length <= 1) { setMulti([]); setSelected(list[0] ?? null); return; }
    if (selected) setSelected(null);
    setMulti(list);
  }

  const onDown = (e: PointerEvent) => {
    if (drag) {
      // zweiter Finger während des Ziehens: eigenen Punkt wechseln
      if (e.pointerId !== drag.pointer) { e.stopImmediatePropagation(); cycleOwn(); }
      return;
    }
    if (e.button !== 0) return;
    // 0.227 beim Messen: nichts wählen oder verschieben, Ziehen dreht die Ansicht
    if (meter.active) return;
    if (layerInput?.down(e, rayAt(e.clientX, e.clientY).ray)) { e.stopImmediatePropagation(); e.preventDefault(); return; }
    if (subInput || walkInput || fenceInput) {
      const rc = rayAt(e.clientX, e.clientY);
      const mh = rc.intersectObjects([...nodes.values()].filter((n) => n.group.visible).map((n) => n.group), true).find((h) => h.object.userData.uid && (h.object as THREE.Mesh).isMesh);
      if (subInput?.down(e, rc.ray, mh ? mh.distance : Infinity)) { e.stopImmediatePropagation(); e.preventDefault(); return; }
      if (walkInput?.down(e, rc.ray, mh ? mh.distance : Infinity)) { e.stopImmediatePropagation(); e.preventDefault(); return; }
      if (fenceInput?.down(e, rc.ray, mh ? mh.distance : Infinity)) { e.stopImmediatePropagation(); e.preventDefault(); return; }
    }
    // 0.298 Rahmenauswahl: im Auswahlmodus (Knopf/Taste B) oder mit Umschalt + Ziehen – statt Drehen/Verschieben
    if (boxOn || (e.shiftKey && e.pointerType === 'mouse')) { startBox(e); return; }
    // 0.338 (Basti): Spiegelung anfassen = quer zur Spiegelachse verschieben (antippen = Einstellungen)
    if (mirrors.length && !opts.isReadOnly?.()) {
      const mh = mirrorAt(e.clientX, e.clientY);
      if (mh && startMirrorDrag(e, mh)) { e.stopImmediatePropagation(); e.preventDefault(); return; }
    }
    // zweiter Finger (Zoomen mit zwei Fingern) = kein Klick
    clickDown = clickDown && clickDown.id !== e.pointerId && performance.now() - clickDown.t < 2000 ? null
      : { x: e.clientX, y: e.clientY, id: e.pointerId, t: performance.now(), touch: e.pointerType !== 'mouse' };
    const uid = pick(e.clientX, e.clientY);
    if (!uid) { downEmpty = { x: e.clientX, y: e.clientY }; return; }
    const n = nodes.get(uid);
    if (!n?.place) return;
    // 0.298 (Basti): ein markiertes Element ziehen = alle markierten zusammen verschieben
    if (multi.includes(uid)) { startGroupDrag(e, n); return; }
    // fixiertes erstes Element: nur wählen, die Kamera dreht weiter wie sonst
    if (opts.isReadOnly?.()) { setSelected(uid); return; }
    if (n.locked) { setSelected(uid); lockedDown = { x: e.clientX, y: e.clientY, uid, told: false }; return; }
    e.stopImmediatePropagation(); // Kamera nicht drehen
    setSelected(uid);
    const f = floorAt(e.clientX, e.clientY, n.place.z) ?? new THREE.Vector3(n.place.x, n.place.y, 0);
    drag = { node: n, isNew: false, pointer: e.pointerId, sx: e.clientX, sy: e.clientY, active: false,
      off: { x: f.x - n.place.x, y: f.y - n.place.y }, z: n.place.z, rot: n.place.rot, start: { ...n.place },
      cands: [], rels: [], snap: null, cx: e.clientX, cy: e.clientY, follow: [] };
    listenDoc();
  };
  /** 0.303: Linksklick im normalen Modus – beim Loslassen ohne Ziehen meldet onCanvasClick */
  let clickDown: { x: number; y: number; id: number; t: number; touch: boolean } | null = null;
  const onClickUp = (e: PointerEvent) => {
    const c = clickDown;
    if (!c || e.pointerId !== c.id) return;
    clickDown = null;
    if (Math.hypot(e.clientX - c.x, e.clientY - c.y) >= 5) return; // gedreht/geschoben/verschoben
    if (c.touch && performance.now() - c.t > 500) return; // lange gedrückt (Radialmenü)
    if (meter.active || boxOn) return;
    opts.onCanvasClick?.();
  };
  const onClickCancel = () => { clickDown = null; };
  const onCanvasUp = (e: PointerEvent) => {
    lockedDown = null;
    if (downEmpty && Math.hypot(e.clientX - downEmpty.x, e.clientY - downEmpty.y) < 5) { setSelected(null); setMulti([]); }
    downEmpty = null;
  };
  const onHover = (e: PointerEvent) => {
    if (lockedDown && !lockedDown.told && Math.hypot(e.clientX - lockedDown.x, e.clientY - lockedDown.y) > 12) {
      lockedDown.told = true;
      opts.onLockedTry?.(lockedDown.uid);
    }
    if (!drag && e.pointerType === 'mouse') {
      if (meter.active || boxOn || boxDrag) { dom.style.cursor = 'crosshair'; return; }
      if (groupDrag) return;
      const fc = subInput?.hover(e, rayAt(e.clientX, e.clientY).ray) ?? walkInput?.hover(e, rayAt(e.clientX, e.clientY).ray) ?? fenceInput?.hover(e, rayAt(e.clientX, e.clientY).ray) ?? null;
      if (mirDrag) return;
      dom.style.cursor = fc ?? (layerInput?.hover(rayAt(e.clientX, e.clientY).ray) ? 'ew-resize' : pick(e.clientX, e.clientY) ? 'grab'
        : mirrors.length && !opts.isReadOnly?.() && mirrorAt(e.clientX, e.clientY) ? 'move' : '');
    }
  };
  const onWheel = (e: WheelEvent) => {
    if (!drag?.active) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    cycleOwn();
  };
  // 0.209/0.213 waren: Rechtsklick auf ein Element = Einstellungen. 0.297 (Basti): rausgenommen (dafür Leertaste oder ⚙).
  // 0.297 (Basti): rechte Maustaste auf dem leeren Hintergrund HALTEN öffnet das Radialmenü, Ziehen wählt, Loslassen führt aus.
  // Kurzer Rechtsklick tut nichts; wer mit rechts gleich zieht, verschiebt wie bisher die Ansicht.
  let rightDown: { x: number; y: number; timer: number } | null = null;
  /** Radialmenü wird gerade mit gehaltener rechter Taste bedient */
  let holding: { ctrl: boolean } | null = null;
  /** 0.259: Zeitpunkt, zu dem die rechte Taste schon ausgewertet wurde (Browser-Menü danach unterdrücken) */
  let openedAt = 0;
  const stopHold = () => { if (rightDown) clearTimeout(rightDown.timer); };
  const onRightDown = (e: PointerEvent) => {
    if (e.button !== 2 || e.pointerType !== 'mouse') return;
    stopHold();
    const x = e.clientX, y = e.clientY;
    rightDown = { x, y, timer: window.setTimeout(() => {
      if (!rightDown) return;
      const t = (document.elementFromPoint(x, y) as HTMLElement | null) ?? dom;
      if (rightClick(t, x, y, 0) !== 'menu') return;
      // Kamera steht still, solange das Menü mit gehaltener Taste bedient wird
      holding = { ctrl: controls.enabled };
      controls.enabled = false;
      openedAt = performance.now();
      opts.onBackgroundMenu?.(x, y, true);
    }, RIGHT_HOLD_MS) };
  };
  const onRightMove = (e: PointerEvent) => {
    // vor dem Öffnen bewegt = Ansicht verschieben, kein Menü
    if (rightDown && !holding && Math.hypot(e.clientX - rightDown.x, e.clientY - rightDown.y) > RIGHT_CLICK_PX) { stopHold(); rightDown = null; }
  };
  /**
   * 0.229: über der Maschine liegen ihre ⊕-Punkte, das Kurzzeichen und ⋯/⚙ – sie gehören zur Maschine;
   * sonst zählt, was unter dem Zeiger liegt.
   */
  const ownerAt = (t: HTMLElement, x: number, y: number): string | undefined => {
    // 0.254: in einer Lücke des Modells (zwischen Rollen) zählt der Außenkasten, zuerst der des aktiven Elements
    const tag = t.closest?.('.ps-tag');
    if (tag) return [...nodes.values()].find((n) => n.tag === tag)?.uid;
    const info = t.closest?.('.ps-info');
    if (info) return [...nodes.values()].find((n) => n.info === info)?.uid;
    const plus = t.closest?.<HTMLElement>('[data-plus]');
    if (plus) return plusItems[Number(plus.dataset.plus)]?.t.uid;
    if (t.closest?.('.ps-tools')) return selected ?? undefined;
    if (!isBackdrop(t)) return undefined;
    return pick(x, y) ?? pickByBox(rayAt(x, y).ray,
      [...nodes.values()].filter((n) => n.group.visible && n.place).map((n) => ({ uid: n.uid, box: n.local, matrixWorld: n.group.matrixWorld })), selected);
  };
  /** Leinwand und Hülle (nicht die Symbole/Fenster darüber) */
  const isBackdrop = (t: HTMLElement) => t === dom || t === container || t === overlay;
  /** Rechte Taste / langes Drücken auswerten: 'menu' = hier dürfte das Radialmenü auf, sonst nichts bzw. Browser-Menü */
  const rightClick = (t: HTMLElement, x: number, y: number, moved?: number): 'menu' | 'block' | 'browser' => {
    const r = rightDown;
    const inInput = !!t.closest?.('input, textarea, select');
    const mv = moved ?? (r ? Math.hypot(x - r.x, y - r.y) : 0);
    const uid = inInput ? undefined : ownerAt(t, x, y);
    const onElement = !!t.closest?.('.ps-tag, [data-plus], .ps-tools') || (!!uid && uid !== '__new');
    return contextAction({ inInput, dragging: !!drag?.active, measuring: meter.active, moved: mv, onElement, background: isBackdrop(t) });
  };
  /** 0.259: das Loslassen kommt auf dem Dokument an, auch wenn die Leinwand den Zeiger festhält */
  const onRightUp = (e: PointerEvent) => {
    if (e.button !== 2) return;
    const wasDown = !!rightDown;
    stopHold(); rightDown = null;
    if (holding) {
      controls.enabled = holding.ctrl;
      holding = null;
      openedAt = performance.now();
      opts.onBackgroundRelease?.(e.clientX, e.clientY);
      return;
    }
    if (!wasDown) return;
    const t = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null) ?? (e.target as HTMLElement);
    if (container.contains(t) && rightClick(t, e.clientX, e.clientY) !== 'browser') openedAt = performance.now();
  };
  const onContext = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    // gerade gehalten oder eben ausgewertet → nur das Browser-Menü unterdrücken
    if (holding || rightDown || performance.now() - openedAt < 800) { e.preventDefault(); return; }
    if (!container.contains(t) || t.closest?.('input, textarea, select')) return;
    if (rightClick(t, e.clientX, e.clientY) !== 'browser') e.preventDefault();
  };
  // 0.297: Touch – lange drücken (ohne Bewegung) auf den leeren Hintergrund öffnet das Radialmenü
  let press: { id: number; x: number; y: number; timer: number } | null = null;
  const stopPress = () => { if (press) clearTimeout(press.timer); press = null; };
  const onPressDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    if (press) { stopPress(); return; } // zweiter Finger = Zoomen/Drehen
    const t = e.target as HTMLElement;
    const x = e.clientX, y = e.clientY;
    press = { id: e.pointerId, x, y, timer: window.setTimeout(() => {
      press = null;
      if (drag?.active) return;
      const el = (document.elementFromPoint(x, y) as HTMLElement | null) ?? t;
      if (rightClick(el, x, y, 0) === 'menu') { openedAt = performance.now(); opts.onBackgroundMenu?.(x, y); }
    }, LONG_PRESS_MS) };
  };
  const onPressMove = (e: PointerEvent) => { if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > RIGHT_CLICK_PX) stopPress(); };
  const onPressEnd = (e: PointerEvent) => { if (press && e.pointerId === press.id) stopPress(); };
  dom.addEventListener('pointerdown', onPressDown);
  dom.addEventListener('pointermove', onPressMove);
  window.addEventListener('pointerup', onPressEnd);
  window.addEventListener('pointercancel', onPressEnd);
  container.addEventListener('pointerdown', onRightDown, { capture: true });
  window.addEventListener('pointermove', onRightMove, { capture: true });
  // auf dem Dokument: auch wenn die Leinwand den Zeiger festhält oder ein anderes Element das Loslassen bekommt
  document.addEventListener('pointerup', onRightUp, { capture: true });
  document.addEventListener('contextmenu', onContext, { capture: true });
  dom.addEventListener('pointerdown', onDown, { capture: true });
  dom.addEventListener('pointerup', onCanvasUp);
  window.addEventListener('pointerup', onClickUp);
  window.addEventListener('pointercancel', onClickCancel);
  const onDbl = (e: MouseEvent) => { if (subInput?.dblclick?.(e, rayAt(e.clientX, e.clientY).ray) || walkInput?.dblclick?.(e, rayAt(e.clientX, e.clientY).ray) || fenceInput?.dblclick?.(e, rayAt(e.clientX, e.clientY).ray)) { e.stopImmediatePropagation(); e.preventDefault(); } };
  dom.addEventListener('dblclick', onDbl, { capture: true });
  dom.addEventListener('pointermove', onHover);
  dom.addEventListener('wheel', onWheel, { capture: true, passive: false });

  function dragNew(src: NewSource, e: PointerEvent) {
    if (drag) endDrag(true);
    const n = newNode('__new', src.id, src.label, src.asset);
    n.tag.textContent = src.label;
    n.tag.classList.add('new');
    drag = { node: n, isNew: true, src, pointer: e.pointerId, sx: e.clientX, sy: e.clientY, active: false,
      off: { x: 0, y: 0 }, z: 0, rot: 0, cands: [], rels: [], snap: null, cx: e.clientX, cy: e.clientY, follow: [] };
    listenDoc();
    beginDrag();
    void buildInto(n, src.build).then((ok) => {
      if (!ok || drag?.node !== n) return;
      // 0.117: die gezogene Maschine ist ein Ghost – grün, sobald sie an einem Punkt einrastet
      if (n.obj) drag.ghost = ghostify(n.obj);
      // Nullpunkt mittig unter den Zeiger
      const c = n.local!.getCenter(new THREE.Vector3());
      drag.off = { x: c.x, y: c.y };
      dragTo(drag.cx, drag.cy);
    });
  }

  /** Zielpunkt + eigene Punkte des neuen Elements (einmal aufgebaut, dann wieder entfernt) */
  async function prepare(t: PortRef, src: NewSource) {
    const target = targets().find((x) => x.uid === t.uid && x.port === t.port)
      ?? (() => { const n = nodes.get(t.uid); return n?.place && n.ports[t.port] ? { wp: toWorld(n.ports[t.port], n.place) } as Target : null; })();
    if (!target) return null;
    const tmp = newNode('__tmp', src.id, '', src.asset);
    tmp.tag.remove();
    const ok = await buildInto(tmp, src.build);
    world.remove(tmp.group);
    if (tmp.obj) disposeTree(tmp.obj);
    if (!ok) return null;
    const rel = relOf(t, src.id);
    return { wp: target.wp, ports: tmp.ports, rel, order: ownOrder(tmp.ports, target.wp, rel) };
  }

  async function attachPlace(t: PortRef, src: NewSource, own?: number): Promise<Placement | null> {
    const r = await prepare(t, src);
    if (!r) return null;
    const i = own !== undefined && r.order.includes(own) ? own : r.order[0];
    return i === undefined ? null : placeAt(r.ports, i, r.wp, r.rel);
  }

  async function ownOptions(t: PortRef, src: NewSource): Promise<{ own: number; port: Port; turn: number }[]> {
    const r = await prepare(t, src);
    if (!r) return [];
    // 0.053: alle eigenen Punkte, die hier andocken können – egal wie sie heißen; der beste zuerst
    // 0.123: mit Drehung gegenüber dem Element, an das angesetzt wird (für die Anzeige „dreht 90°“)
    const host = nodes.get(t.uid)?.place?.rot ?? 0;
    return r.order.filter((i) => r.ports[i].source !== 'auto').map((i) => {
      const pl = placeAt(r.ports, i, r.wp, r.rel);
      return { own: i, port: r.ports[i], turn: pl ? normRot(pl.rot - host) : 0 };
    });
  }

  /**
   * Freie Punkte, an die die Maschine laut Regelwerk/Name am besten passt – alle gleich guten (0.045),
   * z. B. zwei Punkte „VZO“ am gewählten Element. Der erste ist der bisherige Vorschlag.
   */
  function candidateTargets(assetId: string, uid: string | null): PortRef[] {
    const free = targets();
    const scored = free.map((t) => ({ t, r: relOf(t, assetId) })).filter((x) => x.r);
    const rank = (x: { t: Target; r: SceneRelation | null }) => (uid && x.t.uid === uid ? 0 : 2) + (x.r!.preferred ? 0 : 1);
    // gleich gut: das zuletzt eingefügte Element zuerst (dort baut man meist gerade weiter)
    const fine = (x: { r: SceneRelation | null }) => x.r?.byName?.replace(/\s+/g, '').length ?? 0;
    // genauerer Namens-Treffer zuerst („VZO 460-460“ vor „VZO“)
    scored.sort((a, b) => rank(a) - rank(b) || fine(b) - fine(a) || order.indexOf(b.t.uid) - order.indexOf(a.t.uid));
    const best = scored[0];
    if (!best) return [];
    return scored.filter((x) => rank(x) === rank(best) && fine(x) === fine(best)).map((x) => ({ uid: x.t.uid, port: x.t.port }));
  }

  // ---------- 0.117 Ghost-Vorschau am Punkt (Suche am ⊕) ----------
  let preview: { node: Node; key: string } | null = null;
  function previewAt(t: PortRef | null, src?: NewSource) {
    const key = t && src ? `${t.uid}|${t.port}|${src.key}` : '';
    if (preview?.key === key) return;
    if (preview) { removeNode(preview.node); preview = null; }
    if (!t || !src) return;
    const target = targets().find((x) => x.uid === t.uid && x.port === t.port);
    if (!target) return;
    const n = newNode('__ghost', src.id, '', src.asset);
    n.tag.remove();
    const mine = { node: n, key };
    preview = mine;
    void buildInto(n, src.build).then((ok) => {
      if (!ok || preview !== mine || !n.obj) return;
      const mat = ghostify(n.obj);
      mat.color.setHex(GHOST_FIT);
      const rel = relOf(t, src.id);
      const own = ownOrder(n.ports, target.wp, rel)[0];
      const p = own === undefined ? null : placeAt(n.ports, own, target.wp, rel);
      if (!p) { removeNode(n); preview = null; return; }
      n.place = p;
      applyPlace(n, true);
    });
  }

  function preferredTarget(assetId: string, uid: string | null): PortRef | null {
    return candidateTargets(assetId, uid)[0] ?? null;
  }

  function portTitle(t: PortRef): string {
    const n = nodes.get(t.uid);
    const p = n?.ports[t.port];
    return n && p ? `${n.label} · ${portLabel(p)}` : '';
  }

  // ---------- Tastatur ----------
  const onKey = (e: KeyboardEvent) => {
    if (drag?.active) {
      if (e.key === 'Tab') { e.preventDefault(); cycleOwn(); }
      else if (e.key === 'Escape') endDrag(true);
      else if (e.key === 'r' || e.key === 'R') { drag.rot = normRot(drag.rot + 90); dragTo(drag.cx, drag.cy); }
      return;
    }
    const t = e.target as HTMLElement;
    if (e.key === 'Escape' && boxDrag) { endBox(null); return; }
    if (multi.length && !t.closest('input, select, textarea, [contenteditable], dialog')) {
      if (e.key === 'Escape') { setMulti([]); return; }
      if (e.key === 'Delete') { e.preventDefault(); opts.onMulti?.('delete', [...multi], markChip.getBoundingClientRect()); return; }
      const dir = ({ ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] } as Record<string, [number, number]>)[e.key];
      if (dir) {
        e.preventDefault();
        if (multiLocked()) return;
        const [sx, sy] = dir;
        const d = { x: 0, y: 0, z: 0 };
        if (e.shiftKey && sy) d.z = sy * gridStep;
        else {
          camera.updateMatrixWorld();
          const v = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(sx)
            .add(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(sy));
          const c = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
          const i = c[2] >= c[0] && c[2] >= c[1] ? 2 : c[1] >= c[0] ? 1 : 0;
          d[(['x', 'y', 'z'] as const)[i]] = (Math.sign([v.x, v.y, v.z][i]) || 1) * gridStep;
        }
        const list = multiGroup();
        shiftMulti(list, new Map(list.map((x) => [x.uid, { ...x.place! }])), d, true);
        return;
      }
    }
    if (!selected || t.closest('input, select, textarea, [contenteditable], dialog')) return;
    const n = nodes.get(selected);
    if (!n?.place) return;
    const move = (a: 'x' | 'y' | 'z', s: number) => {
      e.preventDefault();
      if (n.locked) { opts.onLockedTry?.(n.uid); return; }
      moveTree(n, { ...n.place!, [a]: snapTo(n.place![a] + s * gridStep, gridStep) });
      updateSelection();
    };
    // 0.077 (Basti): Pfeiltasten wie auf dem Bildschirm – das Element läuft in die Richtung des Pfeils,
    // entlang der Achse, die dort am meisten zeigt (von oben: ←/→ = Y, ↑ = X−, ↓ = X+; von der Seite: ←/→ = Y, ↑/↓ = Z).
    // Umschalt + ↑/↓ = immer Z (hoch/runter).
    const arrow = (sx: number, sy: number) => {
      if (e.shiftKey && sy) { move('z', sy); return; }
      camera.updateMatrixWorld();
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      const v = right.multiplyScalar(sx).add(up.multiplyScalar(sy));
      const c = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
      const i = c[2] >= c[0] && c[2] >= c[1] ? 2 : c[1] >= c[0] ? 1 : 0;
      move((['x', 'y', 'z'] as const)[i], Math.sign([v.x, v.y, v.z][i]) || 1);
    };
    if (e.key === 'ArrowUp') arrow(0, 1);
    else if (e.key === 'ArrowDown') arrow(0, -1);
    else if (e.key === 'ArrowRight') arrow(1, 0);
    else if (e.key === 'ArrowLeft') arrow(-1, 0);
    else if (e.key === 'r' || e.key === 'R') opts.onTool(n.uid, 'rotate');
    else if (e.key === 'Delete') opts.onTool(n.uid, 'delete');
    else if (e.key === 'Escape') setSelected(null);
  };
  document.addEventListener('keydown', onKey);

  // ---------- Bildschleife ----------
  // ---------- Bereiche (0.046): farbige Fläche je zusammenhängendem Stück ----------
  interface Band { area: SceneArea; mesh: THREE.Mesh; edge: THREE.LineLoop; tag: HTMLElement }
  const bands = new Map<string, Band>();
  const AREA_PAD = 120; // mm Rand um die Maschinen
  function setAreas(list: SceneArea[]) {
    const keep = new Set(list.map((a) => a.key));
    for (const [k, b] of bands) if (!keep.has(k)) { world.remove(b.mesh, b.edge); b.mesh.geometry.dispose(); (b.mesh.material as THREE.Material).dispose(); b.edge.geometry.dispose(); (b.edge.material as THREE.Material).dispose(); b.tag.remove(); bands.delete(k); }
    for (const a of list) {
      let b = bands.get(a.key);
      if (!b) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }));
        const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.5, -0.5, 0), new THREE.Vector3(0.5, -0.5, 0), new THREE.Vector3(0.5, 0.5, 0), new THREE.Vector3(-0.5, 0.5, 0)]), new THREE.LineBasicMaterial({ transparent: true, opacity: 0.9 }));
        mesh.renderOrder = -1;
        world.add(mesh, edge);
        const tag = document.createElement('div');
        tag.className = 'ps-area';
        overlay.prepend(tag);
        b = { area: a, mesh, edge, tag };
        bands.set(a.key, b);
      }
      b.area = a;
      (b.mesh.material as THREE.MeshBasicMaterial).color.set(a.color);
      (b.edge.material as THREE.LineBasicMaterial).color.set(a.color);
      b.tag.textContent = a.title;
      b.tag.style.setProperty('--c', a.color);
    }
  }
  function drawAreas(w: number, h: number) {
    for (const b of bands.values()) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const u of b.area.uids) {
        const n = nodes.get(u);
        const bb = n && n.group.visible ? wbox(n, n.place) : null;
        if (!bb) continue;
        x0 = Math.min(x0, bb.min[0]); y0 = Math.min(y0, bb.min[1]); x1 = Math.max(x1, bb.max[0]); y1 = Math.max(y1, bb.max[1]);
      }
      const show = display.areas && x0 < x1;
      b.mesh.visible = b.edge.visible = show;
      b.tag.hidden = !show;
      if (!show) continue;
      x0 -= AREA_PAD; y0 -= AREA_PAD; x1 += AREA_PAD; y1 += AREA_PAD;
      for (const o of [b.mesh, b.edge]) { o.position.set((x0 + x1) / 2, (y0 + y1) / 2, 3); o.scale.set(x1 - x0, y1 - y0, 1); o.updateMatrixWorld(true); }
      // Schild an der vorderen linken Ecke (Bildschirm: die Ecke ganz links unten)
      const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => toScreen(new THREE.Vector3(x, y, 0)));
      const c = corners.reduce((m, q) => (q.x - q.y < m.x - m.y ? q : m));
      const s = { x: Math.min(Math.max(c.x, 8), w - 40), y: Math.min(Math.max(c.y, 70), h - 20) };
      place(b.tag, s.x, s.y);
    }
  }

  const place = (el: HTMLElement, x: number, y: number, k = 1) => {
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)${k < 0.995 ? ` scale(${k.toFixed(3)})` : ''}`;
  };
  /**
   * 0.209 (Basti): Kurzzeichen schweben mittig über dem Asset (Fuß des Schilds = Oberkante Mitte).
   * Ohne Runden auf ganze Pixel, sonst springt das Schild beim Drehen pixelweise hin und her (Flackern).
   */
  /** 0.286 (Basti): Kurzzeichen der Zaun-Türen/Hydraulik/Portale (SHy1 …) als magenta Schild über dem Feld */
  const fenceTagEls = new Map<string, HTMLElement>();
  const placeFenceTags = (w: number, h: number, k: number) => {
    const seen = new Set<string>();
    // 0.314: Laufwege (LS1 …) über dieselben Schilder
    for (const tagRoot of [fenceRoot, walkRoot]) if (tagRoot?.visible) {
      tagRoot.updateMatrixWorld();
      for (const c of tagRoot.children) {
        if (!c.visible) continue;
        for (const t of (c.userData.tagPts ?? []) as FenceTagPt[]) {
          seen.add(t.uid);
          let el = fenceTagEls.get(t.uid);
          if (!el) { el = document.createElement('div'); el.className = 'ps-tag fence-tag'; overlay.append(el); fenceTagEls.set(t.uid, el); }
          if (el.textContent !== t.text) el.textContent = t.text;
          const s = toScreen(new THREE.Vector3(...t.p).applyMatrix4(c.matrixWorld));
          el.hidden = !display.labels || s.x < -40 || s.y < -20 || s.x > w + 40 || s.y > h + 20;
          if (!el.hidden) placeTag(el, s.x, s.y, k);
        }
      }
    }
    for (const [id, el] of fenceTagEls) if (!seen.has(id)) { el.remove(); fenceTagEls.delete(id); }
  };
  const placeTag = (el: HTMLElement, x: number, y: number, k = 1) => {
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)${k < 0.995 ? ` scale(${k.toFixed(3)})` : ''} translate(-50%, calc(-100% - 22px))`;
  };
  /**
   * 0.083 (Basti): Symbole richten ihre Größe nach dem Zoom – je weiter herausgezoomt, desto kleiner,
   * stufenlos (0.082 hing an der Bildschirmgröße der gewählten Maschine und stand weit draußen sofort auf der Mindestgröße).
   * Nah dran normal groß (nie größer), weit draußen nie kleiner als `min`, damit man sie noch erkennt und antippen kann.
   */
  const pxPerM = () => (container.clientHeight * camera.zoom * 1000) / Math.max(1, camera.top - camera.bottom);
  const zoomScale = (ppm: number, min: number) => Math.min(1, Math.max(min, Math.pow(ppm / 170, 0.6)));
  let raf = 0;
  /** 0.483 VR-Begehung läuft */
  let vrOn = false;
  let lastT = performance.now();
  // 0.081: Taste an der 3D-Maus = alles zeigen
  const offSpaceBtn = spaceMouse.onButton(() => { if (container.isConnected) fitAll(); });
  // ---------- 0.227 Messen ----------
  const meter = createPlantMeasure({
    container, dom, scene, camera,
    sources: () => [...nodes.values()].filter((n) => n.uid !== '__new' && n.obj && n.place && n.group.visible && !n.off).map((n) => ({ obj: n.obj!, holder: n.group })),
    backdropPoints: () => {
      if (!backdrop?.visible) return null;
      const pts: number[] = [];
      backdrop.updateMatrixWorld(true);
      const v = new THREE.Vector3();
      backdrop.traverse((o) => {
        const l = o as THREE.LineSegments;
        if (!l.isLineSegments || !l.visible || l.userData.key === 't') return;
        let vis = true;
        for (let q: THREE.Object3D | null = l; q; q = q.parent) if (!q.visible) { vis = false; break; }
        if (!vis) return;
        const a = l.geometry.getAttribute('position').array;
        for (let i = 0; i < a.length; i += 3) { v.set(a[i], a[i + 1], a[i + 2]).applyMatrix4(l.matrixWorld); pts.push(v.x, v.y, v.z); }
      });
      return pts.length ? new Float32Array(pts) : null;
    },
    cloudPick: (ray, tol) => (cloudRoot?.visible && cloudPick ? cloudPick(ray, tol) : null),
    onActive: (on) => { if (on) { setSelected(null); setMulti([]); setBoxMode(false); } opts.onMeasure?.(on); },
  });

  // 0.461 Leistung: ohne Bedienung und Bewegung nur noch ~4 Bilder/s statt 60 zeichnen.
  // Jede Eingabe (Maus, Rad, Tasten, Felder) weckt die volle Bildrate für gut eine Sekunde;
  // Animation, Ziehen, Messen, Kamerafahrten und gleitende Maschinen laufen immer voll.
  const IDLE_MS = 250;
  let busyUntil = performance.now() + 2000;
  let lastDraw = 0;
  let gliding = false;
  const wake = () => { busyUntil = performance.now() + 1200; };
  const wakeMove = (e: PointerEvent) => { if (e.buttons || container.contains(e.target as globalThis.Node | null)) wake(); };
  const WAKE_EVENTS = ['pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup', 'input', 'change', 'dragover', 'drop', 'resize', 'focus'] as const;
  for (const ev of WAKE_EVENTS) window.addEventListener(ev, wake, { capture: true, passive: true });
  window.addEventListener('pointermove', wakeMove, { capture: true, passive: true });
  controls.addEventListener('change', wake);
  // Bedienung in abgedockten Fenstern (Funktionszentrale, Positionen …) weckt das 3D ebenfalls
  const offInput = onInput((e) => { if (e.type !== 'pointermove' || (e as PointerEvent).buttons) wake(); });
  const loop = () => {
    // 0.483: in der VR-Brille zeichnet vr-walk.ts – hier nichts tun (gleicher Renderer)
    if (vrOn) { raf = requestAnimationFrame(loop); return; }
    const now = performance.now();
    // 0.081: 3D-Maus bewegt die Kamera (im Grundriss nur Schieben/Zoomen)
    if (!drag?.active && applySpaceMouse(camera, controls, (now - lastT) / 1000, viewSize, view === '3d')) { anim = null; wake(); }
    const dt = Math.min(0.1, (now - lastT) / 1000);
    lastT = now;
    const busy = now < busyUntil || !!anim || !!followAt || !!drag?.active || !!frameCb || !!mirDrag || meter.active || gliding || forceDraw;
    if (!busy && now - lastDraw < IDLE_MS) { raf = requestAnimationFrame(loop); return; }
    lastDraw = now;
    gliding = false;
    forceDraw = false;
    if (frameCb) frameCb(dt);
    checkMirrors(now);
    if (followAt && !drag?.active) {
      // weich hinterher: Blickpunkt und Kamera gemeinsam verschieben
      const d = followAt.clone().sub(controls.target).multiplyScalar(Math.min(1, dt * 4));
      controls.target.add(d);
      camera.position.add(d);
    }
    if (anim) {
      const t = Math.min(1, (performance.now() - anim.t0) / 350);
      const k = t * t * (3 - 2 * t);
      const dist = camera.position.distanceTo(controls.target);
      const dir = anim.spin !== undefined ? anim.from.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), anim.spin * k) : anim.from.clone().lerp(anim.to, k);
      if (dir.lengthSq() < 1e-6) dir.copy(anim.to);
      camera.position.copy(controls.target).addScaledVector(dir.normalize(), dist);
      if (t >= 1) anim = null;
    }
    controls.update();
    // 0.209: Kamera-Matrix sofort nachziehen – sonst rechnen die Kurzzeichen mit der Kamera vom letzten Bild
    // und hinken beim Drehen ein Bild hinterher (Flackern)
    camera.updateMatrixWorld();
    cube.update(camera);
    const w = container.clientWidth, h = container.clientHeight;
    const ppm = pxPerM();
    const kTag = zoomScale(ppm, 0.6), kPlus = zoomScale(ppm, 0.35), kTools = zoomScale(ppm, 0.55), kDot = zoomScale(ppm, 0.45);
    const all = [...nodes.values()];
    if (drag?.isNew) all.push(drag.node);
    for (const n of all) {
      // weich zum Ziel gleiten (Einrasten sieht man so)
      const to = n.group.userData.to as THREE.Vector3 | undefined;
      if (to && n.group.position.distanceToSquared(to) > 0.25) {
        n.group.position.lerp(to, 0.35);
        n.group.updateMatrixWorld(true);
        gliding = true;
      } else if (to) n.group.position.copy(to);
      const b = wbox(n);
      if (!n.obj || !b || n.off) { n.tag.hidden = true; if (n.info) n.info.hidden = true; continue; }
      const s = toScreen(new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]));
      // 0.209: über dem höchsten sichtbaren Eck des Assets schweben (stetig beim Drehen, kein Springen)
      for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) s.y = Math.min(s.y, toScreen(new THREE.Vector3(x, y, b.max[2])).y);
      n.tag.hidden = (!display.labels && n.uid !== '__new') || s.x < -40 || s.y < -20 || s.x > w + 40 || s.y > h + 20;
      if (!n.tag.hidden) placeTag(n.tag, s.x, s.y, kTag);
      // 0.304: ⓘ links neben dem Kurzzeichen (rechts stehen die Options-Kurzzeichen); ohne Kurzzeichen selbst am Stiel
      if (n.info) {
        const off = display.infos === false || s.x < -40 || s.y < -20 || s.x > w + 40 || s.y > h + 20;
        n.info.hidden = off;
        if (!off) {
          const solo = n.tag.hidden;
          n.info.classList.toggle('solo', solo);
          if (solo) placeTag(n.info, s.x, s.y, kTag);
          else {
            const x = s.x - (n.tag.offsetWidth / 2 + 5) * kTag;
            n.info.style.transform = `translate3d(${x.toFixed(1)}px, ${s.y.toFixed(1)}px, 0)${kTag < 0.995 ? ` scale(${kTag.toFixed(3)})` : ''} translate(-100%, calc(-100% - 22px + ${((n.tag.offsetHeight - 22) / -2).toFixed(1)}px))`;
          }
        }
      }
    }
    placeFenceTags(w, h, kTag);
    originPlus.hidden = !opts.onOriginPlus || nodes.size > 0 || !!drag?.active;
    if (!originPlus.hidden) { const q = toScreen(new THREE.Vector3(0, 0, 0)); place(originPlus, q.x, q.y, kPlus); }
    // ⊕ und Werkzeuge am gewählten Element – Größe nach dem Zoom (0.083)
    const n = selected ? nodes.get(selected) : undefined;
    const b = n ? wbox(n) : null;
    plusLayer.querySelectorAll<HTMLElement>('[data-plus]').forEach((el) => {
      const t = plusItems[Number(el.dataset.plus)]?.t;
      if (!t) return;
      // etwas nach außen versetzt, damit sich die ⊕ eines kleinen Elements nicht überdecken
      const q = toScreen(t.show);
      const q2 = toScreen(t.show.clone().add(new THREE.Vector3(...t.wp.dir).multiplyScalar(100)));
      let dx = q2.x - q.x, dy = q2.y - q.y;
      const len = Math.hypot(dx, dy);
      if (len < 0.5) { dx = 0; dy = -1; } else { dx /= len; dy /= len; }
      place(el, q.x + dx * 38 * kPlus, q.y + dy * 38 * kPlus, kPlus);
    });
    positionInfo();
    if (b && (!tools.hidden || !dims.hidden)) {
      const corners: { x: number; y: number }[] = [];
      for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) corners.push(toScreen(new THREE.Vector3(x, y, z)));
      const minY = Math.min(...corners.map((c) => c.y)), maxY = Math.max(...corners.map((c) => c.y));
      const cx = corners.reduce((s, c) => s + c.x, 0) / corners.length;
      const tw = tools.offsetWidth, dw = dims.offsetWidth;
      // 0.209: Werkzeuge über dem schwebenden Kurzzeichen, nicht darauf
      // verkleinert: Werkzeuge wachsen von unten Mitte, Lage-Menü von oben Mitte (0.082)
      const clampX = (x: number, wd: number) => Math.min(Math.max(x, wd * kTools / 2 + 8), w - wd * kTools / 2 - 8);
      place(tools, clampX(cx, tw) - tw / 2, Math.max(70 - tools.offsetHeight * (1 - kTools), minY - tools.offsetHeight - 26 * kTools - (n && !n.tag.hidden ? (n.tag.offsetHeight + 22) * kTag : 0)), kTools);
      place(dims, clampX(cx, dw) - dw / 2, Math.min(h - 150, maxY + 22 * kTools), kTools);
    }
    if (drag?.active) {
      ghostLayer.querySelectorAll<HTMLElement>('[data-dot]').forEach((el) => {
        const t = drag!.cands[Number(el.dataset.dot)];
        if (t) { const q = toScreen(t.show); place(el, q.x, q.y, kDot); }
      });
      if (drag.snap && !snapTag.hidden) {
        const q = toScreen(drag.snap.t.show);
        place(snapTag, q.x, q.y);
      } else if (drag.bgHit && !snapTag.hidden) {
        const q = toScreen(drag.bgHit);
        place(snapTag, q.x, q.y);
      }
    }
    for (const t of axisTags) { const q = toScreen(t.at); place(t.el, q.x, q.y, kTag); }
    drawAreas(w, h);
    syncGridLabelAxes();
    meter.frame();
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  };
  loop();
  updateGrid();
  drawAxes();

  return {
    sync,
    select(uid) { setSelected(uid, true); },
    setGrid(step) { gridStep = step; },
    setDisplay(d) { display = structuredClone({ ...DEFAULT_DISPLAY, ...d }); gridLabels.visible = display.gridLabels; gridArea.visible = display.gridArea; updateSelection(); drawGhostPorts(); drawAxes(); },
    setPanels(p) { Object.assign(panels, p); updateSelection(); },
    setView(v) { setView(v); },
    lookFrom(dir) { setView('3d', false); turnTo(dir); },
    setAreas,
    fitAll,
    setActivePlus(t) { activePlus = t; drawPlus(); },
    resizing(uid) { resizeWait.add(uid); },
    setOriginActive(on) { originPlus.classList.toggle('on', on); },
    dragNew,
    attachPlace,
    ownOptions,
    freePoints(uid) { return freeOwn(uid).map((t) => ({ uid: t.uid, port: t.port })); },
    freeTargets(uid) {
      const n = nodes.get(uid);
      if (!n?.obj || !n.place) return [];
      const r = container.getBoundingClientRect();
      return targets().filter((t) => t.uid === uid).map((t) => {
        const q = toScreen(t.show);
        return { ref: { uid: t.uid, port: t.port }, port: n.ports[t.port], x: r.left + q.x, y: r.top + q.y };
      });
    },
    usedTargets(uid) {
      const n = nodes.get(uid);
      if (!n?.obj || !n.place) return [];
      const others = [...nodes.values()].filter((o) => o.uid !== uid && o.obj && o.place);
      const boxes = others.map((o) => wbox(o)!);
      const out: { ref: PortRef; port: Port; by: string }[] = [];
      n.ports.forEach((p, i) => {
        const k = portBlocker(toWorld(p, n.place!), boxes);
        if (k >= 0) out.push({ ref: { uid, port: i }, port: p, by: others[k].uid });
      });
      return out;
    },
    screenRect(uid) {
      const n = nodes.get(uid);
      const b = n?.obj ? wbox(n) : null;
      if (!b) return null;
      const r = container.getBoundingClientRect();
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) {
        const q = toScreen(new THREE.Vector3(x, y, z));
        x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
      }
      return new DOMRect(r.left + x0, r.top + y0, x1 - x0, y1 - y0);
    },
    openPoints(uid) {
      const n = nodes.get(uid);
      if (!n?.obj || !n.place) return null;
      return targets().filter((t) => t.uid === uid && shows(n.ports[t.port])).map((t) => ({ uid: t.uid, port: t.port }));
    },
    nextPoint(uid, from) {
      const n = nodes.get(uid);
      if (!n?.obj || !n.place) return null;
      const f = from ? nodes.get(from.uid) : undefined;
      const fp = f?.place ? f.ports[from!.port] : undefined;
      const want = fp ? toWorld(fp, f!.place!).dir : [0, 1, 0];
      const list = targets().filter((t) => t.uid === uid && n.ports[t.port]?.source !== 'ins' && shows(n.ports[t.port])
        && Math.abs(t.wp.dir[2]) < 0.7);
      const dot = (t: Target) => t.wp.dir[0] * want[0] + t.wp.dir[1] * want[1] + t.wp.dir[2] * want[2];
      list.sort((a, b) => dot(b) - dot(a));
      const best = list[0];
      return best && dot(best) > 0.5 ? { uid: best.uid, port: best.port } : null;
    },
    pickPlus(t) { plusPick.set(t.uid, t.port); drawPlus(); },
    preferredTarget,
    candidateTargets,
    setHint(list) { hint = list; drawPlus(); },
    previewAt,
    portOf(t) { return nodes.get(t.uid)?.ports[t.port] ?? null; },
    portTitle,
    overview,
    itemPicture,
    drawing,
    projectView: viewOf,
    exportObjects,
    vrActive: () => vrOn,
    async enterVr(onEnd, onStatus, hooks, mode) {
      if (vrOn) return;
      // Standpunkt: 4 m vor dem Punkt, auf den die Kamera gerade schaut, Blick in dieselbe Richtung
      const d = new THREE.Vector2(controls.target.x - camera.position.x, controls.target.y - camera.position.y);
      if (d.lengthSq() < 1) d.set(0, 1);
      d.normalize();
      const at = new THREE.Vector3(controls.target.x - d.x * 4000, controls.target.y - d.y * 4000, 0);
      // 0.484 (Basti): auf dem Sägeboden anfangen, nicht im Keller darunter
      hallRoot?.traverseVisible((c) => {
        if (c.name !== 'Sägeboden' || !(c as THREE.Mesh).isMesh) return;
        const b = new THREE.Box3().setFromObject(c);
        if (at.x >= b.min.x && at.x <= b.max.x && at.y >= b.min.y && at.y <= b.max.y) at.z = Math.max(at.z, b.max.z);
      });
      // 0.484: Maschinen als Hüllquader – darauf zeigen = Infotafel
      const machines: { uid: string; box: THREE.Box3 }[] = [];
      // 0.502: am PC ausgeblendete Maschinen kommen mit (in der Brille einschaltbar), gläserne werden normal
      // eingebacken und erst in der Brille gläsern geschaltet (sonst ginge „wieder normal“ nicht)
      const offNodes = [...nodes.values()].filter((n) => n.obj && n.place && n.off && n.uid !== '__new');
      const glassNodes = [...nodes.values()].filter((n) => n.obj && n.place && n.glass && n.uid !== '__new');
      for (const n of nodes.values()) {
        if (!n.obj || !n.place || (!n.off && !n.group.visible) || n.uid === '__new') continue;
        const box = new THREE.Box3().setFromObject(n.group);
        if (!box.isEmpty()) machines.push({ uid: n.uid, box });
      }
      if (drag) endDrag(true);
      vrOn = true;
      const finish = () => {
        vrOn = false;
        if (layer && !layer.parent) scene.add(layer);
        forceDraw = true;
        wake();
        onEnd?.();
      };
      try {
        await startVrWalk({
          renderer,
          roots: [world, fenceRoot, hallRoot, walkRoot, subRoot, impRoot, mirRoot, backdrop],
          // 0.502: Ebenen für den Positionsmanager in der Brille (Hintergründe = DWG-Linien)
          layers: ['', 'fence', 'hall', 'walk', 'sub', 'imp', 'mir', 'bg'],
          startHidden: offNodes.map((n) => n.uid),
          startGlass: glassNodes.map((n) => n.uid),
          prepareBake: () => {
            for (const n of offNodes) n.group.visible = true;
            for (const n of glassNodes) setGlassObj(n.obj!, false);
            return () => {
              for (const n of offNodes) n.group.visible = !!n.place && !!n.obj && !n.off;
              for (const n of glassNodes) if (n.glass && n.obj) setGlassObj(n.obj, true);
            };
          },
          start: { at, dir: d },
          machines,
          hooks,
          mode,
          // 0.485: je Maschine ein eigenes Netz (Aufschneiden); Animation läuft live mit
          owner: (obj) => { const u = obj.userData.uid as string | undefined; return u && nodes.has(u) ? u : null; },
          live: () => layer,
          clouds: cloudRoot, // 0.493
          onFrame: (dt) => frameCb?.(dt),
          onEnd: finish,
          onStatus,
        });
      } catch (e) {
        finish();
        throw e;
      }
    },
    async whenBuilt() {
      for (let i = 0; i < 120 && [...nodes.values()].some((n) => n.uid !== '__new' && n.place && !n.obj); i++) await new Promise((r) => setTimeout(r, 250));
    },
    zoomTo(box) { if (!box.isEmpty()) frameBox(box.clone(), 1500); },
    zoomToPoint(at, r = 2000) { frameBox(new THREE.Box3(new THREE.Vector3(at[0] - r, at[1] - r, at[2] - r / 2), new THREE.Vector3(at[0] + r, at[1] + r, at[2] + r)), 1500); },
    machineObjects() {
      return [...nodes.values()].filter((n) => n.obj && n.place && n.group.visible && !n.off && n.uid !== '__new').map((n) => ({ uid: n.uid, obj: n.obj as THREE.Object3D }));
    },
    itemBoxes() {
      const out = new Map<string, { min: V3; max: V3 }>();
      for (const n of nodes.values()) { if (n.off) continue; const b = wbox(n); if (b) out.set(n.uid, b); }
      return out;
    },
    flowItems() {
      const out: FlowItem[] = [];
      for (const n of nodes.values()) {
        // 0.347 (Basti): ausgeblendete Maschinen sind trotzdem verbaut – sonst reißt die Linie dort ab
        if (!n.obj || !n.place || !n.local) continue;
        const ye = n.ports.find((p) => p.source === 'ins');
        const y0 = ye?.pos[1] ?? n.local.min.y, z0 = ye?.pos[2] ?? n.local.min.z;
        out.push({ uid: n.uid, parent: n.parent, parentPort: n.parentPort, ports: n.ports, place: n.place,
          length: Math.max(100, n.local.max.y - y0), top: n.local.max.z - z0 });
      }
      return out;
    },
    setBackdrop(o) {
      if (backdrop) scene.remove(backdrop);
      backdrop = o;
      if (o) scene.add(o);
    },
    setClouds(o, pick, draw) {
      if (cloudRoot) scene.remove(cloudRoot);
      cloudRoot = o;
      cloudPick = pick ?? null;
      cloudDraw = draw ?? null;
      if (o) scene.add(o);
    },
    setClash(uids) {
      const set = new Set(uids);
      for (const n of nodes.values()) n.tag.classList.toggle('clash', set.has(n.uid));
    },
    setFence(o) {
      if (fenceRoot) scene.remove(fenceRoot);
      fenceRoot = o;
      if (o) scene.add(o);
    },
    setFenceInput(h) { fenceInput = h; },
    setWalkways(o) {
      if (walkRoot && walkRoot !== o) scene.remove(walkRoot);
      walkRoot = o;
      if (o && !o.parent) scene.add(o);
    },
    setWalkInput(h) { walkInput = h; },
    setSubs(o) {
      if (subRoot && subRoot !== o) scene.remove(subRoot);
      subRoot = o;
      if (o && !o.parent) scene.add(o);
    },
    setSubInput(h) { subInput = h; },
    setMirrors(list) {
      if (mirDrag) return;
      mirrors = list.map((m) => ({ ...m, skip: [...m.skip] }));
      rebuildMirrors();
      updateGrid();
    },
    modelSnap(cx, cy) { return meter.snapAt(cx, cy); },
    setHall(o) {
      if (hallRoot && hallRoot !== o) scene.remove(hallRoot); // Geometrie ist geteilt (ein Würfel), nichts freigeben
      hallRoot = o;
      if (o && !o.parent) scene.add(o);
    },
    setImports(o) {
      if (impRoot && impRoot !== o) scene.remove(impRoot);
      impRoot = o;
      if (o && !o.parent) scene.add(o);
    },
    screenPos(p) { const q = toScreen(p); const r = container.getBoundingClientRect(); return { x: q.x + r.left, y: q.y + r.top }; },
    backdropSnap(x, y, tol) {
      if (!bgIdx || performance.now() - bgIdx.at > 3000) bgIdx = { at: performance.now(), idx: backdropSnapIndex() };
      const q = bgIdx.idx?.near(x, y, tol);
      return q ? { x: q.x, y: q.y } : null;
    },
    setLayer(o) {
      if (layer) scene.remove(layer);
      layer = o;
      if (o) scene.add(o);
    },
    setLoopLayer(o) {
      if (loopLayer) scene.remove(loopLayer);
      loopLayer = o;
      if (o) scene.add(o);
    },
    setRouteLayer(o) {
      if (routeLayer) scene.remove(routeLayer);
      routeLayer = o;
      if (o) scene.add(o);
    },
    onFrame(cb) { frameCb = cb; },
    setLayerInput(h) { layerInput = h; },
    setMeasure(on) { meter.setActive(on); },
    setBoxMode,
    boxMode: () => boxOn,
    marked: () => [...multi],
    measuring: () => meter.active,
    rayAt(x, y) { return rayAt(x, y).ray.clone(); },
    // 0.195: beim Folgen zoomt das Mausrad zur Bildmitte (sonst zieht die Kamera den Blickpunkt ständig zurück = Springen)
    follow(p) { followAt = p ? p.clone() : null; controls.zoomToCursor = !followAt; },
    dispose() {
      meter.dispose();
      if (boxDrag) endBox(null);
      document.removeEventListener('pointerup', onRightUp, { capture: true });
      document.removeEventListener('contextmenu', onContext, { capture: true });
      stopPress(); stopHold();
      window.removeEventListener('pointermove', onRightMove, { capture: true });
      window.removeEventListener('pointerup', onPressEnd);
      window.removeEventListener('pointerup', onClickUp);
      window.removeEventListener('pointercancel', onClickCancel);
      window.removeEventListener('pointercancel', onPressEnd);
      frameCb = null;
      if (layer) scene.remove(layer);
      if (fenceRoot) scene.remove(fenceRoot);
      if (hallRoot) scene.remove(hallRoot);
      if (impRoot) scene.remove(impRoot);
      if (walkRoot) scene.remove(walkRoot);
      if (subRoot) scene.remove(subRoot);
      fenceInput = null;
      walkInput = null;
      subInput = null;
      window.removeEventListener('pointermove', onMirrorMove);
      window.removeEventListener('pointerup', onMirrorUp);
      window.removeEventListener('pointercancel', onMirrorUp);
      scene.remove(mirRoot);
      dom.removeEventListener('dblclick', onDbl, { capture: true });
      document.removeEventListener('pointerdown', onInfoDown, true);
      if (drag) endDrag(true);
      previewAt(null);
      cancelAnimationFrame(raf);
      for (const ev of WAKE_EVENTS) window.removeEventListener(ev, wake, { capture: true });
      window.removeEventListener('pointermove', wakeMove, { capture: true });
      controls.removeEventListener('change', wake);
      offInput();
      offSpaceBtn();
      ro.disconnect();
      themeWatch.disconnect();
      controls.dispose();
      cube.dispose();
      document.removeEventListener('keydown', onKey);
      for (const n of nodes.values()) if (n.obj) disposeTree(n.obj);
      renderer.dispose();
      dom.remove();
      overlay.remove();
    },
  };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.userData.shared) return;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
  });
}
