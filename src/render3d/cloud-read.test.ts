import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseXml, readE57 } from './cloud-e57';
import { readPly, readXyz } from './cloud-read';

type P = [number, number, number, number, number, number];
async function collect(read: typeof readXyz, blob: Blob) {
  const pts: P[] = [];
  const info = await read(blob, (x, y, z, r, g, b) => pts.push([x, y, z, r, g, b]), () => {});
  return { pts, info };
}
const bounds = (pts: P[]) => [0, 1, 2].map((k) => [Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k]))]);

describe('E57', () => {
  it('liest kleines XML', () => {
    const x = parseXml('<?xml version="1.0"?><e57Root type="Structure"><a type="Float">1.5e+00</a><b x="&lt;1&gt;"/></e57Root>');
    expect(x.kids[0].kids[0].text).toBe('1.5e+00');
    expect(x.kids[0].kids[1].attrs.x).toBe('<1>');
  });
  it('liest drei Scans (Ganzzahlen skaliert, float, Kugelkoordinaten, Lage, ungültige Punkte)', async () => {
    const blob = new Blob([readFileSync(new URL('./__fixtures__/scan-small.e57', import.meta.url))]);
    const { pts, info } = await collect(readE57, blob);
    // 600 + 270 (30 ungültig) + 200
    expect(pts.length).toBe(1070);
    expect(info.unit).toBe('m');
    const b = bounds(pts);
    expect(b[0][0]).toBeGreaterThan(99.9); expect(b[0][1]).toBeLessThan(160.01);
    expect(b[1][0]).toBeGreaterThan(199.9); expect(b[1][1]).toBeLessThan(210.01);
    expect(b[2][0]).toBeGreaterThan(2.9); expect(b[2][1]).toBeLessThan(8.01);
    // zweiter Scan (gedreht gespeichert) liegt nach der Lage bei x 120 … 140
    expect(pts.slice(600, 870).every((p) => p[0] > 119.9 && p[0] < 140.1)).toBe(true);
    // Farben aus Scan 1: Rot der Stütze
    expect(pts.some((p) => p[3] === 220 && p[4] === 40 && p[5] === 40)).toBe(true);
  });
});

describe('Textdateien', () => {
  it('PTS mit Anzahl-Zeile, Intensität und Farben', async () => {
    const { pts, info } = await collect(readXyz, new Blob(['3\n1 2 3 -100 10 20 30\n4 5 6 0 40 50 60\n7.5 8 9 100 70 80 90\n']));
    expect(pts).toEqual([[1, 2, 3, 10, 20, 30], [4, 5, 6, 40, 50, 60], [7.5, 8, 9, 70, 80, 90]]);
    expect(info.hasColor).toBe(true);
  });
  it('XYZ mit Kopfzeile und Semikolon', async () => {
    const { pts } = await collect(readXyz, new Blob(['X;Y;Z\n1;2;3\n4;5;6\n']));
    expect(pts.map((p) => p.slice(0, 3))).toEqual([[1, 2, 3], [4, 5, 6]]);
  });
  it('PLY binär', async () => {
    const head = 'ply\nformat binary_little_endian 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n';
    const body = new ArrayBuffer(2 * 15);
    const dv = new DataView(body);
    [[1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12]].forEach((p, i) => { for (let k = 0; k < 3; k++) dv.setFloat32(i * 15 + k * 4, p[k], true); for (let k = 0; k < 3; k++) dv.setUint8(i * 15 + 12 + k, p[3 + k]); });
    const { pts } = await collect(readPly, new Blob([head, body]));
    expect(pts).toEqual([[1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12]]);
  });
});
