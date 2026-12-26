import type { Db } from './db/types.ts';

/**
 * Counted stock (products.stock_qty; NULL = not counted, always available). Pieces leave the count when an order is paid, not when it is placed,
 * so an abandoned payment page holds nothing. What each line took is kept on the line (order_items.stock_taken), so nothing is taken or given back twice.
 */
export const IN_STOCK = '(p.in_stock AND coalesce(p.stock_qty, 1) > 0)';

/** The order was paid. Returns the products that were sold beyond what was left (two people paid for the last one). */
export async function takeStock(db: Db, orderId: number): Promise<{ name: string; sold: number; had: number }[]> {
  const items = (await db.query<{ id: number; product_id: number; qty: number; name: string }>(
    `SELECT i.id, i.product_id, i.qty, i.product_name_en AS name FROM order_items i JOIN orders o ON o.id = i.order_id JOIN products p ON p.id = i.product_id
      WHERE i.order_id = $1 AND i.stock_taken = 0 AND p.stock_qty IS NOT NULL AND NOT o.is_test ORDER BY i.product_id, i.id`, [orderId])).rows;   // one order of locks for everyone
  const short: { name: string; sold: number; had: number }[] = [];
  for (const i of items) {
    const had = (await db.query<{ stock_qty: number | null }>('SELECT stock_qty FROM products WHERE id = $1 FOR UPDATE', [i.product_id])).rows[0]?.stock_qty;
    if (had == null) continue;
    const take = Math.min(had, i.qty);
    if (take) {
      await db.query('UPDATE products SET stock_qty = stock_qty - $2 WHERE id = $1', [i.product_id, take]);
      await db.query('UPDATE order_items SET stock_taken = $2 WHERE id = $1', [i.id, take]);
    }
    if (take < i.qty) short.push({ name: i.name, sold: i.qty, had });
  }
  return short;
}

/** The order was cancelled: what it took goes back on the shelf. */
export async function returnStock(db: Db, orderId: number): Promise<void> {
  const items = (await db.query<{ id: number; product_id: number; stock_taken: number }>('SELECT id, product_id, stock_taken FROM order_items WHERE order_id = $1 AND stock_taken > 0 AND product_id IS NOT NULL ORDER BY product_id, id', [orderId])).rows;
  for (const i of items) {
    await db.query('UPDATE products SET stock_qty = stock_qty + $2 WHERE id = $1 AND stock_qty IS NOT NULL', [i.product_id, i.stock_taken]);
    await db.query('UPDATE order_items SET stock_taken = 0 WHERE id = $1', [i.id]);
  }
}

/** Before the payment page opens: an order placed earlier may ask for more than is left now. Prices agreed in a quote are not held back. */
export async function stockShort(db: Db, orderId: number): Promise<{ productId: number; left: number } | null> {
  const r = (await db.query<{ id: number; left: number }>(
    `SELECT p.id, p.stock_qty AS left FROM order_items i JOIN orders o ON o.id = i.order_id JOIN products p ON p.id = i.product_id
      WHERE i.order_id = $1 AND p.stock_qty IS NOT NULL AND NOT o.is_test AND i.config->>'quote' IS NULL GROUP BY p.id, p.stock_qty HAVING sum(i.qty) > p.stock_qty LIMIT 1`, [orderId])).rows[0];
  return r ? { productId: Number(r.id), left: Number(r.left) } : null;
}
export const leftMessage = (left: number) => (left > 0 ? `Only ${left} left` : 'Sold out');
