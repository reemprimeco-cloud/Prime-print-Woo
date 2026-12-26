// Runs against a real PostgreSQL (npm run test:db). Skipped when DATABASE_URL is not set.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder, OrderError, type CreateOrderInput } from '../../src/orders.ts';
import { PricingError } from '../../src/pricing/index.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';

const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await pool!.query(sql, params)).rows as T[];
const place = (input: CreateOrderInput) => withTx(pool!, db => createOrder(db, input));
const code = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { return (e as { code?: string }).code ?? 'OTHER'; } return 'NONE'; };

const contact = { email: 'Guest@Example.com', name: 'Test Customer', phone: '+965 5550 1234' };
const address = { governorateId: 1, areaId: 1, block: '10', street: 'Baghdad St', house: '27', recipient: 'Test Customer', phone: '+96555501234' };
const cards = (qty = 100, options: Record<string, string> = { sides: 's2', finish: 'foil' }) => ({ productId: 1, qty, options });
const base = (over: Partial<CreateOrderInput> = {}): CreateOrderInput => ({ contact, lines: [cards()], delivery: { method: 'delivery', address }, paymentMethod: 'knet', ...over });

before(async () => { if (pool) await ensureSeed(pool); });
after(async () => { await pool?.end(); });

test('a guest order is priced and saved as a snapshot', { skip }, async () => {
  const o = await place(base());
  assert.match(o.number, /^PP-105\d\d$/);
  assert.deepEqual([o.subtotal, o.discount, o.delivery, o.total], [18.45, 0, 2, 20.45]);   // 7 × 1.35 + 9, plus 2.000 delivery
  const row = (await q<{ guest_email: string; customer_id: number | null; stage: string; proof_required: boolean; total: number; address_snapshot: { area: { ar: string } } }>('SELECT * FROM orders WHERE id = $1', [o.orderId]))[0];
  assert.equal(row.guest_email, 'Guest@Example.com'.toLowerCase());
  assert.equal(row.customer_id, null);
  assert.equal(row.stage, 'new');
  assert.equal(row.proof_required, false);
  assert.equal(row.address_snapshot.area.ar, 'السالمية');
  const item = (await q<{ product_name_ar: string; qty: number; line_total: number; spec: { group: { ar: string }; value: { ar: string } }[] }>('SELECT * FROM order_items WHERE order_id = $1', [o.orderId]))[0];
  assert.deepEqual([item.product_name_ar, item.qty, item.line_total], ['بطاقات أعمال', 100, 18.45]);
  assert.deepEqual(item.spec.map(s => s.value.ar), ['وجهان', 'تذهيب']);
  const pay = (await q<{ status: string; amount: number; gateway: string }>('SELECT * FROM payments WHERE order_id = $1', [o.orderId]))[0];
  assert.deepEqual([pay.status, pay.amount, pay.gateway], ['pending', 20.45, 'upayments']);
  assert.equal((await q('SELECT 1 FROM order_events WHERE order_id = $1 AND kind = \'created\'', [o.orderId])).length, 1);
});

test('a price sent by the browser is ignored', { skip }, async () => {
  const sneaky = base({ lines: [{ ...cards(), unit: 0, total: 0.001, price: 0 } as never] });
  const o = await place(sneaky);
  assert.equal(o.subtotal, 18.45);
});

test('the same checkout key never makes two orders', { skip }, async () => {
  const a = await place(base({ idempotencyKey: 'abc-123' }));
  const b = await place(base({ idempotencyKey: 'abc-123' }));
  assert.equal(b.duplicate, true);
  assert.equal(a.number, b.number);
  assert.equal((await q("SELECT 1 FROM orders WHERE idempotency_key = 'abc-123'")).length, 1);
});

test('signed-in customers are linked by id, with no guest email', { skip }, async () => {
  const [c] = await q<{ id: number }>("INSERT INTO customers(email, name) VALUES ('member@example.com','Member') RETURNING id");
  const o = await place(base({ customerId: c.id }));
  const row = (await q<{ customer_id: number; guest_email: string | null }>('SELECT customer_id, guest_email FROM orders WHERE id = $1', [o.orderId]))[0];
  assert.deepEqual([row.customer_id, row.guest_email], [c.id, null]);
});

test('coupons: percent applies; unknown, inactive and used-up codes are refused', { skip }, async () => {
  const o = await place(base({ couponCode: 'prime10' }));                      // case-insensitive
  assert.deepEqual([o.subtotal, o.discount, o.total], [18.45, 1.845, 18.605]);  // 10% off, plus 2.000 delivery
  assert.equal(await code(() => place(base({ couponCode: 'NOPE' }))), 'COUPON_INVALID');
  assert.equal(await code(() => place(base({ couponCode: 'GONE' }))), 'COUPON_INVALID');
  const once = await place(base({ couponCode: 'ONCE' }));
  await place(base({ couponCode: 'ONCE' }));                                    // the first was never paid (the customer went back to the cart): the code still works
  await pool!.query("UPDATE payments SET status = 'paid', paid_at = now() WHERE order_id = $1", [once.orderId]);   // first use
  assert.equal(await code(() => place(base({ couponCode: 'ONCE' }))), 'COUPON_INVALID');   // max_uses 1
});

