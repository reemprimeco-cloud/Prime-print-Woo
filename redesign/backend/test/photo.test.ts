import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { isPhotoSize, lightPhoto, photoCopy, safePhotoKey } from '../src/photo.ts';

test('a big photo becomes a light copy, stored once and reused; nothing outside the photo folder is read', async () => {
  const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#224466' } }).png().toBuffer();
  const kept = new Map<string, Buffer>([['p/1-a.png', big]]); let reads = 0;
  const fetchImpl = (async (u: string, i?: { method?: string; body?: Uint8Array }) => {
    const key = decodeURIComponent(u.split('/product-images/')[1]!);
    if (i?.method === 'POST') { kept.set(key, Buffer.from(i.body!)); return new Response('{}'); }
    if (key === 'p/1-a.png') reads++;
    const b = kept.get(key); return b ? new Response(new Uint8Array(b)) : new Response('', { status: 404 });
  }) as never;
  const s = { url: 'https://x.supabase.co', serviceKey: 'k', bucket: 'product-images', fetchImpl };
  const a = (await photoCopy(s, 'p/1-a.png', '480'))!;
  assert.deepEqual([(await sharp(a.body).metadata()).width, (await sharp(a.body).metadata()).format, a.type], [480, 'webp', 'image/webp']);
  assert.ok(kept.has('r/480/p/1-a.png.webp'));
  await photoCopy(s, 'p/1-a.png', '480'); assert.equal(reads, 1);
  assert.equal((await sharp((await photoCopy(s, 'p/1-a.png', 'share'))!.body).metadata()).format, 'jpeg');
  assert.equal(await photoCopy(s, 'p/none.png', '960'), null);
  for (const bad of ['../secret', 'p/../x', 'r/480/p/a.webp', 'orders/1/a.pdf', 'p/']) assert.equal(safePhotoKey(bad), false, bad);
  assert.equal(safePhotoKey('p/103-WhatsApp-Image-2025-11-27-at-11.30.40-1.jpeg'), true);
  assert.equal(isPhotoSize('toString'), false);
  assert.equal(lightPhoto('https://x.supabase.co/storage/v1/object/public/product-images/p/1-a.png', 'share', 'https://primekw.net'), 'https://primekw.net/photo/share/p/1-a.png');
  assert.equal(lightPhoto('https://primekw.net/img/a.png', 'share'), 'https://primekw.net/img/a.png');
});
