/**
 * Punktwolken lesen (läuft im Hintergrund-Prozess, siehe cloud-worker.ts): LAS, PLY, XYZ/PTS/TXT/CSV.
 * E57 steht in cloud-e57.ts. Alle Leser lesen die Datei stückweise (auch mehrere GB) und geben jeden Punkt
 * in Datei-Einheiten an `sink` weiter – Farben 0–255 (ohne Farben: Intensität als Grau, sonst 160).
 */
export type Sink = (x: number, y: number, z: number, r: number, g: number, b: number) => void;
export interface ReadInfo {
  /** Einheit, wenn die Datei sie festlegt (E57/LAS: Meter) */
  unit?: 'm';
  /** hat Farben oder Intensität */
  hasColor: boolean;
  /** Punkte laut Kopf der Datei (falls bekannt) */
  total?: number;
}
export type Progress = (done: number, text?: string) => void;

/** Lesehäppchen */
export const CHUNK = 16 * 1024 * 1024;

export async function readSlice(file: Blob, from: number, to: number): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(from, Math.min(to, file.size)).arrayBuffer());
}

// ---------- LAS ----------

/** LAS 1.0–1.4, Punktformate 0–10 (LAZ = komprimiert geht nicht) */
export async function readLas(file: Blob, sink: Sink, progress: Progress): Promise<ReadInfo> {
  const h = await readSlice(file, 0, 375);
  const dv = new DataView(h.buffer, h.byteOffset, h.byteLength);
  if (String.fromCharCode(...h.subarray(0, 4)) !== 'LASF') throw new Error('Keine gültige LAS-Datei.');
  const minor = h[25];
  const dataOff = dv.getUint32(96, true);
  const fmtRaw = h[104];
  if (fmtRaw & 0x80 || fmtRaw & 0x40) {
    throw new Error('LAZ-Dateien (komprimiert) gehen leider nicht. Bitte z. B. in CloudCompare als E57 oder LAS speichern.');
  }
  const fmt = fmtRaw & 0x3f;
  const recLen = dv.getUint16(105, true);
  let count = dv.getUint32(107, true);
  if (minor >= 4 && h.byteLength >= 255) {
    const big = Number(dv.getBigUint64(247, true));
    if (big > 0) count = big;
  }
  const sx = dv.getFloat64(131, true), sy = dv.getFloat64(139, true), sz = dv.getFloat64(147, true);
  const ox = dv.getFloat64(155, true), oy = dv.getFloat64(163, true), oz = dv.getFloat64(171, true);
  const rgbAt: Record<number, number> = { 2: 20, 3: 28, 5: 28, 7: 30, 8: 30, 10: 30 };
  const rgbOff = rgbAt[fmt];
  if (!(recLen >= 20)) throw new Error('LAS-Datei: unbekanntes Punktformat.');
  // Farben: 16 Bit (meist 0–65535, manche Programme 0–255) – wird an den ersten Punkten erkannt
  let rgbShift = -1;
  // Intensität: Bereich an den ersten Punkten
  let iMax = 0;
  const per = Math.max(1, Math.floor(CHUNK / recLen));
  for (let i = 0; i < count; i += per) {
    const n = Math.min(per, count - i);
    const buf = await readSlice(file, dataOff + i * recLen, dataOff + (i + n) * recLen);
    const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const m = Math.floor(buf.byteLength / recLen);
    if (rgbOff !== undefined && rgbShift < 0) {
      let mx = 0;
      for (let k = 0; k < Math.min(m, 10000); k++) mx = Math.max(mx, d.getUint16(k * recLen + rgbOff, true), d.getUint16(k * recLen + rgbOff + 2, true), d.getUint16(k * recLen + rgbOff + 4, true));
      rgbShift = mx > 255 ? 8 : 0;
    }
    if (rgbOff === undefined && !iMax) {
      for (let k = 0; k < Math.min(m, 10000); k++) iMax = Math.max(iMax, d.getUint16(k * recLen + 12, true));
      iMax = iMax > 255 ? 65535 : 255;
      if (iMax === 255 && !d.getUint16(12, true)) iMax = 255;
    }
    for (let k = 0; k < m; k++) {
      const o = k * recLen;
      const x = d.getInt32(o, true) * sx + ox, y = d.getInt32(o + 4, true) * sy + oy, z = d.getInt32(o + 8, true) * sz + oz;
      if (rgbOff !== undefined) {
        sink(x, y, z, d.getUint16(o + rgbOff, true) >> rgbShift, d.getUint16(o + rgbOff + 2, true) >> rgbShift, d.getUint16(o + rgbOff + 4, true) >> rgbShift);
      } else {
        const g = iMax ? Math.min(255, Math.round((d.getUint16(o + 12, true) / iMax) * 255)) : 160;
        sink(x, y, z, g, g, g);
      }
    }
    progress((dataOff + (i + n) * recLen) / file.size);
  }
  return { unit: 'm', hasColor: true, total: count };
}

