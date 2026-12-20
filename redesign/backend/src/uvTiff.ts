/**
 * UV DTF print file. Turns a customer's PNG/JPG into the TIFF the UV printer's RIP wants, at the size they ordered:
 * CMYK (U.S. Web Coated SWOP v2), 8-bit, 300 DPI, uncompressed, transparent background, plus two spot channels:
 *   "1" = white underbase, choked 1 px;  "2" = full ink coverage.
 * Same result as the shop's Photoshop action (channel names, colours and transparency are written the way Photoshop saves them).
 * The artwork is cropped to its content and then fills the ordered width x height (centre crop if the proportions differ).
 */
const DPI = 300;
export const UV_MAX_PIXELS = 11_800_000;        // keeps every file under 80 MB (7 bytes per pixel, uncompressed like the shop's reference file): about 29 x 29 cm
export const UV_SOURCE_EXT = ['png', 'jpg', 'jpeg'];

export class UvTiffError extends Error { code: string; constructor(code: string, message: string) { super(message); this.code = code; } }
export type UvTiffResult = { tiff: Buffer; widthPx: number; heightPx: number; widthCm: number; heightCm: number; sourceDpi: number; hadTransparency: boolean; croppedMm: number };

// Photoshop image resources for: transparency + spot "1" (white) + spot "2" (red), taken from the shop's reference file.
const RES: [number, string][] = [
  [1006, '0c5472616e73706172656e637901310132'],
  [1045, '0000000d005400720061006e00730070006100720065006e00630079000000000002003100000000000200320000'],
  [1077, '000000010000ffff0000000000000064010001ffffffffffff00000064020001ffff00004d4d0000006402'],
  [1053, '000000000000000600000007'],
  [1067, '0001000200000006000715351f911b4c00000000000700070ccb000000000000'],
];
const resource = (id: number, data: Buffer) => { const h = Buffer.alloc(12); h.write('8BIM', 0, 'latin1'); h.writeUInt16BE(id, 4); h.writeUInt32BE(data.length, 8); return Buffer.concat([h, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]); };

/** Minimal baseline TIFF writer: one uncompressed strip, 7 samples per pixel (C M Y K, associated alpha, spot 1, spot 2). */
function writeTiff(pixels: Buffer, W: number, H: number, icc: Buffer): Buffer {
  const fx = DPI * 65536, r1005 = Buffer.alloc(16);
  r1005.writeUInt32BE(fx, 0); r1005.writeUInt16BE(1, 4); r1005.writeUInt16BE(2, 6); r1005.writeUInt32BE(fx, 8); r1005.writeUInt16BE(1, 12); r1005.writeUInt16BE(2, 14);
  const ir = Buffer.concat([resource(1005, r1005), ...RES.map(([id, hex]) => resource(id, Buffer.from(hex, 'hex')))]);
  const software = Buffer.from('Prime Printing UV prep\0', 'latin1');
  type Tag = { id: number; type: number; count: number; data: Buffer };
  const short = (id: number, ...v: number[]): Tag => { const b = Buffer.alloc(v.length * 2); v.forEach((x, i) => b.writeUInt16LE(x, i * 2)); return { id, type: 3, count: v.length, data: b }; };
  const long = (id: number, v: number): Tag => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return { id, type: 4, count: 1, data: b }; };
  const rational = (id: number, n: number, d: number): Tag => { const b = Buffer.alloc(8); b.writeUInt32LE(n, 0); b.writeUInt32LE(d, 4); return { id, type: 5, count: 1, data: b }; };
  const tags: Tag[] = [
    long(256, W), long(257, H), short(258, 8, 8, 8, 8, 8, 8, 8), short(259, 1), short(262, 5), long(273, 0), short(274, 1), short(277, 7), long(278, H), long(279, pixels.length),
    rational(282, DPI, 1), rational(283, DPI, 1), short(284, 1), short(296, 2), { id: 305, type: 2, count: software.length, data: software }, short(338, 1, 0, 0),
    { id: 34377, type: 1, count: ir.length, data: ir }, { id: 34675, type: 7, count: icc.length, data: icc },
  ].sort((a, b) => a.id - b.id);
  const ifdSize = 2 + tags.length * 12 + 4;
  let extra = 8 + ifdSize;                                   // values too big for the 4-byte slot go after the directory
  const offsets = tags.map(t => { if (t.data.length <= 4) return -1; const at = extra; extra += t.data.length + (t.data.length % 2); return at; });
  const pixelsAt = extra;
  tags.find(t => t.id === 273)!.data.writeUInt32LE(pixelsAt);
  const head = Buffer.alloc(pixelsAt);
  head.write('II', 0, 'latin1'); head.writeUInt16LE(42, 2); head.writeUInt32LE(8, 4);
  head.writeUInt16LE(tags.length, 8);
  tags.forEach((t, i) => {
    const p = 10 + i * 12;
    head.writeUInt16LE(t.id, p); head.writeUInt16LE(t.type, p + 2); head.writeUInt32LE(t.count, p + 4);
    if (offsets[i] < 0) t.data.copy(head, p + 8); else { head.writeUInt32LE(offsets[i], p + 8); t.data.copy(head, offsets[i]); }
  });
  return Buffer.concat([head, pixels]);
}


