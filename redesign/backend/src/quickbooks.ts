/**
 * QuickBooks Online: every paid order becomes a Sales Receipt (never an invoice). It is created without a deposit account, so it waits in
 * Undeposited Funds until the bank deposit is matched, and its memo reads "paid via <gateway> <ref>" for the settlement matcher.
 * Tokens: the owner connects once (OAuth); the refresh token rotates and is kept sealed in integration_settings.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import type { Settings } from './settings.ts';

const HOSTS = { production: 'https://quickbooks.api.intuit.com', sandbox: 'https://sandbox-quickbooks.api.intuit.com' } as const;
const AUTHORIZE = 'https://appcenter.intuit.com/connect/oauth2';
const TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
const MAX_ATTEMPTS = 8;

export class QbError extends Error {
  status: number; code?: string;
  constructor(message: string, status = 0, code?: string) { super(message); this.status = status; this.code = code; }
}
type Fetch = typeof fetch;
export type QbDeps = { pool: Pool; settings: Settings; fetch?: Fetch; now?: () => Date };

type Keys = { env: 'production' | 'sandbox'; clientId: string; clientSecret: string; itemId: string; depositAccountId?: string; syncFrom: string; realmId?: string; refreshToken?: string };
async function keys(settings: Settings): Promise<Keys> {
  const v = await settings.values('quickbooks');
  return {
    env: v.environment === 'sandbox' ? 'sandbox' : 'production', clientId: v.client_id ?? '', clientSecret: v.client_secret ?? '', itemId: v.item_id ?? '',
    depositAccountId: v.deposit_account_id || undefined, syncFrom: /^\d{4}-\d{2}-\d{2}$/.test(v.sync_from ?? '') ? v.sync_from! : '2026-12-17', realmId: v.realm_id, refreshToken: v.refresh_token,
  };
}
export const qbReady = (k: Keys) => !!(k.clientId && k.clientSecret && k.itemId);
export const qbConnected = (k: Keys) => qbReady(k) && !!k.realmId && !!k.refreshToken;
const basic = (k: Keys) => 'Basic ' + Buffer.from(`${k.clientId}:${k.clientSecret}`).toString('base64');

// ───────────── connect (OAuth) ─────────────
const sign = (secret: string, payload: string) => createHmac('sha256', secret).update(payload).digest('base64url');
/** A short-lived, signed value that ties the Intuit round trip to the signed-in owner. */
export function makeState(secret: string, staffId: number, now = Date.now()) { const p = `${staffId}.${now + 10 * 60_000}`; return `${p}.${sign(secret, p)}`; }
export function readState(secret: string, state: string, now = Date.now()): number | null {
  const parts = state.split('.'); if (parts.length !== 3) return null;
  const p = `${parts[0]}.${parts[1]}`, want = Buffer.from(sign(secret, p)), got = Buffer.from(parts[2]);
  if (want.length !== got.length || !timingSafeEqual(want, got) || Number(parts[1]) < now) return null;
  return Number(parts[0]) || null;
}
export async function authUrl(settings: Settings, redirectUri: string, state: string) {
  const k = await keys(settings); if (!qbReady(k)) throw new QbError('Save the Client ID, Client Secret and Item ID first');
  const q = new URLSearchParams({ client_id: k.clientId, response_type: 'code', scope: 'com.intuit.quickbooks.accounting', redirect_uri: redirectUri, state });
  return `${AUTHORIZE}?${q}`;
}
async function tokenCall(k: Keys, body: URLSearchParams, f: Fetch) {
  const r = await f(TOKEN_URL, { method: 'POST', headers: { Authorization: basic(k), 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!r.ok || !j.access_token || !j.refresh_token) throw new QbError(`Intuit refused the connection (${j.error ?? r.status})`, r.status, j.error);
  return j as Required<Pick<typeof j, 'access_token' | 'refresh_token'>> & { expires_in?: number };
}
export async function finishConnect(d: QbDeps, redirectUri: string, code: string, realmId: string) {
  if (!/^\d{5,25}$/.test(realmId)) throw new QbError('Unexpected company id from Intuit');
  const k = await keys(d.settings);
  const t = await tokenCall(k, new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }), d.fetch ?? fetch);
  await d.settings.putInternal('quickbooks', 'refresh_token', t.refresh_token);
  await d.settings.putInternal('quickbooks', 'realm_id', realmId);
  access = null;
}
export async function disconnect(d: QbDeps) { await d.settings.putInternal('quickbooks', 'refresh_token', null); await d.settings.putInternal('quickbooks', 'realm_id', null); access = null; }

