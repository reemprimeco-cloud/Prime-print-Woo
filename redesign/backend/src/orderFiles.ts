import type { Pool } from 'pg';
import type { FileStore } from './storage.ts';

/** Customers can add or replace artwork until printing starts. */
export const UPLOAD_STAGES = ['new', 'artwork', 'proof'];
export const ARTWORK_EXT = ['pdf', 'png', 'jpg', 'jpeg', 'svg', 'psd', 'ai', 'eps', 'tif', 'tiff', 'zip'];
export const MAX_FILES_PER_ITEM = 10;

/**
 * Deletes customer artwork whose time is up, to save space. A file is only deleted once its order is finished
 * (delivered or cancelled): artwork for a job still being printed is never removed from under it.
 * The database row stays, marked purged, so the order still shows what was sent.
 */
/** Files uploaded while shopping wait under incoming/<yyyymmdd>/ until the order attaches them. Those never attached are deleted after 3 days. */
export const INCOMING = 'incoming/';
export async function purgeAbandonedUploads(pool: Pool, store: FileStore, days = 3) {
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
export async function purgeExpiredFiles(pool: Pool, store: FileStore, limit = 200) {
  const rows = (await pool.query<{ id: number; storage_key: string }>(
    `SELECT f.id, f.storage_key FROM order_files f JOIN order_items i ON i.id = f.order_item_id JOIN orders o ON o.id = i.order_id
      WHERE f.purged_at IS NULL AND f.expires_at < now() AND o.stage IN ('delivered', 'cancelled') ORDER BY f.expires_at LIMIT $1`, [limit])).rows;
  let removed = 0;
  for (const r of rows) {
    await store.remove(r.storage_key);
    await pool.query('UPDATE order_files SET purged_at = now() WHERE id = $1', [r.id]);
    removed++;
  }
  return { removed };
}
