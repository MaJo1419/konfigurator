import { PLANE_AXES, polyArea, polySelfCrossing, sketchOutline, type PaAxis, type PaSketch } from '@/domain/generators/pa';
import { openDialog } from '@/ui/dialog';
import { esc } from '@/ui/dom';

/**
 * 0.115 Skizzen-Zeichner für Extrusionen (Admin, PA-Editor und „Baustein selbst bauen“).
 * Ein geschlossener Umriss in mm: Linienzug klicken, Freihand ziehen, Rechteck oder Kreis aufziehen.
 * Punkte ziehen (Raster), an einer Kante ziehen = neuer Punkt, Entf löscht den gewählten Punkt.
 * Jede Ecke kann eine Rundung (Radius) bekommen; Kreis = Quadrat mit Rundung = halbe Seite.
 * Leere Fläche ziehen = Ansicht schieben, Mausrad = zoomen. Daneben die Punkte als Tabelle zum genauen Eintippen.
 */

type Pt = [number, number];
type Tool = 'move' | 'line' | 'free' | 'rect' | 'circle';

const AXIS_NAME: Record<PaAxis, string> = { x: 'X quer', y: 'Y Förderrichtung', z: 'Z hoch' };
const GRIDS = [1, 5, 10, 25, 50, 100];
const TOOLS: { id: Tool; icon: string; label: string; hint: string }[] = [
  { id: 'move', icon: '✥', label: 'Bearbeiten', hint: 'Punkt ziehen = verschieben, an einer Kante ziehen = neuer Punkt, leere Fläche ziehen = Ansicht schieben. Entf löscht den gewählten Punkt.' },
  { id: 'line', icon: '✎', label: 'Linienzug', hint: 'Punkt für Punkt klicken. Klick auf den ersten Punkt (oder „Fertig“) schließt den Umriss.' },
  { id: 'free', icon: '〰', label: 'Freihand', hint: 'Gedrückt halten und zeichnen. Beim Loslassen wird der Umriss geschlossen und vereinfacht.' },
  { id: 'rect', icon: '▭', label: 'Rechteck', hint: 'Von einer Ecke zur gegenüberliegenden ziehen.' },
  { id: 'circle', icon: '◯', label: 'Kreis', hint: 'Von der Mitte nach außen ziehen.' },
];
const r1 = (x: number) => Math.round(x * 10) / 10;
const fmt = (x: number) => (Math.round(x * 10) / 10).toLocaleString('de-DE');

