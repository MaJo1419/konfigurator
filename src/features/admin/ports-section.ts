import { displayName, type Asset } from '@/domain/catalog';
import { nameMatches } from '@/domain/rules';
import { autoSide, cleanAutoOffsets, cleanInfo, cleanPortDef, movedPort, overlaps, PORT_DIRS, portClass, WHERE_LABEL, type AutoOffsets, type Port, type PortDef, type V3 } from '@/domain/ports';
import { esc, num } from '@/ui/dom';
import type { Viewer } from '@/render3d/viewer';
import { portKey } from '@/render3d/ports';

/**
 * Reiter „Anschlusspunkte“ auf der Asset-Seite.
 * Zeigt automatische Punkte (Mitte jeder Seite), Punkte aus Solid Edge (DOCK…) und von Hand gesetzte.
 */
export function portsTabHtml(a: Asset, insertExtra = '', handExtra = ''): string {
  const pa = a.gen?.family === 'pa';
  return `<fieldset class="ports" data-ports ${pa ? 'data-pa-ports' : ''}>
    <legend>Anschlusspunkte</legend>
    <input type="hidden" name="ports-present" value="1" />
    <input type="hidden" name="auto-off" value="${esc(JSON.stringify(a.autoOffsets ?? {}))}" />
    <p class="ports-drag-hint small">✋ <b>Punkte verschieben:</b> bei den automatischen Punkten unten X/Y/Z eintragen (mm ab der Seitenmitte) – oder in der 3D-Ansicht den Punkt (Kreuz am Pfeil) anfassen und ziehen – er rastet auf Ecken, Kantenmitten, Kreismitten und Kanten ein (der blaue Ring zeigt, wo). Loslassen = übernehmen, <kbd>Esc</kbd> = abbrechen. Geht für YE, die automatischen und die grünen Punkte; danach „Speichern“.</p>
    <p class="muted small">Hier docken in der Anlage andere Elemente an. Die Pfeile in der 3D-Ansicht zeigen nach außen:
      <span class="port-key ins">orange = Einfügepunkt YE</span> <span class="port-key auto ax-x">rot = automatisch rechts/links</span> <span class="port-key auto ax-y">gelb = vorne/hinten</span> <span class="port-key auto ax-z">grau = oben/unten</span> <span class="port-key cad">lila = aus Solid Edge</span> <span class="port-key hand">grün = von Hand</span>.
      Jeder Punkt ist ein Kreuz (Linien in X, Y, Z) – die Mitte ist genau der Punkt; beim Messen rastet sie ein.</p>
    <div class="row wrap ports-eye-all">
      <span class="muted small">Im 3D zeigen (👁 je Punkt):</span>
      <button type="button" class="btn small" data-eye-all="show">👁 Alle einblenden</button>
      <button type="button" class="btn small" data-eye-all="hide">Alle ausblenden</button>
      <span class="muted small" data-eye-count></span>
    </div>
    <h3>Einfügepunkt (YE)</h3>
    ${pa ? `<p class="muted small">Genau einer je Maschine, auf der Einlaufseite (YE, hinten). Mit diesem Punkt setzt die Maschine an eine andere an.
      Ganz frei setzen: Häkchen „Automatisch“ entfernen und X/Y/Z (mm vom Nullpunkt) eingeben – oder in der 3D-Ansicht „Messen“, Punkt anklicken und „als Einfügepunkt YE“.</p>`
    : `<p class="muted small">Genau einer je Maschine, auf der Einlaufseite (YE, hinten). Mit diesem Punkt setzt die Maschine an eine andere an.
      <b>YE sitzt im Nullpunkt</b> (X/Y/Z = 0, z. B. ksy-flincky aus Solid Edge). Bei Bedarf X/Y/Z (mm vom Nullpunkt) ändern – oder in der 3D-Ansicht „Messen“, Punkt anklicken und „als Einfügepunkt YE“.</p>`}
    <label class="check" ${pa ? '' : 'hidden'}><input type="checkbox" name="ins-auto" ${a.insert ? '' : 'checked'} /> ${pa ? 'Automatisch: am Nullpunkt der PA (die seitlichen Punkte liegen auf derselben Höhe)' : 'Automatisch: Mitte der Einlaufkante, unten'}</label>
    ${pa ? '' : `<p class="small" data-ye-old ${a.insert ? 'hidden' : ''}>Ältere Einstellung: YE sitzt noch in der Mitte der Einlaufkante unten.
      <button type="button" class="btn small" data-ye-zero title="YE auf X/Y/Z = 0 setzen (danach Speichern)">YE in den Nullpunkt setzen</button></p>`}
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
    <p class="muted small">Info je Punkt (z. B. „unten“, „baut nach links“) – erscheint in der Anlage in der Punkt-Auswahl und am ⊕.</p>
    <div data-ports-cad class="port-list">${Object.entries(a.portInfo ?? {}).map(([n, v]) => cadInfoHidden(n, v)).join('')}</div>
    <h3>Von Hand</h3>
    ${pa ? '' : `<p class="muted small">Statt einer Zahl kannst du bei X, Y und Z mit den Namen anderer Punkte rechnen, z. B. bei Y <code>Vorne + 500</code>. Der Name steht für den Wert dieses Punkts in derselben Achse. Rechnen mit <code>+ − * /</code> und Klammern. Namen: Vorne, Hinten (= YE), YE, Links, Rechts, Oben, Unten, Solid-Edge-Punkte und grüne Punkte weiter oben in der Liste. Ändert sich das Modell, wandert der Punkt mit.</p>`}
    ${pa ? `<p class="muted small">Eigene PA: Statt einer Zahl kannst du bei X, Y und Z eine Formel mit den Variablen eintragen, z. B. <code>Länge</code> oder <code>Länge / 2 + 50</code>. Dann wandert der Punkt im Konfigurator mit den Maßen mit. Variablen: ${esc((a.gen?.pa?.vars ?? []).filter((v) => !v.toggle).map((v) => v.name).join(', ') || 'noch keine')}.</p>` : ''}
    <div data-ports-hand class="port-list">${(a.ports ?? []).map((p, i) => handRowHtml(p, i, pa)).join('')}</div>
    <div class="row wrap">
      <button type="button" class="btn" data-add-port>＋ Punkt</button>
    </div>
    ${handExtra}
    <p class="muted small">Tipp: In der 3D-Ansicht „Messen“ wählen, einen Punkt anklicken (rastet auf Ecken, Kantenmitten und Kreismitten ein) und „als Anschlusspunkt“ übernehmen. Änderungen mit „Speichern“ übernehmen.</p>
  </fieldset>`;
}

