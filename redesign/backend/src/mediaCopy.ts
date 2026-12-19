import type { Pool } from 'pg';

/** Copies product photos from the old WordPress site into our own public storage bucket, a few at a time. */
export type PhotoStore = { url: string; serviceKey: string; bucket: string; fetchImpl?: typeof fetch };
const MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED_HOSTS = new Set(['primekw.net', 'www.primekw.net', 'i0.wp.com']);

const base = (s: PhotoStore) => s.url.replace(/\/$/, '');
export const publicUrl = (s: PhotoStore, key: string) => `${base(s)}/storage/v1/object/public/${s.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;

/** The file on the old site itself (not the CDN copy). Only the shop's own hosts are ever fetched. */
export function originalUrl(src: string): string | null {
  let u: URL; try { u = new URL(src); } catch { return null; }
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.has(u.hostname)) return null;
  const path = u.hostname === 'i0.wp.com' ? u.pathname.replace(/^\/primekw\.net/, '') : u.pathname;
  if (!path.startsWith('/wp-content/uploads/')) return null;
  return `https://primekw.net${path}`;
}
const pending = (s: PhotoStore) => `source_url IS NOT NULL AND source_url NOT LIKE '${base(s).replace(/'/g, '')}/%'`;

export async function photoStatus(pool: Pool, s: PhotoStore) {
  const r = (await pool.query<{ total: number; left: number }>(`SELECT count(*) FILTER (WHERE source_url IS NOT NULL)::int AS total, count(*) FILTER (WHERE ${pending(s)})::int AS left FROM media`)).rows[0];
  return { total: r.total, copied: r.total - r.left, remaining: r.left };
}

export async function copyPhotos(pool: Pool, s: PhotoStore, limit: number) {
  const f = s.fetchImpl ?? fetch;
  const auth: Record<string, string> = s.serviceKey.startsWith('sb_secret_') ? { apikey: s.serviceKey } : { authorization: `Bearer ${s.serviceKey}`, apikey: s.serviceKey };
  const rows = (await pool.query<{ id: number; storage_key: string; source_url: string }>(`SELECT id, storage_key, source_url FROM media WHERE ${pending(s)} ORDER BY id LIMIT $1`, [limit])).rows;
  const failed: { id: number; reason: string }[] = [];
  let copied = 0;
  await Promise.all(rows.map(async m => {   // in parallel: a serverless call has only seconds
    try {
      const from = originalUrl(m.source_url); if (!from) throw new Error('not a shop address');
      const got = await f(from, { redirect: 'error', signal: AbortSignal.timeout(20000) });
      if (!got.ok) throw new Error(`old site answered ${got.status}`);
      const type = (got.headers.get('content-type') ?? '').split(';')[0].trim();
      if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(type)) throw new Error(`not an image (${type || 'unknown'})`);
      const body = Buffer.from(await got.arrayBuffer());
      if (body.length > MAX_BYTES) throw new Error('file too large');
      const name = (m.storage_key.split('/').pop() ?? 'photo').replace(/[^A-Za-z0-9._-]/g, '_').slice(-80);
      const key = `p/${m.id}-${name}`;
      const up = await f(`${base(s)}/storage/v1/object/${s.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`, { method: 'POST', headers: { ...auth, 'content-type': type, 'x-upsert': 'true', 'cache-control': 'max-age=31536000' }, body });
      if (!up.ok) throw new Error(`storage refused the file (${up.status})`);
      await pool.query('UPDATE media SET source_url = $2, mime = $3, bytes = $4 WHERE id = $1', [m.id, publicUrl(s, key), type, body.length]);
      copied++;
    } catch (e) { failed.push({ id: m.id, reason: e instanceof Error ? e.message : 'failed' }); }
  }));
  const st = await photoStatus(pool, s);
  return { ...st, batchCopied: copied, failed };
}

/** Deletes a copied photo from our bucket when nothing uses it any more. Addresses that are not ours are ignored. Best effort. */
export async function removePhotoObject(s: PhotoStore, address: string): Promise<void> {
  const marker = `/storage/v1/object/public/${s.bucket}/`;
  const at = address.indexOf(marker);
  if (at < 0 || !address.startsWith(base(s))) return;
  const key = decodeURIComponent(address.slice(at + marker.length));
  if (!key || key.includes('..')) return;
  const auth: Record<string, string> = s.serviceKey.startsWith('sb_secret_') ? { apikey: s.serviceKey } : { authorization: `Bearer ${s.serviceKey}`, apikey: s.serviceKey };
  await (s.fetchImpl ?? fetch)(`${base(s)}/storage/v1/object/${s.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`, { method: 'DELETE', headers: auth }).catch(() => undefined);
}

/** Stores one new product photo (already checked) in the public bucket and returns its public address. */
export async function uploadPhoto(s: PhotoStore, key: string, type: string, body: Buffer): Promise<string> {
  const auth: Record<string, string> = s.serviceKey.startsWith('sb_secret_') ? { apikey: s.serviceKey } : { authorization: `Bearer ${s.serviceKey}`, apikey: s.serviceKey };
  const up = await (s.fetchImpl ?? fetch)(`${base(s)}/storage/v1/object/${s.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`, { method: 'POST', headers: { ...auth, 'content-type': type, 'x-upsert': 'true', 'cache-control': 'max-age=31536000' }, body: new Uint8Array(body) });
  if (!up.ok) throw new Error(`storage refused the photo (${up.status})`);
  return publicUrl(s, key);
}
/** What the bytes really are (never trust the name or the declared type). */
export function imageType(b: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.toString('latin1', 1, 4) === 'PNG' && b[0] === 0x89) return 'image/png';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
