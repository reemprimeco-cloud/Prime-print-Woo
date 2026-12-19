// Order lifecycle against a real PostgreSQL (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder, type CreateOrderInput } from '../../src/orders.ts';
import { advance, cancelOrder, decideProof, sendProof, type Actor } from '../../src/orderFlow.ts';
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

test('the whole path of an order without a proof: received → in production → completed', { skip }, async () => {
  const o = await mk();
  assert.equal(await code(() => step(o.orderId, 'new')), 'PAYMENT_REQUIRED');                // unpaid orders do not go to print
  await markPaid(o.orderId);
  assert.deepEqual(await step(o.orderId, 'new'), { from: 'new', to: 'production' });          // proof and approved were skipped
  assert.deepEqual(await step(o.orderId, 'production'), { from: 'production', to: 'delivered' });   // no driver step: Prime Flow handles delivery
  assert.equal(await stageOf(o.orderId), 'delivered');
  assert.equal(await code(() => step(o.orderId, 'delivered')), 'ALREADY_FINAL');
  const kinds = (await q<{ template: string }>('SELECT template FROM notifications WHERE order_id = $1 ORDER BY id', [o.orderId])).map(n => n.template);
  assert.deepEqual(kinds, ['order_completed']);                                              // pickup and driver messages come from Prime Flow
  assert.equal((await q('SELECT 1 FROM order_events WHERE order_id = $1 AND kind = \'stage_changed\'', [o.orderId])).length, 2);
});

test('a pickup order has the same three stages', { skip }, async () => {
  const o = await mk({ delivery: { method: 'pickup' } });
  await markPaid(o.orderId);
  await step(o.orderId, 'new');
  assert.deepEqual(await step(o.orderId, 'production'), { from: 'production', to: 'delivered' });
});

test('employees move one step at a time; only the owner can skip, go back or override', { skip }, async () => {
  const o = await mk();
  assert.equal(await code(() => step(o.orderId, 'new', worker, { to: 'delivered' })), 'FORBIDDEN');          // production is a required step
  assert.equal(await code(() => step(o.orderId, 'new', worker, { to: 'production' })), 'PAYMENT_REQUIRED');
  assert.equal(await code(() => step(o.orderId, 'new', worker, { override: true, note: 'x' })), 'FORBIDDEN');
  await markPaid(o.orderId);
  await step(o.orderId, 'new');
  assert.equal(await code(() => step(o.orderId, 'production', worker, { to: 'new' })), 'FORBIDDEN');   // no going back
  await step(o.orderId, 'production', owner, { to: 'new' });                                        // the owner can
  assert.equal(await stageOf(o.orderId), 'new');

  const b = await mk();
  assert.equal(await code(() => step(b.orderId, 'new', owner, { to: 'delivered' })), 'PAYMENT_REQUIRED');
  assert.equal(await code(() => step(b.orderId, 'new', owner, { to: 'delivered', override: true })), 'NOTE_REQUIRED');
  await step(b.orderId, 'new', owner, { to: 'delivered', override: true, note: 'cash customer, paid in the shop' });
  assert.equal(await stageOf(b.orderId), 'delivered');
  const ev = (await q<{ data: { overridden: string[] } }>("SELECT data FROM order_events WHERE order_id = $1 AND to_stage = 'delivered'", [b.orderId]))[0];
  assert.ok(ev.data.overridden.includes('PAYMENT_REQUIRED'));   // the override is on the record
});

test('two people clicking the same order: the second one is told it already moved', { skip }, async () => {
  const o = await mk();
  await markPaid(o.orderId);
  await step(o.orderId, 'new');
  assert.equal(await code(() => step(o.orderId, 'new')), 'STALE_STAGE');
  assert.equal(await stageOf(o.orderId), 'production');
});

test('proof is optional per order: send, approve, or send back for changes', { skip }, async () => {
  const bag = { productId: 2, qty: 100, bag: { w: 25, h: 32, d: 10, paper: 'p230', handle: 'twisted' } };
  const o = await mk({ lines: [bag] });                                                       // the bag product requires a proof
  await addCheckedFile(o.orderId);
  assert.equal(await code(() => step(o.orderId, 'new', owner, { to: 'proof' })), 'PROOF_REQUIRED');   // the proof step itself needs a sent proof
  await tx(db => sendProof(db, worker, o.orderId, 'proofs/1.pdf'));
  assert.equal(await stageOf(o.orderId), 'proof');
  assert.equal(await code(() => tx(db => decideProof(db, { kind: 'customer', accessToken: 'wrong' }, o.orderId, 'approved'))), 'FORBIDDEN');
  assert.equal(await code(() => tx(db => decideProof(db, { kind: 'customer', accessToken: o.accessToken }, o.orderId, 'changes'))), 'NOTE_REQUIRED');
  await tx(db => decideProof(db, { kind: 'customer', accessToken: o.accessToken }, o.orderId, 'changes', 'Logo is too small'));
  assert.equal(await stageOf(o.orderId), 'new');                                              // back to Received until the next proof
  assert.equal((await tx(db => sendProof(db, worker, o.orderId, 'proofs/2.pdf'))).version, 2);
  await tx(db => decideProof(db, { kind: 'customer', accessToken: o.accessToken }, o.orderId, 'approved'));
  assert.equal(await stageOf(o.orderId), 'approved');
  assert.deepEqual((await q<{ template: string }>("SELECT template FROM notifications WHERE order_id = $1 AND template = 'proof_ready'", [o.orderId])).length, 2);
});

test('staff can ask for a proof on an order that had none', { skip }, async () => {
  const o = await mk();
  assert.equal((await q<{ proof_required: boolean }>('SELECT proof_required FROM orders WHERE id = $1', [o.orderId]))[0].proof_required, false);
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
  await markPaid(b.orderId);
  await step(b.orderId, 'new');
  assert.equal(await code(() => tx(db => cancelOrder(db, { kind: 'customer', accessToken: b.accessToken }, b.orderId))), 'BAD_TRANSITION');   // work has started
  assert.deepEqual(await tx(db => cancelOrder(db, owner, b.orderId, 'customer called')), { refundDue: true });   // flagged for refund
});