export function openSketchEditor(start: PaSketch, done: (s: PaSketch) => void): void {
  let pts: Pt[] = start.pts.map((p) => [p[0], p[1]]);
  let rad: number[] = pts.map((_, i) => Math.max(0, Number(start.r?.[i]) || 0));
  const ax = PLANE_AXES[start.plane] ?? PLANE_AXES.xy;
  let tool: Tool = pts.length >= 3 ? 'move' : 'line';
  let grid = 10;
  let sel = -1;
  /** offener Linienzug (noch nicht geschlossen) */
  let draft: Pt[] | null = null;
  let hover: Pt | null = null;
  const undo: { pts: Pt[]; rad: number[] }[] = [];
  const snapshot = () => { undo.push({ pts: pts.map((p) => [...p] as Pt), rad: [...rad] }); if (undo.length > 100) undo.shift(); };

  const dlg = openDialog({
    title: 'Skizze zeichnen',
    wide: true,
    submitLabel: 'Übernehmen',
    body: `<div class="sk">
      <div class="sk-bar" role="toolbar" aria-label="Werkzeuge">
        ${TOOLS.map((t) => `<button type="button" class="btn small" data-tool="${t.id}" aria-pressed="false" title="${esc(t.hint)}">${t.icon} ${t.label}</button>`).join('')}
        <span class="sk-sep"></span>
        <label class="sk-grid">Raster <select data-grid>${GRIDS.map((g) => `<option value="${g}" ${g === grid ? 'selected' : ''}>${g} mm</option>`).join('')}</select></label>
        <button type="button" class="btn small" data-act="undo" title="Rückgängig (Strg+Z)">↶</button>
        <button type="button" class="btn small" data-act="fit" title="Ganze Skizze zeigen">⤢</button>
        <button type="button" class="btn small" data-act="zoom-in" title="Vergrößern">＋</button>
        <button type="button" class="btn small" data-act="zoom-out" title="Verkleinern">−</button>
        <button type="button" class="btn small" data-act="clear" title="Alles löschen und neu zeichnen">🗑 Neu</button>
      </div>
      <p class="muted small" data-hint></p>
      <div class="sk-main">
        <div class="sk-canvas" data-canvas><svg data-svg aria-label="Zeichenfläche"></svg>
          <button type="button" class="btn small primary-inline sk-finish" data-act="finish" hidden>✓ Fertig (schließen)</button>
          <span class="sk-cursor small" data-cursor></span></div>
        <div class="sk-side">
          <div class="table-scroll sk-table" data-table></div>
          <p class="small" data-info></p>
        </div>
      </div>
    </div>`,
    onSubmit: () => {
      if (draft && draft.length >= 3) closeDraft();
      if (pts.length < 3) throw new Error('Der Umriss braucht mindestens 3 Punkte.');
      if (Math.abs(polyArea(pts)) < 1) throw new Error('Der Umriss hat keine Fläche.');
      if (polySelfCrossing(pts)) throw new Error('Kanten des Umrisses kreuzen sich. Bitte Punkte so verschieben, dass sich nichts überschneidet.');
      const r = rad.map((x) => Math.round(x * 10) / 10);
      done({ ...start, pts: pts.map(([u, v]) => [Math.round(u * 10) / 10, Math.round(v * 10) / 10]), ...(r.some((x) => x > 0) ? { r } : { r: undefined }) });
    },
  });
  dlg.classList.add('sk-dlg');
  const svg = dlg.querySelector<SVGSVGElement>('[data-svg]')!;
  const canvas = dlg.querySelector<HTMLElement>('[data-canvas]')!;
  const table = dlg.querySelector<HTMLElement>('[data-table]')!;
  const info = dlg.querySelector<HTMLElement>('[data-info]')!;
  const hint = dlg.querySelector<HTMLElement>('[data-hint]')!;
  const finishBtn = dlg.querySelector<HTMLButtonElement>('[data-act=finish]')!;
  const cursorOut = dlg.querySelector<HTMLElement>('[data-cursor]')!;

  // ---------- Ansicht: Mitte in mm, Maßstab Pixel je mm ----------
  let cx = 0, cy = 0, k = 1, W = 600, H = 420;
  const toScr = ([u, v]: Pt): Pt => [W / 2 + (u - cx) * k, H / 2 - (v - cy) * k];
  const toMm = (x: number, y: number): Pt => [cx + (x - W / 2) / k, cy - (y - H / 2) / k];
  const snap = (p: Pt): Pt => [Math.round(p[0] / grid) * grid + 0, Math.round(p[1] / grid) * grid + 0];
  const fit = () => {
    const all = draft ? [...pts, ...draft] : pts;
    if (!all.length) { cx = 0; cy = 0; k = Math.min(W, H) / 1000; return; }
    let u0 = Math.min(0, ...all.map((p) => p[0])), u1 = Math.max(0, ...all.map((p) => p[0]));
    let v0 = Math.min(0, ...all.map((p) => p[1])), v1 = Math.max(0, ...all.map((p) => p[1]));
    if (u1 - u0 < 20) { u0 -= 10; u1 += 10; }
    if (v1 - v0 < 20) { v0 -= 10; v1 += 10; }
    cx = (u0 + u1) / 2; cy = (v0 + v1) / 2;
    k = Math.min((W * 0.8) / (u1 - u0), (H * 0.8) / (v1 - v0));
  };

  // ---------- Zeichnen ----------
  const gridLines = () => {
    // Linienabstand so, dass mindestens 14 px dazwischen liegen (1-2-5-Reihe), jede 5. Linie kräftiger
    const nice = [1, 2, 5];
    let step = 1;
    for (let e = 0; e < 7; e++) { const m = nice.find((n) => n * 10 ** e * k >= 14); if (m) { step = m * 10 ** e; break; } }
    const [u0, v1] = toMm(0, 0), [u1, v0] = toMm(W, H);
    let out = '';
    for (let u = Math.ceil(u0 / step) * step; u <= u1; u += step) {
      const [x] = toScr([u, 0]);
      out += `<line x1="${x}" y1="0" x2="${x}" y2="${H}" class="${Math.round(u / step) % 5 === 0 ? 'sk-g2' : 'sk-g1'}"/>`;
    }
    for (let v = Math.ceil(v0 / step) * step; v <= v1; v += step) {
      const [, y] = toScr([0, v]);
      out += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" class="${Math.round(v / step) % 5 === 0 ? 'sk-g2' : 'sk-g1'}"/>`;
    }
    const [ox, oy] = toScr([0, 0]);
    out += `<line x1="${ox}" y1="0" x2="${ox}" y2="${H}" class="sk-axis"/><line x1="0" y1="${oy}" x2="${W}" y2="${oy}" class="sk-axis"/>`;
    out += `<text x="${W - 6}" y="${Math.min(H - 6, Math.max(14, oy - 6))}" text-anchor="end" class="sk-axt">${AXIS_NAME[ax.u]} →</text>`;
    out += `<text x="${Math.min(W - 6, Math.max(6, ox + 6))}" y="14" class="sk-axt">↑ ${AXIS_NAME[ax.v]}</text>`;
    out += `<text x="${W - 6}" y="${H - 6}" text-anchor="end" class="sk-axt muted">Raster ${fmt(step)} mm</text>`;
    return out;
  };
  const render = () => {
    const outline = pts.length >= 3 ? sketchOutline(pts, rad, 12) : [];
    const poly = (list: Pt[]) => list.map((p) => toScr(p).map((n) => n.toFixed(1)).join(',')).join(' ');
    const crossing = pts.length >= 4 && polySelfCrossing(pts);
    let s = gridLines();
    if (outline.length) s += `<polygon points="${poly(outline)}" class="sk-shape${crossing ? ' bad' : ''}"/>`;
    // Eckpunkte ohne Rundung blass dazu, damit man sieht, wo die Ecke liegt
    if (rad.some((r) => r > 0) && pts.length >= 3) s += `<polygon points="${poly(pts)}" class="sk-ghost"/>`;
    if (draft) {
      const line = hover ? [...draft, hover] : draft;
      s += `<polyline points="${poly(line)}" class="sk-draft"/>`;
      draft.forEach((p, i) => { const [x, y] = toScr(p); s += `<circle cx="${x}" cy="${y}" r="${i === 0 ? 7 : 4}" class="sk-pt${i === 0 ? ' first' : ''}"/>`; });
    }
    if (!draft) {
      pts.forEach((p, i) => {
        const [x, y] = toScr(p);
        s += `<circle cx="${x}" cy="${y}" r="${i === sel ? 7 : 5}" class="sk-pt${i === sel ? ' on' : ''}"/>`;
        if (pts.length <= 40) s += `<text x="${x + 8}" y="${y - 8}" class="sk-num">${i + 1}</text>`;
      });
    }
    if (preview) s += preview;
    const [ox, oy] = toScr([0, 0]);
    s += `<circle cx="${ox}" cy="${oy}" r="4" class="sk-origin"/>`;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = s;
  };
  let preview = '';

  const drawTable = () => {
    if (!pts.length) { table.innerHTML = '<p class="muted small">Noch kein Umriss. Wähle oben ein Werkzeug und zeichne.</p>'; }
    else {
      table.innerHTML = `<table class="gen-table sk-pts"><thead><tr><th>Nr</th><th>${esc(ax.u.toUpperCase())} mm</th><th>${esc(ax.v.toUpperCase())} mm</th><th title="Rundung der Ecke (Radius)">Rundung</th><th></th></tr></thead>
      <tbody>${pts.map((p, i) => `<tr data-i="${i}"${i === sel ? ' class="on"' : ''}><td class="c"><button type="button" class="sk-nr" data-pick="${i}">${i + 1}</button></td>
        <td><input type="number" inputmode="decimal" step="any" data-c="0" value="${r1(p[0])}" aria-label="Punkt ${i + 1} ${ax.u.toUpperCase()}"/></td>
        <td><input type="number" inputmode="decimal" step="any" data-c="1" value="${r1(p[1])}" aria-label="Punkt ${i + 1} ${ax.v.toUpperCase()}"/></td>
        <td><input type="number" inputmode="decimal" step="any" min="0" data-c="r" value="${rad[i] || ''}" placeholder="0" aria-label="Punkt ${i + 1} Rundung"/></td>
        <td class="c"><button type="button" class="icon-btn" data-del="${i}" title="Punkt löschen" aria-label="Punkt ${i + 1} löschen">🗑</button></td></tr>`).join('')}</tbody></table>`;
    }
    drawInfo();
  };
  const drawInfo = () => {
    if (pts.length < 3) { info.textContent = pts.length ? 'Mindestens 3 Punkte nötig.' : ''; info.className = 'small muted'; return; }
    const o = sketchOutline(pts, rad);
    const us = o.map((p) => p[0]), vs = o.map((p) => p[1]);
    const crossing = polySelfCrossing(pts);
    info.className = `small ${crossing ? 'warn-text' : 'muted'}`;
    info.textContent = crossing ? '⚠ Kanten kreuzen sich – so lässt sich der Umriss nicht ziehen.'
      : `${pts.length} Punkte · ${fmt(Math.max(...us) - Math.min(...us))} × ${fmt(Math.max(...vs) - Math.min(...vs))} mm (${ax.u.toUpperCase()} × ${ax.v.toUpperCase()}) · Fläche ${fmt(Math.abs(polyArea(o)) / 100)} cm²`;
  };
  const setTool = (t: Tool) => {
    if (draft && t !== 'line') { if (draft.length >= 3) closeDraft(); else draft = null; }
    tool = t;
    dlg.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
    hint.textContent = TOOLS.find((x) => x.id === t)!.hint;
    canvas.dataset.tool = t;
    finishBtn.hidden = !draft;
    render();
  };
  const all = () => { render(); drawTable(); finishBtn.hidden = !draft; };
  const closeDraft = () => {
    if (!draft) return;
    if (draft.length >= 3) { snapshot(); pts = draft; rad = pts.map(() => 0); sel = -1; }
    draft = null; hover = null;
    tool = 'move';
    setTool('move');
    all();
  };

  // ---------- Maus / Finger ----------
  type Drag = { kind: 'pt'; i: number; moved: boolean } | { kind: 'pan'; x: number; y: number; cx: number; cy: number } | { kind: 'free'; list: Pt[] } | { kind: 'rect' | 'circle'; a: Pt; b: Pt };
  let drag: Drag | null = null;
  const local = (e: PointerEvent): Pt => { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const near = (x: number, y: number, list: Pt[], px = 10) => {
    let best = -1, d = px;
    list.forEach((p, i) => { const [sx, sy] = toScr(p); const dd = Math.hypot(sx - x, sy - y); if (dd < d) { d = dd; best = i; } });
    return best;
  };
  /** nächste Kante (Index des Anfangspunkts) und Fußpunkt in mm */
  const nearEdge = (x: number, y: number): { i: number; p: Pt } | null => {
    let best: { i: number; p: Pt } | null = null, d = 9;
    for (let i = 0; i < pts.length; i++) {
      const a = toScr(pts[i]), b = toScr(pts[(i + 1) % pts.length]);
      const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
      if (L2 < 1) continue;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L2));
      const dd = Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y);
      if (dd < d) { d = dd; best = { i, p: toMm(a[0] + t * dx, a[1] + t * dy) }; }
    }
    return best;
  };
  const showCursor = (p: Pt | null) => { cursorOut.textContent = p ? `${ax.u.toUpperCase()} ${fmt(p[0])} · ${ax.v.toUpperCase()} ${fmt(p[1])} mm` : ''; };

  svg.addEventListener('pointerdown', (e) => {
    if (e.button === 1 || e.button === 2) { drag = { kind: 'pan', x: e.clientX, y: e.clientY, cx, cy }; svg.setPointerCapture(e.pointerId); return; }
    if (e.button !== 0) return;
    const [x, y] = local(e);
    const m = snap(toMm(x, y));
    svg.setPointerCapture(e.pointerId);
    switch (tool) {
      case 'move': {
        const i = near(x, y, pts);
        if (i >= 0) { snapshot(); sel = i; drag = { kind: 'pt', i, moved: false }; all(); return; }
        const ed = nearEdge(x, y);
        if (ed) { snapshot(); const p = snap(ed.p); pts.splice(ed.i + 1, 0, p); rad.splice(ed.i + 1, 0, 0); sel = ed.i + 1; drag = { kind: 'pt', i: sel, moved: true }; all(); return; }
        sel = -1;
        drag = { kind: 'pan', x: e.clientX, y: e.clientY, cx, cy };
        all();
        return;
      }
      case 'line': {
        if (!draft) { draft = [m]; finishBtn.hidden = false; render(); return; }
        if (draft.length >= 3 && near(x, y, [draft[0]], 12) === 0) { closeDraft(); return; }
        const last = draft[draft.length - 1];
        if (last[0] !== m[0] || last[1] !== m[1]) draft.push(m);
        render();
        return;
      }
      case 'free': drag = { kind: 'free', list: [toMm(x, y)] }; return;
      case 'rect': case 'circle': drag = { kind: tool, a: m, b: m }; return;
    }
  });
  svg.addEventListener('pointermove', (e) => {
    const [x, y] = local(e);
    const raw = toMm(x, y), m = snap(raw);
    showCursor(tool === 'free' ? raw : m);
    if (!drag) {
      if (tool === 'line' && draft) { hover = m; render(); }
      return;
    }
    switch (drag.kind) {
      case 'pan': cx = drag.cx - (e.clientX - drag.x) / k; cy = drag.cy + (e.clientY - drag.y) / k; render(); return;
      case 'pt': pts[drag.i] = m; drag.moved = true; render(); drawInfo(); return;
      case 'free': {
        const last = toScr(drag.list[drag.list.length - 1]);
        if (Math.hypot(last[0] - x, last[1] - y) >= 3) drag.list.push(raw);
        preview = `<polyline points="${drag.list.map((p) => toScr(p).join(',')).join(' ')}" class="sk-draft"/>`;
        render(); return;
      }
      case 'rect': case 'circle': {
        drag.b = m;
        let list: Pt[];
        if (drag.kind === 'rect') list = rectPts(drag.a, drag.b);
        else { const c = circlePts(drag.a, drag.b); list = sketchOutline(c.pts, c.pts.map(() => c.r), 12); }
        preview = `<polygon points="${list.map((p) => toScr(p).join(',')).join(' ')}" class="sk-draft"/>`;
        render(); return;
      }
    }
  });
  const end = () => {
    const d = drag;
    drag = null;
    preview = '';
    if (!d) return;
    if (d.kind === 'pt') { if (!d.moved) undo.pop(); all(); return; }
    if (d.kind === 'free') {
      const tol = Math.max(4 / k, 1);
      let list = simplify(d.list, tol).map((p) => [Math.round(p[0]), Math.round(p[1])] as Pt);
      // letzter Punkt doppelt zum ersten → weg
      if (list.length > 3) { const a = list[0], b = list[list.length - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < tol * 3) list = list.slice(0, -1); }
      if (list.length >= 3 && Math.abs(polyArea(list)) > 1) { snapshot(); pts = list; rad = pts.map(() => 0); sel = -1; setTool('move'); }
      all(); return;
    }
    if (d.kind === 'rect' || d.kind === 'circle') {
      if (d.a[0] === d.b[0] && d.a[1] === d.b[1]) { render(); return; }
      if (d.kind === 'rect') {
        if (d.a[0] === d.b[0] || d.a[1] === d.b[1]) { render(); return; }
        snapshot(); pts = rectPts(d.a, d.b); rad = [0, 0, 0, 0];
      } else {
        const c = circlePts(d.a, d.b);
        snapshot(); pts = c.pts; rad = pts.map(() => c.r);
      }
      sel = -1; setTool('move'); all();
    }
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('pointerleave', () => { if (!drag) { hover = null; showCursor(null); if (draft) render(); } });
  svg.addEventListener('contextmenu', (e) => e.preventDefault());
  svg.addEventListener('dblclick', () => { if (tool === 'line' && draft && draft.length >= 3) closeDraft(); });
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [x, y] = local(e as unknown as PointerEvent);
    const before = toMm(x, y);
    k = Math.max(0.005, Math.min(200, k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    const after = toMm(x, y);
    cx += before[0] - after[0]; cy += before[1] - after[1];
    render();
  }, { passive: false });

  // ---------- Tabelle ----------
  table.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    const i = Number(t.closest<HTMLElement>('[data-i]')?.dataset.i);
    if (!Number.isInteger(i) || !pts[i]) return;
    const n = Number(t.value.replace(',', '.'));
    if (t.dataset.c === 'r') { rad[i] = Number.isFinite(n) ? Math.max(0, n) : 0; }
    else if (Number.isFinite(n) && t.value.trim() !== '') pts[i][Number(t.dataset.c)] = n;
    else return;
    render(); drawInfo();
  });
  // Enter in der Tabelle soll das Fenster nicht schließen
  table.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLElement).blur(); } });
  table.addEventListener('focusin', (e) => {
    const t = e.target as HTMLElement;
    const i = Number(t.closest<HTMLElement>('[data-i]')?.dataset.i);
    if (Number.isInteger(i) && i !== sel) { snapshot(); sel = i; render(); table.querySelectorAll('tr[data-i]').forEach((r) => r.classList.toggle('on', Number((r as HTMLElement).dataset.i) === sel)); }
  });
  table.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-del],[data-pick]');
    if (!b) return;
    e.preventDefault();
    if (b.dataset.pick !== undefined) { sel = Number(b.dataset.pick); all(); return; }
    const i = Number(b.dataset.del);
    snapshot(); pts.splice(i, 1); rad.splice(i, 1); sel = -1; all();
  });

  // ---------- Knöpfe und Tasten ----------
  dlg.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tool],[data-act]');
    if (!b || !dlg.contains(b)) return;
    e.preventDefault();
    if (b.dataset.tool) { setTool(b.dataset.tool as Tool); return; }
    switch (b.dataset.act) {
      case 'undo': doUndo(); return;
      case 'fit': fit(); render(); return;
      case 'zoom-in': k = Math.min(200, k * 1.4); render(); return;
      case 'zoom-out': k = Math.max(0.005, k / 1.4); render(); return;
      case 'clear': if (pts.length && !confirm('Umriss löschen und neu zeichnen?')) return; snapshot(); pts = []; rad = []; draft = null; sel = -1; setTool('line'); all(); return;
      case 'finish': if (draft && draft.length >= 3) closeDraft(); else { draft = null; all(); } return;
    }
  });
  const doUndo = () => {
    if (draft) { draft.pop(); if (!draft.length) draft = null; all(); return; }
    const u = undo.pop();
    if (!u) return;
    pts = u.pts; rad = u.rad; sel = -1; all();
  };
  dlg.querySelector<HTMLSelectElement>('[data-grid]')!.addEventListener('change', (e) => { grid = Number((e.target as HTMLSelectElement).value) || 10; });
  dlg.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'SELECT') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel >= 0 && !draft) { e.preventDefault(); snapshot(); pts.splice(sel, 1); rad.splice(sel, 1); sel = -1; all(); return; }
    if (e.key === 'Enter' && draft) { e.preventDefault(); closeDraft(); return; }
    // Esc beim Zeichnen bricht nur den Linienzug ab, nicht das Fenster
    if (e.key === 'Escape' && draft) { e.preventDefault(); e.stopPropagation(); draft = null; hover = null; all(); }
  }, true);

  const resize = () => {
    const r = canvas.getBoundingClientRect();
    if (r.width < 10) return;
    const first = W === 600 && H === 420 && !svg.dataset.ready;
    W = Math.round(r.width); H = Math.round(r.height);
    if (first) { svg.dataset.ready = '1'; fit(); }
    render();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  dlg.addEventListener('close', () => ro.disconnect());
  setTool(tool);
  drawTable();
  requestAnimationFrame(resize);
}

