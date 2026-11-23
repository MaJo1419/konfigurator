/**
 * 0.251 Maschinengruppen im Konfigurator: Gruppen als Karten in der Leiste (Pseudo-Asset, passt wie die erste
 * Maschine) und „Als Maschinengruppe abspeichern“ im 3D-Raum einer Gruppe.
 */
import { errorText } from '@/core/errors';
import { authErrorText, isAdmin, loginAdmin } from '@/data/auth';
import { newId, saveMachineGroup, type Catalog } from '@/data/catalog-repo';
import { GROUP_CATEGORY, type Asset, type Project, type ProjectItem } from '@/domain/catalog';
import { carry } from '@/domain/chain';
import { groupAssetId, groupItemsFromProject, lenText, missingPlace, readLen, type MachineGroup } from '@/domain/machine-groups';
import { openDialog, fail } from '@/ui/dialog';
import { esc, toast } from '@/ui/dom';

/** Karte einer Gruppe: sieht aus wie ein Asset, `lead` ist die erste Maschine (für Punkte und Regelwerk) */
export interface GroupOffer { asset: Asset; group: MachineGroup; lead: Asset; leadItem: ProjectItem }

/**
 * Alle angebotenen Gruppen (aktiv, alle Maschinen noch im Katalog), Schlüssel = Pseudo-ID „grp:…“.
 * `price` rechnet den Preis einer Position wie in der Anlage (mit NGO/GO der Gruppe).
 */
export function groupOffers(c: Catalog, byId: Map<string, Asset>, price: (it: ProjectItem, a: Asset) => number): Map<string, GroupOffer> {
  const out = new Map<string, GroupOffer>();
  for (const g of c.machineGroups ?? []) {
    if (g.inactive || !g.items.length || g.items.some((it) => !byId.has(it.assetId))) continue;
    const leadItem = g.items[0];
    const lead = byId.get(leadItem.assetId)!;
    const total = g.items.reduce((s, it) => s + price(it, byId.get(it.assetId)!), 0);
    const kurz = g.items.map((it) => { const a = byId.get(it.assetId)!; return (a.kurz ?? '').trim() || a.type; }).join(' + ');
    const desc = [g.info?.trim(), lenText(g), `${g.items.length} Maschinen: ${kurz}`].filter(Boolean).join(' · ');
    const asset: Asset = {
      ...lead,
      id: groupAssetId(g), category: GROUP_CATEGORY, type: '', name: g.name, kurz: 'MG', wwSeite: undefined,
      description: desc, price: total, fields: {}, ngoIds: [], ngoTemplate: undefined, ngoChoices: undefined, ngoDefaults: undefined,
      components: undefined, gen: undefined, rules: lead.rules, inactive: g.inactive, updatedAt: g.updatedAt,
    };
    out.set(asset.id, { asset, group: g, lead, leadItem });
  }
  return out;
}

/** Teile für das 3D-Objekt der Gruppe (Lage relativ zur ersten Maschine) */
export function groupParts(o: GroupOffer, byId: Map<string, Asset>) {
  const from = o.leadItem.place ?? { x: 0, y: 0, z: 0, rot: 0 };
  const zero = { x: 0, y: 0, z: 0, rot: 0 };
  return o.group.items.map((it) => ({ asset: byId.get(it.assetId)!, item: it, place: it.place ? carry(from, zero, it.place) : zero }));
}

/**
 * „Als Maschinengruppe abspeichern“: Dialog Name, Info, Holzlänge; legt die Gruppe an bzw. überschreibt sie.
 * `onSaved` bekommt die gespeicherte Gruppe (für den 3D-Raum).
 */
export function openSaveGroupDialog(p: Project, c: Catalog, onSaved: (g: MachineGroup) => void): void {
  if (!p.items.length) { toast('Der 3D-Raum ist noch leer – zuerst Maschinen aneinanderreihen.', 'err'); return; }
  if (missingPlace(p.items)) { toast('Bitte kurz warten, bis alle Maschinen im 3D stehen.', 'err'); return; }
  const old = p.groupDraft?.groupId ? c.machineGroups.find((g) => g.id === p.groupDraft!.groupId) : undefined;
  const name = old?.name ?? (p.name.startsWith('Neue Maschinengruppe') ? '' : p.name);
  openDialog({
    title: old ? 'Maschinengruppe speichern' : 'Als Maschinengruppe abspeichern',
    submitLabel: old ? 'Speichern' : 'Als Maschinengruppe abspeichern',
    body: `
      <p class="muted small">${p.items.length} Maschinen in dieser Aufstellung, mit allen eingestellten Optionen (NGO und GO).
        Die erste Maschine ist der Einfügepunkt der Gruppe, an die Anschlusspunkte der letzten wird weitergebaut.</p>
      <label>Name der Gruppe <input name="name" required maxlength="80" value="${esc(name)}" placeholder="z. B. Spanerlinie 2 m" autofocus /></label>
      <label>Infos <textarea name="info" rows="3" placeholder="frei, z. B. wofür die Gruppe gedacht ist">${esc(old?.info ?? '')}</textarea></label>
      <div class="grid2">
        <label>Holzlänge min. (mm) <input name="minLen" inputmode="numeric" value="${old?.minLen ?? ''}" placeholder="leer = egal" /></label>
        <label>Holzlänge max. (mm) <input name="maxLen" inputmode="numeric" value="${old?.maxLen ?? ''}" placeholder="leer = egal" /></label>
      </div>
      ${isAdmin() ? '' : `<p class="muted small">Maschinengruppen darf nur der Admin speichern.</p>
        <label>Admin-Passwort <input name="password" type="password" autocomplete="current-password" required /></label>`}`,
    onSubmit: async (form) => {
      const v = (k: string) => (form.elements.namedItem(k) as HTMLInputElement).value;
      const n = v('name').trim();
      if (!n) fail('Bitte einen Namen eingeben.');
      const minLen = readLen(v('minLen')), maxLen = readLen(v('maxLen'));
      if (v('minLen').trim() && !minLen) fail('Holzlänge min.: bitte eine Zahl in mm (oder leer lassen).');
      if (v('maxLen').trim() && !maxLen) fail('Holzlänge max.: bitte eine Zahl in mm (oder leer lassen).');
      if (minLen && maxLen && minLen > maxLen) fail('Die min. Holzlänge ist größer als die max.');
      if (!isAdmin()) {
        const pw = v('password');
        if (!pw) fail('Bitte Admin-Passwort eingeben.');
        try { await loginAdmin(pw); } catch (e) { fail(authErrorText(e)); }
      }
      const now = Date.now();
      const g: MachineGroup = {
        id: old?.id ?? newId('mg'), name: n, info: v('info').trim() || undefined, minLen, maxLen,
        items: groupItemsFromProject(p.items), draftId: p.id, inactive: old?.inactive, createdAt: old?.createdAt ?? now, updatedAt: now,
      };
      try { await saveMachineGroup(g); } catch (e) { fail(`Speichern fehlgeschlagen: ${errorText(e)}`); }
      toast(old ? `Maschinengruppe „${n}“ gespeichert` : `Maschinengruppe „${n}“ angelegt – im Konfigurator unter MG`);
      onSaved(g);
    },
  });
}