// ---------- PLY ----------

type PlyType = 'char' | 'uchar' | 'short' | 'ushort' | 'int' | 'uint' | 'float' | 'double';
const PLY_SIZE: Record<PlyType, number> = { char: 1, uchar: 1, short: 2, ushort: 2, int: 4, uint: 4, float: 4, double: 8 };
const PLY_ALIAS: Record<string, PlyType> = {
  char: 'char', int8: 'char', uchar: 'uchar', uint8: 'uchar', short: 'short', int16: 'short', ushort: 'ushort', uint16: 'ushort',
  int: 'int', int32: 'int', uint: 'uint', uint32: 'uint', float: 'float', float32: 'float', double: 'double', float64: 'double',
};

export async function readPly(file: Blob, sink: Sink, progress: Progress): Promise<ReadInfo> {
  const head = await readSlice(file, 0, 64 * 1024);
  const txt = new TextDecoder('latin1').decode(head);
  const end = txt.indexOf('end_header');
  if (!txt.startsWith('ply') || end < 0) throw new Error('Keine gültige PLY-Datei.');
  const nl = txt.indexOf('\n', end);
  const dataStart = nl + 1;
  const lines = txt.slice(0, end).split(/\r?\n/).map((l) => l.trim().split(/\s+/));
  let format = 'ascii';
  type El = { name: string; count: number; props: { name: string; type: PlyType | null; list?: [PlyType, PlyType] }[] };
  const els: El[] = [];
  for (const l of lines) {
    if (l[0] === 'format') format = l[1];
    else if (l[0] === 'element') els.push({ name: l[1], count: Number(l[2]), props: [] });
    else if (l[0] === 'property' && els.length) {
      if (l[1] === 'list') els[els.length - 1].props.push({ name: l[4], type: null, list: [PLY_ALIAS[l[2]], PLY_ALIAS[l[3]]] });
      else els[els.length - 1].props.push({ name: l[2], type: PLY_ALIAS[l[1]] ?? null });
    }
  }
  const vi = els.findIndex((e) => e.name === 'vertex');
  if (vi < 0) throw new Error('PLY-Datei ohne Punkte (vertex).');
  if (els.slice(0, vi).some((e) => e.count > 0)) throw new Error('PLY-Datei: Punkte stehen nicht am Anfang – bitte als einfache Punktwolke speichern.');
  const v = els[vi];
  const idx = (...names: string[]) => v.props.findIndex((p) => names.includes(p.name));
  const ix = idx('x'), iy = idx('y'), iz = idx('z');
  if (ix < 0 || iy < 0 || iz < 0) throw new Error('PLY-Datei ohne x/y/z.');
  const ir = idx('red', 'r', 'diffuse_red'), ig = idx('green', 'g', 'diffuse_green'), ib = idx('blue', 'b', 'diffuse_blue');
  const ii = idx('intensity', 'scalar_intensity', 'scalar_Intensity', 'reflectance');
  const hasRgb = ir >= 0 && ig >= 0 && ib >= 0;
  const count = v.count;
  /** Farbwert → 0–255 */
  const toByte = (val: number, t: PlyType | null) => (t === 'uchar' || t === 'char' ? val : t === 'ushort' || t === 'short' ? val >> 8 : val <= 1.0001 ? Math.round(val * 255) : Math.min(255, Math.round(val)));
  let iLo = Infinity, iHi = -Infinity;
  const gray = (val: number) => (iHi > iLo ? Math.max(0, Math.min(255, Math.round(((val - iLo) / (iHi - iLo)) * 255))) : 160);

  if (format === 'ascii') {
    if (ii >= 0 && !hasRgb) {
      // Intensitätsbereich an den ersten Zeilen
      let k = 0;
      await readLines(file.slice(0, dataStart + 2 * 1024 * 1024), dataStart, (line) => {
        const f = line.trim().split(/\s+/).map(Number);
        if (f.length > ii) { iLo = Math.min(iLo, f[ii]); iHi = Math.max(iHi, f[ii]); }
        return ++k < 2000;
      }, () => {});
    }
    let n = 0;
    await readLines(file, dataStart, (line) => {
      if (n >= count) return false;
      const f = line.trim().split(/\s+/).map(Number);
      if (f.length < 3) return true;
      n++;
      if (hasRgb) sink(f[ix], f[iy], f[iz], toByte(f[ir], v.props[ir].type), toByte(f[ig], v.props[ig].type), toByte(f[ib], v.props[ib].type));
      else if (ii >= 0) { const c = gray(f[ii]); sink(f[ix], f[iy], f[iz], c, c, c); }
      else sink(f[ix], f[iy], f[iz], 160, 160, 160);
      return true;
    }, progress);
    return { hasColor: hasRgb || ii >= 0, total: count };
  }

  const le = format === 'binary_little_endian';
  if (!le && format !== 'binary_big_endian') throw new Error(`PLY-Format „${format}“ unbekannt.`);
  if (v.props.some((p) => p.list || !p.type)) throw new Error('PLY-Datei: Punkte mit Listen werden nicht unterstützt.');
  const offs: number[] = [];
  let rec = 0;
  for (const p of v.props) { offs.push(rec); rec += PLY_SIZE[p.type!]; }
  const getter = (t: PlyType): ((d: DataView, o: number) => number) => {
    switch (t) {
      case 'char': return (d, o) => d.getInt8(o);
      case 'uchar': return (d, o) => d.getUint8(o);
      case 'short': return (d, o) => d.getInt16(o, le);
      case 'ushort': return (d, o) => d.getUint16(o, le);
      case 'int': return (d, o) => d.getInt32(o, le);
      case 'uint': return (d, o) => d.getUint32(o, le);
      case 'float': return (d, o) => d.getFloat32(o, le);
      default: return (d, o) => d.getFloat64(o, le);
    }
  };
  const g = v.props.map((p) => getter(p.type!));
  const per = Math.max(1, Math.floor(CHUNK / rec));
  for (let i = 0; i < count; i += per) {
    const n = Math.min(per, count - i);
    const buf = await readSlice(file, dataStart + i * rec, dataStart + (i + n) * rec);
    const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const m = Math.floor(buf.byteLength / rec);
    if (ii >= 0 && !hasRgb && i === 0) {
      for (let k = 0; k < Math.min(m, 10000); k++) { const q = g[ii](d, k * rec + offs[ii]); iLo = Math.min(iLo, q); iHi = Math.max(iHi, q); }
    }
    for (let k = 0; k < m; k++) {
      const o = k * rec;
      const x = g[ix](d, o + offs[ix]), y = g[iy](d, o + offs[iy]), z = g[iz](d, o + offs[iz]);
      if (hasRgb) sink(x, y, z, toByte(g[ir](d, o + offs[ir]), v.props[ir].type), toByte(g[ig](d, o + offs[ig]), v.props[ig].type), toByte(g[ib](d, o + offs[ib]), v.props[ib].type));
      else if (ii >= 0) { const c = gray(g[ii](d, o + offs[ii])); sink(x, y, z, c, c, c); }
      else sink(x, y, z, 160, 160, 160);
    }
    progress((dataStart + (i + n) * rec) / file.size);
  }
  return { hasColor: hasRgb || ii >= 0, total: count };
}

