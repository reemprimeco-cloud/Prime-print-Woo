import { returnStock, takeStock } from './stock.ts';
import type { Db } from './db/types.ts';
import { can, type Role } from './auth/permissions.ts';
import { flowFor, isFinal, nextStage, type Stage } from './flow.ts';

export type FlowErrorCode = 'FORBIDDEN' | 'NOT_FOUND' | 'STALE_STAGE' | 'BAD_TRANSITION' | 'ALREADY_FINAL' | 'PAYMENT_REQUIRED' | 'ARTWORK_NOT_READY' | 'DRIVER_REQUIRED' | 'PROOF_REQUIRED' | 'NOTE_REQUIRED';
export class FlowError extends Error {
  code: FlowErrorCode;
  constructor(code: FlowErrorCode, message: string) { super(message); this.code = code; }
}
export type Actor = { kind: 'staff'; id: number; role: Role } | { kind: 'customer'; id?: number | null; accessToken?: string };

type OrderRow = { id: number; number: string; stage: Stage; customer_id: number | null; access_token: string; proof_required: boolean; proof_status: string; delivery_method: 'delivery' | 'pickup' | 'digital'; total: number; whatsapp_optin: boolean };
const lock = async (db: Db, orderId: number) => {
  const o = (await db.query<OrderRow>('SELECT id, number, stage, customer_id, access_token, proof_required, proof_status, delivery_method, total, whatsapp_optin FROM orders WHERE id = $1 FOR UPDATE', [orderId])).rows[0];
  if (!o) throw new FlowError('NOT_FOUND', 'Order not found');
  return o;
};
const owns = (a: Actor, o: OrderRow) => a.kind === 'customer' && ((a.id != null && a.id === o.customer_id) || (!!a.accessToken && a.accessToken === o.access_token));
const staff = (a: Actor) => { if (a.kind !== 'staff') throw new FlowError('FORBIDDEN', 'Staff only'); return a; };

async function event(db: Db, o: OrderRow, a: Actor, kind: string, extra: { from?: Stage; to?: Stage; note?: string; data?: unknown } = {}) {
  await db.query('INSERT INTO order_events (order_id, actor_staff, actor_customer, kind, from_stage, to_stage, note, data) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
    [o.id, a.kind === 'staff' ? a.id : null, a.kind === 'customer' ? a.id ?? null : null, kind, extra.from ?? null, extra.to ?? null, extra.note ?? null, extra.data ? JSON.stringify(extra.data) : null]);
}
/** Queues a message for the customer. Sending is a separate job; this only records what must go out, in the customer's language. */
async function notify(db: Db, o: OrderRow, template: string, push = true) {
  const lang = o.customer_id ? (await db.query<{ language: 'ar' | 'en' }>('SELECT language FROM customers WHERE id = $1', [o.customer_id])).rows[0]?.language ?? 'ar' : 'ar';
  await db.query("INSERT INTO notifications (customer_id, order_id, channel, template, language) VALUES ($1,$2,$3,$4,$5)", [o.customer_id, o.id, o.whatsapp_optin ? 'whatsapp' : 'email', template, lang]);
  if (!push) return;
  // and a push to the Prime iPhone app, when the order (or its customer) has a phone that allowed notifications
  const phone = (await db.query('SELECT 1 FROM push_devices d WHERE d.id IN (SELECT device_id FROM order_push_devices WHERE order_id = $1) OR ($2::bigint IS NOT NULL AND d.customer_id = $2) LIMIT 1', [o.id, o.customer_id])).rowCount;
  if (phone) await db.query("INSERT INTO notifications (customer_id, order_id, channel, template, language) VALUES ($1,$2,'push',$3,$4)", [o.customer_id, o.id, template, lang]);
}
// Prime Flow tells the customer when to pick up and when the driver is coming; the store only sends the review request, a day after the order is completed (see mailer.ts).
const STAGE_MESSAGE: Partial<Record<Stage, string>> = { delivered: 'order_completed' };

const isPaid = async (db: Db, o: OrderRow) =>
  Number((await db.query<{ s: number | null }>("SELECT sum(amount_kwd) AS s FROM payments WHERE order_id = $1 AND status IN ('paid','partially_refunded')", [o.id])).rows[0].s ?? 0) >= o.total - 0.0005;

/**
 * Moves an order to its next stage (or, for the owner, to another stage of its flow).
 * `expectedStage` is what the staff member saw on screen: if someone else moved the order meanwhile, nothing changes (STALE_STAGE).
 * An employee can only go one step forward. The owner can also go back, and can override a guard with `override` + a note.
 */
