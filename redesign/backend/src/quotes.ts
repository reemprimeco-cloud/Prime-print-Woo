import { randomBytes } from 'node:crypto';
import type { Db } from './db/types.ts';
import { loadCatalog } from './catalog.ts';
import { specOf } from './orders.ts';
import { PricingError, kwd, type PricedLine } from './pricing/types.ts';
import { priceLine, type OrderLineInput } from './pricing/index.ts';

/**
 * Quotes asked for on the site. The customer sends the product, their choices and quantity; staff answer with one price;
 * the customer opens their link, accepts and pays through the normal checkout. The price lives here, on the server: the
 * cart only carries the quote's secret token.
 */
type L2 = { en: string; ar: string };
type Spec = { group: L2; value: L2 }[];
type Row = {
  id: number; token: string; product_id: number | null; name: string; email: string; phone: string; language: 'ar' | 'en'; qty: number; spec: Spec; config: Record<string, unknown>;
  message: string | null; status: 'open' | 'quoted' | 'won' | 'lost'; quoted_total: number | null; staff_note: string | null; valid_until: string | null; created_at: Date; quoted_at: Date | null;
  product_en: string | null; product_ar: string | null; slug: string | null; published: boolean; image: string | null; paid_order: string | null; paid_order_id: number | null; expired: boolean;
};
const TODAY = "(now() AT TIME ZONE 'Asia/Kuwait')::date";
const SELECT = `SELECT q.id, q.token, q.product_id, q.name, q.email, q.phone, q.language, q.qty, q.spec, q.config, q.message, q.status, q.quoted_total::float8 AS quoted_total, q.staff_note, q.valid_until::text AS valid_until, q.created_at, q.quoted_at,
    p.name_en AS product_en, coalesce(p.name_ar, p.name_en) AS product_ar, p.slug_en AS slug, coalesce(p.status = 'published', false) AS published,
    (SELECT CASE WHEN m.storage_key LIKE 'woo/%' AND m.source_url IS NOT NULL THEN m.source_url ELSE m.storage_key END FROM product_images i JOIN media m ON m.id = i.media_id WHERE i.product_id = p.id ORDER BY i.position LIMIT 1) AS image,
    paid.number AS paid_order, paid.id AS paid_order_id, coalesce(q.valid_until < ${TODAY}, false) AS expired
  FROM quote_requests q LEFT JOIN products p ON p.id = q.product_id
  LEFT JOIN LATERAL (SELECT o.id, o.number FROM order_items i JOIN orders o ON o.id = i.order_id JOIN payments y ON y.order_id = o.id AND y.status = 'paid' WHERE i.config->>'quote' = q.token LIMIT 1) paid ON true`;

export const quoteNumber = (id: number) => `Q-${1000 + Number(id)}`;
export type QuoteState = 'open' | 'quoted' | 'expired' | 'paid' | 'declined';
const stateOf = (r: Row): QuoteState => (r.paid_order ? 'paid' : r.status === 'lost' ? 'declined' : r.status === 'quoted' ? (r.expired ? 'expired' : 'quoted') : 'open');

