import type { Db } from './db/types.ts';
import type { CatalogProduct, ExtraField, OptionGroupRow, PricingModel } from './pricing/index.ts';

import type { Sale } from './pricing/sale.ts';
import { IN_STOCK } from './stock.ts';

/** A products row `p`'s sale, as the pricing code takes it. */
export const SALE_SQL = `CASE WHEN p.sale_kind IS NULL THEN NULL ELSE jsonb_build_object('kind', p.sale_kind, 'value', p.sale_value::float8, 'endsOn', to_char(p.sale_ends_on, 'YYYY-MM-DD')) END AS sale`;

type ProductRow = { kind: 'simple' | 'variable' | 'digital'; id: number; category_id: number | string | null; status: CatalogProduct['status']; in_stock: boolean; stock_qty: number | null; pricing_model: PricingModel; pricing_config: Record<string, unknown>; extras: ExtraField[] | null; min_order_total: number | null; name_en: string; name_ar: string | null; requires_proof: boolean; sale: Sale | null };
type TierRow = { product_id: number; qty: number; base_price: number };
type GroupRow = { id: number; product_id: number; key: string; kind: OptionGroupRow['kind']; required: boolean };
type ValueRow = { group_id: number; key: string; mult: number; add_price: number; is_default: boolean; price_tiers: [number, number][] | null; unit_price: number };

export type CatalogEntry = CatalogProduct & { nameEn: string; nameAr: string | null; requiresProof: boolean };

/** Loads the products the given cart lines refer to, in the shape the pricing engine takes. Draft and archived products are loaded too: the engine refuses them. */
export async function loadCatalog(db: Db, ids: number[]): Promise<Map<number, CatalogEntry>> {
  const out = new Map<number, CatalogEntry>();
  if (!ids.length) return out;
  const products = (await db.query<ProductRow>(`SELECT p.id, p.category_id, p.kind, p.status, ${IN_STOCK} AS in_stock, p.stock_qty, p.pricing_model, p.pricing_config, p.min_order_total, p.extras, p.name_en, p.name_ar, p.requires_proof, ${SALE_SQL} FROM products p WHERE p.id = ANY($1)`, [ids])).rows;
  const tiers = (await db.query<TierRow>('SELECT product_id, qty, base_price FROM price_tiers WHERE product_id = ANY($1) ORDER BY qty', [ids])).rows;
  const groups = (await db.query<GroupRow>('SELECT id, product_id, key, kind, required FROM option_groups WHERE product_id = ANY($1) ORDER BY position, id', [ids])).rows;
  const values = (await db.query<ValueRow>('SELECT v.group_id, v.key, v.mult, v.add_price, v.is_default, v.price_tiers, v.unit_price FROM option_values v JOIN option_groups g ON g.id = v.group_id WHERE g.product_id = ANY($1) ORDER BY v.position, v.id', [ids])).rows;
  for (const p of products) {
    out.set(p.id, {
      id: p.id, categoryId: p.category_id == null ? null : Number(p.category_id), kind: p.kind, status: p.status, inStock: p.in_stock, stockQty: p.stock_qty, pricingModel: p.pricing_model, pricingConfig: p.pricing_config ?? {}, minOrderTotal: p.min_order_total, extras: p.extras ?? [], sale: p.sale,
      tiers: tiers.filter(t => t.product_id === p.id).map(t => ({ qty: t.qty, base: t.base_price })),
      groups: groups.filter(g => g.product_id === p.id).map(g => ({
        key: g.key, kind: g.kind, required: g.required,
        values: values.filter(v => v.group_id === g.id).map(v => ({ key: v.key, mult: v.mult, add: v.add_price, isDefault: v.is_default, ...(Number(v.unit_price) ? { unit: Number(v.unit_price) } : {}), ...(Array.isArray(v.price_tiers) && v.price_tiers.length ? { tiers: v.price_tiers.map(([qty, base]) => ({ qty: Number(qty), base: Number(base) })) } : {}) })),
      })),
      nameEn: p.name_en, nameAr: p.name_ar, requiresProof: p.requires_proof,
    });
  }
  return out;
}
