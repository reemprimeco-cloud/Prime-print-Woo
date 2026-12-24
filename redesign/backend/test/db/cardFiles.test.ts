// Tags and bookmarks: the design files on an order line become the print PDF, the cut files and the proof (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { createPool } from '../../src/db/pool.ts';
import { buildApp } from '../../src/http/app.ts';
import { localStore } from '../../src/storage.ts';
import { prepareCardFiles } from '../../src/cardPrep.ts';
import { makeCardSheet } from '../../src/print/cardSheet.ts';
import { COATED_ICC_B64 } from '../../src/data/coatedIcc.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const dir = mkdtempSync(join(tmpdir(), 'card-')), store = localStore(dir);
let app: ReturnType<typeof buildApp>;
const product = 9267;
const json = (method: string, body?: unknown) => ({ method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const perSheet = { single: { none: [2.5, 1.75, 1.225], lam: [2.535, 1.785, 1.26] }, double: { none: [2.581, 1.831, 1.306], lam: [2.651, 1.901, 1.376] } };
const card = { shape: 'tag', w: 51, h: 89, minQty: 50, upTo: [5, 15, 30], perSheet };
const make = (background?: (p: Promise<unknown>) => boolean) => buildApp({ pool: pool!, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { background, cookieSecure: true, allowedOrigins: [], codePepper: 'pepper-x', sessionDays: 30, rateLimit: false, trustProxy: false, digitalDir: dir, fileRetentionDays: 90 } });
before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  await pool.query("INSERT INTO products (id, slug_en, name_en, name_ar, kind, status, pricing_model, pricing_config) VALUES ($1, 'tag-test', 'Tag Test', 'تاق تجربة', 'variable', 'published', 'diecut_cards', $2) ON CONFLICT DO NOTHING", [product, JSON.stringify({ card })]);
  app = make();
});
after(async () => { if (pool) { await pool.query("UPDATE products SET status = 'draft' WHERE id = $1", [product]); await pool.end(); } });

const png = (color: string, w = 600, h = 1000) => sharp({ create: { width: w, height: h, channels: 3, background: color } }).composite([{ input: Buffer.from(`<svg width="${w}" height="${h}"><circle cx="${w / 2}" cy="${h / 2}" r="${w / 4}" fill="#10254a"/></svg>`) }]).png().toBuffer();
const send = async (body: Buffer, fileName: string) => {
  const p = await (await app.request('/uploads/prepare', json('POST', { fileName, size: body.length }))).json() as { key: string; token: string; upload: { url: string; headers: Record<string, string> } };
  assert.equal((await app.request(p.upload.url, { method: 'PUT', headers: p.upload.headers, body: new Uint8Array(body) })).status, 200);
  return { key: p.key, token: p.token, fileName };
};
const order = async (sides: 'single' | 'double', design?: unknown) => {
  const r = await app.request('/orders', json('POST', { contact: { email: 'tag@example.com', name: 'Tag', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: product, qty: 100, diecut: { w: 5.1, h: 8.9, shape: 'tag', sides, lamination: '' }, artwork: 'uploaded', ...(design ? { design } : {}) }], delivery: { method: 'pickup' } }));
  assert.equal(r.status, 201, await r.clone().text());
  const o = (await r.json() as { order: { number: string; accessToken: string; orderId: number } }).order;
  const item = Number((await pool!.query('SELECT id FROM order_items WHERE order_id = $1', [o.orderId])).rows[0].id);
  return { ...o, item, attach: async (f: object) => (await app.request(`/orders/${o.number}/items/${item}/files/attach?token=${o.accessToken}`, json('POST', f))).status };
};
type Row = { id: number; kind: string; original_name: string; storage_key: string; meta: Record<string, unknown> | null };
const files = async (item: number, kinds = ['print_pdf', 'cut_file', 'proof']) => (await pool!.query<Row>('SELECT id, kind, original_name, storage_key, meta FROM order_files WHERE order_item_id = $1 AND kind = ANY($2) ORDER BY id', [item, kinds])).rows;
const face = { x: 4, y: 10, w: 43, h: 71.667, bg: '#f6dfe3' };

test('the approved design of both sides becomes one print PDF, two cut files and a proof, named by order, line, product and quantity', { skip }, async () => {
  const o = await order('double', { front: face, back: { ...face, bg: '#224488', strip: '#ffffff' }, approved: true });
  assert.equal(await o.attach({ ...await send(await png('#f6dfe3'), 'front.png'), side: 'front' }), 200);
  assert.deepEqual([(await files(o.item)).length, ((await files(o.item, ['artwork']))[0].meta as { card: { reason: string } }).card.reason], [0, 'Waiting for the design of the back']);
  assert.equal(await o.attach({ ...await send(await png('#ffffff'), 'back.png'), side: 'back' }), 200);
  const f = await files(o.item), base = `${o.number}_${o.item}_tag_100`;
  assert.deepEqual(f.map(x => [x.kind, x.original_name]), [['print_pdf', `${base}.pdf`], ['cut_file', `${base}_CUT.eps`], ['cut_file', `${base}_CUT.dxf`], ['proof', `${base}_PROOF.png`]]);
  assert.deepEqual([f[0].meta!.approved, f[0].meta!.sheets, f[0].meta!.perSheet, f[0].meta!.sides, f[0].meta!.dpi, (f[0].meta!.sha256 as string[]).length], [true, 4, 25, 2, 354, 2]);
  assert.match((await store.read(f[0].storage_key, 1e9))!.toString('latin1'), /\/Count 2/);
  // the proof shows what was approved: the front's own colour, and the back's white background changed to blue
  const p = await sharp((await store.read(f[3].storage_key, 1e9))!).raw().toBuffer({ resolveWithObject: true }), W = Math.round((51 + 3) / 25.4 * 300);
  const at = (x: number, y: number) => [...p.data.subarray((y * p.info.width + x) * 3, (y * p.info.width + x) * 3 + 3)];
  assert.deepEqual([at(60 + 100, 60 + 400), at(60 + W + 60 + 100, 60 + 400), at(60 + W + 60 + Math.round(W / 2), 60 + 543)], [[246, 223, 227], [34, 68, 136], [16, 37, 74]]);
  assert.equal((await files(o.item, ['artwork']))[0].meta!.card, undefined);           // the "waiting" note is gone
  const again = await prepareCardFiles(pool!, store, o.item);                             // staff press "make again": replaced, not added
  assert.deepEqual([again.status, (await files(o.item)).length], ['made', 4]);
});

