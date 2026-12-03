/**
 * E57 (ASTM E2807) lesen – Standard-Austauschformat der Laserscanner (Leica, Faro, Trimble, Riegl …).
 *
 * Aufbau: Kopf (48 Byte) → Seiten zu 1024 Byte, davon jeweils die letzten 4 Byte Prüfsumme („physisch“ mit,
 * „logisch“ ohne Prüfsummen). Am Ende eine XML-Beschreibung: je Scan (data3D) Lage (pose) und die Punkte als
 * „CompressedVector“ – Datenpakete mit je einem Bytestrom pro Feld (cartesianX, colorRed …), Ganzzahlen dicht
 * gepackt (so viele Bits wie der Wertebereich braucht), Kommazahlen als float/double.
 *
 * Gelesen wird stückweise (Datei kann mehrere GB groß sein); die Prüfsummen werden nicht geprüft.
 */
import { readSlice, type Progress, type ReadInfo, type Sink } from './cloud-read';

// ---------- kleines XML-Lesen (DOMParser gibt es im Hintergrund-Prozess nicht) ----------

export interface XNode { name: string; attrs: Record<string, string>; kids: XNode[]; text: string }

export function parseXml(s: string): XNode {
  const root: XNode = { name: '#root', attrs: {}, kids: [], text: '' };
  const stack: XNode[] = [root];
  let i = 0;
  const n = s.length;
  const ent = (t: string) => t.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e: string) => (
    e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'amp' ? '&' : e === 'quot' ? '"' : e === 'apos' ? "'"
      : e[1] === 'x' || e[1] === 'X' ? String.fromCodePoint(parseInt(e.slice(2), 16)) : String.fromCodePoint(parseInt(e.slice(1), 10))));
  while (i < n) {
    const lt = s.indexOf('<', i);
    if (lt < 0) break;
    if (lt > i) stack[stack.length - 1].text += ent(s.slice(i, lt));
    if (s.startsWith('<!--', lt)) { const e = s.indexOf('-->', lt); i = e < 0 ? n : e + 3; continue; }
    if (s.startsWith('<![CDATA[', lt)) { const e = s.indexOf(']]>', lt); stack[stack.length - 1].text += s.slice(lt + 9, e < 0 ? n : e); i = e < 0 ? n : e + 3; continue; }
    if (s[lt + 1] === '?' || s[lt + 1] === '!') { const e = s.indexOf('>', lt); i = e < 0 ? n : e + 1; continue; }
    const gt = s.indexOf('>', lt);
    if (gt < 0) break;
    const body = s.slice(lt + 1, gt);
    i = gt + 1;
    if (body[0] === '/') { if (stack.length > 1) stack.pop(); continue; }
    const self = body.endsWith('/');
    const inner = self ? body.slice(0, -1) : body;
    const m = /^([^\s/>]+)/.exec(inner);
    if (!m) continue;
    const node: XNode = { name: m[1].replace(/^.*:/, ''), attrs: {}, kids: [], text: '' };
    const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let a: RegExpExecArray | null;
    while ((a = re.exec(inner.slice(m[1].length)))) node.attrs[a[1].replace(/^.*:/, '')] = ent(a[3] ?? a[4] ?? '');
    stack[stack.length - 1].kids.push(node);
    if (!self) stack.push(node);
  }
  return root;
}

const kid = (n: XNode | undefined, name: string) => n?.kids.find((k) => k.name === name);
const num = (n: XNode | undefined, def: number) => {
  const t = n?.text.trim();
  if (!t) return def;
  const v = Number(t);
  return Number.isFinite(v) ? v : def;
};

// ---------- Seiten: physisch ↔ logisch ----------

