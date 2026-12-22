/**
 * Meta (Facebook / Instagram) advertising: the server half of tracking and the product catalogue feed.
 *
 * - The browser pixel and this server send the same Purchase with the same event_id, so Meta counts it once.
 * - Only customers who accepted tracking in the cookie banner (tracking.consent = true) are ever sent to Meta.
 * - Email and phone are hashed (SHA-256) before leaving this server, as Meta requires. The access token stays in env vars.
 */
import { salePrice } from '../pricing/sale.ts';
import { createHash } from 'node:crypto';
import type { Db } from '../db/types.ts';
import { publicProducts } from '../serialize.ts';

export type MarketingConfig = { metaPixelId?: string; metaCapiToken?: string; metaTestEventCode?: string; siteUrl: string };
export type Tracking = { consent: true; fbp?: string; fbc?: string; url?: string; utm?: Record<string, string>; ip?: string; ua?: string; metaPurchaseSent?: boolean };

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const hashEmail = (e: string) => sha(e.trim().toLowerCase());
/** Digits only, with Kuwait's 965 added to a bare 8-digit number. */
export const hashPhone = (p: string) => { let d = p.replace(/\D/g, '').replace(/^00/, ''); if (d.length === 8) d = '965' + d; return sha(d); };
const hashName = (n: string) => sha(n.trim().toLowerCase());

export const eventId = (orderNumber: string) => `purchase-${orderNumber}`;

export type PurchaseInput = { number: string; total: number; email: string | null; phone: string | null; name: string; items: { id: number; qty: number; price: number }[]; tracking: Tracking; at?: number };
export function purchaseEvent(o: PurchaseInput) {
  const [first, ...rest] = o.name.trim().split(/\s+/);
  const user: Record<string, unknown> = {};
  if (o.email) user.em = [hashEmail(o.email)];
  if (o.phone) user.ph = [hashPhone(o.phone)];
  if (first) user.fn = [hashName(first)];
  if (rest.length) user.ln = [hashName(rest[rest.length - 1])];
  user.country = [sha('kw')];
  if (o.tracking.fbp) user.fbp = o.tracking.fbp;
  if (o.tracking.fbc) user.fbc = o.tracking.fbc;
  if (o.tracking.ip) user.client_ip_address = o.tracking.ip;
  if (o.tracking.ua) user.client_user_agent = o.tracking.ua;
  return {
    event_name: 'Purchase', event_time: o.at ?? Math.floor(Date.now() / 1000), event_id: eventId(o.number), action_source: 'website',
    ...(o.tracking.url ? { event_source_url: o.tracking.url } : {}),
    user_data: user,
    custom_data: { currency: 'KWD', value: Number(o.total.toFixed(3)), order_id: o.number, content_type: 'product', content_ids: o.items.map(i => String(i.id)), contents: o.items.map(i => ({ id: String(i.id), quantity: i.qty, item_price: i.price })), num_items: o.items.length },
  };
}

export const BROWSER_EVENTS = ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Contact'] as const;
export type BrowserEventInput = { name: (typeof BROWSER_EVENTS)[number]; id: string; url?: string; fbp?: string; fbc?: string; ip?: string; ua?: string; data?: { value?: number; content_ids?: string[]; content_name?: string; num_items?: number }; at?: number };
/** The server copy of an event the browser pixel also sent. Same event_id, so Meta counts it once. No personal details: only what the pixel itself sends. */
export function browserEvent(e: BrowserEventInput) {
  const user: Record<string, unknown> = { country: [sha('kw')] };
  if (e.fbp) user.fbp = e.fbp;
  if (e.fbc) user.fbc = e.fbc;
  if (e.ip) user.client_ip_address = e.ip;
  if (e.ua) user.client_user_agent = e.ua;
  const d = e.data ?? {};
  const custom: Record<string, unknown> = {};
  if (d.content_ids?.length) { custom.content_ids = d.content_ids; custom.content_type = 'product'; }
  if (d.content_name) custom.content_name = d.content_name;
  if (typeof d.value === 'number') { custom.value = Number(d.value.toFixed(3)); custom.currency = 'KWD'; }
  if (typeof d.num_items === 'number') custom.num_items = d.num_items;
  return {
    event_name: e.name, event_time: e.at ?? Math.floor(Date.now() / 1000), event_id: e.id, action_source: 'website',
    ...(e.url ? { event_source_url: e.url } : {}), user_data: user, ...(Object.keys(custom).length ? { custom_data: custom } : {}),
  };
}

