/**
 * Maschinencode (Basti 2026-12-08), Schritt 3: Liste aller Codes aus allen Anlagen – für Fertigung und SAP.
 * Je Code eine Zeile: Maschine, Ausführung im Klartext (Maße + Optionen), wie oft und in welchen Anlagen.
 * Codes kommen wie im Konfigurator aus dem eingefrorenen Stand der Anlage (0.400). Reine Rechenregeln.
 */
import { firstLine, type Asset, type AssetType, type Category, type Ngo, type NgoTemplate, type Project } from './catalog';
import { frozenAssets } from './frozen';
import { withCodeParts, type CodeTemplate } from './machine-code';
import { buildOffer } from './offer';

export interface CodeListRow {
  code: string;
  assetId: string;
  machine: string;
  /** Ausführung im Klartext: Maße · Optionen */
  spec: string;
  count: number;
  projects: string[];
}

type Cat = { assets: Asset[]; ngos?: Ngo[]; ngoTemplates?: NgoTemplate[]; categories: Category[]; types: AssetType[]; codeTemplates?: CodeTemplate[] };

export function codeList(projects: Project[], c: Cat): CodeListRow[] {
  const live = withCodeParts(c.assets, c.codeTemplates);
  const by = new Map<string, CodeListRow>();
  for (const p of projects) {
    if (p.groupDraft) continue;
    const offer = buildOffer(p.items, { ...c, assets: frozenAssets(live, p.frozen) });
    for (const x of offer.positions) {
      if (!x.code) continue;
      const k = x.code.toLowerCase();
      let r = by.get(k);
      if (!r) {
        const opts = x.accessories.map((a) => (a.go || a.text === a.art ? a.art : `${a.art}: ${firstLine(a.text)}`));
        r = { code: x.code, assetId: x.asset.id, machine: `${x.asset.name}${x.asset.wwSeite ? ` ${x.asset.wwSeite}` : ''}`, spec: [x.specs, ...opts].filter(Boolean).join(' · '), count: 0, projects: [] };
        by.set(k, r);
      }
      r.count++;
      const name = p.name?.trim() || p.id;
      if (!r.projects.includes(name)) r.projects.push(name);
    }
  }
  return [...by.values()].sort((a, b) => a.code.localeCompare(b.code, 'de', { numeric: true }));
}

/** CSV für Excel/SAP (Semikolon, mit BOM für Umlaute) */
export function codeListCsv(rows: CodeListRow[]): string {
  const q = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;
  const head = ['Maschinencode', 'Asset-Nr.', 'Maschine', 'Ausführung', 'Anzahl', 'Anlagen'];
  return `﻿${[head, ...rows.map((r) => [r.code, r.assetId, r.machine, r.spec, r.count, r.projects.join(', ')])].map((l) => l.map(q).join(';')).join('\r\n')}\r\n`;
}
