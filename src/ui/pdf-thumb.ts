/**
 * 0.404: Seite eines PDFs als Bild (für die Briefpapier-Vorschau im Angebots-Layout-Designer).
 * pdf.js wird erst beim ersten Aufruf nachgeladen. Ergebnis je Datei/Seite/Breite gemerkt.
 */
const cache = new Map<string, Promise<string | null>>();

export function pdfPageImage(key: string, load: () => Promise<Blob>, page = 0, width = 1240): Promise<string | null> {
  const k = `${key}#${page}@${width}`;
  if (!cache.has(k)) {
    const p = (async () => {
      const pdfjs = await import('pdfjs-dist');
      const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      pdfjs.GlobalWorkerOptions.workerSrc = worker;
      const data = new Uint8Array(await (await load()).arrayBuffer());
      const task = pdfjs.getDocument({ data });
      const doc = await task.promise;
      if (page >= doc.numPages) { void task.destroy(); return null; }
      const pg = await doc.getPage(page + 1);
      const vp0 = pg.getViewport({ scale: 1 });
      const vp = pg.getViewport({ scale: width / vp0.width });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width);
      c.height = Math.round(vp.height);
      await pg.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vp }).promise;
      const url = c.toDataURL('image/png');
      void task.destroy();
      return url;
    })().catch(() => null);
    cache.set(k, p);
  }
  return cache.get(k)!;
}

/** Anzahl Seiten eines PDFs (null = nicht lesbar) */
export async function pdfPageCount(blob: Blob): Promise<number | null> {
  try {
    const pdfjs = await import('pdfjs-dist');
    const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    pdfjs.GlobalWorkerOptions.workerSrc = worker;
    const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
    const doc = await task.promise;
    const n = doc.numPages;
    void task.destroy();
    return n;
  } catch { return null; }
}
