import type { Catalog } from '@/data/catalog-repo';
import { isGroup, kennung, type Asset } from '@/domain/catalog';
import { family, kurzOf } from '@/domain/rules';
import { openDialog } from '@/ui/dialog';
import { esc } from '@/ui/dom';

/**
 * Auswahlfenster „Für welche Maschinen?“ (0.037):
 * gleicher Namensanfang (z. B. alle CSMK…) oder gleiches Kurzzeichen (z. B. alle Se),
 * darunter die Liste zum Anhaken – alle mit einem Klick, einzelne wieder abhaken.
 * Wird beim Übertragen (Nullpunkt, Einfügepunkt, Regeln) und bei „Gilt für“ der Regeln benutzt.
 */
export type Scope = 'one' | 'name' | 'kurz';

export interface PickResult {
  scope: Scope;
  /** Namensanfang bzw. Kurzzeichen der Gruppe */
  key: string;
  ids: string[];
  /** true = alle der Gruppe angehakt */
  all: boolean;
}

const machines = (c: Catalog) => c.assets.filter((x) => !isGroup(x));

/** Maschinen der Gruppe (sortiert nach Nummer); `exclude` = diese Maschine selbst weglassen */
export function scopeMembers(c: Catalog, base: Asset, scope: Scope, exclude?: string): Asset[] {
  const key = scopeKey(base, scope);
  const list = scope === 'one' ? [base]
    : !key ? []
    : machines(c).filter((m) => (scope === 'name' ? family(m.name) : kurzOf(m)) === key);
  return list.filter((m) => m.id !== exclude).sort((x, y) => x.id.localeCompare(y.id));
}

export const scopeKey = (base: Asset, scope: Scope) => scope === 'name' ? family(base.name) : scope === 'kurz' ? kurzOf(base) : base.id;

export function scopeLabel(scope: Scope, key: string): string {
  return scope === 'name' ? `gleicher Namensanfang „${key}…“` : scope === 'kurz' ? `gleiches Kurzzeichen „${key}“` : 'nur diese Maschine';
}

