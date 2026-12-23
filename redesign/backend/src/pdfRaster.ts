/**
 * First page of a PDF (or a PDF-compatible .ai file) as a PNG, rendered on the server. Used for POP layouts exported from Canva as PDF.
 * The renderer and its canvas are loaded only when a PDF arrives, so a problem with them can never stop the API from starting.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export class PdfError extends Error {}

/** Renders page 1 `width` pixels wide on white, like the shop's POP script (5,160 px). */
export const pdfFirstPagePng = async (data: Buffer, width = 5160, opts: { transparent?: boolean } = {}): Promise<Buffer> => (await pdfPagePng(data, width, opts)).png;

/** One page as a PNG `width` pixels wide, with the page's own size in points and how many pages there are. */
export async function pdfPagePng(data: Buffer, width: number, opts: { transparent?: boolean; page?: number }): Promise<{ png: Buffer; pages: number; pageW: number; pageH: number }> {
  if (data.subarray(0, 1024).indexOf('%PDF') < 0) throw new PdfError('This file is not a PDF (an .ai file must be saved with "PDF compatible" on)');
  const canvasLib = await import('@napi-rs/canvas');
  Object.assign(globalThis, { DOMMatrix: canvasLib.DOMMatrix, Path2D: canvasLib.Path2D, ImageData: canvasLib.ImageData });
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const here = (import.meta as { url?: string }).url ?? join(process.cwd(), 'index.js');   // the Vercel bundle is CommonJS: no import.meta there
  const root = dirname(createRequire(here).resolve('pdfjs-dist/package.json'));
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(data), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0,
    standardFontDataUrl: join(root, 'standard_fonts') + '/', cMapUrl: join(root, 'cmaps') + '/', cMapPacked: true,
  }).promise.catch(() => { throw new PdfError('The PDF could not be opened'); });
  try {
    if ((opts.page ?? 1) > doc.numPages) throw new PdfError('The PDF does not have that page');
    const page = await doc.getPage(opts.page ?? 1);
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: width / base.width });
    const w = Math.round(vp.width), h = Math.round(vp.height);
    if (w * h > 120_000_000) throw new PdfError('The PDF page is too tall to prepare automatically');
    const canvas = canvasLib.createCanvas(w, h);
    const ctx = canvas.getContext('2d');
    // transparent: what the PDF does not paint stays clear (a UV DTF sticker cut to its artwork); otherwise white like paper
    if (!opts.transparent) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); }
    await page.render({ canvasContext: ctx as never, viewport: vp, ...(opts.transparent ? { background: 'rgba(0,0,0,0)' } : {}) } as never).promise;
    return { png: canvas.toBuffer('image/png'), pages: doc.numPages, pageW: base.width, pageH: base.height };
  } finally { await doc.destroy().catch(() => undefined); }
}
