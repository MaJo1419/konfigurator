import { cleanHall, hallClearWidth, hallLayout, hallLength, HALL, HALL_DEFAULT, type Hall } from '@/domain/hall';
import type { PlantScene } from '@/render3d/plant-scene';
import { buildHallObject } from '@/render3d/hall-object';
import { esc } from '@/ui/dom';

/**
 * 0.309 (Basti): Knopf „Halle“ oben neben dem Sicherheitszaun. Fenster mit Stützenraster (Anzahl + lichtes Maß),
 * Breite links/rechts ab Linienmitte, Gesamthöhe, Beginn in Y – die Halle baut sich bei jeder Eingabe sofort neu.
 * Sägeboden (Oberkante, Höhe) kommt aus den Verkaufs-Infos. Haken: im 3D / in der Zeichnung anzeigen.
 */
export interface HallPanel {
  /** Anlage/Verkaufs-Infos/erstes Element geändert → Halle neu bauen, Fenster neu */
  sync(): void;
  attach(scene: PlantScene): void;
  /** 0.310 (Basti): Zeile für die Positionsliste (leer = keine Halle) */
  listHtml(): string;
  /** Klick in der Positionsliste auf die Hallen-Zeile (true = war sie) */
  onListAction(el: HTMLElement): boolean;
  dispose(): void;
}

