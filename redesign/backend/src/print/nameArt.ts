/**
 * A customer's name printed in the shop's own design (the Gergean cassette box: under the word, in place of the English one). Shared by the product page
 * (what they see while typing), the price check and the print file. No Node code here.
 */
export type NameArt = { design: 'cassette'; field: string; pieces: number };
export const NAME_MAX = 28;
/** Points on the shop's sheet (1360.63 x 935.43). `at`: the middle of the line on side A and side B. The lettering matches the word above it, or the English it replaces. */
export const CASSETTE = { w: 1360.63, h: 935.4331, at: [332.1, 941.6], baseline: 509.2, maxW: 210, ar: 19, en: 18.5 } as const;
const AR = /^[\u0621-\u063A\u0640-\u0652\u0670-\u06D3 .\-]+$/, EN = /^[A-Za-z\u00C0-\u00FF0-9 .'’&\-]+$/;
export const cleanName = (s: string) => s.normalize('NFC').replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
/** `ar` or `en`, or why the name cannot be printed. */
export function nameKind(raw: string): 'ar' | 'en' | 'long' | 'letters' | 'empty' {
  const s = cleanName(raw); if (!s) return 'empty';
  if ([...s].length > NAME_MAX) return 'long';
  return AR.test(s) && /[\u0621-\u063A\u0641-\u064A\u0670-\u06D3]/.test(s) ? 'ar' : EN.test(s) && /[A-Za-z\u00C0-\u00FF]/.test(s) ? 'en' : 'letters';
}
/** The letter size for a name whose width at size 1 is `unit`: the design's own size, smaller only when it would not fit. */
export const nameSize = (kind: 'ar' | 'en', unit: number) => Math.min(CASSETTE[kind], CASSETTE.maxW / Math.max(.01, unit));