test('a file sent later is placed by us, inside the safe area on its own colour, and marked not approved', { skip }, async () => {
  const o = await order('single');
  assert.equal(await o.attach(await send(await png('#f6dfe3'), 'later.png')), 200);
  const f = await files(o.item);
  assert.deepEqual([f.length, f[0].meta!.approved, f[0].meta!.sides], [4, false, 1]);
  const p = await sharp((await store.read(f[3].storage_key, 1e9))!).raw().toBuffer({ resolveWithObject: true }), i = ((60 + 3) * p.info.width + 60 + 3) * 3;
  assert.deepEqual([...p.data.subarray(i, i + 3)], [246, 223, 227]);                      // the colour runs into the bleed
});

test('a two-page PDF gives both sides; a file we cannot read leaves a clear reason', { skip }, async () => {
  const doc = (await makeCardSheet({ spec: { w: 51, h: 89, shape: 'tag', bleed: 1.5, hole: null }, front: { image: await png('#ffffff'), ...face, background: '#ffffff' }, back: { image: await png('#ff0000'), ...face, background: '#ff0000' }, qty: 25, icc: Buffer.from(COATED_ICC_B64, 'base64'), name: 'x' })).printPdf;
  const o = await order('double');
  assert.equal(await o.attach(await send(doc, 'both.pdf')), 200);
  assert.deepEqual([(await files(o.item)).length, (await files(o.item))[0].meta!.sides, (await files(o.item))[0].meta!.dpi], [4, 2, null]);
  const bad = await order('single');
  assert.equal(await bad.attach(await send(Buffer.from('not a picture'), 'x.png')), 200);
  assert.deepEqual([(await files(bad.item)).length, ((await files(bad.item, ['artwork']))[0].meta as { card: { status: string; reason: string } }).card], [0, { status: 'failed', reason: 'The picture could not be opened' }]);
});

test('the preview of an uploaded PDF or TIFF: only with its own token', { skip }, async () => {
  const tif = await send(await sharp(await png('#ff0000', 300, 500)).tiff().toBuffer(), 'a.tif');
  const ok = await app.request('/uploads/card-preview', json('POST', { key: tif.key, token: tif.token }));
  const v = await ok.json() as { w: number; h: number; vector: boolean; pages: number; image: string };
  assert.deepEqual([ok.status, v.w, v.h, v.vector, v.pages, v.image.startsWith('data:image/webp;base64,')], [200, 300, 500, false, 1, true]);
  assert.equal((await app.request('/uploads/card-preview', json('POST', { key: tif.key, token: 'x'.repeat(43) }))).status, 403);
  assert.equal((await app.request('/uploads/card-preview', json('POST', { key: 'orders/1/1/a.pdf', token: tif.token }))).status, 403);
  const eps = await send(Buffer.from('%!PS'), 'a.eps');
  assert.equal((await app.request('/uploads/card-preview', json('POST', { key: eps.key, token: eps.token }))).status, 409);
});

test('an order without an approved design is refused when the placement is malformed', { skip }, async () => {
  const r = await app.request('/orders', json('POST', { contact: { email: 'tag@example.com', name: 'Tag', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: product, qty: 100, diecut: { w: 5.1, h: 8.9, shape: 'tag', sides: 'single', lamination: '' }, design: { front: { ...face, bg: 'red;}' }, approved: true } }], delivery: { method: 'pickup' } }));
  assert.equal(r.status, 400);
});

test('a bookmark with the optional hole: accepted at the same price, written on the order, and cut', { skip }, async () => {
  await pool!.query("INSERT INTO products (id, slug_en, name_en, name_ar, kind, status, pricing_model, pricing_config) VALUES (9268, 'mark-test', 'Mark Test', 'بوك مارك تجربة', 'variable', 'published', 'diecut_cards', $1) ON CONFLICT DO NOTHING", [JSON.stringify({ card: { ...card, shape: 'bookmark', w: 50, h: 150 } })]);
  const buy = async (hole?: boolean) => {
    const r = await app.request('/orders', json('POST', { contact: { email: 'mark@example.com', name: 'Mark', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 9268, qty: 50, diecut: { w: 5, h: 15, shape: 'bookmark', sides: 'single', lamination: '', ...(hole ? { hole } : {}) }, artwork: 'uploaded' }], delivery: { method: 'pickup' } }));
    const o = (await r.json() as { order: { number: string; accessToken: string; orderId: number; total: number } }).order, it = (await pool!.query('SELECT id, spec FROM order_items WHERE order_id = $1', [o.orderId])).rows[0];
    const f = await send(await png('#f6dfe3', 600, 1800), 'm.png');
    assert.equal((await app.request(`/orders/${o.number}/items/${it.id}/files/attach?token=${o.accessToken}`, json('POST', f))).status, 200);
    const eps = (await files(it.id, ['cut_file'])).find(x => x.original_name.endsWith('.eps'))!;
    return [Number(o.total), (it.spec as { group: { en: string }; value: { ar: string } }[]).find(x => x.group.en === 'Hole')!.value.ar, ((await store.read(eps.storage_key, 1e8))!.toString('latin1').match(/^closepath$/gm) ?? []).length - 4];
  };
  const [a, b] = [await buy(), await buy(true)];
  assert.deepEqual([a.slice(1), b.slice(1), a[0] === b[0]], [['بدون ثقب', 16], ['مع ثقب', 32], true]);
  await pool!.query("UPDATE products SET status = 'draft' WHERE id = 9268");
});

