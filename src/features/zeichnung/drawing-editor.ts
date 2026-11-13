import { loadDrawing, saveDrawing } from '@/data/drawings-repo';
import {
  autoRot, autoViewCenter, bestScale, buildSheet, newDrawingDoc, rotateTop, scaleText, SCALES, sheetFormat, SHEET_FORMATS,
  suggestSheet, TITLE_FIELDS, titleValues, viewFits, viewPath, viewSize, type DrawingDoc, type ModelBox, type TitleKey,
} from '@/domain/drawing-sheet';
import type { TopView } from '@/render3d/top-view';
import { esc, toast } from '@/ui/dom';

export interface DrawingEditorOptions {
  projectId: string;
  plantName: string;
  /** Schriftkopf automatisch (aus den Verkaufs-Infos) */
  autoTitle: Partial<Record<TitleKey, string>>;
  /** Draufsicht aus dem 3D-Modell berechnen */
  computeTop: () => Promise<TopView | null>;
  /** Lesemodus (Soft Lock): ansehen und PDF ja, ändern nein */
  readOnly: boolean;
  onClose?: () => void;
}

/**
 * 0.131 Zeichnung (Schritt 1): Blatt A3 … A0 + Überlänge, Maßstab, Draufsicht aus dem 3D-Modell, Schriftkopf, PDF.
 * Vollbild über der Anlage. Der Stand (Blatt, Maßstab, Lage der Ansicht, Schriftkopf) wird je Anlage gespeichert;
 * die Linien selbst kommen bei jedem Öffnen frisch aus dem 3D-Modell.
 */