class PagedReader {
  private win: Uint8Array = new Uint8Array(0);
  private winAt = -1;
  constructor(private file: Blob, private page: number) {}
  get data() { return this.page - 4; }
  toLogical(phys: number) { return Math.floor(phys / this.page) * this.data + (phys % this.page); }
  /** `len` logische Bytes ab `log` (aus einem Fenster von mind. `want` Bytes) */
  async read(log: number, len: number, want = len): Promise<Uint8Array> {
    if (this.winAt >= 0 && log >= this.winAt && log + len <= this.winAt + this.win.length) return this.win.subarray(log - this.winAt, log - this.winAt + len);
    const size = Math.max(len, want);
    const D = this.data, P = this.page;
    const p0 = Math.floor(log / D), p1 = Math.floor((log + size - 1) / D);
    const raw = await readSlice(this.file, p0 * P, (p1 + 1) * P);
    const pages = Math.ceil(raw.length / P);
    const out = new Uint8Array(pages * D);
    let w = 0;
    for (let k = 0; k < pages; k++) {
      const a = k * P, b = Math.min(raw.length, a + D);
      if (b > a) { out.set(raw.subarray(a, b), w); w += b - a; }
    }
    this.win = out.subarray(0, w);
    this.winAt = p0 * D;
    const s = log - this.winAt;
    if (s + len > this.win.length) throw new Error('E57-Datei ist unvollständig (abgeschnitten?).');
    return this.win.subarray(s, s + len);
  }
}

// ---------- Felder eines Scans ----------

interface Field {
  name: string;
  kind: 'float' | 'int';
  /** float: 4/8 Byte; int: Bits je Wert */
  bits: number;
  min: number;
  max: number;
  scale: number;
  offset: number;
}

/** Bits für den Wertebereich min…max (genau, auch für 64-Bit-Grenzen) */
function bitsFor(minS: string, maxS: string): number {
  try {
    const d = BigInt(maxS) - BigInt(minS);
    return d > 0n ? d.toString(2).length : 0;
  } catch {
    const d = Number(maxS) - Number(minS);
    return d > 0 ? Math.ceil(Math.log2(d + 1)) : 0;
  }
}

function fieldsOf(proto: XNode): Field[] {
  const out: Field[] = [];
  const walk = (n: XNode, prefix: string) => {
    for (const k of n.kids) {
      const t = k.attrs.type;
      const name = prefix + k.name;
      if (t === 'Structure') { walk(k, `${name}.`); continue; }
      if (t === 'Float') {
        const single = k.attrs.precision === 'single';
        out.push({ name, kind: 'float', bits: single ? 32 : 64, min: Number(k.attrs.minimum ?? NaN), max: Number(k.attrs.maximum ?? NaN), scale: 1, offset: 0 });
      } else if (t === 'Integer' || t === 'ScaledInteger') {
        const minS = k.attrs.minimum ?? '-9223372036854775808', maxS = k.attrs.maximum ?? '9223372036854775807';
        out.push({
          name, kind: 'int', bits: bitsFor(minS, maxS), min: Number(minS), max: Number(maxS),
          scale: t === 'ScaledInteger' ? Number(k.attrs.scale ?? 1) : 1, offset: t === 'ScaledInteger' ? Number(k.attrs.offset ?? 0) : 0,
        });
      } else {
        // Strings o. Ä. in Punkten – unbekannt
        throw new Error(`E57: Feldart „${t}“ in den Punkten wird nicht unterstützt.`);
      }
    }
  };
  walk(proto, '');
  return out;
}

const POW2 = Array.from({ length: 65 }, (_, i) => 2 ** i);

/** Bytestrom eines Felds: Pakete hängen aneinander, Werte können über Paketgrenzen gehen */
class Stream {
  buf = new Uint8Array(0);
  /** gelesene Bits am Anfang von buf */
  bit = 0;
  /** dekodierte, noch nicht verbrauchte Werte */
  vals = new Float64Array(1024);
  head = 0;
  tail = 0;
  constructor(public f: Field, public used: boolean) {}

  push(chunk: Uint8Array) {
    if (!this.used) return;
    const keep = this.buf.subarray(this.bit >> 3);
    const nb = new Uint8Array(keep.length + chunk.length + 8);
    nb.set(keep, 0);
    nb.set(chunk, keep.length);
    this.bit &= 7;
    this.buf = nb.subarray(0, keep.length + chunk.length);
    this.decode(nb);
  }

