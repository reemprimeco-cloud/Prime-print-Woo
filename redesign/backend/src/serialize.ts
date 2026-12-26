import type { Faces } from './print/faces.ts';
import { IN_STOCK } from './stock.ts';
import { isBoxKind } from './print/box.ts';
import { SALE_SQL } from './catalog.ts';
import { priceCard, type CardConfig, type SheetList } from './pricing/cardPrice.ts';
import { saleRunning, type Sale } from './pricing/sale.ts';
import { ARTWORK_STATE, LINE_TAKES_FILE } from './artworkNeed.ts';
import { UPLOAD_STAGES } from './orderFiles.ts';
import type { Db } from './db/types.ts';
import { flowFor, type Stage } from './flow.ts';

/** A photo is a file name bundled with the store, or (imported products, until their files are copied over) the address on the old site. */
export const mediaRef = (m: { storage_key: string; source_url: string | null }) => (m.storage_key.startsWith('woo/') && m.source_url ? m.source_url : m.storage_key);

/** What the public API returns. Never includes pricing_config (cost rates and markups; only its `card` and `sheets` parts, which hold selling prices) or anything staff-only. */
type ProductRow = {
  id: number; slug_en: string; category: string | null; status: string; in_stock: boolean; stock_qty: number | null; name_en: string; name_ar: string | null; short_en: string | null; short_ar: string | null;
  description_en: string | null; description_ar: string | null; badge_en: string | null; badge_ar: string | null; card: CardConfig | null; sheets: SheetList | null; cup: { pieces?: number } | null; photo_cal: object | null; name_art: { design: 'cassette'; field: string } | null; any_qty: boolean | null; ready_on: string | null; pack: number | null; pack_unit: 'set' | 'cup' | null; pack_in: 'carton' | null; stand: { option: string; upload: string; ready?: Record<string, string> } | null; wrap: { size?: string; pieces?: number } | null; box: string | null; faces: Faces | null; kind: string; old_slugs: string[]; digital: { downloadLimit?: number; expiryDays?: number } | null; pricing_model: string; turnaround_days: number; ready_made: boolean; extras: unknown[] | null; allow_artwork: boolean; requires_proof: boolean; designer_enabled: boolean; upload_enabled: boolean; later_enabled: boolean; print_prep: string | null; sale: Sale | null;
};

/** The lowest price a customer can pay: the first quantity with the cheapest choice of each option. Null when that is 0 (no price set yet). */
function fromPriceOf(t: { qty: number; base_price: number }[], groups: { mult: number; add_price: number; unit_price: number; price_tiers: [number, number][] | null }[][]) {
  const q = t[0].qty;
  let base = Number(t[0].base_price), unit = 0, mult = 1, add = 0;
  const own = groups.find(vs => vs.some(v => v.price_tiers?.length));
  if (own) base = Math.min(...own.map(v => Number(v.price_tiers?.find(x => Number(x[0]) === q)?.[1] ?? t[0].base_price)));
  for (const vs of groups) {
    if (!vs.length) continue;
    const cost = (v: typeof vs[number]) => (base + q * (unit + Number(v.unit_price))) * mult * Number(v.mult) + add + Number(v.add_price);
    const v = vs.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    unit += Number(v.unit_price); mult *= Number(v.mult); add += Number(v.add_price);
  }
  const total = Math.round(((base + q * unit) * mult + add) * 1000) / 1000;
  return total > 0 ? total : null;
}

