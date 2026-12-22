// Digital and simple products, from cart to download (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder } from '../../src/orders.ts';
import { simulatePaid } from '../../src/orderFlow.ts';
import { buildApp } from '../../src/http/app.ts';
import { hashPassword } from '../../src/auth/password.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const dir = mkdtempSync(join(tmpdir(), 'digital-'));
const contact = { email: 'dl@example.com', name: 'Dl Buyer', phone: '+96555501234' };
const address = { governorateId: 1, areaId: 1, block: '10', street: 'Baghdad St', recipient: 'Test', phone: '+96555501234' };
const code = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { return (e as { code?: string }).code ?? 'OTHER'; } return 'NONE'; };
let app: ReturnType<typeof buildApp>;
before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  writeFileSync(join(dir, 'guide.pdf'), 'PDFDATA');
  await pool.query('UPDATE staff SET password_hash = $1 WHERE id IN (1, 2)', [await hashPassword('a-long-password')]);
  app = buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: true, allowedOrigins: [], codePepper: 'p', sessionDays: 30, rateLimit: false, trustProxy: false, digitalDir: dir } });
});
after(async () => { await pool?.end(); });
const tx = <T>(f: (db: import('../../src/db/types.ts').Db) => Promise<T>) => withTx(pool!, f);
const viewOf = async (o: { number: string; accessToken: string }) => (await (await app.request(`/orders/${o.number}?token=${o.accessToken}`)).json()).order;

test('a cart of downloads needs no address, has no delivery fee, and finishes when paid', { skip }, async () => {
  const o = await tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 5, qty: 1 }], delivery: { method: 'pickup' } }));
  assert.deepEqual([o.total, o.delivery, o.proofRequired], [3.5, 0, false]);
  const row = (await pool!.query('SELECT delivery_method, stage FROM orders WHERE id = $1', [o.orderId])).rows[0];
  assert.deepEqual([row.delivery_method, row.stage], ['digital', 'new']);
  await tx(db => simulatePaid(db, o.orderId));
  assert.equal((await pool!.query('SELECT stage FROM orders WHERE id = $1', [o.orderId])).rows[0].stage, 'delivered');
  const v = await viewOf(o);
  assert.equal(v.downloads.length, 1);
  assert.equal(v.downloads[0].remaining, 2);
  assert.deepEqual(v.flow, ['new', 'delivered']);
});

test('unpaid orders show no link; a link works twice then stops; bad tokens are 404', { skip }, async () => {
  const o = await tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 5, qty: 1 }], delivery: { method: 'digital' } }));
  assert.equal((await viewOf(o)).downloads.length, 0);
  await tx(db => simulatePaid(db, o.orderId));
  const link = (await viewOf(o)).downloads[0].url as string;
  const first = await app.request(link);
  assert.equal(first.status, 200);
  assert.equal(await first.text(), 'PDFDATA');
  assert.match(first.headers.get('content-disposition') ?? '', /attachment; filename="print-guide.pdf"/);
  assert.equal((await app.request(link)).status, 200);
  assert.equal((await app.request(link)).status, 410);                                  // limit of 2 reached
  assert.equal((await app.request('/downloads/' + 'a'.repeat(48))).status, 404);
  assert.equal((await app.request('/downloads/..%2F..%2Fetc%2Fpasswd')).status, 404);
});

test('a download link past its expiry is refused', { skip }, async () => {
  const o = await tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 5, qty: 1 }], delivery: { method: 'digital' } }));
  await tx(db => simulatePaid(db, o.orderId));
  await pool!.query("UPDATE downloads SET expires_at = now() - interval '1 day' WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id = $1)", [o.orderId]);
  const link = (await viewOf(o)).downloads[0].url as string;
  assert.equal((await app.request(link)).status, 410);
});

test('downloads are bought once, simple products take a quantity, options are refused, mixed carts still need an address', { skip }, async () => {
  assert.equal(await code(() => tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 5, qty: 2 }], delivery: { method: 'digital' } }))), 'BAD_QTY');
  const pen = await tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 6, qty: 4 }], delivery: { method: 'pickup' } }));
  assert.equal(pen.subtotal, 9);                                                         // 4 pens at 2.250
  assert.equal(await code(() => tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 6, qty: 1, options: { x: 'y' } }], delivery: { method: 'pickup' } }))), 'UNKNOWN_OPTION');
  assert.equal(await code(() => tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 6, qty: 1 }], delivery: { method: 'digital' } }))), 'BAD_DELIVERY');
  const mixed = await tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 5, qty: 1 }, { productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }], delivery: { method: 'delivery', address } }));
  assert.equal(mixed.delivery, 2);
  assert.equal((await pool!.query('SELECT delivery_method FROM orders WHERE id = $1', [mixed.orderId])).rows[0].delivery_method, 'delivery');
});