export async function createQuote(db: Db, b: { name: string; email: string; phone: string; language: 'ar' | 'en'; message?: string; line: OrderLineInput; customerId?: number | null }) {
  const p = (await loadCatalog(db, [b.line.productId])).get(b.line.productId);
  if (!p || p.status !== 'published') throw new PricingError('PRODUCT_UNAVAILABLE', 'This product is not available');
  const { productId, qty, artwork: _a, quote: _q, ...config } = b.line;
  const spec = await specOf(db, b.line);
  const token = randomBytes(18).toString('base64url');
  const r = (await db.query<{ id: number }>(
    `INSERT INTO quote_requests (token, customer_id, contact, name, email, phone, language, product_id, qty, spec, config, message)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [token, b.customerId ?? null, b.email, b.name, b.email, b.phone, b.language, productId, qty, JSON.stringify(spec), JSON.stringify(config), b.message || null])).rows[0];
  return { id: Number(r.id), token, number: quoteNumber(r.id) };
}

/** What the customer sees from their link. */
export async function quoteByToken(db: Db, token: string) {
  const r = (await db.query<Row>(`${SELECT} WHERE q.token = $1`, [token])).rows[0];
  if (!r) return null;
  const state = stateOf(r);
  return {
    number: quoteNumber(r.id), state, productId: r.product_id, slug: r.slug, product: { en: r.product_en ?? '', ar: r.product_ar ?? '' }, image: r.image, qty: r.qty, spec: r.spec, message: r.message,
    total: state === 'quoted' || state === 'paid' ? r.quoted_total : null, note: r.staff_note, validUntil: r.valid_until, available: r.published, name: r.name,
  };
}

/** The signed-in customer's quotes: asked for while signed in, or with the same email address (which their sign-in has proved is theirs). */
export async function customerQuotes(db: Db, customerId: number) {
  const rows = (await db.query<Row>(`${SELECT} WHERE q.token IS NOT NULL AND (q.customer_id = $1 OR lower(q.email) = (SELECT lower(c.email::text) FROM customers c WHERE c.id = $1 AND c.email_verified)) ORDER BY q.id DESC LIMIT 100`, [customerId])).rows;
  return rows.map(r => { const state = stateOf(r); return { number: quoteNumber(r.id), token: r.token, state, product: { en: r.product_en ?? '', ar: r.product_ar ?? '' }, image: r.image, qty: r.qty, total: state === 'quoted' || state === 'paid' ? r.quoted_total : null, validUntil: r.valid_until, createdAt: r.created_at, order: r.paid_order }; });
}

export async function staffQuotes(db: Db) {
  const rows = (await db.query<Row>(`${SELECT} ORDER BY (q.status = 'open') DESC, q.id DESC LIMIT 300`)).rows;
  const catalog = await loadCatalog(db, [...new Set(rows.flatMap(r => (r.product_id ? [Number(r.product_id)] : [])))]);
  return rows.map(r => {
    let site: number | null = null;   // what the site itself would charge for the same choices, as a reference for staff
    const c = catalog.get(Number(r.product_id)), told = !c?.groups.length || !!(r.config as { options?: object }).options;   // asked from the list without choosing the options: there is nothing to compare with
    if (told) try { const l = priceLine(c, { ...(r.config as object), productId: Number(r.product_id), qty: r.qty }); site = l.quote ? null : l.total; } catch { /* a size or quantity the site does not price */ }
    return { id: Number(r.id), number: quoteNumber(r.id), state: stateOf(r), token: r.token, name: r.name, email: r.email, phone: r.phone, product: { en: r.product_en ?? '', ar: r.product_ar ?? '' }, image: r.image, qty: r.qty, spec: r.spec,
      message: r.message, total: r.quoted_total, note: r.staff_note, validUntil: r.valid_until, createdAt: r.created_at, quotedAt: r.quoted_at, sitePrice: site, order: r.paid_order ? { id: Number(r.paid_order_id), number: r.paid_order } : null };
  });
}

export async function answerQuote(db: Db, id: number, staffId: number, a: { total: number; note?: string; days: number }) {
  if (!(a.total > 0)) throw new PricingError('BAD_QTY', 'Enter a price above zero', 'total');
  const cur = (await db.query<Row>(`${SELECT} WHERE q.id = $1`, [id])).rows[0];
  if (!cur) return null;
  if (cur.paid_order) throw new PricingError('QUOTE_ONLY', 'This quote is already paid');
  await db.query(`UPDATE quote_requests SET status = 'quoted', quoted_total = $2, staff_note = $3, quoted_at = now(), quoted_by = $4, valid_until = ${TODAY} + $5::int WHERE id = $1`, [id, kwd(a.total), a.note?.trim() || null, staffId, a.days]);
  return (await db.query<Row>(`${SELECT} WHERE q.id = $1`, [id])).rows[0];
}
export async function declineQuote(db: Db, id: number) {
  return (await db.query("UPDATE quote_requests SET status = 'lost' WHERE id = $1 AND status IN ('open', 'quoted')", [id])).rowCount === 1;
}

/** Cart lines that carry a quote take their product, choices, quantity and price from the quote, never from the browser. */
export async function applyQuotes(db: Db, lines: OrderLineInput[]): Promise<{ lines: OrderLineInput[]; fixed: (PricedLine | undefined)[]; specs: (Spec | undefined)[] }> {
  const fixed: (PricedLine | undefined)[] = [], specs: (Spec | undefined)[] = [], out: OrderLineInput[] = [], seen = new Set<string>();
  for (const l of lines) {
    if (!l.quote) { out.push(l); fixed.push(undefined); specs.push(undefined); continue; }
    const r = (await db.query<Row>(`${SELECT} WHERE q.token = $1`, [l.quote])).rows[0];
    const state = r && stateOf(r);
    if (!r || r.product_id == null || seen.has(l.quote)) throw new PricingError('QUOTE_ONLY', 'This quote was not found', 'quote');
    if (state !== 'quoted' || r.quoted_total == null) throw new PricingError('QUOTE_ONLY', state === 'expired' ? 'This quote has expired. Ask for a new price.' : state === 'paid' ? 'This quote is already paid' : 'This quote is not ready yet', 'quote');
    seen.add(l.quote);
    const total = kwd(Number(r.quoted_total));
    out.push({ ...(r.config as object), productId: Number(r.product_id), qty: r.qty, artwork: l.artwork, quote: l.quote });
    fixed.push({ productId: Number(r.product_id), qty: r.qty, total, unit: total / r.qty, lines: [] });
    specs.push([...r.spec, { group: { en: 'Quote', ar: 'عرض السعر' }, value: { en: quoteNumber(r.id), ar: quoteNumber(r.id) } }, ...(r.message ? [{ group: { en: 'Request', ar: 'الطلب' }, value: { en: r.message.slice(0, 300), ar: r.message.slice(0, 300) } }] : [])]);
  }
  return { lines: out, fixed, specs };
}
