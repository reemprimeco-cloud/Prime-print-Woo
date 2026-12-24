/** The cassette box's print file with the customer's name: the shop's drawing as it is, with only the English word replaced, on both sides, as outlines in the same ink. */
import { deflateSync, inflateSync } from 'node:zlib';
import { CASSETTE_PRINT_B64 } from '../data/cassetteDie.ts';
import { ARIMO_B64, NASKH_B64 } from '../data/nameFonts.ts';
import { CardError, n, pdf, str, stream } from './cardSheet.ts';
import { CASSETTE, cleanName, nameKind, nameSize } from './nameArt.ts';

type Cmd = { command: string; args: number[] };
type Font = { unitsPerEm: number; hasGlyphForCodePoint: (c: number) => boolean; layout: (s: string) => { advanceWidth: number; glyphs: { path: { commands: Cmd[] } }[]; positions: { xAdvance: number; xOffset: number; yOffset: number }[] } };
const fonts = new Map<string, Font>();
async function font(kind: 'ar' | 'en'): Promise<Font> {
  let f = fonts.get(kind);
  if (!f) { const lib = await import('fontkit') as unknown as { create?: (b: Buffer) => Font; default?: { create: (b: Buffer) => Font } }; f = (lib.create ?? lib.default!.create)(Buffer.from(kind === 'ar' ? NASKH_B64 : ARIMO_B64, 'base64')); fonts.set(kind, f); }
  return f;
}
/** The name as PDF path operators round x = 0 on the baseline, and its size and width in points. */
export async function nameOutline(name: string) {
  const s = cleanName(name), kind = nameKind(s); if (kind !== 'ar' && kind !== 'en') throw new CardError('This name cannot be printed: use Arabic or English letters only, up to 28');
  const f = await font(kind); for (const c of s) if (c !== ' ' && !f.hasGlyphForCodePoint(c.codePointAt(0)!)) throw new CardError(`The lettering has no "${c}"`);
  const run = f.layout(s), unit = run.advanceWidth / f.unitsPerEm, size = nameSize(kind, unit), k = size / f.unitsPerEm, out: string[] = [];
  let x = -run.advanceWidth / 2;
  run.glyphs.forEach((g, i) => {
    const p = run.positions[i], X = (v: number) => (x + p.xOffset + v) * k, Y = (v: number) => (p.yOffset + v) * k; let cx = 0, cy = 0;
    for (const { command, args: a } of g.path.commands) {
      if (command === 'moveTo') out.push(`${n(X(a[0]))} ${n(Y(a[1]))} m`);
      else if (command === 'lineTo') out.push(`${n(X(a[0]))} ${n(Y(a[1]))} l`);
      else if (command === 'quadraticCurveTo') out.push(`${n(X(cx + 2 / 3 * (a[0] - cx)))} ${n(Y(cy + 2 / 3 * (a[1] - cy)))} ${n(X(a[2] + 2 / 3 * (a[0] - a[2])))} ${n(Y(a[3] + 2 / 3 * (a[1] - a[3])))} ${n(X(a[2]))} ${n(Y(a[3]))} c`);
      else if (command === 'bezierCurveTo') out.push(`${n(X(a[0]))} ${n(Y(a[1]))} ${n(X(a[2]))} ${n(Y(a[3]))} ${n(X(a[4]))} ${n(Y(a[5]))} c`);
      else if (command === 'closePath') { out.push('h'); continue; }
      cx = a[a.length - 2]; cy = a[a.length - 1];
    }
    x += p.xAdvance;
  });
  return { ops: out.join('\n'), size, width: unit * size, kind };
}

/** The shop's drawing, unpacked. */
function drawing(): string {
  const raw = Buffer.from(CASSETTE_PRINT_B64, 'base64'), at = raw.indexOf('stream', raw.indexOf('/ASCII85Decode')), from = raw.indexOf('\n', at) + 1, to = raw.indexOf('endstream', from);
  const a85 = raw.subarray(from, to).toString('latin1').replace(/\s/g, '').replace(/~>.*$/, ''), out = Buffer.alloc(Math.ceil(a85.length / 5) * 4 + 8); let o = 0;
  for (let i = 0; i < a85.length;) {
    if (a85[i] === 'z') { out.writeUInt32BE(0, o); o += 4; i++; continue; }
    const g = a85.slice(i, i + 5); let v = 0; for (const c of g.padEnd(5, 'u')) v = v * 85 + c.charCodeAt(0) - 33;
    out.writeUInt32BE(v >>> 0, o); o += g.length - 1; i += 5;
  }
  return inflateSync(out.subarray(0, o)).toString('latin1');
}
const WORD = /q\n\.008715 0 0 \.009384 [\d.]+ 508\.7231 cm\n\.65 \.6 \.6 \.8 k\n[^\n]+\nf\nQ/g;   // "GARGEEAN" on side A and side B

/** Without a name: the shop's file, byte for byte. */
export async function makeNameSheet(name: string, title: string): Promise<Buffer> {
  if (!cleanName(name)) return Buffer.from(CASSETTE_PRINT_B64, 'base64');
  const { ops } = await nameOutline(name), body = drawing(); let hits = 0;
  const page = body.replace(WORD, () => { hits++; return ''; }) + CASSETTE.at.map(x => `\nq\n1 0 0 1 ${x} ${CASSETTE.baseline} cm\n.65 .6 .6 .8 k\n${ops}\nf\nQ`).join('');
  if (hits !== 2) throw new CardError('The design is not the expected one');
  return pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [4 0 R] /Count 1 >>', `<< /Title ${str(title)} /Creator (Prime Printing Co.) >>`,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${CASSETTE.w} ${CASSETTE.h}] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> >> >> /Contents 5 0 R >>`,
    stream('/Filter /FlateDecode', deflateSync(Buffer.from(page, 'latin1')))], 3);
}
