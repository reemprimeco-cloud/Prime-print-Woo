import type { Pool } from 'pg';

/**
 * Sales reports for the owner, from real orders only.
 * A sale is an order that is paid (or partly refunded), is not a test order and was not cancelled.
 * Days are Kuwait calendar days (Asia/Kuwait). Amounts are KWD. Refunded amounts are not subtracted.
 */
const PAID = `o.is_test = false AND o.stage::text <> 'cancelled'
  AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status IN ('paid','partially_refunded'))`;
const KDAY = `(o.placed_at AT TIME ZONE 'Asia/Kuwait')::date`;

export type ReportRange = { from: string; to: string };   // inclusive YYYY-MM-DD, Kuwait days
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function validRange(from: unknown, to: unknown): ReportRange | null {
  if (typeof from !== 'string' || typeof to !== 'string' || !DAY.test(from) || !DAY.test(to)) return null;
  const a = Date.parse(`${from}T00:00:00Z`), b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a || b - a > 3 * 366 * 86400_000) return null;   // at most about three years
  return { from, to };
}

/** The same number of days just before the range, for "compared with the previous period". */
export function previousRange(r: ReportRange): ReportRange {
  const a = Date.parse(`${r.from}T00:00:00Z`), b = Date.parse(`${r.to}T00:00:00Z`);
  const days = Math.round((b - a) / 86400_000) + 1;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { from: iso(a - days * 86400_000), to: iso(a - 86400_000) };
}

const n = (v: unknown) => Math.round(Number(v ?? 0) * 1000) / 1000;

async function summary(pool: Pool, r: ReportRange) {
  const row = (await pool.query(
    `SELECT count(*)::int AS orders, coalesce(sum(o.total), 0) AS gross, coalesce(sum(o.subtotal - o.discount), 0) AS net,
            coalesce(sum(o.discount), 0) AS discount, coalesce(sum(o.delivery_fee), 0) AS delivery,
            coalesce((SELECT sum(i.qty) FROM order_items i JOIN orders o ON o.id = i.order_id WHERE ${PAID} AND ${KDAY} BETWEEN $1::date AND $2::date), 0)::int AS items
       FROM orders o WHERE ${PAID} AND ${KDAY} BETWEEN $1::date AND $2::date`, [r.from, r.to])).rows[0];
  const orders = Number(row.orders);
  return { orders, gross: n(row.gross), net: n(row.net), discount: n(row.discount), delivery: n(row.delivery), items: Number(row.items), average: orders ? n(Number(row.gross) / orders) : 0 };
}

export type ReportUnit = 'day' | 'month' | 'year';
export const validUnit = (u: unknown): ReportUnit | undefined => (u === 'day' || u === 'month' || u === 'year' ? u : undefined);

