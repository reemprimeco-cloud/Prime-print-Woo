// Paid orders are pushed to Prime Flow once, in the WooCommerce shape it reads, signed over the exact body (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder } from '../../src/orders.ts';
import { createSealer } from '../../src/secrets.ts';
import { createSettings } from '../../src/settings.ts';
import { buildApp } from '../../src/http/app.ts';
import { cancelOrder } from '../../src/orderFlow.ts';
import { buildPayload, checkFileLink, fileLink, primeFlowStatus, queuePrimeFlow, runPrimeFlow } from '../../src/primeFlow.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const contact = { email: 'pf@example.com', name: 'Sara Ali Khan', phone: '+96555501234' };
const address = { governorateId: 1, areaId: 1, block: '9', street: '908', house: '4', recipient: 'Sara', phone: '+96555501234', lat: 29.3356789, lng: 48.0763 };
const SECRET = 'a-shared-webhook-secret';

const calls: { url: string; body: string; headers: Record<string, string> }[] = [];
let answer = 200;
const fakeFetch = (async (u: string, i: { body?: string; headers?: Record<string, string> } = {}) => { calls.push({ url: u, body: i.body ?? '', headers: i.headers ?? {} }); return { status: answer, body: null }; }) as unknown as typeof fetch;

let settings: ReturnType<typeof createSettings>;
const deps = () => ({ pool: pool!, settings, siteUrl: 'https://primekw.net', linkSecret: 'link-secret', fetch: fakeFetch });
before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  settings = createSettings(pool, createSealer('a-server-secret-for-tests'));
  await pool.query("INSERT INTO primeflow_sync (order_id, status) SELECT id, 'sent' FROM orders ON CONFLICT DO NOTHING");   // orders made by the other test files are not part of this one
});
after(async () => { await pool?.end(); });
const paidOrder = async (method: 'delivery' | 'pickup' = 'delivery') => {
  const o = await withTx(pool!, db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100 }], delivery: method === 'delivery' ? { method, address } : { method } } as never));
  await pool!.query("UPDATE payments SET status = 'paid', paid_at = now(), gateway = 'upayments' WHERE order_id = $1", [o.orderId]);
  return o;
};
const sentToProduction = async (o: { orderId: number }) => { assert.equal(await queuePrimeFlow(pool!, o.orderId), true); assert.equal(await queuePrimeFlow(pool!, o.orderId), false); };   // once only

test('nothing is sent until the address and secret are saved', { skip }, async () => {
  await paidOrder();
  assert.equal((await runPrimeFlow(deps())).skipped, 'not_ready');
  assert.equal(calls.length, 0);
});