export async function advance(db: Db, actor: Actor, orderId: number, opts: { expectedStage: Stage; to?: Stage; note?: string; override?: boolean }) {
  const a = staff(actor);
  if (!can(a.role, 'orders.update')) throw new FlowError('FORBIDDEN', 'You cannot change orders');
  const o = await lock(db, orderId);
  if (o.stage !== opts.expectedStage) throw new FlowError('STALE_STAGE', `Order is now ${o.stage}`);
  if (isFinal(o.stage)) throw new FlowError('ALREADY_FINAL', 'This order is closed');
  const flow = flowFor({ proofRequired: o.proof_required, deliveryMethod: o.delivery_method });
  const cur = flow.indexOf(o.stage);
  if (cur < 0) throw new FlowError('BAD_TRANSITION', `An order at "${o.stage}" cannot be moved this way`);
  const target = opts.to ?? nextStage({ stage: o.stage, proofRequired: o.proof_required, deliveryMethod: o.delivery_method });
  if (!target || !flow.includes(target) || target === o.stage) throw new FlowError('BAD_TRANSITION', 'That step is not part of this order');
  const ti = flow.indexOf(target);
  // Artwork check, proof sent and approved are optional: anyone may pass over them. Employees otherwise move one required step forward.
  const OPTIONAL: Stage[] = ['artwork', 'proof', 'approved'];
  if (a.role === 'employee' && (ti <= cur || flow.slice(cur + 1, ti).some(s => !OPTIONAL.includes(s)))) throw new FlowError('FORBIDDEN', 'Employees move an order one step forward');
  const wantsOverride = !!opts.override;
  if (wantsOverride && !can(a.role, 'orders.override')) throw new FlowError('FORBIDDEN', 'Only the owner can override');
  if (wantsOverride && !opts.note?.trim()) throw new FlowError('NOTE_REQUIRED', 'Say why you are overriding');

  const overridden: string[] = [];
  const guard = async (ok: boolean, code: FlowErrorCode, msg: string) => { if (ok) return; if (wantsOverride) { overridden.push(code); return; } throw new FlowError(code, msg); };
  if (ti > cur) {
    const crosses = (s: Stage) => flow.indexOf(s) > cur && flow.indexOf(s) <= ti;
    // Optional steps are only checked when the order is put INTO them. Passing over them is free, with one exception:
    // a proof that was sent and is still waiting for the customer's answer holds printing (the owner can override).
    if (target === 'proof') await guard(!!(await db.query('SELECT 1 FROM proofs WHERE order_id = $1', [o.id])).rows[0], 'PROOF_REQUIRED', 'Send the proof first');
    if (target === 'approved') await guard(o.proof_status === 'approved', 'PROOF_REQUIRED', 'The proof is not approved yet');
    if (crosses('production') && (o.proof_status === 'sent' || o.proof_status === 'changes')) await guard(false, 'PROOF_REQUIRED', 'A proof was sent and the customer has not approved it yet');
    if (crosses('production')) await guard(await isPaid(db, o), 'PAYMENT_REQUIRED', 'The order is not paid yet');
    if (crosses('delivery')) await guard(!!(await db.query('SELECT 1 FROM shipments WHERE order_id = $1 AND driver_id IS NOT NULL', [o.id])).rows[0], 'DRIVER_REQUIRED', 'Assign a driver first');
  }
  await db.query('UPDATE orders SET stage = $2 WHERE id = $1', [o.id, target]);
  if (target === 'delivery') await db.query("UPDATE shipments SET status = 'in_transit', shipped_at = now() WHERE order_id = $1", [o.id]);
  if (target === 'delivered') await db.query("UPDATE shipments SET status = 'delivered', delivered_at = now() WHERE order_id = $1", [o.id]);
  await event(db, o, a, 'stage_changed', { from: o.stage, to: target, note: opts.note, data: overridden.length ? { overridden } : undefined });
  if (STAGE_MESSAGE[target] && ti > cur) await notify(db, o, STAGE_MESSAGE[target]!);
  return { from: o.stage, to: target };
}

