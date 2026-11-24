import type { SheetFormat, SheetSvg, SheetText } from '@/domain/drawing-sheet';

/** Papier fürs Drucken: Blattformat (1:1, Maßstab stimmt) oder auf A4/A3 einpassen */
export type PrintPaper = 'sheet' | 'A4' | 'A3';

const PAPER: Record<Exclude<PrintPaper, 'sheet'>, { w: number; h: number }> = {
  A4: { w: 297, h: 210 },
  A3: { w: 420, h: 297 },
};

const n2 = (v: number) => (Math.round(v * 100) / 100).toString();
const escXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Schrift als SVG-Text (gleiche Lage wie auf dem Bildschirm) */
function textEl(x: SheetText): string {
  const anchor = x.center ? ' text-anchor="middle"' : x.right ? ' text-anchor="end"' : '';
  const halo = x.halo ? ' stroke="#ffffff" stroke-width="0.8" paint-order="stroke" stroke-linejoin="round"' : '';
  const tx = x.center ? x.x + x.center / 2 : x.right ? x.x + x.right : x.x;
  return `<text x="${n2(tx)}" y="${n2(x.y)}" font-size="${n2(x.size)}"${x.bold ? ' font-weight="bold"' : ''}${anchor}${halo}>${escXml(x.text)}</text>`;
}

/** Druck-Blatt: nur Linien + Schrift (keine Griffe, Auswahl oder Trefferflächen), weißer Hintergrund */
export function printSheetSvg(sheet: SheetSvg): string {
  const texts = `<g fill="#000000" font-family="Helvetica, Arial, sans-serif">${sheet.texts.map(textEl).join('')}</g>`;
  return sheet.lines.replace(/<\/svg>\s*$/, `${texts}</svg>`);
}

/** Seitengröße + Lage des Blatts auf dem Papier (mm) */
export function printLayout(format: SheetFormat, paper: PrintPaper): { pw: number; ph: number; w: number; h: number; x: number; y: number } {
  if (paper === 'sheet') return { pw: format.w, ph: format.h, w: format.w, h: format.h, x: 0, y: 0 };
  const base = PAPER[paper];
  // Papier so drehen, wie das Blatt liegt (quer/hoch)
  const land = format.w >= format.h;
  const pw = land ? base.w : base.h, ph = land ? base.h : base.w;
  const m = 5; // Rand für den Drucker
  const k = Math.min((pw - 2 * m) / format.w, (ph - 2 * m) / format.h, 1);
  const w = format.w * k, h = format.h * k;
  return { pw, ph, w, h, x: (pw - w) / 2, y: (ph - h) / 2 };
}

/** HTML-Dokument zum Drucken: je Blatt eine Seite in passender Größe (@page je Seite) */
export function printHtml(pages: { format: SheetFormat; sheet: SheetSvg }[], paper: PrintPaper, title: string): string {
  const css: string[] = [];
  const body: string[] = [];
  pages.forEach((p, i) => {
    const l = printLayout(p.format, paper);
    css.push(`@page p${i} { size: ${n2(l.pw)}mm ${n2(l.ph)}mm; margin: 0; }`,
      `.pg${i} { page: p${i}; width: ${n2(l.pw)}mm; height: ${n2(l.ph)}mm; }`,
      `.pg${i} > svg { left: ${n2(l.x)}mm; top: ${n2(l.y)}mm; width: ${n2(l.w)}mm; height: ${n2(l.h)}mm; }`);
    body.push(`<div class="pg pg${i}">${printSheetSvg(p.sheet)}</div>`);
  });
  const first = printLayout(pages[0].format, paper);
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${escXml(title)}</title><style>
@page { size: ${n2(first.pw)}mm ${n2(first.ph)}mm; margin: 0; }
html, body { margin: 0; padding: 0; background: #ffffff; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.pg { position: relative; overflow: hidden; break-after: page; page-break-after: always; background: #ffffff; }
.pg:last-child { break-after: auto; page-break-after: auto; }
.pg > svg { position: absolute; display: block; }
${css.join('\n')}
</style></head><body>${body.join('')}</body></html>`;
}

/**
 * 0.294: Zeichnung drucken – unsichtbarer Rahmen im (ggf. eigenen) Fenster, Druckdialog des Browsers.
 * Kehrt zurück, wenn der Druckdialog geschlossen ist.
 */
export function printDrawing(doc: Document, pages: { format: SheetFormat; sheet: SheetSvg }[], paper: PrintPaper, title: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = doc.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;';
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      // etwas warten, manche Browser drucken erst nach dem Schließen des Dialogs
      setTimeout(() => frame.remove(), 1000);
      resolve();
    };
    frame.onload = () => {
      const w = frame.contentWindow;
      if (!w) { frame.remove(); reject(new Error('Druckfenster nicht verfügbar')); return; }
      w.addEventListener('afterprint', finish);
      // Schrift/Zeichnung fertig aufbauen lassen
      setTimeout(() => {
        try { w.focus(); w.print(); } catch (e) { frame.remove(); reject(e instanceof Error ? e : new Error(String(e))); return; }
        // Chrome/Edge: print() wartet, bis der Dialog zu ist; Safari evtl. nicht → afterprint oder Zeitlimit
        setTimeout(finish, 500);
      }, 150);
    };
    frame.srcdoc = printHtml(pages, paper, title);
    doc.body.appendChild(frame);
  });
}
