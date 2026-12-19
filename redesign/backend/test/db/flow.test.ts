// Order lifecycle against a real PostgreSQL (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder, type CreateOrderInput } from '../../src/orders.ts';
import { advance, assignDriver, cancelOrder, decideProof, sendProof, type Actor } from '../../src/orderFlow.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await pool!.query(sql, params)).rows as T[];
const tx = <T>(f: (db: import('../../src/db/types.ts').Db) => Promise<T>) => withTx(pool!, f);
const code = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { return (e as { code?: string }).code ?? 'OTHER'; } return 'NONE'; };

const owner: Actor = { kind: 'staff', id: 1, role: 'owner' };
const worker: Actor = { kind: 'staff', id: 2, role: 'employee' };
const address = { governorateId: 1, areaId: 1, block: '10', street: 'Baghdad St', recipient: 'Test', phone: '+96555501234' };
const mk = (over: Partial<CreateOrderInput> = {}) => tx(db => createOrder(db, {
  contact: { email: 'flow@example.com', name: 'Flow', phone: '+96555501234' }, paymentMethod: 'knet',
  lines: [{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }], delivery: { method: 'delivery', address }, ...over }));
const stageOf = async (id: number) => (await q<{ stage: string }>('SELECT stage FROM orders WHERE id = $1', [id]))[0].stage;
const step = (id: number, from: string, a: Actor = worker, extra: object = {}) => tx(db => advance(db, a, id, { expectedStage: from as never, ...extra }));
const markPaid = (id: number) => q("UPDATE payments SET status = 'paid', paid_at = now() WHERE order_id = $1", [id]);
const addCheckedFile = async (id: number) => {
  const item = (await q<{ id: number }>('SELECT id FROM order_items WHERE order_id = $1', [id]))[0];
  await q("INSERT INTO order_files(order_item_id, storage_key, original_name, check_status) VALUES ($1,$2,'a.pdf','ok')", [item.id, `k-${id}-${Math.random()}`]);
};

before(async () => { if (pool) await ensureSeed(pool); });
after(async () => { await pool?.end(); });

test('the whole path of a delivery order without a proof', { skip }, async () => {
  const o = await mk();
  await step(o.orderId, 'new');                                                              // → artwork
  // the artwork check is optional: no checked file is needed to go on
  assert.equal(await code(() => step(o.orderId, 'artwork')), 'PAYMENT_REQUIRED');             // unpaid orders do not go to print
  await markPaid(o.orderId);
  assert.deepEqual(await step(o.orderId, 'artwork'), { from: 'artwork', to: 'production' });   // proof and approved were skipped
  await step(o.orderId, 'production');                                                        // → ready
  assert.equal(await code(() => step(o.orderId, 'ready')), 'DRIVER_REQUIRED');
  await tx(db => assignDriver(db, worker, o.orderId, 1));
  await step(o.orderId, 'ready');                                                             // → delivery
  assert.equal(await stageOf(o.orderId), 'delivery');
  assert.equal((await q<{ status: string }>('SELECT status FROM shipments WHERE order_id = $1', [o.orderId]))[0].status, 'in_transit');
  await step(o.orderId, 'delivery');                                                          // → delivered (finalize)
  assert.equal(await stageOf(o.orderId), 'delivered');
  assert.equal(await code(() => step(o.orderId, 'delivered')), 'ALREADY_FINAL');
  const kinds = (await q<{ template: string }>('SELECT template FROM notifications WHERE order_id = $1 ORDER BY id', [o.orderId])).map(n => n.template);
  assert.deepEqual(kinds, ['order_ready', 'order_out_for_delivery', 'order_delivered']);
  assert.equal((await q('SELECT 1 FROM order_events WHERE order_id = $1 AND kind = \'stage_changed\'', [o.orderId])).length, 5);
});

test('a pickup order goes ready → delivered with no driver', { skip }, async () => {
  const o = await mk({ delivery: { method: 'pickup' } });
  await step(o.orderId, 'new'); await addCheckedFile(o.orderId); await markPaid(o.orderId);
  await step(o.orderId, 'artwork'); await step(o.orderId, 'production');
  assert.deepEqual(await step(o.orderId, 'ready'), { from: 'ready', to: 'delivered' });
});

