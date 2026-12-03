/// <reference lib="webworker" />
import { CLOUD_MAX_POINTS, CLOUD_SPACING, VoxelThinner, encodeCloud, findFloor, guessUnit, type CloudUnit } from '@/domain/cloud';
import { UNIT_MM } from '@/domain/backdrop';
import { readLas, readPly, readXyz, type Progress, type ReadInfo, type Sink } from './cloud-read';
import { readE57 } from './cloud-e57';

/**
 * Hintergrund-Prozess: Scan-Datei stückweise lesen, ausdünnen (Würfelraster), Boden suchen, packen (gzip).
 * Die Datei selbst wird nie ganz in den Speicher geladen – auch 2 GB gehen.
 */
export type CwIn = { file: File; kind: CloudKind; spacing?: number };
export type CloudKind = 'e57' | 'las' | 'ply' | 'xyz';
export interface CloudResult {
  /** gzip-gepackte Punkte (Format PCL1) */
  gz: Uint8Array;
  /** entpackt (für den Zwischenspeicher) */
  raw: Uint8Array;
  count: number;
  srcCount: number;
  spacing: number;
  unit: CloudUnit;
  base: [number, number, number];
  min: [number, number, number];
  max: [number, number, number];
  floor?: number;
  hasColor: boolean;
  scans?: number;
}
export type CwOut =
  | { type: 'progress'; text: string; frac: number }
  | { type: 'done'; res: CloudResult }
  | { type: 'error'; message: string };

const post = (m: CwOut, t?: Transferable[]) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, t ?? []);

/** gzip im Hintergrund-Prozess */
async function gzip(b: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}

/** Obergrenze je Datei (wie 3D-Modelle), etwas Luft */
const MAX_GZ = 14.5 * 1024 * 1024;

self.onmessage = async (e: MessageEvent<CwIn>) => {
  const { file, kind } = e.data;
  const spacingMm = e.data.spacing ?? CLOUD_SPACING;
  try {
    const t0 = performance.now();
    let lastPost = 0;
    const say = (frac: number, extra?: string) => {
      const now = performance.now();
      if (now - lastPost < 150 && frac < 1) return;
      lastPost = now;
      const pct = Math.round(frac * 100);
      const el = (now - t0) / 1000;
      const rest = frac > 0.03 ? Math.round((el / frac) * (1 - frac)) : null;
      post({ type: 'progress', frac, text: `Datei wird gelesen … ${pct} %${extra ? ` (${extra})` : ''}${rest !== null && rest > 3 ? ` · noch ca. ${rest < 90 ? `${rest} s` : `${Math.round(rest / 60)} min`}` : ''}` });
    };
    // Einheit: E57/LAS immer Meter; sonst an den ersten Punkten raten
    let unit: CloudUnit | null = kind === 'e57' || kind === 'las' ? 'm' : null;
    let base: [number, number, number] | null = null;
    let thin: VoxelThinner | null = null;
    let mul = 1;
    const early: number[] = [];
    const EARLY = 200_000;
    const start = (u: CloudUnit) => {
      unit = u;
      mul = UNIT_MM[u];
      thin = new VoxelThinner(spacingMm);
    };
    if (unit) start(unit);
    const flushEarly = () => {
      // Ausdehnung der ersten Punkte → Einheit
      let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < early.length; i += 6) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], early[i + c]); hi[c] = Math.max(hi[c], early[i + c]); }
      if (!early.length) { lo = [0, 0, 0]; hi = [0, 0, 0]; }
      start(guessUnit(Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])));
      for (let i = 0; i < early.length; i += 6) add(early[i], early[i + 1], early[i + 2], early[i + 3], early[i + 4], early[i + 5]);
      early.length = 0;
    };
    const add = (x: number, y: number, z: number, r: number, g: number, b: number) => {
      if (!base) base = [x, y, z];
      thin!.add((x - base[0]) * mul, (y - base[1]) * mul, (z - base[2]) * mul, r, g, b);
    };
    const sink: Sink = (x, y, z, r, g, b) => {
      if (thin) { add(x, y, z, r, g, b); return; }
      early.push(x, y, z, r, g, b);
      if (early.length >= EARLY * 6) flushEarly();
    };
    const progress: Progress = (f, t) => say(f, t);
    post({ type: 'progress', frac: 0, text: 'Datei wird geöffnet …' });
    let info: ReadInfo & { scans?: { name: string; count: number }[] };
    if (kind === 'e57') info = await readE57(file, sink, progress);
    else if (kind === 'las') info = await readLas(file, sink, progress);
    else if (kind === 'ply') info = await readPly(file, sink, progress);
    else info = await readXyz(file, sink, progress);
    if (!thin) flushEarly();
    const th = thin as unknown as VoxelThinner;
    if (!th.count) throw new Error('In der Datei wurden keine Punkte gefunden.');
    post({ type: 'progress', frac: 1, text: 'Punkte werden ausgedünnt …' });
    th.limit(CLOUD_MAX_POINTS);
    post({ type: 'progress', frac: 1, text: 'Boden wird gesucht …' });
    const floor = findFloor(th.pos, th.count);
    let enc = encodeCloud(th.pos, info.hasColor ? th.rgb : null, th.count);
    post({ type: 'progress', frac: 1, text: 'Wird gepackt …' });
    let gz = await gzip(enc.bytes);
    // zu groß zum Speichern → gröber ausdünnen
    for (let k = 0; k < 6 && gz.byteLength > MAX_GZ; k++) {
      post({ type: 'progress', frac: 1, text: 'Zu groß – wird weiter ausgedünnt …' });
      th.limit(Math.floor(th.count * (MAX_GZ / gz.byteLength) * 0.92));
      enc = encodeCloud(th.pos, info.hasColor ? th.rgb : null, th.count);
      gz = await gzip(enc.bytes);
    }
    const res: CloudResult = {
      gz, raw: enc.bytes, count: th.count, srcCount: th.seen, spacing: Math.round(th.spacing * 10) / 10,
      unit: unit!, base: base ?? [0, 0, 0], min: enc.min, max: enc.max, floor, hasColor: info.hasColor,
      scans: info.scans?.length,
    };
    post({ type: 'done', res }, [gz.buffer, enc.bytes.buffer]);
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err);
    post({ type: 'error', message: /allocation|out of memory|Array buffer/i.test(m) ? 'Zu wenig Arbeitsspeicher beim Lesen. Bitte andere Programme schließen oder die Datei vorher verkleinern.' : m });
  }
};
