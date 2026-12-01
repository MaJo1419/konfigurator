import { cleanMirror, defaultOffset, mirrorName, MIRROR_PARTS, type Mirror, type MirrorAxis, type MirrorPart } from '@/domain/mirror';
import type { PlantScene } from '@/render3d/plant-scene';
import { esc, toast } from '@/ui/dom';

/**
 * 0.338 (Basti): Knopf „Linie spiegeln“ oben. Die ganze Linie (Maschinen, Zaun, Laufwege, Unterbau) über die
 * Y-Achse (Kopie links/rechts, verschiebbar in X) oder die X-Achse (Kopie vorne/hinten, verschiebbar in Y) spiegeln.
 * Jede Spiegelung hat einen Namen – in der Zeichnung wählt man je Ansicht unter „Elemente“, welche man sieht.
 * Verschieben: Zahl eintippen, ± Knöpfe oder im 3D anfassen und ziehen.
 */
export interface MirrorPanel {
  sync(): void;
  attach(scene: PlantScene): void;
  /** Zeilen für die Positionsliste (leer = keine Spiegelung) */
  listHtml(): string;
  onListAction(el: HTMLElement): boolean;
  onListChange(el: HTMLElement): boolean;
  /** im 3D angeklickt → Fenster mit dieser Spiegelung öffnen */
  open(id: string): void;
  dispose(): void;
}

