/**
 * UV DTF print file. Turns a customer's PNG/JPG into the TIFF the UV printer's RIP wants, at the size they ordered:
 * CMYK (U.S. Web Coated SWOP v2), 8-bit, 300 DPI, uncompressed, transparent background (a flat background is removed), plus two spot channels:
 *   "1" = white underbase, choked 1 px;  "2" = full ink coverage.
 * Same result as the shop's Photoshop action (channel names, colours and transparency are written the way Photoshop saves them).
 * The artwork is cropped to its content and then fills the ordered width x height (centre crop if the proportions differ).
 */
export const DPI = 300;
export const UV_MARGIN_MM = 1;                     // empty film left around the design on every side, for the cut; outside the ordered size, never printed
export const UV_MAX_PIXELS = 25_500_000;        // 60 x 30 cm, the full width of the roll. Measured: about 6 s and 0.9 GB for the two files, 170 MB each (uncompressed like the shop's reference file)
export const UV_SOURCE_EXT = ['png', 'jpg', 'jpeg', 'pdf', 'ai'];   // PDF and PDF-compatible .ai: page 1 is rendered at print size first

export class UvTiffError extends Error { code: string; constructor(code: string, message: string) { super(message); this.code = code; } }
export type UvTiffResult = { tiff: Buffer; /** the file, margin included */ widthPx: number; heightPx: number; marginPx: number; /** the design itself, without the margin */ widthCm: number; heightCm: number; sourceDpi: number; hadTransparency: boolean; backgroundRemoved: boolean };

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
 * Finds a flat background in an image without transparency and returns an alpha mask that removes it, the way the shop does it in
 * Photoshop: the background colour is read from the image's edges (any colour, not only white), everything connected to the edges in
 * that colour goes, closed holes go when they are clearly the same colour (the inside of a "6", the space inside a heart), and design
 * elements that are only close to it (white letters, a white T-shirt, highlights) stay. Tiny leftover specks are dropped and the cut
 * edge gets a soft one-pixel ramp. Returns null when the edges are not one flat colour (a photo), so nothing is removed.
 * Distances are in press CMYK units (0-255 per ink), tuned on the shop's own Photoshop cut-outs.
 */
