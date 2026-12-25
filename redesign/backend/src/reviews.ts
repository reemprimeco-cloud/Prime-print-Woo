/**
 * Customer reviews. An order the customer has in hand -> one email with a one-time link -> the review is saved as pending ->
 * the owner approves, rejects or edits it -> only approved reviews (with the customer's consent) are public.
 * The raw token exists only in the email: the database keeps its SHA-256, and the browser sends it in a header or a body, never in an address the server logs.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { Db } from './db/types.ts';
import { firstName, renderReviewEmail, type Locale } from './mail/reviewEmail.ts';

export const REVIEW_TAGS = ['easy_ordering', 'on_time_delivery', 'print_quality', 'value_for_money', 'customer_service', 'will_reorder'] as const;
export type OrderProduct = { slug: string; nameAr: string; nameEn: string };
export type CompletedOrder = { id: number; number: string; customerName: string; customerEmail: string | null; locale?: Locale; products: OrderProduct[] };
export type ReviewMail = { subject: string; html: string; text: string };
type Query = Record<string, string | undefined>;
type Body = Record<string, unknown>;

const MAX_COMMENT = 1000, MAX_NAME = 40, TOKEN_DAYS = 45;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/, TOKEN_RE = /^[A-Za-z0-9_-]{20,100}$/;
/** The review email goes out this long after the order is completed, so the customer has had time to open the box. */
export const REVIEW_DELAY = '24 hours';

export class ReviewError extends Error {
  status: 400 | 404 | 409 | 410; code: string;
  constructor(status: 400 | 404 | 409 | 410, code: string) { super(code); this.status = status; this.code = code; }
}
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Strips control and direction characters; the text is always shown as text, never as HTML. */
function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}
/** "Sara Al-Mutairi" -> "Sara M.": the full name is not offered for publication. */
export function suggestDisplayName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  if (parts.length === 1) return parts[0].slice(0, MAX_NAME);
  const last = parts[parts.length - 1].replace(/^(al-?|ال)/i, '');
  return `${parts[0]} ${(last || parts[parts.length - 1]).charAt(0)}.`.slice(0, MAX_NAME);
}

/** What the review email needs to know about an order. */
export async function completedOrder(db: Db, orderId: number, locale: Locale): Promise<CompletedOrder | null> {
  const o = (await db.query<{ id: number; number: string; name: string; email: string | null }>(
    'SELECT o.id, o.number, o.contact_name AS name, coalesce(o.guest_email::text, c.email::text) AS email FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id = $1', [orderId])).rows[0];
  if (!o) return null;
  const products = (await db.query<OrderProduct>(
    `SELECT p.slug_en AS slug, coalesce(p.name_ar, p.name_en) AS "nameAr", p.name_en AS "nameEn" FROM products p
       JOIN (SELECT product_id, min(position) AS at FROM order_items WHERE order_id = $1 GROUP BY product_id) i ON i.product_id = p.id ORDER BY i.at, p.id`, [orderId])).rows;
  return { id: o.id, number: o.number, customerName: o.name, customerEmail: o.email, locale, products };
}

/** Asks for a review, once per order however often it is called. If the email cannot be sent the request is dropped, so a later attempt gets a fresh link. */
export async function requestReviewForOrder(d: { db: Db; send: (to: string, mail: ReviewMail) => Promise<void>; siteUrl: string; logoUrl?: string }, order: CompletedOrder): Promise<{ sent: boolean; reason?: 'already_requested' | 'no_email' }> {
  const to = order.customerEmail?.trim().toLowerCase();
  if (!to || !EMAIL_RE.test(to)) return { sent: false, reason: 'no_email' };
  const locale: Locale = order.locale === 'en' ? 'en' : 'ar', token = randomBytes(32).toString('base64url');
  // a request whose sender died before the email left has a link nobody received: after 5 minutes it is replaced
  const id = (await d.db.query<{ id: string }>(
    `INSERT INTO review_requests AS q (order_id, order_number, customer_name, customer_email, locale, products, token_hash, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7, now() + make_interval(days => $8))
     ON CONFLICT (order_id) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at, created_at = now()
       WHERE q.sent_at IS NULL AND q.used_at IS NULL AND q.created_at < now() - interval '5 minutes'
     RETURNING id`, [String(order.id), order.number, order.customerName, to, locale, JSON.stringify(order.products), hashToken(token), TOKEN_DAYS])).rows[0]?.id;
  if (!id) return { sent: false, reason: 'already_requested' };
  try {
    await d.send(to, renderReviewEmail({ locale, customerName: order.customerName, orderNumber: order.number, reviewUrl: `${d.siteUrl.replace(/\/$/, '')}/#/review/${token}`, productNames: order.products.map(p => (locale === 'ar' ? p.nameAr : p.nameEn)), siteUrl: d.siteUrl, logoUrl: d.logoUrl }));
  } catch (e) { await d.db.query('DELETE FROM review_requests WHERE id = $1', [id]); throw e; }
  await d.db.query('UPDATE review_requests SET sent_at = now() WHERE id = $1', [id]);
  return { sent: true };
}

