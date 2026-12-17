import type { Pool } from 'pg';
import type { Settings } from '../settings.ts';
import { withTx } from '../db/pool.ts';
import { settleFromGateway } from '../orderFlow.ts';
import { deemaCreate, deemaVerify, GatewayError, upaymentsCreate, upaymentsVerify, type Fetcher, type Verdict } from './gateways.ts';

export type PaymentsConfig = { publicUrl: string; apiUrl: string; fetch: Fetcher };   // publicUrl: the storefront; apiUrl: where this API is reached from outside

/** Deema's minimum order for this merchant account (KWD). */
export const DEEMA_MIN_KWD = 50;
type PayRow = { id: number; order_id: number; gateway: string; method: 'knet' | 'card' | 'deema'; amount: string | number; status: string; number: string; stage: string; access_token: string; name: string; email: string | null; phone: string | null; lang: string | null };
const loadPending = async (pool: Pool, orderId: number) => (await pool.query<PayRow>(
  `SELECT p.id, p.order_id, p.gateway, p.method, p.amount, p.status, o.number, o.stage, o.access_token, o.contact_name AS name,
          coalesce(o.guest_email::text, c.email::text) AS email, coalesce(o.contact_phone, c.phone) AS phone, c.language AS lang
     FROM payments p JOIN orders o ON o.id = p.order_id LEFT JOIN customers c ON c.id = o.customer_id
    WHERE p.order_id = $1 ORDER BY p.id DESC LIMIT 1`, [orderId])).rows[0];

/** The attempt reference we hand to the gateway: order number, payment id and a counter. It carries the payment id back to us. */
const refFor = (number: string, paymentId: number) => `${number}-${paymentId}-${Date.now().toString(36)}`;
const paymentIdOf = (ref: string) => { const m = /-(\d+)-[a-z0-9]+$/.exec(ref); return m ? Number(m[1]) : null; };

export async function startPayment(pool: Pool, settings: Settings, cfg: PaymentsConfig, orderId: number): Promise<{ url: string }> {
  const p = await loadPending(pool, orderId);
  if (!p) throw new GatewayError('Order not found', 'none');
  if (p.status !== 'pending') throw new GatewayError('This order is already paid', p.gateway);
  if (p.stage === 'cancelled') throw new GatewayError('This order was cancelled', p.gateway);
  if (!p.email) throw new GatewayError('This order has no email address', p.gateway);
  const reference = refFor(p.number, p.id);
  const q = `?order=${encodeURIComponent(p.number)}&token=${encodeURIComponent(p.access_token)}`;
  const base = `${cfg.apiUrl}/payments/${p.gateway}`;
  const input = {
    reference, orderNumber: p.number, amount: Number(p.amount), description: `Prime Printing order ${p.number}`,
    customer: { name: p.name || 'Customer', email: p.email, phone: p.phone ?? '' }, lang: (p.lang === 'en' ? 'en' : 'ar') as 'ar' | 'en', method: p.method,
    returnUrl: `${base}/return${q}&ok=1`, cancelUrl: `${base}/return${q}&ok=0`, notifyUrl: `${base}/webhook`,
  };
  if (p.gateway === 'deema' && Number(p.amount) < DEEMA_MIN_KWD) throw new GatewayError(`Deema is available for orders of ${DEEMA_MIN_KWD} KWD or more`, 'deema');
  const keys = await settings.values(p.gateway);
  const out = p.gateway === 'deema' ? await deemaCreate(cfg.fetch, keys, input) : await upaymentsCreate(cfg.fetch, keys, input);
  await pool.query('UPDATE payments SET gateway_ref = $2 WHERE id = $1 AND status = $3', [p.id, reference, 'pending']);
  return { url: out.url };
}

/**
 * Called from the return page and from the webhook. The caller's claims are not trusted: we ask the gateway ourselves
 * and check that the reference and the amount are ours.
 */
export async function confirmPayment(pool: Pool, settings: Settings, cfg: PaymentsConfig, gateway: 'upayments' | 'deema', claim: { reference?: string; trackId?: string; orderNumber?: string }): Promise<{ result: 'paid' | 'failed' | 'pending'; orderId?: number }> {
  const keys = await settings.values(gateway);
  let payId = claim.reference ? paymentIdOf(claim.reference) : null;
  // UPayments' return URL carries a track id and our reference; Deema's webhook carries our merchant order id.
  let verdict: Verdict;
  if (gateway === 'upayments') {
    if (!claim.trackId) return { result: 'pending' };
    verdict = await upaymentsVerify(cfg.fetch, keys, claim.trackId);
    payId = verdict.reference ? paymentIdOf(verdict.reference) : payId;
  } else {
    if (!claim.reference) return { result: 'pending' };
    verdict = await deemaVerify(cfg.fetch, keys, claim.reference);
  }
  if (!payId || !verdict.reference) return { result: 'pending' };
  const pay = (await pool.query<{ id: number; order_id: number; amount: string; number: string; gateway: string }>(
    'SELECT p.id, p.order_id, p.amount, o.number, p.gateway FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.id = $1', [payId])).rows[0];
  if (!pay || pay.gateway !== gateway || !verdict.reference.startsWith(`${pay.number}-${pay.id}-`)) return { result: 'pending' };
  if (claim.orderNumber && claim.orderNumber !== pay.number) return { result: 'pending' };
  if (verdict.paid) {
    if (verdict.amount == null || Math.abs(verdict.amount - Number(pay.amount)) > 0.0005) return { result: 'pending' };   // an amount that does not match is never accepted
    await withTx(pool, db => settleFromGateway(db, pay.order_id, gateway, verdict.raw));
    return { result: 'paid', orderId: pay.order_id };
  }
  return { result: verdict.failed ? 'failed' : 'pending', orderId: pay.order_id };
}
