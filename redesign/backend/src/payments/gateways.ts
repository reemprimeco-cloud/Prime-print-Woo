import { createHmac } from 'node:crypto';

/** Thin clients for the two gateways. Each takes `fetch` so tests never touch the network. */
export type Fetcher = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

export class GatewayError extends Error {
  gateway: string; status?: number;
  constructor(message: string, gateway: string, status?: number) { super(message); this.gateway = gateway; this.status = status; }
}

export type CheckoutInput = {
  reference: string;                 // our id for this attempt, echoed back by the gateway
  orderNumber: string; amount: number; description: string;
  customer: { name: string; email: string; phone: string };
  lang: 'ar' | 'en'; method: 'knet' | 'card' | 'deema';
  returnUrl: string; cancelUrl: string; notifyUrl: string;
};
export type Checkout = { url: string; remoteRef?: string };
export type Verdict = { paid: boolean; failed: boolean; amount?: number; reference?: string; raw: unknown };

const kwd = (n: number) => Number(n.toFixed(3));

// ───────────── UPayments ─────────────
export type UPaymentsKeys = { mode?: string; api_key?: string; api_secret?: string; page?: string };
const upBase = (k: UPaymentsKeys) => (k.mode === 'live' ? 'https://apiv2api.upayments.com' : 'https://sandboxapi.upayments.com');
function upHeaders(k: UPaymentsKeys, method: string, path: string, body: string): Record<string, string> {
  const h: Record<string, string> = { Authorization: `Bearer ${k.api_key}`, Accept: 'application/json', 'Content-Type': 'application/json' };
  if (k.api_secret) {   // HMAC: timestamp + METHOD + path after /api/v1/ + raw body
    const ts = String(Math.floor(Date.now() / 1000));
    h['X-Timestamp'] = ts;
    h['X-Signature'] = createHmac('sha256', k.api_secret).update(ts + method + path + body).digest('base64');
  }
  return h;
}
export async function upaymentsCreate(f: Fetcher, k: UPaymentsKeys, i: CheckoutInput): Promise<Checkout> {
  if (!k.api_key) throw new GatewayError('UPayments is not set up yet', 'upayments');
  const body = JSON.stringify({
    products: [{ name: `Order ${i.orderNumber}`.slice(0, 250), description: i.description.slice(0, 250), price: kwd(i.amount), quantity: 1 }],
    order: { id: i.reference.slice(0, 40), reference: i.reference.slice(0, 250), description: i.description.slice(0, 480), currency: 'KWD', amount: kwd(i.amount) },
    ...(k.page === 'whitelabel' ? { paymentGateway: { src: i.method === 'card' ? 'cc' : 'knet' } } : {}),
    language: i.lang, reference: { id: i.reference.slice(0, 35) },
    customer: { uniqueId: i.customer.email.slice(0, 50), name: i.customer.name.slice(0, 50), email: i.customer.email.slice(0, 50), mobile: i.customer.phone.replace(/[^+\d]/g, '').slice(0, 15) },
    returnUrl: i.returnUrl, cancelUrl: i.cancelUrl, notificationUrl: i.notifyUrl, paymentLinkExpiryInMinutes: 60,
  });
  const r = await f(`${upBase(k)}/api/v1/charge`, { method: 'POST', headers: upHeaders(k, 'POST', 'charge', body), body });
  const j = await r.json().catch(() => null);
  const link = j?.data?.link ?? j?.data?.payment_url;
  if (!r.ok || !j?.status || typeof link !== 'string') throw new GatewayError(`UPayments refused the payment request${j?.message ? `: ${String(j.message).slice(0, 120)}` : ''}`, 'upayments', r.status);
  const session = j.data?.session_id ?? (() => { try { return new URL(link).searchParams.get('session_id'); } catch { return null; } })();   // lets us ask about this attempt later, even if the customer never comes back
  if (!session) console.error('upayments: no session id in the answer; keys:', Object.keys(j.data ?? {}).join(','));
  return { url: link, remoteRef: session ? String(session) : undefined };
}
/** Always asks UPayments itself; the webhook and the return URL only say where to look. */
export async function upaymentsVerify(f: Fetcher, k: UPaymentsKeys, trackId: string): Promise<Verdict> {
  if (!k.api_key) throw new GatewayError('UPayments is not set up yet', 'upayments');
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(trackId)) throw new GatewayError('Bad payment reference', 'upayments');
  return upaymentsStatus(f, k, `get-payment-status/${trackId}`);
}
/** The same question by the session of the payment link: works without the customer or a webhook. */
export async function upaymentsVerifySession(f: Fetcher, k: UPaymentsKeys, session: string): Promise<Verdict> {
  if (!k.api_key) throw new GatewayError('UPayments is not set up yet', 'upayments');
  return upaymentsStatus(f, k, `get-payment-status?session_id=${encodeURIComponent(session)}`);
}
async function upaymentsStatus(f: Fetcher, k: UPaymentsKeys, path: string): Promise<Verdict> {
  const r = await f(`${upBase(k)}/api/v1/${path}`, { method: 'GET', headers: upHeaders(k, 'GET', path, '') });
  const j = await r.json().catch(() => null);
  const t = j?.data?.transaction;
  if (!r.ok || !j?.status || !t) throw new GatewayError('Could not read the payment status', 'upayments', r.status);
  const result = String(t.result ?? '').toUpperCase();
  const waiting = String(t.status ?? '').toUpperCase() === 'PENDING';   // the customer is still on the payment page: UPayments already says NOT CAPTURED
  return {
    paid: result === 'CAPTURED', failed: !waiting && ['NOT CAPTURED', 'CANCELED', 'CANCELLED', 'FAILED', 'DENIED', 'DECLINED', 'HOST TIMEOUT'].includes(result),
    amount: t.total_price != null ? Number(t.total_price) : undefined, reference: t.merchant_requested_order_id ?? t.reference, raw: { result, charged: t.total_price, track_id: t.track_id, payment_type: t.payment_type, tran_id: t.tran_id },
  };
}