let access: { token: string; exp: number } | null = null;
async function accessToken(d: QbDeps, k: Keys): Promise<string> {
  const now = (d.now ?? (() => new Date()))().getTime();
  if (access && access.exp > now + 60_000) return access.token;
  if (!k.refreshToken) throw new QbError('QuickBooks is not connected');
  const t = await tokenCall(k, new URLSearchParams({ grant_type: 'refresh_token', refresh_token: k.refreshToken }), d.fetch ?? fetch);
  if (t.refresh_token !== k.refreshToken) await d.settings.putInternal('quickbooks', 'refresh_token', t.refresh_token);   // Intuit rotates it; the old one stays valid for a day
  access = { token: t.access_token, exp: now + (t.expires_in ?? 3600) * 1000 };
  return access.token;
}

// ───────────── API calls ─────────────
type Json = Record<string, unknown>;
async function call(d: QbDeps, k: Keys, method: 'GET' | 'POST', path: string, body?: Json, query: Record<string, string> = {}): Promise<Json> {
  const f = d.fetch ?? fetch;
  const url = `${HOSTS[k.env]}/v3/company/${k.realmId}/${path}?${new URLSearchParams({ minorversion: '70', ...query })}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await f(url, { method, headers: { Authorization: `Bearer ${await accessToken(d, k)}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401 && attempt === 0) { access = null; continue; }   // the cached token expired early: get a new one once
    const j = (await r.json().catch(() => ({}))) as Json & { Fault?: { Error?: { Message?: string; Detail?: string; code?: string }[] } };
    if (!r.ok) { const e = j.Fault?.Error?.[0]; throw new QbError(`QuickBooks ${r.status}: ${e?.Message ?? ''} ${e?.Detail ?? ''}`.trim(), r.status, e?.code); }
    return j;
  }
  throw new QbError('QuickBooks did not accept the sign-in', 401);
}
const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const query = async (d: QbDeps, k: Keys, sql: string) => ((await call(d, k, 'GET', 'query', undefined, { query: sql })).QueryResponse ?? {}) as Record<string, Json[]>;

async function customerId(d: QbDeps, k: Keys, o: { name: string; email: string | null; phone: string | null; number: string }) {
  if (o.email) { const r = (await query(d, k, `select Id from Customer where PrimaryEmailAddr = '${q(o.email)}' maxresults 1`)).Customer; if (r?.[0]) return String(r[0].Id); }
  const name = (o.name || o.email || o.number).slice(0, 100);
  const byName = (await query(d, k, `select Id from Customer where DisplayName = '${q(name)}' maxresults 1`)).Customer;
  if (byName?.[0] && !o.email) return String(byName[0].Id);
  const make = async (display: string) => (await call(d, k, 'POST', 'customer', {
    DisplayName: display, ...(o.email ? { PrimaryEmailAddr: { Address: o.email } } : {}), ...(o.phone ? { PrimaryPhone: { FreeFormNumber: o.phone } } : {}),
  })).Customer as Json;
  try { return String((await make(name)).Id); }
  catch (e) { if (e instanceof QbError && e.code === '6240') return String((await make(`${name} (${o.phone ?? o.email ?? o.number})`.slice(0, 100))).Id); throw e; }   // same name, another person
}

