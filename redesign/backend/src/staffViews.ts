import { promisedAt } from './promise.ts';
import { SALE_SQL } from './catalog.ts';
import type { Sale } from './pricing/sale.ts';
import { productionInfo, productionTotals } from './production.ts';
import { ARTWORK_STATE } from './artworkNeed.ts';
import type { Db } from './db/types.ts';
import { mediaRef } from './serialize.ts';

/** The shop only sees orders whose payment went through (or later refunded). One that stopped at the payment page stays in the database and shows up by itself if it is paid. */
export const PAID_ORDER = "(o.total <= 0 OR EXISTS (SELECT 1 FROM payments y WHERE y.order_id = o.id AND y.status IN ('paid', 'partially_refunded', 'refunded')))";

/** Everything the back office needs about recent orders, in a few queries. Staff only: includes contact details and internal notes. */
export async function staffBoard(db: Db, limit = 300, staffId?: number) {
  const orders = (await db.query<{
    id: number; number: string; stage: string; placed_at: Date; due_at: Date | null; eta: Date | null; delivery_method: 'delivery' | 'pickup' | 'digital'; proof_required: boolean; proof_status: string;
    subtotal: number; discount: number; delivery_fee: number; total: number; contact_name: string; contact_phone: string | null; guest_email: string | null; customer_id: number | null;
    company_name: string | null; tax_number: string | null; whatsapp_optin: boolean; customer_note: string | null; address_snapshot: unknown; customer_email: string | null; is_test: boolean; seen: boolean; coupon_code: string | null;
  }>(
    `SELECT o.id, o.number, o.stage, o.placed_at, o.due_at, o.eta, o.delivery_method, o.proof_required, o.proof_status, o.subtotal, o.discount, o.delivery_fee, o.total,
            o.contact_name, o.contact_phone, o.guest_email, o.customer_id, o.company_name, o.tax_number, o.whatsapp_optin, o.customer_note, o.address_snapshot, c.email AS customer_email, o.is_test,
            EXISTS (SELECT 1 FROM staff_order_views v WHERE v.order_id = o.id AND v.staff_id = $2) AS seen,
            (SELECT code::text FROM coupons WHERE id = o.coupon_id) AS coupon_code
       FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE ${PAID_ORDER} ORDER BY o.placed_at DESC, o.id DESC LIMIT $1`, [limit, staffId ?? null])).rows;
  const ids = orders.map(o => o.id);
  if (!ids.length) return { orders: [], drivers: (await drivers(db)) };
  const items = (await db.query<{ id: number; order_id: number; product_id: number | null; product_name_en: string; product_name_ar: string | null; qty: number; line_total: number; spec: unknown; config: unknown; model: string | null; ready_on: string | null; artwork_kind: string; image: string | null }>(
    `SELECT i.id, i.order_id, i.product_id, i.product_name_en, i.product_name_ar, i.qty, i.line_total, i.spec, i.config, p.pricing_model::text AS model, p.pricing_config->>'readyOn' AS ready_on, ${ARTWORK_STATE} AS artwork_kind,
            (SELECT CASE WHEN m.storage_key LIKE 'woo/%' AND m.source_url IS NOT NULL THEN m.source_url ELSE m.storage_key END FROM product_images pi JOIN media m ON m.id = pi.media_id WHERE pi.product_id = i.product_id ORDER BY pi.position LIMIT 1) AS image
       FROM order_items i LEFT JOIN products p ON p.id = i.product_id WHERE i.order_id = ANY($1) ORDER BY i.order_id, i.position`, [ids])).rows;
  const files = (await db.query<{ order_item_id: number; original_name: string; check_status: string; expired: boolean; expires_at: Date }>('SELECT order_item_id, original_name, check_status, (purged_at IS NOT NULL) AS expired, expires_at FROM order_files WHERE order_item_id = ANY($1) AND kind = \'artwork\'', [items.map(i => i.id)])).rows;
  const pays = (await db.query<{ order_id: number; method: string; gateway: string | null; status: string; gateway_ref: string | null; tran_id: string | null; track_id: string | null }>(
    "SELECT DISTINCT ON (order_id) order_id, method, gateway, status, gateway_ref, raw_webhook->>'tran_id' AS tran_id, raw_webhook->>'track_id' AS track_id FROM payments WHERE order_id = ANY($1) ORDER BY order_id, id DESC", [ids])).rows;
  const ships = (await db.query<{ order_id: number; status: string; tracking_no: string | null; driver: string | null; driver_phone: string | null }>(
    'SELECT DISTINCT ON (s.order_id) s.order_id, s.status, s.tracking_no, d.name AS driver, d.phone AS driver_phone FROM shipments s LEFT JOIN drivers d ON d.id = s.driver_id WHERE s.order_id = ANY($1) ORDER BY s.order_id, s.id DESC', [ids])).rows;
  const notes = (await db.query<{ order_id: number; at: Date; note: string; by: string | null }>(
    "SELECT e.order_id, e.at, e.note, s.name AS by FROM order_events e LEFT JOIN staff s ON s.id = e.actor_staff WHERE e.order_id = ANY($1) AND e.kind = 'note' ORDER BY e.at", [ids])).rows;
  const events = (await db.query<{ order_id: number; at: Date; kind: string; to_stage: string | null; note: string | null; by: string | null }>(
    "SELECT e.order_id, e.at, e.kind, e.to_stage, e.note, s.name AS by FROM order_events e LEFT JOIN staff s ON s.id = e.actor_staff WHERE e.order_id = ANY($1) AND e.kind <> 'note' ORDER BY e.at, e.id", [ids])).rows;
  // for the board's time chip: when it was paid, when it was completed, and whether the review email has gone out
  const times = new Map((await db.query<{ id: number; paid_at: Date | null; review_at: Date | null }>(
    `SELECT o.id, coalesce((SELECT min(p.paid_at) FROM payments p WHERE p.order_id = o.id AND p.status IN ('paid', 'partially_refunded', 'refunded')), CASE WHEN o.total <= 0 THEN o.placed_at END) AS paid_at,
            (SELECT q.sent_at FROM review_requests q WHERE q.order_id = o.id::text) AS review_at FROM orders o WHERE o.id = ANY($1)`, [ids])).rows.map(r => [r.id, r]));
  const promise = (o: { id: number; delivery_method: string }) => {
    const mine = events.filter(e => e.order_id === o.id), started = mine.find(e => e.to_stage === 'production')?.at;   // a file replaced after printing began does not move the promise
    const uploads = mine.filter(e => e.kind === 'file_uploaded' && (!started || e.at <= started));
    return promisedAt({ readyOn: items.filter(i => i.order_id === o.id && i.ready_on).map(i => i.ready_on!).sort().pop() ?? null, digital: o.delivery_method === 'digital', paidAt: times.get(o.id)?.paid_at ?? null, lastFileAt: uploads[uploads.length - 1]?.at ?? null,
      waitingForFile: items.some(i => i.order_id === o.id && i.artwork_kind === 'later' && !files.some(f => f.order_item_id === i.id)) });
  };
  const made = new Map(items.map(i => [i.id, productionInfo(i.model, i.config, i.qty)]));
  return {
    orders: orders.map(o => ({
      production: productionTotals(items.filter(i => i.order_id === o.id).map(i => made.get(i.id) ?? null)),
      id: o.id, number: o.number, test: o.is_test, seen: o.seen, stage: o.stage, placedAt: o.placed_at, dueAt: o.due_at, promisedAt: promise(o), completedAt: o.stage === 'delivered' ? events.filter(e => e.order_id === o.id && e.to_stage === 'delivered').pop()?.at ?? null : null, reviewSentAt: times.get(o.id)?.review_at ?? null, eta: o.eta, deliveryMethod: o.delivery_method, proofRequired: o.proof_required, proofStatus: o.proof_status,
      totals: { subtotal: o.subtotal, discount: o.discount, delivery: o.delivery_fee, total: o.total }, coupon: o.coupon_code,
      contact: { name: o.contact_name, phone: o.contact_phone, email: o.customer_email ?? o.guest_email, whatsapp: o.whatsapp_optin }, customerNote: o.customer_note,
      company: o.company_name ? { name: o.company_name, taxNumber: o.tax_number } : null, address: o.address_snapshot,
      payment: pays.find(p => p.order_id === o.id) ? { method: pays.find(p => p.order_id === o.id)!.method, gateway: pays.find(p => p.order_id === o.id)!.gateway, status: pays.find(p => p.order_id === o.id)!.status, ref: pays.find(p => p.order_id === o.id)!.gateway_ref, tranId: pays.find(p => p.order_id === o.id)!.tran_id, trackId: pays.find(p => p.order_id === o.id)!.track_id } : null,
      shipment: ships.find(s => s.order_id === o.id) ? { driver: ships.find(s => s.order_id === o.id)!.driver, driverPhone: ships.find(s => s.order_id === o.id)!.driver_phone, tracking: ships.find(s => s.order_id === o.id)!.tracking_no, status: ships.find(s => s.order_id === o.id)!.status } : null,
      items: items.filter(i => i.order_id === o.id).map(i => ({
        productId: i.product_id, name: { en: i.product_name_en, ar: i.product_name_ar ?? i.product_name_en }, qty: i.qty, total: i.line_total, spec: i.spec, production: made.get(i.id)?.text ?? null, artwork: i.artwork_kind, image: i.image,
        files: files.filter(f => f.order_item_id === i.id).map(f => ({ name: f.original_name, status: f.check_status, expired: f.expired, expiresAt: f.expires_at })),
      })),
      notes: notes.filter(n => n.order_id === o.id).map(n => ({ by: n.by ?? 'Staff', at: n.at, text: n.note })),
      events: events.filter(e => e.order_id === o.id).map(e => ({ at: e.at, kind: e.kind, stage: e.to_stage, note: e.note, by: e.by })),
    })),
    drivers: await drivers(db),
  };
}
export async function drivers(db: Db) {
  return (await db.query<{ id: number; name: string; phone: string }>('SELECT id, name, phone FROM drivers WHERE active ORDER BY name')).rows;
}