// ───────────── Deema ─────────────
export type DeemaKeys = { mode?: string; api_key?: string };
const dBase = (k: DeemaKeys) => (k.mode === 'production' ? 'https://api.deema.me' : 'https://sandbox-api.deema.me') + '/api/merchant/v1';
const dHeaders = (k: DeemaKeys) => ({ Authorization: /^basic /i.test(k.api_key ?? '') ? k.api_key! : `Basic ${k.api_key}`, Accept: 'application/json', 'Content-Type': 'application/json' });
export async function deemaCreate(f: Fetcher, k: DeemaKeys, i: CheckoutInput): Promise<Checkout> {
  if (!k.api_key) throw new GatewayError('Deema is not set up yet', 'deema');
  const r = await f(`${dBase(k)}/purchase`, { method: 'POST', headers: dHeaders(k), body: JSON.stringify({ amount: kwd(i.amount), currency_code: 'KWD', merchant_order_id: i.reference, merchant_urls: { success: i.returnUrl, failure: i.cancelUrl } }) });
  const j = await r.json().catch(() => null);
  const link = j?.data?.redirect_link;
  if (!r.ok || typeof link !== 'string') throw new GatewayError(`Deema refused the payment request${j?.message ? `: ${String(j.message).slice(0, 120)}` : ''}`, 'deema', r.status);
  return { url: link, remoteRef: j.data?.order_reference ? String(j.data.order_reference) : undefined };
}
export async function deemaVerify(f: Fetcher, k: DeemaKeys, merchantOrderId: string): Promise<Verdict> {
  if (!k.api_key) throw new GatewayError('Deema is not set up yet', 'deema');
  const r = await f(`${dBase(k)}/purchase/${encodeURIComponent(merchantOrderId)}/retrieve_by_merchant_id`, { method: 'GET', headers: dHeaders(k) });
  const j = await r.json().catch(() => null);
  const d = j?.data;
  if (!r.ok || !d) throw new GatewayError('Could not read the Deema order', 'deema', r.status);
  const status = String(d.status ?? '');
  return {
    paid: ['captured', 'fully_captured', 'authorized'].includes(status),
    failed: ['declined', 'declined_by_regulator', 'declined_by_deema', 'payment_cancelled', 'expired'].includes(status),
    amount: d.amount != null ? Number(d.amount) : undefined, reference: d.merchant_order_id, raw: { status, order_reference: d.order_reference },
  };
}

// ───────────── connection tests (admin "Test connection") ─────────────
export type TestResult = { step: string; ok: boolean; status: number | null; message: string };
/** Asks each gateway a harmless question about a payment that does not exist. A "not found" answer means the keys were accepted. */
export async function testUpayments(f: Fetcher, k: UPaymentsKeys): Promise<TestResult[]> {
  if (!k.api_key) return [{ step: 'keys', ok: false, status: null, message: 'No API key saved' }];
  const out: TestResult[] = [];
  const probe = async (step: string, keys: UPaymentsKeys) => {
    try {
      const path = 'get-payment-status/connection-test-0000';
      const r = await f(`${upBase(keys)}/api/v1/${path}`, { method: 'GET', headers: upHeaders(keys, 'GET', path, '') });
      const j = await r.json().catch(() => null);
      const msg = String(j?.message ?? '').slice(0, 140);
      out.push({ step, ok: r.status !== 401 && r.status !== 403, status: r.status, message: msg || `HTTP ${r.status}` });
    } catch (e) { out.push({ step, ok: false, status: null, message: e instanceof Error ? e.message.slice(0, 140) : 'request failed' }); }
  };
  await probe(k.api_secret ? 'signed request' : 'request', k);
  if (k.api_secret) await probe('without signature', { ...k, api_secret: undefined });
  return out;
}
export async function testDeema(f: Fetcher, k: DeemaKeys): Promise<TestResult[]> {
  if (!k.api_key) return [{ step: 'keys', ok: false, status: null, message: 'No API key saved' }];
  try {
    const r = await f(`${dBase(k)}/purchase/connection-test-0000/retrieve_by_merchant_id`, { method: 'GET', headers: dHeaders(k) });
    const j = await r.json().catch(() => null);
    return [{ step: 'request', ok: r.status !== 401 && r.status !== 403, status: r.status, message: String(j?.message ?? '').slice(0, 140) || `HTTP ${r.status}` }];
  } catch (e) { return [{ step: 'request', ok: false, status: null, message: e instanceof Error ? e.message.slice(0, 140) : 'request failed' }]; }
}
