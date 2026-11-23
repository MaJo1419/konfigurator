/**
 * 0.251 Admin → Maschinengruppen (neu): Gruppen werden in einem 3D-Raum gebaut (wie eine Anlage) und dort mit
 * „Als Maschinengruppe abspeichern“ in den Katalog gelegt. Hier: Liste, im 3D bearbeiten, aktiv/inaktiv, löschen.
 * Alte Maschinengruppen (Preis-Bündel ohne 3D, Kategorie MG) lassen sich hier endgültig löschen (Basti 2026-11-23).
 */
import { errorText } from '@/core/errors';
import { navigate } from '@/core/router';
import { deleteAsset, deleteMachineGroup, saveMachineGroup, type Catalog } from '@/data/catalog-repo';
import { createGroupDraft, deleteProject, getProject } from '@/data/projects-repo';
import { formatEuro, isGroup, itemNgoSet, itemPrice, kennung, type Asset } from '@/domain/catalog';
import { lenText, type MachineGroup } from '@/domain/machine-groups';
import { openDialog } from '@/ui/dialog';
import { esc, onAction, toast } from '@/ui/dom';

export function renderMachineGroupsTab(panel: HTMLElement, c: Catalog): void {
  const byId = new Map(c.assets.map((a) => [a.id, a]));
  const legacy = c.assets.filter(isGroup);
  const short = (a: Asset) => (a.kurz ?? '').trim() || a.type;
  const row = (g: MachineGroup) => {
    const missing = g.items.filter((it) => !byId.has(it.assetId)).length;
    const price = g.items.reduce((s, it) => { const a = byId.get(it.assetId); return a ? s + itemPrice(a, it.selections, byId, itemNgoSet(it, a, c), it) : s; }, 0);
    const list = g.items.map((it) => { const a = byId.get(it.assetId); return a ? short(a) : '⚠'; }).join(' → ');
    return `<tr>
      <td><button type="button" class="link-btn" data-action="mg-open" data-id="${esc(g.id)}" title="Im 3D-Raum öffnen und ändern"><b>${esc(g.name)}</b></button>
        ${g.info ? `<div class="muted small">${esc(g.info)}</div>` : ''}</td>
      <td>${g.items.length} · <span class="muted small">${esc(list)}</span>${missing ? `<div class="err small">⚠ ${missing} Maschine(n) fehlen im Katalog – Gruppe wird nicht angeboten</div>` : ''}</td>
      <td class="small">${esc(lenText(g).replace('Holzlänge ', '') || '–')}</td>
      <td class="num">${formatEuro(price)}</td>
      <td><input type="checkbox" data-mg-active="${esc(g.id)}" ${g.inactive ? '' : 'checked'} title="✓ = wird im Konfigurator angeboten" aria-label="Aktiv" /></td>
      <td class="nowrap">
        <button type="button" class="btn small" data-action="mg-open" data-id="${esc(g.id)}">Im 3D bearbeiten</button>
        <button type="button" class="btn small danger" data-action="mg-delete" data-id="${esc(g.id)}" title="Gruppe löschen">🗑</button>
      </td></tr>`;
  };
  panel.innerHTML = `
    <div class="toolbar">
      <p class="muted grow">Eine Maschinengruppe ist ein Schnell-Einfüger: mehrere Maschinen in fester Aufstellung und Ausstattung (NGO und GO).
        Im Konfigurator steht sie in der Leiste unter <b>MG</b>. Sie passt dort, wo ihre <b>erste Maschine</b> passt; nach dem Einfügen sind es ganz normale Einzelmaschinen.</p>
      <button type="button" class="btn accent" data-action="mg-new">+ Maschinengruppe</button>
    </div>
    ${c.machineGroups.length ? `<div class="sheet-wrap"><table class="sheet mg-table">
      <thead><tr><th>Name</th><th>Maschinen</th><th>Holzlänge (mm)</th><th class="num">Preis</th><th>Aktiv</th><th></th></tr></thead>
      <tbody>${c.machineGroups.map(row).join('')}</tbody></table></div>`
    : '<p class="muted">Noch keine Maschinengruppen. „+ Maschinengruppe“ öffnet einen leeren 3D-Raum – dort Maschinen aneinanderreihen, einstellen und oben „Als Maschinengruppe abspeichern“ drücken.</p>'}
    ${legacy.length ? `<div class="card legacy-mg">
      <h3>Alte Maschinengruppen (${legacy.length})</h3>
      <p class="muted small">Das sind die bisherigen Preis-Bündel ohne 3D: ${esc(legacy.map((a) => a.name).join(', '))}.
        Sie werden im Konfigurator nicht mehr angeboten. Löschen entfernt sie endgültig aus dem Katalog; in Anlagen, in denen sie schon stehen, fehlt die Position danach.</p>
      <button type="button" class="btn danger" data-action="mg-legacy-delete">🗑 Alte Maschinengruppen löschen</button>
    </div>` : ''}`;

  panel.addEventListener('change', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLInputElement>('[data-mg-active]');
    const g = el && c.machineGroups.find((x) => x.id === el.dataset.mgActive);
    if (!el || !g) return;
    void saveMachineGroup({ ...g, inactive: el.checked ? undefined : true })
      .then(() => toast(el.checked ? `„${g.name}“ wird angeboten` : `„${g.name}“ ist inaktiv`))
      .catch((err) => toast(`Speichern fehlgeschlagen: ${errorText(err)}`, 'err'));
  });

  onAction(panel, {
    'mg-new': async () => {
      try { const p = await createGroupDraft('Neue Maschinengruppe'); navigate(`/anlage?id=${encodeURIComponent(p.id)}`); }
      catch (e) { toast(`Anlegen fehlgeschlagen: ${errorText(e)}`, 'err'); }
    },
    'mg-open': async (el) => {
      const g = c.machineGroups.find((x) => x.id === el.dataset.id);
      if (!g) return;
      try {
        // 3D-Raum weiterverwenden; fehlt er, wird er aus der gespeicherten Gruppe neu angelegt
        const p = g.draftId ? await getProject(g.draftId) : null;
        const id = p?.id ?? (await createGroupDraft(g.name, structuredClone(g.items), g.id)).id;
        if (!p) await saveMachineGroup({ ...g, draftId: id });
        navigate(`/anlage?id=${encodeURIComponent(id)}`);
      } catch (e) { toast(`Öffnen fehlgeschlagen: ${errorText(e)}`, 'err'); }
    },
    'mg-delete': (el) => {
      const g = c.machineGroups.find((x) => x.id === el.dataset.id);
      if (!g) return;
      openDialog({
        title: 'Maschinengruppe löschen',
        body: `<p>„${esc(g.name)}“ endgültig löschen? Anlagen, in die sie schon eingefügt wurde, bleiben unverändert (dort sind es Einzelmaschinen).</p>`,
        submitLabel: 'Löschen',
        onSubmit: async () => {
          await deleteMachineGroup(g.id);
          if (g.draftId) await deleteProject(g.draftId).catch(() => {});
          toast(`„${g.name}“ gelöscht`);
        },
      });
    },
    'mg-legacy-delete': () => {
      openDialog({
        title: 'Alte Maschinengruppen löschen',
        body: `<p>Diese ${legacy.length} alten Maschinengruppen werden endgültig aus dem Katalog gelöscht:</p>
          <ul>${legacy.map((a) => `<li>${esc(kennung(a))}</li>`).join('')}</ul>
          <p class="err small">Das lässt sich nicht rückgängig machen. Wo sie schon in Anlagen stehen, fehlt die Position danach.</p>`,
        submitLabel: `${legacy.length} löschen`,
        onSubmit: async () => {
          for (const a of legacy) await deleteAsset(a.id);
          toast(`${legacy.length} alte Maschinengruppen gelöscht`);
        },
      });
    },
  });
}