test('a paid order is pushed once: WooCommerce shape, id above the old store, signature over the exact body, design file as a signed link', { skip }, async () => {
  await settings.save('primeflow', 1, { webhook_url: 'https://flow.example/api/webhooks/woocommerce', secret: SECRET, sync_from: '2020-01-01' }, []);
  const o = await paidOrder();
  const item = (await pool!.query('SELECT id FROM order_items WHERE order_id = $1', [o.orderId])).rows[0].id as number;
  const fileId = (await pool!.query("INSERT INTO order_files (order_item_id, storage_key, original_name, bytes) VALUES ($1,$2,'My Logo.PDF',1000) RETURNING id", [item, `orders/${o.orderId}/${item}/logo.pdf`])).rows[0].id as number;
  await pool!.query("INSERT INTO order_files (order_item_id, storage_key, original_name, bytes) VALUES ($1,$2,'notes.tif',1000)", [item, `orders/${o.orderId}/${item}/notes.tif`]);   // not a type Prime Flow fetches
  calls.length = 0;
  assert.equal((await runPrimeFlow(deps(), { limit: 100 })).sent, 0);   // paid is not enough: it waits for "Send to production"
  await sentToProduction(o);
  const r = await runPrimeFlow(deps(), { limit: 100 });
  assert.equal(r.failed, 0); assert.ok(r.sent >= 1);
  const call = calls.find(c => JSON.parse(c.body).number === o.number)!;
  assert.equal(call.url, 'https://flow.example/api/webhooks/woocommerce');
  assert.equal(call.headers['x-wc-webhook-signature'], createHmac('sha256', SECRET).update(call.body, 'utf8').digest('base64'));
  assert.equal(call.headers['x-wc-webhook-topic'], 'order.created');
  const b = JSON.parse(call.body);
  assert.equal(b.id, Number(o.number.replace(/\D/g, ''))); assert.ok(b.id >= 7000);
  assert.deepEqual([b.status, b.currency, typeof b.total, b.billing.first_name, b.billing.last_name, b.billing.phone], ['processing', 'KWD', 'string', 'Sara', `Ali Khan · ${b.number}`, '+96555501234']);
  assert.equal(b.shipping.last_name, `Ali Khan · ${b.number}`);
  // the map pin from checkout is kept on the order and reaches Prime Flow as a Google Maps link (rounded to 6 decimals)
  assert.match(b.customer_note, /Location: https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=29\.335679,48\.0763/);
  assert.deepEqual(b.meta_data, [{ key: '_delivery_map_url', value: 'https://www.google.com/maps/search/?api=1&query=29.335679,48.0763' }]);
  assert.match(b.total, /^\d+\.\d{3}$/);
  assert.equal(b.shipping_lines.length, 1); assert.ok(!/pickup/i.test(b.shipping_lines[0].method_id + b.shipping_lines[0].method_title));
  assert.match(b.shipping.address_1, /Block 9, Street 908/); assert.match(b.shipping.address_2, /House 4/); assert.equal(b.shipping.country, 'KW');
  assert.equal(b.line_items[0].quantity, 100);
  const links = b.line_items[0].meta_data.filter((m: { key: string }) => m.key === '_design_file_url').map((m: { value: string }) => m.value);
  assert.equal(links.length, 1);
  assert.match(links[0], new RegExp(`^https://primekw\\.net/pf/files/${fileId}/\\d+/[\\w-]+/My_Logo\\.PDF$`));
  const [, , , , , id, exp, sig] = links[0].split('/');
  assert.equal(checkFileLink('link-secret', Number(id), Number(exp), sig), true);
  assert.equal(checkFileLink('link-secret', Number(id) + 1, Number(exp), sig), false);              // another file
  assert.equal(checkFileLink('link-secret', Number(id), Number(exp), sig, (Number(exp) + 1) * 1000), false);   // after it expired
  const n = calls.length; await runPrimeFlow(deps(), { limit: 100 });
  assert.equal(calls.length, n);                                                                    // never sent twice
});

test('pick up has no shipping line; a refused signature is kept, shown, and retried on request', { skip }, async () => {
  const o = await paidOrder('pickup');
  await sentToProduction(o);
  answer = 403; calls.length = 0;
  const r = await runPrimeFlow(deps(), { limit: 100 });
  assert.ok(r.failed >= 1);
  assert.deepEqual(JSON.parse(calls.find(c => JSON.parse(c.body).number === o.number)!.body).shipping_lines, []);
  const st = await primeFlowStatus(deps());
  assert.ok(st.errors.some(e => e.number === o.number && /signature/.test(e.error)));
  answer = 200;
  assert.ok((await runPrimeFlow(deps(), { limit: 100, retryFailed: true })).sent >= 1);
  assert.equal((await pool!.query('SELECT status FROM primeflow_sync WHERE order_id = $1', [o.orderId])).rows[0].status, 'sent');
  assert.equal((await pool!.query('SELECT stage FROM orders WHERE id = $1', [o.orderId])).rows[0].stage, 'new');   // the stage is the shop's button, not the push
});