function handRowHtml(p: PortDef, i: number, pa = false): string {
  // 0.109: bei eigener PA Textfeld (Zahl oder Formel); 0.391: auch sonst (Formel mit Punktnamen, z. B. „Vorne + 500“)
  const n = (k: 0 | 1 | 2, ax: string) =>
    `<label class="xyz ${ax.toLowerCase()}">${ax}<input name="port-${ax.toLowerCase()}" type="text" value="${esc(p.f?.[k] || String(p.pos[k]).replace('.', ','))}" title="${pa ? 'Zahl oder Formel mit Variablen' : 'Zahl oder Formel mit Punktnamen, z. B. Vorne + 500'}" /></label>`;
  return `<div class="port-row" data-port-row>
    <label class="port-name">Name<input name="port-name" value="${esc(p.name)}" placeholder="Punkt ${i + 1}" /></label>
    ${n(0, 'X')}${n(1, 'Y')}${n(2, 'Z')}
    <label class="port-dir">Richtung<select name="port-dir">${PORT_DIRS.map((d) => `<option value="${d.id}" ${d.id === p.dir ? 'selected' : ''}>${esc(d.label)}</option>`).join('')}</select></label>
    <label class="port-info">Info (Freitext)<input name="port-info" value="${esc(p.info ?? '')}" maxlength="80" placeholder="frei, z. B. baut nach links" /></label>
    <button type="button" class="icon-btn" data-port-copy aria-label="Diesen Punkt auf andere Maschinen übertragen" title="Diesen Punkt auf andere Maschinen übertragen">⧉</button>
    <button type="button" class="icon-btn port-eye" data-port-eye="${esc(portKey({ source: 'hand', name: p.name }))}" title="Im 3D ein-/ausblenden">👁</button>
    <button type="button" class="icon-btn" data-remove-port aria-label="Punkt entfernen" title="Entfernen">✕</button>
    <div class="port-where" role="group" aria-label="Info: Richtung">
      <span class="muted small">Info Richtung:</span>
      <input type="hidden" name="port-where" value="${esc((p.where ?? []).join(','))}" />
      ${(Object.keys(WHERE_LABEL) as (keyof typeof WHERE_LABEL)[]).map((d) => `<label class="where-chip"><input type="checkbox" data-where="${d}" ${p.where?.includes(d) ? 'checked' : ''} /><span>${WHERE_LABEL[d]}</span></label>`).join('')}
    </div>
  </div>`;
}

