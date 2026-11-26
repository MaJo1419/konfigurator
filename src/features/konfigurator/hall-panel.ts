import { cleanHall, hallClearWidth, hallLayout, hallLength, hallName, HALL, HALL_DEFAULT, type Hall } from '@/domain/hall';
import type { PlantScene } from '@/render3d/plant-scene';
import { buildHallObject } from '@/render3d/hall-object';
import * as THREE from 'three';
import { esc } from '@/ui/dom';

/**
 * 0.309 (Basti): Knopf „Halle“ oben neben dem Sicherheitszaun. Fenster mit Stützenraster (Anzahl + lichtes Maß),
 * Breite links/rechts ab Linienmitte, Gesamthöhe, Versatz X/Y – die Halle baut sich bei jeder Eingabe sofort neu.
 * Sägeboden (Oberkante, Höhe) kommt aus den Verkaufs-Infos. Haken: im 3D / in der Zeichnung anzeigen, gläsern.
 * 0.311 (Basti): mehrere Hallen je Anlage – oben im Fenster die Liste, darunter die Werte der gewählten Halle.
 */
export interface HallPanel {
  /** Anlage/Verkaufs-Infos/erstes Element geändert → Hallen neu bauen, Fenster neu */
  sync(): void;
  attach(scene: PlantScene): void;
  /** 0.310 (Basti): Zeilen für die Positionsliste (leer = keine Halle) */
  listHtml(): string;
  /** Klick in der Positionsliste auf eine Hallen-Zeile (true = war eine) */
  onListAction(el: HTMLElement): boolean;
  dispose(): void;
}