test('the payload builder: specs go into the item name, the note carries how it was paid', () => {
  const p = buildPayload({ id: 1, number: 'PP-10600', placed_at: new Date('2026-12-19T07:15:00Z'), total: 45.5, name: 'Sara', phone: null, note: 'Match the brand blue', delivery_method: 'pickup', shipping_label: null, address: null, payment: 'upayments' },
    [{ name: 'Labels', qty: 160, spec: [{ group: { en: 'Size' }, value: { en: '5 x 5 cm' } }], files: [] }], () => 'x');
  assert.deepEqual([p.id, p.number, p.total, p.date_created, p.billing.phone], [10600, 'PP-10600', '45.500', '2026-12-19T10:15:00', '']);
  assert.equal(p.line_items[0].name, 'Labels · Size: 5 x 5 cm');
  assert.match(p.customer_note, /Match the brand blue\nPaid: upayments/);
  assert.equal(fileLink('https://primekw.net/', 's', 5, 'a b.png', 0).startsWith('https://primekw.net/pf/files/5/'), true);
});

test('a delivery with a map pin carries a Google Maps link in the note and the order data; pickup never does', () => {
  const base = { id: 1, number: 'PP-10601', placed_at: new Date('2026-12-19T07:15:00Z'), total: 10, name: 'Sara Ali', phone: '+96555501234', note: null, shipping_label: 'Delivery', payment: 'knet' };
  const address = { governorate: { en: 'Hawalli' }, area: { en: 'Salmiya' }, block: '10', street: 'Baghdad', recipient: 'Sara Ali', location: { lat: 29.335, lng: 48.0763 } };
  const d = buildPayload({ ...base, delivery_method: 'delivery', address }, [], () => 'x') as ReturnType<typeof buildPayload> & { meta_data?: { key: string; value: string }[] };
  const url = 'https://www.google.com/maps/search/?api=1&query=29.335,48.0763';
  assert.match(d.customer_note, new RegExp(`^Location: ${url.replace(/[.?]/g, '\\$&')}$`, 'm'));
  assert.deepEqual(d.meta_data, [{ key: '_delivery_map_url', value: url }]);
  assert.equal(d.billing.last_name, 'Ali · PP-10601');
  const p = buildPayload({ ...base, delivery_method: 'pickup', address }, [], () => 'x') as { customer_note: string; meta_data?: unknown };
  assert.doesNotMatch(p.customer_note, /Location:/);
  assert.equal(p.meta_data, undefined);
});

