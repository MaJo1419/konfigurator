import { attachHall, clampHook, cleanHall, craneSpan, hallClearWidth, hallLayout, hallLength, hallName, newCrane, railZOf, CRANE, HALL, HALL_DEFAULT, type Crane, type Hall } from '@/domain/hall';
import type { PlantScene } from '@/render3d/plant-scene';
import { buildHallObject } from '@/render3d/hall-object';
import * as THREE from 'three';
import { esc, holdWhileEditing, toast } from '@/ui/dom';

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
  /** 0.313: Name in der Positionsliste geändert */
  onListChange(el: HTMLElement): void;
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
  /**
   * 0.329 (Basti): Kran-Schieberegler wird gerade gezogen – solange das Fenster nicht neu aufbauen und das 3D
   * nicht auf den gespeicherten Stand zurücksetzen (sonst reißt das Ziehen ab, z. B. wenn die Speicher-Rückmeldung kommt).
   * `held` = in der Zeit kam ein Neuaufbau, der beim Loslassen nachgeholt wird.
   */
  let dragging = false;
  let held = false;
  /** Vorschau beim Ziehen: höchstens einmal je Bild neu bauen */
  let previewList: Hall[] | null = null;
  let previewRaf = 0;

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

  function pushScene(preview?: Hall[]) {
    if (!scene) return;
    const list = preview ?? o.halls();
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
      ? cleanHall({ ...base, id, offsetY: (base.offsetY ?? 0) + hallLength(base), hide3d: false, hideDrawing: false, cranes: base.cranes?.map((c) => ({ ...c, id: newId() + c.id.slice(-2) })) })
      : cleanHall({ ...HALL_DEFAULT, id });
    selId = id;
    o.save([...list, next]);
  }

  /** Kran `cid` der Halle `h` ändern */
  const withCrane = (h: Hall, cid: string, patch: Partial<Crane> | null): Partial<Hall> => ({
    cranes: patch === null ? (h.cranes ?? []).filter((c) => c.id !== cid) : (h.cranes ?? []).map((c) => (c.id === cid ? { ...c, ...patch } : c)),
  });

  /** 0.312 (Basti): Stützen herausnehmen – kleiner Grundriss, Klick nimmt raus / setzt wieder ein */
  function postGrid(h: Hall, ro: string): string {
    const gone = new Set(h.gone ?? []);
    const row = (side: 'L' | 'R', label: string) => `<div class="hall-postrow"><span class="muted small">${label}</span>${Array.from({ length: h.posts }, (_, i) => {
      const k = `${side}${i}`, off = gone.has(k);
      return `<button type="button" class="hall-post${off ? ' gone' : ''}" data-hall-post="${k}" aria-pressed="${!off}"${ro} title="Stütze ${label.toLowerCase()} ${i + 1} – ${off ? 'herausgenommen, antippen: wieder einsetzen' : 'antippen: herausnehmen'}">${i + 1}</button>`;
    }).join('')}</div>`;
    return `<div class="hall-posts">${row('L', 'Links')}${row('R', 'Rechts')}</div>
      <p class="note">${gone.size ? `${gone.size} Stütze${gone.size > 1 ? 'n' : ''} herausgenommen. ` : ''}Antippen = Stütze herausnehmen / wieder einsetzen (Förderrichtung →).</p>`;
  }

  /** 0.312 (Basti): an eine andere Halle anlegen */
  function attachBox(list: Hall[], h: Hall, ro: string): string {
    const others = list.filter((x) => x.id !== h.id);
    if (!others.length) return '';
    return `<div class="hall-attach"><span>An</span><select data-hall-to${ro}>${others.map((x) => `<option value="${esc(x.id)}">${esc(hallName(list, x.id))}</option>`).join('')}</select><span>anlegen:</span>
      ${([['front', 'vorne'], ['back', 'hinten'], ['left', 'links'], ['right', 'rechts']] as const).map(([k, t]) => `<button type="button" class="btn small" data-hall-attach="${k}"${ro} title="${esc(hallName(list, h.id))} lückenlos ${t} an die gewählte Halle legen">${t}</button>`).join('')}</div>`;
  }

  /** 0.312 (Basti): Kranbahn und Brückenkrane */
  function craneBox(h: Hall, ro: string): string {
    const len = hallLength(h), span = craneSpan(h), rz = railZOf(h);
    const tm = Math.max(0, span / 2 - CRANE.trolleyX / 2 - CRANE.endW / 2);
    const slider = (cid: string, k: 'y' | 'trolley' | 'hook', v: number, min: number, max: number, label: string, title: string) =>
      `<label class="hall-slide" title="${esc(title)}"><span>${label}</span><input type="range" min="${Math.round(min)}" max="${Math.round(max)}" step="50" value="${Math.round(v)}" data-crane-range="${k}" data-crane-id="${esc(cid)}"${ro} />
        <input type="number" step="50" value="${Math.round(v)}" data-crane-num="${k}" data-crane-id="${esc(cid)}"${ro} /><span class="muted small">mm</span></label>`;
    const cranes = (h.cranes ?? []).map((c, i) => `<div class="hall-crane">
        <div class="hall-crane-head"><b>Kran ${i + 1}</b><span class="spacer"></span><button type="button" class="icon-btn" data-crane-del="${esc(c.id)}"${ro} title="Kran ${i + 1} entfernen" aria-label="Kran entfernen">✕</button></div>
        ${slider(c.id, 'y', c.y, CRANE.endL / 2, len - CRANE.endL / 2, 'Position Y', 'Mitte der Kranbrücke ab Hallenbeginn (in Förderrichtung)')}
        ${slider(c.id, 'trolley', c.trolley, -tm, tm, 'Laufkatze X', 'Laufkatze quer ab Hallenmitte (+ = rechts)')}
        ${slider(c.id, 'hook', c.hook, 0, clampHook(1e9, rz), 'Hakenhöhe', 'Unterkante Haken ab Hallenboden')}
      </div>`).join('');
    return `<label class="hall-check"><input type="checkbox" data-hall-craneway ${h.craneway ? 'checked' : ''}${ro} /> Kranbahn links und rechts (Brückenkran über die ganze Breite)</label>
      ${h.craneway ? `<div class="bd-grid">${numIn('railZ', rz, 'Schienenoberkante', 'mm', 1000, 'Oberkante Kranschiene ab Hallenboden')}</div>
        <p class="note">Spurweite ${fmt(span)} mm (Mitte Schiene links bis rechts, Kranbahn innen an den Stützen). Kran gesamt ${CRANE.height} mm hoch (Oberkante Schiene bis Oberkante Laufkatze).</p>
        ${cranes}
        <div class="bd-btns"><button type="button" class="btn small" data-crane-add${ro}>＋ Kran</button></div>` : ''}`;
  }

  const numIn = (k: keyof Hall, v: number, label: string, unit = 'mm', min = 0, title = '') =>
    `<label${title ? ` title="${esc(title)}"` : ''}>${label} <input type="number" step="${k === 'posts' ? 1 : 10}" min="${min}" data-hall-num="${k}" value="${Math.round(v)}"${o.readOnly() ? ' disabled' : ''} />${unit ? `<span class="muted small">${unit}</span>` : ''}</label>`;
  const summary = (h: Hall) => `${fmt(hallLength(h))} × ${fmt(h.left + h.right)} mm`;

  function draw() {
    if (dragging) { held = true; return; }
    const active = pop.ownerDocument.activeElement;
    // 0.452: beim Tippen / offener Auswahlliste nicht neu aufbauen – nachgeholt, sobald das Feld verlassen ist
    if (!holdWhileEditing(pop, draw)) return;
    // 0.329: Schieberegler mit Fokus (Pfeiltasten) nach dem Neuaufbau wieder fokussieren
    const keep = active && pop.contains(active) && active instanceof HTMLInputElement && active.dataset.craneRange
      ? { id: active.dataset.craneId ?? '', k: active.dataset.craneRange } : null;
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
        ${postGrid(h, ro)}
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
        ${attachBox(list, h, ro)}
        <p class="note">Stützen ${HALL.postX} × ${HALL.postY} mm vom Hallenboden bis zur Gesamthöhe. ${fl.top > 0
          ? `Sägeboden ${fmt(fl.t)} mm stark, Oberkante ${fmt(fl.top)} mm (aus den Verkaufs-Infos).`
          : '<b>Sägeboden fehlt:</b> in den Verkaufs-Infos „Oberkante Sägeboden“ eintragen.'} Die Hallen wandern mit dem ersten Element.</p>
        <div class="fence-sub">Kran</div>
        ${craneBox(h, ro)}
        <div class="fence-sub">Anzeigen</div>
        <label class="hall-check"><input type="checkbox" data-hall-show="hide3d" ${h.hide3d ? '' : 'checked'}${ro} /> Im 3D</label>
        <label class="hall-check"><input type="checkbox" data-hall-show="hideDrawing" ${h.hideDrawing ? '' : 'checked'}${ro} /> In der Zeichnung</label>
        <label class="hall-check"><input type="checkbox" data-hall-glassbox ${h.glass ? 'checked' : ''}${ro} /> Gläsern (durchsichtig)</label>
        <div class="bd-btns"><button type="button" class="btn ghost small" data-hall-del${ro}>${esc(hallName(list, h.id))} löschen</button></div>`;
    pop.innerHTML = `<div class="bd-head"><strong>Halle</strong><span class="spacer"></span>
        <button type="button" class="icon-btn" data-hall-close aria-label="Schließen" title="Schließen">✕</button></div>
      <div class="bd-body">${body}</div>`;
    if (keep) {
      [...pop.querySelectorAll<HTMLInputElement>('[data-crane-range]')].find((x) => x.dataset.craneId === keep.id && x.dataset.craneRange === keep.k)?.focus({ preventScroll: true });
    }
    o.button.classList.toggle('on', !pop.hidden);
    o.button.setAttribute('aria-expanded', String(!pop.hidden));
  }

  function show(on: boolean) {
    pop.hidden = !on;
    draw();
  }
  o.button.addEventListener('click', () => show(!!pop.hidden));

  pop.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-hall-close]')) { show(false); return; }
    const pick = t.closest<HTMLElement>('[data-hall-pick]');
    if (pick) { selId = pick.dataset.hallPick!; draw(); return; }
    if (t.closest('[data-hall-add]')) { add(); return; }
    const h = cur();
    if (!h) return;
    if (t.closest('[data-hall-del]')) { change(h.id, null); selId = null; return; }
    const post = t.closest<HTMLElement>('[data-hall-post]');
    if (post) {
      const k = post.dataset.hallPost!, gone = new Set(h.gone ?? []);
      if (gone.has(k)) gone.delete(k); else gone.add(k);
      change(h.id, { gone: [...gone] });
      return;
    }
    const att = t.closest<HTMLElement>('[data-hall-attach]');
    if (att) {
      const to = o.halls().find((x) => x.id === pop.querySelector<HTMLSelectElement>('[data-hall-to]')?.value);
      if (to) change(h.id, attachHall(h, to, att.dataset.hallAttach as 'front' | 'back' | 'left' | 'right'));
      return;
    }
    if (t.closest('[data-crane-add]')) { change(h.id, { cranes: [...(h.cranes ?? []), newCrane(h, newId())] }); return; }
    const cdel = t.closest<HTMLElement>('[data-crane-del]');
    if (cdel) { change(h.id, withCrane(h, cdel.dataset.craneDel!, null)); return; }
  });
  // 0.312: Schieberegler – beim Ziehen nur das 3D nachführen, beim Loslassen speichern
  // 0.329: Ziehen merken (kein Neuaufbau dazwischen), Loslassen auch außerhalb des Fensters
  const endDrag = () => {
    if (!dragging) return;
    // erst nach dem „change“ des Schiebereglers (kommt nach dem Loslassen) – der speichert und baut neu
    setTimeout(() => {
      if (!dragging) return;
      dragging = false;
      if (held) { held = false; api.sync(); }
    }, 0);
  };
  pop.addEventListener('pointerdown', (e) => {
    if (!(e.target as HTMLElement).closest?.('[data-crane-range]') || o.readOnly()) return;
    dragging = true;
    held = false;
    const w = pop.ownerDocument.defaultView ?? window;
    w.addEventListener('pointerup', endDrag, { once: true, capture: true });
    w.addEventListener('pointercancel', endDrag, { once: true, capture: true });
  });
  pop.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    const h = cur();
    if (!h || !t.dataset.craneRange) return;
    const n = Number(t.value);
    const num = t.parentElement?.querySelector<HTMLInputElement>('[data-crane-num]');
    if (num) num.value = String(n);
    const next = cleanHall({ ...h, ...withCrane(h, t.dataset.craneId!, { [t.dataset.craneRange]: n }) });
    previewList = o.halls().map((x) => (x.id === h.id ? next : x));
    if (!previewRaf) {
      previewRaf = requestAnimationFrame(() => {
        previewRaf = 0;
        if (previewList) pushScene(previewList);
        previewList = null;
      });
    }
  });
  pop.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.tagName === 'SELECT') t.blur();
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
    if (t.matches('[data-hall-craneway]')) {
      // erstes Einschalten: gleich ein Kran in der Mitte
      change(h.id, t.checked ? { craneway: true, ...(h.cranes?.length ? {} : { cranes: [newCrane({ ...h, craneway: true }, newId())] }) } : { craneway: false });
      return;
    }
    const ck = t.dataset.craneRange || t.dataset.craneNum;
    if (ck && t.dataset.craneId) {
      // 0.329: Ziehen ist zu Ende – Vorschau verwerfen, jetzt speichern und neu aufbauen
      dragging = false;
      held = false;
      if (previewRaf) { cancelAnimationFrame(previewRaf); previewRaf = 0; }
      previewList = null;
      const n = Number(t.value.replace(',', '.'));
      if (!Number.isFinite(n)) { draw(); return; }
      if (t.dataset.craneNum) t.blur();
      change(h.id, withCrane(h, t.dataset.craneId, { [ck]: n }));
    }
  });
  // Enter im Zahlenfeld = übernehmen
  pop.addEventListener('keydown', (e) => {
    const t = e.target as HTMLInputElement;
    if (e.key === 'Enter' && (t.dataset.hallNum || t.dataset.craneNum)) { e.preventDefault(); t.blur(); }
  });

  const api: HallPanel = {
    sync() {
      if (dragging) { held = true; return; } // 0.329: beim Ziehen nicht zurücksetzen, beim Loslassen nachholen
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
          <input class="pos-hall-name" data-hall-name="${esc(h.id)}" value="${esc(name)}" maxlength="60" autocomplete="off" spellcheck="false"${ro} title="Name der Halle – hineinklicken und ändern, Enter übernimmt (leer = ${esc(`Halle ${list.indexOf(h) + 1}`)}) · ${esc(sum)}" aria-label="Name der Halle" />
          <button type="button" class="icon-btn pos-glass${h.glass ? ' on' : ''}" data-hall-list="glass" data-hall-id="${esc(h.id)}" aria-pressed="${!!h.glass}"${ro} title="${h.glass ? 'Gläsern – antippen: wieder normal' : 'Im 3D gläsern (durchsichtig) zeigen'}" aria-label="${esc(name)} gläsern">${h.glass ? '◆' : '◇'}</button>
          <button type="button" class="icon-btn" data-hall-list="open" data-hall-id="${esc(h.id)}" title="${esc(name)} einstellen (Raster, Breite, Kran …)" aria-label="${esc(name)} einstellen">⚙</button>
          <button type="button" class="icon-btn" data-hall-list="del" data-hall-id="${esc(h.id)}"${ro} title="${esc(name)} löschen" aria-label="${esc(name)} löschen">✕</button>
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
      else if (k === 'del') { if (!guard()) return true; const nm = hallName(o.halls(), h.id); if (selId === h.id) selId = null; change(h.id, null); toast(`${nm} gelöscht – Rückgängig mit Strg+Z`, 'ok'); }
      return true;
    },
    onListChange(el) {
      const inp = el.closest<HTMLInputElement>('[data-hall-name]');
      if (!inp) return;
      const h = o.halls().find((x) => x.id === inp.dataset.hallName);
      if (!h) return;
      const v = inp.value.trim();
      const auto = `Halle ${o.halls().indexOf(h) + 1}`;
      change(h.id, { name: v && v !== auto ? v : undefined });
    },
    dispose() { if (previewRaf) cancelAnimationFrame(previewRaf); pop.remove(); },
  };
  return api;
}
