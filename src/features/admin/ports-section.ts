import { displayName, type Asset } from '@/domain/catalog';
import { nameMatches } from '@/domain/rules';
import { cleanPortDef, overlaps, PORT_DIRS, type Port, type PortDef, type V3 } from '@/domain/ports';
import { esc, num } from '@/ui/dom';
import type { Viewer } from '@/render3d/viewer';

/**
 * Reiter „Anschlusspunkte“ auf der Asset-Seite.
 * Zeigt automatische Punkte (Mitte jeder Seite), Punkte aus Solid Edge (DOCK…) und von Hand gesetzte.
 */
export function portsTabHtml(a: Asset, insertExtra = ''): string {
  return `<fieldset class="ports" data-ports>
    <legend>Anschlusspunkte</legend>
    <input type="hidden" name="ports-present" value="1" />
    <p class="muted small">Hier docken in der Anlage andere Elemente an. Die Pfeile in der 3D-Ansicht zeigen nach außen:
      <span class="port-key ins">orange = Einfügepunkt YE</span> <span class="port-key auto">grau = automatisch</span> <span class="port-key cad">lila = aus Solid Edge</span> <span class="port-key hand">grün = von Hand</span>.</p>
    <h3>Einfügepunkt (YE)</h3>
    <p class="muted small">Genau einer je Maschine, auf der Einlaufseite (YE, hinten). Mit diesem Punkt setzt die Maschine an eine andere an.
      Automatisch sitzt er in der Mitte der Einlaufkante unten; eine Verschiebung ab dort passt bei jeder Baulänge.
      Ganz frei setzen: Häkchen „Automatisch“ entfernen und X/Y/Z (mm vom Nullpunkt) eingeben – oder in der 3D-Ansicht „Messen“, Punkt anklicken und „als Einfügepunkt YE“.</p>
    <label class="check"><input type="checkbox" name="ins-auto" ${a.insert ? '' : 'checked'} /> Automatisch: Mitte der Einlaufkante, unten</label>
    <div data-ins-offset ${a.insert ? 'hidden' : ''}>
      <p class="muted small">Verschiebung ab dieser Stelle (mm):</p>
      <div class="port-row ins-row">
        ${(['X', 'Y', 'Z'] as const).map((ax, k) => `<label class="xyz ${ax.toLowerCase()}">${ax}<input name="ins-off-${ax.toLowerCase()}" type="number" inputmode="decimal" step="any" value="${a.insertOffset?.[k] ?? 0}" /></label>`).join('')}
      </div>
    </div>
    <div class="port-row ins-row" data-ins-manual ${a.insert ? '' : 'hidden'}>
      ${(['X', 'Y', 'Z'] as const).map((ax, k) => `<label class="xyz ${ax.toLowerCase()}">${ax}<input name="ins-${ax.toLowerCase()}" type="number" inputmode="decimal" step="any" value="${a.insert ? a.insert[k] : ''}" /></label>`).join('')}
    </div>
    <div data-ports-ins class="port-list"></div>
    ${insertExtra}
    <h3>Anschlusspunkte</h3>
    <label class="check"><input type="checkbox" name="ports-auto" ${a.noAutoPorts ? '' : 'checked'} /> Automatische Punkte in der Mitte jeder Seite (vorne, links, rechts, oben, unten – hinten ist der Einfügepunkt YE)</label>
    <div data-ports-auto class="port-list"></div>
    <h3>Aus Solid Edge</h3>
    <div data-ports-cad class="port-list"></div>
    <h3>Von Hand</h3>
    <div data-ports-hand class="port-list">${(a.ports ?? []).map(handRowHtml).join('')}</div>
    <div class="row wrap">
      <button type="button" class="btn" data-add-port>＋ Punkt</button>
    </div>
    <p class="muted small">Tipp: In der 3D-Ansicht „Messen“ wählen, einen Punkt anklicken (rastet auf Ecken, Kantenmitten und Kreismitten ein) und „als Anschlusspunkt“ übernehmen. Änderungen mit „Speichern“ übernehmen.</p>
  </fieldset>`;
}