export async function reviewForm(db: Db, token: string) {
  const r = TOKEN_RE.test(token) ? (await db.query<{ order_number: string; customer_name: string; locale: Locale; products: OrderProduct[]; used_at: string | null; expired: boolean }>(
    'SELECT order_number, customer_name, locale, products, used_at, (expires_at <= now()) AS expired FROM review_requests WHERE token_hash = $1', [hashToken(token)])).rows[0] : undefined;
  if (!r) throw new ReviewError(404, 'not_found');
  if (r.used_at) throw new ReviewError(409, 'already_submitted');
  if (r.expired) throw new ReviewError(410, 'expired');
  return { orderNumber: r.order_number, firstName: firstName(r.customer_name), suggestedName: suggestDisplayName(r.customer_name), locale: r.locale, products: r.products };
}

export async function submitReview(db: Db, body: Body) {
  if (typeof body.website === 'string' && body.website.trim()) return { ok: true };   // the hidden field: a bot. Say yes, keep nothing
  const token = typeof body.token === 'string' ? body.token : '';
  if (!TOKEN_RE.test(token)) throw new ReviewError(400, 'invalid_token');
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new ReviewError(400, 'invalid_rating');
  const tags = Array.isArray(body.tags) ? REVIEW_TAGS.filter(t => (body.tags as unknown[]).includes(t)) : [];
  const name = cleanText(body.displayName, MAX_NAME);
  if (!name) throw new ReviewError(400, 'invalid_name');
  // the link is claimed and the review saved in one statement, so it can never be used twice
  const r = await db.query(
    `WITH claimed AS (UPDATE review_requests SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING id, order_id, products, locale)
     INSERT INTO reviews (request_id, order_id, rating, tags, comment_original, comment_public, display_name, product_slugs, products, locale, consent_publish)
     SELECT id, order_id, $2, $3::text[], $4, $4, $5, ARRAY(SELECT p->>'slug' FROM jsonb_array_elements(products) p WHERE p->>'slug' IS NOT NULL), products, locale, $6 FROM claimed
     RETURNING id`, [hashToken(token), rating, tags, cleanText(body.comment, MAX_COMMENT) || null, name, body.consent === true]);
  if (!r.rows.length) throw new ReviewError(409, 'link_unavailable');
  return { ok: true };
}

