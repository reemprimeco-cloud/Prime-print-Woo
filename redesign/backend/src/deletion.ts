import type { Pool } from 'pg';
import type { FileStore } from './storage.ts';
import { INCOMING } from './orderFiles.ts';
import { removePhotoObject, type PhotoStore } from './mediaCopy.ts';

export class DeleteError extends Error {
  code: 'NOT_FOUND' | 'BLOCKED';
  constructor(code: 'NOT_FOUND' | 'BLOCKED', message: string) { super(message); this.code = code; }
}
type Stores = { photos?: PhotoStore; productFiles?: FileStore | null; orderFiles?: FileStore | null };

/** Deletes products. Orders already placed keep their own copy of the name and price. Photos nobody else uses are removed from storage. */
export async function deleteProducts(pool: Pool, ids: number[], st: Stores) {
  const rows = (await pool.query<{ id: number; digital: { storageKey?: string } | null }>('SELECT id, digital FROM products WHERE id = ANY($1)', [ids])).rows;
  if (!rows.length) throw new DeleteError('NOT_FOUND', 'Product not found');
  const have = rows.map(r => r.id);
  const media = (await pool.query<{ id: number; source_url: string | null }>('SELECT DISTINCT m.id, m.source_url FROM product_images pi JOIN media m ON m.id = pi.media_id WHERE pi.product_id = ANY($1)', [have])).rows;
  await pool.query('DELETE FROM products WHERE id = ANY($1)', [have]);
  const orphans = media.length ? (await pool.query<{ id: number; source_url: string | null }>(
    `DELETE FROM media m WHERE m.id = ANY($1) AND NOT EXISTS (SELECT 1 FROM product_images pi WHERE pi.media_id = m.id) RETURNING m.id, m.source_url`, [media.map(m => m.id)])).rows : [];
  if (st.photos) for (const m of orphans) if (m.source_url) await removePhotoObject(st.photos, m.source_url);
  if (st.productFiles) for (const r of rows) if (r.digital?.storageKey) await st.productFiles.remove(r.digital.storageKey).catch(() => undefined);
  return { deleted: have.length, photosRemoved: orphans.length };
}

async function removeOrderFiles(pool: Pool, orderIds: number[], store?: FileStore | null, keepUploads = false) {
  const files = (await pool.query<{ storage_key: string }>('SELECT f.storage_key FROM order_files f JOIN order_items i ON i.id = f.order_item_id WHERE i.order_id = ANY($1) AND f.purged_at IS NULL', [orderIds])).rows;
  if (store) for (const f of files) if (!(keepUploads && f.storage_key.startsWith(INCOMING))) await store.remove(f.storage_key).catch(() => undefined);
  return files.length;
}

/** Deletes one order with its items, payments, files and history. A paid order is accounting: only allowed when the site is in test mode. */
export async function deleteOrder(pool: Pool, id: number, o: { testMode: boolean; orderFiles?: FileStore | null }) {
  const row = (await pool.query<{ number: string; paid: boolean; is_test: boolean }>(
    "SELECT number, is_test, EXISTS (SELECT 1 FROM payments p WHERE p.order_id = orders.id AND p.status IN ('paid', 'partially_refunded', 'refunded')) AS paid FROM orders WHERE id = $1", [id])).rows[0];
  if (!row) throw new DeleteError('NOT_FOUND', 'Order not found');
  if (row.paid && !o.testMode && !row.is_test) throw new DeleteError('BLOCKED', 'This order has a payment. Cancel it and refund instead; paid orders are accounting records and are kept.');
  await removeOrderFiles(pool, [id], o.orderFiles, !row.paid);   // never paid: the customer may still have it in the cart, so their uploads stay for the 15 days every upload gets
  await pool.query('DELETE FROM notifications WHERE order_id = $1', [id]);
  await pool.query('DELETE FROM review_requests WHERE order_id = $1', [String(id)]);   // and the review with it
  await pool.query('DELETE FROM orders WHERE id = $1', [id]);
  return { number: row.number };
}

/**
 * Erases a customer's personal data. Their orders stay (accounting) but lose the name, phone, email and address.
 * Refused while any of their orders is still being worked on.
 */
export async function eraseCustomer(pool: Pool, email: string, o: { orderFiles?: FileStore | null }) {
  const orders = (await pool.query<{ id: number; stage: string; customer_id: number | null }>(
    `SELECT o.id, o.stage, o.customer_id FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.guest_email = $1 OR c.email = $1`, [email])).rows;
  const account = (await pool.query<{ id: number }>('SELECT id FROM customers WHERE email = $1', [email])).rows[0];
  if (!orders.length && !account) throw new DeleteError('NOT_FOUND', 'No customer with this email');
  const open = orders.filter(r => !['delivered', 'cancelled'].includes(r.stage)).length;
  if (open) throw new DeleteError('BLOCKED', `${open} order(s) of this customer are still open. Finish or cancel them first.`);
  const ids = orders.map(r => r.id);
  if (ids.length) {
    await removeOrderFiles(pool, ids, o.orderFiles);
    await pool.query("UPDATE orders SET contact_name = 'Deleted customer', contact_phone = NULL, guest_email = 'erased-' || id || '@erased.invalid', customer_id = NULL, address_snapshot = NULL, customer_note = NULL, company_name = NULL, tax_number = NULL, gift_name = NULL, gift_phone = NULL, gift_note = NULL, tracking = NULL WHERE id = ANY($1)", [ids]);
    await pool.query('DELETE FROM notifications WHERE order_id = ANY($1)', [ids]);
    await pool.query('DELETE FROM review_requests WHERE order_id = ANY($1)', [ids.map(String)]);   // name, email and their review
  }
  await pool.query('DELETE FROM quote_requests WHERE lower(email) = lower($1) OR customer_id = $2', [email, account?.id ?? null]);   // name, phone, email and what they asked for; a paid one lives on as its order
  if (account) await pool.query('DELETE FROM customers WHERE id = $1', [account.id]);
  return { orders: ids.length, account: !!account };
}
