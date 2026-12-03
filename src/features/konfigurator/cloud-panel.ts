import * as THREE from 'three';
import { errorText } from '@/core/errors';
import { deleteCloudFile, loadCloudFile, saveCloudFile } from '@/data/cloud-storage';
import { UNIT_LABEL, UNIT_MM } from '@/domain/backdrop';
import {
  alignToY, cloudScale, cloudToWorld, pointToBasis, rotateAboutBasis, CLOUD_ACCEPT, CLOUD_CUT_Z, CLOUD_DRAW_COLOR, CLOUD_FORMATS_TEXT, MAX_CLOUDS,
  type ClashBox, type CloudClip, type CloudColorMode, type CloudUnit, type PointCloud,
} from '@/domain/cloud';
import type { CloudLayer } from '@/render3d/cloud-layer';
import type { PlantScene } from '@/render3d/plant-scene';
import { esc, toast } from '@/ui/dom';
import { bindColorPicks, colorPick } from '@/ui/color-picker';

/**
 * Punktwolken (3D-Scans von Hallen/Bestandsanlagen) als Referenz in der Anlage: Knopf oben, Fenster mit Liste.
 * Je Wolke: ein/aus, gläsern, Farben (Scan / nach Höhe / eine Farbe), Punktgröße, Lage (X/Y/Z, Drehung, Einheit),
 * Boden auf Z = 0, Punkt auf „Basis“, an Wand ausrichten (2 Punkte → parallel zur Förderrichtung Y), Schnitt-Box.
 * In der Positionsliste je Wolke eine Zeile (ein/aus, Name, gläsern, ⚙, ✕).
 */
export interface CloudPanel {
  sync(list: PointCloud[] | undefined): void;
  attach(scene: PlantScene): void;
  /** Zeilen für die Positionsliste (leer = keine Wolke) */
  listHtml(): string;
  /** Klick in der Positionsliste (true = war eine Wolken-Zeile) */
  onListAction(el: HTMLElement): boolean;
  /** Name in der Positionsliste geändert (true = war eine Wolke) */
  onListChange(el: HTMLElement): boolean;
  /** Stufe 2: Kollision neu prüfen (nach Änderungen an der Anlage; rechnet nur, wenn sich etwas geändert hat) */
  check(): void;
  dispose(): void;
}

const COLOR_MODES: [CloudColorMode, string][] = [['rgb', 'Farben aus dem Scan'], ['height', 'Nach Höhe'], ['mono', 'Eine Farbe']];