async function login(email: string) {
  const r = await app.request('/staff/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'a-long-password' }) });
  return r.headers.get('set-cookie')!.split(';')[0];
}
const json = (cookie: string, body: unknown) => ({ method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });

test('the owner uploads a digital file, customers then download that file; employees and bad uploads are refused', { skip }, async () => {
  const owner = await login('owner@example.com'), worker = await login('staff@example.com');
  assert.equal((await app.request('/staff/digital-products')).status, 401);
  assert.equal((await app.request('/staff/digital-products', { headers: { cookie: worker } })).status, 403);
  const list = await (await app.request('/staff/digital-products', { headers: { cookie: owner } })).json();
  assert.equal(list.storage, 'ready');
  assert.ok(list.products.some((x: { id: number }) => x.id === 5));

  const bad = await app.request('/staff/products/5/digital-file/prepare', json(owner, { fileName: 'virus.exe', size: 10 }));
  assert.ok(bad.status >= 400 && bad.status < 500);
  assert.ok((await app.request('/staff/products/5/digital-file/prepare', json(owner, { fileName: 'big.pdf', size: 600 * 1024 ** 3 }))).status >= 400);
  assert.ok((await app.request('/staff/products/1/digital-file/prepare', json(owner, { fileName: 'a.pdf', size: 10 }))).status >= 400);   // not a digital product

  const prep = await (await app.request('/staff/products/5/digital-file/prepare', json(owner, { fileName: 'New Guide.pdf', size: 8 }))).json();
  assert.ok(prep.key.startsWith('digital/5/') && prep.upload.url.includes('/digital-file/content'));
  const noHeader = await app.request(prep.upload.url, { method: 'PUT', headers: { cookie: owner, 'content-type': 'application/octet-stream' }, body: 'NEWBYTES' });
  assert.equal(noHeader.status, 415);                                                     // the raw upload needs the custom header
  const put = await app.request(prep.upload.url, { method: 'PUT', headers: { cookie: owner, 'content-type': 'application/octet-stream', 'x-prime-upload': '1' }, body: 'NEWBYTES' });
  assert.equal(put.status, 200);
  const evil = await app.request('/staff/products/5/digital-file/commit', json(owner, { key: 'digital/6/x.pdf', fileName: 'x.pdf' }));
  assert.ok(evil.status >= 400);                                                           // a key of another product
  const done = await app.request('/staff/products/5/digital-file/commit', json(owner, { key: prep.key, fileName: 'New Guide.pdf' }));
  assert.equal(done.status, 200);
  assert.equal((await app.request('/staff/products/5/digital-settings', json(owner, { downloadLimit: 7, expiryDays: 14 }))).status, 200);

  const o = await tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 5, qty: 1 }], delivery: { method: 'digital' } }));
  await tx(db => simulatePaid(db, o.orderId));
  const dl = (await viewOf(o)).downloads[0];
  assert.equal(dl.remaining, 7);
  const file = await app.request(dl.url);
  assert.equal(await file.text(), 'NEWBYTES');
  assert.match(file.headers.get('content-disposition') ?? '', /New_Guide\.pdf/);
});

test('the owner shows or hides a product with its status; hidden products leave the catalogue and cannot be bought', { skip }, async () => {
  const owner = await login('owner@example.com'), worker = await login('staff@example.com');
  assert.equal((await app.request('/staff/products')).status, 401);
  assert.equal((await app.request('/staff/products', { headers: { cookie: worker } })).status, 403);
  const all = await (await app.request('/staff/products', { headers: { cookie: owner } })).json();
  assert.ok(all.products.some((p: { id: number; status: string }) => p.id === 6 && p.status === 'published'));
  const slugOf = (list: { products: { id: number; slug: string }[] }) => list.products.map(p => p.id);
  for (const s of ['private', 'draft']) {
    assert.equal((await app.request('/staff/products/6/status', json(owner, { status: s }))).status, 200);
    assert.ok(!slugOf(await (await app.request('/products')).json()).includes(6));                       // gone from the public catalogue
    assert.equal((await app.request('/products/pen')).status, 404);
    assert.equal(await code(() => tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 6, qty: 1 }], delivery: { method: 'pickup' } }))), 'PRODUCT_UNAVAILABLE');
    assert.ok((await (await app.request('/staff/products', { headers: { cookie: owner } })).json()).products.some((p: { id: number; status: string }) => p.id === 6 && p.status === s));   // still there for staff
  }
  assert.equal((await app.request('/staff/products/6/status', json(owner, { status: 'archived' }))).status, 400);
  assert.equal((await app.request('/staff/products/6/status', json(worker, { status: 'published' }))).status, 403);
  assert.equal((await app.request('/staff/products/6/status', json(owner, { status: 'published' }))).status, 200);
  assert.ok(slugOf(await (await app.request('/products')).json()).includes(6));
});

