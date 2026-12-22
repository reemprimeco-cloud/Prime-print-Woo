import { createHmac, timingSafeEqual } from 'node:crypto';

/** The customer's own design files can be used again: the reorder answer carries a signed pass per item, and the new order copies the files with it. Lives a little longer than a saved cart (14 days). */
const REUSE_DAYS = 15;
const reuseSig = (secret: string, item: number, exp: number) => createHmac('sha256', secret).update(`reuse-files.${item}.${exp}`).digest('base64url');
export const reusePass = (secret: string, item: number, now = Date.now()) => { const exp = Math.floor(now / 1000) + REUSE_DAYS * 86400; return `${exp}.${reuseSig(secret, item, exp)}`; };
export function checkReusePass(secret: string, item: number, pass: string, now = Date.now()) {
  const [e, sig = ''] = pass.split('.'), exp = Number(e);
  if (!Number.isInteger(exp) || exp * 1000 < now) return false;
  const want = Buffer.from(reuseSig(secret, item, exp)), got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** "Order again": rebuilds the cart lines of an old order from what was stored, priced with today's prices. Anything that cannot be bought now is reported, not silently dropped. */
import type { Db } from './db/types.ts';
import { loadCatalog } from './catalog.ts';
import { PricingError, priceLine, type LineInput } from './pricing/index.ts';
import { specOf } from './orders.ts';
import { mediaRef } from './serialize.ts';

export type ReorderResult = {
  lines: { line: LineInput; unit: number; total: number; qty: number; name: { en: string; ar: string }; spec: unknown; image: string | null; /** the design files sent with the old order that are still kept */ files: string[]; /** a design was sent, but its keeping time is over */ filesGone: boolean; reuse: { item: number; pass: string } | null }[];
  skipped: { name: { en: string; ar: string }; reason: string }[];
};

export async function reorderLines(db: Db, orderId: number, secret: string): Promise<ReorderResult> {
  const items = (await db.query<{ id: number; product_id: number | null; product_name_en: string; product_name_ar: string | null; spec: unknown; config: LineInput | null }>(
    'SELECT id, product_id, product_name_en, product_name_ar, spec, config FROM order_items WHERE order_id = $1 ORDER BY position', [orderId])).rows;
  const catalog = await loadCatalog(db, [...new Set(items.map(i => i.product_id).filter((x): x is number => x != null))]);
  const imgs = items.length ? (await db.query<{ product_id: number; storage_key: string; source_url: string | null }>(
    'SELECT DISTINCT ON (pi.product_id) pi.product_id, m.storage_key, m.source_url FROM product_images pi JOIN media m ON m.id = pi.media_id WHERE pi.product_id = ANY($1) ORDER BY pi.product_id, pi.position',
    [[...new Set(items.map(i => i.product_id).filter((x): x is number => x != null))]])).rows : [];
  const sent = (await db.query<{ item: number; name: string; gone: boolean }>(
    "SELECT f.order_item_id AS item, f.original_name AS name, f.purged_at IS NOT NULL AS gone FROM order_files f JOIN order_items i ON i.id = f.order_item_id WHERE i.order_id = $1 AND f.kind = 'artwork' ORDER BY f.id", [orderId])).rows;
  const out: ReorderResult = { lines: [], skipped: [] };
  for (const i of items) {
    const name = { en: i.product_name_en, ar: i.product_name_ar ?? i.product_name_en };
    if (i.product_id == null || !i.config) { out.skipped.push({ name, reason: 'This product is no longer in the store' }); continue; }
    try {
      const priced = priceLine(catalog.get(i.product_id), i.config);
      if (priced.quote) { out.skipped.push({ name, reason: 'This size needs a quote' }); continue; }
      const im = imgs.find(x => x.product_id === i.product_id);
      const mine = sent.filter(f => f.item === i.id), kept = mine.filter(f => !f.gone).map(f => f.name);
      out.lines.push({ files: kept, filesGone: mine.length > 0 && !kept.length, reuse: kept.length ? { item: i.id, pass: reusePass(secret, i.id) } : null, line: i.config, unit: priced.unit, total: priced.total, qty: priced.qty, name, spec: (i.config.sticker || i.config.diecut || i.config.bag) && !i.config.extras ? await specOf(db, i.config) : i.spec, image: im ? mediaRef(im) : null });
    } catch (e) { out.skipped.push({ name, reason: e instanceof PricingError ? e.message : 'Cannot be ordered again' }); }
  }
  return out;
}