export function flatBackgroundMask(px: Uint8Array, w: number, h: number, toCmyk: (r: number, g: number, b: number) => Uint8Array): Uint8Array | null {
  const N = w * h, SEED = 12, GROW = 18, HOLE_SURE = 7, HOLE_MEAN = 9, RAMP_TO = 90;
  const cm = new Uint8Array(N * 4);
  for (let i = 0, j = 0; i < N; i++, j += 4) { const c = toCmyk(px[j], px[j + 1], px[j + 2]); cm[j] = c[0]; cm[j + 1] = c[1]; cm[j + 2] = c[2]; cm[j + 3] = c[3]; }
  // background colour: per-ink median of an edge band about 1% wide
  const bw = Math.max(2, Math.round(Math.min(w, h) / 100));
  const onBand = (x: number, y: number) => x < bw || y < bw || x >= w - bw || y >= h - bw;
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let bandN = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (onBand(x, y)) { const j = (y * w + x) * 4; for (let k = 0; k < 4; k++) hist[k][cm[j + k]]++; bandN++; }
  const bgc = hist.map(hh => { let acc = 0; for (let v = 0; v < 256; v++) { acc += hh[v]; if (acc * 2 >= bandN) return v; } return 255; });
  const d = new Float32Array(N);
  for (let i = 0, j = 0; i < N; i++, j += 4) { const a = cm[j] - bgc[0], b = cm[j + 1] - bgc[1], c = cm[j + 2] - bgc[2], e = cm[j + 3] - bgc[3]; d[i] = Math.sqrt(a * a + b * b + c * c + e * e); }
  let flat = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (onBand(x, y) && d[y * w + x] < SEED) flat++;
  if (flat < bandN * 0.8) return null;                                 // the edges are not one colour: a photo, keep everything
  const removed = new Uint8Array(N), seen = new Uint8Array(N), queue = new Int32Array(N);
  // 4-connected fill from queue[0..start): a pixel joins when it is not marked yet, `limit` > its distance and (`skip` unset or not skip)
  const flood = (start: number, mark: Uint8Array, limit: number, skip: Uint8Array | null) => {
    let head = 0, tail = start;
    const take = (n: number) => { if (!mark[n] && d[n] < limit && !(skip && skip[n])) { mark[n] = 1; queue[tail++] = n; } };
    while (head < tail) {
      const i = queue[head++], x = i % w;
      if (x > 0) take(i - 1);
      if (x < w - 1) take(i + 1);
      if (i >= w) take(i - w);
      if (i < N - w) take(i + w);
    }
    return tail;
  };
  // 1) everything in the background colour that touches the edges
  let q = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if ((x === 0 || y === 0 || x === w - 1 || y === h - 1) && d[i] < SEED && !removed[i]) { removed[i] = 1; queue[q++] = i; } }
  flood(q, removed, GROW, null);
  // 2) closed holes. An exact match of the background colour goes. One that is only close goes when it is closed by a thin line with
  //    background just beyond it (inside a "6", a heart); a near-match letter inside a solid shape (a banner) has none around it, so it stays.
  const ringR = Math.max(3, Math.round(Math.min(w, h) / 120));
  const ringDist = new Uint8Array(N), ringQ = new Int32Array(N);
  const seesBackground = (n: number) => {                               // the hole is queue[0..n)
    let head = 0, tail = 0, light = 0, ring = 0;
    for (let k = 0; k < n; k++) { const i = queue[k]; ringDist[i] = 1; ringQ[tail++] = i; }
    while (head < tail) {
      const i = ringQ[head++], dd = ringDist[i];
      if (dd > 3) { ring++; if (removed[i]) light++; }                // confirmed background only; skip the first two pixels (anti-aliased edge)
      if (dd > ringR) continue;
      const x = i % w;
      const step = (m: number) => { if (!ringDist[m]) { ringDist[m] = dd + 1; ringQ[tail++] = m; } };
      if (x > 0) step(i - 1); if (x < w - 1) step(i + 1); if (i >= w) step(i - w); if (i < N - w) step(i + w);
    }
    for (let k = 0; k < tail; k++) ringDist[ringQ[k]] = 0;
    return ring > 0 && light / ring >= 0.02;
  };
  const minHole = Math.max(30, Math.round((Math.min(w, h) / 100) ** 2));
  for (let pass = 0, changed = true; changed && pass < 3; pass++) {   // again, so a hole next to a just-removed hole is seen too
    changed = false; seen.fill(0);
    for (let i0 = 0; i0 < N; i0++) {
      if (removed[i0] || seen[i0] || d[i0] >= GROW) continue;
      seen[i0] = 1; queue[0] = i0;
      const n = flood(1, seen, GROW, removed);
      let sum = 0; for (let k = 0; k < n; k++) sum += d[queue[k]];
      const mean = sum / n;
      if (n >= minHole && (mean < HOLE_SURE || (mean < HOLE_MEAN && seesBackground(n)))) { for (let k = 0; k < n; k++) removed[queue[k]] = 1; changed = true; }
    }
  }
  // 3) tiny specks left floating in the removed area (JPEG noise)
  const speck = Math.max(4, Math.round((Math.min(w, h) / 400) ** 2));
  seen.fill(0);
  for (let i0 = 0; i0 < N; i0++) {
    if (removed[i0] || seen[i0]) continue;
    seen[i0] = 1; queue[0] = i0;
    const n = flood(1, seen, Infinity, removed);
    if (n <= speck) for (let k = 0; k < n; k++) removed[queue[k]] = 1;
  }
  // 4) alpha: removed = 0; a kept pixel touching the removed area fades by how close it still is to the background colour
  const alpha = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (removed[i]) continue;
    const x = i % w;
    const edge = (x > 0 && removed[i - 1]) || (x < w - 1 && removed[i + 1]) || (i >= w && removed[i - w]) || (i < N - w && removed[i + w]);
    alpha[i] = edge ? Math.round(Math.min(1, Math.max(0, (d[i] - GROW) / (RAMP_TO - GROW))) * 255) : 255;
  }
  return alpha;
}

