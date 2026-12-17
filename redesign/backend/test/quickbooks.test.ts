import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReceipt, makeState, readState, QbError } from '../src/quickbooks.ts';

const order = { id: 1, number: 'PP-10600', name: 'Reem', email: 'a@b.co', phone: '+96555501234', subtotal: 20, discount: 2, delivery_fee: 2, total: 20, coupon: 'WELCOME', shipping_label: 'Capital', gateway: 'upayments', method: 'knet', gateway_ref: 'trk123', paid_at: new Date('2026-12-17T22:30:00Z') };
const items = [{ product_name_en: 'Notebook', qty: 3, unit_price: 6.667, line_total: 20, spec: [{ group: 'Size', value: 'A5' }] }];

test('a receipt is a sales receipt that adds up to the paid total, in Kuwait dates, with the memo the settlement matcher reads', () => {
  const r = buildReceipt(order, items, '12', '77') as Record<string, any>;
  assert.equal(r.DocNumber, 'PP-10600');
  assert.equal(r.TxnDate, '2026-12-18');   // 22:30 UTC is already the 18th in Kuwait
  assert.match(r.PrivateNote, /^paid via Upayments trk123/);
  assert.equal(r.DepositToAccountRef, undefined);   // lands in Undeposited Funds
  assert.equal(r.Line.reduce((a: number, l: any) => a + l.Amount, 0), 20);
  assert.ok(r.Line.some((l: any) => l.Amount === -2) && r.Line.some((l: any) => /Delivery/.test(l.Description)));
  // 3 x 6.667 is not exactly 20.000, so the line is sent as one unit with the quantity in the text
  assert.equal(r.Line[0].SalesItemLineDetail.Qty, 1);
  assert.match(r.Line[0].Description, /x3/);
});

test('a receipt that does not match the order total is refused, not sent', () => {
  assert.throws(() => buildReceipt({ ...order, total: 25 }, items, '12', '77'), QbError);
});

test('the connect state is signed, expires and cannot be forged', () => {
  const s = makeState('secret', 7, 1_000);
  assert.equal(readState('secret', s, 2_000), 7);
  assert.equal(readState('other', s, 2_000), null);
  assert.equal(readState('secret', s, 1_000 + 11 * 60_000), null);
  assert.equal(readState('secret', s.replace(/^7/, '8'), 2_000), null);
});