export function openDrawingEditor(o: DrawingEditorOptions): () => void {
  const el = document.createElement('div');
  el.className = 'drw';
  el.innerHTML = `
    <header class="drw-top">
      <button type="button" class="pill-btn round" data-drw="close" title="Zurück zur Anlage" aria-label="Zurück zur Anlage">←</button>
      <div class="drw-title"><b>Zeichnung</b><span class="muted small">${esc(o.plantName)}</span></div>
      <span class="spacer"></span>
      <span class="muted small" data-drw-status></span>
      ${o.readOnly ? '<span class="badge">Lesemodus</span>' : ''}
      <button type="button" class="pill-btn round" data-drw="fit" title="Ganzes Blatt zeigen" aria-label="Ganzes Blatt zeigen">⤢</button>
      <button type="button" class="pill-btn" data-drw="pdf" title="Zeichnung als PDF herunterladen">📄<span class="hide-sm"> PDF</span></button>
    </header>
    <div class="drw-main">
      <div class="drw-canvas" data-drw-canvas>
        <div class="drw-busy" data-drw-busy><span>Draufsicht wird berechnet …</span></div>
      </div>
      <aside class="drw-side" data-drw-side></aside>
    </div>`;
  document.body.append(el);
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const canvas = $('[data-drw-canvas]');
  const side = $('[data-drw-side]');
  const busy = $('[data-drw-busy]');
  const status = $('[data-drw-status]');

  let doc: DrawingDoc = newDrawingDoc(o.projectId);
  let top: TopView | null = null;
  const current = () => top;
  /** gedrehte Linien und fertiger Pfad je (Drehung, Maßstab) */
  let cacheKey = '';
  let cache: { box: ModelBox; path: string } | null = null;
  let svg: SVGSVGElement | null = null;
  /** sichtbarer Ausschnitt des Blatts (mm): Mitte und Breite */
  let cam = { x: 0, y: 0, w: 0 };
  let closed = false;

  const fmt = () => sheetFormat(doc.format);
  const rot = (): 0 | 90 => doc.rot ?? (top ? autoRot(top.box) : 0);
  function geometry(): { box: ModelBox; path: string } | null {
    if (!top || !top.segs.length) return null;
    const key = `${rot()}|${doc.scale}`;
    if (key !== cacheKey || !cache) {
      const r = rotateTop(top.segs, top.box, rot());
      cache = { box: r.box, path: viewPath(r.segs, r.box, doc.scale) };
      cacheKey = key;
    }
    return cache;
  }
  const rotBox = (): ModelBox | null => (top ? rotateTop(new Float32Array(0), top.box, rot()).box : null);

  function sheet() {
    const g = geometry();
    const f = fmt();
    const size = g ? viewSize(g.box, doc.scale) : null;
    const center = doc.view ?? (size ? autoViewCenter(f, size) : { x: f.w / 2, y: f.h / 2 });
    return buildSheet({ format: f, scale: doc.scale, center, path: g?.path ?? '', view: size, title: titleValues(o.autoTitle, doc.title), appVersion: __APP_VERSION__ });
  }

  // ---------- Zeichnen ----------
  function drawSheet() {
    const s = sheet();
    canvas.querySelector('svg')?.remove();
    canvas.insertAdjacentHTML('afterbegin', s.svg);
    svg = canvas.querySelector('svg')!;
    svg.removeAttribute('width'); svg.removeAttribute('height');
    svg.classList.add('drw-svg');
    svg.querySelectorAll('text[text-anchor="middle"]').forEach((t) => t.setAttribute('data-label', ''));
    applyCam();
  }
  function fitCam() {
    const f = fmt();
    const r = canvas.getBoundingClientRect();
    const aspect = r.width / Math.max(1, r.height);
    const w = Math.max(f.w, f.h * aspect) * 1.06;
    cam = { x: f.w / 2, y: f.h / 2, w };
    applyCam();
  }
  function applyCam() {
    if (!svg) return;
    const r = canvas.getBoundingClientRect();
    const h = cam.w * (r.height / Math.max(1, r.width));
    svg.setAttribute('viewBox', `${cam.x - cam.w / 2} ${cam.y - h / 2} ${cam.w} ${h}`);
  }

  function drawSide() {
    const f = fmt();
    const box = rotBox();
    const g = geometry();
    const size = g ? viewSize(g.box, doc.scale) : null;
    const ok = box ? viewFits(f, box, doc.scale) : true;
    const t = titleValues(o.autoTitle, doc.title);
    const dis = o.readOnly ? ' disabled' : '';
    const mm = (v: number) => Math.round(v).toLocaleString('de-DE');
    side.innerHTML = `
      <section>
        <h3>Blatt</h3>
        <label class="drw-row"><span>Format</span>
          <select data-drw-format${dis}>${SHEET_FORMATS.map((x) => `<option value="${x.id}"${x.id === f.id ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
        <div class="drw-row"><span>Maßstab</span>
          <div class="drw-seg" role="group" aria-label="Maßstab">${SCALES.map((s) => {
            const fit = box ? viewFits(f, box, s) : true;
            return `<button type="button" data-drw-scale="${s}" aria-pressed="${s === doc.scale}" class="${fit ? '' : 'nofit'}"
              title="${fit ? 'passt aufs Blatt' : 'zu groß für dieses Blatt'}"${dis}>${scaleText(s)}</button>`;
          }).join('')}</div></div>
        <div class="drw-actions">
          <button type="button" class="btn small" data-drw="best"${dis} title="Größten Maßstab wählen, der auf dieses Blatt passt">Maßstab passend</button>
          <button type="button" class="btn small" data-drw="suggest"${dis} title="Kleinstes Blatt, auf das die Anlage mindestens 1:100 passt">Blatt + Maßstab vorschlagen</button>
        </div>
      </section>
      <section>
        <h3>Draufsicht</h3>
        <div class="drw-row"><span>Förderrichtung</span>
          <div class="drw-seg" role="group" aria-label="Ausrichtung">
            <button type="button" data-drw-rot="90" aria-pressed="${rot() === 90}"${dis} title="Förderrichtung (Y) zeigt nach rechts">→ rechts</button>
            <button type="button" data-drw-rot="0" aria-pressed="${rot() === 0}"${dis} title="Förderrichtung (Y) zeigt nach oben">↑ oben</button>
          </div></div>
        <p class="small ${ok ? 'muted' : 'drw-warn'}">${size
          ? `Ansicht ${mm(size.w)} × ${mm(size.h)} mm auf dem Blatt${ok ? '' : ' – passt nicht aufs Blatt. Größeres Format oder kleineren Maßstab wählen.'}`
          : top ? 'Keine Kanten gefunden.' : 'Noch keine Maschinen in der Anlage.'}</p>
        <p class="muted small">Ansicht verschieben: auf dem Blatt anfassen und ziehen.</p>
        <div class="drw-actions">
          <button type="button" class="btn small" data-drw="center"${dis}>Mittig setzen</button>
          <button type="button" class="btn small" data-drw="recalc" title="Linien neu aus dem 3D-Modell berechnen">↻ Neu berechnen</button>
        </div>
      </section>
      <section>
        <h3>Schriftkopf</h3>
        <p class="muted small">Leer lassen = automatisch aus den Verkaufs-Infos (grau angezeigt).</p>
        ${TITLE_FIELDS.map((x) => `<label class="drw-field"><span>${esc(x.label)}</span>
          <input type="text" data-drw-title="${x.key}" value="${esc(doc.title[x.key] ?? '')}" placeholder="${esc(o.autoTitle[x.key] ?? '')}"${dis} /></label>`).join('')}
        <p class="muted small">Maßstab und Format kommen vom Blatt. Im Kopf steht: ${esc(t.plant || '–')}.</p>
      </section>`;
  }

  // ---------- Speichern ----------
  let saveTimer = 0;
  function changed(redrawSide = true) {
    drawSheet();
    if (redrawSide) drawSide();
    if (o.readOnly) return;
    status.textContent = 'Änderungen …';
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(async () => {
      try { await saveDrawing(doc); if (!closed) status.textContent = 'Gespeichert'; }
      catch (e) { status.textContent = 'Nicht gespeichert'; toast(`Zeichnung nicht gespeichert: ${(e as Error).message}`, 'err'); }
    }, 600);
  }
  async function flush() {
    if (!saveTimer || o.readOnly) return;
    clearTimeout(saveTimer); saveTimer = 0;
    try { await saveDrawing(doc); } catch { /* Meldung kam schon */ }
  }

  // ---------- Bedienung ----------
  side.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.matches('[data-drw-format]')) { doc.format = t.value; changed(); fitCam(); }
  });
  let titleTimer = 0;
  side.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (!t.matches('[data-drw-title]')) return;
    const k = t.dataset.drwTitle!;
    if (t.value.trim()) doc.title[k] = t.value; else delete doc.title[k];
    clearTimeout(titleTimer);
    titleTimer = window.setTimeout(() => changed(false), 150);
  });
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b || b.disabled) return;
    if (b.dataset.drwScale) { doc.scale = Number(b.dataset.drwScale); changed(); return; }
    if (b.dataset.drwRot) { doc.rot = b.dataset.drwRot === '90' ? 90 : 0; doc.view = null; changed(); return; }
    const box = rotBox();
    switch (b.dataset.drw) {
      case 'close': close(); break;
      case 'fit': fitCam(); break;
      case 'pdf': void pdf(b); break;
      case 'best': if (box) { doc.scale = bestScale(fmt(), box); changed(); } break;
      case 'suggest': if (box) { Object.assign(doc, suggestSheet(box)); doc.view = null; changed(); fitCam(); } break;
      case 'center': doc.view = null; changed(); break;
      case 'recalc': void compute(); break;
    }
  });

  async function pdf(b: HTMLButtonElement) {
    b.disabled = true;
    toast('PDF wird erstellt …');
    try {
      const { downloadDrawingPdf } = await import('./drawing-pdf');
      const t = titleValues(o.autoTitle, doc.title);
      const name = `Zeichnung ${[t.layout, o.plantName].filter(Boolean).join(' ')} ${doc.format} ${scaleText(doc.scale).replace(':', '-')}`
        .replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
      await downloadDrawingPdf(fmt(), sheet(), `${name}.pdf`);
      toast('Zeichnung heruntergeladen.', 'ok');
    } catch (e) {
      toast(`PDF fehlgeschlagen: ${(e as Error).message}`, 'err');
    } finally { b.disabled = false; }
  }

  // Ziehen (Ansicht verschieben oder Blatt schieben), Mausrad/zwei Finger zoomen
  const toSheet = (cx: number, cy: number) => {
    const m = svg?.getScreenCTM();
    if (!m || !svg) return { x: 0, y: 0 };
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };
  const pts = new Map<number, { x: number; y: number }>();
  let drag: { kind: 'view'; start: { x: number; y: number }; from: { x: number; y: number }; moved: boolean } | { kind: 'pan'; last: { x: number; y: number } } | null = null;
  let pinch: { dist: number; w: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (!svg || e.button > 0) return;
    canvas.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), w: cam.w };
      drag = null;
      return;
    }
    const onView = (e.target as Element).closest('[data-view]');
    const g = geometry();
    if (onView && g && !o.readOnly) {
      const f = fmt();
      const from = doc.view ?? autoViewCenter(f, viewSize(g.box, doc.scale));
      drag = { kind: 'view', start: toSheet(e.clientX, e.clientY), from: { ...from }, moved: false };
      canvas.classList.add('moving');
    } else drag = { kind: 'pan', last: { x: e.clientX, y: e.clientY } };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > 10) { cam.w = clampW(pinch.w * (pinch.dist / d)); applyCam(); }
      return;
    }
    if (!drag || !svg) return;
    if (drag.kind === 'pan') {
      const r = canvas.getBoundingClientRect();
      const k = cam.w / r.width;
      cam.x -= (e.clientX - drag.last.x) * k; cam.y -= (e.clientY - drag.last.y) * k;
      drag.last = { x: e.clientX, y: e.clientY };
      applyCam();
      return;
    }
    const p = toSheet(e.clientX, e.clientY);
    const nx = Math.round(drag.from.x + p.x - drag.start.x), ny = Math.round(drag.from.y + p.y - drag.start.y);
    drag.moved = true;
    doc.view = { x: nx, y: ny };
    const dx = nx - drag.from.x, dy = ny - drag.from.y;
    svg.querySelector('[data-view]')?.setAttribute('transform', `translate(${nx} ${ny})`);
    svg.querySelectorAll('[data-label]').forEach((t) => t.setAttribute('transform', `translate(${dx} ${dy})`));
  });
  const up = (e: PointerEvent) => {
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (drag?.kind === 'view' && drag.moved) changed(false);
    if (!pts.size) { drag = null; canvas.classList.remove('moving'); }
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  const clampW = (w: number) => Math.min(Math.max(w, 20), Math.max(fmt().w, fmt().h) * 4);
  canvas.addEventListener('wheel', (e) => {
    if (!svg) return;
    e.preventDefault();
    const p = toSheet(e.clientX, e.clientY);
    const k = Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
    const w = clampW(cam.w * k);
    const f = w / cam.w;
    cam = { x: p.x + (cam.x - p.x) * f, y: p.y + (cam.y - p.y) * f, w };
    applyCam();
  }, { passive: false });
  const ro = new ResizeObserver(() => applyCam());
  ro.observe(canvas);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !(e.target as HTMLElement).closest('input, select')) { e.stopPropagation(); close(); }
  };
  document.addEventListener('keydown', onKey, true);

  // ---------- Laden ----------
  async function compute() {
    busy.hidden = false;
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
    try {
      top = await o.computeTop();
    } catch (e) {
      top = null;
      toast(`Draufsicht fehlgeschlagen: ${(e as Error).message}`, 'err');
    }
    cacheKey = '';
    if (closed) return;
    busy.hidden = true;
    drawSheet(); drawSide();
  }

  void (async () => {
    status.textContent = 'Lädt …';
    let stored: DrawingDoc | null = null;
    try { stored = await loadDrawing(o.projectId); } catch (e) { toast(`Zeichnung nicht geladen: ${(e as Error).message}`, 'err'); }
    if (closed) return;
    status.textContent = stored ? 'Gespeicherter Stand' : 'Neue Zeichnung';
    drawSheet(); fitCam(); drawSide();
    await compute();
    if (closed) return;
    if (stored) doc = { ...newDrawingDoc(o.projectId), ...stored, title: { ...(stored.title ?? {}) } };
    else if (current()) {
      // neue Zeichnung: Ausrichtung, Blatt und Maßstab passend vorschlagen
      const box = current()!.box;
      doc.rot = autoRot(box);
      Object.assign(doc, suggestSheet(rotateTop(new Float32Array(0), box, doc.rot).box));
      if (!o.readOnly) changed();
    }
    cacheKey = '';
    drawSheet(); fitCam(); drawSide();
  })();

  function close() {
    if (closed) return;
    void flush();
    closed = true;
    ro.disconnect();
    document.removeEventListener('keydown', onKey, true);
    el.remove();
    o.onClose?.();
  }
  return close;
}
