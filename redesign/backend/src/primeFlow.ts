/**
 * Prime Flow (the shop's production board). Every paid order is pushed to it once, in the WooCommerce "order" shape it already reads,
 * signed with the shared secret (HMAC-SHA256 of the exact body, base64, in X-WC-Webhook-Signature).
 * When a job is ready, Prime Flow tells us on POST /pf/order-status, signed with the same secret (readStatusNotice). To a push it answers 200 when it took the order or chose to ignore it, and 403 when the signature is wrong.
 * - The order id sent is the number in "PP-10504" (10504): unique, stable, and above the ids Prime Flow already holds from the old store.
 * - Design files are private here, so each one is offered through a signed link on our own host that works for a limited time.
 * - Download-only orders are not sent: there is nothing to produce.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import type { Settings } from './settings.ts';
import type { PrimeFlowStatus } from './orderFlow.ts';

const MAX_ATTEMPTS = 10;
const LINK_DAYS = 14;
/** Prime Flow only fetches these as design files (the link must end in the extension). */
export const PF_FILE_EXT = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'pdf', 'ai', 'eps', 'psd', 'cdr', 'zip'];
const MAX_FILE_BYTES = 25 * 1024 * 1024;

export type PfDeps = { pool: Pool; settings: Settings; siteUrl: string; linkSecret: string; fetch?: typeof fetch; now?: () => Date };
type Keys = { url: string; secret: string; syncFrom: string };
async function keys(settings: Settings): Promise<Keys> {
  const v = await settings.values('primeflow');
  return { url: (v.webhook_url ?? '').trim(), secret: v.secret ?? '', syncFrom: /^\d{4}-\d{2}-\d{2}$/.test(v.sync_from ?? '') ? v.sync_from! : '2026-12-19' };
}
const ready = (k: Keys) => /^https:\/\/[^\s]+$/.test(k.url) && k.secret.length >= 8;

// ───────────── signed links for design files ─────────────
const sig = (secret: string, fileId: number, exp: number) => createHmac('sha256', secret).update(`pf-file.${fileId}.${exp}`).digest('base64url');
const urlName = (name: string) => name.normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/^[._]+/, '').slice(-80) || 'file';
export function fileLink(siteUrl: string, secret: string, fileId: number, name: string, now = Date.now()) {
  const exp = Math.floor(now / 1000) + LINK_DAYS * 86400;
  return `${siteUrl.replace(/\/$/, '')}/pf/files/${fileId}/${exp}/${sig(secret, fileId, exp)}/${urlName(name)}`;
}
export function checkFileLink(secret: string, fileId: number, exp: number, given: string, now = Date.now()) {
  if (!Number.isInteger(fileId) || !Number.isInteger(exp) || exp * 1000 < now) return false;
  const want = Buffer.from(sig(secret, fileId, exp)), got = Buffer.from(given);
  return want.length === got.length && timingSafeEqual(want, got);
}

// ───────────── payload ─────────────
type Addr = { governorate?: { en?: string }; area?: { en?: string }; block?: string; street?: string; avenue?: string; house?: string; building?: string; floor?: string; apartment?: string; notes?: string; recipient?: string; phone?: string; location?: { lat: number; lng: number } } | null;
export type PfOrder = { id: number; number: string; placed_at: Date; total: number; name: string; phone: string | null; note: string | null; delivery_method: string; shipping_label: string | null; address: Addr; payment: string };
export type PfItem = { name: string; qty: number; spec: { group?: { en?: string } | string; value?: { en?: string } | string }[]; files: { id: number; name: string }[] };
const txt = (v: { en?: string } | string | undefined) => (typeof v === 'string' ? v : v?.en ?? '');