export type PrimeFlowStatus = 'ready_pickup' | 'ready_delivery' | 'done' | 'closed';
const PF_NOTE: Record<PrimeFlowStatus, string> = { ready_pickup: 'Prime Flow: ready for pickup', ready_delivery: 'Prime Flow: ready for delivery', done: 'Prime Flow: handed to the customer', closed: 'Prime Flow: marked completed' };
/**
 * Prime Flow says how far the job is. Any of these takes an order that is in production to Completed, once.
 * - ready_pickup / ready_delivery: the customer is told it is READY, not finished (they do not have it in their hands yet).
 * - done (collected or delivered): the review request is queued, once.
 * - closed (tidied off the board): nobody is told.
 * An order that is cancelled, back in Received, or was never sent to Prime Flow is left alone.
 */
export async function completeFromPrimeFlow(db: Db, number: string, status: PrimeFlowStatus): Promise<{ moved: boolean; stage: Stage } | null> {
  const id = (await db.query<{ id: number }>('SELECT o.id FROM orders o JOIN primeflow_sync s ON s.order_id = o.id WHERE o.number = $1 AND NOT o.is_test', [number])).rows[0]?.id;
  if (!id) return null;
  const o = await lock(db, id);
  const moved = o.stage === 'production';
  if (!moved && o.stage !== 'delivered') return { moved, stage: o.stage };
  if (moved) {
    await db.query("UPDATE orders SET stage = 'delivered' WHERE id = $1", [o.id]);
    await db.query("UPDATE shipments SET status = 'delivered', delivered_at = now() WHERE order_id = $1", [o.id]);
    await db.query("INSERT INTO order_events (order_id, kind, from_stage, to_stage, note, data) VALUES ($1,'stage_changed','production','delivered',$2,$3)", [o.id, PF_NOTE[status], JSON.stringify({ source: 'primeflow', status })]);
  }
  if (moved && status === 'ready_pickup') await notify(db, o, 'order_ready_pickup');
  if (moved && status === 'ready_delivery') await notify(db, o, 'order_ready_delivery');
  if (status === 'done' && !(await db.query("SELECT 1 FROM notifications WHERE order_id = $1 AND template = 'order_completed' LIMIT 1", [o.id])).rows[0]) await notify(db, o, 'order_completed');
  return { moved, stage: 'delivered' };
}

/** Assigns one of the shop's own drivers (Kuwait delivery). Required before an order can go out. */
export async function assignDriver(db: Db, actor: Actor, orderId: number, driverId: number) {
  const a = staff(actor);
  if (!can(a.role, 'orders.update')) throw new FlowError('FORBIDDEN', 'You cannot change orders');
  const o = await lock(db, orderId);
  if (o.delivery_method !== 'delivery') throw new FlowError('BAD_TRANSITION', 'This order is picked up from the shop');
  if (isFinal(o.stage)) throw new FlowError('ALREADY_FINAL', 'This order is closed');
  const d = (await db.query<{ id: number }>('SELECT id FROM drivers WHERE id = $1 AND active', [driverId])).rows[0];
  if (!d) throw new FlowError('NOT_FOUND', 'Driver not found');
  const carrier = (await db.query<{ id: number }>("SELECT id FROM carriers WHERE key = 'own_drivers'")).rows[0];
  const existing = (await db.query<{ id: number }>('SELECT id FROM shipments WHERE order_id = $1 ORDER BY id LIMIT 1', [o.id])).rows[0];
  if (existing) await db.query('UPDATE shipments SET driver_id = $2 WHERE id = $1', [existing.id, driverId]);
  else await db.query("INSERT INTO shipments (order_id, carrier_id, driver_id) VALUES ($1,$2,$3)", [o.id, carrier.id, driverId]);
  await event(db, o, a, 'driver_assigned', { data: { driverId } });
}

/** Staff sends a proof for the customer to approve. Works on any order: it switches proof on for this order if it was off. */
export async function sendProof(db: Db, actor: Actor, orderId: number, storageKey: string) {
  const a = staff(actor);
  if (!can(a.role, 'orders.update')) throw new FlowError('FORBIDDEN', 'You cannot change orders');
  const o = await lock(db, orderId);
  if (!['new', 'artwork', 'proof', 'approved'].includes(o.stage)) throw new FlowError('BAD_TRANSITION', 'A proof is sent before production starts');
  const v = (await db.query<{ v: number }>('SELECT coalesce(max(version), 0) + 1 AS v FROM proofs WHERE order_id = $1', [o.id])).rows[0].v;
  await db.query("INSERT INTO proofs (order_id, version, storage_key, status) VALUES ($1,$2,$3,'sent')", [o.id, v, storageKey]);
  await db.query("UPDATE orders SET proof_required = true, proof_status = 'sent', stage = 'new' WHERE id = $1", [o.id]);
  await event(db, o, a, 'proof_sent', { from: o.stage, to: 'new', data: { version: v } });   // the order stays in Received; printing is held until the customer answers
  await notify(db, o, 'proof_ready');
  return { version: v };
}

