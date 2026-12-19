/**
 * sRGB -> press CMYK through a profile's relative-colorimetric table (B2A1), 8-bit (mft1) or 16-bit (mft2), Lab connection space,
 * tetrahedral interpolation, with optional black point compensation. This is the route LittleCMS / Photoshop take.
 * `blackL` is the L* of the profile's darkest colour (what LittleCMS detects for the profile); it is only used with compensation.
 */
export function rgbToCmyk(icc: Buffer, opts: { blackL?: number } = {}) {
  const n = icc.readUInt32BE(128); let off = -1;
  for (let i = 0; i < n; i++) if (icc.toString('latin1', 132 + i * 12, 136 + i * 12) === 'B2A1') off = icc.readUInt32BE(136 + i * 12);
  const type = off < 0 ? '' : icc.toString('latin1', off, off + 4);
  if ((type !== 'mft1' && type !== 'mft2') || icc[off + 8] !== 3 || icc[off + 9] !== 4 || icc.toString('latin1', 20, 24) !== 'Lab ') throw new Error('Unsupported CMYK profile');
  const g = icc[off + 10], wide = type === 'mft2';
  const nIn = wide ? icc.readUInt16BE(off + 48) : 256, nOut = wide ? icc.readUInt16BE(off + 50) : 256, at0 = off + (wide ? 52 : 48), size = wide ? 2 : 1, max = wide ? 65535 : 255;
  const read = (p: number) => (wide ? icc.readUInt16BE(p) : icc[p]);
  // copy the three parts into typed arrays once (fast lookups)
  const inT = new Float64Array(3 * nIn); for (let i = 0; i < inT.length; i++) inT[i] = read(at0 + i * size) / max;
  const clutAt = at0 + 3 * nIn * size, cells = g * g * g * 4;
  const clut = new Float32Array(cells); for (let i = 0; i < cells; i++) clut[i] = read(clutAt + i * size) / max;
  const outAt = clutAt + cells * size;
  const outT = new Float64Array(4 * nOut); for (let i = 0; i < outT.length; i++) outT[i] = read(outAt + i * size) / max;

  const lin = new Float64Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; lin[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  // black point compensation: scale XYZ so the source black (0) lands on the profile's black
  const bL = opts.blackL ?? 0, bY = bL > 8 ? Math.pow((bL + 16) / 116, 3) : bL / (24389 / 27), k = opts.blackL == null ? 0 : bY;
  const curve = (tab: Float64Array, base: number, len: number, v: number) => { const x = Math.min(1, Math.max(0, v)) * (len - 1), lo = Math.floor(x), hi = Math.min(len - 1, lo + 1); return tab[base + lo] + (tab[base + hi] - tab[base + lo]) * (x - lo); };
  const out = new Uint8Array(4); let last = -1;
  const p = [0, 0, 0], d = [0, 0, 0], g2 = g * g;
  return (r: number, gr: number, b: number): Uint8Array => {
    const key = (r << 16) | (gr << 8) | b; if (key === last) return out; last = key;
    const R = lin[r], G = lin[gr], B = lin[b];
    let X = (0.4360747 * R + 0.3850649 * G + 0.1430804 * B) / 0.9642, Y = 0.2225045 * R + 0.7168786 * G + 0.0606169 * B, Z = (0.0139322 * R + 0.0971045 * G + 0.7141733 * B) / 0.8249;
    if (k) { X = X * (1 - k) + k; Y = Y * (1 - k) + k; Z = Z * (1 - k) + k; }
    const fx = f(X), fy = f(Y), fz = f(Z);
    const L = 116 * fy - 16, A = 500 * (fx - fy), Bb = 200 * (fy - fz);
    // Lab -> 0..1 in the encoding of the table (16-bit tables use the older ICC Lab encoding: L 100 = 0xFF00)
    const e0 = wide ? L / 100 * (65280 / 65535) : L / 100, e1 = wide ? (A + 128) * 256 / 65535 : (A + 128) / 255, e2 = wide ? (Bb + 128) * 256 / 65535 : (Bb + 128) / 255;
    const e = [curve(inT, 0, nIn, e0), curve(inT, nIn, nIn, e1), curve(inT, 2 * nIn, nIn, e2)];
    for (let i = 0; i < 3; i++) { const x = Math.min(1, Math.max(0, e[i])) * (g - 1); p[i] = Math.min(g - 2, Math.floor(x)); d[i] = x - p[i]; }
    const base = (p[0] * g2 + p[1] * g + p[2]) * 4, x = d[0], y = d[1], z = d[2];
    const X1 = g2 * 4, Y1 = g * 4, Z1 = 4;
    for (let ch = 0; ch < 4; ch++) {
      const c = base + ch, c000 = clut[c], c111 = clut[c + X1 + Y1 + Z1]; let v: number;
      if (x >= y) {
        if (y >= z) v = c000 + (clut[c + X1] - c000) * x + (clut[c + X1 + Y1] - clut[c + X1]) * y + (c111 - clut[c + X1 + Y1]) * z;
        else if (x >= z) v = c000 + (clut[c + X1] - c000) * x + (c111 - clut[c + X1 + Z1]) * y + (clut[c + X1 + Z1] - clut[c + X1]) * z;
        else v = c000 + (clut[c + X1 + Z1] - clut[c + Z1]) * x + (c111 - clut[c + X1 + Z1]) * y + (clut[c + Z1] - c000) * z;
      } else if (z >= y) v = c000 + (c111 - clut[c + Y1 + Z1]) * x + (clut[c + Y1 + Z1] - clut[c + Z1]) * y + (clut[c + Z1] - c000) * z;
      else if (z >= x) v = c000 + (c111 - clut[c + Y1 + Z1]) * x + (clut[c + Y1] - c000) * y + (clut[c + Y1 + Z1] - clut[c + Y1]) * z;
      else v = c000 + (clut[c + X1 + Y1] - clut[c + Y1]) * x + (clut[c + Y1] - c000) * y + (c111 - clut[c + X1 + Y1]) * z;
      out[ch] = Math.round(curve(outT, ch * nOut, nOut, v) * 255);
    }
    return out;
  };
}
