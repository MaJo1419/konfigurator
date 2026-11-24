import { describe, expect, it } from 'vitest';
import {
  ASSET_COLUMNS, NGO_COLUMNS, decodeCsv, detectDelimiter, parseCsv, planAssetImport, planNgoImport, readTable, readWw,
} from './csv-import';
import type { Asset, NgoTemplate } from './catalog';

let n = 0;
const id = (p: string) => `${p}-${++n}`;

describe('CSV lesen', () => {
  it('erkennt ; und ,', () => {
    expect(detectDelimiter('Name;Werkzeugwechselseite;Kurzzeichen\nA;WWR;ZD')).toBe(';');
    expect(detectDelimiter('Name,Werkzeugwechselseite,Kurzzeichen\nA,WWR,ZD')).toBe(',');
    expect(detectDelimiter('"a;b",c,d')).toBe(',');
  });
  it('Anführungszeichen, Zeilenumbrüche, leere Zellen', () => {
    expect(parseCsv('a;"b;""x""";\r\n"zwei\nzeilen";2;3\n')).toEqual([['a', 'b;"x"', ''], ['zwei\nzeilen', '2', '3']]);
  });
  it('UTF-8 mit BOM und ANSI (Excel) mit Umlauten', () => {
    const utf = new TextEncoder().encode('﻿Überschrift;Größe');
    expect(decodeCsv(utf)).toBe('Überschrift;Größe');
    const ansi = new Uint8Array([0xdc, 0x62, 0x65, 0x72]); // „Über“ in Windows-1252
    expect(decodeCsv(ansi)).toBe('Über');
  });
  it('Spalten in anderer Reihenfolge und Schreibweise', () => {
    const t = readTable('kurzzeichen;WW-Seite;Name;Extra\nZD;wwr;VM10;x\n;;;\n', ASSET_COLUMNS);
    expect(t.rows).toEqual([{ line: 2, v: { name: 'VM10', ww: 'wwr', kurz: 'ZD', kategorie: '', art: '', zaun: '' } }]);
    expect(t.missing).toEqual(['kategorie', 'art', 'zaun']);
    expect(t.ignored).toEqual(['Extra']);
  });
  it('Werkzeugwechselseite', () => {
    expect(readWw('rechts').ww).toBe('WWR');
    expect(readWw('L').ww).toBe('WWL');
    expect(readWw('').ww).toBeUndefined();
    expect(readWw('oben').err).toBeTruthy();
  });
});