/**
 * sRGB -> press CMYK through the profile's own relative-colorimetric table (B2A1, 8-bit, Lab), with tetrahedral interpolation:
 * the same route Photoshop and LittleCMS take, so colours match the shop's files. Returns a function that fills CMYK for one pixel.
 */
export function cmykConverter(icc: Buffer) {
  const n = icc.readUInt32BE(128); let off = -1;
  for (let i = 0; i < n; i++) if (icc.toString('latin1', 132 + i * 12, 136 + i * 12) === 'B2A1') off = icc.readUInt32BE(136 + i * 12);
  if (off < 0 || icc.toString('latin1', off, off + 4) !== 'mft1' || icc[off + 8] !== 3 || icc[off + 9] !== 4 || icc.toString('latin1', 20, 24) !== 'Lab ') throw new UvTiffError('PROFILE', 'Unsupported CMYK profile');
  const g = icc[off + 10], inT = off + 48, clut = inT + 3 * 256, outT = clut + g * g * g * 4;
  const lin = new Float64Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; lin[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const out = new Uint8Array(4); let last = -1;
  const corner = new Float64Array(4);
  return (r: number, gr: number, b: number): Uint8Array => {
    const key = (r << 16) | (gr << 8) | b; if (key === last) return out; last = key;
    const R = lin[r], G = lin[gr], B = lin[b];
    const fx = f((0.4360747 * R + 0.3850649 * G + 0.1430804 * B) / 0.9642), fy = f(0.2225045 * R + 0.7168786 * G + 0.0606169 * B), fz = f((0.0139322 * R + 0.0971045 * G + 0.7141733 * B) / 0.8249);
    const lab = [(116 * fy - 16) * 2.55, 500 * (fx - fy) + 128, 200 * (fy - fz) + 128];
    const p = [0, 0, 0], d = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const v = Math.min(255, Math.max(0, lab[k])), lo = Math.floor(v), hi = Math.min(255, lo + 1), t = v - lo;
      const e = (icc[inT + k * 256 + lo] * (1 - t) + icc[inT + k * 256 + hi] * t) / 255 * (g - 1);     // input curve, then grid position
      p[k] = Math.min(g - 2, Math.floor(e)); d[k] = e - p[k];
    }
    const at = (i: number, j: number, k: number, ch: number) => icc[clut + (((p[0] + i) * g + (p[1] + j)) * g + (p[2] + k)) * 4 + ch];
    const [x, y, z] = d;
    for (let ch = 0; ch < 4; ch++) {
      const c000 = at(0, 0, 0, ch), c111 = at(1, 1, 1, ch); let v: number;
      if (x >= y) {
        if (y >= z) v = c000 + (at(1, 0, 0, ch) - c000) * x + (at(1, 1, 0, ch) - at(1, 0, 0, ch)) * y + (c111 - at(1, 1, 0, ch)) * z;
        else if (x >= z) v = c000 + (at(1, 0, 0, ch) - c000) * x + (c111 - at(1, 0, 1, ch)) * y + (at(1, 0, 1, ch) - at(1, 0, 0, ch)) * z;
        else v = c000 + (at(1, 0, 1, ch) - at(0, 0, 1, ch)) * x + (c111 - at(1, 0, 1, ch)) * y + (at(0, 0, 1, ch) - c000) * z;
      } else if (z >= y) v = c000 + (c111 - at(0, 1, 1, ch)) * x + (at(0, 1, 1, ch) - at(0, 0, 1, ch)) * y + (at(0, 0, 1, ch) - c000) * z;
      else if (z >= x) v = c000 + (c111 - at(0, 1, 1, ch)) * x + (at(0, 1, 0, ch) - c000) * y + (at(0, 1, 1, ch) - at(0, 1, 0, ch)) * z;
      else v = c000 + (at(1, 1, 0, ch) - at(0, 1, 0, ch)) * x + (at(0, 1, 0, ch) - c000) * y + (c111 - at(1, 1, 0, ch)) * z;
      corner[ch] = v;
      const lo = Math.floor(v), hi = Math.min(255, lo + 1), t = v - lo;
      out[ch] = Math.round(icc[outT + ch * 256 + lo] * (1 - t) + icc[outT + ch * 256 + hi] * t);   // output curve
    }
    return out;
  };
}