export async function publicProducts(db: Db, opts: { slug?: string; category?: string } = {}) {
  const where = ["p.status = 'published'"]; const params: unknown[] = [];
  if (opts.slug) { params.push(opts.slug); where.push(`(p.slug_en = $${params.length} OR $${params.length} = ANY(p.old_slugs))`); }
  if (opts.category) { params.push(opts.category); where.push(`c.slug = $${params.length}`); }
  const products = (await db.query<ProductRow>(
    `SELECT p.id, p.slug_en, c.slug AS category, p.status, ${IN_STOCK} AS in_stock, p.stock_qty, p.name_en, p.name_ar, p.short_en, p.short_ar, p.description_en, p.description_ar, p.badge_en, p.badge_ar,
            p.kind, p.old_slugs, p.digital, p.pricing_model, p.turnaround_days, p.requires_proof, p.designer_enabled, p.upload_enabled, p.later_enabled, p.ready_made, p.extras, p.allow_artwork, p.print_prep, p.pricing_config->'sheets' AS sheets, p.pricing_config->'cup' AS cup, p.pricing_config->'stand' AS stand, p.pricing_config->'photoCal' AS photo_cal, p.pricing_config->'nameArt' AS name_art, (p.pricing_config->'anyQty') = 'true'::jsonb AS any_qty, p.pricing_config->>'readyOn' AS ready_on, (p.pricing_config->>'pack')::int AS pack, p.pricing_config->>'packUnit' AS pack_unit, p.pricing_config->>'packIn' AS pack_in, p.pricing_config->'wrap' AS wrap, p.pricing_config->>'box' AS box, p.pricing_config->'faces' AS faces, p.pricing_config->'card' AS card, ${SALE_SQL}
       FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE ${where.join(' AND ')} ORDER BY p.position, p.id`, params)).rows;
  if (!products.length) return [];
  const ids = products.map(p => p.id);
  const tiers = (await db.query<{ product_id: number; qty: number; base_price: number }>('SELECT product_id, qty, base_price FROM price_tiers WHERE product_id = ANY($1) ORDER BY qty', [ids])).rows;
  const groups = (await db.query<{ id: number; product_id: number; key: string; kind: string; label_en: string; label_ar: string; required: boolean }>('SELECT id, product_id, key, kind, label_en, label_ar, required FROM option_groups WHERE product_id = ANY($1) ORDER BY position, id', [ids])).rows;
  const values = (await db.query<{ group_id: number; key: string; label_en: string; label_ar: string; mult: number; add_price: number; is_default: boolean; image: string | null; price_tiers: [number, number][] | null; details_en: string | null; details_ar: string | null; unit_price: number }>(
    'SELECT v.group_id, v.key, v.label_en, v.label_ar, v.mult, v.add_price, v.is_default, v.image, v.price_tiers, v.details_en, v.details_ar, v.unit_price FROM option_values v JOIN option_groups g ON g.id = v.group_id WHERE g.product_id = ANY($1) ORDER BY v.position, v.id', [ids])).rows;
  const images = (await db.query<{ product_id: number; storage_key: string; source_url: string | null }>('SELECT pi.product_id, m.storage_key, m.source_url FROM product_images pi JOIN media m ON m.id = pi.media_id WHERE pi.product_id = ANY($1) ORDER BY pi.position', [ids])).rows;
  return products.map(p => {
    const t = tiers.filter(x => x.product_id === p.id);
    return {
      id: p.id, slug: p.slug_en, oldSlugs: p.old_slugs?.length ? p.old_slugs : undefined, category: p.category,
      name: { en: p.name_en, ar: p.name_ar ?? p.name_en }, short: { en: p.short_en ?? '', ar: p.short_ar ?? p.short_en ?? '' },
      description: { en: p.description_en ?? '', ar: p.description_ar ?? p.description_en ?? '' }, badge: p.badge_en ? { en: p.badge_en, ar: p.badge_ar ?? p.badge_en } : null,
      kind: p.kind, digital: p.kind === 'digital' ? { downloadLimit: p.digital?.downloadLimit ?? 5, expiryDays: p.digital?.expiryDays ?? 30 } : null, pricingModel: p.pricing_model, turnaroundDays: p.turnaround_days, readyMade: p.ready_made, allowArtwork: p.allow_artwork, printPrep: p.print_prep, extras: p.extras ?? [], requiresProof: p.requires_proof, designerEnabled: p.designer_enabled, uploadEnabled: p.upload_enabled, laterEnabled: p.later_enabled, inStock: p.in_stock, stockQty: p.stock_qty ?? undefined,
      sheetList: p.pricing_model === 'diecut_cards' && p.sheets ? p.sheets : undefined,   // die-cut cards: selling price per sheet, any size
      wrap: p.wrap?.size ? { size: p.wrap.size, pieces: p.wrap.pieces ?? 50 } : undefined,   // printed paper cups: the design is shown on the cup of this size
      faces: p.faces ?? undefined,   // business cards: which choices hold the size and the sides, for the preview
      box: isBoxKind(p.box) ? p.box : undefined,   // the bukhour boxes: the design is shown on the open template and on the finished box
      packUnit: (p.pack && p.pack_unit) || undefined, packIn: (p.pack && p.pack_in) || undefined,
      pack: p.pack || undefined,   // pieces in one pack of a ready-made product
      readyOn: p.ready_on || undefined,   // a pre-order: the day it will be ready
      anyQty: p.any_qty || undefined,   // the numbers between the set quantities can be ordered too
      nameArt: p.name_art ? { design: p.name_art.design, field: p.name_art.field } : undefined,   // the customer's name in our own design, shown while they type
      photoCal: p.photo_cal ? true : undefined,   // the photo calendar: 12 pictures placed on the months before ordering
      stand: p.stand?.option ? p.stand : undefined,   // door stands: cut to the shape of the customer's picture, shown at the door
      cup: p.cup ? { pieces: p.cup.pieces ?? 1 } : undefined,   // the design is shown on the cup before ordering
      card: p.pricing_model === 'diecut_cards' && p.card ? p.card : undefined,   // tags and bookmarks: the size and the selling price per sheet (never costs)
      fromPrice: p.pricing_model === 'diecut_cards' && p.card ? ((r => (r.ok ? r.total : null))(priceCard(p.card, { qty: p.card.minQty, sides: 'single', lamination: false }))) : p.pricing_model === 'tiered' && t.length ? fromPriceOf(t, groups.filter(g => g.product_id === p.id && g.kind === 'choice').map(g => values.filter(v => v.group_id === g.id))) : null,
      sale: saleRunning(p.sale) ? p.sale : null,   // the prices here are the normal ones; the storefront takes the sale off with the same maths as the charge
      tiers: t.map(x => ({ qty: x.qty, price: x.base_price })),
      options: groups.filter(g => g.product_id === p.id).map(g => ({
        key: g.key, kind: g.kind, required: g.required, label: { en: g.label_en, ar: g.label_ar },
        values: values.filter(v => v.group_id === g.id).map(v => ({ key: v.key, label: { en: v.label_en, ar: v.label_ar }, mult: v.mult, add: v.add_price, isDefault: v.is_default, image: v.image ?? undefined, unit: Number(v.unit_price) || undefined,
          tiers: v.price_tiers?.length ? v.price_tiers.map(([qty, price]) => ({ qty: Number(qty), price: Number(price) })) : undefined,
          details: v.details_en || v.details_ar ? { en: v.details_en ?? '', ar: v.details_ar || v.details_en || '' } : undefined })),
      })),
      images: images.filter(i => i.product_id === p.id).map(i => mediaRef(i)),
    };
  });
}