describe('NGO-Import', () => {
  const tpl: NgoTemplate = { id: 'tpl-1', name: 'VZO', ngos: [
    { id: 'ngo-m', name: 'Motoren', kind: 'choice', choices: [{ id: 'o1', label: 'Motor 5,5 kW', surcharge: 100 }] },
    { id: 'ngo-b', name: 'Schutzhaube', kind: 'bool', surcharge: 0 },
  ] };
  const csv = [
    'Vorlage;Überschrift;Baustein;Kurzzeichen',
    'vzo;motoren;Motor 5,5 kW;',      // gibt es schon
    'VZO;Motoren;Motor 7,5 kW;',      // unter vorhandener Überschrift ergänzt
    'VZO;Überwachung;Höhenüberwachung;Me', // neue Überschrift
    'VZO;Überwachung;Lichtschranke;',
    'VZO;Überwachung;Lichtschranke;', // doppelt in der Datei
    'VZO;Schutzhaube;Haube groß;',    // Name einer Ja/Nein-NGO
    'Neu;Antrieb;Kette;',             // neue Vorlage
    'VZO;;ohne Überschrift;',
    'VZO;X;Y;Me1',
  ].join('\n');

  it('legt nichts doppelt an und ergänzt unter vorhandener Überschrift', () => {
    const p = planNgoImport(readTable(csv, NGO_COLUMNS), [tpl], id);
    expect(p.rows.map((r) => r.status)).toEqual(['übersprungen', 'ergänzt', 'neu', 'neu', 'übersprungen', 'fehler', 'neu', 'fehler', 'fehler']);
    expect(p.count).toEqual({ newTpl: 1, newHead: 2, newEntry: 4, skipped: 2, errors: 3 });
    const vzo = p.templates.find((t) => t.tpl.id === 'tpl-1')!;
    expect(vzo.isNew).toBe(false);
    const names = vzo.tpl.ngos.map((x) => x.name);
    expect(names).toEqual(['Motoren', 'Überwachung', 'Schutzhaube']); // Überschrift vor Ja/Nein
    const m = vzo.tpl.ngos[0];
    expect(m.kind === 'choice' && m.choices.map((c) => [c.id, c.label, c.surcharge])).toEqual([['o1', 'Motor 5,5 kW', 100], [expect.any(String), 'Motor 7,5 kW', 0]]);
    const u = vzo.tpl.ngos[1];
    expect(u.kind === 'choice' && u.choices.map((c) => c.kurz ?? '')).toEqual(['Me', '']);
    expect(p.templates.find((t) => t.isNew)!.tpl.name).toBe('Neu');
    // Katalog selbst bleibt unverändert
    expect(tpl.ngos[0].kind === 'choice' && tpl.ngos[0].choices.length).toBe(1);
  });

  it('in geöffneter Vorlage darf die Spalte Vorlage fehlen', () => {
    const p = planNgoImport(readTable('Überschrift,Baustein\nMotoren,Motor 11 kW\n', NGO_COLUMNS), [tpl], id, tpl);
    expect(p.fileError).toBeUndefined();
    expect(p.rows[0].status).toBe('ergänzt');
  });

  it('fehlende Spalte = Dateifehler', () => {
    expect(planNgoImport(readTable('Überschrift;Baustein\nA;B', NGO_COLUMNS), [], id).fileError).toContain('Vorlage');
  });
});

describe('Asset-Import', () => {
  const a = (x: Partial<Asset>): Asset => ({ id: '00001', category: 'HM', type: 'PS', name: 'VM10', description: '', price: 0, fields: {}, ngoIds: [], createdAt: 0, updatedAt: 0, ...x });
  const assets = [a({ id: '00001', wwSeite: 'WWR', kurz: 'ZD' }), a({ id: '00002', name: 'CSMK', kurz: '' })];
  const ctx = { category: 'HM', type: 'PS', categories: [{ code: 'HM' }, { code: 'ZV' }], types: [{ category: 'HM', code: 'PS' }, { category: 'ZV', code: 'EZ' }], groupCategory: 'MG' };

  it('prüft Name + Werkzeugwechselseite', () => {
    const csv = [
      'Name;Werkzeugwechselseite;Kurzzeichen',
      'VM10;WWR;ZD',   // gibt es
      'VM10;WWL;ZD',   // neu (andere Seite)
      'vm10;links;ZD', // doppelt in Datei
      'CSMK;;Cs',      // vorhanden ohne Kurzzeichen → ergänzt
      'Neu;oben;X',    // Fehler WW
      'Ohne;;',        // Fehler Kurzzeichen
      'Z1;;Z1',        // Fehler Kurzzeichen mit Ziffer
    ].join('\n');
    const p = planAssetImport(readTable(csv, ASSET_COLUMNS), assets, ctx);
    expect(p.rows.map((r) => r.status)).toEqual(['übersprungen', 'neu', 'übersprungen', 'ergänzt', 'fehler', 'fehler', 'fehler']);
    expect(p.rows[3].existingId).toBe('00002');
    expect(p.count).toEqual({ neu: 1, ergaenzt: 1, skipped: 2, errors: 3 });
  });

  it('Kategorie/Maschinenart aus der Datei', () => {
    const p = planAssetImport(readTable('Name;Kurzzeichen;Kategorie;Maschinenart\nE1;Zv;zv;ez\nE2;Zv;ZV;PS\n', ASSET_COLUMNS), assets, ctx);
    expect(p.rows[0]).toMatchObject({ status: 'neu', category: 'ZV', type: 'EZ' });
    expect(p.rows[1].status).toBe('fehler');
  });
});
