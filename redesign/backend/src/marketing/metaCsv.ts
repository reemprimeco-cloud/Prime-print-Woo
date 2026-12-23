import { salePrice } from '../pricing/sale.ts';
import type { Db } from '../db/types.ts';
import { publicProducts } from '../serialize.ts';
import { loadCatalog } from '../catalog.ts';
import { priceLine } from '../pricing/cart.ts';
import type { LineInput } from '../pricing/types.ts';

/**
 * Meta (Facebook / Instagram / WhatsApp) product catalogue as CSV, for Commerce Manager → Data sources →
 * Data feed → scheduled URL. One row per published product. Prices are what the website charges:
 *   - simple products: their single price;
 *   - quantity- or size-based products: the lowest price the product page shows (smallest quantity tier with the
 *     cheapest options, or the calculator's opening size and quantity), marked custom_label_0 = starting_price.
 * Products without a price or without a picture are left out (Meta rejects them).
 */
export const SITE = 'https://primekw.net';
export const COLUMNS = ['id', 'title', 'description', 'availability', 'condition', 'price', 'sale_price', 'link', 'image_link', 'additional_image_link', 'brand', 'google_product_category', 'product_type', 'custom_label_0'] as const;
type Row = Record<(typeof COLUMNS)[number], string>;

/** The opening values of the product page's size calculators (StickerCalculator.tsx): the feed prices the same thing a visitor first sees. */
const CALC_DEFAULTS: Record<string, { qty: number; input: Partial<LineInput>; note: string }> = {
  uv_dtf: { qty: 10, input: { sticker: { w: 5, h: 5, cutting: false } }, note: '10 pieces, 5 × 5 cm' },
  diecut_cards: { qty: 100, input: { diecut: { w: 6, h: 6, lamination: '', sides: 'single', shape: 'circle' } }, note: '100 pieces, 6 × 6 cm, one side' },
  pp_sticker: { qty: 50, input: { sticker: { w: 10, h: 10, lamination: false, shape: 'rectangle' } }, note: '50 pieces, 10 × 10 cm' },
  paper_sticker: { qty: 50, input: { sticker: { w: 10, h: 10, lamination: false, shape: 'rectangle' } }, note: '50 pieces, 10 × 10 cm' },
};

/** Google product taxonomy, only where the match is certain; otherwise the broader parent. Keyed by our category slug. */
const GOOGLE_CATEGORY: Record<string, string> = {
  stickers: 'Arts & Entertainment > Hobbies & Creative Arts > Arts & Crafts > Art & Crafting Materials > Embellishments & Trims > Decorative Stickers',
  notebooks: 'Office Supplies > General Office Supplies > Paper Products > Notebooks & Notepads',
  'bags-printing': 'Business & Industrial > Retail > Paper & Plastic Shopping Bags',
  'sign-printing': 'Business & Industrial > Signage',
  'gift-wrapping': 'Arts & Entertainment > Party & Celebration > Gift Giving > Gift Wrapping',
  'luxury-box': 'Arts & Entertainment > Party & Celebration > Gift Giving > Gift Wrapping > Gift Boxes & Tins',
  packaging: 'Arts & Entertainment > Party & Celebration > Gift Giving > Gift Wrapping > Gift Boxes & Tins',
  'gifts-printing': 'Arts & Entertainment > Party & Celebration > Gift Giving',
  'party-theme': 'Arts & Entertainment > Party & Celebration > Party Supplies',
  occasions: 'Arts & Entertainment > Party & Celebration > Party Supplies',
  gergeaan: 'Arts & Entertainment > Party & Celebration > Party Supplies',
  ramadan: 'Arts & Entertainment > Party & Celebration > Party Supplies',
  eid: 'Arts & Entertainment > Party & Celebration > Party Supplies',
  'coloring-books': 'Media > Books',
  calendars: 'Office Supplies',
  'stationery-printing': 'Office Supplies',
  'desk-set': 'Office Supplies',
  stamps: 'Office Supplies',
  english: 'Office Supplies',
};