test('a die-cut card in any shape and size: the approved custom line is what gets cut; without approval it follows the drawing, or says it needs a hand', { skip }, async () => {
  await pool!.query("INSERT INTO products (id, slug_en, name_en, name_ar, kind, status, pricing_model, pricing_config) VALUES (9269, 'shape-test', 'Shape Test', 'شكل تجربة', 'variable', 'published', 'diecut_cards', '{}') ON CONFLICT DO NOTHING");
  const run = async (shape: string, file: Buffer, design?: object) => {
    const r = await app.request('/orders', json('POST', { contact: { email: 'shape@example.com', name: 'Shape', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 9269, qty: 50, diecut: { w: 6, h: 6, shape, sides: 'single', lamination: '' }, artwork: 'uploaded', ...(design ? { design } : {}) }], delivery: { method: 'pickup' } }));
    const o = (await r.json() as { order: { number: string; accessToken: string; orderId: number } }).order, item = Number((await pool!.query('SELECT id FROM order_items WHERE order_id = $1', [o.orderId])).rows[0].id);
    assert.equal((await app.request(`/orders/${o.number}/items/${item}/files/attach?token=${o.accessToken}`, json('POST', { ...await send(file, 'a.png'), ...(design ? { side: 'front' } : {}) }))).status, 200);
    const f = await files(item), eps = f.find(x => x.original_name.endsWith('.eps'));
    return { f, eps: eps ? (await store.read(eps.storage_key, 1e8))!.toString('latin1') : '', note: ((await files(item, ['artwork']))[0].meta as { card?: { reason: string } } | null)?.card?.reason };
  };
  const flower = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><circle cx="300" cy="300" r="200" fill="red"/></svg>')).png().toBuffer();
  const cut = [[30, 1], [50, 10], [59, 30], [50, 50], [30, 59], [10, 50], [1, 30], [10, 10]];
  const a = await run('custom', flower, { front: { x: 0, y: 0, w: 60, h: 60, bg: '#ffffff' }, cut, approved: true });
  assert.deepEqual([a.f.length, a.f[0].meta!.approved, (a.eps.match(/lineto/g) ?? []).length], [4, true, 28 * 7 + 4 * 5]);      // 28 on the sheet, eight points each, and the L marks
  assert.match(a.f[0].original_name, /_custom_50\.pdf$/);
  const b = await run('custom', flower); assert.deepEqual([b.f.length, b.f[0].meta!.approved], [4, false]); assert.ok((b.eps.match(/lineto/g) ?? []).length > 28 * 20);
  const busy = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#000' } }).composite([{ input: Buffer.from('<svg width="200" height="200"><rect width="100" height="200" fill="#fff"/><rect x="100" width="100" height="100" fill="#0a0"/></svg>') }]).png().toBuffer();
  const c = await run('custom', busy); assert.equal(c.f.length, 0); assert.match(c.note!, /by hand/);
  for (const shape of ['circle', 'star', 'heart', 'hexagon', 'triangle', 'square']) assert.equal((await run(shape, flower)).f.length, 4, shape);
  await pool!.query("UPDATE products SET status = 'draft' WHERE id = 9269");
});