/** Pure: the body Prime Flow receives for one order. */
export function buildPayload(o: PfOrder, items: PfItem[], link: (fileId: number, name: string) => string) {
  const [first, ...rest] = o.name.trim().split(/\s+/).filter(Boolean);
  const a = o.address ?? {};
  const line1 = [a.block && `Block ${a.block}`, a.street && `Street ${a.street}`, a.avenue && `Avenue ${a.avenue}`].filter(Boolean).join(', ');
  const line2 = [a.house && `House ${a.house}`, a.building && `Building ${a.building}`, a.floor && `Floor ${a.floor}`, a.apartment && `Apartment ${a.apartment}`, a.notes].filter(Boolean).join(', ');
  const delivery = o.delivery_method === 'delivery';
  const address = delivery ? { address_1: line1, address_2: line2, city: txt(a.area), state: txt(a.governorate), postcode: '', country: 'KW' } : { address_1: '', address_2: '', city: '', state: '', postcode: '', country: 'KW' };
  const kuwait = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kuwait', dateStyle: 'short', timeStyle: 'medium' }).format(o.placed_at).replace(' ', 'T');
  // the order number sits right after the name, so staff in Prime Flow can match it to the website order at a glance
  const last = [rest.join(' '), `· ${o.number}`].filter(Boolean).join(' ');
  // the customer's map pin: a Google Maps link the driver can open straight away
  const map = delivery && a.location && Number.isFinite(a.location.lat) && Number.isFinite(a.location.lng) ? `https://www.google.com/maps/search/?api=1&query=${a.location.lat},${a.location.lng}` : '';
  const notes = [o.note?.trim(), map ? `Location: ${map}` : '', `Paid: ${o.payment}`, delivery && a.recipient && a.recipient !== o.name ? `Deliver to: ${a.recipient}${a.phone ? ` ${a.phone}` : ''}` : '', 'Order placed on primekw.net'].filter(Boolean).join('\n');
  return {
    id: Number(o.number.replace(/\D/g, '')), number: o.number, status: 'processing', date_created: kuwait, currency: 'KWD', total: o.total.toFixed(3), customer_note: notes,
    billing: { first_name: first ?? '', last_name: last, phone: o.phone ?? '', ...address },
    shipping: { first_name: first ?? '', last_name: last, ...address },
    ...(map ? { meta_data: [{ key: '_delivery_map_url', value: map }] } : {}),
    shipping_lines: delivery ? [{ method_id: 'flat_rate', method_title: o.shipping_label || 'Delivery' }] : [],   // none = pick up
    line_items: items.map(i => {
      const spec = (i.spec ?? []).map(s => [txt(s.group), txt(s.value)].filter(Boolean).join(': ')).filter(Boolean);
      return {
        name: [i.name, ...spec].join(' · ').slice(0, 300), quantity: i.qty,
        meta_data: [...spec.map(s => ({ key: s.split(':')[0], value: s.split(': ').slice(1).join(': ') || s })), ...i.files.map(f => ({ key: '_design_file_url', value: link(f.id, f.name) }))],
      };
    }),
  };
}

// ───────────── "ready" notices from Prime Flow ─────────────
const NOTICE_MAX_AGE_MS = 10 * 60_000;
export type StatusNotice = { number: string; status: PrimeFlowStatus };
/**
 * Checks and reads a notice. The signature covers "status." + the exact body, so a captured order push can never pass as a notice,
 * and `sentAt` keeps an old notice from being played again.
 */
export async function readStatusNotice(settings: Settings, raw: string, given: string | undefined, now = Date.now()): Promise<StatusNotice | { error: 'NOT_READY' | 'BAD_SIGNATURE' | 'BAD_NOTICE' }> {
  const k = await keys(settings);
  if (k.secret.length < 8) return { error: 'NOT_READY' };
  const want = Buffer.from(createHmac('sha256', k.secret).update(`status.${raw}`, 'utf8').digest('base64')), got = Buffer.from(given ?? '');
  if (want.length !== got.length || !timingSafeEqual(want, got)) return { error: 'BAD_SIGNATURE' };
  let b: { order?: unknown; status?: unknown; sentAt?: unknown };
  try { b = JSON.parse(raw) ?? {}; } catch { return { error: 'BAD_NOTICE' }; }
  const id = Number(b.order);
  if (!Number.isSafeInteger(id) || id <= 0 || !['ready_pickup', 'ready_delivery', 'done', 'closed'].includes(String(b.status))) return { error: 'BAD_NOTICE' };
  if (typeof b.sentAt !== 'number' || Math.abs(now - b.sentAt) > NOTICE_MAX_AGE_MS) return { error: 'BAD_NOTICE' };
  return { number: `PP-${id}`, status: b.status as StatusNotice['status'] };
}

async function loadOrder(pool: Pool, orderId: number): Promise<{ order: PfOrder; items: PfItem[] } | null> {
  const o = (await pool.query<PfOrder & { gateway: string | null; method: string }>(
    `SELECT o.id, o.number, o.placed_at, o.total, COALESCE(NULLIF(o.contact_name, ''), c.name, '') AS name, COALESCE(o.contact_phone, c.phone) AS phone, o.customer_note AS note,
            o.delivery_method::text, o.shipping_label, o.address_snapshot AS address, p.gateway, p.method::text AS method
       FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
       JOIN LATERAL (SELECT * FROM payments WHERE order_id = o.id AND status IN ('paid','partially_refunded') ORDER BY paid_at DESC NULLS LAST, id DESC LIMIT 1) p ON true WHERE o.id = $1`, [orderId])).rows[0];
  if (!o) return null;
  const items = (await pool.query<{ id: number; name: string; qty: number; spec: PfItem['spec'] }>('SELECT id, product_name_en AS name, qty, spec FROM order_items WHERE order_id = $1 ORDER BY position, id', [orderId])).rows;
  const files = (await pool.query<{ id: number; order_item_id: number; name: string }>(
    `SELECT f.id, f.order_item_id, f.original_name AS name FROM order_files f JOIN order_items i ON i.id = f.order_item_id
      WHERE i.order_id = $1 AND f.kind IN ('artwork', 'print_pdf', 'cut_file') AND f.purged_at IS NULL AND coalesce(f.bytes, 0) <= $2 ORDER BY (f.kind = 'artwork'), f.id`, [orderId, MAX_FILE_BYTES])).rows
    .filter(f => PF_FILE_EXT.includes(f.name.toLowerCase().split('.').pop() ?? ''));
  return { order: { ...o, payment: o.gateway ?? o.method }, items: items.map(i => ({ name: i.name, qty: i.qty, spec: i.spec, files: files.filter(f => f.order_item_id === i.id) })) };
}