/** The customer approves the proof or asks for changes. Staff can record the decision on the customer's behalf (for example from WhatsApp). */
export async function decideProof(db: Db, actor: Actor, orderId: number, decision: 'approved' | 'changes', comment?: string) {
  const o = await lock(db, orderId);
  if (actor.kind === 'customer' ? !owns(actor, o) : !can(actor.role, 'orders.update')) throw new FlowError('FORBIDDEN', 'You cannot decide this proof');
  if (o.proof_status !== 'sent' || !['new', 'artwork', 'proof'].includes(o.stage)) throw new FlowError('BAD_TRANSITION', 'There is no proof waiting for a decision');
  if (decision === 'changes' && !comment?.trim()) throw new FlowError('NOTE_REQUIRED', 'Say what should change');
  await db.query("UPDATE proofs SET status = $2, customer_comment = $3, decided_at = now() WHERE order_id = $1 AND version = (SELECT max(version) FROM proofs WHERE order_id = $1)", [o.id, decision, comment ?? null]);
  const to: Stage = 'new';
  await db.query('UPDATE orders SET proof_status = $2, stage = $3 WHERE id = $1', [o.id, decision, to]);
  await event(db, o, actor, decision === 'approved' ? 'proof_approved' : 'proof_changes', { from: o.stage, to, note: comment, data: actor.kind === 'staff' ? { onBehalfOfCustomer: true } : undefined });
}

/** Owner cancels any open order. A customer can cancel their own order only while it is still Received. */
export async function cancelOrder(db: Db, actor: Actor, orderId: number, reason?: string) {
  const o = await lock(db, orderId);
  if (isFinal(o.stage)) throw new FlowError('ALREADY_FINAL', 'This order is closed');
  if (actor.kind === 'staff') {
    if (!can(actor.role, 'orders.cancel')) throw new FlowError('FORBIDDEN', 'You cannot cancel orders');
    if (!reason?.trim()) throw new FlowError('NOTE_REQUIRED', 'Say why the order is cancelled');
  } else {
    if (!owns(actor, o)) throw new FlowError('FORBIDDEN', 'This is not your order');
    if (o.stage !== 'new') throw new FlowError('BAD_TRANSITION', 'We have started on this order. Contact us to cancel.');
  }
  const paid = await isPaid(db, o);
  await returnStock(db, o.id);
  await db.query("UPDATE orders SET stage = 'cancelled', cancelled_at = now() WHERE id = $1", [o.id]);
  await event(db, o, actor, 'cancelled', { from: o.stage, to: 'cancelled', note: reason, data: paid ? { refundDue: true } : undefined });
  return { refundDue: paid };
}

async function settle(db: Db, o: OrderRow, a: Actor, kind: string, note: string | null) {
  const r = await db.query("UPDATE payments SET status = 'paid', paid_at = now() WHERE order_id = $1 AND status = 'pending'", [o.id]);
  if (!r.rowCount) throw new FlowError('BAD_TRANSITION', 'There is no pending payment on this order');
  await event(db, o, a, kind, { note: note ?? undefined });
  for (const s of await takeStock(db, o.id)) await event(db, o, a, 'stock_short', { note: `Sold ${s.sold} × ${s.name}, but only ${s.had} were left in stock` });
  // Paid downloads get their links now. An order of downloads only is complete as soon as it is paid.
  await db.query(
    `INSERT INTO downloads (order_item_id, max_downloads, expires_at)
     SELECT i.id, coalesce((p.digital->>'downloadLimit')::int, 5), now() + make_interval(days => coalesce((p.digital->>'expiryDays')::int, 30))
       FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = $1 AND p.kind = 'digital'
     ON CONFLICT (order_item_id) DO NOTHING`, [o.id]);
  const sent = await handOverDownloads(db, o, a);
  // an order of downloads only gets one email: its file (with the invoice). Everything else starts with "we received your order".
  if (!(sent && o.delivery_method === 'digital')) await notify(db, o, 'payment_received');
}

/**
 * The buyer's files: queues the email that carries them (link and copy) and completes an order of downloads only.
 * Waits while a bought file has not been uploaded in the back office yet: the order stays in Received, and `releaseDownloads` finishes it later.
 */