test('a printed cup: a cut-out UV TIFF for each side at the approved size, and the cup as the proof', { skip }, async () => {
  await pool!.query("INSERT INTO products (id, slug_en, name_en, name_ar, kind, status, allow_artwork, pricing_config) VALUES (9270, 'cup-test', 'Cup Test', 'فنجان تجربة', 'simple', 'published', true, '{\"cup\":{\"pieces\":12}}') ON CONFLICT DO NOTHING");
  await pool!.query('INSERT INTO price_tiers VALUES (9270, 1, 9) ON CONFLICT DO NOTHING');
  const art = (w: number, h: number, bg = '#ffffff') => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w + 100}" height="${h + 100}"><rect width="100%" height="100%" fill="${bg}"/><rect x="50" y="50" width="${w}" height="${h}" fill="#1f2d7a"/></svg>`)).jpeg({ quality: 95 }).toBuffer();
  const buy = async (cup: object | undefined, list: { file: Buffer; side?: string; design?: number }[]) => {
    const r = await app.request('/orders', json('POST', { contact: { email: 'cup@example.com', name: 'Cup', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 9270, qty: 2, artwork: 'uploaded', ...(cup ? { cup } : {}) }], delivery: { method: 'pickup' } }));
    assert.equal(r.status, 201, await r.clone().text());
    const o = (await r.json() as { order: { number: string; accessToken: string; orderId: number } }).order, it = (await pool!.query('SELECT id, spec, line_total FROM order_items WHERE order_id = $1', [o.orderId])).rows[0];
    for (const f of list) assert.equal((await app.request(`/orders/${o.number}/items/${it.id}/files/attach?token=${o.accessToken}`, json('POST', { ...await send(f.file, 'c.jpg'), ...(f.side ? { side: f.side } : {}), ...(f.design ? { design: f.design } : {}) }))).status, 200);
    return { f: await files(it.id, ['uv_tiff', 'proof']), spec: (it.spec as { value: { en: string } }[]).map(x => x.value.en), total: Number(it.line_total), note: ((await files(it.id, ['artwork']))[0].meta as { card?: { reason: string } } | null)?.card?.reason };
  };
  const a = await buy({ outside: { w: 3, h: 3, x: 0, y: 0 }, inside: { w: 2.8, h: 0.56, x: 0, y: 0 }, approved: true }, [{ file: await art(600, 600), side: 'front' }, { file: await art(1000, 200), side: 'back' }]);
  assert.deepEqual(a.f.map(x => [x.kind, x.meta!.face, x.meta!.widthCm, x.meta!.copies, x.meta!.backgroundRemoved]), [['uv_tiff', 'outside', 3, 24, true], ['uv_tiff', 'inside', 2.8, 24, true], ['proof', undefined, undefined, 24, undefined]]);
  assert.match(a.f[0].original_name, /_cup_outside_3\.0x3\.0cm_x24_UV_Transparent\.tif$/); assert.deepEqual([a.spec, a.total], [['3 × 3 cm', '2.8 × 0.56 cm'], 18]);
  const tif = (await store.read(a.f[0].storage_key, 1e8))!; assert.ok(tif.includes(Buffer.from('U.S. Web Coated (SWOP) v2')));
  const p = await sharp((await store.read(a.f[2].storage_key, 1e8))!).raw().toBuffer({ resolveWithObject: true }), at = (x: number, y: number) => [...p.data.subarray((y * p.info.width + x) * p.info.channels, (y * p.info.width + x) * p.info.channels + 3)];
  assert.ok(at(710, 650)[2] > at(710, 650)[0] + 40 && at(710, 186)[2] > at(710, 186)[0] + 40, 'both stickers are on the cup'); assert.ok(Math.abs(at(300, 700)[2] - at(300, 700)[0]) < 12, 'the cup beside them stays white');
  const only = await buy({ inside: { w: 2, h: 0.4, x: 0.2, y: 0 }, approved: true }, [{ file: await art(1000, 200), side: 'back' }]); assert.deepEqual(only.f.map(x => x.meta!.face), ['inside', undefined]);
  const same = await buy({ outside: { w: 2, h: 2, x: 0, y: 0 }, inside: { w: 0.7, h: 0.7, x: 0, y: 0, same: true }, approved: true }, [{ file: await art(600, 600), side: 'front' }]); assert.equal(same.f.length, 3);
  const spun = await buy({ outside: { w: 0.6, h: 3, x: 0, y: 0, rot: 90 }, approved: true }, [{ file: await art(1000, 200), side: 'front' }]);   // turned: the wide bar is printed standing up, still without its background
  assert.deepEqual([spun.f[0].meta!.widthCm, Math.round(Number(spun.f[0].meta!.heightCm) * 10) / 10, spun.f.length], [0.6, 3, 2]);
  const later = await buy(undefined, [{ file: await art(600, 600) }]); assert.deepEqual(later.f.map(x => [x.kind, x.meta!.approved]), [['uv_tiff', undefined], ['proof', false]]);
  const busy = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="300" height="600" fill="#0a0"/><rect x="300" width="300" height="600" fill="#a00"/><rect y="400" width="600" height="200" fill="#00f"/></svg>')).png().toBuffer();
  const no = await buy(undefined, [{ file: busy }]); assert.equal(no.f.length, 0); assert.match(no.note!, /clear background/);
  // three designs in two sets (24 cups): each has its own file, number of cups and proof, at the same price; the numbers always add up to the cups ordered
  const out = (w: number) => ({ outside: { w, h: w, x: 0, y: 0 } }), sq = await art(600, 600);
  const multi = await buy({ ...out(3), approved: true, count: 12, more: [{ ...out(2), count: 8 }, { ...out(2.5), inside: { w: 2, h: 0.4, x: 0, y: 0 }, count: 4 }] }, [{ file: sq, side: 'front' }, { file: sq, side: 'front', design: 2 }, { file: sq, side: 'front', design: 3 }, { file: await art(1000, 200), side: 'back', design: 3 }]);
  assert.deepEqual(multi.f.map(x => [x.kind, x.meta!.design, x.meta!.face, x.meta!.widthCm, x.meta!.copies]), [['uv_tiff', 1, 'outside', 3, 12], ['proof', 1, undefined, undefined, 12], ['uv_tiff', 2, 'outside', 2, 8], ['proof', 2, undefined, undefined, 8], ['uv_tiff', 3, 'outside', 2.5, 4], ['uv_tiff', 3, 'inside', 2, 4], ['proof', 3, undefined, undefined, 4]]);
  assert.match(multi.f[2].original_name, /_cup_D2_outside_2\.0x2\.0cm_x8_UV_Transparent\.tif$/); assert.equal(multi.total, 18);
  assert.deepEqual(multi.spec, ['12 cups, outside 3 × 3 cm', '8 cups, outside 2 × 2 cm', '4 cups, outside 2.5 × 2.5 cm, inside 2 × 0.4 cm']);
  const wait = await buy({ ...out(3), approved: true, count: 12, more: [{ ...out(2), count: 12 }] }, [{ file: sq, side: 'front' }]); assert.equal(wait.f.length, 0); assert.match(wait.note!, /Waiting/);
  await pool!.query("UPDATE products SET status = 'draft' WHERE id = 9270");
});

