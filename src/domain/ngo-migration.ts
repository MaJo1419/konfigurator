/**
 * 0.087: Umstellung der NGO von der globalen Liste auf NGO-Vorlagen je Maschinenart (Best-effort).
 *
 * Je Maschinenart kommen alle NGO-Arten in die Vorlage, die mindestens eine Maschine dieser Art hat,
 * mit den Einträgen, die mindestens eine dieser Maschinen anbietet. Ids von NGO und Einträgen bleiben gleich,
 * damit die Zuweisungen der Maschinen (ngoIds/ngoChoices/ngoDefaults) und gespeicherte Auswahlen
 * in den Anlagen unverändert weiter passen. Standard-Haken = häufigster Standard der Maschinen.
 */
import { allowedChoices, choiceKey, defaultChoice, type Asset, type AssetType, type Ngo, type NgoChoice } from './catalog';

export function migrateNgosToTypes(types: AssetType[], assets: Asset[], global: Ngo[]): AssetType[] {
  const byId = new Map(global.map((n) => [n.id, n]));
  return types.map((t) => {
    if (t.ngos) return t; // schon umgestellt
    const members = assets.filter((a) => `${a.category}-${a.type}` === t.id);
    const ngos: Ngo[] = [];
    for (const n of global) {
      const users = members.filter((a) => a.ngoIds.includes(n.id));
      if (!users.length) continue;
      if (n.kind !== 'choice') { ngos.push(clone(n)); continue; }
      const offered = new Set(users.flatMap((a) => allowedChoices(n, a).map(choiceKey)));
      const votes = new Map<string, number>();
      for (const a of users) {
        const d = defaultChoice(n, a);
        if (d) votes.set(choiceKey(d), (votes.get(choiceKey(d)) ?? 0) + 1);
      }
      const top = [...votes].sort((x, y) => y[1] - x[1])[0]?.[0];
      const choices: NgoChoice[] = n.choices
        .filter((ch) => offered.has(choiceKey(ch)))
        .map((ch) => ({ ...clone(ch), id: choiceKey(ch), ...(choiceKey(ch) === top ? { isDefault: true } : {}) }));
      if (choices.length) ngos.push({ ...clone(n), choices });
    }
    // Reihenfolge wie bisher die globale Liste
    ngos.sort((x, y) => global.indexOf(byId.get(x.id)!) - global.indexOf(byId.get(y.id)!));
    return { ...t, ngos };
  });
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
