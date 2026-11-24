/**
 * 0.280 Sicherheitszaun im Angebot: je Zaun eine Position „Schutzzaun“ (Kurzzeichen SZ1 …) nach den Maschinen.
 * Die Teile stehen als Zeilen mit Stückzahl und Preis darunter; Passfelder kosten wie ein Standardelement (Basti).
 */
import { formatEuro, type Asset } from './catalog';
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

const FENCE_INFO = 'Pfosten 50 × 50 mm, 2000 mm hoch, Grundplatte 200 × 200 mm · Gitter 1600 mm hoch, 200 mm über Boden, Masche 80 × 80 · Türen mit Sturz, Durchgang 2000 mm';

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
      info: `${fenceSummary(f)}\n${FENCE_INFO}${fenceLayout(f).fields.some((x) => x.kind === 'portal') ? ' · Portal: Gitter 600 mm hoch ab 1200 mm, darunter frei' : ''}`,
      accessories: bom.map((l) => ({ art: 'Zaun', text: `${l.count}× ${l.tags?.length ? `${l.tags.join(', ')} ` : ''}${l.name}${l.note ? ` (${l.note})` : ''}`, price: Math.round(l.count * l.each * 100) / 100 })),
      machinePrice: 0,
      accessoryPrice: total,
      total,
    };
  });
}

/**
 * 0.286 (Basti): alle Zäune zusammen als eine Position „Schutzzaun komplett“ ganz am Schluss, ohne Positionsnummer.
 * Gleiche Teile aller Zäune stehen zusammengezählt darunter.
 */
export function fenceOfferAsOne(fences: Fence[], fa: FenceAssets): OfferPosition {
  const lines = fenceOfferSummary(fences, fa);
  const total = Math.round(lines.reduce((s, l) => s + l.count * l.each, 0) * 100) / 100;
  return {
    uid: 'fence:all',
    pos: '',
    label: '',
    asset: { ...fenceAsset(fa.std), name: 'Schutzzaun komplett' } as Asset,
    subtitle: 'Sicherheit · Schutzzaun',
    info: `${fences.map((f) => fenceSummary(f)).join('\n')}\n${FENCE_INFO}${fences.some((f) => fenceLayout(f).fields.some((x) => x.kind === 'portal')) ? ' · Portal: Gitter 600 mm hoch ab 1200 mm, darunter frei' : ''}`,
    accessories: lines.map((l) => ({ art: 'Zaun', text: `${l.count}× ${l.name} à ${formatEuro(l.each)} = ${formatEuro(l.count * l.each)}${l.note ? ` (${l.note})` : ''}`, price: Math.round(l.count * l.each * 100) / 100 })),
    machinePrice: 0,
    accessoryPrice: total,
    total,
  };
}

/**
 * 0.289 (Basti): Sammelposition aufgeschlüsselt „Anzahl × Einzelpreis = Gesamt“ je Art, egal welches Maß:
 * Türen, Schiebetüren, Portale, Hydraulikschaltwände, Zaunelemente (Standard + Passfelder).
 * Kosten gleiche Arten je Maß verschieden (z. B. Tür 1000 / 1200), bekommt jeder Preis eine eigene Zeile.
 * Arten ohne Teile bekommen keine Zeile.
 */
export function fenceOfferSummary(fences: Fence[], fa: FenceAssets): { name: string; count: number; each: number; note?: string }[] {
  const groups: [string, (k: string) => boolean][] = [
    ['Zaunelemente (inkl. Passfelder)', (k) => k === 'std' || k.startsWith('pass|')],
    ['Türen', (k) => k.startsWith('door|')],
    ['Schiebetüren', (k) => k.startsWith('slide|')],
    ['Portale', (k) => k.startsWith('portal|')],
    ['Hydraulikschaltwände', (k) => k === 'hyd'],
  ];
  const bom = fences.flatMap((f) => fenceBom(f, fa));
  const out: { name: string; count: number; each: number; note?: string }[] = [];
  for (const [name, of] of groups) {
    const by = new Map<number, { count: number; note?: string }>();
    for (const l of bom) {
      if (!of(l.key)) continue;
      const e = Math.round(l.each * 100) / 100;
      const m = by.get(e) ?? { count: 0 };
      m.count += l.count;
      if (l.note) m.note = l.note;
      by.set(e, m);
    }
    for (const [each, m] of [...by].sort((x, y) => x[0] - y[0])) out.push({ name, count: m.count, each, ...(m.note ? { note: m.note } : {}) });
  }
  return out;
}

/** Angebot um die Zäune ergänzen (Zäune mit Punkten wie heute); `asOne` = eine Position am Schluss ohne Pos.-Nr. */
export function withFences(offer: Offer, fences: Fence[], fa: FenceAssets, asOne = false): Offer {
  const shown = fences.filter((f) => f.pts.length >= 2);
  if (!shown.length) return offer;
  const pos = asOne ? [fenceOfferAsOne(shown, fa)] : fenceOfferPositions(shown, fa, offer.positions.length);
  return { ...offer, positions: [...offer.positions, ...pos], total: offer.total + pos.reduce((s, p) => s + p.total, 0) };
}

/**
 * 0.286 (Basti): Stückliste auf dem Zeichnungsblatt – statt SZ1 nur Zählzeilen über alle Zäune:
 * Türen (jedes Maß), Zaunelemente (Standard, Portale, Passfelder), Schiebetüren (jedes Maß), Hydraulikschaltwände.
 * Was nicht vorkommt, bekommt keine Zeile.
 */
export function fenceDrawingCounts(fences: Fence[], fa: FenceAssets): { key: string; name: string; count: number; price: number }[] {
  const groups = [
    { key: 'door', name: 'Zaun-Türen', of: (k: string) => k.startsWith('door|') },
    { key: 'std', name: 'Zaunelemente', of: (k: string) => k === 'std' || k.startsWith('pass|') || k.startsWith('portal|') },
    { key: 'slide', name: 'Schiebetüren', of: (k: string) => k.startsWith('slide|') },
    { key: 'hyd', name: 'Hydraulikschaltwände', of: (k: string) => k === 'hyd' },
  ];
  const lines = fences.filter((f) => f.pts.length >= 2).flatMap((f) => fenceBom(f, fa));
  return groups.map((g) => {
    const ls = lines.filter((l) => g.of(l.key));
    return { key: g.key, name: g.name, count: ls.reduce((s, l) => s + l.count, 0), price: Math.round(ls.reduce((s, l) => s + l.count * l.each, 0) * 100) / 100 };
  }).filter((x) => x.count > 0);
}