test('employees move one step at a time; only the owner can skip, go back or override', { skip }, async () => {
  const o = await mk();
  assert.equal(await code(() => step(o.orderId, 'new', worker, { to: 'ready' })), 'FORBIDDEN');              // production is a required step
  assert.equal(await code(() => step(o.orderId, 'new', worker, { to: 'production' })), 'PAYMENT_REQUIRED');   // passing over the optional artwork check is allowed
  assert.equal(await code(() => step(o.orderId, 'new', worker, { override: true, note: 'x' })), 'FORBIDDEN');
  await step(o.orderId, 'new');
  assert.equal(await code(() => step(o.orderId, 'artwork', worker, { to: 'new' })), 'FORBIDDEN');   // no going back
  await step(o.orderId, 'artwork', owner, { to: 'new' });                                          // the owner can
  assert.equal(await stageOf(o.orderId), 'new');
  assert.equal(await code(() => step(o.orderId, 'new', owner, { to: 'ready' })), 'PAYMENT_REQUIRED');
  assert.equal(await code(() => step(o.orderId, 'new', owner, { to: 'ready', override: true })), 'NOTE_REQUIRED');
  await step(o.orderId, 'new', owner, { to: 'ready', override: true, note: 'cash customer, file collected in the shop' });
  assert.equal(await stageOf(o.orderId), 'ready');
  const ev = (await q<{ data: { overridden: string[] } }>("SELECT data FROM order_events WHERE order_id = $1 AND to_stage = 'ready'", [o.orderId]))[0];
  assert.ok(ev.data.overridden.includes('PAYMENT_REQUIRED'));   // the override is on the record
});

test('two people clicking the same order: the second one is told it already moved', { skip }, async () => {
  const o = await mk();
  await step(o.orderId, 'new');
  assert.equal(await code(() => step(o.orderId, 'new')), 'STALE_STAGE');
  assert.equal(await stageOf(o.orderId), 'artwork');
});

test('proof is optional per order: send, approve, or send back for changes', { skip }, async () => {
  const bag = { productId: 2, qty: 100, bag: { w: 25, h: 32, d: 10, paper: 'p230', handle: 'twisted' } };
  const o = await mk({ lines: [bag] });                                                       // the bag product requires a proof
  await step(o.orderId, 'new'); await addCheckedFile(o.orderId);
  assert.equal(await code(() => step(o.orderId, 'artwork', owner, { to: 'proof' })), 'PROOF_REQUIRED');   // the proof step itself needs a sent proof
  await tx(db => sendProof(db, worker, o.orderId, 'proofs/1.pdf'));
  assert.equal(await stageOf(o.orderId), 'proof');
  assert.equal(await code(() => tx(db => decideProof(db, { kind: 'customer', accessToken: 'wrong' }, o.orderId, 'approved'))), 'FORBIDDEN');
  assert.equal(await code(() => tx(db => decideProof(db, { kind: 'customer', accessToken: o.accessToken }, o.orderId, 'changes'))), 'NOTE_REQUIRED');
  await tx(db => decideProof(db, { kind: 'customer', accessToken: o.accessToken }, o.orderId, 'changes', 'Logo is too small'));
  assert.equal(await stageOf(o.orderId), 'artwork');                                          // back to artwork
  assert.equal((await tx(db => sendProof(db, worker, o.orderId, 'proofs/2.pdf'))).version, 2);
  await tx(db => decideProof(db, { kind: 'customer', accessToken: o.accessToken }, o.orderId, 'approved'));
  assert.equal(await stageOf(o.orderId), 'approved');
  assert.deepEqual((await q<{ template: string }>("SELECT template FROM notifications WHERE order_id = $1 AND template = 'proof_ready'", [o.orderId])).length, 2);
});

test('staff can ask for a proof on an order that had none', { skip }, async () => {
  const o = await mk();
  assert.equal((await q<{ proof_required: boolean }>('SELECT proof_required FROM orders WHERE id = $1', [o.orderId]))[0].proof_required, false);
  await step(o.orderId, 'new');
  await tx(db => sendProof(db, worker, o.orderId, 'proofs/x.pdf'));
  assert.equal((await q<{ proof_required: boolean }>('SELECT proof_required FROM orders WHERE id = $1', [o.orderId]))[0].proof_required, true);
});

test('cancelling: owner with a reason; customers only before work starts; employees never', { skip }, async () => {
  const a = await mk();
  assert.equal(await code(() => tx(db => cancelOrder(db, worker, a.orderId, 'x'))), 'FORBIDDEN');
  assert.equal(await code(() => tx(db => cancelOrder(db, owner, a.orderId))), 'NOTE_REQUIRED');
  assert.equal(await code(() => tx(db => cancelOrder(db, { kind: 'customer', accessToken: 'nope' }, a.orderId))), 'FORBIDDEN');
  assert.deepEqual(await tx(db => cancelOrder(db, { kind: 'customer', accessToken: a.accessToken }, a.orderId)), { refundDue: false });
  assert.equal(await stageOf(a.orderId), 'cancelled');
  assert.equal(await code(() => step(a.orderId, 'cancelled', owner)), 'ALREADY_FINAL');

  const b = await mk();
  await step(b.orderId, 'new');
  assert.equal(await code(() => tx(db => cancelOrder(db, { kind: 'customer', accessToken: b.accessToken }, b.orderId))), 'BAD_TRANSITION');   // work has started
  await markPaid(b.orderId);
  assert.deepEqual(await tx(db => cancelOrder(db, owner, b.orderId, 'customer called')), { refundDue: true });   // flagged for refund
});