async function handOverDownloads(db: Db, o: OrderRow, a: Actor): Promise<boolean> {
  const n = (await db.query<{ all: number; ready: number; told: boolean }>(
    `SELECT count(*)::int AS all, count(p.digital->>'storageKey')::int AS ready, EXISTS (SELECT 1 FROM notifications WHERE order_id = $1 AND template = 'download_ready') AS told
       FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = $1 AND p.kind = 'digital'`, [o.id])).rows[0];
  if (!n || !n.all || n.ready < n.all) return false;
  if (!n.told) await notify(db, o, 'download_ready');
  if (o.delivery_method === 'digital' && o.stage === 'new') {
    await db.query("UPDATE orders SET stage = 'delivered' WHERE id = $1", [o.id]);
    await event(db, o, a, 'stage_changed', { from: o.stage, to: 'delivered', note: 'Download links issued' });
    await notify(db, o, 'order_completed', false);   // the review request, a day later (the phone was just told about the file)
  }
  return true;
}

/** The file of a digital product was just uploaded: paid orders that were waiting for it (also one that staff completed by hand) get their email now. Returns how many. */
export async function releaseDownloads(db: Db, actor: Actor, productId: number): Promise<number> {
  const ids = (await db.query<{ id: number }>(
    `SELECT DISTINCT o.id FROM orders o JOIN order_items i ON i.order_id = o.id JOIN downloads d ON d.order_item_id = i.id
      WHERE i.product_id = $1 AND o.stage <> 'cancelled' AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.order_id = o.id AND n.template = 'download_ready') ORDER BY o.id LIMIT 200`, [productId])).rows;
  let n = 0;
  for (const { id } of ids) {
    // the days to download start now, not on the day it was paid
    await db.query(`UPDATE downloads d SET expires_at = now() + make_interval(days => coalesce((p.digital->>'expiryDays')::int, 30)) FROM order_items i JOIN products p ON p.id = i.product_id WHERE d.order_item_id = i.id AND i.order_id = $1`, [id]);
    if (await handOverDownloads(db, await lock(db, id), actor)) n++;
  }
  return n;
}

/** The owner records a payment received outside the gateway (cash, bank transfer, or a gateway fix). A reason is required. */
export async function markPaid(db: Db, actor: Actor, orderId: number, note: string) {
  const a = staff(actor);
  if (!can(a.role, 'payments.update')) throw new FlowError('FORBIDDEN', 'Only the owner records payments');
  if (!note?.trim()) throw new FlowError('NOTE_REQUIRED', 'Say how the payment was received');
  const o = await lock(db, orderId);
  if (o.stage === 'cancelled') throw new FlowError('ALREADY_FINAL', 'This order is cancelled');
  await settle(db, o, a, 'payment_recorded', note);
}

/** TEST SITE ONLY: stands in for the payment gateway so the whole order path can be tried. The HTTP route exists only when testMode is on. */
export async function simulatePaid(db: Db, orderId: number) {
  const o = await lock(db, orderId);
  if (o.stage === 'cancelled') throw new FlowError('ALREADY_FINAL', 'This order is cancelled');
  await settle(db, o, { kind: 'customer' }, 'payment_test', 'Test payment (no money moved)');
}

/**
 * The gateway has confirmed (by asking the gateway itself) that the money arrived. Safe to call twice: the second call finds nothing pending.
 * Returns false when there was nothing to settle (already paid).
 */
export async function settleFromGateway(db: Db, orderId: number, gateway: string, info: unknown): Promise<boolean> {
  const o = await lock(db, orderId);
  await db.query("UPDATE payments SET raw_webhook = $2 WHERE order_id = $1 AND status = 'pending' AND gateway = $3", [o.id, JSON.stringify(info), gateway]);
  if (o.stage === 'cancelled') {   // money arrived for an order that was cancelled: keep the record, tell staff to refund
    const r = await db.query("UPDATE payments SET status = 'paid', paid_at = now() WHERE order_id = $1 AND status = 'pending' AND gateway = $2", [o.id, gateway]);
    if (r.rowCount) await event(db, o, { kind: 'customer' }, 'payment_on_cancelled', { note: `Paid through ${gateway} after the order was cancelled. Refund due.`, data: { refundDue: true } });
    return false;
  }
  const r = await db.query("SELECT 1 FROM payments WHERE order_id = $1 AND status = 'pending' AND gateway = $2", [o.id, gateway]);
  if (!r.rowCount) return false;
  await settle(db, o, { kind: 'customer' }, 'payment_received', `Paid through ${gateway}`);
  return true;
}
