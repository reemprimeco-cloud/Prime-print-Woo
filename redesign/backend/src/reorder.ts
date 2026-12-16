/** "Order again": rebuilds the cart lines of an old order from what was stored, priced with today's prices. Anything that cannot be bought now is reported, not silently dropped. */
import type { Db } from './db/types.ts';
import { loadCatalog } from './catalog.ts';
import { PricingError, priceLine, type LineInput } from './pricing/index.ts';
import { mediaRef } from './serialize.ts';

export type ReorderResult = {
  lines: { line: LineInput; unit: number; total: number; qty: number; name: { en: string; ar: string }; spec: unknown; image: string | null }[];
  skipped: { name: { en: string; ar: string }; reason: string }[];
};

export async function reorderLines(db: Db, orderId: number): Promise<ReorderResult> {
  const items = (await db.query<{ product_id: number | null; product_name_en: string; product_name_ar: string | null; spec: unknown; config: LineInput | null }>(
    'SELECT product_id, product_name_en, product_name_ar, spec, config FROM order_items WHERE order_id = $1 ORDER BY position', [orderId])).rows;
  const catalog = await loadCatalog(db, [...new Set(items.map(i => i.product_id).filter((x): x is number => x != null))]);
  const imgs = items.length ? (await db.query<{ product_id: number; storage_key: string; source_url: string | null }>(
    'SELECT DISTINCT ON (pi.product_id) pi.product_id, m.storage_key, m.source_url FROM product_images pi JOIN media m ON m.id = pi.media_id WHERE pi.product_id = ANY($1) ORDER BY pi.product_id, pi.position',
    [[...new Set(items.map(i => i.product_id).filter((x): x is number => x != null))]])).rows : [];
  const out: ReorderResult = { lines: [], skipped: [] };
  for (const i of items) {
    const name = { en: i.product_name_en, ar: i.product_name_ar ?? i.product_name_en };
    if (i.product_id == null || !i.config) { out.skipped.push({ name, reason: 'This product is no longer in the store' }); continue; }
    try {
      const priced = priceLine(catalog.get(i.product_id), i.config);
      if (priced.quote) { out.skipped.push({ name, reason: 'This size needs a quote' }); continue; }
      const im = imgs.find(x => x.product_id === i.product_id);
      out.lines.push({ line: i.config, unit: priced.unit, total: priced.total, qty: priced.qty, name, spec: i.spec, image: im ? mediaRef(im) : null });
    } catch (e) { out.skipped.push({ name, reason: e instanceof PricingError ? e.message : 'Cannot be ordered again' }); }
  }
  return out;
}