  private put(v: number) {
    if (this.tail === this.vals.length) {
      if (this.head > 0) { this.vals.copyWithin(0, this.head, this.tail); this.tail -= this.head; this.head = 0; }
      if (this.tail === this.vals.length) { const n = new Float64Array(this.vals.length * 2); n.set(this.vals); this.vals = n; }
    }
    this.vals[this.tail++] = v;
  }

  /** alle vollständigen Werte aus buf lesen (padded hat 8 Byte Luft hinten) */
  private decode(padded: Uint8Array) {
    const f = this.f;
    const total = this.buf.length * 8;
    const dv = new DataView(padded.buffer, padded.byteOffset, padded.byteLength);
    if (f.kind === 'float') {
      const step = f.bits;
      // Kommazahlen liegen byteweise
      while (this.bit + step <= total) {
        const o = this.bit >> 3;
        this.put(step === 32 ? dv.getFloat32(o, true) : dv.getFloat64(o, true));
        this.bit += step;
      }
      return;
    }
    const b = f.bits;
    if (b === 0) return; // Wert steht fest (min) – wird beim Abholen ergänzt
    while (this.bit + b <= total) {
      const o = this.bit >> 3, sh = this.bit & 7;
      let v: number;
      if (b + sh <= 32) {
        v = (dv.getUint32(o, true) >>> sh) % POW2[b];
      } else if (b <= 45) {
        // bis 45 Bit: aus 6 Byte zusammensetzen (genau in Float64)
        const lo = dv.getUint32(o, true), hi = dv.getUint16(o + 4, true) + dv.getUint8(o + 6) * 65536;
        v = (Math.floor(lo / POW2[sh]) + hi * POW2[32 - sh]) % POW2[b];
      } else {
        // sehr breite Felder (bis 64 Bit) – Werte nur ungefähr, werden für Punkte nicht gebraucht
        let acc = 0;
        for (let k = 0; k < b; k += 8) {
          const take = Math.min(8, b - k);
          const pos = this.bit + k, ob = pos >> 3, s2 = pos & 7;
          const w = (dv.getUint16(ob, true) >>> s2) & ((1 << take) - 1);
          acc += w * POW2[k];
        }
        v = acc;
      }
      this.put(f.min + v);
      this.bit += b;
    }
  }

  avail() { return this.f.kind === 'int' && this.f.bits === 0 ? Infinity : this.tail - this.head; }
  take(): number {
    if (this.f.kind === 'int' && this.f.bits === 0) return this.f.min;
    return this.vals[this.head++];
  }
  /** Wert mit Skalierung (ScaledInteger) */
  takeScaled(): number {
    const v = this.take();
    return this.f.kind === 'int' ? v * this.f.scale + this.f.offset : v;
  }
}

interface Scan {
  name: string;
  fileOffset: number;
  count: number;
  fields: Field[];
  /** Drehung (Quaternion w,x,y,z) und Verschiebung */
  rot: [number, number, number, number];
  tr: [number, number, number];
  colorLimits?: [number, number];
  intensityLimits?: [number, number];
}

function scansOf(root: XNode): Scan[] {
  const e57 = root.kids.find((k) => k.name === 'e57Root') ?? root.kids[0];
  const d3 = kid(e57, 'data3D');
  if (!d3) return [];
  const out: Scan[] = [];
  for (const s of d3.kids) {
    const pts = kid(s, 'points');
    const proto = kid(pts, 'prototype');
    if (!pts || !proto || pts.attrs.type !== 'CompressedVector') continue;
    const pose = kid(s, 'pose'), r = kid(pose, 'rotation'), t = kid(pose, 'translation');
    const cl = kid(s, 'colorLimits'), il = kid(s, 'intensityLimits');
    out.push({
      name: kid(s, 'name')?.text.trim() || `Scan ${out.length + 1}`,
      fileOffset: Number(pts.attrs.fileOffset),
      count: Number(pts.attrs.recordCount),
      fields: fieldsOf(proto),
      rot: [num(kid(r, 'w'), 1), num(kid(r, 'x'), 0), num(kid(r, 'y'), 0), num(kid(r, 'z'), 0)],
      tr: [num(kid(t, 'x'), 0), num(kid(t, 'y'), 0), num(kid(t, 'z'), 0)],
      colorLimits: cl ? [num(kid(cl, 'colorRedMinimum'), 0), num(kid(cl, 'colorRedMaximum'), 255)] : undefined,
      intensityLimits: il ? [num(kid(il, 'intensityMinimum'), 0), num(kid(il, 'intensityMaximum'), 1)] : undefined,
    });
  }
  return out;
}