test('bulk change: selected products, or a whole category, in one go; employees cannot', { skip }, async () => {
  const owner = await login('owner@example.com'), worker = await login('staff@example.com');
  await pool!.query("INSERT INTO categories(id, slug, name_en, name_ar) VALUES (71,'bulk-a','Bulk A','أ'),(72,'bulk-b','Bulk B','ب') ON CONFLICT DO NOTHING");
  await pool!.query("INSERT INTO products(id, slug_en, name_en, name_ar, status, category_id) VALUES (71,'bulk-1','B1','ب1','published',71),(72,'bulk-2','B2','ب2','published',71),(73,'bulk-3','B3','ب3','published',72) ON CONFLICT DO NOTHING");
  await pool!.query("UPDATE products SET status='published', category_id = CASE id WHEN 73 THEN 72 ELSE 71 END, tags='{}', in_stock=true WHERE id IN (71,72,73)");
  const bulk = (cookie: string, body: unknown) => app.request('/staff/products/bulk', json(cookie, body));
  const row = async (id: number) => (await pool!.query('SELECT status, tags, in_stock, (SELECT slug FROM categories WHERE id = category_id) AS cat FROM products WHERE id = $1', [id])).rows[0];
  assert.equal((await bulk(worker, { ids: [71], set: { status: 'draft' } })).status, 403);
  assert.equal((await bulk(owner, { set: { status: 'draft' } })).status >= 400, true);                          // nothing chosen
  assert.equal((await bulk(owner, { ids: [71, 72], set: { status: 'private', addTags: ['ramadan', 'gift'] } })).status, 200);
  assert.deepEqual([(await row(71)).status, (await row(71)).tags, (await row(73)).status], ['private', ['gift', 'ramadan'], 'published']);
  const byCat = await (await bulk(owner, { category: 'bulk-b', set: { status: 'draft', inStock: false } })).json();
  assert.equal(byCat.changed, 1);
  assert.deepEqual([(await row(73)).status, (await row(73)).in_stock, (await row(71)).status], ['draft', false, 'private']);
  assert.equal((await bulk(owner, { ids: [71, 72], set: { removeTags: ['gift'], category: 'bulk-b' } })).status, 200);
  assert.deepEqual([(await row(71)).tags, (await row(71)).cat], [['ramadan'], 'bulk-b']);
  assert.ok((await bulk(owner, { ids: [71], set: { category: 'nope' } })).status >= 400);
});

test('order again: lines come back priced today; hidden products are reported; strangers cannot', { skip }, async () => {
  const o = await tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }, { productId: 6, qty: 2 }], delivery: { method: 'pickup' } }));
  const url = `/orders/${o.number}/reorder`;
  const call = (q: string) => app.request(url + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal((await call('')).status, 404);
  assert.equal((await call('?token=nope')).status, 404);
  const ok = await (await call(`?token=${o.accessToken}`)).json();
  assert.deepEqual(ok.lines.map((l: { qty: number; total: number }) => [l.qty, l.total]), [[100, 7], [2, 4.5]]);
  assert.deepEqual(ok.lines[0].line, { productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } });
  await pool!.query("UPDATE products SET status = 'private' WHERE id = 6");
  const part = await (await call(`?token=${o.accessToken}`)).json();
  assert.equal(part.lines.length, 1);
  assert.equal(part.skipped.length, 1);
  assert.match(part.skipped[0].reason, /not available/);
  await pool!.query("UPDATE products SET status = 'published' WHERE id = 6");
});

