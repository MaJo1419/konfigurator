import { normalizeTag } from '@/domain/placement';
import { tagRows, TAG_NEWLINE_HINT } from '@/ui/tag-input';
import {
  doorWidths, slideWidths, fenceAssets, fenceBom, fenceLayout, fencePoints, fencePrice, fenceSegments, fenceSummary, fenceTags, fenceWidth, insertTags,
  FENCE, extendFence, joinTarget, rebaseFence, removeCorner, removeSegment, setSegLength, type Fence, type FenceAssets, type FenceInsert, type FencePt, type FenceXY,
} from '@/domain/fence';
import { formatEuro, type Asset, type Placement } from '@/domain/catalog';
import type { FenceLayer, FenceSel, InsertSpec } from '@/render3d/fence-layer';
import type { PlantScene } from '@/render3d/plant-scene';
import { esc, holdWhileEditing, toast } from '@/ui/dom';
import { bindColorPicks, colorPick } from '@/ui/color-picker';

/**
 * 0.280 Sicherheitszaun: Knopf „Zaun“ oben, Fenster mit „Zaun zeichnen“, Türen/Hydraulik zum Ziehen,
 * Liste der Zäune und Einstellungen des gewählten Zauns (Strecken, Passfeld Anfang/Ende, Tür drehen, Stückliste).
 * Die Zäune stehen auch in der Positionsliste (listHtml) und im Angebot (siehe domain/fence.ts → fenceBom).
 */
export interface FencePanel {
  sync(fences: Fence[] | undefined): void;
  attach(scene: PlantScene): void;
  /** Maschine gewählt → Zaun-Auswahl weg */
  deselect(): void;
  selected(): string | null;
  /** Zeilen für die Positionsliste (ohne Überschrift); `posOf` = Positionsnummer, `only` = nur diese Zäune */
  listHtml(posOf: (f: Fence, i: number) => string, only?: (f: Fence) => boolean): string;
  /** 0.290 (Basti): Kurzzeichen (SZ1) von Hand; leer oder das automatische = wieder automatisch */
  setTag(id: string, raw: string): void;
  /** 0.290 (Basti): Zaun in einen Bereich der Positionsliste einsortieren (null = Block „Sicherheitszaun“) */
  setArea(id: string, area: string | null): void;
  fences(): Fence[];
  /** Klick in der Positionsliste auf eine Zaun-Zeile (true = war eine) */
  onListAction(el: HTMLElement): boolean;
  /** Summe aller Zäune (€) */
  total(): number;
  dispose(): void;
}

