import { describe, expect, it } from 'vitest';
import { colName, crc32, readXlsx, writeXlsx } from './xlsx';

describe('xlsx', () => {
  it('crc32 und Spaltennamen', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect([0, 25, 26, 27, 701, 702].map(colName)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
  });
  it('schreibt und liest zurück (Umlaute, Zeilenumbruch, Sonderzeichen, Lücken)', async () => {
    const rows = [['Schlüssel', 'Deutsch', 'Englisch'], ['sys|Angebot', 'Angebot', 'Quotation'], ['cat|x', 'Zeile 1\nZeile 2 <&> "ä"', ''], ['', '', 'nur C']];
    const back = await readXlsx(writeXlsx(rows, { widths: [10, 40, 40], hidden: [0] }));
    expect(back[0]).toEqual(rows[0]);
    expect(back[1]).toEqual(rows[1]);
    expect(back[2]).toEqual(['cat|x', 'Zeile 1\nZeile 2 <&> "ä"']);
    expect(back[3]).toEqual(['', '', 'nur C']);
  });
  it('liest geteilte Texte wie aus Excel', async () => {
    const { zipStored } = await import('./xlsx');
    const e = new TextEncoder();
    const zip = zipStored([
      { path: 'xl/workbook.xml', data: e.encode('<workbook><sheets><sheet name="A" sheetId="1" r:id="rId5"/></sheets></workbook>') },
      { path: 'xl/_rels/workbook.xml.rels', data: e.encode('<Relationships><Relationship Id="rId5" Target="worksheets/blatt.xml"/></Relationships>') },
      { path: 'xl/sharedStrings.xml', data: e.encode('<sst><si><t>Hallo</t></si><si><r><t>Fe</t></r><r><t xml:space="preserve">tt &amp; mehr</t></r></si></sst>') },
      { path: 'xl/worksheets/blatt.xml', data: e.encode('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="3"><c r="B3"><v>42</v></c></row></sheetData></worksheet>') },
    ]);
    const back = await readXlsx(new Blob([zip as BlobPart]));
    expect(back).toEqual([['Hallo', '', 'Fett & mehr'], [], ['', '42']]);
  });
});
