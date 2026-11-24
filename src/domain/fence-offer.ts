/**
 * 0.280 Sicherheitszaun im Angebot: je Zaun eine Position „Schutzzaun“ (Kurzzeichen SZ1 …) nach den Maschinen.
 * Die Teile stehen als Zeilen mit Stückzahl und Preis darunter; Passfelder kosten wie ein Standardelement (Basti).
 */
import type { Asset } from './catalog';
import { fenceBom, fenceLayout, fencePrice, fenceSummary, fenceTags, insertTags, type Fence, type FenceAssets } from './fence';
import { posNumber, type Offer, type OfferPosition } from './offer';

const fenceAsset = (std: Asset | undefined): Asset => ({
  ...(std ?? {}),
  id: '',
  kurz: 'SZ',
  name: 'Schutzzaun',
  category: std?.category ?? '',
  type: std?.type ?? '',
  description: '',
  price: 0,
  fields: {},
  ngoIds: [],
  createdAt: std?.createdAt ?? 0,
  updatedAt: std?.updatedAt ?? 0,
} as Asset);

/** Positionen der Zäune; `start` = Anzahl Positionen davor (Nummern laufen weiter: 070, 080 …) */
export function fenceOfferPositions(fences: Fence[], fa: FenceAssets, start: number): OfferPosition[] {
  const tags = fenceTags(fences);
  const it = insertTags(fences, fa);
  return fences.map((f, i) => {
    const bom = fenceBom(f, fa, it);
    const total = fencePrice(bom);
    return {
      uid: `fence:${f.id}`,
      pos: f.pos?.trim() || posNumber(start + i),
      label: tags.get(f.id) ?? '',
      asset: fenceAsset(fa.std),
      subtitle: 'Sicherheit · Schutzzaun',
      info: `${fenceSummary(f)}\nPfosten 50 × 50 mm, 2000 mm hoch, Grundplatte 200 × 200 mm · Gitter 1600 mm hoch, 200 mm über Boden, Masche 80 × 80 · Türen mit Sturz, Durchgang 2000 mm${fenceLayout(f).fields.some((x) => x.kind === 'portal') ? ' · Portal: Gitter 600 mm hoch ab 1200 mm, darunter frei' : ''}`,
      accessories: bom.map((l) => ({ art: 'Zaun', text: `${l.count}× ${l.tags?.length ? `${l.tags.join(', ')} ` : ''}${l.name}${l.note ? ` (${l.note})` : ''}`, price: Math.round(l.count * l.each * 100) / 100 })),
      machinePrice: 0,
      accessoryPrice: total,
      total,
    };
  });
}

/** Angebot um die Zäune ergänzen (Zäune mit Punkten wie heute) */
export function withFences(offer: Offer, fences: Fence[], fa: FenceAssets): Offer {
  const shown = fences.filter((f) => f.pts.length >= 2);
  if (!shown.length) return offer;
  const pos = fenceOfferPositions(shown, fa, offer.positions.length);
  return { ...offer, positions: [...offer.positions, ...pos], total: offer.total + pos.reduce((s, p) => s + p.total, 0) };
}
