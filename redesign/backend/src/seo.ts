import { IN_STOCK } from './stock.ts';
import { lightPhoto } from './photo.ts';
import { SALE_SQL } from './catalog.ts';
import { salePrice, type Sale } from './pricing/sale.ts';
import type { Pool } from 'pg';

/**
 * Pages search engines and link previews can read. The storefront itself uses hash routes (#/product/…),
 * which Google treats as the home page, so every product and category also gets a real address:
 *   /product/<slug>/            and   /product-category/<slug>/
 * That address returns the normal store page with the product's own title, description, picture, price and
 * structured data in the <head>, then hands over to the app on the matching hash route.
 */
export const SITE = 'https://primekw.net';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
const abs = (u: string | null | undefined) => (!u ? `${SITE}/img/og-default.png` : /^https?:\/\//.test(u) ? u : `${SITE}/${u.replace(/^\.?\//, '')}`);

export type Landing = { title: string; description: string; path: string; hash: string; image?: string | null; jsonLd?: unknown };

/** Puts the page's own head tags into the store shell (replacing the home page's), and sends the visitor on to the app's hash route. */
export function renderLanding(shell: string, l: Landing): string {
  const url = `${SITE}${l.path}`;
  let h = shell
    .replace(/<title>[\s\S]*?<\/title>\s*/i, '')
    .replace(/<meta name="description"[^>]*>\s*/i, '')
    .replace(/<link rel="canonical"[^>]*>\s*/i, '')
    .replace(/<meta property="og:(title|description|url|image|type)"[^>]*>\s*/gi, '');
  const head = [
    '<base href="/">',   // the shell's relative links (./img, ./manifest) must resolve from the site root, not from /product/…/
    `<script>if(!location.hash)history.replaceState(null,'','/${l.hash}')</script>`,
    `<title>${esc(l.title)}</title>`,
    `<meta name="description" content="${esc(l.description)}">`,
    `<link rel="canonical" href="${esc(url)}">`,
    '<meta property="og:type" content="website">',
    `<meta property="og:title" content="${esc(l.title)}">`,
    `<meta property="og:description" content="${esc(l.description)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:image" content="${esc(lightPhoto(abs(l.image), 'share', SITE))}">`,
    l.jsonLd ? `<script type="application/ld+json">${JSON.stringify(l.jsonLd).replace(/</g, '\\u003c')}</script>` : '',
  ].filter(Boolean).join('\n');
  h = h.replace(/<head>/i, `<head>\n${head}`);
  return h;
}

export async function productLanding(pool: Pool, slug: string): Promise<Landing | null> {
  const p = (await pool.query<{ id: number; slug_en: string; name_en: string; name_ar: string | null; short_en: string | null; description_en: string | null; in_stock: boolean; category: string | null; kind: string; sale: Sale | null }>(
    `SELECT p.id, p.slug_en, p.name_en, p.name_ar, p.short_en, p.description_en, ${IN_STOCK} AS in_stock, c.name_en AS category, p.kind::text AS kind, ${SALE_SQL}
       FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE (p.slug_en = $1 OR $1 = ANY(p.old_slugs)) AND p.status = 'published' ORDER BY (p.slug_en = $1) DESC LIMIT 1`, [slug])).rows[0];
  if (!p) return null;
  const img = (await pool.query<{ ref: string }>(
    `SELECT CASE WHEN m.storage_key LIKE 'woo/%' AND m.source_url IS NOT NULL THEN m.source_url ELSE m.storage_key END AS ref
       FROM product_images pi JOIN media m ON m.id = pi.media_id WHERE pi.product_id = $1 ORDER BY pi.position, m.id LIMIT 3`, [p.id])).rows.map(r => abs(r.ref));
  const normal = (await pool.query<{ price: string }>('SELECT base_price::text AS price FROM price_tiers WHERE product_id = $1 ORDER BY qty LIMIT 1', [p.id])).rows[0]?.price ?? null;
  const from = normal && String(salePrice(p.sale, Number(normal), p.kind !== 'variable'));
  const name = p.name_ar && p.name_ar !== p.name_en ? `${p.name_en} · ${p.name_ar}` : p.name_en;
  const about = clip(p.short_en || p.description_en || `${p.name_en}, printed by Prime Printing Co. in Kuwait.`, 150);
  const description = clip(`${about}${from ? ` From ${Number(from).toFixed(3)} KWD.` : ''} Delivery across Kuwait.`, 160);
  const path = `/product/${encodeURIComponent(p.slug_en)}/`;
  return {
    title: clip(`${name} | Prime Printing Co. Kuwait`, 70), description, path, hash: `#/product/${encodeURIComponent(p.slug_en)}`, image: img[0] ?? null,
    jsonLd: {
      '@context': 'https://schema.org', '@type': 'Product', name: p.name_en, ...(p.name_ar ? { alternateName: p.name_ar } : {}),
      description: clip(p.description_en || p.short_en || p.name_en, 500), image: img.length ? img : undefined, sku: String(p.id), category: p.category ?? undefined,
      brand: { '@type': 'Brand', name: 'Prime Printing Co.' },
      ...(from ? { offers: { '@type': 'Offer', url: `${SITE}${path}`, priceCurrency: 'KWD', price: Number(from).toFixed(3), availability: p.in_stock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', seller: { '@type': 'Organization', name: 'Prime Printing Co.' } } } : {}),
    },
  };
}

export async function categoryLanding(pool: Pool, slug: string): Promise<Landing | null> {
  const c = (await pool.query<{ slug: string; name_en: string; name_ar: string; ref: string | null; n: number }>(
    `SELECT c.slug, c.name_en, c.name_ar, (SELECT CASE WHEN m.storage_key LIKE 'woo/%' AND m.source_url IS NOT NULL THEN m.source_url ELSE m.storage_key END FROM media m WHERE m.id = c.image_id) AS ref,
            (SELECT count(*)::int FROM products p WHERE p.category_id = c.id AND p.status = 'published') AS n
       FROM categories c WHERE c.slug = $1`, [slug])).rows[0];
  if (!c) return null;
  const path = `/product-category/${encodeURIComponent(c.slug)}/`;
  return {
    title: clip(`${c.name_en} · ${c.name_ar} | Prime Printing Co. Kuwait`, 70),
    description: clip(`${c.name_en} printing in Kuwait: ${c.n} products with live prices in KWD. Upload your file or design online, delivery across Kuwait.`, 160),
    path, hash: `#/shop/${encodeURIComponent(c.slug)}`, image: c.ref ? abs(c.ref) : null,
    jsonLd: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: c.name_en, url: `${SITE}${path}` },
  };
}

export async function sitemapXml(pool: Pool): Promise<string> {
  const products = (await pool.query<{ slug_en: string }>("SELECT slug_en FROM products WHERE status = 'published' ORDER BY position, id")).rows;
  const cats = (await pool.query<{ slug: string }>(
    "SELECT c.slug FROM categories c WHERE EXISTS (SELECT 1 FROM products p WHERE p.category_id = c.id AND p.status = 'published') ORDER BY c.slug")).rows;
  const urls = [
    `<url><loc>${SITE}/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>`,
    ...cats.map(c => `<url><loc>${SITE}/product-category/${encodeURIComponent(c.slug)}/</loc><changefreq>weekly</changefreq><priority>0.7</priority></url>`),
    ...products.map(p => `<url><loc>${SITE}/product/${encodeURIComponent(p.slug_en)}/</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>`),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

export const ROBOTS = `User-agent: *
Allow: /
Disallow: /admin
Disallow: /staff
Disallow: /internal
Disallow: /orders
Disallow: /uploads
Disallow: /visit
Disallow: /unsubscribe
Disallow: /pf
Disallow: /downloads
Disallow: /payments
Disallow: /api/

Sitemap: ${SITE}/sitemap.xml
`;
