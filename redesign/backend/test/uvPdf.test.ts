// UV DTF print files from a PDF: page 1 is rendered with a clear background at print size, then made into the two TIFFs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pdfFirstPagePng } from '../src/pdfRaster.ts';
import { DPI, makeUvTiff } from '../src/uvTiff.ts';
import { PRESS_ICC_B64 } from '../src/data/pressIcc.ts';

async function circlePdf() {   // a 4 x 5 cm page with a red circle and nothing else
  const { default: PDFDocument } = await import('pdfkit');
  const doc = new PDFDocument({ size: [113.4, 141.7], margin: 0 });
  const chunks: Buffer[] = []; doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise(r => doc.on('end', r));
  doc.circle(56.7, 70.85, 40).fill('#d0021b'); doc.end(); await done;
  return Buffer.concat(chunks);
}

test('a PDF becomes a transparent PNG at print size, and then both UV TIFFs at the ordered size', async () => {
  const png = await pdfFirstPagePng(await circlePdf(), Math.round(4 / 2.54 * DPI * 2), { transparent: true });
  const { default: sharp } = await import('sharp');
  const m = await sharp(png).metadata();
  assert.ok(m.hasAlpha && (m.width ?? 0) >= 540);
  const corner = await sharp(png).extract({ left: 0, top: 0, width: 4, height: 4 }).raw().toBuffer();
  assert.equal(corner[3], 0);   // nothing painted there: clear, not white
  const icc = Buffer.from(PRESS_ICC_B64, 'base64');
  for (const background of [false, true]) {
    const r = await makeUvTiff(png, { widthCm: 3, heightCm: 4, icc, background });
    assert.ok(r.tiff.length > 1000 && r.widthCm > 0 && r.widthCm <= 3.01 && r.heightCm <= 4.01);
    assert.ok(r.sourceDpi >= 280, `print resolution ${r.sourceDpi}`);
  }
});

const pdfOf = async (draw: (d: any) => void) => {   // eslint-disable-line @typescript-eslint/no-explicit-any
  const { default: PDFDocument } = await import('pdfkit');
  const doc = new PDFDocument({ size: [113.4, 141.7], margin: 0 });
  const chunks: Buffer[] = []; doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise(r => doc.on('end', r)); draw(doc); doc.end(); await done;
  return pdfFirstPagePng(Buffer.concat(chunks), 945, { transparent: true });
};
/** Where the ink is in a TIFF from makeUvTiff (alpha channel), as [left, top, right, bottom] in pixels. */
const inkBox = (r: { tiff: Buffer; widthPx: number; heightPx: number }) => {
  const at = r.tiff.length - r.widthPx * r.heightPx * 7, b = [r.widthPx, r.heightPx, -1, -1];
  for (let y = 0; y < r.heightPx; y++) for (let x = 0; x < r.widthPx; x++) if (r.tiff[at + (y * r.widthPx + x) * 7 + 4] > 128) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
};
const icc = Buffer.from(PRESS_ICC_B64, 'base64');

test('a wide design on a tall size is fitted whole and centred, never cut', async () => {
  const png = await pdfOf(d => d.rect(5, 50, 103, 40).fill('#223300'));   // 103 x 40 pt, ordered 3 x 4 cm
  const r = await makeUvTiff(png, { widthCm: 3, heightCm: 4, icc });
  const [l, t, rt, b] = inkBox(r);
  assert.deepEqual([r.widthPx, r.heightPx, r.croppedMm], [354, 472, 0]);
  assert.ok(l <= 1 && rt >= 352, `full width ${l}..${rt}`);
  assert.ok(Math.abs((b - t + 1) / (rt - l + 1) - 40 / 103) < 0.02, 'proportions kept');
  assert.ok(Math.abs(t - (471 - b)) <= 1, 'centred');
});

test('a PDF with a painted flat background loses it in the transparent file and keeps it to the edges in the other', async () => {
  const png = await pdfOf(d => { d.rect(-1, -1, 116, 144).fill('#f3e6c8'); d.rect(20, 50, 70, 40).fill('#223300'); });
  const clear = await makeUvTiff(png, { widthCm: 3, heightCm: 4, icc }), full = await makeUvTiff(png, { widthCm: 3, heightCm: 4, icc, background: true });
  assert.equal(clear.backgroundRemoved, true);
  const [l, , rt] = inkBox(clear); assert.ok(l > 40 && rt < 314);
  const at = full.tiff.length - 354 * 472 * 7, px = (x: number, y: number) => [...full.tiff.subarray(at + (y * 354 + x) * 7, at + (y * 354 + x) * 7 + 4)];
  assert.deepEqual(px(177, 0), px(177, 30));   // the strip added above is the same colour as the background
});