type OrderRow = { id: number; number: string; name: string; email: string | null; phone: string | null; subtotal: number; discount: number; delivery_fee: number; total: number; coupon: string | null; shipping_label: string | null; gateway: string | null; method: string; gateway_ref: string | null; paid_at: Date };
type ItemRow = { product_name_en: string; qty: number; unit_price: number; line_total: number; spec: { group?: string; value?: string; en?: string }[] };
const kwd = (n: number) => Math.round(n * 1000) / 1000;
const GATEWAY: Record<string, string> = { upayments: 'Upayments', deema: 'Deema' };

/** Pure: the Sales Receipt body for an order. Throws if the lines do not add up to what the customer paid. */
export function buildReceipt(o: OrderRow, items: ItemRow[], itemId: string, customer: string, depositAccountId?: string): Json {
  const line = (description: string, qty: number, amount: number) => {
    const unit = kwd(amount / qty);
    const exact = kwd(unit * qty) === kwd(amount);   // QuickBooks wants Qty x UnitPrice = Amount; otherwise send one unit and keep the quantity in the text
    return { DetailType: 'SalesItemLineDetail', Amount: kwd(amount), Description: (exact ? description : `${description} (x${qty})`).slice(0, 4000), SalesItemLineDetail: { ItemRef: { value: itemId }, Qty: exact ? qty : 1, UnitPrice: exact ? unit : kwd(amount) } };
  };
  const lines = items.map(i => line([i.product_name_en, ...(i.spec ?? []).map(s => `${s.group ?? ''}${s.group ? ': ' : ''}${s.value ?? s.en ?? ''}`).filter(Boolean)].join(' · '), i.qty, i.line_total));
  if (o.delivery_fee > 0) lines.push(line(o.shipping_label ? `Delivery · ${o.shipping_label}` : 'Delivery', 1, o.delivery_fee));
  if (o.discount > 0) lines.push(line(o.coupon ? `Discount (${o.coupon})` : 'Discount', 1, -o.discount));
  const sum = kwd(lines.reduce((a, l) => a + l.Amount, 0));
  if (sum !== kwd(o.total)) throw new QbError(`Receipt lines (${sum}) do not match the order total (${kwd(o.total)})`);
  const gw = o.gateway ? GATEWAY[o.gateway] ?? o.gateway : `manual (${o.method})`;
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuwait' }).format(o.paid_at);
  return {
    DocNumber: o.number.slice(0, 21), TxnDate: date, CustomerRef: { value: customer }, Line: lines,
    PrivateNote: `paid via ${gw} ${o.gateway_ref ?? ''} · order ${o.number} · primekw.net`.replace(/\s+/g, ' ').slice(0, 4000),
    CustomerMemo: { value: `Order ${o.number}` },
    ...(depositAccountId ? { DepositToAccountRef: { value: depositAccountId } } : {}),
  };
}

async function syncOrder(d: QbDeps, k: Keys, orderId: number): Promise<string> {
  const o = (await d.pool.query<OrderRow>(
    `SELECT o.id, o.number, COALESCE(NULLIF(o.contact_name, ''), c.name, '') AS name, COALESCE(o.guest_email, c.email)::text AS email, COALESCE(o.contact_phone, c.phone) AS phone,
            o.subtotal, o.discount, o.delivery_fee, o.total, cp.code AS coupon, o.shipping_label, p.gateway, p.method::text AS method, p.gateway_ref, p.paid_at
       FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN coupons cp ON cp.id = o.coupon_id
       JOIN LATERAL (SELECT * FROM payments WHERE order_id = o.id AND status IN ('paid','partially_refunded','refunded') ORDER BY paid_at DESC NULLS LAST, id DESC LIMIT 1) p ON true
      WHERE o.id = $1`, [orderId])).rows[0];
  if (!o) throw new QbError('Order not found or not paid');
  const dup = (await query(d, k, `select Id from SalesReceipt where DocNumber = '${q(o.number)}' maxresults 1`)).SalesReceipt;   // never create the same receipt twice
  if (dup?.[0]) return String(dup[0].Id);
  const items = (await d.pool.query<ItemRow>('SELECT product_name_en, qty, unit_price, line_total, spec FROM order_items WHERE order_id = $1 ORDER BY position, id', [orderId])).rows;
  const customer = await customerId(d, k, o);
  const body = buildReceipt(o, items, k.itemId, customer, k.depositAccountId);
  const r = (await call(d, k, 'POST', 'salesreceipt', body, { requestid: `pp-${o.number}`.slice(0, 50) })).SalesReceipt as Json | undefined;
  if (!r?.Id) throw new QbError('QuickBooks did not return a receipt id');
  return String(r.Id);
}