export function createFencePanel(o: {
  button: HTMLButtonElement;
  host: HTMLElement;
  readOnly(): boolean;
  assets(): Asset[];
  /** erstes Element der Anlage (mit ihm wandert der Zaun) */
  anchor(): { uid: string; place: Placement } | null;
  grid(): number;
  /** 0.282: Oberkante Sägeboden (Z), auf der der Zaun steht */
  floorZ(): number;
  /** 0.286: Zäune im Angebot als eine Position am Schluss ohne Pos.-Nr. */
  asOne(): boolean;
  setAsOne(v: boolean): void;
  /** 0.293 (Basti): Bild fürs Angebot für die Zaun-Position (Prospekt); fehlt = 3D-Bild aller Zäune */
  save(list: Fence[], opt?: { history?: boolean }): void;
  /** Zaun gewählt → Maschinen-Auswahl weg */
  onSelectFence(id: string | null): void;
  onReadOnlyTry(): void;
}): FencePanel {
  let list: Fence[] = [];
  let scene: PlantScene | null = null;
  let layer: FenceLayer | null = null;
  let sel: FenceSel | null = null;
  let drawingOn = false;

  const pop = document.createElement('div');
  pop.className = 'bd-pop fence-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Sicherheitszaun');
  o.host.append(pop);
  // beim Zeichnen: Fenster weg (Platz im 3D), oben eine schmale Leiste mit Fertig/Abbrechen
  const bar = document.createElement('div');
  bar.className = 'fence-bar';
  bar.hidden = true;
  bar.innerHTML = `<span class="fence-bar-txt"><b>Zaun zeichnen</b> · Ecken klicken oder Länge tippen + Enter · Klick auf den ersten Punkt = schließen · Doppelklick/Enter = fertig · ⌫ = letzte Strecke neu</span>
    <button type="button" class="btn accent" data-fence-bar="done">Fertig</button><button type="button" class="btn" data-fence-bar="cancel">Abbrechen</button>`;
  o.host.append(bar);
  bar.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-fence-bar]');
    if (!b || !layer) return;
    layer.stopDraw(b.dataset.fenceBar === 'done');
  });

  const fa = (): FenceAssets => fenceAssets(o.assets());
  const anchorNow = () => o.anchor();
  /** Eckpunkte wie heute (mit dem ersten Element mitgewandert) */
  const worldOf = (f: Fence): FenceXY[] => {
    const a = anchorNow();
    return fencePoints(f, f.anchor && a && f.anchor.uid === a.uid ? a.place : undefined);
  };
  const withWorld = (f: Fence): Fence => ({ ...f, pts: worldOf(f) });
  const tags = () => fenceTags(list);
  /** 0.285: Kurzzeichen je Tür/Schiebetür/Hydraulik/Portal (SHy1 …) */
  const insTags = () => insertTags(list.map(withWorld), fa());
  const fmt = (v: number) => Math.round(v).toLocaleString('de-DE');

  function newId() { return `z${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; }

  function commit(next: Fence[], opt?: { history?: boolean }) {
    if (o.readOnly()) { o.onReadOnlyTry(); return; }
    list = next;
    o.save(next, opt);
    pushLayer();
    draw();
  }
  /** Zaun ändern: vorher auf den heutigen Stand bringen (Punkte + Anker), dann `patch` (Punkte wie heute) drauf */
  function change(id: string, patch: Partial<Fence> | ((f: Fence) => Fence)) {
    commit(list.map((f) => {
      if (f.id !== id) return f;
      const base = rebaseFence(f, f.anchor && anchorNow()?.uid !== f.anchor.uid ? null : anchorNow());
      return typeof patch === 'function' ? patch(base) : { ...base, ...patch };
    }));
  }

  function center(): FencePt | null {
    if (!scene) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of scene.itemBoxes().values()) { x0 = Math.min(x0, b.min[0]); y0 = Math.min(y0, b.min[1]); x1 = Math.max(x1, b.max[0]); y1 = Math.max(y1, b.max[1]); }
    return Number.isFinite(x0) ? [(x0 + x1) / 2, (y0 + y1) / 2] : null;
  }

  function pushLayer() {
    if (!layer) return;
    layer.update({ fences: list, world: new Map(list.map((f) => [f.id, worldOf(f)])), center: center(), sel, readOnly: o.readOnly(), grid: o.grid(), z: o.floorZ(), tags: insTags() });
  }

  function select(s: FenceSel | null) {
    const was = sel?.id ?? null;
    sel = s;
    if (s && s.id !== was) o.onSelectFence(s.id);
    if (s && pop.hidden) show(true);
    pushLayer();
    draw();
    // 0.292 (Basti): angeklickte Tür/Schiebetür/Portal – Einstellungen gleich sichtbar (Fenster dorthin rollen)
    if (s?.insert) requestAnimationFrame(() => pop.querySelector('.fence-box.sel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }

  // ---------- Fenster ----------
  const ICON_DOOR = (hinge: 'L' | 'R') => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
    ${hinge === 'L' ? '<path d="M3 20h18"/><path d="M4 20V5"/><path d="M4 5a15 15 0 0 1 15 15" stroke-dasharray="2 2.4"/>' : '<path d="M3 20h18"/><path d="M20 20V5"/><path d="M20 5A15 15 0 0 0 5 20" stroke-dasharray="2 2.4"/>'}</svg>`;
  const ICON_HYD = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="5" width="3" height="15"/><rect x="18" y="5" width="3" height="15"/><rect x="7" y="8" width="10" height="9" fill="currentColor" opacity=".35"/></svg>';

  const ICON_PORTAL = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 21V3M20 21V3"/><rect x="5" y="4" width="14" height="6" stroke-dasharray="2 1.6"/><path d="M2 21h20"/></svg>';
  /** Länge für das nächste Portal (Pfostenmitte–Pfostenmitte) */
  let portalLen = 2000;
  const ICON_SLIDE = (h: 'L' | 'R') => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 20h18M3 4h18"/><rect x="${h === 'L' ? 4 : 11}" y="6" width="9" height="12"/><path d="${h === 'L' ? 'M20 12h-4m0 0 2-2m-2 2 2 2' : 'M4 12h4m0 0-2-2m2 2-2 2'}"/></svg>`;

  function palette(): string {
    const f = fa();
    const chips = doorWidths(f).flatMap((w) => (['L', 'R'] as const).map((h) => {
      const has = f.doors.has(`${w}|${h}`);
      return `<button type="button" class="fence-chip door" data-fence-drag="door" data-w="${w}" data-h="${h}" title="${has ? '' : 'Im Katalog nicht gefunden – Preis 0 · '}Auf ein Zaunfeld ziehen. Beim Ziehen R oder Mausrad = drehen">${ICON_DOOR(h)}<span>Tür ${w} ${h === 'L' ? 'links' : 'rechts'}</span></button>`;
    }));
    chips.push(`<button type="button" class="fence-chip hyd" data-fence-drag="hyd" title="${f.hyd ? '' : 'Im Katalog nicht gefunden – Preis 0 · '}Auf ein Zaunfeld ziehen (2000 mm, Platte statt Gitter)">${ICON_HYD}<span>Hydraulik</span></button>`);
    chips.push(...slideWidths(f).flatMap((w) => (['L', 'R'] as const).map((h) => `<button type="button" class="fence-chip door" data-fence-drag="slide" data-w="${w}" data-h="${h}" title="${f.slides.has(`${w}|${h}`) || f.slides.has(h) ? '' : 'Im Katalog nicht gefunden – Preis 0 · '}Auf ein Zaunfeld ziehen. Beim Ziehen R oder Mausrad = Richtung/Seite wechseln">${ICON_SLIDE(h)}<span>Schiebetür ${w} ${h === 'L' ? 'links' : 'rechts'}</span></button>`)));
    chips.push(`<span class="fence-chip-wrap"><button type="button" class="fence-chip portal" data-fence-drag="portal" title="${f.portal ? '' : 'Im Katalog nicht gefunden – Preis 0 · '}Auf ein Zaunfeld ziehen (Gitter 600 hoch ab 1200, darunter frei)">${ICON_PORTAL}<span>Portal</span></button><label class="fence-plen" title="Länge Pfostenmitte–Pfostenmitte für das nächste Portal"><input type="number" min="${FENCE.portalMin}" max="10000" step="10" data-fence-plen value="${portalLen}" /> mm</label></span>`);
    return `<div class="fence-palette">${chips.join('')}</div>`;
  }

  function fenceRow(f: Fence, t: string): string {
    const on = sel?.id === f.id;
    return `<div class="fence-item${on ? ' on' : ''}${f.off ? ' off' : ''}">
      <button type="button" class="fence-name" data-fence-sel="${esc(f.id)}"><b class="kurz">${esc(t)}</b> <span class="muted small">${esc(fenceSummary(withWorld(f)))}</span></button>
      <button type="button" class="icon-btn pos-glass${f.glass ? ' on' : ''}" data-fence-glass="${esc(f.id)}" aria-pressed="${!!f.glass}" title="${f.glass ? 'Gläsern – antippen: wieder normal' : 'Im 3D gläsern (durchsichtig) zeigen'}">${f.glass ? '◆' : '◇'}</button>
      <button type="button" class="icon-btn" data-fence-del="${esc(f.id)}" title="Zaun löschen (Rückgängig mit Strg+Z)" aria-label="Zaun löschen">✕</button>
    </div>`;
  }

  function details(f: Fence): string {
    const wf = withWorld(f);
    const lay = fenceLayout(wf);
    const segs = fenceSegments(wf);
    const ro = o.readOnly() ? ' disabled' : '';
    const ins = sel?.insert ? (f.inserts ?? []).find((x) => x.id === sel!.insert) : undefined;
    const out: string[] = [];
    const it = insTags();
    const kz = ins && it.get(ins.id) ? `<b class="kurz">${esc(it.get(ins.id)!)}</b> · ` : '';
    if (ins) {
      if (ins.kind === 'door') {
        const ws = doorWidths(fa());
        out.push(`<div class="fence-box sel"><div class="fence-sub">${kz}Tür ${ins.width} · Anschlag ${ins.hinge === 'R' ? 'rechts' : 'links'}</div>
          <div class="fence-seg">Geht auf <span class="pill seg2"><button type="button" data-fence-swing="in" class="${ins.swing !== 'out' ? 'on' : ''}"${ro}>nach innen</button><button type="button" data-fence-swing="out" class="${ins.swing === 'out' ? 'on' : ''}"${ro}>nach außen</button></span></div>
          <div class="fence-seg">Anschlag <span class="pill seg2"><button type="button" data-fence-hinge="L" class="${ins.hinge !== 'R' ? 'on' : ''}"${ro}>links</button><button type="button" data-fence-hinge="R" class="${ins.hinge === 'R' ? 'on' : ''}"${ro}>rechts</button></span></div>
          <div class="fence-seg">Breite <span class="pill seg2">${ws.map((w) => `<button type="button" data-fence-dw="${w}" class="${ins.width === w ? 'on' : ''}"${ro}>${w}</button>`).join('')}</span></div>
          <div class="fence-actions"><button type="button" class="btn" data-fence-turn${ro}>↻ Drehen (R)</button><button type="button" class="btn" data-fence-unins${ro}>Aus dem Zaun nehmen</button></div>
          <p class="note">Anschlag wie DIN: von der Seite gesehen, zu der die Tür aufgeht. Tür im 3D anfassen und weiterziehen = verschieben, aus dem Zaun ziehen = entfernen.</p></div>`);
      } else if (ins.kind === 'slide') {
        out.push(`<div class="fence-box sel"><div class="fence-sub">${kz}Schiebetür · schiebt nach ${ins.hinge === 'R' ? 'rechts' : 'links'} · Flügel ${ins.swing === 'in' ? 'innen' : 'außen'}</div>
          <div class="fence-seg">Schiebt nach <span class="pill seg2"><button type="button" data-fence-hinge="L" class="${ins.hinge !== 'R' ? 'on' : ''}"${ro}>links</button><button type="button" data-fence-hinge="R" class="${ins.hinge === 'R' ? 'on' : ''}"${ro}>rechts</button></span><span class="muted small">von innen gesehen</span></div>
          <div class="fence-seg">Flügel <span class="pill seg2"><button type="button" data-fence-swing="in" class="${ins.swing === 'in' ? 'on' : ''}"${ro}>innen</button><button type="button" data-fence-swing="out" class="${ins.swing !== 'in' ? 'on' : ''}"${ro}>außen</button></span><span class="muted small">am Zaun</span></div>
          <div class="fence-seg">Breite <span class="pill seg2">${slideWidths(fa()).map((w) => `<button type="button" data-fence-dw="${w}" class="${ins.width === w ? 'on' : ''}"${ro}>${w}</button>`).join('')}</span></div>
          <div class="fence-actions"><button type="button" class="btn" data-fence-turn${ro}>↻ Drehen (R)</button><button type="button" class="btn" data-fence-unins${ro}>Aus dem Zaun nehmen</button></div>
          <p class="note">Der Flügel läuft vor dem Zaun (innen oder außen), der grüne Streifen am Boden zeigt den Schiebeweg. Im 3D anfassen und weiterziehen = verschieben.</p></div>`);
      } else if (ins.kind === 'portal') {
        out.push(`<div class="fence-box sel"><div class="fence-sub">${kz}Portal · Gitter 600 hoch ab 1200 mm</div>
          <div class="fence-seg">Länge <label class="fence-w"><input type="number" min="${FENCE.portalMin}" max="10000" step="10" data-fence-pw value="${Math.round(ins.width)}"${ro} /> mm</label><span class="muted small">Pfostenmitte–Pfostenmitte</span></div>
          <div class="fence-actions"><button type="button" class="btn" data-fence-unins${ro}>Aus dem Zaun nehmen</button></div>
          <p class="note">Die Felder daneben rücken nach, das Passfeld gleicht den Rest aus. Portal im 3D anfassen und weiterziehen = verschieben.</p></div>`);
      } else {
        out.push(`<div class="fence-box sel"><div class="fence-sub">${kz}Hydraulikelement · 2000 mm</div>
          <div class="fence-actions"><button type="button" class="btn" data-fence-unins${ro}>Aus dem Zaun nehmen</button></div></div>`);
      }
    }
    if (sel?.corner !== undefined && wf.pts[sel.corner]) {
      const p = wf.pts[sel.corner];
      out.push(`<div class="fence-box sel"><div class="fence-sub">Eckpunkt ${sel.corner + 1}</div>
        <div class="fence-xy"><label>X <input type="number" step="10" data-fence-cx value="${Math.round(p.x)}"${ro} /></label><label>Y <input type="number" step="10" data-fence-cy value="${Math.round(p.y)}"${ro} /></label><span class="muted small">mm</span></div>
        <div class="fence-actions"><button type="button" class="btn" data-fence-branch="corner"${ro} title="Neuen Zaun an diesem Eckpunkt ansetzen (T-Form)">⊢ Abzweig von hier</button><button type="button" class="btn" data-fence-delcorner${wf.pts.length <= 2 || o.readOnly() ? ' disabled' : ''}>Eckpunkt löschen</button></div>
        <p class="note">Eckpunkt im 3D ziehen; Doppelklick auf eine Strecke = neuer Eckpunkt.</p></div>`);
    }
    // 0.429 (Basti): einfärben – Einsatz, gewählte Felder, Strecke, ganzer Zaun (Standard-Farbtabelle, eine Farbe je Teil)
    {
      const rows: string[] = [];
      const pick = (attr: string, v: string | undefined, title: string, label: string) =>
        `<div class="fence-seg fence-colrow">${colorPick(attr, v, { title, none: 'keine eigene Farbe', disabled: o.readOnly(), cls: 'sm' })}<span>${label}</span></div>`;
      if (ins) rows.push(pick('data-fence-col="ins"', ins.color, 'Farbe dieses Teils', `${kz}diese ${ins.kind === 'door' ? 'Tür' : ins.kind === 'slide' ? 'Schiebetür' : ins.kind === 'portal' ? 'Portal' : 'Hydraulik'}`));
      const fl = (sel?.fields ?? []).map((k) => lay.fields[k]).filter((x): x is NonNullable<typeof x> => !!x && !x.insert);
      if (fl.length) {
        const cs = new Set(fl.map((x) => f.fieldColors?.[x.key] ?? ''));
        rows.push(pick('data-fence-col="fields"', cs.size === 1 ? [...cs][0] : '', 'Farbe der gewählten Felder', `${fl.length === 1 ? 'gewähltes Feld' : `${fl.length} gewählte Felder`}`));
        for (const sg of [...new Set(fl.map((x) => x.seg))]) rows.push(pick(`data-fence-col="seg" data-seg="${sg}"`, f.segColors?.[String(sg)], `Farbe Strecke ${sg + 1}`, `Strecke ${sg + 1}`));
      }
      rows.push(pick('data-fence-col="all"', f.color, 'Farbe des ganzen Zauns', `ganzer Zaun ${esc(tags().get(f.id) ?? '')}`));
      out.push(`<div class="fence-box"><div class="fence-sub">Farbe</div>${rows.join('')}
        <p class="note">Feld im 3D anklicken = Feld und seine Strecke einfärben, Strg + Klick = mehrere Felder. Feld vor Strecke vor ganzem Zaun.</p></div>`);
    }
    // 0.448 (Basti): Länge je Strecke eintippen, Strecke löschen (Mitte = Zaun teilt sich in zwei)
    const segRows = segs.map((s, i) => {
      const pass = lay.fields.filter((x) => x.seg === i && x.kind === 'pass');
      const start = f.passStart?.includes(i);
      const closing = !!f.closed && i === segs.length - 1;
      return `<div class="fence-segrow">
        <span class="fence-seghead"><b>Strecke ${i + 1}</b>
          <label class="fence-w"><input type="number" min="${FENCE.minSeg}" max="200000" step="10" data-fence-seglen="${i}" value="${Math.round(s.len)}"${closing ? ' disabled title="Schlussstrecke ergibt sich aus den anderen"' : ro} /> mm</label>
          <button type="button" class="icon-btn" data-fence-segdel="${i}" title="Strecke ${i + 1} löschen${!f.closed && i > 0 && i < segs.length - 1 ? ' – der Zaun teilt sich in zwei' : ''}" aria-label="Strecke ${i + 1} löschen"${ro}>✕</button></span>
        <span class="fence-segpass">${pass.length ? `<span class="pass">Passfeld ${pass.map((x) => fmt(x.width)).join(' + ')}</span>` : '<span class="muted small">geht auf</span>'}
        ${pass.length ? `<span class="pill seg2 small"><button type="button" data-fence-pass="${i}" data-v="start" class="${start ? 'on' : ''}"${ro}>Anfang</button><button type="button" data-fence-pass="${i}" data-v="end" class="${start ? '' : 'on'}"${ro}>Ende</button></span>` : ''}</span></div>`;
    }).join('');
    const bom = fenceBom(wf, fa(), it);
    const bomRows = bom.map((l) => `<tr><td>${l.count}×</td><td>${l.tags?.length ? `<b class="kurz">${esc(l.tags.join(', '))}</b> ` : ''}${esc(l.name)}${l.note ? ` <span class="muted small">(${esc(l.note)})</span>` : ''}</td><td class="r">${l.each ? formatEuro(l.count * l.each) : '–'}</td></tr>`).join('');
    out.push(`<div class="fence-box">
      <div class="fence-sub">${esc(tags().get(f.id) ?? '')} · ${esc(fenceSummary(wf))}</div>
      <div class="fence-seg">Standardelement <label class="fence-w"><input type="number" min="300" step="10" data-fence-width value="${fenceWidth(f)}"${ro} /> mm</label><span class="muted small">Pfostenmitte–Pfostenmitte</span></div>
      <div class="fence-actions">${f.closed ? '' : `<button type="button" class="btn" data-fence-cont="end"${ro}>✎ Weiterzeichnen</button><button type="button" class="btn ghost" data-fence-cont="start"${ro}>am Anfang</button>`}<button type="button" class="btn ghost" data-fence-branch="post"${ro} title="Neuen Zaun an einem Pfosten oder Eckpunkt mitten im Zaun ansetzen">⊢ Abzweig (T)</button></div>
      <div class="fence-seg"><label><input type="checkbox" data-fence-closed ${f.closed ? 'checked' : ''}${wf.pts.length < 3 || o.readOnly() ? ' disabled' : ''} /> geschlossen (letzter Punkt zurück zum ersten)</label></div>
      ${segRows}
      ${lay.dropped.length ? `<p class="err small">${lay.dropped.length} Einsatz (Tür/Hydraulik/Portal) passt auf ihrer Strecke nicht mehr – Strecke verlängern oder Einsatz versetzen.</p>` : ''}
      <table class="fence-bom">${bomRows}<tr class="sum"><td></td><td>Summe ${esc(tags().get(f.id) ?? '')}</td><td class="r">${formatEuro(fencePrice(bom))}</td></tr></table>
    </div>`);
    return out.join('');
  }

  function draw() {
    const anchorNote = anchorNow() ? '' : '<p class="note">Tipp: Erst die Anlage bauen – der Zaun wandert dann mit, wenn die ganze Anlage verschoben wird.</p>';
    const t = tags();
    const cur = sel ? list.find((f) => f.id === sel!.id) : null;
    // 0.452: beim Tippen / offener Auswahlliste nicht neu aufbauen – nachgeholt, sobald das Feld verlassen ist
    if (!holdWhileEditing(pop, draw)) return;
    pop.innerHTML = `
      <div class="bd-head"><strong>Sicherheitszaun</strong><span class="spacer"></span>
        <button type="button" class="icon-btn" data-fence-close aria-label="Schließen" title="Schließen">✕</button></div>
      <div class="bd-body">
        <button type="button" class="btn ${drawingOn ? 'accent' : ''} fence-draw" data-fence-draw aria-pressed="${drawingOn}"${o.readOnly() ? ' disabled' : ''}>✎ ${drawingOn ? 'Zeichnen beenden' : 'Zaun zeichnen'}</button>
        <p class="note">${drawingOn
          ? 'Punkte im 3D klicken (Ecken), rastet alle 250 mm, in 45°-Schritten, an Maschinen-Ecken und am Hintergrund ein. Länge per Tastatur: Zahl tippen (mm) + Enter = Ecke in Mausrichtung. Klick auf den ersten Punkt = schließen, Doppelklick/Enter = fertig, ⌫ = letzte Strecke wieder an der Maus (neu zeigen oder Länge tippen), Esc = fertig/abbrechen.'
          : `Den Zaun-Verlauf im 3D zeichnen: Zaunelemente (${fmt(cur ? fenceWidth(cur) : FENCE.stdWidth)} mm) werden automatisch aufgereiht, der Rest je Strecke wird ein Passfeld.`}</p>
        ${anchorNote}
        <div class="fence-sub">Ins Zaunfeld ziehen</div>
        ${palette()}
        ${list.length ? `<div class="fence-sub">Zäune</div>${list.map((f) => fenceRow(f, t.get(f.id) ?? '')).join('')}
          <div class="fence-seg"><label title="Alle Zäune zusammen als eine Position „Schutzzaun komplett“ ganz am Ende des Angebots, ohne Positionsnummer"><input type="checkbox" data-fence-asone ${o.asOne() ? 'checked' : ''}${o.readOnly() ? ' disabled' : ''} /> Im Angebot als eine Position am Schluss (ohne Pos.-Nr.)</label></div>` : ''}
        ${cur ? details(cur) : ''}
      </div>`;
    o.button.classList.toggle('on', drawingOn || !pop.hidden);
    o.button.setAttribute('aria-expanded', String(!pop.hidden));
    o.button.setAttribute('aria-pressed', String(drawingOn));
  }

  function show(on: boolean) {
    pop.hidden = !on;
    if (!on && layer?.isDrawing()) layer.stopDraw(true);
    draw();
  }
  o.button.addEventListener('click', () => show(!!pop.hidden));

  // ---------- Bedienung im Fenster ----------
  const curIns = (): { f: Fence; i: FenceInsert } | null => {
    const f = sel ? list.find((x) => x.id === sel!.id) : undefined;
    const i = f && sel?.insert ? (f.inserts ?? []).find((x) => x.id === sel!.insert) : undefined;
    return f && i ? { f, i } : null;
  };
  const setIns = (patch: Partial<FenceInsert>) => {
    const c = curIns();
    if (!c) return;
    change(c.f.id, (f) => ({ ...f, inserts: (f.inserts ?? []).map((x) => (x.id === c.i.id ? { ...x, ...patch } : x)) }));
  };
  const onClick = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    const b = t.closest<HTMLElement>('button, input[type=checkbox]');
    if (!b) return;
    if (b.matches('[data-fence-close]')) { show(false); return; }
    // 0.448 (Basti): in der Mitte weiterzeichnen = Abzweig (T) – eigener Zaun, Anschluss am Pfosten
    if (b.matches('[data-fence-branch]') && sel && layer) {
      if (o.readOnly()) { o.onReadOnlyTry(); return; }
      if (b.dataset.fenceBranch === 'corner' && sel.corner !== undefined) {
        const f = list.find((x) => x.id === sel!.id);
        const p = f ? worldOf(f)[sel.corner] : undefined;
        if (p) { layer.startDraw(p); toast('Abzweig: nächste Ecke klicken oder Länge tippen + Enter.'); }
        return;
      }
      layer.startDraw();
      toast('Abzweig: ersten Punkt auf einen Pfosten oder Eckpunkt des Zauns klicken – rastet ein.');
      return;
    }
    if (b.matches('[data-fence-cont]') && sel) { layer?.continueDraw(sel.id, b.dataset.fenceCont === 'start'); return; }
    if (b.matches('[data-fence-draw]')) {
      if (!layer) return;
      if (layer.isDrawing()) layer.stopDraw(true); else layer.startDraw();
      return;
    }
    if (b.dataset.fenceSel) { select({ id: b.dataset.fenceSel }); return; }
    if (b.dataset.fenceGlass) { const id = b.dataset.fenceGlass; change(id, (f) => { const n = { ...f }; if (f.glass) delete n.glass; else n.glass = true; return n; }); return; }
    if (b.dataset.fenceDel) { removeFence(b.dataset.fenceDel); return; }
    if (b.dataset.fenceSegdel !== undefined && sel) {
      if (o.readOnly()) { o.onReadOnlyTry(); return; }
      const id = sel.id, i = Number(b.dataset.fenceSegdel);
      const f0 = list.find((x) => x.id === id);
      if (!f0) return;
      const base = rebaseFence(f0, f0.anchor && anchorNow()?.uid !== f0.anchor.uid ? null : anchorNow());
      const parts = removeSegment(base, i, newId());
      if (!parts.length) { removeFence(id); return; }
      const at = list.findIndex((x) => x.id === id);
      const next = [...list];
      next.splice(at, 1, ...parts);
      sel = { id: parts[0].id };
      commit(next);
      toast(parts.length > 1 ? `Strecke ${i + 1} gelöscht – der Zaun ist jetzt zwei Zäune.` : f0.closed ? `Strecke ${i + 1} gelöscht – der Zaun ist jetzt offen.` : `Strecke ${i + 1} gelöscht.`, 'ok');
      return;
    }
    if (b.dataset.fenceSwing) { setIns({ swing: b.dataset.fenceSwing as 'in' | 'out' }); return; }
    if (b.dataset.fenceHinge) { setIns({ hinge: b.dataset.fenceHinge as 'L' | 'R' }); return; }
    if (b.dataset.fenceDw) { setIns({ width: Number(b.dataset.fenceDw) }); return; }
    if (b.matches('[data-fence-turn]')) { const c = curIns(); if (c) void import('@/render3d/fence-layer').then(({ nextOrientation }) => setIns(nextOrientation(c.i))); return; }
    if (b.matches('[data-fence-unins]')) { const c = curIns(); if (c) { change(c.f.id, (f) => ({ ...f, inserts: (f.inserts ?? []).filter((x) => x.id !== c.i.id) })); select({ id: c.f.id }); } return; }
    if (b.dataset.fencePass !== undefined) {
      const i = Number(b.dataset.fencePass), start = b.dataset.v === 'start';
      change(sel!.id, (f) => ({ ...f, passStart: start ? [...new Set([...(f.passStart ?? []), i])] : (f.passStart ?? []).filter((x) => x !== i) }));
      return;
    }
    if (b.matches('[data-fence-delcorner]') && sel?.corner !== undefined) {
      const k = sel.corner;
      change(sel.id, (f) => removeCorner(f, k));
      select({ id: sel.id });
      return;
    }
  };
  const onChangeEv = (e: Event) => {
    const t = e.target as HTMLInputElement;
    if (t.matches('[data-fence-plen]')) {
      const v = Math.round(Number(t.value));
      if (!(v >= FENCE.portalMin && v <= 10000)) { toast(`Portal-Länge: ${FENCE.portalMin} bis 10.000 mm`, 'err'); t.value = String(portalLen); return; }
      portalLen = v;
      t.blur();
      return;
    }
    if (t.matches('[data-fence-col]') && sel) {
      const v = t.value || '', id = sel.id, kind = t.dataset.fenceCol;
      const s0 = sel;
      change(id, (f) => {
        const n: Fence = { ...f };
        const set = (rec: Record<string, string> | undefined, keys: string[]) => { const r = { ...(rec ?? {}) }; for (const k of keys) { if (v) r[k] = v; else delete r[k]; } return Object.keys(r).length ? r : undefined; };
        if (kind === 'all') { if (v) n.color = v; else delete n.color; }
        else if (kind === 'seg') { const r = set(f.segColors, [t.dataset.seg ?? '']); if (r) n.segColors = r; else delete n.segColors; }
        else if (kind === 'fields') {
          const lay = fenceLayout(withWorld(f));
          const keys = (s0.fields ?? []).map((k) => lay.fields[k]).filter((x) => x && !x.insert).map((x) => x.key);
          const r = set(f.fieldColors, keys); if (r) n.fieldColors = r; else delete n.fieldColors;
        } else if (kind === 'ins' && s0.insert) n.inserts = (f.inserts ?? []).map((x) => { if (x.id !== s0.insert) return x; const y = { ...x }; if (v) y.color = v; else delete y.color; return y; });
        return n;
      });
      return;
    }
    if (t.matches('[data-fence-asone]')) { o.setAsOne(t.checked); toast(t.checked ? 'Zaun steht im Angebot als eine Position am Schluss (ohne Pos.-Nr.).' : 'Zaun steht im Angebot wieder je Zaun mit Pos.-Nr.', 'ok'); return; }
    if (!sel) return;
    if (t.matches('[data-fence-pw]')) {
      const v = Math.round(Number(t.value));
      if (!(v >= FENCE.portalMin && v <= 10000)) { toast(`Länge: ${FENCE.portalMin} bis 10.000 mm`, 'err'); return; }
      portalLen = v;
      t.blur();
      setIns({ width: v });
      return;
    }
    if (t.matches('[data-fence-seglen]')) {
      const i = Number(t.dataset.fenceSeglen), v = Math.round(Number(t.value));
      if (!(v >= FENCE.minSeg && v <= 200000)) { toast(`Länge: ${fmt(FENCE.minSeg)} bis 200.000 mm`, 'err'); draw(); return; }
      t.blur();
      change(sel.id, (f) => setSegLength(f, i, v));
      return;
    }
    if (t.matches('[data-fence-closed]')) { change(sel.id, (f) => { const n = { ...f }; if (t.checked) n.closed = true; else delete n.closed; return n; }); return; }
    if (t.matches('[data-fence-width]')) {
      const v = Math.round(Number(t.value));
      if (!(v >= 300 && v <= 10000)) { toast('Breite: 300 bis 10.000 mm', 'err'); return; }
      t.blur();
      change(sel.id, (f) => { const n = { ...f }; if (v === FENCE.stdWidth) delete n.width; else n.width = v; return n; });
      return;
    }
    if (t.matches('[data-fence-cx], [data-fence-cy]') && sel.corner !== undefined) {
      const k = sel.corner;
      const x = Number(pop.querySelector<HTMLInputElement>('[data-fence-cx]')?.value), y = Number(pop.querySelector<HTMLInputElement>('[data-fence-cy]')?.value);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      t.blur();
      change(sel.id, (f) => ({ ...f, pts: f.pts.map((p, i) => (i === k ? { x, y } : p)) }));
    }
  };
  const onKeyIn = (e: KeyboardEvent) => { if (e.key === 'Enter' && (e.target as HTMLElement).matches('input[type=number]')) (e.target as HTMLInputElement).blur(); };
  const onPalDown = (e: PointerEvent) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>('[data-fence-drag]');
    if (!c || e.button !== 0 || !layer) return;
    e.preventDefault();
    const k = c.dataset.fenceDrag;
    const spec: InsertSpec = k === 'hyd' ? { kind: 'hyd', width: FENCE.stdWidth } : k === 'portal' ? { kind: 'portal', width: portalLen } : k === 'slide' ? { kind: 'slide', width: Number(c.dataset.w), hinge: c.dataset.h as 'L' | 'R', swing: 'out' } : { kind: 'door', width: Number(c.dataset.w), hinge: c.dataset.h as 'L' | 'R', swing: 'in' };
    if (!list.length) { toast('Erst einen Zaun zeichnen – dann Türen hineinziehen.'); return; }
    layer.dragNew(spec, e);
  };
  pop.addEventListener('click', onClick);
  pop.addEventListener('change', onChangeEv);
  const unbindColors = bindColorPicks(pop);
  pop.addEventListener('keydown', onKeyIn);
  pop.addEventListener('pointerdown', onPalDown);

  function removeFence(id: string) {
    if (sel?.id === id) sel = null;
    commit(list.filter((f) => f.id !== id));
    toast('Zaun gelöscht – Rückgängig mit Strg+Z.');
  }

  // Entf: gewählte Tür / Ecke / ganzen Zaun weg
  const onKey = (e: KeyboardEvent) => {
    if (!sel || layer?.isDrawing()) return;
    if ((e.target as HTMLElement).closest?.('input, textarea, select, dialog, [contenteditable]')) return;
    // 0.292 (Basti): gesetzte Tür/Schiebetür nachträglich drehen – R wie beim Setzen (Anschlag/Richtung, innen/außen)
    if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const c = curIns();
      if (!c || (c.i.kind !== 'door' && c.i.kind !== 'slide')) return;
      if (o.readOnly()) { o.onReadOnlyTry(); return; }
      e.preventDefault();
      void import('@/render3d/fence-layer').then(({ nextOrientation }) => setIns(nextOrientation(c.i)));
      return;
    }
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    e.preventDefault();
    const c = curIns();
    if (c) { change(c.f.id, (f) => ({ ...f, inserts: (f.inserts ?? []).filter((x) => x.id !== c.i.id) })); select({ id: c.f.id }); return; }
    if (sel.corner !== undefined) { const k = sel.corner, id = sel.id; change(id, (f) => removeCorner(f, k)); select({ id }); return; }
    removeFence(sel.id);
  };
  document.addEventListener('keydown', onKey);

  return {
    sync(next) {
      list = next ?? [];
      if (sel && !list.some((f) => f.id === sel!.id)) sel = null;
      pushLayer();
      if (!pop.hidden) draw();
    },
    attach(s) {
      scene = s;
      void import('@/render3d/fence-layer').then(({ createFenceLayer }) => {
        if (scene !== s) return;
        layer?.dispose();
        layer = createFenceLayer({
          scene: s,
          host: o.host,
          onSelect: (x) => select(x),
          onCreate: (pts, closed) => {
            // 0.429 (Basti): an einem Ende eines anderen Zauns angesetzt → fragen, ob beide ein Zaun werden
            const j = closed ? null : joinTarget(list, worldOf, pts);
            if (j && j.add.length && confirm(`Mit ${tags().get(j.id) ?? 'dem Zaun'} verbinden? Dann wird daraus ein Zaun.\n(Abbrechen = eigener neuer Zaun)`)) {
              sel = { id: j.id };
              change(j.id, (f) => extendFence(f, j.add, j.atStart));
              o.onSelectFence(j.id);
              toast(`Zaun ${tags().get(j.id)} verlängert.`, 'ok');
              return;
            }
            const a = anchorNow();
            const f: Fence = { id: newId(), pts, ...(closed ? { closed: true } : {}), ...(a ? { anchor: { uid: a.uid, place: { ...a.place } } } : {}) };
            sel = { id: f.id };
            commit([...list, f]);
            o.onSelectFence(f.id);
            toast(`Zaun ${tags().get(f.id)} angelegt – Türen jetzt aus dem Fenster ins Feld ziehen.`, 'ok');
          },
          onChange: (id, patch) => change(id, patch),
          onExtend: (id, add, atStart, close) => {
            sel = { id };
            change(id, (f) => { const n = extendFence(f, add, atStart); return close ? { ...n, closed: true } : n; });
            o.onSelectFence(id);
            toast(close ? `Zaun ${tags().get(id)} geschlossen.` : `Zaun ${tags().get(id)} weitergezeichnet.`, 'ok');
          },
          onMoveInsert: (from, to, ins) => {
            const next = list.map((f) => {
              const isFrom = f.id === from, isTo = f.id === to;
              if (!isFrom && !isTo) return f;
              const a = anchorNow();
              let n = rebaseFence(f, f.anchor && a?.uid !== f.anchor.uid ? null : a);
              n = { ...n, inserts: (n.inserts ?? []).filter((x) => x.id !== ins.id) };
              if (isTo) n = { ...n, inserts: [...(n.inserts ?? []), ins] };
              return n;
            });
            commit(next);
          },
          onDrawState: (on) => {
            drawingOn = on;
            bar.hidden = !on;
            pop.hidden = on;
            draw();
          },
          onReadOnlyTry: () => o.onReadOnlyTry(),
        });
        s.setFence(layer.group);
        s.setFenceInput(layer.input);
        pushLayer();
      });
    },
    deselect() { if (sel) { sel = null; pushLayer(); if (!pop.hidden) draw(); } },
    selected: () => sel?.id ?? null,
    listHtml(posOf, only) {
      const idx = new Map(list.map((f, i) => [f.id, i]));
      const shown = only ? list.filter(only) : list;
      if (!shown.length) return '';
      const t = tags();
      const f0 = fa();
      return shown.map((f) => {
        const i = idx.get(f.id) ?? 0;
        const price = fencePrice(fenceBom(withWorld(f), f0));
        const own = !!f.tag?.trim();
        return `<div class="pos-row${sel?.id === f.id ? ' on' : ''}${f.off ? ' off' : ''}" data-fence-row="${esc(f.id)}">
          <input type="checkbox" class="pos-check" data-fence-show="${esc(f.id)}"${f.off ? '' : ' checked'} title="In 3D zeigen / ausblenden" aria-label="In 3D zeigen" />
          <span class="pos-grip" data-grip="fence:${esc(f.id)}" role="button" tabindex="0" title="Ziehen: in einen Bereich einsortieren (zurück: auf „Sicherheitszaun“ ziehen)" aria-label="Bereich wählen">⠿</span>
          <span class="pos-nr fence-nr">${esc(posOf(f, i))}</span>
          <textarea class="kurz pos-kurz fence-kurz${own ? ' manual' : ''}" data-fence-kurz="${esc(f.id)}" rows="${tagRows(t.get(f.id))}" maxlength="24" autocomplete="off" spellcheck="false"
            aria-label="Kurzzeichen Zaun" title="${own ? 'Kurzzeichen von Hand – leeren und Enter: wieder automatisch' : 'Kurzzeichen des Zauns (automatisch) – zum Ändern hineinklicken'} · ${TAG_NEWLINE_HINT}">${esc(t.get(f.id) ?? '')}</textarea>
          <button type="button" class="pos-main" data-fence-pick="${esc(f.id)}" title="${esc(`${fenceSummary(withWorld(f))} · ${formatEuro(price)}`)}"><span class="grow one-line">Schutzzaun <span class="muted small">${esc(fenceSummary(withWorld(f)))}</span></span></button>
          <button type="button" class="icon-btn pos-glass${f.glass ? ' on' : ''}" data-fence-glass="${esc(f.id)}" aria-pressed="${!!f.glass}" title="${f.glass ? 'Gläsern – antippen: wieder normal' : 'Im 3D gläsern (durchsichtig) zeigen'}" aria-label="Gläsern">${f.glass ? '◆' : '◇'}</button>
          <span class="icon-btn pos-lock" aria-hidden="true"></span>
          <button type="button" class="icon-btn" data-fence-del="${esc(f.id)}" aria-label="Zaun entfernen" title="Zaun entfernen">✕</button>
        </div>`;
      }).join('');
    },
    setTag(id, raw) {
      const f = list.find((x) => x.id === id);
      if (!f) return;
      const v = normalizeTag(raw); // 0.296: Leerzeichen und Zeilenumbruch wie bei Maschinen
      const auto = fenceTags(list.map((x) => (x.id === id ? { ...x, tag: undefined } : x))).get(id);
      change(id, (x) => { const n = { ...x }; if (!v || v === auto) delete n.tag; else n.tag = v; return n; });
    },
    setArea(id, area) {
      if (!list.some((x) => x.id === id)) return;
      change(id, (x) => { const n = { ...x }; if (area) n.area = area; else delete n.area; return n; });
    },
    fences: () => list,
    onListAction(el) {
      const b = el.closest<HTMLElement>('[data-fence-pick], [data-fence-glass], [data-fence-del], [data-fence-show]');
      if (!b) return false;
      if (b.dataset.fencePick) select({ id: b.dataset.fencePick });
      else if (b.dataset.fenceGlass) { const id = b.dataset.fenceGlass; change(id, (f) => { const n = { ...f }; if (f.glass) delete n.glass; else n.glass = true; return n; }); }
      else if (b.dataset.fenceDel) removeFence(b.dataset.fenceDel);
      else if (b.dataset.fenceShow) { const id = b.dataset.fenceShow, on = (b as HTMLInputElement).checked; change(id, (f) => { const n = { ...f }; if (on) delete n.off; else n.off = true; return n; }); }
      return true;
    },
    total() { const f0 = fa(); return list.reduce((s, f) => s + fencePrice(fenceBom(withWorld(f), f0)), 0); },
    dispose() {
      layer?.dispose();
      scene?.setFence(null);
      scene?.setFenceInput(null);
      document.removeEventListener('keydown', onKey);
      unbindColors();
      pop.remove();
      bar.remove();
    },
  };
}