function handRowHtml(p: PortDef, i: number): string {
  const n = (k: 0 | 1 | 2, ax: string) => `<label class="xyz ${ax.toLowerCase()}">${ax}<input name="port-${ax.toLowerCase()}" type="number" inputmode="decimal" step="any" value="${p.pos[k]}" /></label>`;
  return `<div class="port-row" data-port-row>
    <label class="port-name">Name<input name="port-name" value="${esc(p.name)}" placeholder="Punkt ${i + 1}" /></label>
    ${n(0, 'X')}${n(1, 'Y')}${n(2, 'Z')}
    <label class="port-dir">Richtung<select name="port-dir">${PORT_DIRS.map((d) => `<option value="${d.id}" ${d.id === p.dir ? 'selected' : ''}>${esc(d.label)}</option>`).join('')}</select></label>
    <button type="button" class="icon-btn" data-remove-port aria-label="Punkt entfernen" title="Entfernen">✕</button>
  </div>`;
}

/** Von Hand gesetzte Punkte und Schalter aus dem Formular (undefined = Reiter nicht vorhanden) */
export function readPorts(d: FormData): { ports: PortDef[]; noAutoPorts: boolean; insert: V3 | undefined; insertOffset: V3 | undefined } | undefined {
  if (!d.get('ports-present')) return undefined;
  const names = d.getAll('port-name').map(String);
  const xs = d.getAll('port-x'), ys = d.getAll('port-y'), zs = d.getAll('port-z'), dirs = d.getAll('port-dir').map(String);
  const ports = names.map((name, i) => cleanPortDef({ name, pos: [num(xs[i]), num(ys[i]), num(zs[i])], dir: dirs[i] }, i));
  const r1 = (v: FormDataEntryValue | null) => Math.round(num(v) * 10) / 10 + 0;
  const auto = d.get('ins-auto') !== null;
  const insert = auto ? undefined : [r1(d.get('ins-x')), r1(d.get('ins-y')), r1(d.get('ins-z'))] as V3;
  const off = [r1(d.get('ins-off-x')), r1(d.get('ins-off-y')), r1(d.get('ins-off-z'))] as V3;
  const insertOffset = auto && off.some((v) => v !== 0) ? off : undefined;
  return { ports, noAutoPorts: d.get('ports-auto') === null, insert, insertOffset };
}

/**
 * Verhalten: Punkte hinzufügen/entfernen, Listen und Pfeile live aktualisieren.
 * compute liefert aus den aktuellen Formularwerten alle Punkte (mit Quelle).
 */