export function createHallPanel(o: {
  button: HTMLButtonElement;
  host: HTMLElement;
  readOnly(): boolean;
  halls(): Hall[];
  /** Nullpunkt des ersten Elements (X = Linienmitte, Y = Beginn); null = noch keine Maschine (dann 0/0) */
  origin(): { x: number; y: number } | null;
  /** Oberkante Sägeboden und Höhe (Dicke) Sägeboden aus den Verkaufs-Infos */
  floor(): { top: number; t: number };
  save(list: Hall[]): void;
  onReadOnlyTry(): void;
}): HallPanel {
  let scene: PlantScene | null = null;
  let builtKey = '';
  /** gewählte Halle im Fenster */
  let selId: string | null = null;

  const pop = document.createElement('div');
  pop.className = 'bd-pop hall-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Halle');
  o.host.append(pop);

  const fmt = (v: number) => Math.round(v).toLocaleString('de-DE');
  const cur = (): Hall | undefined => {
    const list = o.halls();
    return list.find((h) => h.id === selId) ?? list[0];
  };

  function pushScene() {
    if (!scene) return;
    const list = o.halls();
    if (!list.length) { if (builtKey) { scene.setHall(null); builtKey = ''; } return; }
    const org = o.origin() ?? { x: 0, y: 0 };
    const fl = o.floor();
    const key = JSON.stringify([list, org.x, org.y, fl.top, fl.t]);
    if (key === builtKey) return;
    builtKey = key;
    const root = new THREE.Group();
    root.name = 'halls';
    for (const h of list) {
      const obj = buildHallObject(hallLayout(h, org, fl.top, fl.t), !!h.glass, `hall:${h.id}`);
      obj.visible = !h.hide3d;
      obj.userData.inDrawing = !h.hideDrawing;
      root.add(obj);
    }
    scene.setHall(root);
  }

  const newId = () => `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

  function guard(): boolean {
    if (o.readOnly()) { o.onReadOnlyTry(); draw(); return false; }
    return true;
  }
  /** Halle `id` ändern (null = löschen) */
  function change(id: string, patch: Partial<Hall> | null) {
    if (!guard()) return;
    const list = o.halls();
    o.save(patch === null ? list.filter((h) => h.id !== id) : list.map((h) => (h.id === id ? cleanHall({ ...h, ...patch, id }) : h)));
  }
  /** neue Halle: wie die gewählte, gleich dahinter (in Förderrichtung); die erste mit Standardwerten */
  function add() {
    if (!guard()) return;
    const list = o.halls();
    const base = cur();
    const id = newId();
    const next = base
      ? cleanHall({ ...base, id, offsetY: (base.offsetY ?? 0) + hallLength(base), hide3d: false, hideDrawing: false })
      : cleanHall({ ...HALL_DEFAULT, id });
    selId = id;
    o.save([...list, next]);
  }

  const numIn = (k: keyof Hall, v: number, label: string, unit = 'mm', min = 0, title = '') =>
    `<label${title ? ` title="${esc(title)}"` : ''}>${label} <input type="number" step="${k === 'posts' ? 1 : 10}" min="${min}" data-hall-num="${k}" value="${Math.round(v)}"${o.readOnly() ? ' disabled' : ''} />${unit ? `<span class="muted small">${unit}</span>` : ''}</label>`;
  const summary = (h: Hall) => `${fmt(hallLength(h))} × ${fmt(h.left + h.right)} mm`;

  function draw() {
    const active = document.activeElement;
    if (active && pop.contains(active) && active.matches('input[type=number]')) return; // beim Tippen nicht neu aufbauen
    const list = o.halls();
    const h = cur();
    const fl = o.floor();
    const ro = o.readOnly() ? ' disabled' : '';
    const tabs = list.length
      ? `<div class="hall-tabs">${list.map((x) => `<button type="button" class="hall-tab${x.id === h?.id ? ' on' : ''}" data-hall-pick="${esc(x.id)}" aria-pressed="${x.id === h?.id}" title="${esc(summary(x))}">${esc(hallName(list, x.id))}<span class="muted small">${esc(summary(x))}</span></button>`).join('')}
          <button type="button" class="btn small" data-hall-add${ro} title="Weitere Halle – übernimmt die Maße der gewählten und steht gleich dahinter">＋ Halle</button></div>`
      : '';
    const body = !h
      ? `<p class="bd-empty muted">Noch keine Halle. Eine Halle besteht aus zwei Stützenreihen (${HALL.postX} × ${HALL.postY} mm) links und rechts der Linie und dem Sägeboden dazwischen – ohne Dach. Mehrere Hallen sind möglich.</p>
        <button type="button" class="btn accent hall-add" data-hall-add${ro}>＋ Halle anlegen</button>`
      : `${tabs}
        <div class="fence-sub">Stützenraster (Förderrichtung Y)</div>
        <div class="bd-grid">
          ${numIn('posts', h.posts, 'Stützen je Reihe', '', HALL.minPosts)}
          ${numIn('clear', h.clear, 'Lichtes Maß', 'mm', 0, 'Abstand zwischen zwei Stützen, Innenkante bis Innenkante')}
        </div>
        <p class="note">Hallenlänge <b>${fmt(hallLength(h))} mm</b> = ${h.posts} × ${HALL.postY} + ${h.posts - 1} × ${fmt(h.clear)}</p>
        <div class="fence-sub">Breite ab Linienmitte (X)</div>
        <div class="bd-grid">
          ${numIn('left', h.left, 'Links', 'mm', HALL.postX, 'Linienmitte bis Außenkante Stütze links')}
          ${numIn('right', h.right, 'Rechts', 'mm', HALL.postX, 'Linienmitte bis Außenkante Stütze rechts')}
        </div>
        <p class="note">Gesamtbreite <b>${fmt(h.left + h.right)} mm</b> · lichtes Maß quer ${fmt(hallClearWidth(h))} mm (zwischen den Stützen)</p>
        <div class="fence-sub">Höhe und Lage</div>
        <div class="bd-grid">
          ${numIn('height', h.height, 'Gesamthöhe', 'mm', 1, 'Stützen vom Hallenboden (Z 0) bis hier')}
        </div>
        <div class="bd-grid">
          ${numIn('offsetX', h.offsetX ?? 0, 'Versatz X', 'mm', -1e7, 'Halle quer verschieben ab Linienmitte (+ = nach rechts, Blick in Förderrichtung)')}
          ${numIn('offsetY', h.offsetY ?? 0, 'Versatz Y', 'mm', -1e7, 'Beginn der Halle ab Nullpunkt des ersten Elements in Förderrichtung (+ = nach vorne)')}
        </div>
        <p class="note">Stützen ${HALL.postX} × ${HALL.postY} mm vom Hallenboden bis zur Gesamthöhe. ${fl.top > 0
          ? `Sägeboden ${fmt(fl.t)} mm stark, Oberkante ${fmt(fl.top)} mm (aus den Verkaufs-Infos).`
          : '<b>Sägeboden fehlt:</b> in den Verkaufs-Infos „Oberkante Sägeboden“ eintragen.'} Die Hallen wandern mit dem ersten Element.</p>
        <div class="fence-sub">Anzeigen</div>
        <label class="hall-check"><input type="checkbox" data-hall-show="hide3d" ${h.hide3d ? '' : 'checked'}${ro} /> Im 3D</label>
        <label class="hall-check"><input type="checkbox" data-hall-show="hideDrawing" ${h.hideDrawing ? '' : 'checked'}${ro} /> In der Zeichnung</label>
        <label class="hall-check"><input type="checkbox" data-hall-glassbox ${h.glass ? 'checked' : ''}${ro} /> Gläsern (durchsichtig)</label>
        <div class="bd-btns"><button type="button" class="btn ghost small" data-hall-del${ro}>${esc(hallName(list, h.id))} löschen</button></div>`;
    pop.innerHTML = `<div class="bd-head"><strong>Halle</strong><span class="spacer"></span>
        <button type="button" class="icon-btn" data-hall-close aria-label="Schließen" title="Schließen">✕</button></div>
      <div class="bd-body">${body}</div>`;
    o.button.classList.toggle('on', !pop.hidden);
    o.button.setAttribute('aria-expanded', String(!pop.hidden));
  }

  function show(on: boolean) {
    pop.hidden = !on;
    draw();
  }
  o.button.addEventListener('click', () => show(pop.hidden));

  pop.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-hall-close]')) { show(false); return; }
    const pick = t.closest<HTMLElement>('[data-hall-pick]');
    if (pick) { selId = pick.dataset.hallPick!; draw(); return; }
    if (t.closest('[data-hall-add]')) { add(); return; }
    const h = cur();
    if (h && t.closest('[data-hall-del]')) { change(h.id, null); selId = null; return; }
  });
  pop.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    const h = cur();
    if (!h) return;
    if (t.dataset.hallNum) {
      const n = Number(t.value.replace(',', '.'));
      if (!Number.isFinite(n)) { draw(); return; }
      t.blur();
      change(h.id, { [t.dataset.hallNum]: n } as Partial<Hall>);
      return;
    }
    if (t.dataset.hallShow) change(h.id, { [t.dataset.hallShow]: !t.checked } as Partial<Hall>);
    if (t.matches('[data-hall-glassbox]')) change(h.id, { glass: t.checked });
  });
  // Enter im Zahlenfeld = übernehmen
  pop.addEventListener('keydown', (e) => {
    const t = e.target as HTMLInputElement;
    if (e.key === 'Enter' && t.dataset.hallNum) { e.preventDefault(); t.blur(); }
  });

  return {
    sync() {
      pushScene();
      if (!pop.hidden) draw();
    },
    attach(s) { scene = s; builtKey = ''; pushScene(); },
    listHtml() {
      const list = o.halls();
      if (!list.length) return '';
      const ro = o.readOnly() ? ' disabled' : '';
      const rows = list.map((h) => {
        const sum = `${summary(h)} · ${h.posts} Stützen je Reihe`;
        const name = hallName(list, h.id);
        return `<div class="pos-row${h.hide3d ? ' off' : ''}" data-hall-row="${esc(h.id)}">
          <input type="checkbox" class="pos-check" data-hall-list="show" data-hall-id="${esc(h.id)}"${h.hide3d ? '' : ' checked'}${ro} title="${esc(name)} im 3D zeigen / ausblenden" aria-label="${esc(name)} im 3D zeigen" />
          <span class="pos-grip" aria-hidden="true"></span>
          <span class="pos-nr"></span>
          <span class="hall-kurz" aria-hidden="true"></span>
          <button type="button" class="pos-main" data-hall-list="open" data-hall-id="${esc(h.id)}" title="${esc(name)} einstellen · ${esc(sum)}"><span class="grow one-line">${esc(name)} <span class="muted small">${esc(sum)}</span></span></button>
          <button type="button" class="icon-btn pos-glass${h.glass ? ' on' : ''}" data-hall-list="glass" data-hall-id="${esc(h.id)}" aria-pressed="${!!h.glass}"${ro} title="${h.glass ? 'Gläsern – antippen: wieder normal' : 'Im 3D gläsern (durchsichtig) zeigen'}" aria-label="${esc(name)} gläsern">${h.glass ? '◆' : '◇'}</button>
          <span class="icon-btn pos-lock" aria-hidden="true"></span>
          <span class="icon-btn" aria-hidden="true"></span>
        </div>`;
      }).join('');
      return `<div class="area-head hall-head" data-area-head="hall" style="--c:#78716c"><span class="area-name">${list.length > 1 ? 'Hallen' : 'Halle'}</span><span class="spacer"></span></div>${rows}`;
    },
    onListAction(el) {
      const b = el.closest<HTMLElement>('[data-hall-list]');
      if (!b) return false;
      const h = o.halls().find((x) => x.id === b.dataset.hallId);
      if (!h) return true;
      const k = b.dataset.hallList;
      if (k === 'open') { selId = h.id; show(true); }
      else if (k === 'glass') change(h.id, { glass: !h.glass });
      else if (k === 'show') change(h.id, { hide3d: !(b as HTMLInputElement).checked });
      return true;
    },
    dispose() { pop.remove(); },
  };
}
