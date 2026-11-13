import { describe, expect, it } from 'vitest';
import { autoRot, rotateTop, autoTitle, autoViewCenter, bestScale, buildSheet, sheetFormat, SHEET_FORMATS, suggestSheet, titleRect, titleValues, viewFits, viewPath } from './drawing-sheet';

describe('Blattformate', () => {
  it('A3 bis A0 und A0 mit Überlänge bis +2000 in 250er Schritten', () => {
    expect(SHEET_FORMATS.map((f) => f.id)).toEqual(['A3', 'A2', 'A1', 'A0', 'A0+250', 'A0+500', 'A0+750', 'A0+1000', 'A0+1250', 'A0+1500', 'A0+1750', 'A0+2000']);
    expect(sheetFormat('A0+2000')).toMatchObject({ w: 3189, h: 841 });
    expect(sheetFormat('unbekannt').id).toBe('A3');
  });
  it('Schriftkopf unten rechts im Rahmen', () => {
    expect(titleRect(sheetFormat('A3'))).toEqual({ x: 230, y: 239, w: 180, h: 48 });
  });
});

describe('Maßstab', () => {
  const line = { minX: -1000, minY: 0, maxX: 1000, maxY: 20000 }; // 2 × 20 m
  it('größter Maßstab, der passt', () => {
    expect(bestScale(sheetFormat('A3'), line)).toBe(100);
    expect(viewFits(sheetFormat('A3'), line, 50)).toBe(false);
    expect(bestScale(sheetFormat('A3'), { minX: 0, minY: 0, maxX: 300, maxY: 200 })).toBe(1);
  });
  it('Vorschlag: kleinstes Blatt mit mindestens 1:100', () => {
    expect(suggestSheet(line)).toEqual({ format: 'A3', scale: 100 });
    expect(suggestSheet({ minX: 0, minY: 0, maxX: 60000, maxY: 3000 })).toEqual({ format: 'A1', scale: 100 });
  });
  it('Ansicht mittig über dem Schriftkopf', () => {
    const c = autoViewCenter(sheetFormat('A3'), { w: 100, h: 50 });
    expect(c.x).toBe(215);
    expect(c.y + 25).toBeLessThan(titleRect(sheetFormat('A3')).y);
  });
});

describe('Schriftkopf', () => {
  it('automatisch aus den Verkaufs-Infos, von Hand geändert gewinnt', () => {
    const auto = autoTitle('Linie 1', [
      { key: 'customer', label: 'Kunde', value: 'Holz AG' },
      { key: 'ort', label: 'Standort', value: 'Ulm' },
      { key: 'layout', label: 'Layoutnummer', value: 'L-77' },
      { key: 'ver', label: 'Version', value: '3' },
    ], new Date(2026, 10, 13));
    expect(auto).toMatchObject({ customer: 'Holz AG', site: 'Ulm', plant: 'Linie 1', layout: 'L-77', version: '3', date: '13.11.2026' });
    const v = titleValues(auto, { customer: 'Holz GmbH', site: '  ' });
    expect(v.customer).toBe('Holz GmbH');
    expect(v.site).toBe('Ulm');
    expect(v.drawnBy).toBe('');
  });
});

describe('SVG', () => {
  it('Draufsicht: Y nach oben, Maßstab, Linien zusammenhängend', () => {
    const segs = new Float32Array([0, 0, 1000, 0, 1000, 0, 1000, 500]);
    const p = viewPath(segs, { minX: 0, minY: 0, maxX: 1000, maxY: 500 }, 100);
    expect(p).toBe('M-5 2.5L5 2.5L5 -2.5');
  });
  it('Blatt mit Rahmen, Schriftkopf und Text', () => {
    const f = sheetFormat('A3');
    const s = buildSheet({ format: f, scale: 100, center: { x: 200, y: 120 }, path: 'M0 0L1 1', view: { w: 10, h: 5 },
      title: { customer: 'A & B', site: '', plant: 'Linie', layout: '', version: '', date: '', drawnBy: '' }, appVersion: '0.131' });
    expect(s.svg).toContain('viewBox="0 0 420 297"');
    expect(s.svg).toContain('A &amp; B');
    expect(s.lines).not.toContain('<text');
    expect(s.texts.some((t) => t.text === '1:100')).toBe(true);
    expect(s.texts.some((t) => t.text.startsWith('Draufsicht'))).toBe(true);
  });
});

describe('Ausrichtung', () => {
  it('Förderrichtung nach rechts: (X, Y) → (Y, −X), lange Seite waagrecht', () => {
    const r = rotateTop(new Float32Array([1, 2, 3, 4]), { minX: 0, minY: 0, maxX: 10, maxY: 100 }, 90);
    expect([...r.segs]).toEqual([2, -1, 4, -3]);
    expect(r.box).toEqual({ minX: 0, minY: -10, maxX: 100, maxY: -0 });
    expect(autoRot({ minX: 0, minY: 0, maxX: 10, maxY: 100 })).toBe(90);
    expect(autoRot({ minX: 0, minY: 0, maxX: 100, maxY: 10 })).toBe(0);
  });
});