test('delivery: free over the threshold, pickup is free', { skip }, async () => {
  const big = await place(base({ lines: [cards(250, { sides: 's2', finish: 'foil' })] }));   // 12 × 1.35 + 9 = 25.2
  assert.deepEqual([big.subtotal, big.delivery], [25.2, 0]);
  const pick = await place(base({ delivery: { method: 'pickup' } }));
  assert.equal(pick.delivery, 0);
  assert.equal((await q<{ address_snapshot: unknown }>('SELECT address_snapshot FROM orders WHERE id = $1', [pick.orderId]))[0].address_snapshot, null);
});

test('delivery costs more in the governorates set apart, whatever the browser says', { skip }, async () => {
  await q(`INSERT INTO settings (key, value) VALUES ('delivery_by_governorate', '{"5": 3, "6": 3}') ON CONFLICT (key) DO UPDATE SET value = excluded.value`);
  for (let g = 1; g <= 6; g++) { await q('INSERT INTO governorates (id, name_en, name_ar) VALUES ($1, $2, $2) ON CONFLICT DO NOTHING', [g, `G${g}`]); await q('INSERT INTO areas (id, governorate_id, name_en, name_ar) VALUES ($1, $2, $3, $3) ON CONFLICT DO NOTHING', [9000 + g, g, `A${g}`]); }
  try {
    for (const [g, fee] of [[1, 2], [2, 2], [3, 2], [4, 2], [5, 3], [6, 3]]) {
      const areaId = (await q<{ id: number }>('SELECT min(id) AS id FROM areas WHERE governorate_id = $1', [g]))[0].id;
      const o = await place(base({ delivery: { method: 'delivery', address: { ...address, governorateId: g, areaId } } }));
      assert.equal(o.delivery, fee, `governorate ${g}`); assert.equal(o.total, o.subtotal + fee);
    }
    assert.equal((await place(base({ delivery: { method: 'pickup' } }))).delivery, 0);
    const jahra = (await q<{ id: number }>('SELECT min(id) AS id FROM areas WHERE governorate_id = 6'))[0].id;
    assert.equal(await code(() => place(base({ delivery: { method: 'delivery', address: { ...address, governorateId: 1, areaId: jahra } } }))), 'BAD_ADDRESS');   // a Jahra area cannot be sent as Capital
  } finally { await q("DELETE FROM settings WHERE key = 'delivery_by_governorate'"); }
});

test('proof is optional: required by the product, or asked for', { skip }, async () => {
  const bag = { productId: 2, qty: 100, bag: { w: 25, h: 32, d: 10, paper: 'p230', handle: 'twisted' } };
  assert.equal((await place(base({ lines: [bag] }))).proofRequired, true);                // the bag product requires one
  assert.equal((await place(base({ proofRequested: true }))).proofRequired, true);        // the customer asked
  assert.equal((await place(base())).proofRequired, false);
});

test('calculator products are priced on the server too', { skip }, async () => {
  const o = await place(base({ lines: [{ productId: 3, qty: 10, sticker: { w: 5, h: 5 } }] }));
  assert.equal(o.subtotal, 5);   // UV DTF minimum order
});

test('bad input is refused and nothing is saved', { skip }, async () => {
  const before = (await q<{ n: number }>('SELECT count(*)::int AS n FROM orders'))[0].n;
  assert.equal(await code(() => place(base({ contact: { ...contact, email: 'nope' } }))), 'BAD_CONTACT');
  assert.equal(await code(() => place(base({ contact: { ...contact, phone: '12345' } }))), 'BAD_CONTACT');
  assert.equal(await code(() => place(base({ delivery: { method: 'delivery', address: { ...address, areaId: 2 } } }))), 'BAD_ADDRESS');   // area 2 is in Jahra, not Hawalli
  assert.equal(await code(() => place(base({ delivery: { method: 'delivery', address: { ...address, block: ' ' } } }))), 'BAD_ADDRESS');
  assert.equal(await code(() => place(base({ lines: [{ productId: 4, qty: 100 }] }))), 'PRODUCT_UNAVAILABLE');     // draft product
  assert.equal(await code(() => place(base({ lines: [{ productId: 1, qty: 123 }] }))), 'BAD_QTY');
  assert.equal(await code(() => place(base({ lines: [] }))), 'EMPTY_CART');
  assert.equal(await code(() => place(base({ paymentMethod: 'cash' as never }))), 'BAD_PAYMENT');
  assert.equal((await q<{ n: number }>('SELECT count(*)::int AS n FROM orders'))[0].n, before);
});

test('a failure halfway rolls the whole order back', { skip }, async () => {
  const before = (await q<{ n: number }>('SELECT count(*)::int AS n FROM orders'))[0].n;
  await assert.rejects(withTx(pool!, async db => { await createOrder(db, base()); throw new Error('payment provider down'); }));
  assert.equal((await q<{ n: number }>('SELECT count(*)::int AS n FROM orders'))[0].n, before);
});

void OrderError; void PricingError;