test('digital orders: one email with the link, the file and the invoice; completed when paid; without a file they wait, and the upload sends them', { skip }, async () => {
  const { createMailer } = await import('../../src/mail/mailer.ts'); const { createSettings } = await import('../../src/settings.ts'); const { createSealer } = await import('../../src/secrets.ts'); const { localStore } = await import('../../src/storage.ts');
  const settings = createSettings(pool!, createSealer('digital-mail-secret-1')); await settings.save('resend', 1, { api_key: 're_test_key_9999' }, []);
  const out: { to: string[]; subject: string; html: string; attachments: { filename: string; content: string }[] }[] = [];
  const mailer = createMailer({ settings, siteUrl: 'https://shop.test', pool: pool!, digitalFiles: localStore(dir), fetchImpl: (async (_u: string, i: { body: string }) => { out.push(JSON.parse(i.body)); return { ok: true, status: 200, json: async () => ({ id: 'x' }) }; }) as never });
  const mine = (email: string) => out.filter(m => m.to.includes(email));
  const live = buildApp({ pool: pool!, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: true, allowedOrigins: [], codePepper: 'p', sessionDays: 30, rateLimit: false, trustProxy: false, digitalDir: dir, mail: mailer } });
  await pool!.query("UPDATE notifications SET status = 'sent' WHERE status = 'queued'");
  const buy = async (email: string, lines: unknown[], method = 'digital') => { const o = await tx(db => createOrder(db, { contact: { ...contact, email }, paymentMethod: 'knet', lines, delivery: { method } } as never)); await tx(db => simulatePaid(db, o.orderId)); await mailer.flush(); return o; };
  const stage = async (id: number) => (await pool!.query('SELECT stage FROM orders WHERE id = $1', [id])).rows[0].stage;
  const name = (await pool!.query("SELECT digital->>'fileName' AS f FROM products WHERE id = 5")).rows[0].f;

  const a = await buy('one@example.com', [{ productId: 5, qty: 1 }]);
  assert.equal(await stage(a.orderId), 'delivered');
  assert.equal(mine('one@example.com').length, 1);
  const m = mine('one@example.com')[0];
  assert.ok(m.html.includes(`https://shop.test/#/downloads/${a.number}/${a.accessToken}`));
  assert.deepEqual(m.attachments.map(x => x.filename).slice(1), [`invoice-${a.number}.pdf`, name]);

  const b = await buy('mixed@example.com', [{ productId: 5, qty: 1 }, { productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }], 'pickup');
  assert.equal(await stage(b.orderId), 'new');                                            // the printed part is still to be made
  assert.equal(mine('mixed@example.com').length, 2);
  assert.equal(mine('mixed@example.com').filter(x => x.attachments.some(f => f.filename === name)).length, 1);
  assert.equal(mine('mixed@example.com').filter(x => x.attachments.some(f => f.filename.startsWith('invoice-'))).length, 1);

  const keep = (await pool!.query('SELECT digital FROM products WHERE id = 5')).rows[0].digital;
  await pool!.query("UPDATE products SET digital = digital - 'storageKey' WHERE id = 5");
  try {
    const w = await buy('wait@example.com', [{ productId: 5, qty: 1 }]);
    assert.equal(await stage(w.orderId), 'new');
    assert.equal((await viewOf(w)).downloads[0].ready, false);
    assert.ok(!mine('wait@example.com').some(x => x.html.includes('/#/downloads/')));     // only "we received your order"
    await pool!.query("UPDATE downloads SET expires_at = now() + interval '1 day' WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id = $1)", [w.orderId]);
    const byHand = await buy('byhand@example.com', [{ productId: 5, qty: 1 }]);
    await pool!.query("UPDATE orders SET stage = 'delivered' WHERE id = $1", [byHand.orderId]);   // completed by staff before the file was there
    const cookie = (await live.request('/staff/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@example.com', password: 'a-long-password' }) })).headers.get('set-cookie')!.split(';')[0];
    const send = (path: string, body: unknown) => live.request(path, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
    const prep = await (await send('/staff/products/5/digital-file/prepare', { fileName: 'late.pdf', size: 4 })).json() as { key: string; upload: { url: string; headers: Record<string, string> } };
    await live.request(prep.upload.url, { method: 'PUT', headers: { ...prep.upload.headers, cookie }, body: 'LATE' });
    const done = await (await send('/staff/products/5/digital-file/commit', { key: prep.key, fileName: 'late.pdf' })).json() as { released: number };
    assert.equal(done.released, 2);
    assert.ok(mine('byhand@example.com').some(x => x.html.includes('/#/downloads/')));
    assert.equal(await stage(w.orderId), 'delivered');
    const v = (await viewOf(w)).downloads[0]; assert.equal(v.ready, true); assert.ok(new Date(v.expiresAt).getTime() > Date.now() + 5 * 864e5);
    const mail = mine('wait@example.com').find(x => x.html.includes('/#/downloads/'))!;
    assert.equal(Buffer.from(mail.attachments.find(f => f.filename === 'late.pdf')!.content, 'base64').toString(), 'LATE');
    assert.equal((await (await send('/staff/products/5/digital-file/commit', { key: prep.key, fileName: 'late.pdf' })).json() as { released: number }).released, 0);   // nobody is emailed twice
  } finally { await pool!.query('UPDATE products SET digital = $1 WHERE id = 5', [JSON.stringify(keep)]); }
});