export function createHallPanel(o: {
  button: HTMLButtonElement;
  host: HTMLElement;
  readOnly(): boolean;
  hall(): Hall | undefined;
  /** Nullpunkt des ersten Elements (X = Linienmitte, Y = Beginn); null = noch keine Maschine (dann 0/0) */
  origin(): { x: number; y: number } | null;
  /** Oberkante Sägeboden und Höhe (Dicke) Sägeboden aus den Verkaufs-Infos */
  floor(): { top: number; t: number };
  save(h: Hall | null): void;
  onReadOnlyTry(): void;
}): HallPanel {
  let scene: PlantScene | null = null;
  let builtKey = '';

  const pop = document.createElement('div');
  pop.className = 'bd-pop hall-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Halle');
  o.host.append(pop);

  const fmt = (v: number) => Math.round(v).toLocaleString('de-DE');

  function pushScene() {
    if (!scene) return;
    const h = o.hall();
    if (!h) { if (builtKey) { scene.setHall(null, false); builtKey = ''; } return; }
    const org = o.origin() ?? { x: 0, y: 0 };
    const fl = o.floor();
    const key = JSON.stringify([h, org.x, org.y, fl.top, fl.t]);
    if (key === builtKey) return;
    builtKey = key;
    const obj = buildHallObject(hallLayout(h, org, fl.top, fl.t), !!h.glass);
    obj.visible = !h.hide3d;
    scene.setHall(obj, !h.hideDrawing);
  }

  function commit(patch: Partial<Hall> | null) {
    if (o.readOnly()) { o.onReadOnlyTry(); draw(); return; }
    const cur = o.hall();
    o.save(patch === null ? null : cleanHall({ ...(cur ?? HALL_DEFAULT), ...patch }));
  }

  const numIn = (k: keyof Hall, v: number, label: string, unit = 'mm', min = 0, title = '') =>
    `<label${title ? ` title="${esc(title)}"` : ''}>${label} <input type="number" step="${k === 'posts' ? 1 : 10}" min="${min}" data-hall-num="${k}" value="${Math.round(v)}"${o.readOnly() ? ' disabled' : ''} />${unit ? `<span class="muted small">${unit}</span>` : ''}</label>`;

  function draw() {
    const active = document.activeElement;
    if (active && pop.contains(active) && active.matches('input[type=number]')) return; // beim Tippen nicht neu aufbauen
    const h = o.hall();
    const fl = o.floor();
    const ro = o.readOnly() ? ' disabled' : '';
    const body = !h
      ? `<p class="bd-empty muted">Noch keine Halle. Die Halle besteht aus zwei Stützenreihen (${HALL.postX} × ${HALL.postY} mm) links und rechts der Linie und dem Sägeboden dazwischen – ohne Dach.</p>
        <button type="button" class="btn accent hall-add" data-hall-add${ro}>＋ Halle anlegen</button>`
      : `<div class="fence-sub">Stützenraster (Förderrichtung Y)</div>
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
          ${numIn('offsetY', h.offsetY ?? 0, 'Beginn Y', 'mm', -1e7, 'Beginn der Halle ab Nullpunkt des ersten Elements in Förderrichtung (+ = nach vorne)')}
        </div>
        <p class="note">Stützen ${HALL.postX} × ${HALL.postY} mm vom Hallenboden bis zur Gesamthöhe. ${fl.top > 0
          ? `Sägeboden ${fmt(fl.t)} mm stark, Oberkante ${fmt(fl.top)} mm (aus den Verkaufs-Infos).`
          : '<b>Sägeboden fehlt:</b> in den Verkaufs-Infos „Oberkante Sägeboden“ eintragen.'} Die Halle wandert mit dem ersten Element.</p>
        <div class="fence-sub">Anzeigen</div>
        <label class="hall-check"><input type="checkbox" data-hall-show="hide3d" ${h.hide3d ? '' : 'checked'}${ro} /> Im 3D</label>
        <label class="hall-check"><input type="checkbox" data-hall-show="hideDrawing" ${h.hideDrawing ? '' : 'checked'}${ro} /> In der Zeichnung</label>
        <label class="hall-check"><input type="checkbox" data-hall-glassbox ${h.glass ? 'checked' : ''}${ro} /> Gläsern (durchsichtig)</label>
        <div class="bd-btns"><button type="button" class="btn ghost small" data-hall-del${ro}>Halle löschen</button></div>`;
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
    if (t.closest('[data-hall-add]')) { commit({ ...HALL_DEFAULT }); return; }
    if (t.closest('[data-hall-del]')) { commit(null); return; }
  });
  pop.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.hallNum) {
      const n = Number(t.value.replace(',', '.'));
      if (!Number.isFinite(n)) { draw(); return; }
      t.blur();
      commit({ [t.dataset.hallNum]: n } as Partial<Hall>);
      return;
    }
    if (t.dataset.hallShow) commit({ [t.dataset.hallShow]: !t.checked } as Partial<Hall>);
    if (t.matches('[data-hall-glassbox]')) commit({ glass: t.checked });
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
      const h = o.hall();
      if (!h) return '';
      const sum = `${fmt(hallLength(h))} × ${fmt(h.left + h.right)} mm · ${h.posts} Stützen je Reihe`;
      const ro = o.readOnly() ? ' disabled' : '';
      return `<div class="area-head hall-head" data-area-head="hall" style="--c:#78716c"><span class="area-name">Halle</span><span class="spacer"></span></div>
        <div class="pos-row${h.hide3d ? ' off' : ''}" data-hall-row>
          <input type="checkbox" class="pos-check" data-hall-list="show"${h.hide3d ? '' : ' checked'}${ro} title="Halle im 3D zeigen / ausblenden" aria-label="Halle im 3D zeigen" />
          <span class="pos-grip" aria-hidden="true"></span>
          <span class="pos-nr"></span>
          <span class="hall-kurz" aria-hidden="true"></span>
          <button type="button" class="pos-main" data-hall-list="open" title="Halle einstellen · ${esc(sum)}"><span class="grow one-line">Halle <span class="muted small">${esc(sum)}</span></span></button>
          <button type="button" class="icon-btn pos-glass${h.glass ? ' on' : ''}" data-hall-list="glass" aria-pressed="${!!h.glass}"${ro} title="${h.glass ? 'Gläsern – antippen: wieder normal' : 'Im 3D gläsern (durchsichtig) zeigen'}" aria-label="Halle gläsern">${h.glass ? '◆' : '◇'}</button>
          <span class="icon-btn pos-lock" aria-hidden="true"></span>
          <span class="icon-btn" aria-hidden="true"></span>
        </div>`;
    },
    onListAction(el) {
      const b = el.closest<HTMLElement>('[data-hall-list]');
      if (!b) return false;
      const h = o.hall();
      if (!h) return true;
      const k = b.dataset.hallList;
      if (k === 'open') show(true);
      else if (k === 'glass') commit({ glass: !h.glass });
      else if (k === 'show') commit({ hide3d: !(b as HTMLInputElement).checked });
      return true;
    },
    dispose() { pop.remove(); },
  };
}
