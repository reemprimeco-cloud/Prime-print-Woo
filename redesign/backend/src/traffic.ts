import { createHmac } from 'node:crypto';
import type { Pool } from 'pg';
import type { ReportRange } from './reports.ts';

/**
 * First-party visit counting for the storefront, without cookies and without storing who anyone is.
 * Each page view keeps: the page (and, for shop and product pages, the slug), the referring site's host,
 * phone or desktop, and a visitor code that is a keyed hash of IP + browser + the Kuwait date. The code
 * changes every day and cannot be turned back into an IP, so "visitors" means unique visitors per day.
 * Tokens, order numbers and anything else in the address are never stored.
 */
export const PAGES = ['home', 'shop', 'product', 'cart', 'checkout', 'order-received', 'payment', 'track', 'downloads', 'account', 'about', 'contact', 'faq', 'designer', 'other'] as const;
export type Page = typeof PAGES[number];
const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|headless|lighthouse|pingdom|uptime|curl|wget|python|node-fetch|axios/i;

export function kuwaitDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuwait', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export async function recordView(pool: Pool, v: { page: string; slug?: string | null; ref?: string | null; ua: string; ip: string; host: string; secret: string; now?: Date }) {
  if (!v.ua || BOT.test(v.ua)) return false;
  const page = (PAGES as readonly string[]).includes(v.page) ? v.page as Page : 'other';
  const slug = (page === 'product' || page === 'shop') && v.slug && SLUG.test(v.slug) ? v.slug : null;
  let ref: string | null = null;
  try { if (v.ref) { const h = new URL(v.ref).hostname.replace(/^www\./, '').toLowerCase(); if (h && h !== v.host.replace(/^www\./, '').toLowerCase() && h.length <= 120) ref = h; } } catch { /* not a URL: no referrer */ }
  const device = /mobile|iphone|ipod|android(?!.*tablet)/i.test(v.ua) ? 'phone' : /ipad|tablet/i.test(v.ua) ? 'tablet' : 'desktop';
  const visitor = createHmac('sha256', v.secret).update(`visit|${kuwaitDate(v.now)}|${v.ip}|${v.ua}`).digest('base64url').slice(0, 16);
  await pool.query('INSERT INTO page_views (page, slug, referrer, device, visitor) VALUES ($1, $2, $3, $4, $5)', [page, slug, ref, device, visitor]);
  return true;
}

const KDAY = `(v.at AT TIME ZONE 'Asia/Kuwait')::date`;
const IN = `${KDAY} BETWEEN $1::date AND $2::date`;

export async function trafficReport(pool: Pool, r: ReportRange) {
  const days = Math.round((Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86400_000) + 1;
  const unit = days > 92 ? 'month' : 'day';
  const totals = (await pool.query<{ views: number }>(`SELECT count(*)::int AS views FROM page_views v WHERE ${IN}`, [r.from, r.to])).rows[0];
  // Visitors are unique per day (the visitor code changes daily), so the total is the sum of each day's unique visitors.
  const visitors = (await pool.query<{ n: number }>(
    `SELECT coalesce(sum(n), 0)::int AS n FROM (SELECT ${KDAY} AS d, count(DISTINCT v.visitor) AS n FROM page_views v WHERE ${IN} GROUP BY 1) x`, [r.from, r.to])).rows[0].n;
  const series = (await pool.query(
    `WITH buckets AS (SELECT generate_series(date_trunc('${unit}', $1::date), date_trunc('${unit}', $2::date), interval '1 ${unit}')::date AS b),
          daily AS (SELECT ${KDAY} AS d, count(*) AS views, count(DISTINCT v.visitor) AS visitors FROM page_views v WHERE ${IN} GROUP BY 1),
          t AS (SELECT date_trunc('${unit}', d)::date AS b, sum(views)::int AS views, sum(visitors)::int AS visitors FROM daily GROUP BY 1)
     SELECT to_char(buckets.b, 'YYYY-MM-DD') AS date, coalesce(t.views, 0) AS views, coalesce(t.visitors, 0) AS visitors FROM buckets LEFT JOIN t USING (b) ORDER BY buckets.b`, [r.from, r.to])).rows
    .map(x => ({ date: x.date as string, views: Number(x.views), visitors: Number(x.visitors) }));
  const pages = (await pool.query(
    `SELECT v.page, v.slug, count(*)::int AS views, count(DISTINCT (${KDAY}, v.visitor))::int AS visitors,
            max(p.name_en) AS product_en, max(coalesce(p.name_ar, p.name_en)) AS product_ar, max(c.name_en) AS cat_en, max(c.name_ar) AS cat_ar
       FROM page_views v LEFT JOIN products p ON v.page = 'product' AND p.slug_en = v.slug LEFT JOIN categories c ON v.page = 'shop' AND c.slug = v.slug
      WHERE ${IN} GROUP BY v.page, v.slug ORDER BY views DESC LIMIT 30`, [r.from, r.to])).rows
    .map(x => ({ page: x.page as Page, slug: x.slug as string | null, views: Number(x.views), visitors: Number(x.visitors),
      name: x.product_en ? { en: x.product_en as string, ar: x.product_ar as string } : x.cat_en ? { en: x.cat_en as string, ar: (x.cat_ar ?? x.cat_en) as string } : null }));
  const products = (await pool.query(
    `SELECT p.id, p.slug_en AS slug, p.name_en, coalesce(p.name_ar, p.name_en) AS name_ar, count(*)::int AS views, count(DISTINCT (${KDAY}, v.visitor))::int AS visitors
       FROM page_views v JOIN products p ON p.slug_en = v.slug WHERE v.page = 'product' AND ${IN}
      GROUP BY p.id ORDER BY views DESC LIMIT 30`, [r.from, r.to])).rows
    .map(x => ({ id: Number(x.id), slug: x.slug as string, name: { en: x.name_en as string, ar: x.name_ar as string }, views: Number(x.views), visitors: Number(x.visitors) }));
  const referrers = (await pool.query(
    `SELECT coalesce(v.referrer, '') AS host, count(DISTINCT (${KDAY}, v.visitor))::int AS visitors FROM page_views v WHERE ${IN} GROUP BY 1 ORDER BY visitors DESC LIMIT 12`, [r.from, r.to])).rows
    .map(x => ({ host: (x.host as string) || null, visitors: Number(x.visitors) }));
  const devices = (await pool.query(
    `SELECT v.device, count(DISTINCT (${KDAY}, v.visitor))::int AS visitors FROM page_views v WHERE ${IN} GROUP BY 1 ORDER BY visitors DESC`, [r.from, r.to])).rows
    .map(x => ({ device: x.device as string, visitors: Number(x.visitors) }));
  const since = (await pool.query<{ d: string | null }>(`SELECT to_char(min(at AT TIME ZONE 'Asia/Kuwait'), 'YYYY-MM-DD') AS d FROM page_views`)).rows[0].d;
  return { range: r, unit, views: totals.views, visitors, series, pages, products, referrers, devices, countingSince: since };
}

/** Page views older than about 13 months are deleted (the daily clean-up calls this). */
export async function purgeOldViews(pool: Pool) {
  return (await pool.query("DELETE FROM page_views WHERE at < now() - interval '400 days'")).rowCount ?? 0;
}
