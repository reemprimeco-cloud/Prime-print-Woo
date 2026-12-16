// Step 1 of the WooCommerce import: read the public catalogue (no password needed) into a snapshot folder.
//   node --experimental-strip-types --no-warnings scripts/import-woo/fetch-public.ts <outDir> [https://primekw.net]
// Reads only what any visitor can see: categories, published products in English and Arabic, photos, variation prices.
// Customers, orders and coupons are NOT fetched here (they need the private export). Keep <outDir> outside the repository.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SrcProduct } from './map.ts';

const out = process.argv[2];
const site = (process.argv[3] ?? 'https://primekw.net').replace(/\/$/, '');
if (!out) { console.error('Usage: fetch-public.ts <outDir> [siteUrl]'); process.exit(1); }
mkdirSync(out, { recursive: true });

async function getAll(path: string, params: Record<string, string> = {}) {
  const rows: any[] = [];   // eslint-disable-line @typescript-eslint/no-explicit-any
  for (let page = 1; ; page++) {
    const q = new URLSearchParams({ per_page: '100', page: String(page), ...params });
    const r = await fetch(`${site}/wp-json/wc/store/v1/${path}?${q}`);
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
    const batch = await r.json() as any[];   // eslint-disable-line @typescript-eslint/no-explicit-any
    rows.push(...batch);
    if (batch.length < 100) break;
  }
  return rows;
}

const [catEn, catAr, prEn, prAr] = await Promise.all([getAll('products/categories', { lang: 'en' }), getAll('products/categories', { lang: 'ar' }), getAll('products', { lang: 'en' }), getAll('products', { lang: 'ar' })]);
const arById = new Map(prAr.map(p => [p.id, p]));
const arCat = new Map(catAr.map(c => [c.id, c]));

const products: SrcProduct[] = [];
for (const p of prEn) {
  const a = arById.get(p.id) ?? p;
  const variations = [];
  if (p.type === 'variable') {
    const priced = await getAll('products', { type: 'variation', parent: String(p.id) });
    const price = new Map(priced.map(v => [v.id, v.prices?.price === '' || v.prices?.price == null ? null : Number(v.prices.price) / 10 ** (v.prices.currency_minor_unit ?? 3)]));
    for (const v of p.variations ?? []) variations.push({ id: v.id, attributes: v.attributes ?? [], price: price.get(v.id) ?? null });
  }
  products.push({
    id: p.id, type: p.type, slug: p.slug, sku: p.sku || undefined,
    en: { name: p.name, short: p.short_description ?? '', description: p.description ?? '' }, ar: { name: a.name, short: a.short_description ?? '', description: a.description ?? '' },
    prices: p.prices, images: (p.images ?? []).map((i: any) => ({ id: i.id, src: i.src, alt: i.alt, name: i.name })),   // eslint-disable-line @typescript-eslint/no-explicit-any
    categories: (p.categories ?? []).map((c: any) => ({ id: c.id, slug: c.slug })),   // eslint-disable-line @typescript-eslint/no-explicit-any
    inStock: !!p.is_in_stock, purchasable: !!p.is_purchasable,
    attributes: (p.attributes ?? []).map((x: any) => ({ name: x.name, terms: (x.terms ?? []).map((t: any) => ({ name: t.name, slug: t.slug })), hasVariations: !!x.has_variations })),   // eslint-disable-line @typescript-eslint/no-explicit-any
    variations,
  });
}
const categories = catEn.map(c => ({ id: c.id, slug: c.slug, parent: c.parent, en: c.name, ar: arCat.get(c.id)?.name ?? c.name, count: c.count, image: c.image?.src ?? null }));
writeFileSync(join(out, 'snapshot.json'), JSON.stringify({ fetchedAt: new Date().toISOString(), site, categories, products }, null, 1));
console.log(`Saved ${products.length} products and ${categories.length} categories to ${join(out, 'snapshot.json')}`);