type OrderRow = {
  id: number; number: string; stage: Stage; delivery_method: 'delivery' | 'pickup' | 'digital'; proof_required: boolean; proof_status: string; subtotal: number; discount: number; delivery_fee: number; total: number;
  address_snapshot: unknown; placed_at: Date; contact_name: string; customer_id: number | null; guest_email: string | null; eta: Date | null;
};
const CUSTOMER_EVENTS = ['created', 'stage_changed', 'proof_sent', 'proof_approved', 'proof_changes', 'cancelled'];

/** The customer's view of an order: no staff names, no internal notes, no driver details. */
export async function customerOrderView(db: Db, o: OrderRow) {
  const items = (await db.query<{ id: number; kind: string | null; takes_file: boolean; product_name_en: string; product_name_ar: string | null; qty: number; unit_price: number; line_total: number; spec: unknown; artwork_kind: string }>(
    `SELECT i.id, p.kind::text AS kind, ${LINE_TAKES_FILE} AS takes_file, i.product_name_en, i.product_name_ar, i.qty, i.unit_price, i.line_total, i.spec, ${ARTWORK_STATE} AS artwork_kind FROM order_items i LEFT JOIN products p ON p.id = i.product_id WHERE i.order_id = $1 ORDER BY i.position`, [o.id])).rows;
  const files = (await db.query<{ order_item_id: number; original_name: string; expires_at: Date; purged_at: Date | null }>('SELECT f.order_item_id, f.original_name, f.expires_at, f.purged_at FROM order_files f JOIN order_items i ON i.id = f.order_item_id WHERE i.order_id = $1 AND f.kind = \'artwork\' ORDER BY f.id', [o.id])).rows;
  const pay = (await db.query<{ method: string; status: string; amount: number }>('SELECT method, status, amount FROM payments WHERE order_id = $1 ORDER BY id DESC LIMIT 1', [o.id])).rows[0];
  const dl = pay?.status === 'paid' ? (await db.query<{ name_en: string; name_ar: string | null; token: string; left: number; expires_at: Date; file: string | null; ready: boolean }>(
    `SELECT i.product_name_en AS name_en, i.product_name_ar AS name_ar, d.token, d.max_downloads - d.used AS left, d.expires_at, p.digital->>'fileName' AS file, p.digital->>'storageKey' IS NOT NULL AS ready
       FROM downloads d JOIN order_items i ON i.id = d.order_item_id JOIN products p ON p.id = i.product_id WHERE i.order_id = $1 ORDER BY i.position`, [o.id])).rows : [];
  const events = (await db.query<{ at: Date; kind: string; to_stage: string | null }>('SELECT at, kind, to_stage FROM order_events WHERE order_id = $1 AND kind = ANY($2) ORDER BY at, id', [o.id, CUSTOMER_EVENTS])).rows;
  const proof = (await db.query<{ version: number; status: string; customer_comment: string | null; storage_key: string }>('SELECT version, status, customer_comment, storage_key FROM proofs WHERE order_id = $1 ORDER BY version DESC LIMIT 1', [o.id])).rows[0];
  return {
    number: o.number, stage: o.stage, flow: flowFor({ proofRequired: o.proof_required, deliveryMethod: o.delivery_method }),
    deliveryMethod: o.delivery_method, address: o.address_snapshot, proof: { required: o.proof_required, status: o.proof_status, version: proof?.version ?? null, comment: proof?.customer_comment ?? null, pdf: /\.pdf$/i.test(proof?.storage_key ?? '') },
    totals: { subtotal: o.subtotal, discount: o.discount, delivery: o.delivery_fee, total: o.total }, placedAt: o.placed_at, eta: o.eta,
    payment: pay ? { method: pay.method, status: pay.status } : null,
    items: items.map(i => ({ id: i.id, canUpload: i.kind !== 'digital' && i.takes_file && UPLOAD_STAGES.includes(o.stage), takesFile: i.artwork_kind === 'later', files: files.filter(f => f.order_item_id === i.id).map(f => ({ name: f.original_name, expired: !!f.purged_at, expiresAt: f.expires_at })), name: { en: i.product_name_en, ar: i.product_name_ar ?? i.product_name_en }, qty: i.qty, unitPrice: i.unit_price, total: i.line_total, spec: i.spec, artwork: i.artwork_kind })),
    downloads: dl.map(d => ({ name: { en: d.name_en, ar: d.name_ar ?? d.name_en }, file: d.file, ready: d.ready, url: `/downloads/${d.token}`, remaining: Math.max(0, d.left), expiresAt: d.expires_at, expired: d.expires_at.getTime() < Date.now() })),
    timeline: events.map(e => ({ at: e.at, kind: e.kind, stage: e.to_stage })),
  };
}

export const ORDER_COLUMNS = 'id, number, stage, delivery_method, proof_required, proof_status, subtotal, discount, delivery_fee, total, address_snapshot, placed_at, contact_name, customer_id, guest_email, eta';
export type { OrderRow };