function rectPts(a: Pt, b: Pt): Pt[] {
  const [u0, u1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])], [v0, v1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
}

/** Kreis = Quadrat um die Mitte, jede Ecke mit Rundung = Radius (ergibt einen echten Kreis) */
function circlePts(c: Pt, b: Pt): { pts: Pt[]; r: number } {
  const r = Math.max(1, Math.round(Math.hypot(b[0] - c[0], b[1] - c[1]) * 10) / 10);
  return { pts: [[c[0] - r, c[1] - r], [c[0] + r, c[1] - r], [c[0] + r, c[1] + r], [c[0] - r, c[1] + r]], r };
}

/** Linienzug vereinfachen (Ramer-Douglas-Peucker), tol in mm */
function simplify(list: Pt[], tol: number): Pt[] {
  if (list.length < 3) return list;
  const keep = new Uint8Array(list.length);
  keep[0] = 1; keep[list.length - 1] = 1;
  const stack: [number, number][] = [[0, list.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const A = list[a], B = list[b];
    const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
    let best = -1, d = tol;
    for (let i = a + 1; i < b; i++) {
      const P = list[i];
      const dd = L < 1e-9 ? Math.hypot(P[0] - A[0], P[1] - A[1]) : Math.abs(dy * P[0] - dx * P[1] + B[0] * A[1] - B[1] * A[0]) / L;
      if (dd > d) { d = dd; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return list.filter((_, i) => keep[i]);
}

/** Kleine Vorschau einer Skizze als SVG (für die Einstellungen im PA-Editor) */
export function sketchThumb(s: PaSketch | undefined, w = 160, h = 100): string {
  if (!s || s.pts.length < 3) return `<svg class="sk-thumb" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><text x="${w / 2}" y="${h / 2}" text-anchor="middle" class="sk-axt">noch keine Skizze</text></svg>`;
  const o = sketchOutline(s.pts, s.r, 8);
  const us = o.map((p) => p[0]), vs = o.map((p) => p[1]);
  const u0 = Math.min(0, ...us), u1 = Math.max(0, ...us), v0 = Math.min(0, ...vs), v1 = Math.max(0, ...vs);
  const k = Math.min((w - 16) / Math.max(1, u1 - u0), (h - 16) / Math.max(1, v1 - v0));
  const X = (u: number) => 8 + (u - u0) * k + ((w - 16) - (u1 - u0) * k) / 2;
  const Y = (v: number) => h - 8 - (v - v0) * k - ((h - 16) - (v1 - v0) * k) / 2;
  const bad = polySelfCrossing(s.pts);
  return `<svg class="sk-thumb" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
    <polygon points="${o.map(([u, v]) => `${X(u).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}" class="sk-shape${bad ? ' bad' : ''}"/>
    <circle cx="${X(0)}" cy="${Y(0)}" r="3" class="sk-origin"/></svg>`;
}
