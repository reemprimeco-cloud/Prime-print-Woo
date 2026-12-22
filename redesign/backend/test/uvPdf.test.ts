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

test('the file is cut to the design plus an empty 1 mm: a wide one takes the ordered width, a tall one the ordered height', async () => {
  const wide = await makeUvTiff(await pdfOf(d => d.rect(5, 50, 103, 40).fill('#223300')), { widthCm: 3, heightCm: 4, icc });
  const tall = await makeUvTiff(await pdfOf(d => d.rect(45, 5, 20, 130).fill('#223300')), { widthCm: 3, heightCm: 4, icc });
  assert.equal(wide.marginPx, 12);                                       // 1 mm at 300 DPI
  assert.equal(wide.widthPx, 354 + 24); assert.ok(Math.abs(wide.heightPx - 24 - 354 * 40 / 103) <= 2, `height ${wide.heightPx}`);
  assert.equal(tall.heightPx, 472 + 24); assert.ok(Math.abs(tall.widthPx - 24 - 472 * 20 / 130) <= 2, `width ${tall.widthPx}`);
  assert.ok(Math.abs(wide.widthCm - 3) < 0.01 && Math.abs(tall.heightCm - 4) < 0.01, 'the design itself is the ordered size');
  for (const r of [wide, tall]) { const [l, t, rt, b] = inkBox(r); for (const gap of [l, t, r.widthPx - 1 - rt, r.heightPx - 1 - b]) assert.ok(gap >= 12 && gap <= 13, `margin ${gap}`); }
});

test('a PDF painted with a flat background: cut to the design in the transparent file, the whole page in the other; no ink in either margin', async () => {
  const png = await pdfOf(d => { d.rect(-1, -1, 116, 144).fill('#f3e6c8'); d.rect(20, 50, 70, 40).fill('#223300'); });
  const clear = await makeUvTiff(png, { widthCm: 3, heightCm: 4, icc }), full = await makeUvTiff(png, { widthCm: 3, heightCm: 4, icc, background: true });
  assert.equal(clear.backgroundRemoved, true);
  assert.equal(clear.widthPx, 378); assert.ok(Math.abs(clear.heightPx - 24 - 354 * 40 / 70) <= 3, `height ${clear.heightPx}`);
  assert.equal(full.widthPx, 378); assert.ok(Math.abs(full.heightPx - 24 - 354 * 5 / 4) <= 2);
  assert.deepEqual(inkBox(full), [12, 12, full.widthPx - 13, full.heightPx - 13]);
  for (const r of [clear, full]) { const at = r.tiff.length - r.widthPx * r.heightPx * 7; assert.deepEqual([...r.tiff.subarray(at, at + 7)], [0, 0, 0, 0, 0, 255, 255]); }   // corner: no colour, no white, no spot
});

test('a sticker as wide as the roll gets its print file (59 x 15 cm); above the limit the message says what to do', async () => {
  const { default: sharp } = await import('sharp');
  const icc = Buffer.from(PRESS_ICC_B64, 'base64');
  const art = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1180" height="300"><rect width="1180" height="300" rx="150" fill="#c81e3c"/></svg>')).png().toBuffer();
  const r = await makeUvTiff(art, { widthCm: 59, heightCm: 15, icc });
  assert.deepEqual([r.widthCm.toFixed(1), r.heightCm.toFixed(1)], ['59.0', '15.0']);
  assert.equal(r.widthPx, Math.round(59 / 2.54 * DPI) + 2 * r.marginPx);
  await assert.rejects(makeUvTiff(art, { widthCm: 60, heightCm: 40, icc }), /too large to prepare automatically.*Photoshop/);
});