export type PfResult = { skipped?: 'not_ready'; queued: number; sent: number; failed: number };
/** Queues newly paid orders, then pushes what is due. Safe to run often and from several places at once. */
/** "Send to production": puts a paid, printed (not digital, not test) order in the queue for Prime Flow. Each order is sent once. */
export async function queuePrimeFlow(pool: Pool, orderId: number) {
  return ((await pool.query(
    `INSERT INTO primeflow_sync (order_id) SELECT o.id FROM orders o
      WHERE o.id = $1 AND NOT o.is_test AND o.delivery_method::text <> 'digital' AND o.stage::text <> 'cancelled'
        AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status IN ('paid','partially_refunded'))
     ON CONFLICT DO NOTHING`, [orderId])).rowCount ?? 0) > 0;
}

export async function runPrimeFlow(d: PfDeps, opts: { limit?: number; retryFailed?: boolean } = {}): Promise<PfResult> {
  const k = await keys(d.settings);
  if (!ready(k)) return { skipped: 'not_ready', queued: 0, sent: 0, failed: 0 };
  if (opts.retryFailed) await d.pool.query("UPDATE primeflow_sync SET status = 'pending', attempts = 0, next_try_at = now() WHERE status = 'failed'");
  // Orders reach Prime Flow when the shop presses "Send to production" (queuePrimeFlow), not when they are paid.
  const queued = 0;
  const due = (await d.pool.query<{ order_id: number; attempts: number }>(
    `UPDATE primeflow_sync SET next_try_at = now() + interval '10 minutes'
      WHERE order_id IN (SELECT order_id FROM primeflow_sync WHERE status IN ('pending','failed') AND attempts < $1 AND next_try_at <= now() ORDER BY created_at LIMIT $2 FOR UPDATE SKIP LOCKED)
      RETURNING order_id, attempts`, [MAX_ATTEMPTS, opts.limit ?? 5])).rows;
  const f = d.fetch ?? fetch; let sent = 0, failed = 0;
  for (const r of due) {
    try {
      const data = await loadOrder(d.pool, r.order_id);
      if (!data) throw new Error('Order not found or not paid');
      const body = JSON.stringify(buildPayload(data.order, data.items, (id, name) => fileLink(d.siteUrl, d.linkSecret, id, name, (d.now ?? (() => new Date()))().getTime())));
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 10_000);
      let status: number;
      try {
        const res = await f(k.url, { method: 'POST', signal: ctl.signal, body,   // the signature is over these exact bytes
          headers: { 'content-type': 'application/json', 'x-wc-webhook-topic': 'order.created', 'x-wc-webhook-signature': createHmac('sha256', k.secret).update(body, 'utf8').digest('base64') } });
        status = res.status; await res.body?.cancel().catch(() => undefined);
      } finally { clearTimeout(timer); }
      if (status !== 200) throw new Error(status === 403 ? 'Prime Flow refused the signature (403): check the shared secret' : `Prime Flow answered HTTP ${status}`);
      await d.pool.query("UPDATE primeflow_sync SET status = 'sent', last_error = NULL, sent_at = now() WHERE order_id = $1", [r.order_id]);
      sent++;
    } catch (e) {
      const msg = (e instanceof Error ? (e.name === 'AbortError' ? 'Prime Flow did not answer in time' : e.message) : String(e)).slice(0, 300), n = r.attempts + 1;
      await d.pool.query("UPDATE primeflow_sync SET status = 'failed', attempts = $2, last_error = $3, next_try_at = now() + make_interval(mins => LEAST(5 * power(2, $2::int), 360)::int) WHERE order_id = $1", [r.order_id, n, msg]);
      console.error('primeflow push failed', r.order_id, msg);
      failed++;
    }
  }
  return { queued, sent, failed };
}

export async function primeFlowStatus(d: Pick<PfDeps, 'pool' | 'settings'>) {
  const k = await keys(d.settings);
  const counts = (await d.pool.query<{ status: string; n: number }>('SELECT status, count(*)::int AS n FROM primeflow_sync GROUP BY status')).rows;
  const by = (s: string) => counts.find(c => c.status === s)?.n ?? 0;
  const last = (await d.pool.query<{ at: Date | null }>('SELECT max(sent_at) AS at FROM primeflow_sync')).rows[0]?.at ?? null;
  const errors = (await d.pool.query<{ number: string; error: string; attempts: number }>(
    "SELECT o.number, s.last_error AS error, s.attempts FROM primeflow_sync s JOIN orders o ON o.id = s.order_id WHERE s.status = 'failed' ORDER BY s.created_at DESC LIMIT 10")).rows;
  return { ready: ready(k), syncFrom: k.syncFrom, sent: by('sent'), pending: by('pending'), failed: by('failed'), lastSentAt: last, errors };
}