/** Every product for the back office, whatever its status. */
export async function staffProducts(db: Db) {
  const rows = (await db.query<{ id: number; slug_en: string; status: string; kind: string; in_stock: boolean; stock_qty: number | null; name_en: string; name_ar: string | null; short_en: string | null; short_ar: string | null; description_en: string | null; description_ar: string | null; category: string | null; turnaround_days: number; designer_enabled: boolean; upload_enabled: boolean; later_enabled: boolean; allow_artwork: boolean; ready_made: boolean; requires_proof: boolean; ar_status: string; sold_count: number; pricing_model: string; woo_id: number | null; tags: string[]; old_slugs: string[]; ready_on: string | null; pack: number | null; pack_unit: 'set' | 'cup' | null; pack_in: 'carton' | null; sale: Sale | null }>(
    `SELECT p.id, p.slug_en, p.status, p.kind, p.in_stock, p.stock_qty, p.name_en, p.name_ar, p.short_en, p.short_ar, p.description_en, p.description_ar, c.slug AS category, p.turnaround_days, p.designer_enabled, p.upload_enabled, p.later_enabled, p.allow_artwork, p.ready_made, p.requires_proof, p.ar_status, p.sold_count, p.pricing_model, p.woo_id, p.tags, p.old_slugs, p.pricing_config->>'readyOn' AS ready_on, (p.pricing_config->>'pack')::int AS pack, p.pricing_config->>'packUnit' AS pack_unit, p.pricing_config->>'packIn' AS pack_in, ${SALE_SQL}
       FROM products p LEFT JOIN categories c ON c.id = p.category_id ORDER BY p.position, p.id`)).rows;
  const ids = rows.map(r => r.id);
  const tiers = ids.length ? (await db.query<{ product_id: number; qty: number; base_price: number }>('SELECT product_id, qty, base_price FROM price_tiers WHERE product_id = ANY($1) ORDER BY qty', [ids])).rows : [];
  const imgs = ids.length ? (await db.query<{ product_id: number; storage_key: string; source_url: string | null }>('SELECT pi.product_id, m.storage_key, m.source_url FROM product_images pi JOIN media m ON m.id = pi.media_id WHERE pi.product_id = ANY($1) ORDER BY pi.position', [ids])).rows : [];
  const groups = ids.length ? (await db.query<{ id: number; product_id: number; key: string; label_en: string; label_ar: string }>("SELECT id, product_id, key, label_en, label_ar FROM option_groups WHERE product_id = ANY($1) AND kind = 'choice' ORDER BY position, id", [ids])).rows : [];
  const values = groups.length ? (await db.query<{ group_id: number; key: string; label_en: string; label_ar: string; mult: number; add_price: number; is_default: boolean; image: string | null; price_tiers: [number, number][] | null; details_en: string | null; details_ar: string | null; unit_price: number }>(
    'SELECT group_id, key, label_en, label_ar, mult, add_price, is_default, image, price_tiers, details_en, details_ar, unit_price FROM option_values WHERE group_id = ANY($1) ORDER BY position, id', [groups.map(g => g.id)])).rows : [];
  return rows.map(r => ({
    id: r.id, slug: r.slug_en, status: r.status, kind: r.kind, inStock: r.in_stock, stockQty: r.stock_qty, name: { en: r.name_en, ar: r.name_ar ?? '' }, short: { en: r.short_en ?? '', ar: r.short_ar ?? '' }, description: { en: r.description_en ?? '', ar: r.description_ar ?? '' },
    category: r.category, turnaround: r.turnaround_days, readyOn: r.ready_on, pack: r.pack, packUnit: r.pack_unit, packIn: r.pack_in, designer: r.designer_enabled, upload: r.upload_enabled, later: r.later_enabled, allowArtwork: r.allow_artwork, readyMade: r.ready_made, proof: r.requires_proof, arStatus: r.ar_status, sold: r.sold_count, pricingModel: r.pricing_model, fromOld: r.woo_id != null, tags: r.tags, sale: r.sale, oldSlugs: r.old_slugs ?? [],
    options: groups.filter(g => g.product_id === r.id).map(g => ({ key: g.key, label: { en: g.label_en, ar: g.label_ar }, values: values.filter(v => v.group_id === g.id).map(v => ({
      key: v.key, label: { en: v.label_en, ar: v.label_ar }, mult: Number(v.mult), add: Number(v.add_price), unit: Number(v.unit_price), isDefault: v.is_default, image: v.image, tiers: v.price_tiers, details: v.details_en || v.details_ar ? { en: v.details_en ?? '', ar: v.details_ar ?? '' } : null })) })),
    tiers: tiers.filter(t => t.product_id === r.id).map(t => [t.qty, t.base_price]), images: imgs.filter(i => i.product_id === r.id).map(i => mediaRef(i)),
  }));
}