const plain = (s: string) => s
  .replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
  .replace(/\s+/g, ' ').trim();
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const kwd = (n: number) => `${n.toFixed(3)} KWD`;
const absImage = (u: string) => (/^https:\/\//.test(u) ? u : /^http:\/\//.test(u) ? null : `${SITE}/img/${u.replace(/^\.?\/?(img\/)?/, '')}`);
const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;

export type FeedReport = { rows: Row[]; skipped: { id: number; name: string; reason: string }[]; variable: { id: number; name: string; how: string }[] };

export async function metaCatalogRows(db: Db): Promise<FeedReport> {
  const products = await publicProducts(db);   // published only: drafts, private and archived products never appear
  const cats = (await db.query<{ slug: string; name_en: string; parent: string | null }>(
    'SELECT c.slug, c.name_en, p.name_en AS parent FROM categories c LEFT JOIN categories p ON p.id = c.parent_id')).rows;
  const catOf = new Map(cats.map(c => [c.slug, c]));
  const catalog = await loadCatalog(db, products.map(p => p.id));
  // Picture sizes (measured when uploaded): Meta wants at least 500 × 500, so smaller pictures are skipped. An unknown size is allowed.
  const sizes = new Map((await db.query<{ ref: string; width: number | null; height: number | null }>(
    "SELECT CASE WHEN storage_key LIKE 'woo/%' AND source_url IS NOT NULL THEN source_url ELSE storage_key END AS ref, width, height FROM media")).rows.map(r => [r.ref, r]));
  const bigEnough = (u: string) => { const s = sizes.get(u); return !s || s.width == null || s.height == null || (s.width >= 500 && s.height >= 500); };
  const rows: Row[] = [], skipped: FeedReport['skipped'] = [], variable: FeedReport['variable'] = [];

  for (const p of products) {
    const name = p.name.en || p.name.ar;
    const all = p.images.filter(u => bigEnough(u)).map(absImage).filter((u): u is string => !!u);
    if (!p.images.length) { skipped.push({ id: p.id, name, reason: 'no picture' }); continue; }
    if (!all.length) { skipped.push({ id: p.id, name, reason: 'every picture is smaller than 500 × 500' }); continue; }
    const images = all;

    // Price: what the product page opens with, at the smallest quantity.
    let price: number | null = null, sale: number | null = null, starting = false, note = '';
    const calc = p.card ? { qty: p.card.minQty, input: { diecut: { w: p.card.w / 10, h: p.card.h / 10, sides: 'single' as const, shape: p.card.shape } }, note: `${p.card.minQty} pieces, one side` } : CALC_DEFAULTS[p.pricingModel];
    try {
      if (calc) {
        const l = priceLine(catalog.get(p.id), { productId: p.id, qty: calc.qty, ...calc.input } as LineInput);
        price = l.was ?? l.total; sale = l.was != null ? l.total : null;
        starting = true; note = calc.note;
        variable.push({ id: p.id, name, how: `size calculator, priced at the page's opening choice (${calc.note})` });
      } else if (p.tiers.length) {
        const tier = p.tiers[0];
        const priced = p.options.filter(g => g.values.some(v => v.mult !== 1 || v.add !== 0));
        if (p.kind === 'variable') {
          // cheapest value of every option group, at the smallest quantity tier
          const options = Object.fromEntries(p.options.filter(g => g.values.length).map(g => [g.key, [...g.values].sort((a, b) => (a.mult - b.mult) || (a.add - b.add))[0].key]));
          const l = priceLine(catalog.get(p.id), { productId: p.id, qty: tier.qty, options } as LineInput);
          price = l.was ?? l.total; sale = l.was != null ? l.total : null;
        } else { price = tier.price; const s = salePrice(p.sale, price, true); sale = s < price ? s : null; }
        starting = p.tiers.length > 1 || priced.length > 0 || p.kind === 'variable';
        if (starting) {
          note = tier.qty > 1 ? `${tier.qty} pieces` : '';
          variable.push({ id: p.id, name, how: `${p.tiers.length} quantity tier${p.tiers.length > 1 ? 's' : ''}${priced.length ? `, ${priced.length} priced option group${priced.length > 1 ? 's' : ''}` : ''}: smallest tier (${tier.qty}) with the cheapest options` });
        }
      }
    } catch { price = null; }
    if (price == null || !(price > 0)) { skipped.push({ id: p.id, name, reason: 'no price' }); continue; }

    const c = p.category ? catOf.get(p.category) : undefined;
    const title = cut(p.name.ar && p.name.ar !== p.name.en ? `${p.name.en} | ${p.name.ar}` : name, 150);
    const about = plain(p.description.en || p.short.en || p.description.ar || p.short.ar || name);
    const description = cut(starting ? `${about} ${note ? `Starting price for ${note}` : 'Starting price'}; the final price depends on the quantity and options you choose.` : about, 5000);
    rows.push({
      id: String(p.id),
      title,
      description,
      availability: p.inStock ? 'in stock' : 'out of stock',
      condition: 'new',
      price: kwd(price),
      sale_price: sale != null ? kwd(sale) : '',   // only while a sale set in the back office is running
      link: `${SITE}/product/${encodeURIComponent(p.slug)}/`,
      image_link: images[0],
      additional_image_link: images.slice(1, 11).join(','),
      brand: 'Prime Printing',
      google_product_category: (p.category && GOOGLE_CATEGORY[p.category]) || '',
      product_type: c ? (c.parent ? `${c.parent} > ${c.name_en}` : c.name_en) : '',
      custom_label_0: starting ? 'starting_price' : '',
    });
  }
  return { rows, skipped, variable };
}

/** The CSV file: UTF-8 with a byte-order mark so Arabic titles open correctly in Excel and in Meta's preview. */
export function toCsv(rows: Row[]): string {
  return '\uFEFF' + [COLUMNS.join(','), ...rows.map(r => COLUMNS.map(k => csvCell(r[k])).join(','))].join('\r\n') + '\r\n';
}