test('a door stand: the print PDF on the shop\'s sheet, a DXF with only the cut line and the four dots, along the approved shape or the file\'s own', { skip }, async () => {
  await pool!.query("INSERT INTO products (id, slug_en, name_en, name_ar, kind, status, pricing_config) VALUES (9379, 'stand-test', 'Stand Test', 'ستاند تجربة', 'variable', 'published', '{\"stand\":{\"option\":\"design\",\"upload\":\"mine\"}}') ON CONFLICT DO NOTHING");
  await pool!.query('INSERT INTO price_tiers VALUES (9379, 1, 20) ON CONFLICT DO NOTHING');
  const g = (await pool!.query("INSERT INTO option_groups (id, product_id, key, label_en, label_ar, position) VALUES (99379, 9379, 'design', 'Design', 'التصميم', 0) RETURNING id")).rows[0].id;
  await pool!.query("INSERT INTO option_values (id, group_id, key, label_en, label_ar, position, is_default) VALUES (99379, $1, 'blue', 'Blue', 'أزرق', 0, true), (99380, $1, 'mine', 'Mine', 'تصميمي', 1, false)", [g]);
  const buy = async (design: string, stand?: object, file?: Buffer, side?: string) => {
    const r = await app.request('/orders', json('POST', { contact: { email: 'st@example.com', name: 'St', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 9379, qty: 1, options: { design }, artwork: file ? 'uploaded' : 'later', ...(stand ? { stand } : {}) }], delivery: { method: 'pickup' } }));
    assert.equal(r.status, 201, await r.clone().text()); const o = (await r.json() as { order: { number: string; accessToken: string; items: { id: number }[] } }).order, item = o.items[0].id;
    if (file) assert.equal((await app.request(`/orders/${o.number}/items/${item}/files/attach?token=${o.accessToken}`, json('POST', { ...await send(file, 's.png'), ...(side ? { side } : {}) }))).status, 200);
    const v = (await (await app.request(`/orders/${o.number}?token=${o.accessToken}`)).json() as { order: { items: { takesFile: boolean; spec: { value: { en: string } }[] }[] } }).order.items[0];
    return { f: await files(item), v };
  };
  const disc = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><circle cx="400" cy="400" r="380" fill="#b3202a"/></svg>')).png().toBuffer();
  const auto = await buy('mine', undefined, disc);   // sent without the product page: cut along its own shape
  assert.deepEqual(auto.f.map(x => [x.kind, x.meta!.approved]), [['print_pdf', false], ['cut_file', false], ['proof', false]]);
  assert.ok(Math.abs(Number(auto.f[0].meta!.widthCm) - 90) < 0.3 && Math.abs(Number(auto.f[0].meta!.heightCm) - 90) < 0.3);
  const cut: [number, number][] = [[150, 763.8], [750, 763.8], [750, 1363.8], [150, 1363.8]], made = await buy('mine', { x: 150, y: 763.8, w: 600, h: 600, rot: 90, cut, approved: true }, disc, 'front');
  assert.deepEqual([made.f[0].meta!.approved, made.f[0].meta!.widthCm, made.v.spec.map(s => s.value.en)], [true, 60, ['Mine', '60 × 60 cm', 'Around the design']]);
  const dxf = (await store.read(made.f[1].storage_key, 1e7))!.toString('latin1').split('\r\n'), kinds = (k: string) => dxf.filter(x => x === k).length;
  assert.match(made.f[1].original_name, /_CUT\.dxf$/); assert.deepEqual(['POLYLINE', 'VERTEX', 'CIRCLE', 'LINE', 'TEXT', 'INSERT'].map(kinds), [1, 4, 4, 0, 0, 0]);
  const at = dxf.indexOf('VERTEX'); assert.deepEqual(dxf.slice(at + 1, at + 7), ['8', 'CUT', '10', '299.5', '20', '657.6']);   // 150 mm into the space of the shop's file, measured from the bottom left corner
  const c = dxf.indexOf('CIRCLE'); assert.deepEqual(dxf.slice(c + 5, c + 11), ['10', '110', '20', '1460', '40', '10']);
  const pdf = (await store.read(made.f[0].storage_key, 1e8))!.toString('latin1'); assert.match(pdf, /MediaBox \[0 0 3398\.74 4251\.969\]/); assert.match(pdf, /DeviceCMYK/);
  const ready = await buy('blue'); assert.deepEqual([ready.v.takesFile, ready.f.length], [false, 0]);   // one of our designs: no file is asked for
  const far = await app.request('/orders', json('POST', { contact: { email: 'st@example.com', name: 'St', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 9379, qty: 1, options: { design: 'mine' }, artwork: 'uploaded', stand: { x: 0, y: 0, w: 10, h: 10, rot: 0, cut: [[0, 0], [5000, 0], [0, 10]], approved: true } }], delivery: { method: 'pickup' } })); assert.equal(far.status, 400);
  await pool!.query("UPDATE products SET status = 'draft' WHERE id = 9379");
});

test('on the live server the customer is answered first: the print files are made after, once, when the last file is in', { skip }, async () => {
  const jobs: Promise<unknown>[] = [], usual = app; app = make(p => { jobs.push(p); return true; });
  try {
    const o = await order('double', { front: face, back: face, approved: true });
    assert.equal(await o.attach({ ...await send(await png('#f6dfe3'), 'f.png'), side: 'front' }), 200);
    assert.equal(await o.attach({ ...await send(await png('#dfe8f6'), 'b.png'), side: 'back' }), 200);
    assert.deepEqual([(await files(o.item)).length, jobs.length], [0, 2]);
    await Promise.all(jobs);
    assert.deepEqual((await files(o.item)).map(f => f.kind).sort(), ['cut_file', 'cut_file', 'print_pdf', 'proof']);
  } finally { app = usual; }
});