test('a signed "ready" notice moves the order from production to Completed once, and tells the customer it is ready', { skip }, async () => {
  await settings.save('primeflow', 1, { webhook_url: 'https://flow.example/api/webhooks/woocommerce', secret: SECRET, sync_from: '2020-01-01' }, []);
  const app = buildApp({ pool: pool!, mailer: {} as never, apple: {} as never, config: { settings, allowedOrigins: [], codePepper: 'x', rateLimit: false } as never });
  const sign = (raw: string, secret = SECRET) => createHmac('sha256', secret).update(`status.${raw}`, 'utf8').digest('base64');
  const send = async (number: string, status: string, o: { sentAt?: number; sig?: (raw: string) => string } = {}) => {
    const raw = JSON.stringify({ order: Number(number.replace(/\D/g, '')), status, sentAt: o.sentAt ?? Date.now() });
    const r = await app.request('/pf/order-status', { method: 'POST', headers: { 'content-type': 'application/json', 'x-prime-flow-signature': (o.sig ?? sign)(raw) }, body: raw });
    return { status: r.status, body: await r.json() as { moved?: boolean; stage?: string } };
  };
  const stage = async (id: number) => (await pool!.query('SELECT stage FROM orders WHERE id = $1', [id])).rows[0].stage;
  const told = async (id: number) => (await pool!.query("SELECT template FROM notifications WHERE order_id = $1 AND channel <> 'push' ORDER BY id", [id])).rows.map(r => r.template);
  const inProduction = async (m: 'delivery' | 'pickup') => { const o = await paidOrder(m); await sentToProduction(o); await pool!.query("UPDATE orders SET stage = 'production' WHERE id = $1", [o.orderId]); await pool!.query('DELETE FROM notifications WHERE order_id = $1', [o.orderId]); return o; };

  const o = await inProduction('pickup');
  assert.equal((await send(o.number, 'ready_pickup', { sig: raw => sign(raw, 'some-other-secret') })).status, 403);
  assert.equal((await send(o.number, 'ready_pickup', { sig: raw => createHmac('sha256', SECRET).update(raw, 'utf8').digest('base64') })).status, 403);   // an order push signature is not a notice signature
  assert.equal((await send(o.number, 'ready_pickup', { sig: () => '' })).status, 403);
  assert.equal((await send(o.number, 'ready_pickup', { sentAt: Date.now() - 3600_000 })).status, 400);   // an old notice
  assert.equal((await send(o.number, 'cancelled')).status, 400);
  assert.equal(await stage(o.orderId), 'production');

  assert.deepEqual((await send(o.number, 'ready_pickup')).body, { moved: true, stage: 'delivered' });
  assert.deepEqual((await send(o.number, 'ready_pickup')).body, { moved: false, stage: 'delivered' });
  assert.equal(await stage(o.orderId), 'delivered');
  assert.deepEqual(await told(o.orderId), ['order_ready_pickup']);
  await send(o.number, 'done'); await send(o.number, 'done');
  assert.deepEqual(await told(o.orderId), ['order_ready_pickup', 'order_completed']);
  assert.equal((await pool!.query("SELECT 1 FROM order_events WHERE order_id = $1 AND to_stage = 'delivered'", [o.orderId])).rowCount, 1);

  const d = await inProduction('delivery');
  await send(d.number, 'ready_delivery');
  assert.deepEqual([await stage(d.orderId), await told(d.orderId)], ['delivered', ['order_ready_delivery']]);
  const c = await inProduction('pickup');
  await send(c.number, 'closed');
  assert.deepEqual([await stage(c.orderId), await told(c.orderId)], ['delivered', []]);

  const x = await inProduction('pickup');
  await withTx(pool!, db => cancelOrder(db, { kind: 'staff', id: 1, role: 'owner' }, x.orderId, 'test'));
  assert.deepEqual((await send(x.number, 'ready_pickup')).body, { moved: false, stage: 'cancelled' });   // never revived
  const never = await paidOrder();
  assert.equal((await send(never.number, 'ready_pickup')).status, 404);                                     // never sent to Prime Flow
  assert.equal((await send('PP-7', 'ready_pickup')).status, 404);                                           // an old-store id
});

test('what the customer pays for is written on the order: cutting, lamination, sides', { skip }, async () => {
  const { specOf } = await import('../../src/orders.ts');
  const said = async (l: object) => withTx(pool!, async db => (await specOf(db, { productId: 1, qty: 10, ...l } as never)).map(s => `${s.group.en}: ${s.value.en} | ${s.value.ar}`));
  assert.deepEqual(await said({ sticker: { w: 5, h: 4, cutting: true } }), ['Size: 5 × 4 cm | 5 × 4 سم', 'Cutting: Cut each piece | قص كل قطعة']);
  assert.deepEqual(await said({ sticker: { w: 5, h: 4, cutting: false } }), ['Size: 5 × 4 cm | 5 × 4 سم']);
  assert.deepEqual(await said({ sticker: { w: 5, h: 5, shape: 'round', lamination: true } }), ['Size: 5 × 5 cm | 5 × 5 سم', 'Shape: Round | دائري', 'Lamination: With lamination | مع لامنيشن (حماية)']);
  assert.deepEqual(await said({ diecut: { w: 6, h: 6, shape: 'heart', sides: 'double', lamination: 'matt' } }), ['Size: 6 × 6 cm | 6 × 6 سم', 'Shape: Heart | قلب', 'Sides: Both sides | وجهان', 'Lamination: Matt lamination | سلوفان مطفي']);
});
