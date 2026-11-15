import { errorText } from '@/core/errors';
import { patchAsset, type Catalog } from '@/data/catalog-repo';
import { kennung, type Asset } from '@/domain/catalog';
import { family, kurzOf } from '@/domain/rules';
import { esc, toast } from '@/ui/dom';
import { readOrigin } from './model-section';
import { pickMachines, scopeMembers } from './pick-dialog';
import { readPorts } from './ports-section';

/**
 * Nullpunkt und Einfügepunkt auf andere Maschinen übertragen (0.035, Auswahl seit 0.037):
 * gleicher Namensanfang oder gleiches Kurzzeichen, in der Liste einzeln an-/abhakbar.
 * Maße und Modelle der anderen bleiben, wie sie sind.
 */
type Kind = 'origin' | 'insert';
const LABEL: Record<Kind, string> = { origin: 'Nullpunkt', insert: 'Einfügepunkt' };

/** Andere Maschinen, die für das Übertragen in Frage kommen (gleicher Namensanfang oder gleiches Kurzzeichen) */
export const copyCandidates = (a: Asset, c: Catalog) =>
  (['name', 'kurz'] as const).reduce((n, s) => n + scopeMembers(c, a, s, a.id).length, 0);

export function copyButtonHtml(attr: string, label: string, a: Asset, c: Catalog): string {
  const fam = family(a.name), kurz = kurzOf(a);
  const what = [fam && `„${esc(fam)}…“`, kurz && `Kurzzeichen „${esc(kurz)}“`].filter(Boolean).join(' oder ');
  return `<button type="button" class="btn" ${attr} ${copyCandidates(a, c) ? '' : 'disabled'}>⧉ ${esc(label)} auf andere Maschinen übertragen…</button>
    ${what ? `<span class="muted small">Auswahl: ${what}</span>` : ''}`;
}

export function familyCopyHtml(kind: Kind, a: Asset, c: Catalog): string {
  return `<div class="row wrap family-copy">${copyButtonHtml(`data-family-copy="${kind}"`, LABEL[kind], a, c)}</div>`;
}

/**
 * Auswahl zeigen und `patch` auf die angehakten Maschinen anwenden; danach diese Maschine mitspeichern.
 */
export async function copyToPicked(form: HTMLFormElement, c: Catalog, a: Asset, label: string, patch: (o: Asset) => Asset, intro = '') {
  const pick = await pickMachines({
    title: `${label} übertragen`,
    intro: `Auf welche Maschinen soll ${esc(label === 'Regeln' ? 'das Regelwerk' : `der ${label}`)} von <strong>${esc(kennung(a))}</strong> übertragen werden? ${intro}`,
    c, base: a, exclude: a.id,
    scopes: ['name', 'kurz'],
    submit: (n) => `Auf ${n} Maschine${n === 1 ? '' : 'n'} übertragen`,
  });
  if (!pick?.ids.length) return;
  try {
    await Promise.all(pick.ids.map((id) => patchAsset(id, patch)));
    toast(`${label} auf ${pick.ids.length} Maschine${pick.ids.length === 1 ? '' : 'n'} übertragen`);
    form.requestSubmit(); // diese Maschine mitspeichern
  } catch (err) {
    toast(`Übertragen fehlgeschlagen: ${errorText(err)}`, 'err');
  }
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
    const patch = patchOf(kind, form);
    if (typeof patch === 'string') { toast(patch, 'err'); return; }
    const hint = kind === 'insert' && new FormData(form).get('ins-auto') === null
      ? '<br><strong>Achtung:</strong> Der Einfügepunkt ist von Hand gesetzt (feste Zahlen). Bei anderer Baulänge liegt er dann evtl. nicht an der Kante – besser „Automatisch“ mit Verschiebung.' : '';
    btn.disabled = true;
    try { await copyToPicked(form, c, a, LABEL[kind], patch, hint); } finally { btn.disabled = false; }
  });
}
