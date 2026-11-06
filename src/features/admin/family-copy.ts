import { patchAsset, type Catalog } from '@/data/catalog-repo';
import { isGroup, type Asset } from '@/domain/catalog';
import { family } from '@/domain/rules';
import { esc, toast } from '@/ui/dom';
import { readOrigin } from './model-section';
import { readPorts } from './ports-section';

/**
 * „Auf alle Maschinen ‚CSMK…‘ übertragen“ für Nullpunkt und Einfügepunkt (0.035).
 * Gleiche Art = gleicher Namensanfang (erstes Wort des Namens). Maße und Modelle der anderen bleiben, wie sie sind.
 */
type Kind = 'origin' | 'insert';
const LABEL: Record<Kind, string> = { origin: 'Nullpunkt', insert: 'Einfügepunkt' };

export const sameFamily = (a: Asset, c: Catalog) => {
  const fam = family(a.name);
  return fam ? c.assets.filter((o) => o.id !== a.id && !isGroup(o) && family(o.name) === fam) : [];
};

export function familyCopyHtml(kind: Kind, a: Asset, c: Catalog): string {
  const fam = family(a.name);
  const n = sameFamily(a, c).length;
  return `<div class="row wrap family-copy">
    <button type="button" class="btn" data-family-copy="${kind}" ${n ? '' : 'disabled'}>⧉ ${LABEL[kind]} auf alle Maschinen „${esc(fam)}…“ übertragen (${n} weitere)</button>
  </div>`;
}

/** Was übertragen wird – aus dem aktuellen Formular */
function patchOf(kind: Kind, form: HTMLFormElement): ((o: Asset) => Asset) | string {
  const d = new FormData(form);
  if (kind === 'origin') {
    const o = readOrigin(d);
    if (!o) return 'Kein Nullpunkt gefunden.';
    // Ausrichtung (Drehung des Modells) gehört zum einzelnen Modell und bleibt bei jeder Maschine
    return (x) => ({ ...x, origin: { preset: o.preset, offset: [...o.offset], rotZ: o.rotZ, ...(x.origin?.align ? { align: x.origin.align } : {}) } });
  }
  const p = readPorts(d);
  if (!p) return 'Kein Einfügepunkt gefunden.';
  return (x) => ({ ...x, insert: p.insert, insertOffset: p.insertOffset });
}

export function bindFamilyCopy(form: HTMLFormElement, c: Catalog, a: Asset) {
  form.addEventListener('click', async (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-family-copy]');
    if (!btn) return;
    const kind = btn.dataset.familyCopy as Kind;
    const others = sameFamily(a, c);
    const patch = patchOf(kind, form);
    if (typeof patch === 'string') { toast(patch, 'err'); return; }
    const hint = kind === 'insert' && new FormData(form).get('ins-auto') === null
      ? '\nAchtung: Der Einfügepunkt ist von Hand gesetzt (feste Zahlen). Bei anderer Baulänge liegt er dann evtl. nicht an der Kante – besser „Automatisch“ mit Verschiebung.' : '';
    if (!confirm(`${LABEL[kind]} dieser Maschine auf ${others.length} weitere Maschinen „${family(a.name)}…“ übertragen?${hint}`)) return;
    btn.disabled = true;
    try {
      await Promise.all(others.map((o) => patchAsset(o.id, patch as (o: Asset) => Asset)));
      toast(`${LABEL[kind]} auf ${others.length} Maschinen übertragen`);
      form.requestSubmit(); // diese Maschine mitspeichern
    } catch (err) {
      toast(`Übertragen fehlgeschlagen: ${(err as Error).message}`, 'err');
    } finally {
      btn.disabled = false;
    }
  });
}