test('paper cups: a CMYK print PDF, one cut EPS and no DXF, at the approved place; a file sent later is placed like the example', { skip }, async () => {
  await pool!.query("INSERT INTO products (id, slug_en, name_en, name_ar, kind, status, allow_artwork, pricing_config) VALUES (9271, 'paper-cup-test', 'Paper Cup Test', 'كوب ورقي تجربة', 'simple', 'published', true, '{\"wrap\":{\"size\":\"4oz\",\"pieces\":50}}') ON CONFLICT DO NOTHING");
  await pool!.query('INSERT INTO price_tiers VALUES (9271, 1, 12) ON CONFLICT DO NOTHING');
  const logo = await sharp({ create: { width: 700, height: 700, channels: 3, background: '#ffffff' } }).composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="700" height="700"><rect x="100" y="100" width="500" height="500" fill="#0a4a2a"/></svg>') }]).png().toBuffer();
  const buy = async (design?: object) => {
    const r = await app.request('/orders', json('POST', { contact: { email: 'pcup@example.com', name: 'Cup', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 9271, qty: 2, artwork: 'uploaded', ...(design ? { design } : {}) }], delivery: { method: 'pickup' } }));
    assert.equal(r.status, 201, await r.clone().text());
    const o = (await r.json() as { order: { number: string; accessToken: string; orderId: number } }).order, it = (await pool!.query('SELECT id, line_total FROM order_items WHERE order_id = $1', [o.orderId])).rows[0];
    assert.equal((await app.request(`/orders/${o.number}/items/${it.id}/files/attach?token=${o.accessToken}`, json('POST', { ...await send(logo, 'logo.png'), ...(design ? { side: 'front' } : {}) }))).status, 200);
    return { f: await files(it.id), total: Number(it.line_total) };
  };
  const a = await buy({ front: { x: 70, y: 8, w: 40, h: 40, bg: '#e5dcd3', strip: '#ffffff' }, approved: true });
  assert.deepEqual(a.f.map(x => [x.kind, x.original_name.split('.').pop()]), [['print_pdf', 'pdf'], ['cut_file', 'eps'], ['proof', 'png']]); assert.equal(a.total, 24);
  assert.deepEqual([a.f[0].meta!.sheets, a.f[0].meta!.perSheet, a.f[0].meta!.approved], [8, 14, true]);
  assert.ok((await store.read(a.f[0].storage_key, 1e8))!.includes(Buffer.from('/DeviceCMYK'))); assert.ok((await store.read(a.f[1].storage_key, 1e8))!.toString('latin1').startsWith('%!PS-Adobe-3.0 EPSF-3.0'));
  const later = await buy(); assert.deepEqual([later.f.length, later.f[0].meta!.approved], [3, false]);
  await pool!.query("UPDATE products SET status = 'draft' WHERE id = 9271");
});