export function createCloudPanel(o: {
  button: HTMLButtonElement;
  host: HTMLElement;
  /** 3D-Bereich (für „Punkt wählen“) */
  view: HTMLElement;
  projectId: string;
  readOnly(): boolean;
  save(list: PointCloud[]): void;
  onReadOnlyTry(): void;
  /** Stufe 2: Außenmaße der Maschinen (Welt-mm) mit Kurzzeichen – für die Kollisionswarnung */
  machines(): (ClashBox & { uid: string; name?: string })[];
}): CloudPanel {
  let list: PointCloud[] = [];
  let scene: PlantScene | null = null;
  let layer: CloudLayer | null = null;
  let picking: { id: string; mode: 'basis' | 'align'; off: () => void } | null = null;
  let busy: { abort(): void } | null = null;
  /** letzter Fehler beim Einfügen – bleibt im Fenster stehen, bis man ihn wegklickt oder neu einfügt */
  let lastError: string | null = null;
  const open = new Set<string>();
  let lastRo = false;
  /** Stufe 2: Maschinen, die in Scanpunkte ragen (uid → Name, Punkte, Wolken) */
  let clashes: { uid: string; name: string; count: number; clouds: string[] }[] = [];
  let clashSig = '';
  let clashTimer = 0;
  /** weggeklickter Hinweis (gilt, bis sich die Liste der Maschinen ändert) */
  let clashHidden = '';
  let lastBoxes: (ClashBox & { uid: string })[] = [];

  const pop = document.createElement('div');
  pop.className = 'bd-pop cloud-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Punktwolken');
  o.host.append(pop);
  const banner = document.createElement('div');
  banner.className = 'cl-clash';
  banner.hidden = true;
  banner.setAttribute('role', 'status');
  o.view.append(banner);
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = CLOUD_ACCEPT;
  file.hidden = true;
  pop.append(file);

  const de = (v: number, d = 1) => v.toLocaleString('de-DE', { maximumFractionDigits: d });
  const fmtMb = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${de(b / 1e6)} MB`);
  const sizeText = (c: PointCloud) => {
    const s = cloudScale(c) / 1000;
    return `${de((c.max[0] - c.min[0]) * s)} × ${de((c.max[1] - c.min[1]) * s)} × ${de((c.max[2] - c.min[2]) * s)} m`;
  };
  const byId = (id: string) => list.find((c) => c.id === id);
  const nameOf = (c: PointCloud) => c.name || 'Punktwolke';

  /** Bereich der Wolke in der Welt (ohne Schnitt), aus den gespeicherten Grenzen */
  function worldBox(c: PointCloud): { min: [number, number, number]; max: [number, number, number] } {
    const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < 8; i++) {
      const p = cloudToWorld(c, i & 1 ? c.max[0] : c.min[0], i & 2 ? c.max[1] : c.min[1], i & 4 ? c.max[2] : c.min[2]);
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); }
    }
    return { min: min.map((v) => Math.floor(v)) as [number, number, number], max: max.map((v) => Math.ceil(v)) as [number, number, number] };
  }

  function clipHtml(c: PointCloud, dis: string): string {
    const on = !!c.clip?.on;
    const wb = worldBox(c);
    const cl = c.clip ?? { on: false, ...wb };
    const AX = ['X', 'Y', 'Z'], AC = ['x', 'y', 'z'];
    const rows = [2, 0, 1].map((k) => {
      const lo = Math.min(wb.min[k], cl.min[k]), hi = Math.max(wb.max[k], cl.max[k]);
      const stepV = Math.max(10, Math.round((hi - lo) / 400 / 10) * 10);
      return `<div class="cl-row">
        <span class="ax ${AC[k]}">${AX[k]}</span>
        <div class="cl-ranges">
          <input type="range" min="${lo}" max="${hi}" step="${stepV}" value="${cl.min[k]}" data-cl="min" data-k="${k}" ${dis} aria-label="${AX[k]} von" title="${AX[k]} von" />
          <input type="range" min="${lo}" max="${hi}" step="${stepV}" value="${cl.max[k]}" data-cl="max" data-k="${k}" ${dis} aria-label="${AX[k]} bis" title="${AX[k]} bis" />
        </div>
        <input type="number" step="any" value="${Math.round(cl.min[k])}" data-cln="min" data-k="${k}" ${dis} aria-label="${AX[k]} von (mm)" title="${AX[k]} von (mm)" />
        <input type="number" step="any" value="${Math.round(cl.max[k])}" data-cln="max" data-k="${k}" ${dis} aria-label="${AX[k]} bis (mm)" title="${AX[k]} bis (mm)" />
      </div>`;
    }).join('');
    return `<div class="cl-box">
      <label class="bd-todrw" title="Nur einen Ausschnitt der Wolke zeigen – z. B. das Dach weg (Z bis) oder nur eine Hallenhälfte"><input type="checkbox" class="bd-check" data-cl-on ${on ? 'checked' : ''} ${dis} />✂ Schnitt-Box: nur Ausschnitt zeigen</label>
      ${on ? `<div class="cl-grid">${rows}<p class="muted small bd-info">Schieberegler oder mm eintippen (Welt-Koordinaten zur „Basis“). ${dis ? '' : '<button type="button" class="btn small" data-cl-act="reset">Ganze Wolke</button> <button type="button" class="btn small" data-cl-act="roof" title="Alles über 4 m wegschneiden (Dach, Kranbahn)">Dach weg (bis 4 m)</button>'}</p></div>` : ''}
    </div>`;
  }

  /** Stufe 2: Schnitt in die Zeichnung + Kollisionswarnung */
  function stage2Html(c: PointCloud, dis: string): string {
    const mine = clashes.filter((x) => x.clouds.includes(c.id));
    const col = c.collide !== false;
    return `<div class="cl-box cl-stage2">
      <label class="bd-todrw" title="Die Wolke wird für die Zeichnung geschnitten: im Grundriss waagrecht in der Schnitthöhe, in Schnitt-Ansichten (A–A) an der Schnittebene. Es entstehen Linien (Wände, Stützen, Bestand)."><input type="checkbox" class="bd-check" data-cl-drw ${c.toDrawing ? 'checked' : ''} ${dis} />📐 In die Zeichnung übernehmen (Schnitt)</label>
      ${c.toDrawing ? `<div class="cl-cut">
        <label title="Höhe des waagrechten Schnitts für den Grundriss (Welt-Z, Hallenboden = 0)"><span class="muted">Schnitthöhe</span><input type="number" step="any" data-cl-cutz value="${c.cutZ ?? CLOUD_CUT_Z}" ${dis} /><span class="muted">mm</span></label>
        <label><span class="muted">Linienfarbe</span>${colorPick('data-cl-dcolor', c.drawColor ?? CLOUD_DRAW_COLOR, { title: 'Farbe der Scan-Linien in der Zeichnung', disabled: !!dis })}</label>
      </div>
      <p class="muted small bd-info">Grundriss: Schnitt in ${de((c.cutZ ?? CLOUD_CUT_Z) / 1000, 2)} m Höhe. In Schnitt-Ansichten (A–A) wird an der Schnittebene geschnitten. Die Schnitt-Box gilt auch hier. Ist die Zeichnung schon offen: dort „Neu berechnen“.</p>` : ''}
      <label class="bd-todrw" title="Ragen Maschinen in Scanpunkte (Wand, Stütze, Bestand), werden sie rot markiert. Boden unter der Maschine zählt nicht."><input type="checkbox" class="bd-check" data-cl-col ${col ? 'checked' : ''} ${dis} />⚠ Kollisionswarnung (Maschine ↔ Scan)</label>
      ${col ? `<p class="small bd-info ${mine.length ? 'cl-clash-txt' : 'muted'}">${!c.visible ? 'Wolke ist ausgeblendet – keine Prüfung.' : mine.length
        ? `⚠ ${mine.length === 1 ? '1 Maschine ragt' : `${mine.length} Maschinen ragen`} in Scanpunkte: ${mine.map((x) => `<b>${esc(x.name)}</b>`).join(', ')} <button type="button" class="btn small" data-cl-act="clashfit">Zeigen</button>`
        : '✓ Keine Maschine ragt in Scanpunkte.'}</p>` : ''}
    </div>`;
  }

  // ---------- Stufe 2: Kollision ----------
  function scheduleCheck() {
    clearTimeout(clashTimer);
    clashTimer = window.setTimeout(() => { void runCheck(); }, 500);
  }
  async function runCheck() {
    const s = scene, l = layer;
    if (!s || !l) return;
    const want = list.some((c) => c.collide !== false && c.visible);
    if (!want) { if (clashes.length || clashSig) { clashSig = ''; setClashes([], l); } return; }
    await s.whenBuilt();
    if (scene !== s || layer !== l) return;
    const boxes = o.machines();
    // Maschinen werden nach und nach geladen/verschoben – leise weiter nachsehen (rechnet nur bei Änderung)
    clearTimeout(clashTimer);
    clashTimer = window.setTimeout(() => { void runCheck(); }, 2000);
    const sig = JSON.stringify([boxes.map((b) => [b.uid, b.min, b.max]), list.map((c) => [c.id, c.visible, c.collide, c.x, c.y, c.z, c.rot, c.unit, c.clip, l.loaded(c.id)])]);
    if (sig === clashSig) return;
    clashSig = sig;
    lastBoxes = boxes;
    const res = l.clash(boxes);
    const names = new Map(boxes.map((b) => [b.uid, b.name || 'Maschine']));
    setClashes([...res].map(([uid, r]) => ({ uid, name: names.get(uid) ?? 'Maschine', ...r })), l);
  }
  function setClashes(next: typeof clashes, l: CloudLayer) {
    if (!next.length) l.clash([]);
    const before = clashes.map((x) => x.uid).join();
    clashes = next.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
    scene?.setClash(clashes.map((x) => x.uid));
    drawBanner();
    if (before !== clashes.map((x) => x.uid).join()) {
      const a = pop.ownerDocument.activeElement;
      if (!pop.hidden && !(a && pop.contains(a) && a.matches('input:not([type=checkbox]):not([type=range]), select'))) draw();
    }
  }
  function drawBanner() {
    const key = clashes.map((x) => x.uid).join();
    // der 3D-Bereich wird beim Aufbau der Szene neu befüllt – Hinweis dann wieder einhängen
    if (!banner.isConnected) o.view.append(banner);
    banner.hidden = !clashes.length || clashHidden === key;
    if (banner.hidden) return;
    const names = clashes.slice(0, 6).map((x) => `<b>${esc(x.name)}</b>`).join(', ') + (clashes.length > 6 ? ` und ${clashes.length - 6} weitere` : '');
    banner.innerHTML = `<span>⚠ ${clashes.length === 1 ? 'Maschine ragt' : 'Maschinen ragen'} in die Punktwolke: ${names}</span>
      <button type="button" class="btn small" data-clash="fit" title="Die betroffenen Maschinen zeigen (rote Punkte = Scan in der Maschine)">Zeigen</button>
      <button type="button" class="icon-btn" data-clash="close" aria-label="Hinweis schließen" title="Hinweis schließen (die roten Markierungen bleiben)">✕</button>`;
  }
  function fitClash() {
    if (!scene || !clashes.length) return;
    const ids = new Set(clashes.map((x) => x.uid));
    const b = new THREE.Box3();
    for (const x of lastBoxes) if (ids.has(x.uid)) { b.expandByPoint(new THREE.Vector3(...x.min)); b.expandByPoint(new THREE.Vector3(...x.max)); }
    if (!b.isEmpty()) scene.fitAll(b.expandByScalar(500));
  }
  banner.addEventListener('click', (e) => {
    const k = (e.target as HTMLElement).closest<HTMLElement>('[data-clash]')?.dataset.clash;
    if (k === 'close') { clashHidden = clashes.map((x) => x.uid).join(); drawBanner(); }
    else if (k === 'fit') fitClash();
  });

  function draw() {
    const ro = o.readOnly();
    const dis = ro ? 'disabled' : '';
    const rows = list.map((c) => {
      const isOpen = open.has(c.id);
      const mode = c.colorMode === 'rgb' && !c.hasColor ? 'height' : c.colorMode;
      return `<div class="bd-item${c.visible ? '' : ' off'}" data-cl-id="${esc(c.id)}">
        <div class="bd-row">
          <input type="checkbox" class="bd-check" data-cl-vis ${c.visible ? 'checked' : ''} ${dis} title="${c.visible ? 'Sichtbar – Haken weg: ausblenden' : 'Ausgeblendet – anhaken: zeigen'}" aria-label="Zeigen" />
          <input class="bd-name" data-cl-name value="${esc(nameOf(c))}" ${ro ? 'readonly' : ''} aria-label="Name" title="Name (umbenennbar)" />
          <button type="button" class="icon-btn pos-glass${c.glass ? ' on' : ''}" data-cl-act="glass" aria-pressed="${!!c.glass}" ${dis} title="${c.glass ? 'Gläsern – antippen: wieder normal' : 'Gläsern (durchscheinend) zeigen'}" aria-label="Gläsern">${c.glass ? '◆' : '◇'}</button>
          <button type="button" class="icon-btn" data-cl-act="fit" title="Diese Punktwolke ganz zeigen" aria-label="Zeigen">⤢</button>
          <button type="button" class="icon-btn" data-cl-act="toggle" aria-expanded="${isOpen}" title="Farben, Lage und Ausrichten" aria-label="Farben, Lage und Ausrichten">${isOpen ? '▴' : '▾'}</button>
          ${ro ? '' : '<button type="button" class="icon-btn" data-cl-act="del" title="Punktwolke entfernen" aria-label="Entfernen">🗑</button>'}
        </div>
        <div class="bd-detail" ${isOpen ? '' : 'hidden'}>
          <div class="bd-grid">
            <label class="span2"><span class="muted">Farben</span>
              <select data-cl-mode ${dis}>${COLOR_MODES.filter(([m]) => m !== 'rgb' || c.hasColor).map(([m, l]) => `<option value="${m}" ${m === mode ? 'selected' : ''}>${l}</option>`).join('')}</select>
              ${mode === 'mono' ? colorPick('data-cl-color', c.color, { title: 'Farbe der Punkte', disabled: ro }) : ''}</label>
            <label class="span2" title="Größe der Punkte auf dem Bildschirm"><span class="muted">Punktgröße</span>
              <input type="range" min="1" max="6" step="1" value="${c.size}" data-cl-size ${dis} /><span class="muted">${c.size} px</span></label>
            <label><span class="ax x">X</span><input type="number" step="any" data-cl-num="x" value="${c.x}" ${dis} /><span class="muted">mm</span></label>
            <label><span class="ax y">Y</span><input type="number" step="any" data-cl-num="y" value="${c.y}" ${dis} /><span class="muted">mm</span></label>
            <label><span class="ax z">Z</span><input type="number" step="any" data-cl-num="z" value="${c.z}" ${dis} /><span class="muted">mm</span></label>
            <label><span class="ax">⟳</span><input type="number" step="any" data-cl-num="rot" value="${c.rot}" ${dis} /><span class="muted">°</span></label>
            <label class="span2" title="In welcher Einheit die Datei gespeichert ist (E57/LAS immer Meter). Stimmt die Größe nicht, hier umstellen."><span class="muted">Einheit der Datei</span>
              <select data-cl-unit ${dis}>${(Object.keys(UNIT_MM) as CloudUnit[]).map((u) => `<option value="${u}" ${u === c.unit ? 'selected' : ''}>${UNIT_LABEL[u]}</option>`).join('')}</select></label>
          </div>
          ${ro ? '' : `<div class="bd-btns">
            <button type="button" class="btn small" data-cl-act="floor" ${c.floor === undefined ? 'disabled title="Kein Boden erkannt – Z bitte selbst eintragen"' : 'title="Den erkannten Hallenboden auf Z = 0 legen"'}>⬇ Boden auf Z = 0</button>
            <button type="button" class="btn small${picking?.id === c.id && picking.mode === 'basis' ? ' primary' : ''}" data-cl-act="basis" title="Danach im 3D auf einen Scanpunkt klicken (z. B. Hallenecke oder Stütze) – er kommt auf X/Y = 0 („Basis“), die Höhe bleibt">📍 Punkt auf Basis</button>
            <button type="button" class="btn small${picking?.id === c.id && picking.mode === 'align' ? ' primary' : ''}" data-cl-act="align" title="Zwei Punkte entlang einer Wand anklicken – die Wolke dreht sich, bis die Wand parallel zur Förderrichtung (Y) liegt. Tipp: von oben (Grundriss) geht es am genauesten.">↕ An Wand ausrichten</button>
            <button type="button" class="btn small" data-cl-act="center" title="Mitte der Wolke auf den Nullpunkt „Basis“ (X/Y)">Mitte auf Basis</button>
            <button type="button" class="btn small" data-cl-act="rot-90" title="90° nach links drehen (um den Nullpunkt „Basis“)">⟲ 90°</button>
            <button type="button" class="btn small" data-cl-act="rot+90" title="90° nach rechts drehen (um den Nullpunkt „Basis“)">⟳ 90°</button>
          </div>`}
          ${clipHtml(c, dis)}
          ${stage2Html(c, dis)}
          <p class="muted small bd-info">${c.count.toLocaleString('de-DE')} von ${c.srcCount.toLocaleString('de-DE')} Punkten · Punktabstand ${de(c.spacing / 10)} cm · ${sizeText(c)} · ${fmtMb(c.bytes)}</p>
        </div>
      </div>`;
    }).join('');
    pop.querySelector('.bd-body')?.remove();
    pop.insertAdjacentHTML('beforeend', `<div class="bd-body">
      <div class="bd-head"><strong>Punktwolken</strong><span class="spacer"></span>
        ${ro ? '' : `<button type="button" class="btn small primary" data-cl-act="add" ${list.length >= MAX_CLOUDS || busy ? 'disabled' : ''}>＋ Scan einfügen</button>`}
        <button type="button" class="icon-btn" data-cl-act="close" aria-label="Schließen" title="Schließen">✕</button></div>
      <div class="bd-progress cl-progress" data-cl-progress ${busy ? '' : 'hidden'}><span data-cl-ptext>Wird gelesen …</span><progress max="1" value="0" data-cl-pbar></progress><button type="button" class="btn small" data-cl-act="abort">Abbrechen</button></div>
      ${lastError ? `<div class="cl-error" role="alert"><span>⚠ ${esc(lastError)}</span><button type="button" class="icon-btn" data-cl-act="errclose" aria-label="Meldung schließen" title="Meldung schließen">✕</button></div>` : ''}
      ${rows || `<p class="muted small bd-empty">Noch keine Punktwolke. Mit <b>＋ Scan einfügen</b> einen 3D-Scan (${CLOUD_FORMATS_TEXT}) als Referenz in die Anlage legen – z. B. die Bestandshalle des Kunden. Datei auch einfach hierher ziehen.</p>`}
      <p class="note">Die Scan-Datei wird auf deinem Rechner gelesen und ausgedünnt (ein Punkt je ca. 2 cm, höchstens 3,5 Mio. Punkte) – nur das Ergebnis wird gespeichert (max. 15 MB). Auch Dateien mit mehreren GB gehen, das Lesen dauert dann einige Minuten. Punktwolken sind nicht anklickbar, beim 📏 Messen rasten Scanpunkte ein. Nicht im Angebot.</p>
    </div>`);
    o.button.classList.toggle('on', list.some((c) => c.visible));
    o.button.setAttribute('aria-expanded', String(!pop.hidden));
  }

  function setList(next: PointCloud[]) {
    list = next;
    o.save(next);
    layer?.sync(list, loadCloudFile);
    draw();
    scheduleCheck();
  }
  const patch = (id: string, p: Partial<PointCloud>) => setList(list.map((c) => (c.id === id ? movedClip(c, { ...c, ...p }) : c)));
  /**
   * Schnitt-Box liegt in Welt-Koordinaten. Wird die Wolke verschoben, wandert sie mit; wird sie gedreht oder die
   * Einheit geändert, gilt X/Y wieder für die ganze Wolke (Höhe bleibt).
   */
  function movedClip(a: PointCloud, b: PointCloud): PointCloud {
    if (!a.clip || b.clip !== a.clip) return b;
    const dz = b.z - a.z;
    const turned = b.rot !== a.rot || b.unit !== a.unit;
    if (!turned && b.x === a.x && b.y === a.y && !dz) return b;
    const cl = structuredClone(a.clip);
    cl.min[2] += dz; cl.max[2] += dz;
    if (turned) {
      const wb = worldBox(b);
      cl.min[0] = wb.min[0]; cl.max[0] = wb.max[0]; cl.min[1] = wb.min[1]; cl.max[1] = wb.max[1];
    } else {
      cl.min[0] += b.x - a.x; cl.max[0] += b.x - a.x; cl.min[1] += b.y - a.y; cl.max[1] += b.y - a.y;
    }
    return { ...b, clip: cl };
  }
  /** nur anzeigen (Schieberegler ziehen), nicht speichern */
  const preview = (id: string, p: Partial<PointCloud>) => layer?.sync(list.map((c) => (c.id === id ? { ...c, ...p } : c)), loadCloudFile);

  function show(on: boolean) {
    pop.hidden = !on;
    if (!on) stopPick();
    draw();
  }
  o.button.addEventListener('click', () => show(pop.hidden));

  // ---------- Einfügen ----------
  function fail(f: File, e: unknown) {
    busy = null;
    lastError = `${f.name}: ${errorText(e)}`;
    draw();
    toast(lastError, 'err');
  }
  async function addFile(f: File) {
    if (busy) { toast('Es wird schon eine Datei gelesen – bitte warten oder abbrechen.', 'err'); return; }
    if (list.length >= MAX_CLOUDS) { toast(`Höchstens ${MAX_CLOUDS} Punktwolken je Anlage.`, 'err'); return; }
    lastError = null;
    // sofort zeigen, dass etwas passiert (der Leser wird erst jetzt nachgeladen)
    let stopped = false;
    busy = { abort: () => { stopped = true; } };
    draw();
    const say = (text: string, frac: number) => {
      const t = pop.querySelector<HTMLElement>('[data-cl-ptext]'), b = pop.querySelector<HTMLProgressElement>('[data-cl-pbar]');
      if (t) t.textContent = `${f.name}: ${text}`;
      if (b) b.value = frac;
    };
    say(`wird vorbereitet (${fmtMb(f.size)}) …`, 0);
    let mod: typeof import('@/render3d/cloud-import');
    try {
      mod = await import('@/render3d/cloud-import');
    } catch (e) {
      fail(f, new Error(`Der Leser konnte nicht geladen werden (${errorText(e)}). Bitte die Seite mit Strg + Umschalt + R neu laden.`));
      return;
    }
    if (stopped) { busy = null; draw(); return; }
    if (!mod.cloudKind(f.name)) { fail(f, new Error(`erlaubt sind ${CLOUD_FORMATS_TEXT}.`)); return; }
    let job: ReturnType<typeof mod.importCloudFile>;
    try {
      job = mod.importCloudFile(f, say);
    } catch (e) { fail(f, e); return; }
    busy = job;
    try {
      const res = await job.done;
      const t = pop.querySelector<HTMLElement>('[data-cl-ptext]');
      if (t) t.textContent = `${f.name}: wird gespeichert (${fmtMb(res.gz.byteLength)}) …`;
      const { fileId, bytes } = await saveCloudFile(o.projectId, res.gz, res.raw.byteLength, res.raw);
      const base: PointCloud = {
        id: `pc${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
        name: f.name.replace(/\.[^.]+$/, ''), fileId, visible: true, glass: false,
        colorMode: res.hasColor ? 'rgb' : 'height', color: '#64748b', hasColor: res.hasColor, size: 2,
        x: 0, y: 0, z: 0, rot: 0, unitRead: res.unit, unit: res.unit,
        base: res.base, min: res.min, max: res.max, floor: res.floor,
        count: res.count, srcCount: res.srcCount, spacing: res.spacing, bytes, createdAt: Date.now(),
      };
      // Mitte auf „Basis“, Boden auf Z = 0
      const c: PointCloud = { ...base, ...pointToBasis(base, (base.min[0] + base.max[0]) / 2, (base.min[1] + base.max[1]) / 2), z: -Math.round(res.floor ?? res.min[2]) };
      open.add(c.id);
      busy = null;
      setList([...list, c]);
      toast(`„${f.name}“ eingefügt: ${res.count.toLocaleString('de-DE')} Punkte (von ${res.srcCount.toLocaleString('de-DE')})${res.floor !== undefined ? ', Boden liegt auf Z = 0' : ''}. Jetzt mit 📍 und ↕ ausrichten.`, 'ok');
      setTimeout(() => fitTo(c.id), 80);
    } catch (e) {
      if (errorText(e) === 'Abgebrochen.') { busy = null; draw(); return; }
      fail(f, e);
    }
  }
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    file.value = '';
    if (f) void addFile(f);
  });
  pop.addEventListener('dragover', (e) => { if (!o.readOnly()) { e.preventDefault(); pop.classList.add('drop'); } });
  pop.addEventListener('dragleave', () => pop.classList.remove('drop'));
  pop.addEventListener('drop', (e) => {
    pop.classList.remove('drop');
    if (o.readOnly()) return;
    e.preventDefault();
    const f = [...(e.dataTransfer?.files ?? [])][0];
    if (f) void addFile(f);
  });

  function fitTo(id: string) {
    if (!scene || !layer) return;
    const box = layer.box(id);
    if (box.isEmpty()) { setTimeout(() => { if (byId(id) && layer && !layer.box(id).isEmpty()) scene?.fitAll(layer.box(id)); }, 700); return; }
    scene.fitAll(box);
  }

  // ---------- Punkte anklicken ----------
  function stopPick() {
    picking?.off();
    picking = null;
    o.view.classList.remove('bd-picking');
  }
  function startPick(id: string, mode: 'basis' | 'align') {
    stopPick();
    const c = byId(id);
    if (!scene || !layer || !c) return;
    if (!c.visible) patch(id, { visible: true });
    let first: [number, number, number] | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || !scene || !layer) return;
      e.preventDefault();
      e.stopPropagation();
      const r = scene.rayAt(e.clientX, e.clientY), r2 = scene.rayAt(e.clientX + 8, e.clientY);
      // Fang-Weite: 8 Pixel (Ortho-Kamera: Abstand der Strahlen)
      const tol = Math.max(5, r.origin.distanceTo(r2.origin));
      const hit = layer.pick(r, tol, id);
      if (!hit) { toast('Dort ist kein Scanpunkt – bitte direkt auf Punkte der Wolke klicken (Esc = abbrechen).', 'err'); return; }
      const cc = byId(id);
      if (!cc) { stopPick(); return; }
      if (mode === 'basis') {
        patch(id, pointToBasis(cc, hit.local[0], hit.local[1]));
        stopPick();
        draw();
        toast('Der Punkt liegt jetzt auf X/Y = 0 („Basis“). Die Höhe bleibt.', 'ok');
        return;
      }
      if (!first) { first = hit.local; toast('1. Punkt gesetzt. Jetzt einen 2. Punkt weiter entlang derselben Wand anklicken.'); return; }
      const al = alignToY(cc, [first[0], first[1]], [hit.local[0], hit.local[1]]);
      stopPick();
      if (!al) { draw(); toast('Die beiden Punkte liegen zu dicht beieinander.', 'err'); return; }
      patch(id, al);
      toast(`Ausgerichtet: die Wand liegt jetzt parallel zu Y (Drehung ${de(al.rot, 2)}°).`, 'ok');
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { stopPick(); draw(); } };
    o.view.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    o.view.classList.add('bd-picking');
    picking = { id, mode, off: () => { o.view.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey); } };
    toast(mode === 'basis'
      ? 'Jetzt im 3D auf einen Scanpunkt klicken (z. B. Hallenecke) – er kommt auf X/Y = 0. Esc = abbrechen.'
      : 'An Wand ausrichten: 1. Punkt an einer Wand anklicken (am besten von oben). Esc = abbrechen.');
  }

  function guard(): boolean {
    if (o.readOnly()) { o.onReadOnlyTry(); draw(); return false; }
    return true;
  }
  function remove(id: string) {
    const c = byId(id);
    if (!c || !guard()) return;
    if (!confirm(`Punktwolke „${nameOf(c)}“ entfernen?`)) return;
    if (picking?.id === id) stopPick();
    setList(list.filter((x) => x.id !== id));
    void deleteCloudFile(c.fileId).catch(() => {});
  }

  // ---------- Bedienung ----------
  pop.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const act = t.closest<HTMLElement>('[data-cl-act]')?.dataset.clAct;
    const id = t.closest<HTMLElement>('[data-cl-id]')?.dataset.clId;
    if (!act) return;
    if (act === 'close') { show(false); return; }
    if (act === 'add') { file.click(); return; }
    if (act === 'abort') { busy?.abort(); busy = null; draw(); return; }
    if (act === 'errclose') { lastError = null; draw(); return; }
    if (act === 'clashfit') { fitClash(); return; }
    if (!id) return;
    const c = byId(id);
    if (!c) return;
    if (act === 'toggle') { if (open.has(id)) open.delete(id); else open.add(id); draw(); return; }
    if (act === 'fit') { fitTo(id); return; }
    if (!guard()) return;
    if (act === 'del') { remove(id); return; }
    if (act === 'glass') { patch(id, { glass: !c.glass }); return; }
    if (act === 'basis' || act === 'align') {
      if (picking?.id === id && picking.mode === act) { stopPick(); draw(); } else { startPick(id, act); draw(); }
      return;
    }
    if (act === 'floor' && c.floor !== undefined) { patch(id, { z: -Math.round(c.floor * cloudScale(c)) }); toast('Der erkannte Boden liegt jetzt auf Z = 0.', 'ok'); return; }
    if (act === 'center') { patch(id, pointToBasis(c, (c.min[0] + c.max[0]) / 2, (c.min[1] + c.max[1]) / 2)); return; }
    if (act === 'rot-90' || act === 'rot+90') { patch(id, rotateAboutBasis(c, act === 'rot-90' ? 90 : -90)); return; }
    if (act === 'reset') { patch(id, { clip: { on: true, ...worldBox(c) } }); return; }
    if (act === 'roof') { const wb = worldBox(c); patch(id, { clip: { on: true, min: wb.min, max: [wb.max[0], wb.max[1], Math.min(wb.max[2], 4000)] } }); return; }
  });
  bindColorPicks(pop);

  const readClip = (c: PointCloud, item: HTMLElement): CloudClip => {
    const cl: CloudClip = structuredClone(c.clip ?? { on: true, ...worldBox(c) });
    item.querySelectorAll<HTMLInputElement>('[data-cl]').forEach((r) => {
      const k = Number(r.dataset.k), v = Number(r.value);
      if (Number.isFinite(v)) (r.dataset.cl === 'min' ? cl.min : cl.max)[k] = v;
    });
    for (let k = 0; k < 3; k++) if (cl.min[k] > cl.max[k]) [cl.min[k], cl.max[k]] = [cl.max[k], cl.min[k]];
    return cl;
  };

  pop.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    const item = t.closest<HTMLElement>('[data-cl-id]');
    const c = item ? byId(item.dataset.clId!) : undefined;
    if (!c || !item) return;
    if (t.matches('[data-cl]')) {
      // Schieberegler: gleich zeigen, Zahl daneben mitführen
      const cl = readClip(c, item);
      const k = t.dataset.k!, side = t.dataset.cl!;
      const num = item.querySelector<HTMLInputElement>(`[data-cln="${side}"][data-k="${k}"]`);
      if (num) num.value = String(Math.round(Number(t.value)));
      preview(c.id, { clip: cl });
    } else if (t.matches('[data-cl-size]')) {
      preview(c.id, { size: Number(t.value) });
      const lab = t.nextElementSibling;
      if (lab) lab.textContent = `${t.value} px`;
    }
  });

  pop.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    const item = t.closest<HTMLElement>('[data-cl-id]');
    const id = item?.dataset.clId;
    const c = id ? byId(id) : undefined;
    if (!c || !id || !item) return;
    if (!guard()) return;
    if (t.matches('[data-cl-vis]')) patch(id, { visible: t.checked });
    else if (t.matches('[data-cl-name]')) patch(id, { name: t.value.trim() || c.name });
    else if (t.matches('[data-cl-mode]')) patch(id, { colorMode: t.value as CloudColorMode });
    else if (t.matches('[data-cl-color]')) { if (t.value) patch(id, { color: t.value }); }
    else if (t.matches('[data-cl-size]')) patch(id, { size: Number(t.value) || 2 });
    else if (t.matches('[data-cl-unit]')) patch(id, { unit: t.value as CloudUnit });
    else if (t.matches('[data-cl-drw]')) patch(id, { toDrawing: t.checked || undefined });
    else if (t.matches('[data-cl-col]')) patch(id, { collide: t.checked ? undefined : false });
    else if (t.matches('[data-cl-cutz]')) { const v = Number(t.value.replace(',', '.')); if (Number.isFinite(v)) patch(id, { cutZ: Math.round(v) }); }
    else if (t.matches('[data-cl-dcolor]')) { if (t.value) patch(id, { drawColor: t.value }); }
    else if (t.matches('[data-cl-on]')) patch(id, { clip: { ...(c.clip ?? { ...worldBox(c) }), on: t.checked } });
    else if (t.matches('[data-cl]')) patch(id, { clip: readClip(c, item) });
    else if (t.matches('[data-cln]')) {
      const cl = readClip(c, item);
      const v = Number(t.value.replace(',', '.'));
      if (Number.isFinite(v)) (t.dataset.cln === 'min' ? cl.min : cl.max)[Number(t.dataset.k)] = v;
      for (let k = 0; k < 3; k++) if (cl.min[k] > cl.max[k]) [cl.min[k], cl.max[k]] = [cl.max[k], cl.min[k]];
      patch(id, { clip: cl });
    } else if (t.matches('[data-cl-num]')) {
      const k = t.dataset.clNum as 'x' | 'y' | 'z' | 'rot';
      const v = Number(t.value.replace(',', '.'));
      if (Number.isFinite(v)) patch(id, { [k]: v });
    }
  });
  pop.addEventListener('keydown', (e) => {
    const t = e.target as HTMLInputElement;
    if (e.key === 'Enter' && t.matches('[data-cl-num], [data-cln], [data-cl-name], [data-cl-cutz]')) { e.preventDefault(); t.blur(); }
  });

  draw();
  const api: CloudPanel = {
    sync(next) {
      const ro = o.readOnly();
      if (ro === lastRo && ((next ?? []) === list || (!next && !list.length))) return;
      lastRo = ro;
      list = next ?? [];
      layer?.sync(list, loadCloudFile);
      scheduleCheck();
      const a = pop.ownerDocument.activeElement;
      if (!(a && pop.contains(a) && a.matches('input:not([type=checkbox]):not([type=range]), select'))) draw();
    },
    attach(s) {
      scene = s;
      void import('@/render3d/cloud-layer').then(({ createCloudLayer }) => {
        if (scene !== s) return;
        layer?.dispose();
        const l = createCloudLayer(() => { clashSig = ''; scheduleCheck(); });
        layer = l;
        s.setClouds(l.group, (ray, tol) => l.pick(ray, tol)?.world ?? null, { cut: (spec) => l.cut(spec), pending: () => l.pending() });
        l.sync(list, loadCloudFile);
        scheduleCheck();
      });
    },
    listHtml() {
      if (!list.length) return '';
      const ro = o.readOnly() ? ' disabled' : '';
      const rows = list.map((c) => {
        const name = nameOf(c);
        return `<div class="pos-row${c.visible ? '' : ' off'}" data-cl-row="${esc(c.id)}">
          <input type="checkbox" class="pos-check" data-cl-list="show" data-cl-lid="${esc(c.id)}"${c.visible ? ' checked' : ''}${ro} title="${esc(name)} im 3D zeigen / ausblenden" aria-label="${esc(name)} im 3D zeigen" />
          <span class="pos-grip" aria-hidden="true"></span>
          <span class="pos-nr"></span>
          <span class="hall-kurz cloud-kurz" aria-hidden="true"></span>
          <input class="pos-hall-name" data-cl-listname="${esc(c.id)}" value="${esc(name)}" maxlength="60" autocomplete="off" spellcheck="false"${ro} title="Name der Punktwolke – hineinklicken und ändern, Enter übernimmt · ${esc(`${c.count.toLocaleString('de-DE')} Punkte · ${sizeText(c)}`)}" aria-label="Name der Punktwolke" />
          <button type="button" class="icon-btn pos-glass${c.glass ? ' on' : ''}" data-cl-list="glass" data-cl-lid="${esc(c.id)}" aria-pressed="${!!c.glass}"${ro} title="${c.glass ? 'Gläsern – antippen: wieder normal' : 'Im 3D gläsern (durchscheinend) zeigen'}" aria-label="${esc(name)} gläsern">${c.glass ? '◆' : '◇'}</button>
          <button type="button" class="icon-btn" data-cl-list="open" data-cl-lid="${esc(c.id)}" title="${esc(name)} einstellen (Farben, Lage, Ausrichten, Schnitt-Box)" aria-label="${esc(name)} einstellen">⚙</button>
          <button type="button" class="icon-btn" data-cl-list="del" data-cl-lid="${esc(c.id)}"${ro} title="${esc(name)} entfernen" aria-label="${esc(name)} entfernen">✕</button>
        </div>`;
      }).join('');
      return `<div class="area-head hall-head" data-area-head="cloud" style="--c:#0ea5e9"><span class="area-name">${list.length > 1 ? 'Punktwolken' : 'Punktwolke'}</span><span class="spacer"></span></div>${rows}`;
    },
    onListAction(el) {
      const b = el.closest<HTMLElement>('[data-cl-list]');
      if (!b) return false;
      const c = byId(b.dataset.clLid ?? '');
      if (!c) return true;
      const k = b.dataset.clList;
      if (k === 'open') { open.add(c.id); show(true); pop.querySelector(`[data-cl-id="${CSS.escape(c.id)}"]`)?.scrollIntoView({ block: 'nearest' }); }
      else if (k === 'glass') { if (guard()) patch(c.id, { glass: !c.glass }); }
      else if (k === 'show') { if (guard()) patch(c.id, { visible: (b as HTMLInputElement).checked }); }
      else if (k === 'del') remove(c.id);
      return true;
    },
    onListChange(el) {
      const inp = el.closest<HTMLInputElement>('[data-cl-listname]');
      if (!inp) return false;
      const c = byId(inp.dataset.clListname!);
      if (c && guard()) patch(c.id, { name: inp.value.trim() || c.name });
      return true;
    },
    check() { if (list.length) scheduleCheck(); },
    dispose() {
      clearTimeout(clashTimer);
      banner.remove();
      scene?.setClash([]);
      stopPick();
      busy?.abort();
      layer?.dispose();
      scene?.setClouds(null);
      pop.remove();
    },
  };
  return api;
}
