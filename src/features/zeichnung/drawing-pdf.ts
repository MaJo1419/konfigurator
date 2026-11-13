import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { SheetFormat, SheetSvg } from '@/domain/drawing-sheet';

/** mm → pt */
const PT = 72 / 25.4;

/**
 * 0.131: Zeichnung als PDF in Originalgröße (1 Seite = Blattformat, 0.136 alle Blätter), Linien als Vektoren (SVG),
 * Schrift getrennt darüber (Roboto aus pdfmake, damit Umlaute sicher klappen).
 */
export async function downloadDrawingPdf(pages: { format: SheetFormat; sheet: SheetSvg }[], fileName: string): Promise<void> {
  const pdfMake = (await import('pdfmake/build/pdfmake')).default;
  const vfs = (await import('pdfmake/build/vfs_fonts')).default;
  pdfMake.addVirtualFileSystem(vfs);
  const pageContent = (format: SheetFormat, sheet: SheetSvg): Content[] => {
    const w = format.w * PT, h = format.h * PT;
    const texts: Content[] = sheet.texts.map((t) => {
      const size = t.size * PT;
      // SVG-Grundlinie → Oberkante der Textzeile (Roboto: Oberlänge ≈ 0,93 em)
      const top = (t.y * PT) - size * 0.93;
      const node = { text: t.text, fontSize: size, bold: !!t.bold, lineHeight: 1, noWrap: true, ...(t.halo ? { background: '#ffffff' } : {}) };
      if (t.center) return { absolutePosition: { x: t.x * PT, y: top }, columns: [{ width: t.center * PT, ...node, alignment: 'center' as const }] };
      // 0.135 rechtsbündig (Zahlen in der Stückliste)
      if (t.right) return { absolutePosition: { x: t.x * PT, y: top }, columns: [{ width: t.right * PT, ...node, alignment: 'right' as const }] };
      return { absolutePosition: { x: t.x * PT, y: top }, ...node };
    });
    return [{ svg: sheet.lines, width: w, height: h, absolutePosition: { x: 0, y: 0 } }, ...texts];
  };
  const first = pages[0];
  const doc: TDocumentDefinitions = {
    pageSize: { width: first.format.w * PT, height: first.format.h * PT },
    pageMargins: [0, 0, 0, 0],
    info: { title: fileName.replace(/\.pdf$/i, ''), creator: `Konfigurator ${__APP_VERSION__}` },
    // 0.136 je Blatt ein Abschnitt mit eigener Seitengröße
    content: pages.map((p) => ({ section: pageContent(p.format, p.sheet), pageSize: { width: p.format.w * PT, height: p.format.h * PT }, pageMargins: [0, 0, 0, 0] })) as unknown as Content[],
    defaultStyle: { font: 'Roboto', color: '#000000' },
  };
  await pdfMake.createPdf(doc).download(fileName);
}