export function bindPorts(form: HTMLFormElement, viewer: () => Viewer | null, compute: (hand: PortDef[], auto: boolean, insert: V3 | undefined, insertOffset: V3 | undefined) => Port[], catalog: Asset[] = []) {
  const box = form.querySelector<HTMLElement>('[data-ports]');
  let current: Port[] = [];
  if (!box) return { refresh: () => {}, add: (_p: [number, number, number]) => {}, setInsert: (_p: [number, number, number]) => {}, current: () => current };
  const insEl = box.querySelector<HTMLElement>('[data-ports-ins]')!;
  const insManual = box.querySelector<HTMLElement>('[data-ins-manual]')!;
  const insOffset = box.querySelector<HTMLElement>('[data-ins-offset]')!;
  const handEl = box.querySelector<HTMLElement>('[data-ports-hand]')!;
  const autoEl = box.querySelector<HTMLElement>('[data-ports-auto]')!;
  const cadEl = box.querySelector<HTMLElement>('[data-ports-cad]')!;
  const fmt = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  let all: Port[] = [];
  const line = (p: Port): string => {
    const same = overlaps(p, all);
    return `<div class="port-line"><span class="port-dot ${p.source}"></span><strong>${esc(p.name)}</strong>
    <span class="muted small">X ${fmt(p.pos[0])} · Y ${fmt(p.pos[1])} · Z ${fmt(p.pos[2])}</span>
    ${same.map((n) => `<span class="badge same" title="Liegt an derselben Stelle">= ${esc(n)}</span>`).join('')}${nameBadge(p)}</div>`;
  };
  /** grüne/lila Punkte: welche Maschinen passen automatisch über den Namen (0.043) */
  const nameBadge = (p: Port) => {
    if (p.source === 'auto' || p.source === 'ins') return '';
    const m = nameMatches(p.name, catalog, all.filter((o) => o !== p && (o.source === 'hand' || o.source === 'cad')).map((o) => o.name));
    if (!m.length) return '';
    const list = m.slice(0, 30).map((a) => displayName(a)).join('\n') + (m.length > 30 ? `\n… und ${m.length - 30} weitere` : '');
    return `<span class="badge ok" title="Passt automatisch (ohne Regel):\n${esc(list)}">passt automatisch: ${m.length} Maschine${m.length === 1 ? '' : 'n'}</span>`;
  };

  function refresh() {
    const r = readPorts(new FormData(form));
    if (!r) return;
    all = compute(r.ports, !r.noAutoPorts, r.insert, r.insertOffset);
    current = all;
    insManual.hidden = !r.insert;
    insOffset.hidden = !!r.insert;
    insEl.innerHTML = all.filter((p) => p.source === 'ins').map(line).join('');
    const auto = all.filter((p) => p.source === 'auto');
    const cad = all.filter((p) => p.source === 'cad');
    autoEl.innerHTML = auto.map(line).join('');
    autoEl.hidden = !auto.length;
    cadEl.innerHTML = cad.length ? cad.map(line).join('')
      : '<p class="muted small">Keine. In Solid Edge Koordinatensysteme anlegen, deren Name mit DOCK beginnt (z. B. DOCK_VORNE_1). Die Z-Achse zeigt nach außen. Sie werden beim Hochladen von STEP (oder GLB + STEP) übernommen.</p>';
    // hervorheben: Zeile mit Fokus
    const rows = [...handEl.querySelectorAll('[data-port-row]')];
    const hand = all.filter((p) => p.source === 'hand');
    rows.forEach((row, i) => {
      let hit = row.querySelector<HTMLElement>('[data-name-hit]');
      if (!hit) { row.insertAdjacentHTML('beforeend', '<span data-name-hit class="name-hit"></span>'); hit = row.querySelector<HTMLElement>('[data-name-hit]')!; }
      hit.innerHTML = hand[i] ? nameBadge(hand[i]) : '';
    });
    const focused = rows.findIndex((row) => row.contains(document.activeElement));
    const offset = all.length - r.ports.length;
    viewer()?.showPorts(all, focused >= 0 ? offset + focused : -1);
    form.dispatchEvent(new Event('ports-changed'));
  }

  function add(p: [number, number, number] = [0, 0, 0]) {
    const i = handEl.querySelectorAll('[data-port-row]').length;
    handEl.insertAdjacentHTML('beforeend', handRowHtml({ name: `Punkt ${i + 1}`, pos: p, dir: 'vorne' }, i));
    form.dispatchEvent(new Event('input', { bubbles: true }));
    refresh();
    handEl.querySelector<HTMLInputElement>('[data-port-row]:last-child [name=port-name]')?.focus();
  }

  box.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-add-port]')) add();
    const rm = t.closest('[data-remove-port]');
    if (rm) {
      rm.closest('[data-port-row]')?.remove();
      form.dispatchEvent(new Event('input', { bubbles: true }));
      refresh();
    }
  });
  // von automatisch auf Hand: Felder mit der bisherigen Lage füllen
  box.querySelector<HTMLInputElement>('[name=ins-auto]')!.addEventListener('change', (e) => {
    if ((e.target as HTMLInputElement).checked) return;
    const ye = current.find((p) => p.source === 'ins');
    (['x', 'y', 'z'] as const).forEach((ax, k) => {
      const inp = insManual.querySelector<HTMLInputElement>(`[name=ins-${ax}]`)!;
      if (inp.value === '') inp.value = String(ye?.pos[k] ?? 0);
    });
  });
  box.addEventListener('input', refresh);
  box.addEventListener('change', refresh);
  box.addEventListener('focusin', refresh);
  /** Einfügepunkt auf eine Lage setzen (z. B. aus dem Messen) */
  function setInsert(p: [number, number, number]) {
    box!.querySelector<HTMLInputElement>('[name=ins-auto]')!.checked = false;
    (['x', 'y', 'z'] as const).forEach((ax, k) => { insManual.querySelector<HTMLInputElement>(`[name=ins-${ax}]`)!.value = String(p[k]); });
    form.dispatchEvent(new Event('input', { bubbles: true }));
    refresh();
  }

  return { refresh, add, setInsert, current: () => current };
}