/** Reads the picture, takes out its flat background unless it is kept, and finds the design in it. */
async function openArt(source: Buffer, icc: Buffer, bg: boolean) {
  const sharp = (await import('sharp')).default;               // loaded only here: a missing native library must never take the API down
  const opened = sharp(source, { limitInputPixels: 120_000_000, failOn: 'error' }).rotate();
  const meta = await opened.metadata();
  if (!meta.width || !meta.height) throw new UvTiffError('UNREADABLE', 'The image could not be read');
  const toCmyk = cmykConverter(icc);
  // 1) sRGB pixels with an alpha channel (very large sources are scaled down first: the print file is never above UV_MAX_PIXELS)
  let pipe = opened.toColourspace('srgb').ensureAlpha();
  if (meta.width * meta.height > 16_000_000) pipe = pipe.resize({ width: Math.floor(meta.width * Math.sqrt(16_000_000 / (meta.width * meta.height))), kernel: 'lanczos3' });
  const src = await pipe.raw().toBuffer({ resolveWithObject: true });
  const sw = src.info.width, sh = src.info.height, px = src.data;
  // an alpha channel counts only when something is see-through (a PDF page painted edge to edge has one, all opaque)
  let hadTransparency = false;
  if (meta.hasAlpha) for (let j = 3; j < px.length; j += 4) if (px[j] < 250) { hadTransparency = true; break; }
  // no transparency in the file: take out its flat background, like the shop does in Photoshop
  let backgroundRemoved = false;
  if (!bg && !hadTransparency) {
    const mask = flatBackgroundMask(px, sw, sh, toCmyk);
    if (mask) { for (let i = 0, j = 3; i < mask.length; i++, j += 4) px[j] = mask[i]; backgroundRemoved = true; }
  }
  const useAlpha = !bg && (hadTransparency || backgroundRemoved);       // otherwise the whole rectangle prints
  // a see-through file is trimmed to its artwork in both print files; a photo or a kept background is trimmed to nothing: all of it is the design
  const a0 = new Uint8Array(sw * sh);
  for (let i = 0, j = 0; i < a0.length; i++, j += 4) a0[i] = hadTransparency || backgroundRemoved ? px[j + 3] : 255;
  const box = bounds(a0, sw, sh);
  if (!box) throw new UvTiffError('EMPTY', 'The image has no visible artwork');
  return { sharp, px, sw, sh, box, useAlpha, hadTransparency, backgroundRemoved, toCmyk };
}

