import { patchAsset, type Catalog } from '@/data/catalog-repo';
import { displayName, isGroup, kennung, type Asset } from '@/domain/catalog';
import type { Port } from '@/domain/ports';
import { cleanRule, family, INSERT_NAME, portRuleDir, reverseRules, RULE_DIRS, type Rule, type RuleDir } from '@/domain/rules';
import { esc, toast } from '@/ui/dom';

/**
 * Reiter „Regeln“ auf der Maschinen-Seite (0.033):
 * je Richtung (vorne, hinten, links, rechts), welche Maschine an welchem Anschlusspunkt mit welchem Abstand ansetzen darf.
 * Die Umkehrung (rückwärts) wird nur angezeigt, sie gilt automatisch.
 */
export function rulesTabHtml(a: Asset, c: Catalog): string {
  const fam = family(a.name);
  const same = sameFamily(a, c);
  const rules = a.rules ?? [];
  return `<fieldset class="rules" data-rules>
    <legend>Regeln</legend>
    <input type="hidden" name="rules-present" value="1" />
    <p class="muted small">Was darf an diese Maschine? Die neue Maschine setzt mit ihrem <span class="port-key ins">Einfügepunkt YE</span>
      im angegebenen Abstand vor dem gewählten Anschlusspunkt an. Im Konfigurator bleibt alles einsetzbar, erlaubte Maschinen werden hervorgehoben.
      Die Umkehrung (rückwärts) gilt automatisch.</p>
    ${RULE_DIRS.map((d) => `
      <section class="rule-dir" data-dir="${d.id}">
        <h3><span class="rule-arrow" aria-hidden="true">${d.arrow}</span> ${esc(d.label)}</h3>
        <div class="rule-list" data-rule-list>${rules.filter((r) => r.dir === d.id).map((r) => ruleRowHtml(r, c)).join('')}</div>
        <button type="button" class="btn small" data-add-rule="${d.id}">＋ Regel ${esc(d.id)}</button>
      </section>`).join('')}
    <h3>Automatisch dazu (Umkehrung)</h3>
    <div class="rule-rev" data-rules-rev>${reverseHtml(a, c)}</div>
    <div class="row wrap rule-copy">
      <button type="button" class="btn" data-rules-copy ${same.length && fam ? '' : 'disabled'}>⧉ Auf alle Maschinen „${esc(fam)}…“ übertragen (${same.length} weitere)</button>
    </div>
    <p class="muted small">Übertragen ersetzt die Regeln der anderen „${esc(fam)}…“-Maschinen durch diese hier und speichert diese Maschine mit.</p>
  </fieldset>`;
}

const sameFamily = (a: Asset, c: Catalog) => {
  const fam = family(a.name);
  return fam ? c.assets.filter((o) => o.id !== a.id && !isGroup(o) && family(o.name) === fam) : [];
};

/** Auswahl aller Maschinen, nach Maschinenart gruppiert */
function targetOptions(c: Catalog, value: string): string {
  const machines = c.assets.filter((x) => !isGroup(x));
  const groups = new Map<string, Asset[]>();
  for (const m of machines) {
    const t = c.types.find((x) => x.id === m.type)?.name ?? m.type;
    if (!groups.has(t)) groups.set(t, []);
    groups.get(t)!.push(m);
  }
  const opt = (m: Asset) => `<option value="${esc(m.id)}" ${m.id === value ? 'selected' : ''}>${esc(kennung(m))}</option>`;
  return `<option value="">– Maschine wählen –</option>${[...groups].map(([t, list]) => `<optgroup label="${esc(t)}">${list.map(opt).join('')}</optgroup>`).join('')}`;
}

function prefixOptions(c: Catalog, targetId: string, value: string | undefined): string {
  const t = c.assets.find((x) => x.id === targetId);
  const fam = t ? family(t.name) : value ?? '';
  const n = fam ? c.assets.filter((x) => !isGroup(x) && family(x.name) === fam).length : 0;
  return `<option value="" ${value ? '' : 'selected'}>nur diese Maschine</option>
    ${fam ? `<option value="${esc(fam)}" ${value ? 'selected' : ''}>alle „${esc(fam)}…“ (${n})</option>` : ''}`;
}

function ruleRowHtml(r: Rule, c: Catalog): string {
  return `<div class="rule-row" data-rule-row>
    <input type="hidden" name="rule-dir" value="${r.dir}" />
    <label class="rule-target">Erlaubte Maschine<select name="rule-target">${targetOptions(c, r.target)}</select></label>
    <label class="rule-prefix">Gilt für<select name="rule-prefix">${prefixOptions(c, r.target, r.prefix)}</select></label>
    <label class="rule-port">Anschlusspunkt<select name="rule-port" data-port-value="${esc(r.port)}"><option value="${esc(r.port)}" selected>${esc(r.port || 'jeder in dieser Richtung')}</option></select></label>
    <label class="rule-gap">Abstand (mm)<input name="rule-gap" type="number" inputmode="decimal" step="any" min="0" value="${r.gap}" /></label>
    <button type="button" class="icon-btn" data-remove-rule aria-label="Regel entfernen" title="Entfernen">✕</button>
  </div>`;
}