/** asked: group the period by day, month or year (otherwise days up to three months, then months). */
export async function salesReport(pool: Pool, r: ReportRange, asked?: ReportUnit) {
  const days = Math.round((Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86400_000) + 1;
  const unit: ReportUnit = asked ?? (days > 92 ? 'month' : 'day');
  // Every day (or month) in the range, with zero where nothing sold, so the chart has no gaps.
  const series = (await pool.query(
    `WITH buckets AS (SELECT generate_series(date_trunc('${unit}', $1::date), date_trunc('${unit}', $2::date), interval '1 ${unit}')::date AS b),
          sales AS (SELECT date_trunc('${unit}', ${KDAY})::date AS b, count(*)::int AS orders, sum(o.total) AS revenue, sum(o.subtotal - o.discount) AS net,
                           sum(o.discount) AS discount, sum(o.delivery_fee) AS delivery,
                           sum((SELECT coalesce(sum(i.qty), 0) FROM order_items i WHERE i.order_id = o.id))::int AS items
                      FROM orders o WHERE ${PAID} AND ${KDAY} BETWEEN $1::date AND $2::date GROUP BY 1)
     SELECT to_char(buckets.b, 'YYYY-MM-DD') AS date, coalesce(sales.orders, 0) AS orders, coalesce(sales.revenue, 0) AS revenue, coalesce(sales.net, 0) AS net,
            coalesce(sales.discount, 0) AS discount, coalesce(sales.delivery, 0) AS delivery, coalesce(sales.items, 0) AS items
       FROM buckets LEFT JOIN sales USING (b) ORDER BY buckets.b`, [r.from, r.to])).rows
    .map(x => ({ date: x.date as string, orders: Number(x.orders), revenue: n(x.revenue), net: n(x.net), discount: n(x.discount), delivery: n(x.delivery), items: Number(x.items) }));

  const products = (await pool.query(
    `SELECT i.product_id AS id, max(i.product_name_en) AS name_en, max(coalesce(i.product_name_ar, i.product_name_en)) AS name_ar,
            sum(i.qty)::int AS qty, count(DISTINCT o.id)::int AS orders, sum(i.line_total) AS revenue
       FROM order_items i JOIN orders o ON o.id = i.order_id
      WHERE ${PAID} AND ${KDAY} BETWEEN $1::date AND $2::date
      GROUP BY i.product_id, CASE WHEN i.product_id IS NULL THEN i.product_name_en END
      ORDER BY revenue DESC, qty DESC LIMIT 100`, [r.from, r.to])).rows
    .map(x => ({ id: x.id === null ? null : Number(x.id), name: { en: x.name_en as string, ar: x.name_ar as string }, qty: Number(x.qty), orders: Number(x.orders), revenue: n(x.revenue) }));

  const categories = (await pool.query(
    `SELECT c.id, c.name_en, c.name_ar, sum(i.qty)::int AS qty, count(DISTINCT o.id)::int AS orders, sum(i.line_total) AS revenue
       FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN products p ON p.id = i.product_id LEFT JOIN categories c ON c.id = p.category_id
      WHERE ${PAID} AND ${KDAY} BETWEEN $1::date AND $2::date
      GROUP BY c.id, c.name_en, c.name_ar ORDER BY revenue DESC`, [r.from, r.to])).rows
    .map(x => ({ id: x.id === null ? null : Number(x.id), name: x.id === null ? null : { en: x.name_en as string, ar: x.name_ar as string }, qty: Number(x.qty), orders: Number(x.orders), revenue: n(x.revenue) }));

  // How each order was paid: the latest paid payment of the order.
  const payments = (await pool.query(
    `SELECT p.method::text AS method, count(*)::int AS orders, sum(o.total) AS revenue
       FROM orders o JOIN LATERAL (SELECT method FROM payments WHERE order_id = o.id AND status IN ('paid','partially_refunded') ORDER BY paid_at DESC NULLS LAST, id DESC LIMIT 1) p ON true
      WHERE ${PAID} AND ${KDAY} BETWEEN $1::date AND $2::date GROUP BY 1 ORDER BY revenue DESC`, [r.from, r.to])).rows
    .map(x => ({ method: x.method as string, orders: Number(x.orders), revenue: n(x.revenue) }));

  const prev = previousRange(r);
  return { range: r, unit, summary: await summary(pool, r), previous: { range: prev, summary: await summary(pool, prev) }, series, products, categories, payments };
}

/** Every paid order in the range, for the full sales report file (the owner's own download). */
export async function salesOrders(pool: Pool, r: ReportRange) {
  return (await pool.query(
    `SELECT o.number, to_char(${KDAY}, 'YYYY-MM-DD') AS date, to_char(o.placed_at AT TIME ZONE 'Asia/Kuwait', 'HH24:MI') AS time, o.contact_name AS customer,
            o.delivery_method::text AS delivery_method, o.stage::text AS stage,
            (SELECT coalesce(sum(i.qty), 0) FROM order_items i WHERE i.order_id = o.id)::int AS items,
            (SELECT string_agg(i.qty || ' × ' || i.product_name_en, '; ' ORDER BY i.position) FROM order_items i WHERE i.order_id = o.id) AS products,
            o.subtotal, o.discount, o.delivery_fee, o.total,
            (SELECT method::text FROM payments WHERE order_id = o.id AND status IN ('paid','partially_refunded') ORDER BY paid_at DESC NULLS LAST, id DESC LIMIT 1) AS method
       FROM orders o WHERE ${PAID} AND ${KDAY} BETWEEN $1::date AND $2::date ORDER BY o.placed_at LIMIT 20000`, [r.from, r.to])).rows
    .map(x => ({ number: x.number as string, date: x.date as string, time: x.time as string, customer: x.customer as string, delivery: x.delivery_method as string, stage: x.stage as string,
      items: Number(x.items), products: (x.products as string | null) ?? '', subtotal: n(x.subtotal), discount: n(x.discount), deliveryFee: n(x.delivery_fee), total: n(x.total), method: (x.method as string | null) ?? '' }));
}

/** One product's sales in the range: totals, a row per day / month / year, and each order line (with the choices the customer made). */
export async function productSales(pool: Pool, productId: number, r: ReportRange, asked?: ReportUnit) {
  const days = Math.round((Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86400_000) + 1;
  const unit: ReportUnit = asked ?? (days > 92 ? 'month' : 'day');
  const p = (await pool.query<{ id: number; name_en: string; name_ar: string | null }>('SELECT id, name_en, name_ar FROM products WHERE id = $1', [productId])).rows[0];
  if (!p) return null;
  const LINE = `FROM order_items i JOIN orders o ON o.id = i.order_id WHERE i.product_id = $3 AND ${PAID} AND ${KDAY} BETWEEN $1::date AND $2::date`;
  const tot = (await pool.query(`SELECT coalesce(sum(i.qty), 0)::int AS qty, count(DISTINCT o.id)::int AS orders, coalesce(sum(i.line_total), 0) AS revenue ${LINE}`, [r.from, r.to, productId])).rows[0];
  const all = (await pool.query(`SELECT coalesce(sum(o.total), 0) AS gross FROM orders o WHERE ${PAID} AND ${KDAY} BETWEEN $1::date AND $2::date`, [r.from, r.to])).rows[0];
  const series = (await pool.query(
    `WITH buckets AS (SELECT generate_series(date_trunc('${unit}', $1::date), date_trunc('${unit}', $2::date), interval '1 ${unit}')::date AS b),
          s AS (SELECT date_trunc('${unit}', ${KDAY})::date AS b, sum(i.qty)::int AS qty, count(DISTINCT o.id)::int AS orders, sum(i.line_total) AS revenue ${LINE} GROUP BY 1)
     SELECT to_char(buckets.b, 'YYYY-MM-DD') AS date, coalesce(s.qty, 0) AS qty, coalesce(s.orders, 0) AS orders, coalesce(s.revenue, 0) AS revenue
       FROM buckets LEFT JOIN s USING (b) ORDER BY buckets.b`, [r.from, r.to, productId])).rows
    .map(x => ({ date: x.date as string, qty: Number(x.qty), orders: Number(x.orders), revenue: n(x.revenue) }));
  const lines = (await pool.query(
    `SELECT o.number, to_char(${KDAY}, 'YYYY-MM-DD') AS date, o.contact_name AS customer, i.qty, i.unit_price, i.line_total, i.spec ${LINE} ORDER BY o.placed_at DESC LIMIT 5000`, [r.from, r.to, productId])).rows
    .map(x => ({ number: x.number as string, date: x.date as string, customer: x.customer as string, qty: Number(x.qty), unitPrice: n(x.unit_price), total: n(x.line_total), spec: specText(x.spec) }));
  const qty = Number(tot.qty), revenue = n(tot.revenue);
  return {
    range: r, unit, product: { id: p.id, name: { en: p.name_en, ar: p.name_ar ?? p.name_en } },
    summary: { qty, orders: Number(tot.orders), revenue, perPiece: qty ? Math.round((revenue / qty) * 1000) / 1000 : 0, share: Number(all.gross) > 0 ? Math.round((revenue / Number(all.gross)) * 1000) / 10 : 0 },
    series, lines,
  };
}

/** The choices of an order line as one readable line: "Size: A4 · Color: Navy". The spec is stored in a few shapes over time. */
export function specText(spec: unknown): string {
  const one = (v: unknown): string => (v == null ? '' : typeof v === 'string' || typeof v === 'number' ? String(v) : typeof v === 'object' && 'en' in (v as object) ? String((v as { en: unknown }).en) : '');
  if (Array.isArray(spec)) return spec.map(x => { if (x && typeof x === 'object' && 'value' in x) { const o = x as { group?: unknown; label?: unknown; value: unknown }; const g = one(o.group ?? o.label); return g ? `${g}: ${one(o.value)}` : one(o.value); } return one(x); }).filter(Boolean).join(' · ');
  if (spec && typeof spec === 'object') return Object.entries(spec as Record<string, unknown>).map(([k, v]) => `${k}: ${one(v)}`).filter(x => !x.endsWith(': ')).join(' · ');
  return one(spec);
}
