import type { PhotoStore } from './mediaCopy.ts';

/**
 * Product photos at the size a screen needs. Originals are kept as uploaded (some are 15 MB); the first request for a size makes a
 * light copy, stores it next to the originals, and every later request gets that copy. Keys are never reused, so copies never go stale.
 */
export const PHOTO_SIZES = { '480': { w: 480, type: 'image/webp', ext: 'webp' }, '960': { w: 960, type: 'image/webp', ext: 'webp' }, share: { w: 1200, type: 'image/jpeg', ext: 'jpg' } } as const;
export type PhotoSize = keyof typeof PHOTO_SIZES;
export const isPhotoSize = (s: string): s is PhotoSize => Object.hasOwn(PHOTO_SIZES, s);
/** Folders the shop writes to; the small copies themselves live in r/ and are not a source. */
export const safePhotoKey = (k: string) => /^p\/[\w.()@+ -]{1,200}$/.test(k) && !k.includes('..');
const PUBLIC = '/storage/v1/object/public/product-images/';
/** The light address of a photo kept in our own storage; anything else is returned as it is. */
export const lightPhoto = (url: string, size: PhotoSize, site = '') => { const i = url.indexOf(PUBLIC); if (i < 0) return url; const key = url.slice(i + PUBLIC.length); return `${site}/photo/${size}/${key}`; };

export async function photoCopy(s: PhotoStore, key: string, size: PhotoSize): Promise<{ body: Buffer; type: string } | null> {
  const f = s.fetchImpl ?? fetch, base = s.url.replace(/\/$/, ''), z = PHOTO_SIZES[size], enc = (k: string) => k.split('/').map(encodeURIComponent).join('/');
  const copy = `r/${size}/${key}.${z.ext}`;
  const have = await f(`${base}${PUBLIC}${enc(copy)}`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (have?.ok) return { body: Buffer.from(await have.arrayBuffer()), type: z.type };
  const src = await f(`${base}${PUBLIC}${enc(key)}`, { signal: AbortSignal.timeout(25_000) });
  if (!src.ok) return null;
  const { default: sharp } = await import('sharp');
  const img = sharp(Buffer.from(await src.arrayBuffer()), { limitInputPixels: 200_000_000 }).rotate().resize({ width: z.w, height: z.w * 2, fit: 'inside', withoutEnlargement: true });
  const body = await (z.ext === 'jpg' ? img.flatten({ background: '#ffffff' }).jpeg({ quality: 80, mozjpeg: true }) : img.webp({ quality: 78 })).toBuffer();
  const auth: Record<string, string> = s.serviceKey.startsWith('sb_secret_') ? { apikey: s.serviceKey } : { authorization: `Bearer ${s.serviceKey}`, apikey: s.serviceKey };
  await f(`${base}/storage/v1/object/product-images/${enc(copy)}`, { method: 'POST', headers: { ...auth, 'content-type': z.type, 'x-upsert': 'true', 'cache-control': 'max-age=31536000' }, body: new Uint8Array(body), signal: AbortSignal.timeout(10_000) }).catch(() => null);   // not stored: it is simply made again next time
  return { body, type: z.type };
}
