import type { Catalog } from '@/data/catalog-repo';
import { displayName, isGroup, kennung, type Asset } from '@/domain/catalog';
import type { Port } from '@/domain/ports';
import { cleanRule, family, INSERT_NAME, kurzOf, portRuleDir, reverseRules, RULE_DIRS, type Rule, type RuleDir } from '@/domain/rules';
import { esc, toast } from '@/ui/dom';
import { copyButtonHtml, copyToPicked } from './family-copy';
import { pickMachines, scopeMembers, type Scope } from './pick-dialog';
import { typeGapsBoxHtml } from './type-gaps-tab';

/**
 * Reiter „Regeln“ auf der Maschinen-Seite (0.033):
 * je Richtung (vorne, hinten, links, rechts), welche Maschine an welchem Anschlusspunkt mit welchem Abstand ansetzen darf.
 * Die Umkehrung (rückwärts) wird nur angezeigt, sie gilt automatisch.
 */
export function rulesTabHtml(a: Asset, c: Catalog): string {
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
    <div class="row wrap rule-copy family-copy">${copyButtonHtml('data-rules-copy', 'Regeln', a, c)}</div>
    <p class="muted small">Übertragen ersetzt die Regeln der angehakten Maschinen durch diese hier und speichert diese Maschine mit.</p>
    ${typeGapsBoxHtml(family(a.name), c)}
  </fieldset>`;
}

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

/** Zu welcher Auswahl gehört die Regel? */
function ruleScope(r: Pick<Rule, 'prefix' | 'kurz' | 'targets'>, c: Catalog, base: Asset | undefined): Scope {
  if (r.prefix) return 'name';
  if (r.kurz) return 'kurz';
  if (r.targets?.length && base) {
    const inName = scopeMembers(c, base, 'name').map((m) => m.id);
    return r.targets.every((t) => inName.includes(t)) ? 'name' : 'kurz';
  }
  return 'one';
}

/** Kurztext für den Knopf „Gilt für“ */
export function scopeSummary(r: Pick<Rule, 'target' | 'prefix' | 'kurz' | 'targets'>, c: Catalog): string {
  const n = (f: (m: Asset) => boolean) => c.assets.filter((x) => !isGroup(x) && f(x)).length;
  if (r.targets?.length) return `${r.targets.length} ausgewählte Maschine${r.targets.length === 1 ? '' : 'n'}`;
  if (r.prefix) return `alle „${r.prefix}…“ (${n((x) => family(x.name) === r.prefix)})`;
  if (r.kurz) return `alle Kurzzeichen „${r.kurz}“ (${n((x) => kurzOf(x) === r.kurz)})`;
  return 'nur diese Maschine';
}

function ruleRowHtml(r: Rule, c: Catalog): string {
  return `<div class="rule-row" data-rule-row>
    <input type="hidden" name="rule-dir" value="${r.dir}" />
    <label class="rule-target">Erlaubte Maschine<select name="rule-target">${targetOptions(c, r.target)}</select></label>
    <label class="rule-prefix">Gilt für<button type="button" class="btn scope-btn" data-pick-scope ${r.target ? '' : 'disabled'}><span data-scope-text>${esc(scopeSummary(r, c))}</span> <span aria-hidden="true">▾</span></button>
      <input type="hidden" name="rule-prefix" value="${esc(r.prefix ?? '')}" />
      <input type="hidden" name="rule-kurz" value="${esc(r.kurz ?? '')}" />
      <input type="hidden" name="rule-targets" value="${esc((r.targets ?? []).join(','))}" /></label>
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
      <span class="muted small">– weil dort „${esc(rule.prefix || rule.kurz || rule.targets?.length ? scopeSummary(rule, c) : displayName(a))}“ ${esc(dir)} erlaubt ist · über deren Punkt ${esc(rule.port || dir)} · Abstand ${rule.gap.toLocaleString('de-DE')} mm</span></span>
    </div>`;
  }).join('');
}

/** Regeln aus dem Formular (undefined = Reiter nicht vorhanden) */
export function readRules(d: FormData): { rules: Rule[] } | undefined {
  if (!d.get('rules-present')) return undefined;
  const dirs = d.getAll('rule-dir').map(String), targets = d.getAll('rule-target').map(String);
  const prefixes = d.getAll('rule-prefix').map(String), kurze = d.getAll('rule-kurz').map(String);
  const lists = d.getAll('rule-targets').map((v) => String(v).split(',').filter(Boolean));
  const ports = d.getAll('rule-port').map(String), gaps = d.getAll('rule-gap');
  const rules = dirs.map((dir, i) => cleanRule({ dir, target: targets[i], prefix: prefixes[i], kurz: kurze[i], targets: lists[i], port: ports[i], gap: gaps[i] }))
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
      if (!r) return;
      if (r.rules.length !== box.querySelectorAll('[data-rule-row]').length) { toast('Bitte zuerst bei jeder Regel eine Maschine wählen.', 'err'); return; }
      copy.disabled = true;
      try { await copyToPicked(form, c, a, 'Regeln', (x) => ({ ...x, rules: r.rules.map((y) => ({ ...y })) }), `${r.rules.length} Regel${r.rules.length === 1 ? '' : 'n'}; deren bisherige Regeln werden ersetzt.`); }
      finally { copy.disabled = false; }
    }
    const pickBtn = t.closest<HTMLButtonElement>('[data-pick-scope]');
    if (pickBtn) await pickScope(pickBtn.closest<HTMLElement>('[data-rule-row]')!);
  });
  // „Gilt für“ wählen: nur diese Maschine, Namensanfang oder Kurzzeichen; einzelne abhakbar
  const field = (row: HTMLElement, n: string) => row.querySelector<HTMLInputElement>(`[name=${n}]`)!;
  const rowRule = (row: HTMLElement) => ({
    target: row.querySelector<HTMLSelectElement>('[name=rule-target]')!.value,
    prefix: field(row, 'rule-prefix').value || undefined,
    kurz: field(row, 'rule-kurz').value || undefined,
    targets: field(row, 'rule-targets').value.split(',').filter(Boolean),
  });
  const setScope = (row: HTMLElement, v: { prefix?: string; kurz?: string; targets?: string[] }) => {
    field(row, 'rule-prefix').value = v.prefix ?? '';
    field(row, 'rule-kurz').value = v.kurz ?? '';
    field(row, 'rule-targets').value = (v.targets ?? []).join(',');
    const r = rowRule(row);
    row.querySelector<HTMLElement>('[data-scope-text]')!.textContent = scopeSummary({ ...r, targets: r.targets.length ? r.targets : undefined }, c);
    row.querySelector<HTMLButtonElement>('[data-pick-scope]')!.disabled = !r.target;
    form.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const pickScope = async (row: HTMLElement) => {
    const r = rowRule(row);
    const base = c.assets.find((x) => x.id === r.target);
    if (!base) { toast('Bitte zuerst eine Maschine wählen.', 'err'); return; }
    const scope = ruleScope({ ...r, targets: r.targets.length ? r.targets : undefined }, c, base);
    const pick = await pickMachines({
      title: 'Regel gilt für',
      intro: `Welche Maschinen dürfen nach dieser Regel an <strong>${esc(kennung(a))}</strong>?`,
      c, base, scope,
      scopes: ['one', 'name', 'kurz'],
      checked: r.targets.length ? r.targets : undefined,
      submit: () => 'Übernehmen',
      allHint: (s, key) => `Alle angehakt: Neue Maschinen mit ${s === 'name' ? `Namensanfang „${key}…“` : `Kurzzeichen „${key}“`} gelten später automatisch mit.`,
    });
    if (!pick) return;
    if (pick.scope === 'one') setScope(row, {});
    else if (pick.all) setScope(row, pick.scope === 'name' ? { prefix: pick.key } : { kurz: pick.key });
    else setScope(row, { targets: pick.ids });
  };

  // andere Maschine gewählt: Auswahl auf deren Namensanfang/Kurzzeichen umstellen
  box.addEventListener('change', (e) => {
    const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('[name=rule-target]');
    if (!sel) return;
    const row = sel.closest<HTMLElement>('[data-rule-row]')!;
    const r = rowRule(row);
    const t = c.assets.find((x) => x.id === sel.value);
    if (t && r.prefix) setScope(row, { prefix: family(t.name) || undefined });
    else if (t && r.kurz) setScope(row, { kurz: kurzOf(t) || undefined });
    else setScope(row, {});
  });
}