/** Bounding box of the pixels that carry artwork (alpha above a small threshold). */
function bounds(alpha: Uint8Array, w: number, h: number) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) { const row = y * w; for (let x = 0; x < w; x++) if (alpha[row + x] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  return x1 < 0 ? null : { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/**
 * `background: false` (default): only the artwork prints; transparent areas (or near-white paper in a JPG) get no ink.
 * `background: true`: the whole image prints as a rectangle, background included, on a full white underbase (transparent areas become white).
 */
export async function makeUvTiff(source: Buffer, o: { widthCm: number; heightCm: number; icc: Buffer; background?: boolean }): Promise<UvTiffResult> {
  const bg = !!o.background;
  if (!(o.widthCm > 0) || !(o.heightCm > 0)) throw new UvTiffError('BAD_SIZE', 'The ordered size is missing');
  const W = Math.round(o.widthCm / 2.54 * DPI), H = Math.round(o.heightCm / 2.54 * DPI);
  if (W < 1 || H < 1 || W * H > UV_MAX_PIXELS) throw new UvTiffError('TOO_LARGE', `This size (${o.widthCm} x ${o.heightCm} cm) is too large to prepare automatically`);
  const sharp = (await import('sharp')).default;               // loaded only here: a missing native library must never take the API down
  const opened = sharp(source, { limitInputPixels: 120_000_000, failOn: 'error' }).rotate();
  const meta = await opened.metadata();
  if (!meta.width || !meta.height) throw new UvTiffError('UNREADABLE', 'The image could not be read');
  const hadTransparency = !!meta.hasAlpha;
  // 1) sRGB pixels with an alpha channel. A file without transparency: near-white counts as paper (no ink).
  const src = await opened.toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const sw = src.info.width, sh = src.info.height, px = src.data;
  const a0 = new Uint8Array(sw * sh);
  for (let i = 0, j = 0; i < a0.length; i++, j += 4) a0[i] = bg ? 255 : hadTransparency ? px[j + 3] : (Math.min(px[j], px[j + 1], px[j + 2]) > 245 ? 0 : 255);
  const box = bounds(a0, sw, sh);
  if (!box) throw new UvTiffError('EMPTY', 'The image has no visible artwork');
  // 2) crop to the artwork, then fill the ordered size (centre crop of any difference in proportions)
  const scale = Math.max(W / box.width, H / box.height);
  const sourceDpi = Math.round(DPI / scale);
  const croppedMm = Math.round(Math.max(box.width * scale - W, box.height * scale - H) / DPI * 25.4 * 10) / 10;
  const fitted = await sharp(px, { raw: { width: sw, height: sh, channels: 4 } }).extract(box)
    .resize(W, H, { fit: 'cover', position: 'centre', kernel: 'lanczos3' }).raw().toBuffer();
  // 3) flatten on white and convert to the press profile
  const alpha = new Uint8Array(W * H), cmyk = Buffer.alloc(W * H * 4), toCmyk = cmykConverter(o.icc);
  for (let i = 0, s = 0, d = 0; i < alpha.length; i++, s += 4, d += 4) {
    const a = bg ? 255 : hadTransparency ? fitted[s + 3] : (Math.min(fitted[s], fitted[s + 1], fitted[s + 2]) > 245 ? 0 : 255);   // no transparency in the file: near-white is paper
    alpha[i] = a;
    const k = hadTransparency ? fitted[s + 3] / 255 : 1, inv = 255 * (1 - k);
    const c = toCmyk(Math.round(fitted[s] * k + inv), Math.round(fitted[s + 1] * k + inv), Math.round(fitted[s + 2] * k + inv));
    cmyk[d] = c[0]; cmyk[d + 1] = c[1]; cmyk[d + 2] = c[2]; cmyk[d + 3] = c[3];
  }
  // 4) ink coverage -> spot channels (Photoshop convention: 0 = full ink), white choked by one pixel
  const ink2 = new Uint8Array(W * H);
  for (let i = 0, c = 0; i < ink2.length; i++, c += 4) {
    const a = alpha[i];
    if (bg) ink2[i] = 255;
    else if (hadTransparency) { if (a > 5) ink2[i] = Math.max(Math.min(255, cmyk[c] + cmyk[c + 1] + cmyk[c + 2] + cmyk[c + 3]) * a / 255, a); }
    else { const sum = Math.min(255, cmyk[c] + cmyk[c + 1] + cmyk[c + 2] + cmyk[c + 3]); ink2[i] = sum < 16 ? 0 : sum; }
  }
  const ink1 = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; let m = ink2[i];
    if (x > 0 && ink2[i - 1] < m) m = ink2[i - 1]; if (x < W - 1 && ink2[i + 1] < m) m = ink2[i + 1];
    if (y > 0 && ink2[i - W] < m) m = ink2[i - W]; if (y < H - 1 && ink2[i + W] < m) m = ink2[i + W];
    ink1[i] = m;
  }
  // 5) interleave: CMYK premultiplied by alpha (how Photoshop stores transparency), alpha, spot 1, spot 2
  const pixels = Buffer.alloc(W * H * 7);
  for (let i = 0, c = 0, d = 0; i < alpha.length; i++, c += 4, d += 7) {
    const a = alpha[i], on = bg || !hadTransparency || a > 5;
    pixels[d] = on ? (cmyk[c] * a / 255) | 0 : 0; pixels[d + 1] = on ? (cmyk[c + 1] * a / 255) | 0 : 0; pixels[d + 2] = on ? (cmyk[c + 2] * a / 255) | 0 : 0; pixels[d + 3] = on ? (cmyk[c + 3] * a / 255) | 0 : 0;
    pixels[d + 4] = a; pixels[d + 5] = 255 - ink1[i]; pixels[d + 6] = 255 - ink2[i];
  }
  return { tiff: writeTiff(pixels, W, H, o.icc), widthPx: W, heightPx: H, widthCm: W / DPI * 2.54, heightCm: H / DPI * 2.54, sourceDpi, hadTransparency, croppedMm: Math.max(0, croppedMm) };
}