const HIDDEN_KEY = 'konfigurator.punkte-aus';
function loadHidden(): Set<string> {
  try { const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]'); return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []); } catch { return new Set(); }
}
function saveHidden(s: Set<string>) {
  try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...s])); } catch { /* privat/voll – nur für diese Seite */ }
}

const cadInfoHidden = (name: string, info: string) =>
  `<input type="hidden" name="cad-info-name" value="${esc(name)}" /><input type="hidden" name="cad-info" value="${esc(info)}" />`;

/** Info zu den Solid-Edge-Punkten aus dem Formular: Name → Info (leere entfallen) */
function readCadInfo(d: FormData): Record<string, string> | undefined {
  const names = d.getAll('cad-info-name').map(String), vals = d.getAll('cad-info');
  const out: Record<string, string> = {};
  names.forEach((n, i) => { const v = cleanInfo(vals[i]); if (n && v) out[n] = v; });
  return Object.keys(out).length ? out : undefined;
}

/** Von Hand gesetzte Punkte und Schalter aus dem Formular (undefined = Reiter nicht vorhanden) */
export function readPorts(d: FormData): { ports: PortDef[]; portInfo: Record<string, string> | undefined; noAutoPorts: boolean; insert: V3 | undefined; insertOffset: V3 | undefined; autoOffsets: AutoOffsets | undefined } | undefined {
  if (!d.get('ports-present')) return undefined;
  const names = d.getAll('port-name').map(String);
  const xs = d.getAll('port-x'), ys = d.getAll('port-y'), zs = d.getAll('port-z'), dirs = d.getAll('port-dir').map(String), infos = d.getAll('port-info'), wheres = d.getAll('port-where').map(String);
  // 0.109: Text, der keine Zahl ist, ist eine Formel (eigene PA); pos = 0 bis zum Ausrechnen
  const isNum = (v: FormDataEntryValue | undefined) => /^\s*[-+]?\d*(?:[.,]\d+)?\s*$/.test(String(v ?? '')) && /\d/.test(String(v ?? ''));
  const part = (v: FormDataEntryValue | undefined): [number, string] => {
    const t = String(v ?? '').trim();
    return !t || isNum(t) ? [num(t.replace(',', '.')), ''] : [0, t];
  };
  const ports = names.map((name, i) => {
    const [x, fx] = part(xs[i]), [y, fy] = part(ys[i]), [z, fz] = part(zs[i]);
    return cleanPortDef({ name, pos: [x, y, z], dir: dirs[i], info: infos[i], where: wheres[i], f: [fx, fy, fz] }, i);
  });
  const r1 = (v: FormDataEntryValue | null) => Math.round(num(v) * 10) / 10 + 0;
  const auto = d.get('ins-auto') !== null;
  const insert = auto ? undefined : [r1(d.get('ins-x')), r1(d.get('ins-y')), r1(d.get('ins-z'))] as V3;
  const off = [r1(d.get('ins-off-x')), r1(d.get('ins-off-y')), r1(d.get('ins-off-z'))] as V3;
  const insertOffset = auto && off.some((v) => v !== 0) ? off : undefined;
  // 0.254: verschobene automatische Punkte (im 3D gezogen)
  let autoOffsets: AutoOffsets | undefined;
  try { autoOffsets = cleanAutoOffsets(JSON.parse(String(d.get('auto-off') ?? '{}'))); } catch { autoOffsets = undefined; }
  return { ports, portInfo: readCadInfo(d), noAutoPorts: d.get('ports-auto') === null, insert, insertOffset, autoOffsets };
}