/** Published reviews and their summary. Nothing here says who the customer is beyond the name they chose. */
export async function publicReviews(db: Db, q: Query) {
  const product = q.product ? q.product.slice(0, 200) : null, star = Number(q.rating);
  const limit = Math.min(Math.max(Math.trunc(Number(q.limit)) || 12, 1), 30), offset = Math.min(Math.max(Math.trunc(Number(q.offset)) || 0, 0), 100_000);
  // a product whose address was changed keeps the reviews it got under the old one
  const where = `status = 'approved' AND consent_publish AND ($1::text IS NULL OR product_slugs && (SELECT $1::text || coalesce(array_agg(s), '{}') FROM products p, unnest(p.slug_en || p.old_slugs) s WHERE p.slug_en = $1 OR $1 = ANY(p.old_slugs)))`;
  const [items, sum] = await Promise.all([
    db.query(`SELECT id, rating, tags, comment_public AS comment, display_name AS "displayName", products, featured, created_at AS "createdAt" FROM reviews
               WHERE ${where} AND (NOT $2::boolean OR featured) AND ($3::int IS NULL OR rating = $3) ORDER BY created_at DESC, id LIMIT $4 OFFSET $5`,
      [product, q.featured === '1', Number.isInteger(star) && star >= 1 && star <= 5 ? star : null, limit, offset]),
    db.query<{ count: number; average: number; r5: number; r4: number; r3: number; r2: number; r1: number }>(
      `SELECT count(*)::int AS count, coalesce(round(avg(rating)::numeric, 1), 0)::float8 AS average, ${[5, 4, 3, 2, 1].map(n => `(count(*) FILTER (WHERE rating = ${n}))::int AS r${n}`).join(', ')} FROM reviews WHERE ${where}`, [product]),
  ]);
  const s = sum.rows[0];
  return { items: items.rows, summary: { count: s.count, average: s.average, distribution: { 5: s.r5, 4: s.r4, 3: s.r3, 2: s.r2, 1: s.r1 } } };
}

export async function adminReviews(db: Db, status?: string) {
  const [items, counts] = await Promise.all([
    db.query(`SELECT r.id, r.rating, r.tags, r.comment_original AS "commentOriginal", r.comment_public AS "commentPublic", r.display_name AS "displayName", r.products, r.consent_publish AS "consentPublish",
                     r.status, r.featured, r.reject_reason AS "rejectReason", r.created_at AS "createdAt", q.order_number AS "orderNumber", q.customer_name AS "customerName", coalesce(o.is_test, false) AS "isTest"
                FROM reviews r JOIN review_requests q ON q.id = r.request_id LEFT JOIN orders o ON o.id::text = r.order_id
               WHERE r.status = $1 ORDER BY r.created_at DESC LIMIT 200`, [['approved', 'rejected'].includes(status ?? '') ? status : 'pending']),
    db.query<{ status: 'pending' | 'approved' | 'rejected'; count: number }>('SELECT status, count(*)::int AS count FROM reviews GROUP BY status'),
  ]);
  const by = { pending: 0, approved: 0, rejected: 0 };
  for (const c of counts.rows) by[c.status] = c.count;
  return { items: items.rows, counts: by };
}

export async function moderateReview(db: Db, id: string, body: Body, staff: string) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new ReviewError(400, 'invalid_id');
  const by = 'moderated_by = $2, moderated_at = now(), updated_at = now()';
  const run = async (set: string, extra: unknown[] = [], where = '') => (await db.query(`UPDATE reviews SET ${set}, ${by} WHERE id = $1 ${where} RETURNING id`, [id, staff, ...extra])).rows.length > 0;
  let ok = false;
  switch (body.action) {
    case 'approve': {
      const r = (await db.query<{ consent: boolean; test: boolean }>('SELECT r.consent_publish AS consent, coalesce(o.is_test, false) AS test FROM reviews r LEFT JOIN orders o ON o.id::text = r.order_id WHERE r.id = $1', [id])).rows[0];
      if (r && !r.consent) throw new ReviewError(409, 'no_consent');
      if (r?.test) throw new ReviewError(409, 'test_order');   // the site shows real orders only
      ok = await run("status = 'approved', reject_reason = NULL", [], 'AND consent_publish'); break;
    }
    case 'reject': ok = await run("status = 'rejected', featured = false, reject_reason = $3", [cleanText(body.rejectReason, 300) || null]); break;
    case 'edit': {   // what the customer wrote (comment_original) is never touched
      const name = cleanText(body.displayName, MAX_NAME); if (!name) throw new ReviewError(400, 'invalid_name');
      ok = await run('comment_public = $3, display_name = $4', [cleanText(body.commentPublic, MAX_COMMENT) || null, name]); break;
    }
    case 'feature': ok = await run('featured = $3', [body.featured === true], "AND status = 'approved'"); break;
    default: throw new ReviewError(400, 'invalid_action');
  }
  if (!ok) throw new ReviewError(404, 'not_found');
  return { ok: true };
}