export function createMirrorPanel(o: {
  button: HTMLButtonElement;
  host: HTMLElement;
  readOnly(): boolean;
  mirrors(): Mirror[];
  /** Außenmaße der Linie (Welt-mm) für den Vorschlag der Verschiebung; null = noch leer */
  lineBox(): { minX: number; maxX: number; minY: number; maxY: number } | null;
  save(list: Mirror[]): void;
  onReadOnlyTry(): void;
}): MirrorPanel {
  let scene: PlantScene | null = null;
  let builtKey = '';
  let selId: string | null = null;

  const pop = document.createElement('div');
  pop.className = 'bd-pop mir-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Linie spiegeln');
  o.host.append(pop);

  const fmt = (v: number) => Math.round(v).toLocaleString('de-DE');
  const cur = (): Mirror | undefined => { const l = o.mirrors(); return l.find((m) => m.id === selId) ?? l[0]; };
  const freeAxis = (m: Pick<Mirror, 'axis'>) => (m.axis === 'y' ? 'X' : 'Y');
  const axisText = (m: Pick<Mirror, 'axis'>) => (m.axis === 'y' ? 'über Y gespiegelt' : 'über X gespiegelt');
  const summary = (m: Mirror) => `${axisText(m)} · ${freeAxis(m)} ${fmt(m.offset)} mm`;

  function pushScene() {
    if (!scene) return;
    const list = o.mirrors();
    const key = JSON.stringify(list);
    if (key === builtKey) return;
    builtKey = key;
    scene.setMirrors(list.map((m) => ({ id: m.id, axis: m.axis, offset: m.offset, visible: !m.hide3d, inDrawing: !m.hideDrawing, glass: !!m.glass, skip: m.skip ?? [] })));
  }

  const newId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  function guard(): boolean {
    if (o.readOnly()) { o.onReadOnlyTry(); draw(); return false; }
    return true;
  }
  function change(id: string, patch: Partial<Mirror> | null) {
    if (!guard()) return;
    const list = o.mirrors();
    o.save(patch === null ? list.filter((m) => m.id !== id) : list.map((m) => (m.id === id ? cleanMirror({ ...m, ...patch, id }) : m)));
  }
  function add(axis: MirrorAxis) {
    if (!guard()) return;
    const id = newId();
    selId = id;
    o.save([...o.mirrors(), cleanMirror({ id, axis, offset: defaultOffset(axis, o.lineBox()) })]);
  }

  function draw() {
    const active = pop.ownerDocument.activeElement;
    if (active && pop.contains(active) && active.matches('input[type=number], input[type=text]')) return; // beim Tippen nicht neu aufbauen
    const list = o.mirrors();
    const m = cur();
    const ro = o.readOnly() ? ' disabled' : '';
    const addBtns = `<div class="mir-add">
        <button type="button" class="btn" data-mir-add="y"${ro} title="Ganze Linie an der Y-Achse (Förderrichtung) spiegeln – die Kopie steht daneben und lässt sich in X verschieben"><b>＋ Über Y spiegeln</b><span class="small muted">Kopie links/rechts, verschieben in X</span></button>
        <button type="button" class="btn" data-mir-add="x"${ro} title="Ganze Linie an der X-Achse spiegeln (Förderrichtung dreht sich um) – die Kopie lässt sich in Y verschieben"><b>＋ Über X spiegeln</b><span class="small muted">Kopie vorne/hinten, verschieben in Y</span></button>
      </div>`;
    const tabs = list.length
      ? `<div class="hall-tabs">${list.map((x) => `<button type="button" class="hall-tab${x.id === m?.id ? ' on' : ''}" data-mir-pick="${esc(x.id)}" aria-pressed="${x.id === m?.id}">${esc(mirrorName(list, x.id))}<span class="muted small">${esc(summary(x))}</span></button>`).join('')}</div>`
      : '';
    const step = (d: number) => `<button type="button" class="btn small" data-mir-step="${d}"${ro} title="${d > 0 ? '+' : '−'}${fmt(Math.abs(d))} mm in ${m ? freeAxis(m) : ''}">${d > 0 ? '+' : '−'}${fmt(Math.abs(d))}</button>`;
    const skip = new Set(m?.skip ?? []);
    const body = !m
      ? `<p class="bd-empty muted">Noch keine Spiegelung. Die ganze Linie (Maschinen, Zaun, Laufwege, Unterbau) wird als gespiegelte Kopie gezeigt und folgt allen Änderungen der Linie. Jede Spiegelung bekommt einen Namen – in der Zeichnung wählst du je Ansicht, welche du sehen willst.</p>
        ${addBtns}`
      : `${tabs}
        ${addBtns}
        <div class="fence-sub">Name</div>
        <input type="text" class="mir-name" data-mir-name value="${esc(mirrorName(list, m.id))}" maxlength="60" autocomplete="off" spellcheck="false"${ro} title="Name der Spiegelung – so heißt sie in der Zeichnung (Enter übernimmt)" aria-label="Name der Spiegelung" />
        <div class="fence-sub">Spiegelachse</div>
        <div class="mir-axis" role="group" aria-label="Spiegelachse">
          <button type="button" data-mir-axis="y" class="${m.axis === 'y' ? 'on' : ''}" aria-pressed="${m.axis === 'y'}"${ro} title="An der Y-Achse spiegeln (links ↔ rechts)">Über Y</button>
          <button type="button" data-mir-axis="x" class="${m.axis === 'x' ? 'on' : ''}" aria-pressed="${m.axis === 'x'}"${ro} title="An der X-Achse spiegeln (vorne ↔ hinten)">Über X</button>
        </div>
        <div class="fence-sub">Verschieben in ${freeAxis(m)}</div>
        <div class="mir-move">
          ${step(-1000)}${step(-100)}
          <input type="number" step="10" data-mir-offset value="${Math.round(m.offset)}"${ro} title="Verschiebung der gespiegelten Linie in ${freeAxis(m)} (mm)" aria-label="Verschiebung in ${freeAxis(m)}" /><span class="muted small">mm</span>
          ${step(100)}${step(1000)}
        </div>
        <p class="note">Gespiegelt an der ${m.axis === 'y' ? 'Y' : 'X'}-Achse durch den Nullpunkt der Anlage, dann um diesen Wert in ${freeAxis(m)} verschoben. Oder im 3D die Spiegelung anfassen und ziehen (Strg = ganze 100 mm).</p>
        <div class="fence-sub">Was wird gespiegelt</div>
        <div class="mir-parts">${MIRROR_PARTS.map((p) => `<label class="hall-check"><input type="checkbox" data-mir-part="${p.key}"${skip.has(p.key) ? '' : ' checked'}${ro} /> ${p.label}</label>`).join('')}</div>
        <div class="fence-sub">Anzeigen</div>
        <label class="hall-check"><input type="checkbox" data-mir-show="hide3d" ${m.hide3d ? '' : 'checked'}${ro} /> Im 3D</label>
        <label class="hall-check" title="Aus = in keiner Ansicht. Je Ansicht ein-/ausblenden: Zeichnung → Ansicht markieren → Elemente"><input type="checkbox" data-mir-show="hideDrawing" ${m.hideDrawing ? '' : 'checked'}${ro} /> In der Zeichnung</label>
        <label class="hall-check"><input type="checkbox" data-mir-glass ${m.glass ? 'checked' : ''}${ro} /> Gläsern (durchsichtig)</label>
        <div class="bd-btns"><button type="button" class="btn ghost small" data-mir-del${ro}>${esc(mirrorName(list, m.id))} löschen</button></div>`;
    pop.innerHTML = `<div class="bd-head"><strong>Linie spiegeln</strong><span class="spacer"></span>
        <button type="button" class="icon-btn" data-mir-close aria-label="Schließen" title="Schließen">✕</button></div>
      <div class="bd-body">${body}</div>`;
    o.button.classList.toggle('on', !pop.hidden);
    o.button.setAttribute('aria-expanded', String(!pop.hidden));
  }

  function show(on: boolean) { pop.hidden = !on; draw(); }
  o.button.addEventListener('click', () => show(pop.hidden));

  pop.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-mir-close]')) { show(false); return; }
    const pick = t.closest<HTMLElement>('[data-mir-pick]');
    if (pick) { selId = pick.dataset.mirPick!; draw(); return; }
    const ad = t.closest<HTMLElement>('[data-mir-add]');
    if (ad) { add(ad.dataset.mirAdd as MirrorAxis); return; }
    const m = cur();
    if (!m) return;
    if (t.closest('[data-mir-del]')) { const nm = mirrorName(o.mirrors(), m.id); selId = null; change(m.id, null); toast(`${nm} gelöscht`, 'ok'); return; }
    const ax = t.closest<HTMLElement>('[data-mir-axis]');
    if (ax && ax.dataset.mirAxis !== m.axis) {
      // andere Achse: Verschiebung neu vorschlagen (die alte gilt in der anderen Richtung)
      const axis = ax.dataset.mirAxis as MirrorAxis;
      change(m.id, { axis, offset: defaultOffset(axis, o.lineBox()) });
      return;
    }
    const st = t.closest<HTMLElement>('[data-mir-step]');
    if (st) { change(m.id, { offset: m.offset + Number(st.dataset.mirStep) }); return; }
  });
  pop.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    const m = cur();
    if (!m) return;
    if (t.matches('[data-mir-offset]')) {
      const n = Number(t.value.replace(',', '.'));
      t.blur();
      if (Number.isFinite(n)) change(m.id, { offset: n }); else draw();
      return;
    }
    if (t.matches('[data-mir-name]')) {
      const v = t.value.trim();
      t.blur();
      const auto = `Spiegelung ${o.mirrors().indexOf(m) + 1}`;
      change(m.id, { name: v && v !== auto ? v : undefined });
      return;
    }
    if (t.dataset.mirPart) {
      const skip = new Set<MirrorPart>(m.skip ?? []);
      if (t.checked) skip.delete(t.dataset.mirPart as MirrorPart); else skip.add(t.dataset.mirPart as MirrorPart);
      change(m.id, { skip: [...skip] });
      return;
    }
    if (t.dataset.mirShow) { change(m.id, { [t.dataset.mirShow]: !t.checked } as Partial<Mirror>); return; }
    if (t.matches('[data-mir-glass]')) change(m.id, { glass: t.checked });
  });
  pop.addEventListener('keydown', (e) => {
    const t = e.target as HTMLInputElement;
    if (e.key === 'Enter' && t.matches('[data-mir-offset], [data-mir-name]')) { e.preventDefault(); t.blur(); }
  });

  const api: MirrorPanel = {
    sync() { pushScene(); if (!pop.hidden) draw(); },
    attach(s) { scene = s; builtKey = ''; pushScene(); },
    open(id) { selId = id; show(true); },
    listHtml() {
      const list = o.mirrors();
      if (!list.length) return '';
      const ro = o.readOnly() ? ' disabled' : '';
      const rows = list.map((m) => {
        const name = mirrorName(list, m.id);
        return `<div class="pos-row${m.hide3d ? ' off' : ''}" data-mir-row="${esc(m.id)}">
          <input type="checkbox" class="pos-check" data-mir-list="show" data-mir-id="${esc(m.id)}"${m.hide3d ? '' : ' checked'}${ro} title="${esc(name)} im 3D zeigen / ausblenden" aria-label="${esc(name)} im 3D zeigen" />
          <span class="pos-grip" aria-hidden="true"></span>
          <span class="pos-nr"></span>
          <span class="hall-kurz" aria-hidden="true"></span>
          <input class="pos-hall-name" data-mir-listname="${esc(m.id)}" value="${esc(name)}" maxlength="60" autocomplete="off" spellcheck="false"${ro} title="Name der Spiegelung – hineinklicken und ändern, Enter übernimmt · ${esc(summary(m))}" aria-label="Name der Spiegelung" />
          <button type="button" class="icon-btn pos-glass${m.glass ? ' on' : ''}" data-mir-list="glass" data-mir-id="${esc(m.id)}" aria-pressed="${!!m.glass}"${ro} title="${m.glass ? 'Gläsern – antippen: wieder normal' : 'Im 3D gläsern (durchsichtig) zeigen'}" aria-label="${esc(name)} gläsern">${m.glass ? '◆' : '◇'}</button>
          <button type="button" class="icon-btn" data-mir-list="open" data-mir-id="${esc(m.id)}" title="${esc(name)} einstellen (Achse, Verschiebung …)" aria-label="${esc(name)} einstellen">⚙</button>
          <button type="button" class="icon-btn" data-mir-list="del" data-mir-id="${esc(m.id)}"${ro} title="${esc(name)} löschen" aria-label="${esc(name)} löschen">✕</button>
        </div>`;
      }).join('');
      return `<div class="area-head hall-head" data-area-head="mirror" style="--c:#db2777"><span class="area-name">${list.length > 1 ? 'Spiegelungen' : 'Spiegelung'}</span><span class="spacer"></span></div>${rows}`;
    },
    onListAction(el) {
      const b = el.closest<HTMLElement>('[data-mir-list]');
      if (!b) return false;
      const m = o.mirrors().find((x) => x.id === b.dataset.mirId);
      if (!m) return true;
      const k = b.dataset.mirList;
      if (k === 'open') api.open(m.id);
      else if (k === 'glass') change(m.id, { glass: !m.glass });
      else if (k === 'show') change(m.id, { hide3d: !(b as HTMLInputElement).checked });
      else if (k === 'del') { if (!guard()) return true; const nm = mirrorName(o.mirrors(), m.id); if (selId === m.id) selId = null; change(m.id, null); toast(`${nm} gelöscht`, 'ok'); }
      return true;
    },
    onListChange(el) {
      const inp = el.closest<HTMLInputElement>('[data-mir-listname]');
      if (!inp) return false;
      const m = o.mirrors().find((x) => x.id === inp.dataset.mirListname);
      if (!m) return true;
      const v = inp.value.trim();
      const auto = `Spiegelung ${o.mirrors().indexOf(m) + 1}`;
      change(m.id, { name: v && v !== auto ? v : undefined });
      return true;
    },
    dispose() { pop.remove(); },
  };
  return api;
}
