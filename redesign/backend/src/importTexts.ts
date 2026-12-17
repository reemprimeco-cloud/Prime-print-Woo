import type { Pool } from 'pg';
import texts from './data/product-texts.json' with { type: 'json' };

/**
 * Brings the product texts across from the old WordPress site (taken from its export): the Arabic name, the short text and the long
 * description in both languages. Only values that exist in WordPress are written, so nothing is blanked. Safe to run again.
 * The texts are plain text: blank line = new paragraph, a line starting with "- " = a bullet.
 */
export async function importProductTexts(pool: Pool): Promise<{ products: number; updated: number }> {
  let updated = 0;
  for (const t of texts as { wooId: number; nameAr: string; shortEn: string; shortAr: string; descEn: string; descAr: string }[]) {
    const r = await pool.query(
      `UPDATE products SET name_ar = coalesce(nullif($2, ''), name_ar), short_en = coalesce(nullif($3, ''), short_en), short_ar = coalesce(nullif($4, ''), short_ar),
              description_en = coalesce(nullif($5, ''), description_en), description_ar = coalesce(nullif($6, ''), description_ar)
        WHERE woo_id = $1`, [t.wooId, t.nameAr, t.shortEn, t.shortAr, t.descEn, t.descAr]);
    updated += r.rowCount ?? 0;
  }
  return { products: (texts as unknown[]).length, updated };
}