test('the square box: one sheet a box, the print PDF, the cut EPS and the shop’s DXF, from the front, the sides and the back', { skip }, async () => {
  await pool!.query("INSERT INTO products (id, slug_en, name_en, name_ar, kind, status, pricing_config) VALUES (9272, 'square-box-test', 'Box Test', 'علبة تجربة', 'variable', 'published', '{\"box\":\"bukhour\"}') ON CONFLICT DO NOTHING");
  await pool!.query('INSERT INTO price_tiers VALUES (9272, 50, 32.5), (9272, 100, 60) ON CONFLICT DO NOTHING');
  const pic = (c: string, w = 900, h = 600) => sharp({ create: { width: w, height: h, channels: 3, background: c } }).png().toBuffer(), plan = { x: 21, y: 32, w: 64, h: 42.667, bg: '#ebe0d4' };
  const buy = async (design: object | undefined, sides: string[]) => {
    const r = await app.request('/orders', json('POST', { contact: { email: 'box@example.com', name: 'Box', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 9272, qty: 100, artwork: 'uploaded', ...(design ? { design } : {}) }], delivery: { method: 'pickup' } }));
    assert.equal(r.status, 201, await r.clone().text()); const o = (await r.json() as { order: { number: string; accessToken: string; orderId: number } }).order, it = (await pool!.query('SELECT id, line_total FROM order_items WHERE order_id = $1', [o.orderId])).rows[0];
    for (const s of sides) assert.equal((await app.request(`/orders/${o.number}/items/${it.id}/files/attach?token=${o.accessToken}`, json('POST', { ...await send(await pic('#8a1f2d'), 'b.png'), ...(s ? { side: s } : {}) }))).status, 200);
    return { f: await files(it.id), total: Number(it.line_total) };
  };
  const a = await buy({ front: plan, back: plan, sides: { ...plan, x: 40, y: 10, w: 18, h: 12, tile: true }, tray: '#c1b7ab', turn: 0, approved: true }, ['front', 'back', 'sides']);
  assert.deepEqual(a.f.map(x => [x.kind, x.original_name.split('.').pop()]), [['print_pdf', 'pdf'], ['cut_file', 'eps'], ['cut_file', 'dxf'], ['proof', 'png']]); assert.equal(a.total, 60);
  assert.deepEqual([a.f[0].meta!.sheets, a.f[0].meta!.perSheet, a.f[0].meta!.approved], [100, 1, true]);
  const one = await buy({ front: { ...plan, crop: [0, 0, 1, 0.6] }, back: { ...plan, crop: [0, 0.6, 1, 0.4], same: true }, base: { x: 0, y: 0, w: 300, h: 200, bg: '#ebe0d4', same: true }, approved: true }, ['front']); assert.deepEqual([one.f.length, one.f[0].meta!.approved], [4, true]);   // one file for every face
  const strip = await buy({ front: { x: 0, y: 0, w: 300, h: 120, bg: '#ebe0d4', flat: true }, approved: true }, ['front']); assert.equal(strip.f.length, 4);
  const later = await buy(undefined, ['']); assert.deepEqual([later.f.length, later.f[0].meta!.approved], [4, false]);
  await pool!.query("UPDATE products SET pricing_config = '{\"box\":\"bukhour-rect\"}' WHERE id = 9272");   // the long box: its own sheet, and the EPS only
  const long = await buy({ front: plan, approved: true, tray: '#c1b7ab', turn: 1 }, ['front']); assert.deepEqual([long.f.map(x => x.original_name.split('.').pop()), long.f[0].meta!.sheet], [['pdf', 'eps', 'png'], '33 × 70']);
  await pool!.query("UPDATE products SET pricing_config = '{\"box\":\"slide-10x14\"}' WHERE id = 9272");
  const gift = await buy(undefined, ['']); assert.deepEqual([gift.f.map(x => x.original_name.split('.').pop()), gift.f[0].meta!.approved, gift.f[0].meta!.sheet], [['pdf', 'eps', 'dxf', 'eps', 'dxf', 'png'], false, '33 × 48']);
  await pool!.query("UPDATE products SET pricing_config = '{\"box\":\"gergean-box\"}' WHERE id = 9272");
  const cube = await buy({ front: plan, top: plan, approved: true, turn: 1 }, ['front', 'top']); assert.deepEqual([cube.f.map(x => x.original_name.split('.').pop()), cube.f[0].meta!.approved, cube.f[0].meta!.sheet], [['pdf', 'eps', 'dxf', 'png'], true, '45 × 33']);
  await pool!.query("UPDATE products SET status = 'draft' WHERE id = 9272");
});
test('a photo calendar: the shop\'s three sheets with each month\'s own picture, once all 12 are there', { skip }, async () => {
  await pool!.query("INSERT INTO products (id, slug_en, name_en, name_ar, kind, status, allow_artwork, pricing_config) VALUES (9380, 'cal-test', 'Cal Test', 'رزنامة تجربة', 'simple', 'published', true, '{\"photoCal\":{\"design\":\"mini-2027\"}}') ON CONFLICT DO NOTHING");
  await pool!.query('INSERT INTO price_tiers VALUES (9380, 1, 5) ON CONFLICT DO NOTHING');
  const colours = ['#c82828', '#28a046', '#2846be', '#f0be28', '#787878', '#60c0e0', '#803080', '#c08040', '#103050', '#f0a0b0', '#30b0a0', '#904020'];
  const start = async (months?: object) => {
    const r = await app.request('/orders', json('POST', { contact: { email: 'cal@example.com', name: 'Cal', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 9380, qty: 2, artwork: 'uploaded', ...(months ? { months } : {}) }], delivery: { method: 'pickup' } }));
    assert.equal(r.status, 201, await r.clone().text()); const o = (await r.json() as { order: { number: string; accessToken: string; total: number; items: { id: number }[] } }).order, spec = (await (await app.request(`/orders/${o.number}?token=${o.accessToken}`)).json() as { order: { items: { spec: { value: { en: string } }[] }[] } }).order.items[0].spec;
    return { ...o, spec, item: o.items[0].id, attach: async (body: Buffer, name: string, extra: object) => { const a = await app.request(`/orders/${o.number}/items/${o.items[0].id}/files/attach?token=${o.accessToken}`, json('POST', { ...await send(body, name), ...extra })); assert.equal(a.status, 200, await a.clone().text()); } };
  };
  const { pdfPagePng } = await import('../../src/pdfRaster.ts'), { calPlace, CAL } = await import('../../src/print/photoCal.ts');
  /** The colour in the middle of a month's picture on the print file. */
  const seen = async (key: string) => { const pdf = (await store.read(key, 1e8))!, pages = [] as { data: Buffer; w: number }[]; for (const page of [1, 2, 3]) { const r = await sharp((await pdfPagePng(pdf, 660, { page })).png).removeAlpha().raw().toBuffer({ resolveWithObject: true }); pages.push({ data: r.data, w: r.info.width }); }
    return colours.map((_, i) => { const p = calPlace(i + 1), x = Math.round((p.x + CAL.frame.x + CAL.frame.w / 2) * 2), y = Math.round((p.y + CAL.frame.y + CAL.frame.h / 2) * 2), a = (y * pages[p.sheet].w + x) * 3; return [...pages[p.sheet].data.subarray(a, a + 3)]; }); };
  const near = (got: number[], hex: string) => Math.max(...got.map((v, i) => Math.abs(v - parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)))) < 48;
  // approved on the product page: picture d on month 13 - d; the first file is half red and half white and only its red half shows
  const list = colours.map((_, i) => ({ d: 12 - i, r: 0, c: 12 - i === 1 ? [0, 0, 0.5, 1] : [0, 0, 1, 1] })), o = await start({ approved: true, list });
  assert.deepEqual([o.total, o.spec.map(s => s.value.en)], [10, ['12.7 × 17.7 cm (5 × 7 in)', '12, one for each month']]);
  for (const [i, c] of colours.entries()) {
    if (i === 11) assert.deepEqual((await files(o.item)).length, 0);   // nothing is made before the last picture is there
    const flat = sharp({ create: { width: i ? 1400 : 2800, height: 973, channels: 3, background: i ? c : '#ffffff' } }), pic = i ? flat : flat.composite([{ input: await sharp({ create: { width: 1400, height: 973, channels: 3, background: c } }).png().toBuffer(), left: 0, top: 0 }]);
    await o.attach(await pic.jpeg({ quality: 95 }).toBuffer(), `p${i + 1}.jpg`, { side: 'front', ...(i ? { design: i + 1 } : {}) });
  }
  const made = await files(o.item); assert.deepEqual(made.map(x => [x.kind, x.meta!.approved, x.meta!.sheets, x.meta!.dpi]), [['print_pdf', true, 6, 309], ['proof', true, 6, 309]]);
  const got = await seen(made[0].storage_key); got.forEach((g, i) => assert.ok(near(g, colours[11 - i]), `month ${i + 1}: ${g} is not ${colours[11 - i]}`));
  assert.match((await store.read(made[0].storage_key, 1e8))!.toString('latin1'), /DeviceCMYK/);
  // sent later as one PDF with a picture on each page: in order, and marked as not approved
  const { PDFDocument, rgb } = await import('pdf-lib'), doc = await PDFDocument.create(); for (const c of colours) { const p = doc.addPage([300, 208]); p.drawRectangle({ x: 0, y: 0, width: 300, height: 208, color: rgb(...[1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16) / 255) as [number, number, number]) }); }
  const late = await start(); await late.attach(Buffer.from(await doc.save()), 'all.pdf', {}); const after12 = await files(late.item);
  assert.deepEqual(after12.map(x => [x.kind, x.meta!.approved]), [['print_pdf', false], ['proof', false]]); (await seen(after12[0].storage_key)).forEach((g, i) => assert.ok(near(g, colours[i]), `month ${i + 1}: ${g}`));
  const short = await app.request('/orders', json('POST', { contact: { email: 'cal@example.com', name: 'Cal', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 9380, qty: 1, artwork: 'uploaded', months: { approved: true, list: list.slice(0, 11) } }], delivery: { method: 'pickup' } })); assert.equal(short.status, 400);
  await pool!.query("UPDATE products SET status = 'draft' WHERE id = 9380");
});
test('our own design with the customer\'s name: print, cut and proof are made from the paid order, once, for staff only', { skip }, async () => {
  await pool!.query("INSERT INTO products (id, slug_en, name_en, name_ar, kind, status, extras, pricing_config) VALUES (9381, 'cassette-test', 'Cassette', 'كاسيت', 'simple', 'published', $1, $2) ON CONFLICT DO NOTHING", [JSON.stringify([{ key: 'name', type: 'text', label: { en: 'Name on the box', ar: 'الاسم على العلبة' } }]), JSON.stringify({ nameArt: { design: 'cassette', field: 'name', pieces: 50 } })]);
  await pool!.query('INSERT INTO price_tiers VALUES (9381, 1, 37.5) ON CONFLICT DO NOTHING');
  const { prepareNameFiles } = await import('../../src/namePrep.ts');
  const buy = async (name?: string) => { const r = await app.request('/orders', json('POST', { contact: { email: 'nm@example.com', name: 'Nm', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 9381, qty: 2, ...(name ? { extras: { name } } : {}) }], delivery: { method: 'pickup' } })); return { status: r.status, order: (await r.json() as { order: { number: string; accessToken: string; items: { id: number }[] } }).order }; };
  const { order: o } = await buy(' يوسف  المضيان '), id = Number((await pool!.query('SELECT id FROM orders WHERE number = $1', [o.number])).rows[0].id), item = o.items[0].id;
  assert.equal(await prepareNameFiles(pool!, store, id, 30), 1); assert.equal(await prepareNameFiles(pool!, store, id, 30), 0);
  const made = await files(item) as unknown as { kind: string; storage_key: string; meta: { sheets: number; name: string } }[]; assert.deepEqual(made.map(x => [x.kind, x.meta.sheets, x.meta.name]), [['print_pdf', 100, 'يوسف المضيان'], ['cut_file', 100, 'يوسف المضيان'], ['proof', 100, 'يوسف المضيان']]);
  assert.ok((await store.read(made[0].storage_key, 1e7))!.length > 20_000);
  const seen = (await (await app.request(`/orders/${o.number}?token=${o.accessToken}`)).json() as { order: { items: { takesFile: boolean; files: unknown[]; spec: { group: { ar: string }; value: { ar: string } }[] }[] } }).order.items[0];
  assert.deepEqual([seen.takesFile, seen.files.length, seen.spec.map(s => `${s.group.ar}: ${s.value.ar}`)], [false, 0, ['الاسم على العلبة: يوسف المضيان']]);
  assert.equal((await buy('يوسف 😀')).status, 422); assert.equal((await buy()).status, 201);
  // sold in set quantities: one sheet a box, no single piece, and still no file asked for
  await pool!.query("UPDATE products SET kind = 'variable', upload_enabled = false, designer_enabled = false, later_enabled = false, pricing_config = jsonb_set(pricing_config, '{nameArt,pieces}', '1') WHERE id = 9381");
  await pool!.query('DELETE FROM price_tiers WHERE product_id = 9381'); await pool!.query('INSERT INTO price_tiers VALUES (9381, 25, 22.75), (9381, 50, 41.5), (9381, 100, 75.25)');
  const sets = async (qty: number) => { const r = await app.request('/orders', json('POST', { contact: { email: 'nm@example.com', name: 'Nm', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 9381, qty, extras: { name: 'يوسف' } }], delivery: { method: 'pickup' } })); return { status: r.status, order: (await r.json() as { order: { number: string; accessToken: string; items: { id: number; lineTotal: number }[] } }).order }; };
  assert.notEqual((await sets(1)).status, 201);
  const { order: v } = await sets(25), vid = Number((await pool!.query('SELECT id FROM orders WHERE number = $1', [v.number])).rows[0].id);
  assert.equal(Number((await pool!.query('SELECT line_total FROM order_items WHERE order_id = $1', [vid])).rows[0].line_total), 22.75);
  assert.equal(await prepareNameFiles(pool!, store, vid, 30), 1); assert.deepEqual((await files(v.items[0].id) as unknown as { meta: { sheets: number } }[]).map(x => x.meta.sheets), [25, 25, 25]);
  assert.equal((await (await app.request(`/orders/${v.number}?token=${v.accessToken}`)).json() as { order: { items: { takesFile: boolean }[] } }).order.items[0].takesFile, false);
  await pool!.query("UPDATE products SET status = 'draft' WHERE id = 9381");
});
