import type { Pool } from 'pg';
import type { FileStore } from './storage.ts';

/** Customers can add or replace artwork until printing starts. */
export const UPLOAD_STAGES = ['new', 'artwork', 'proof'];
export const ARTWORK_EXT = ['pdf', 'png', 'jpg', 'jpeg', 'svg', 'psd', 'ai', 'eps', 'tif', 'tiff', 'zip'];
export const MAX_FILES_PER_ITEM = 24;

/** Customer files (and the print files made from them) are kept until the order is finished, then for two more weeks. */
export const KEEP_DAYS_AFTER_DONE = 14;
/**
 * Deletes customer artwork two weeks after its order was delivered or cancelled, to save space. Artwork for a job still being
 * worked on is never removed from under it, however long that takes. The database row stays, marked purged, so the order
 * still shows what was sent.
 */
/** Files uploaded while shopping wait under incoming/<yyyymmdd>/ until the order attaches them. Those never attached are deleted after 15 days: a cart keeps its files for 14. */
export const INCOMING = 'incoming/';
export async function purgeAbandonedUploads(pool: Pool, store: FileStore, days = 15) {
  const cutoff = Number(new Date(Date.now() - days * 864e5).toISOString().slice(0, 10).replace(/-/g, ''));
  let removed = 0;
  for (const folder of await store.list(INCOMING)) {
    if (!/^\d{8}\/$/.test(folder) || Number(folder.slice(0, 8)) >= cutoff) continue;
    for (const name of await store.list(INCOMING + folder)) {
      if (name.endsWith('/')) continue;
      const key = INCOMING + folder + name;
      if ((await pool.query('SELECT 1 FROM order_files WHERE storage_key = $1', [key])).rowCount) continue;   // belongs to an order: kept
      await store.remove(key); removed++;
    }
  }
  return { removed };
}
/** Files of orders that no longer exist (deleted outside the admin, e.g. test orders) are removed from storage too. */
export async function purgeOrphanOrderFiles(pool: Pool, store: FileStore, limit = 500) {
  let removed = 0;
  const walk = async (prefix: string): Promise<string[]> => {
    const out: string[] = [];
    for (const name of await store.list(prefix)) out.push(...(name.endsWith('/') ? await walk(prefix + name) : [prefix + name]));
    return out;
  };
  for (const folder of await store.list('orders/')) {
    if (!/^\d+\/$/.test(folder)) continue;
    if ((await pool.query('SELECT 1 FROM orders WHERE id = $1', [Number(folder.slice(0, -1))])).rowCount) continue;   // the order still exists: its files follow its own rules
    for (const key of await walk('orders/' + folder)) { if (removed >= limit) return { removed }; await store.remove(key); removed++; }
  }
  return { removed };
}
export async function purgeExpiredFiles(pool: Pool, store: FileStore, limit = 200, keepDays = KEEP_DAYS_AFTER_DONE) {
  const rows = (await pool.query<{ id: number; storage_key: string }>(
    `SELECT f.id, f.storage_key FROM order_files f JOIN order_items i ON i.id = f.order_item_id JOIN orders o ON o.id = i.order_id
      WHERE f.purged_at IS NULL AND o.stage IN ('delivered', 'cancelled')
        AND coalesce((SELECT max(e.at) FROM order_events e WHERE e.order_id = o.id AND e.to_stage IN ('delivered', 'cancelled')), o.cancelled_at, o.placed_at)
            < now() - make_interval(days => $2)
      ORDER BY f.id LIMIT $1`, [limit, keepDays])).rows;
  let removed = 0;
  for (const r of rows) {
    await store.remove(r.storage_key);
    await pool.query('UPDATE order_files SET purged_at = now() WHERE id = $1', [r.id]);
    removed++;
  }
  return { removed };
}