// ---------- XYZ / PTS / TXT / CSV ----------

/** Text Zeile für Zeile lesen; `line` liefert false = aufhören */
async function readLines(file: Blob, from: number, line: (l: string) => boolean, progress: Progress): Promise<void> {
  const dec = new TextDecoder();
  let rest = '';
  for (let at = from; at < file.size; at += CHUNK) {
    const buf = await readSlice(file, at, at + CHUNK);
    const s = rest + dec.decode(buf, { stream: at + CHUNK < file.size });
    const parts = s.split('\n');
    rest = parts.pop() ?? '';
    for (const p of parts) if (!line(p)) return;
    progress(Math.min(1, (at + CHUNK) / file.size));
  }
  if (rest.trim()) line(rest);
}

/**
 * Spalten: x y z [Intensität] [r g b] – getrennt durch Leerzeichen, Tab, Komma oder Semikolon.
 * PTS (Leica): erste Zeile = Anzahl, dann x y z i r g b. Kopfzeilen mit Text werden übersprungen.
 */
export async function readXyz(file: Blob, sink: Sink, progress: Progress): Promise<ReadInfo> {
  // Spaltenaufbau an den ersten Zeilen erkennen
  const sample: number[][] = [];
  await readLines(file.slice(0, 2 * 1024 * 1024), 0, (l) => {
    const f = splitNums(l);
    if (f && f.length >= 3) sample.push(f);
    return sample.length < 2000;
  }, () => {});
  if (!sample.length) throw new Error('In der Datei wurden keine Punkte (x y z) gefunden.');
  const cols = sample[Math.min(sample.length - 1, 1)].length;
  const isByte = (c: number) => sample.every((f) => f.length > c && Number.isInteger(f[c]) && f[c] >= 0 && f[c] <= 255);
  let rgb = -1, inten = -1;
  if (cols >= 7 && isByte(cols - 3) && isByte(cols - 2) && isByte(cols - 1)) { rgb = cols - 3; inten = 3; }
  else if (cols >= 6 && isByte(3) && isByte(4) && isByte(5)) rgb = 3;
  else if (cols >= 4) inten = 3;
  let iLo = Infinity, iHi = -Infinity;
  if (inten >= 0) for (const f of sample) if (f.length > inten) { iLo = Math.min(iLo, f[inten]); iHi = Math.max(iHi, f[inten]); }
  const gray = (v: number) => (iHi > iLo ? Math.max(0, Math.min(255, Math.round(((v - iLo) / (iHi - iLo)) * 255))) : 160);
  await readLines(file, 0, (l) => {
    const f = splitNums(l);
    if (!f || f.length < 3) return true;
    if (rgb >= 0 && f.length > rgb + 2) sink(f[0], f[1], f[2], f[rgb], f[rgb + 1], f[rgb + 2]);
    else if (inten >= 0 && f.length > inten) { const g = gray(f[inten]); sink(f[0], f[1], f[2], g, g, g); }
    else sink(f[0], f[1], f[2], 160, 160, 160);
    return true;
  }, progress);
  return { hasColor: rgb >= 0 || inten >= 0 };
}

const SPLIT = /[\s,;]+/;
function splitNums(l: string): number[] | null {
  const t = l.trim();
  if (!t) return null;
  const c = t.charCodeAt(0);
  // Zeilen, die nicht mit Zahl/Vorzeichen/Punkt anfangen = Kopfzeile
  if (!((c >= 48 && c <= 57) || c === 45 || c === 43 || c === 46)) return null;
  const parts = t.split(SPLIT);
  const out = new Array<number>(parts.length);
  for (let i = 0; i < parts.length; i++) {
    const v = +parts[i];
    if (!Number.isFinite(v)) return i >= 3 ? out.slice(0, i) : null;
    out[i] = v;
  }
  return out;
}
