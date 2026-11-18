/// <reference lib="webworker" />
import wasmUrl from '@libredwg/wasm?url';
import { flattenDwg, type DwgLike, type Flattened } from '@/domain/backdrop';
import type { StrokeFont } from '@/domain/backdrop-text';

/**
 * 0.219 Hintergrund-Prozess: DWG/DXF mit LibreDWG (WebAssembly) lesen und in Linienstücke zerlegen.
 * Läuft getrennt von der Seite, damit große Lagepläne nichts blockieren; der Leser (~8 MB) wird erst hier geladen.
 */
export type BdIn = { bytes: ArrayBuffer; kind: 'dwg' | 'dxf' };
export type BdOut =
  | { type: 'progress'; text: string }
  | { type: 'done'; res: Flattened }
  | { type: 'error'; message: string };

const post = (m: BdOut, t?: Transferable[]) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, t ?? []);

/** Kleinste DXF (R12, ein Text) – siehe warmUp */
const TINY_DXF = '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1009\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nTEXT\n8\n0\n10\n0\n20\n0\n40\n1\n1\nx\n0\nENDSEC\n0\nEOF\n';

self.onmessage = async (e: MessageEvent<BdIn>) => {
  try {
    post({ type: 'progress', text: 'DWG-Leser wird geladen …' });
    const { LibreDwg, Dwg_File_Type } = await import('@mlightcad/libredwg-web');
    // create() hängt „/<Dateiname>“ an den Pfad – mit „#“ wird daraus ein Sprungziel, die Adresse bleibt die gehashte .wasm
    const lib = await LibreDwg.create(`${wasmUrl}#`);
    // Fehler im Leser: liest man als Erstes eine DWG ab Version 2007 (Texte in UTF-16), bricht er ab.
    // Einmal eine winzige alte DXF lesen behebt das (getestet mit Beispiel-DWGs 2000/2004/2018).
    try {
      const w = lib.dwg_read_data(TINY_DXF, Dwg_File_Type.DXF);
      if (w) { lib.convert(w); lib.dwg_free(w); }
    } catch { /* egal */ }
    post({ type: 'progress', text: 'Zeichnung wird gelesen …' });
    const d = lib.dwg_read_data(e.data.bytes, e.data.kind === 'dxf' ? Dwg_File_Type.DXF : Dwg_File_Type.DWG);
    if (!d) throw new Error('Die Datei konnte nicht gelesen werden.');
    const db = lib.convert(d);
    try { lib.dwg_free(d); } catch { /* egal */ }
    post({ type: 'progress', text: 'Linien werden aufbereitet …' });
    // 0.225 Schrift für Texte (nur hier geladen)
    const font = (await import('./backdrop-font.json')).default as unknown as StrokeFont;
    const res = flattenDwg(db as unknown as DwgLike, font);
    post({ type: 'done', res }, [res.data.buffer]);
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err);
    post({ type: 'error', message: /abort/i.test(m)
      ? 'Der DWG-Leser ist an dieser Datei gescheitert. Bitte im CAD als DXF (oder als ältere DWG-Version, z. B. 2013) speichern und erneut versuchen.'
      : m });
  }
};
