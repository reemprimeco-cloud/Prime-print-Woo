/** The calendar's print file: the shop's own three sheets, untouched, with the customer's 12 pictures in CMYK laid in their frames. */
import { rgbToCmyk } from '../iccCmyk.ts';
import { CardError } from './cardSheet.ts';
import { CAL, CAL_MONTHS, calPlace } from './photoCal.ts';

const PT = 72 / 25.4, DPI = 300;
export const CAL_PX = { w: Math.round(CAL.frame.w / 25.4 * DPI), h: Math.round(CAL.frame.h / 25.4 * DPI) };

/** CMYK pixels as a JPEG. The picture library cannot be told that raw numbers are inks, so they go in as the simplest CMYK TIFF. */
async function cmykJpeg(px: Buffer, w: number, h: number): Promise<Buffer> {
  const tags: [number, number, number, number][] = [[256, 4, 1, w], [257, 4, 1, h], [258, 3, 4, 8 + px.length], [259, 3, 1, 1], [262, 3, 1, 5], [273, 4, 1, 8], [277, 3, 1, 4], [278, 4, 1, h], [279, 4, 1, px.length], [284, 3, 1, 1]];
  const head = Buffer.alloc(8), bits = Buffer.alloc(8), ifd = Buffer.alloc(2 + tags.length * 12 + 4);
  head.write('II'); head.writeUInt16LE(42, 2); head.writeUInt32LE(8 + px.length + 8, 4); for (let i = 0; i < 4; i++) bits.writeUInt16LE(8, i * 2);
  ifd.writeUInt16LE(tags.length, 0); tags.forEach(([t, k, n, v], i) => { const o = 2 + i * 12; ifd.writeUInt16LE(t, o); ifd.writeUInt16LE(k, o + 2); ifd.writeUInt32LE(n, o + 4); if (k === 3 && n === 1) ifd.writeUInt16LE(v, o + 8); else ifd.writeUInt32LE(v, o + 8); });
  return (await import('sharp')).default(Buffer.concat([head, px, bits, ifd])).toColourspace('cmyk').jpeg({ quality: 93, chromaSubsampling: '4:4:4' }).toBuffer();
}

/** `pictures`: month 1 to 12, each already cut to the frame (CAL_PX) as raw RGB. `note`: the order's number, printed small in the waste beside the shop's own line. */
export async function makeCalSheets(o: { template: Buffer; pictures: Buffer[]; icc: Buffer; name: string; note: string }): Promise<Buffer> {
  if (o.pictures.length !== CAL_MONTHS || o.pictures.some(p => p.length !== CAL_PX.w * CAL_PX.h * 3)) throw new CardError('The calendar needs 12 pictures');
  const lib = await import('pdf-lib'), { PDFDocument, PDFName, StandardFonts, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } = lib;
  const doc = await PDFDocument.load(o.template, { updateMetadata: false }), pages = doc.getPages(), conv = rgbToCmyk(o.icc, { blackL: 11.9 }), seen = new Map<number, number>();
  if (pages.length !== CAL.sheets.length) throw new CardError('The calendar template is not the expected one');
  const on: { sheet: number; key: string; x: number; y: number }[] = [];
  for (const [i, rgb] of o.pictures.entries()) {
    const out = Buffer.alloc(CAL_PX.w * CAL_PX.h * 4);
    for (let a = 0, c = 0; a < rgb.length; a += 3, c += 4) {
      const r = rgb[a], g = rgb[a + 1], b = rgb[a + 2]; if (Math.min(r, g, b) >= 254) continue;
      const id = r << 16 | g << 8 | b; let v = seen.get(id);
      if (v === undefined) { const q = conv(r, g, b); v = (q[0] << 24 | q[1] << 16 | q[2] << 8 | q[3]) >>> 0; if (seen.size > 400_000) seen.clear(); seen.set(id, v); }
      out.writeUInt32BE(v, c);
    }
    const p = calPlace(i + 1), key = `PrimePic${i + 1}`;
    // the library writes ink values turned round (as Adobe does): Decode turns them back
    const ref = doc.context.register(doc.context.stream(await cmykJpeg(out, CAL_PX.w, CAL_PX.h), { Type: 'XObject', Subtype: 'Image', Width: CAL_PX.w, Height: CAL_PX.h, ColorSpace: 'DeviceCMYK', BitsPerComponent: 8, Filter: 'DCTDecode', Decode: [1, 0, 1, 0, 1, 0, 1, 0] }));
    pages[p.sheet].node.setXObject(PDFName.of(key), ref); on.push({ sheet: p.sheet, key, x: p.x + CAL.frame.x, y: p.y + CAL.frame.y });
  }
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const [s, page] of pages.entries()) {
    const ops = on.filter(x => x.sheet === s).flatMap(x => [pushGraphicsState(), concatTransformationMatrix(CAL.frame.w * PT, 0, 0, CAL.frame.h * PT, x.x * PT, (CAL.sheet.h - x.y - CAL.frame.h) * PT), drawObject(PDFName.of(x.key)), popGraphicsState()]);
    page.pushOperators(...ops);   // over the shop's page, which has a white ground of its own; its text is outside the frame
    page.drawText(o.note.replace(/[^\x20-\x7e]/g, ''), { x: 160 * PT, y: (CAL.sheet.h - 430.2) * PT, size: 6, font });
  }
  doc.setTitle(o.name);
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}