export async function sendMetaEvents(cfg: MarketingConfig, events: unknown[], fetchImpl: typeof fetch = fetch, timeoutMs = 2500): Promise<boolean> {
  if (!cfg.metaPixelId || !cfg.metaCapiToken || !events.length) return false;
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(`https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.metaPixelId)}/events`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal,
      body: JSON.stringify({ data: events, access_token: cfg.metaCapiToken, ...(cfg.metaTestEventCode ? { test_event_code: cfg.metaTestEventCode } : {}) }),
    });
    if (!r.ok) console.error(`[meta] events rejected: HTTP ${r.status}`);   // never log the body: it can echo identifiers
    return r.ok;
  } catch (e) { console.error('[meta] events not sent:', e instanceof Error ? e.name : 'error'); return false; }
  finally { clearTimeout(timer); }
}

/** Called after an order is paid. Quiet no-op when Meta is not configured, the customer did not consent, or it was already sent. */
export async function notifyPurchase(db: Db, cfg: MarketingConfig, orderId: number, fetchImpl: typeof fetch = fetch): Promise<void> {
  if (!cfg.metaPixelId || !cfg.metaCapiToken) return;
  try {
    const o = (await db.query<{ number: string; total: number; name: string; phone: string | null; email: string | null; tracking: Tracking | null }>(
      `SELECT o.number, o.total, o.contact_name AS name, o.contact_phone AS phone, coalesce(c.email, o.guest_email) AS email, o.tracking
         FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id = $1`, [orderId])).rows[0];
    if (!o?.tracking?.consent || o.tracking.metaPurchaseSent) return;
    const items = (await db.query<{ product_id: number; qty: number; unit_price: number }>('SELECT product_id, qty, unit_price FROM order_items WHERE order_id = $1 AND product_id IS NOT NULL', [orderId])).rows;
    const ok = await sendMetaEvents(cfg, [purchaseEvent({ number: o.number, total: o.total, email: o.email, phone: o.phone, name: o.name, items: items.map(i => ({ id: i.product_id, qty: i.qty, price: i.unit_price })), tracking: o.tracking })], fetchImpl);
    if (ok) await db.query("UPDATE orders SET tracking = jsonb_set(tracking, '{metaPurchaseSent}', 'true') WHERE id = $1", [orderId]);
  } catch (e) { console.error('[meta] purchase not sent:', e instanceof Error ? e.message : 'error'); }
}

// ───────────── product catalogue feed (Commerce Manager → Data sources → Data feed → scheduled URL) ─────────────
const esc = (s: string) => s.replace(/[<>&'"]/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[ch]!));
const kwd = (n: number) => `${n.toFixed(3)} KWD`;

export async function metaFeedXml(db: Db, cfg: MarketingConfig, lang: 'en' | 'ar' = 'en'): Promise<string> {
  const site = cfg.siteUrl.replace(/\/$/, '');
  const items = (await publicProducts(db)).filter(p => p.fromPrice != null && p.images.length).map(p => {
    const title = p.name[lang], desc = (p.description[lang] || p.short[lang] || title).slice(0, 5000);
    return `    <item>
      <g:id>${p.id}</g:id>
      <g:title>${esc(title)}</g:title>
      <g:description>${esc(desc)}</g:description>
      <g:link>${esc(`${site}/#/product/${p.slug}`)}</g:link>
      <g:image_link>${esc(/^https?:/.test(p.images[0]) ? p.images[0] : `${site}/img/${p.images[0]}`)}</g:image_link>
      <g:availability>${p.inStock ? 'in stock' : 'out of stock'}</g:availability>
      <g:condition>new</g:condition>
      <g:price>${kwd(p.fromPrice!)}</g:price>${salePrice(p.sale, p.fromPrice!, p.kind !== 'variable') < p.fromPrice! ? `\n      <g:sale_price>${kwd(salePrice(p.sale, p.fromPrice!, p.kind !== 'variable'))}</g:sale_price>` : ''}
      <g:brand>Prime Printing</g:brand>
      <g:product_type>${esc(p.category ?? '')}</g:product_type>
    </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n  <channel>\n    <title>Prime Printing Co.</title>\n    <link>${esc(site)}</link>\n    <description>Printing, made simple.</description>\n${items.join('\n')}\n  </channel>\n</rss>\n`;
}