export function pickMachines(opts: {
  title: string;
  /** Hinweis oben im Fenster (HTML) */
  intro?: string;
  c: Catalog;
  base: Asset;
  scopes: Scope[];
  scope?: Scope;
  /** vorher angehakt (sonst alle der Gruppe) */
  checked?: string[];
  exclude?: string;
  /** Text des Knopfs, n = Anzahl angehakter */
  submit: (n: number) => string;
  /** Text, wenn alle angehakt sind (für Regeln: „neue kommen automatisch dazu“) */
  allHint?: (scope: Scope, key: string) => string;
}): Promise<PickResult | null> {
  const { c, base, exclude } = opts;
  const types = new Map(c.types.map((t) => [t.id, t.name]));
  let scope: Scope = opts.scope && opts.scopes.includes(opts.scope) ? opts.scope : opts.scopes[0];
  let checked = new Set(opts.checked ?? scopeMembers(c, base, scope, exclude).map((m) => m.id));

  const radios = opts.scopes.map((s) => {
    const key = scopeKey(base, s);
    const n = scopeMembers(c, base, s, exclude).length;
    const off = s !== 'one' && (!key || !n);
    return `<label class="pick-scope${off ? ' off' : ''}">
      <input type="radio" name="pick-scope" value="${s}" ${s === scope ? 'checked' : ''} ${off ? 'disabled' : ''} />
      <span><strong>${esc(s === 'one' ? 'Nur diese Maschine' : s === 'name' ? 'Gleicher Namensanfang' : 'Gleiches Kurzzeichen')}</strong>
        <small>${s === 'one' ? esc(kennung(base)) : key ? `„${esc(key)}${s === 'name' ? '…' : ''}“ · ${n} Maschine${n === 1 ? '' : 'n'}` : 'kein Kurzzeichen eingetragen'}</small></span>
    </label>`;
  }).join('');

  const dlg = openDialog({
    title: opts.title,
    wide: true,
    submitLabel: opts.submit(checked.size),
    body: `${opts.intro ? `<p class="muted small">${opts.intro}</p>` : ''}
      <div class="pick-scopes">${radios}</div>
      <div class="pick-tools">
        <button type="button" class="btn small" data-pick-all>☑ Alle anhaken</button>
        <button type="button" class="btn small" data-pick-none>☐ Keine</button>
        <input type="search" class="pick-filter" placeholder="Filtern…" aria-label="Liste filtern" data-pick-filter />
        <span class="pick-count muted small" data-pick-count></span>
      </div>
      <div class="pick-list" data-pick-list></div>
      <p class="muted small pick-hint" data-pick-hint></p>`,
    onSubmit: () => {
      if (scope !== 'one' && !checked.size) throw new Error('Bitte mindestens eine Maschine anhaken.');
      const members = scopeMembers(c, base, scope, exclude);
      const ids = members.map((m) => m.id).filter((id) => checked.has(id));
      result = { scope, key: scopeKey(base, scope), ids, all: ids.length === members.length };
    },
  });
  let result: PickResult | null = null;
  const list = dlg.querySelector<HTMLElement>('[data-pick-list]')!;
  const count = dlg.querySelector<HTMLElement>('[data-pick-count]')!;
  const hint = dlg.querySelector<HTMLElement>('[data-pick-hint]')!;
  const filter = dlg.querySelector<HTMLInputElement>('[data-pick-filter]')!;
  const submitBtn = dlg.querySelector<HTMLButtonElement>('[type=submit]')!;
  const tools = dlg.querySelector<HTMLElement>('.pick-tools')!;

  const update = () => {
    const members = scopeMembers(c, base, scope, exclude);
    const n = members.filter((m) => checked.has(m.id)).length;
    count.textContent = scope === 'one' ? '' : `${n} von ${members.length} angehakt`;
    submitBtn.textContent = opts.submit(scope === 'one' ? 1 : n);
    hint.textContent = opts.allHint && scope !== 'one' && n === members.length ? opts.allHint(scope, scopeKey(base, scope)) : '';
  };
  const render = () => {
    const members = scopeMembers(c, base, scope, exclude);
    const q = filter.value.trim().toLowerCase();
    tools.hidden = scope === 'one';
    list.innerHTML = members.map((m) => {
      const label = kennung(m);
      const hide = q && !`${label} ${types.get(m.type) ?? ''}`.toLowerCase().includes(q);
      return `<label class="pick-row" ${hide ? 'hidden' : ''}>
        <input type="checkbox" value="${esc(m.id)}" ${scope === 'one' || checked.has(m.id) ? 'checked' : ''} ${scope === 'one' ? 'disabled' : ''} />
        <span class="pick-name">${esc(label)}</span>
        <span class="muted small">${esc(types.get(m.type) ?? '')}</span>
      </label>`;
    }).join('') || '<p class="muted small">Keine Maschinen in dieser Gruppe.</p>';
    update();
  };
  render();

  dlg.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === 'pick-scope') {
      scope = t.value as Scope;
      checked = new Set(scopeMembers(c, base, scope, exclude).map((m) => m.id));
      filter.value = '';
      render();
    } else if (t.type === 'checkbox' && t.closest('[data-pick-list]')) {
      if (t.checked) checked.add(t.value); else checked.delete(t.value);
      update();
    }
  });
  filter.addEventListener('input', render);
  // „Alle“/„Keine“ wirken auf die sichtbaren (gefilterten) Zeilen
  const setVisible = (on: boolean) => {
    list.querySelectorAll<HTMLInputElement>('.pick-row:not([hidden]) input').forEach((i) => { i.checked = on; if (on) checked.add(i.value); else checked.delete(i.value); });
    update();
  };
  dlg.querySelector('[data-pick-all]')!.addEventListener('click', () => setVisible(true));
  dlg.querySelector('[data-pick-none]')!.addEventListener('click', () => setVisible(false));

  return new Promise((resolve) => dlg.addEventListener('close', () => resolve(result)));
}