export type SyncResult = { skipped?: 'not_connected'; queued: number; synced: number; failed: number };
/** Queues newly paid orders, then sends what is due. Safe to run often and from several places: rows are claimed with SKIP LOCKED. */
export async function runSync(d: QbDeps, opts: { limit?: number; retryFailed?: boolean } = {}): Promise<SyncResult> {
  const k = await keys(d.settings);
  if (!qbConnected(k)) return { skipped: 'not_connected', queued: 0, synced: 0, failed: 0 };
  if (opts.retryFailed) await d.pool.query("UPDATE quickbooks_sync SET status = 'pending', attempts = 0, next_try_at = now() WHERE status = 'failed'");
  const queued = (await d.pool.query(
    `INSERT INTO quickbooks_sync (order_id) SELECT DISTINCT o.id FROM orders o JOIN payments p ON p.order_id = o.id AND p.status IN ('paid','partially_refunded','refunded')
      WHERE p.paid_at >= $1::date AND NOT o.is_test AND NOT EXISTS (SELECT 1 FROM quickbooks_sync s WHERE s.order_id = o.id) ON CONFLICT DO NOTHING`, [k.syncFrom])).rowCount ?? 0;
  const due = (await d.pool.query<{ order_id: number; attempts: number }>(
    `UPDATE quickbooks_sync SET next_try_at = now() + interval '10 minutes'
      WHERE order_id IN (SELECT order_id FROM quickbooks_sync WHERE status IN ('pending','failed') AND attempts < $1 AND next_try_at <= now() ORDER BY created_at LIMIT $2 FOR UPDATE SKIP LOCKED)
      RETURNING order_id, attempts`, [MAX_ATTEMPTS, opts.limit ?? 5])).rows;
  let synced = 0, failed = 0;
  for (const r of due) {
    try {
      const id = await syncOrder(d, k, r.order_id);
      await d.pool.query("UPDATE quickbooks_sync SET status = 'synced', receipt_id = $2, last_error = NULL, synced_at = now() WHERE order_id = $1", [r.order_id, id]);
      synced++;
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500), n = r.attempts + 1;
      await d.pool.query("UPDATE quickbooks_sync SET status = 'failed', attempts = $2, last_error = $3, next_try_at = now() + make_interval(mins => LEAST(5 * power(2, $2::int), 360)::int) WHERE order_id = $1", [r.order_id, n, msg]);
      console.error('quickbooks sync failed', r.order_id, msg);
      failed++;
    }
  }
  return { queued, synced, failed };
}

export async function qbStatus(d: QbDeps) {
  const k = await keys(d.settings);
  const counts = (await d.pool.query<{ status: string; n: number }>('SELECT status, count(*)::int AS n FROM quickbooks_sync GROUP BY status')).rows;
  const by = (s: string) => counts.find(c => c.status === s)?.n ?? 0;
  const last = (await d.pool.query<{ at: Date | null }>("SELECT max(synced_at) AS at FROM quickbooks_sync")).rows[0]?.at ?? null;
  const errors = (await d.pool.query<{ number: string; error: string; attempts: number }>(
    "SELECT o.number, s.last_error AS error, s.attempts FROM quickbooks_sync s JOIN orders o ON o.id = s.order_id WHERE s.status = 'failed' ORDER BY s.created_at DESC LIMIT 10")).rows;
  return { ready: qbReady(k), connected: qbConnected(k), environment: k.env, realmId: k.realmId ?? null, syncFrom: k.syncFrom, synced: by('synced'), pending: by('pending'), failed: by('failed'), lastSyncedAt: last, errors };
}