/**
 * Verhalten: Punkte hinzufügen/entfernen, Listen und Pfeile live aktualisieren.
 * compute liefert aus den aktuellen Formularwerten alle Punkte (mit Quelle).
 */
export function bindPorts(form: HTMLFormElement, viewer: () => Viewer | null, compute: (hand: PortDef[], auto: boolean, insert: V3 | undefined, insertOffset: V3 | undefined, portInfo: Record<string, string> | undefined, autoOffsets: AutoOffsets | undefined) => Port[], catalog: Asset[] = []) {
  const box = form.querySelector<HTMLElement>('[data-ports]');
  let current: Port[] = [];
  if (!box) return { refresh: () => {}, add: (_p: [number, number, number]) => {}, setInsert: (_p: [number, number, number]) => {}, move: (_i: number, _p: V3) => {}, current: () => current };
  const autoOffEl = box.querySelector<HTMLInputElement>('[name=auto-off]')!;
  const insEl = box.querySelector<HTMLElement>('[data-ports-ins]')!;
  const insManual = box.querySelector<HTMLElement>('[data-ins-manual]')!;
  const insOffset = box.querySelector<HTMLElement>('[data-ins-offset]')!;
  const handEl = box.querySelector<HTMLElement>('[data-ports-hand]')!;
  const autoEl = box.querySelector<HTMLElement>('[data-ports-auto]')!;
  const cadEl = box.querySelector<HTMLElement>('[data-ports-cad]')!;
  const fmt = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  let all: Port[] = [];
  /**
   * 0.424 (Basti): Punkte im 3D einzeln ein-/ausblenden (👁). Gilt nur für die Anzeige, wird nicht am Asset gespeichert;
   * der Browser merkt sich die Auswahl (Art + Name, z. B. „auto:Oben“) für alle Assets.
   */
  const hidden = loadHidden();
  const eye = (p: Port) => {
    const k = portKey(p);
    return `<button type="button" class="icon-btn port-eye" data-port-eye="${esc(k)}" aria-pressed="${!hidden.has(k)}" title="Im 3D ein-/ausblenden">👁</button>`;
  };
  function syncEyes() {
    box!.querySelectorAll<HTMLElement>('[data-port-eye]').forEach((b) => {
      const off = hidden.has(b.dataset.portEye!);
      b.classList.toggle('off', off);
      b.setAttribute('aria-pressed', String(!off));
      b.title = off ? 'Ausgeblendet – im 3D wieder zeigen' : 'Im 3D ausblenden';
    });
    const n = all.filter((p) => hidden.has(portKey(p))).length;
    box!.querySelector<HTMLElement>('[data-eye-count]')!.textContent = n ? `${n} von ${all.length} ausgeblendet` : '';
  }
  function setHidden(keys: string[], off: boolean) {
    keys.forEach((k) => (off ? hidden.add(k) : hidden.delete(k)));
    saveHidden(hidden);
    syncEyes();
    viewer()?.setHiddenPorts(hidden);
  }
  const line = (p: Port): string => {
    const same = overlaps(p, all);
    return `<div class="port-line">${eye(p)}<span class="port-dot ${portClass(p)}"></span><strong>${esc(p.name)}</strong>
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
    all = compute(r.ports, !r.noAutoPorts, r.insert, r.insertOffset, r.portInfo, r.autoOffsets);
    current = all;
    insManual.hidden = !r.insert;
    insOffset.hidden = !!r.insert;
    const yeOld = box!.querySelector<HTMLElement>('[data-ye-old]');
    if (yeOld) yeOld.hidden = !!r.insert;
    insEl.innerHTML = all.filter((p) => p.source === 'ins').map(line).join('');
    const auto = all.filter((p) => p.source === 'auto');
    const cad = all.filter((p) => p.source === 'cad');
    drawAuto(auto, r.autoOffsets);
    autoEl.hidden = !auto.length;
    drawCad(cad, r.portInfo ?? {});
    // hervorheben: Zeile mit Fokus
    const rows = [...handEl.querySelectorAll('[data-port-row]')];
    const hand = all.filter((p) => p.source === 'hand');
    rows.forEach((row, i) => {
      let hit = row.querySelector<HTMLElement>('[data-name-hit]');
      if (!hit) { row.insertAdjacentHTML('beforeend', '<span data-name-hit class="name-hit"></span>'); hit = row.querySelector<HTMLElement>('[data-name-hit]')!; }
      // 0.109: bei Formeln die ausgerechnete Lage (mit den Standardwerten) zeigen
      const hasF = [...row.querySelectorAll<HTMLInputElement>('[name^=port-][type=text]')].some((x) => /^(?:port-[xyz])$/.test(x.name) && x.value.trim() !== '' && !/^\s*[-+]?\d*(?:[.,]\d+)?\s*$/.test(x.value));
      const eyeBtn = row.querySelector<HTMLElement>('[data-port-eye]');
      if (eyeBtn && hand[i]) eyeBtn.dataset.portEye = portKey(hand[i]);
      hit.innerHTML = hand[i] ? `${hasF ? `<span class="muted small">= X ${fmt(hand[i].pos[0])} · Y ${fmt(hand[i].pos[1])} · Z ${fmt(hand[i].pos[2])}</span> ` : ''}${nameBadge(hand[i])}` : '';
    });
    const focused = rows.findIndex((row) => row.contains(document.activeElement));
    const offset = all.length - r.ports.length;
    syncEyes();
    viewer()?.setHiddenPorts(hidden);
    viewer()?.showPorts(all, focused >= 0 ? offset + focused : -1);
    form.dispatchEvent(new Event('ports-changed'));
  }

  /**
   * 0.340 (Basti): automatische Punkte mit Feldern „Verschiebung X/Y/Z“ (mm ab der Seitenmitte), wie beim YE.
   * Nur neu zeichnen, wenn sich die Seiten ändern – sonst ginge beim Tippen der Fokus verloren; Lage und Werte werden nachgeführt.
   */
  let autoSig = '';
  function drawAuto(auto: Port[], offs: AutoOffsets | undefined) {
    const sig = JSON.stringify(auto.map((p) => p.name));
    if (sig !== autoSig) {
      autoSig = sig;
      autoEl.innerHTML = auto.map((p) => {
        const d = autoSide(p.name);
        if (!d) return line(p);
        const fields = (['X', 'Y', 'Z'] as const).map((ax, k) => `<label class="xyz ${ax.toLowerCase()}">${ax}<input type="number" inputmode="decimal" step="any" data-auto-off="${d}" data-k="${k}" value="0" aria-label="Verschiebung ${esc(p.name)} ${ax} (mm)" /></label>`).join('');
        return `<div class="port-line auto-line" data-auto-line="${d}">${eye(p)}<span class="port-dot ${portClass(p)}"></span><strong>${esc(p.name)}</strong>
    <span class="muted small" data-auto-pos></span><span data-auto-same></span>
    <div class="auto-off"><span class="muted small">Verschiebung ab Seitenmitte (mm):</span>${fields}<button type="button" class="btn small" data-auto-reset="${d}" title="Wieder in die Mitte der Seite">↺ Mitte</button></div></div>`;
      }).join('');
    }
    for (const p of auto) {
      const d = autoSide(p.name);
      const row = d && autoEl.querySelector<HTMLElement>(`[data-auto-line="${d}"]`);
      if (!row) continue;
      row.querySelector('[data-auto-pos]')!.textContent = `X ${fmt(p.pos[0])} · Y ${fmt(p.pos[1])} · Z ${fmt(p.pos[2])}`;
      row.querySelector('[data-auto-same]')!.innerHTML = overlaps(p, all).map((n) => `<span class="badge same" title="Liegt an derselben Stelle">= ${esc(n)}</span>`).join('');
      const o = offs?.[d] ?? [0, 0, 0];
      row.querySelectorAll<HTMLInputElement>('[data-auto-off]').forEach((inp) => {
        const v = o[Number(inp.dataset.k)];
        // beim Tippen nicht dazwischenfunken (z. B. „-“ oder „12,“)
        if (inp !== document.activeElement && num(inp.value) !== v) inp.value = String(v);
      });
      row.classList.toggle('moved', o.some((v) => v !== 0));
      row.querySelector<HTMLElement>('[data-auto-reset]')!.hidden = !o.some((v) => v !== 0);
    }
  }
  /** Felder → verstecktes Feld (Quelle für Speichern, 3D und Ziehen) */
  const syncAutoOff = (e: Event) => {
    if (!(e.target as HTMLElement).closest?.('[data-auto-off]')) return;
    const o: Record<string, number[]> = {};
    autoEl.querySelectorAll<HTMLInputElement>('[data-auto-off]').forEach((inp) => {
      const d = inp.dataset.autoOff!;
      (o[d] ??= [0, 0, 0])[Number(inp.dataset.k)] = num(inp.value);
    });
    setAutoOffsets(cleanAutoOffsets(o));
  };

  /**
   * Solid-Edge-Punkte mit Info-Feld. Nur neu zeichnen, wenn sich Punkte geändert haben (sonst ginge beim Tippen der Fokus verloren).
   * Info zu Punkten, die (noch) nicht im Modell sind, bleibt versteckt erhalten.
   */
  let cadSig = '';
  function drawCad(cad: Port[], info: Record<string, string>) {
    const sig = JSON.stringify(cad.map((p) => [p.name, p.pos, all.map((o) => o.pos.join()).join('|')]));
    if (sig === cadSig) return;
    cadSig = sig;
    const names = new Set(cad.map((p) => p.name));
    const kept = Object.entries(info).filter(([n]) => !names.has(n)).map(([n, v]) => cadInfoHidden(n, v)).join('');
    cadEl.innerHTML = (cad.length ? cad.map((p) => line(p).replace(/<\/div>$/, `<label class="cad-info">Info<input type="hidden" name="cad-info-name" value="${esc(p.name)}" /><input name="cad-info" value="${esc(info[p.name] ?? '')}" maxlength="80" placeholder="frei, z. B. unten" /></label></div>`)).join('')
      : '<p class="muted small">Keine. In Solid Edge Koordinatensysteme anlegen, deren Name mit DOCK beginnt (z. B. DOCK_VORNE_1). Die Z-Achse zeigt nach außen. Sie werden beim Hochladen von STEP (oder GLB + STEP) übernommen.</p>') + kept;
  }

  function add(p: [number, number, number] = [0, 0, 0]) {
    const i = handEl.querySelectorAll('[data-port-row]').length;
    handEl.insertAdjacentHTML('beforeend', handRowHtml({ name: `Punkt ${i + 1}`, pos: p, dir: 'vorne' }, i, box!.hasAttribute('data-pa-ports')));
    form.dispatchEvent(new Event('input', { bubbles: true }));
    refresh();
    handEl.querySelector<HTMLInputElement>('[data-port-row]:last-child [name=port-name]')?.focus();
  }

  const setAutoOffsets = (o: AutoOffsets | undefined) => { autoOffEl.value = JSON.stringify(o ?? {}); };
  // Augen nehmen keinen Fokus – sonst zeichnet focusin die Liste neu und der Klick geht ins Leere
  box.addEventListener('mousedown', (e) => { if ((e.target as HTMLElement).closest('[data-port-eye],[data-eye-all]')) e.preventDefault(); });
  box.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const eyeBtn = t.closest<HTMLElement>('[data-port-eye]');
    if (eyeBtn) { const k = eyeBtn.dataset.portEye!; setHidden([k], !hidden.has(k)); return; }
    const eyeAll = t.closest<HTMLElement>('[data-eye-all]');
    if (eyeAll) { setHidden(all.map(portKey), eyeAll.dataset.eyeAll === 'hide'); return; }
    if (t.closest('[data-add-port]')) add();
    const reset = t.closest<HTMLElement>('[data-auto-reset]');
    if (reset) {
      const o = { ...readPorts(new FormData(form))?.autoOffsets };
      delete o[reset.dataset.autoReset as keyof AutoOffsets];
      setAutoOffsets(cleanAutoOffsets(o));
      form.dispatchEvent(new Event('input', { bubbles: true }));
      refresh();
    }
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
  // 0.124: Richtungs-Schalter je Punkt in das versteckte Feld der Zeile schreiben (vor dem Auffrischen)
  const syncWhere = (e: Event) => {
    const c = (e.target as HTMLElement).closest<HTMLInputElement>('[data-where]');
    const row = c?.closest('[data-port-row]');
    if (!row) return;
    row.querySelector<HTMLInputElement>('[name=port-where]')!.value = [...row.querySelectorAll<HTMLInputElement>('[data-where]')].filter((x) => x.checked).map((x) => x.dataset.where).join(',');
  };
  box.addEventListener('input', syncWhere);
  box.addEventListener('change', syncWhere);
  box.addEventListener('input', syncAutoOff);
  box.addEventListener('change', syncAutoOff);
  box.addEventListener('input', refresh);
  box.addEventListener('change', refresh);
  box.addEventListener('focusin', refresh);
  // 0.435 (Basti): ältere Assets – YE per Knopf in den Nullpunkt
  box.querySelector<HTMLButtonElement>('[data-ye-zero]')?.addEventListener('click', () => setInsert([0, 0, 0]));
  /** Einfügepunkt auf eine Lage setzen (z. B. aus dem Messen) */
  function setInsert(p: [number, number, number]) {
    box!.querySelector<HTMLInputElement>('[name=ins-auto]')!.checked = false;
    const old = box!.querySelector<HTMLElement>('[data-ye-old]');
    if (old) old.hidden = true;
    (['x', 'y', 'z'] as const).forEach((ax, k) => { insManual.querySelector<HTMLInputElement>(`[name=ins-${ax}]`)!.value = String(p[k]); });
    form.dispatchEvent(new Event('input', { bubbles: true }));
    refresh();
  }

  /**
   * 0.254 (Basti): Punkt Nr. i (wie in `current`) im 3D auf die Lage `to` gezogen (Asset-Koordinaten, ungedreht).
   * YE automatisch → Verschiebung, YE von Hand → X/Y/Z, automatische → Verschiebung je Seite, grüne → X/Y/Z der Zeile.
   */
  function move(i: number, to: V3, from?: V3) {
    const p = current[i];
    const r = readPorts(new FormData(form));
    if (!p || !r) return;
    const res = movedPort(p, from ?? p.pos, to, { insertAuto: !r.insert, insertOffset: r.insertOffset, autoOffsets: r.autoOffsets });
    if (!res) return;
    const put = (scope: Element, names: string[], v: V3) => names.forEach((n, k) => { const el = scope.querySelector<HTMLInputElement>(`[name=${n}]`); if (el) el.value = String(v[k]).replace('.', box!.hasAttribute('data-pa-ports') && n.startsWith('port-') ? ',' : '.'); });
    if ('insertOffset' in res) put(box!, ['ins-off-x', 'ins-off-y', 'ins-off-z'], res.insertOffset);
    else if ('insert' in res) put(insManual, ['ins-x', 'ins-y', 'ins-z'], res.insert);
    else if ('autoOffsets' in res) setAutoOffsets(res.autoOffsets);
    else if ('hand' in res) {
      const k = current.filter((x, j) => j < i && x.source === 'hand').length;
      const row = handEl.querySelectorAll('[data-port-row]')[k];
      if (row) put(row, ['port-x', 'port-y', 'port-z'], res.hand);
    }
    form.dispatchEvent(new Event('input', { bubbles: true }));
    refresh();
  }

  return { refresh, add, setInsert, move, current: () => current };
}
