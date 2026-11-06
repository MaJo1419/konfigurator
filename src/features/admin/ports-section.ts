import type { Asset } from '@/domain/catalog';
import { cleanPortDef, PORT_DIRS, type Port, type PortDef } from '@/domain/ports';
import { esc, num } from '@/ui/dom';
import type { Viewer } from '@/render3d/viewer';

/**
 * Reiter „Anschlusspunkte“ auf der Asset-Seite.
 * Zeigt automatische Punkte (Mitte jeder Seite), Punkte aus Solid Edge (DOCK…) und von Hand gesetzte.
 */
export function portsTabHtml(a: Asset): string {
  return `<fieldset class="ports" data-ports>
    <legend>Anschlusspunkte</legend>
    <input type="hidden" name="ports-present" value="1" />
    <p class="muted small">Hier docken in der Anlage andere Elemente an. Die Pfeile in der 3D-Ansicht zeigen nach außen:
      <span class="port-key auto">grau = automatisch</span> <span class="port-key cad">lila = aus Solid Edge</span> <span class="port-key hand">grün = von Hand</span>.</p>
    <label class="check"><input type="checkbox" name="ports-auto" ${a.noAutoPorts ? '' : 'checked'} /> Automatische Punkte in der Mitte jeder Seite (vorne, hinten, links, rechts, oben, unten)</label>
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
export function readPorts(d: FormData): { ports: PortDef[]; noAutoPorts: boolean } | undefined {
  if (!d.get('ports-present')) return undefined;
  const names = d.getAll('port-name').map(String);
  const xs = d.getAll('port-x'), ys = d.getAll('port-y'), zs = d.getAll('port-z'), dirs = d.getAll('port-dir').map(String);
  const ports = names.map((name, i) => cleanPortDef({ name, pos: [num(xs[i]), num(ys[i]), num(zs[i])], dir: dirs[i] }, i));
  return { ports, noAutoPorts: d.get('ports-auto') === null };
}

/**
 * Verhalten: Punkte hinzufügen/entfernen, Listen und Pfeile live aktualisieren.
 * compute liefert aus den aktuellen Formularwerten alle Punkte (mit Quelle).
 */
export function bindPorts(form: HTMLFormElement, viewer: () => Viewer | null, compute: (hand: PortDef[], auto: boolean) => Port[]) {
  const box = form.querySelector<HTMLElement>('[data-ports]');
  if (!box) return { refresh: () => {}, add: (_p: [number, number, number]) => {} };
  const handEl = box.querySelector<HTMLElement>('[data-ports-hand]')!;
  const autoEl = box.querySelector<HTMLElement>('[data-ports-auto]')!;
  const cadEl = box.querySelector<HTMLElement>('[data-ports-cad]')!;
  const fmt = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  const line = (p: Port) => `<div class="port-line"><span class="port-dot ${p.source}"></span><strong>${esc(p.name)}</strong>
    <span class="muted small">X ${fmt(p.pos[0])} · Y ${fmt(p.pos[1])} · Z ${fmt(p.pos[2])}</span></div>`;

  function refresh() {
    const r = readPorts(new FormData(form));
    if (!r) return;
    const all = compute(r.ports, !r.noAutoPorts);
    const auto = all.filter((p) => p.source === 'auto');
    const cad = all.filter((p) => p.source === 'cad');
    autoEl.innerHTML = auto.map(line).join('');
    autoEl.hidden = !auto.length;
    cadEl.innerHTML = cad.length ? cad.map(line).join('')
      : '<p class="muted small">Keine. In Solid Edge Koordinatensysteme anlegen, deren Name mit DOCK beginnt (z. B. DOCK_VORNE_1). Die Z-Achse zeigt nach außen. Sie werden beim Hochladen von STEP (oder GLB + STEP) übernommen.</p>';
    // hervorheben: Zeile mit Fokus
    const rows = [...handEl.querySelectorAll('[data-port-row]')];
    const focused = rows.findIndex((row) => row.contains(document.activeElement));
    const offset = all.length - r.ports.length;
    viewer()?.showPorts(all, focused >= 0 ? offset + focused : -1);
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
  box.addEventListener('input', refresh);
  box.addEventListener('change', refresh);
  box.addEventListener('focusin', refresh);
  return { refresh, add };
}