export interface E57Info { scans: { name: string; count: number }[] }

export async function readE57(file: Blob, sink: Sink, progress: Progress): Promise<ReadInfo & E57Info> {
  const h = await readSlice(file, 0, 48);
  if (String.fromCharCode(...h.subarray(0, 8)) !== 'ASTM-E57') throw new Error('Keine gültige E57-Datei.');
  const dv = new DataView(h.buffer, h.byteOffset, h.byteLength);
  const xmlPhys = Number(dv.getBigUint64(24, true));
  const xmlLen = Number(dv.getBigUint64(32, true));
  const page = Number(dv.getBigUint64(40, true)) || 1024;
  const pr = new PagedReader(file, page);
  const xmlBytes = await pr.read(pr.toLogical(xmlPhys), xmlLen);
  const xml = parseXml(new TextDecoder().decode(xmlBytes));
  const scans = scansOf(xml);
  if (!scans.length) throw new Error('In der E57-Datei wurden keine Scans gefunden.');
  const total = scans.reduce((s, x) => s + x.count, 0);
  let doneRecs = 0;
  let hasColor = false;

  for (let si = 0; si < scans.length; si++) {
    const sc = scans[si];
    const names = new Set(sc.fields.map((f) => f.name));
    const cart = names.has('cartesianX') && names.has('cartesianY') && names.has('cartesianZ');
    const sph = !cart && names.has('sphericalRange') && names.has('sphericalAzimuth') && names.has('sphericalElevation');
    if (!cart && !sph) continue;
    const want = new Set(cart ? ['cartesianX', 'cartesianY', 'cartesianZ', 'cartesianInvalidState'] : ['sphericalRange', 'sphericalAzimuth', 'sphericalElevation', 'sphericalInvalidState']);
    const rgb = names.has('colorRed') && names.has('colorGreen') && names.has('colorBlue');
    const inten = !rgb && names.has('intensity');
    if (rgb) ['colorRed', 'colorGreen', 'colorBlue'].forEach((n) => want.add(n));
    if (inten) want.add('intensity');
    hasColor ||= rgb || inten;
    const streams = sc.fields.map((f) => new Stream(f, want.has(f.name)));
    const S = (n: string) => streams.find((s) => s.f.name === n);
    const a = cart ? [S('cartesianX')!, S('cartesianY')!, S('cartesianZ')!] : [S('sphericalRange')!, S('sphericalAzimuth')!, S('sphericalElevation')!];
    const inv = S(cart ? 'cartesianInvalidState' : 'sphericalInvalidState');
    const cr = rgb ? [S('colorRed')!, S('colorGreen')!, S('colorBlue')!] : null;
    const ci = inten ? S('intensity')! : null;
    const used = [...a, ...(inv ? [inv] : []), ...(cr ?? []), ...(ci ? [ci] : [])];
    // Farbbereich: Grenzen des Scans, sonst des Felds
    const cLo = sc.colorLimits?.[0] ?? cr?.[0].f.min ?? 0, cHi = sc.colorLimits?.[1] ?? cr?.[0].f.max ?? 255;
    const cMul = cHi > cLo && Number.isFinite(cHi - cLo) ? 255 / (cHi - cLo) : 1;
    const scaled = (f: Field | undefined, v: number | undefined) => (f && v !== undefined ? v * f.scale + f.offset : NaN);
    let iLo = sc.intensityLimits?.[0] ?? scaled(ci?.f, ci?.f.min), iHi = sc.intensityLimits?.[1] ?? scaled(ci?.f, ci?.f.max);
    if (!(iHi > iLo) || !Number.isFinite(iHi - iLo)) { iLo = 0; iHi = 1; }
    const iMul = 255 / (iHi - iLo);
    // Lage des Scans
    const [w, qx, qy, qz] = sc.rot;
    const nq = Math.hypot(w, qx, qy, qz) || 1;
    const W = w / nq, X = qx / nq, Y = qy / nq, Z = qz / nq;
    const R = [
      1 - 2 * (Y * Y + Z * Z), 2 * (X * Y - Z * W), 2 * (X * Z + Y * W),
      2 * (X * Y + Z * W), 1 - 2 * (X * X + Z * Z), 2 * (Y * Z - X * W),
      2 * (X * Z - Y * W), 2 * (Y * Z + X * W), 1 - 2 * (X * X + Y * Y),
    ];
    const [tx, ty, tz] = sc.tr;

    // Kopf des Abschnitts
    const secLog = pr.toLogical(sc.fileOffset);
    const sh = await pr.read(secLog, 32);
    const sdv = new DataView(sh.buffer, sh.byteOffset, 32);
    if (sh[0] !== 1) throw new Error('E57: Punkte-Abschnitt nicht gefunden.');
    const secLen = Number(sdv.getBigUint64(8, true));
    const dataLog = pr.toLogical(Number(sdv.getBigUint64(16, true)));
    const secEnd = secLog + secLen;
    let pos = dataLog;
    let recs = 0;
    const WIN = 8 * 1024 * 1024;
    let lastProg = 0;
    while (recs < sc.count && pos + 4 <= secEnd) {
      const ph = await pr.read(pos, 6, WIN);
      const type = ph[0];
      const plen = (ph[2] | (ph[3] << 8)) + 1;
      if (type === 1) {
        const pk = await pr.read(pos, plen, WIN);
        const pdv = new DataView(pk.buffer, pk.byteOffset, pk.byteLength);
        const cnt = pdv.getUint16(4, true);
        if (cnt !== streams.length) throw new Error(`E57: Datenpaket passt nicht zum Aufbau (${cnt} statt ${streams.length} Felder).`);
        let at = 6 + cnt * 2;
        for (let k = 0; k < cnt; k++) {
          const l = pdv.getUint16(6 + k * 2, true);
          streams[k].push(pk.subarray(at, at + l));
          at += l;
        }
        // vollständige Punkte abholen
        let ready = Infinity;
        for (const s of used) ready = Math.min(ready, s.avail());
        ready = Math.min(ready, sc.count - recs);
        for (let k = 0; k < ready; k++) {
          let x = a[0].takeScaled(), y = a[1].takeScaled(), z = a[2].takeScaled();
          const bad = inv ? inv.take() !== 0 : false;
          let r = 160, g = 160, b = 160;
          if (cr) { r = (cr[0].take() - cLo) * cMul; g = (cr[1].take() - cLo) * cMul; b = (cr[2].take() - cLo) * cMul; }
          else if (ci) { r = g = b = (ci.takeScaled() - iLo) * iMul; }
          if (bad || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
          if (sph) {
            const rr = x, az = y, el = z, ce = Math.cos(el);
            x = rr * ce * Math.cos(az); y = rr * ce * Math.sin(az); z = rr * Math.sin(el);
          }
          sink(
            R[0] * x + R[1] * y + R[2] * z + tx,
            R[3] * x + R[4] * y + R[5] * z + ty,
            R[6] * x + R[7] * y + R[8] * z + tz,
            clamp8(r), clamp8(g), clamp8(b),
          );
        }
        recs += ready;
      }
      pos += plen;
      const p = (doneRecs + recs) / total;
      if (p - lastProg > 0.002) { lastProg = p; progress(p, scans.length > 1 ? `Scan ${si + 1} von ${scans.length}` : undefined); }
    }
    doneRecs += sc.count;
  }
  progress(1);
  return { unit: 'm', hasColor, total, scans: scans.map((s) => ({ name: s.name, count: s.count })) };
}

const clamp8 = (v: number) => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));