/** What will be printed, as a picture for a preview: the design cut out exactly as in the print file, at most `max` pixels on its longest side. */
export async function uvCutout(source: Buffer, o: { icc: Buffer; max?: number }) {
  const { sharp, px, sw, sh, box, hadTransparency, backgroundRemoved } = await openArt(source, o.icc, false), k = Math.min(1, (o.max ?? 900) / Math.max(box.width, box.height));
  const art = sharp(await sharp(px, { raw: { width: sw, height: sh, channels: 4 } }).extract(box).resize(Math.max(1, Math.round(box.width * k)), Math.max(1, Math.round(box.height * k)), { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer());
  return { image: art, w: box.width, h: box.height, clear: hadTransparency || backgroundRemoved };
}

/**
 * `background: false` (default): only the artwork prints; transparent areas get no ink. An image without transparency has its flat
 *   background removed (see flatBackgroundMask); when there is none to find, the whole image prints as with `background: true`.
 * `background: true`: the whole image prints as a rectangle, background included, on a full white underbase (transparent areas become white).
 */
export async function makeUvTiff(source: Buffer, o: { widthCm: number; heightCm: number; icc: Buffer; background?: boolean; /** a ready sheet of stickers: the whole page is the ordered size, empty edges included */ wholePage?: boolean }): Promise<UvTiffResult> {
  const bg = !!o.background;
  if (!(o.widthCm > 0) || !(o.heightCm > 0)) throw new UvTiffError('BAD_SIZE', 'The ordered size is missing');
  const maxW = Math.round(o.widthCm / 2.54 * DPI), maxH = Math.round(o.heightCm / 2.54 * DPI);
  if (maxW < 1 || maxH < 1 || maxW * maxH > UV_MAX_PIXELS) throw new UvTiffError('TOO_LARGE', `This size (${o.widthCm} x ${o.heightCm} cm) is too large to prepare automatically. The most is the area of 60 x 30 cm: make this one in Photoshop`);
  const { sharp, px, sw, sh, box: design, useAlpha, hadTransparency, backgroundRemoved, toCmyk } = await openArt(source, o.icc, bg);
  const box = o.wholePage ? { left: 0, top: 0, width: sw, height: sh } : design;
  // 2) the ordered size is the most the DESIGN may measure, and the file is cut to the design: a wide one takes the ordered width and only the
  //    height it needs, a tall one the ordered height and only the width it needs. Nothing is cut off, stretched or padded with empty space.
  const scale = Math.min(maxW / box.width, maxH / box.height);
  const W = Math.max(1, Math.min(maxW, Math.round(box.width * scale))), H = Math.max(1, Math.min(maxH, Math.round(box.height * scale)));
  const sourceDpi = Math.round(DPI / scale);
  const fitted = await sharp(px, { raw: { width: sw, height: sh, channels: 4 } }).extract(box).resize(W, H, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer();
  // 3) flatten on white and convert to the press profile, inside an empty margin (F = the whole file, margin included)
  const M = Math.round(UV_MARGIN_MM / 25.4 * DPI), FW = W + 2 * M, FH = H + 2 * M;
  const alpha = new Uint8Array(FW * FH), cmyk = Buffer.alloc(FW * FH * 4);
  for (let y = 0, s = 0; y < H; y++) for (let x = 0; x < W; x++, s += 4) {
    const i = (y + M) * FW + x + M, d = i * 4;
    const a = useAlpha ? fitted[s + 3] : 255;
    alpha[i] = a;
    const k = hadTransparency || useAlpha ? fitted[s + 3] / 255 : 1, inv = 255 * (1 - k);
    const c = toCmyk(Math.round(fitted[s] * k + inv), Math.round(fitted[s + 1] * k + inv), Math.round(fitted[s + 2] * k + inv));
    cmyk[d] = c[0]; cmyk[d + 1] = c[1]; cmyk[d + 2] = c[2]; cmyk[d + 3] = c[3];
  }
  // 4) ink coverage -> spot channels (Photoshop convention: 0 = full ink), white choked by one pixel
  const ink2 = new Uint8Array(FW * FH);
  for (let i = 0, c = 0; i < ink2.length; i++, c += 4) {
    const a = alpha[i];
    if (!useAlpha) ink2[i] = a;                                          // the whole rectangle, not the margin
    else if (a > 5) ink2[i] = Math.max(Math.min(255, cmyk[c] + cmyk[c + 1] + cmyk[c + 2] + cmyk[c + 3]) * a / 255, a);
  }
  const ink1 = new Uint8Array(FW * FH);
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
    const i = y * FW + x; let m = ink2[i];
    if (x > 0 && ink2[i - 1] < m) m = ink2[i - 1]; if (x < FW - 1 && ink2[i + 1] < m) m = ink2[i + 1];
    if (y > 0 && ink2[i - FW] < m) m = ink2[i - FW]; if (y < FH - 1 && ink2[i + FW] < m) m = ink2[i + FW];
    ink1[i] = m;
  }
  // 5) interleave: CMYK premultiplied by alpha (how Photoshop stores transparency), alpha, spot 1, spot 2
  const pixels = Buffer.alloc(FW * FH * 7);
  for (let i = 0, c = 0, d = 0; i < alpha.length; i++, c += 4, d += 7) {
    const a = alpha[i], on = a > 5;
    pixels[d] = on ? (cmyk[c] * a / 255) | 0 : 0; pixels[d + 1] = on ? (cmyk[c + 1] * a / 255) | 0 : 0; pixels[d + 2] = on ? (cmyk[c + 2] * a / 255) | 0 : 0; pixels[d + 3] = on ? (cmyk[c + 3] * a / 255) | 0 : 0;
    pixels[d + 4] = a; pixels[d + 5] = 255 - ink1[i]; pixels[d + 6] = 255 - ink2[i];
  }
  return { tiff: writeTiff(pixels, FW, FH, o.icc), widthPx: FW, heightPx: FH, marginPx: M, widthCm: W / DPI * 2.54, heightCm: H / DPI * 2.54, sourceDpi, hadTransparency, backgroundRemoved };
}
