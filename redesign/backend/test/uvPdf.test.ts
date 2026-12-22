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