function reverseHtml(a: Asset, c: Catalog): string {
  const list = reverseRules(a, c.assets);
  if (!list.length) return '<p class="muted small">Keine. Sobald eine andere Maschine diese hier erlaubt, darf sie automatisch rückwärts (hinten, an YE) an diese.</p>';
  return list.map(({ from, rule }) => {
    const dir = RULE_DIRS.find((d) => d.id === rule.dir)?.id ?? rule.dir;
    return `<div class="rule-line"><span class="port-dot ins"></span>
      <span><strong>hinten (YE):</strong> <a href="#/admin/asset?id=${encodeURIComponent(from.id)}">${esc(displayName(from))}</a>
      <span class="muted small">– weil dort „${esc(rule.prefix ? `alle ${rule.prefix}…` : displayName(a))}“ ${esc(dir)} erlaubt ist · über deren Punkt ${esc(rule.port || dir)} · Abstand ${rule.gap.toLocaleString('de-DE')} mm</span></span>
    </div>`;
  }).join('');
}

/** Regeln aus dem Formular (undefined = Reiter nicht vorhanden) */
export function readRules(d: FormData): { rules: Rule[] } | undefined {
  if (!d.get('rules-present')) return undefined;
  const dirs = d.getAll('rule-dir').map(String), targets = d.getAll('rule-target').map(String);
  const prefixes = d.getAll('rule-prefix').map(String), ports = d.getAll('rule-port').map(String), gaps = d.getAll('rule-gap');
  const rules = dirs.map((dir, i) => cleanRule({ dir, target: targets[i], prefix: prefixes[i], port: ports[i], gap: gaps[i] }))
    .filter((r): r is Rule => !!r);
  return { rules };
}

/**
 * Verhalten: Regeln hinzufügen/entfernen, Anschlusspunkt-Auswahl je Richtung aktuell halten, auf alle übertragen.
 * ports() liefert die aktuellen Punkte dieser Maschine (aus dem Reiter „Anschlusspunkte“).
 */
export function bindRules(form: HTMLFormElement, c: Catalog, a: Asset, ports: () => Port[]) {
  const box = form.querySelector<HTMLElement>('[data-rules]');
  if (!box) return;

  const fillPorts = (row: HTMLElement) => {
    const dir = row.querySelector<HTMLInputElement>('[name=rule-dir]')!.value as RuleDir;
    const sel = row.querySelector<HTMLSelectElement>('[name=rule-port]')!;
    const cur = sel.value;
    const list = ports().filter((p) => p.name !== INSERT_NAME && portRuleDir(p) === dir).map((p) => p.name);
    if (dir === 'hinten') list.unshift(INSERT_NAME);
    const names = [...new Set(list)];
    if (cur && !names.includes(cur)) names.push(cur);
    sel.innerHTML = `<option value="">jeder in dieser Richtung</option>${names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}`;
    // neue Regel: ersten passenden Punkt vorschlagen
    sel.value = cur || (row.dataset.fresh ? names[0] ?? '' : '');
    delete row.dataset.fresh;
  };
  const refreshPorts = () => box.querySelectorAll<HTMLElement>('[data-rule-row]').forEach(fillPorts);
  refreshPorts();
  form.addEventListener('ports-changed', refreshPorts);

  box.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    const add = t.closest<HTMLElement>('[data-add-rule]');
    if (add) {
      const dir = add.dataset.addRule as RuleDir;
      const list = box.querySelector<HTMLElement>(`[data-dir="${dir}"] [data-rule-list]`)!;
      list.insertAdjacentHTML('beforeend', ruleRowHtml({ dir, target: '', port: '', gap: 0 }, c));
      const row = list.lastElementChild as HTMLElement;
      row.dataset.fresh = '1';
      fillPorts(row);
      form.dispatchEvent(new Event('input', { bubbles: true }));
      row.querySelector<HTMLSelectElement>('[name=rule-target]')?.focus();
    }
    const rm = t.closest('[data-remove-rule]');
    if (rm) {
      rm.closest('[data-rule-row]')?.remove();
      form.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const copy = t.closest<HTMLButtonElement>('[data-rules-copy]');
    if (copy) {
      const r = readRules(new FormData(form));
      const others = sameFamily(a, c);
      if (!r || !others.length) return;
      const missing = r.rules.find((x) => !x.target);
      if (missing) { toast('Bitte zuerst bei jeder Regel eine Maschine wählen.', 'err'); return; }
      if (!confirm(`Die ${r.rules.length} Regel(n) dieser Maschine auf ${others.length} weitere Maschinen „${family(a.name)}…“ übertragen?\nDeren bisherige Regeln werden dabei ersetzt.`)) return;
      copy.disabled = true;
      try {
        await Promise.all(others.map((o) => patchAsset(o.id, (x) => ({ ...x, rules: r.rules }))));
        toast(`Auf ${others.length} Maschinen übertragen`);
        form.requestSubmit(); // diese Maschine mitspeichern
      } catch (err) {
        toast(`Übertragen fehlgeschlagen: ${(err as Error).message}`, 'err');
      } finally {
        copy.disabled = false;
      }
    }
  });
  // anderer Maschine gewählt: „Gilt für“ anpassen (Namensanfang)
  box.addEventListener('change', (e) => {
    const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('[name=rule-target]');
    if (!sel) return;
    const row = sel.closest<HTMLElement>('[data-rule-row]')!;
    const pre = row.querySelector<HTMLSelectElement>('[name=rule-prefix]')!;
    const was = !!pre.value;
    pre.innerHTML = prefixOptions(c, sel.value, undefined);
    if (was && pre.options.length > 1) pre.selectedIndex = 1;
  });
}
