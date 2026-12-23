import type { Pool } from 'pg';
import type { Settings } from '../settings.ts';
import { withTx } from '../db/pool.ts';
import { settleFromGateway } from '../orderFlow.ts';
import { deemaCreate, deemaVerify, GatewayError, upaymentsCreate, upaymentsVerify, upaymentsVerifySession, type Fetcher, type Verdict } from './gateways.ts';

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

/**
 * While a payment is pending, `raw_webhook.tries` keeps what we can ask the gateway about later (link sessions, track ids).
 * It is replaced by the gateway's answer once the order is paid.
 */
type Try = { at: string; ref?: string; session?: string; track?: string };
const noteTry = (pool: Pool, paymentId: number, t: Omit<Try, 'at'>) => pool.query(
  `UPDATE payments SET raw_webhook = jsonb_build_object('tries', (
      SELECT jsonb_agg(x ORDER BY n) FROM (
        SELECT x, n FROM jsonb_array_elements(coalesce(raw_webhook->'tries', '[]'::jsonb) || $2::jsonb) WITH ORDINALITY AS e(x, n) ORDER BY n DESC LIMIT 20) last))
    WHERE id = $1 AND status = 'pending'`, [paymentId, JSON.stringify([{ at: new Date().toISOString(), ...t }])]);

/** A webhook we could not check (gateway busy). UPayments does not send it again, so remember the track id for checkPending. */
export async function rememberTrack(pool: Pool, reference: string, track: string): Promise<boolean> {
  const id = paymentIdOf(reference);
  if (!id || track.length > 80) return false;
  const p = (await pool.query<{ number: string }>("SELECT o.number FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.id = $1 AND p.gateway = 'upayments' AND p.status = 'pending'", [id])).rows[0];
  if (!p || !reference.startsWith(`${p.number}-${id}-`)) return false;
  await noteTry(pool, id, { track });
  return true;
}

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
  await pool.query("UPDATE payments SET gateway_ref = $2 WHERE id = $1 AND status = 'pending'", [p.id, reference]);
  await noteTry(pool, p.id, { ref: reference, session: out.remoteRef });
  return { url: out.url };
}

/**
 * Called from the return page and from the webhook. The caller's claims are not trusted: we ask the gateway ourselves
 * and check that the reference and the amount are ours.
 */
export async function confirmPayment(pool: Pool, settings: Settings, cfg: PaymentsConfig, gateway: 'upayments' | 'deema', claim: { reference?: string; trackId?: string; session?: string; orderNumber?: string }): Promise<{ result: 'paid' | 'failed' | 'pending'; orderId?: number }> {
  const keys = await settings.values(gateway);
  let payId = claim.reference ? paymentIdOf(claim.reference) : null;
  // UPayments' return URL carries a track id and our reference; Deema's webhook carries our merchant order id.
  let verdict: Verdict;
  if (gateway === 'upayments') {
    if (!claim.trackId && !claim.session) return { result: 'pending' };
    verdict = claim.trackId ? await upaymentsVerify(cfg.fetch, keys, claim.trackId) : await upaymentsVerifySession(cfg.fetch, keys, claim.session!);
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
    // Apple Pay KNET charges in steps of 10 fils (15.186 is charged as 15.190), so a difference under 10 fils is the same amount. Anything more is never accepted.
    if (verdict.amount == null || !(Math.abs(verdict.amount - Number(pay.amount)) < 0.0095)) {
      console.error('payment amount does not match', pay.number, gateway, 'charged', verdict.amount, 'expected', Number(pay.amount));
      return { result: 'pending' };
    }
    await withTx(pool, db => settleFromGateway(db, pay.order_id, gateway, verdict.raw));
    return { result: 'paid', orderId: pay.order_id };
  }
  return { result: verdict.failed ? 'failed' : 'pending', orderId: pay.order_id };
}

/**
 * Asks the gateways again about orders still waiting for payment, for customers who paid and closed the page.
 * `orderId` limits it to one order (before deleting it). `unreachable` counts questions that got no answer at all.
 */
export async function checkPending(pool: Pool, settings: Settings, cfg: PaymentsConfig, o: { orderId?: number; hours?: number; limit?: number } = {}) {
  const rows = (await pool.query<{ order_id: number; gateway: 'upayments' | 'deema'; number: string; tries: Try[] }>(
    `SELECT p.order_id, p.gateway, o.number, p.raw_webhook->'tries' AS tries FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE p.status = 'pending' AND p.gateway IN ('upayments', 'deema') AND jsonb_typeof(p.raw_webhook->'tries') = 'array'
        AND (p.raw_webhook->'tries'->-1->>'at')::timestamptz > now() - make_interval(hours => $1) AND ($2::bigint IS NULL OR p.order_id = $2)
      ORDER BY p.id DESC LIMIT $3`, [o.hours ?? 24, o.orderId ?? null, o.limit ?? 30])).rows;
  const paid: number[] = []; let unreachable = 0;
  const one = async (r: (typeof rows)[number]) => {
    for (const t of [...r.tries].reverse()) {
      const claim = r.gateway === 'deema' ? { reference: t.ref } : { trackId: t.track, session: t.session };
      if (!Object.values(claim).some(Boolean)) continue;
      try {
        if ((await confirmPayment(pool, settings, cfg, r.gateway, { ...claim, orderNumber: r.number })).result === 'paid') { paid.push(r.order_id); return; }
      } catch (e) {
        if (!(e instanceof GatewayError && e.status && e.status < 500 && e.status !== 429)) unreachable++;
        console.error('payment check failed', r.number, r.gateway, e instanceof Error ? e.message : e);
      }
    }
  };
  for (let i = 0; i < rows.length; i += 5) await Promise.all(rows.slice(i, i + 5).map(one));
  return { checked: rows.length, paid, unreachable };
}
