import type { Pool } from 'pg';
import { CASSETTE_CUT_B64 } from './data/cassetteDie.ts';
import { pdfPagePng } from './pdfRaster.ts';
import { cleanName, type NameArt } from './print/nameArt.ts';
import { makeNameSheet } from './print/nameSheet.ts';
import { safeName, type FileStore } from './storage.ts';

/**
 * The print PDF, the shop's cut file and a proof for each line of an order whose product carries the customer's name in our own design. No file comes from
 * the customer, so these are made from the order itself, once. `days`: how long they are kept. Never throws.
 */
export async function prepareNameFiles(pool: Pool, store: FileStore, orderId: number, days: number): Promise<number> {
  let made = 0;
  try {
    const rows = (await pool.query<{ id: number; number: string; qty: number; art: NameArt; extras: Record<string, unknown> | null }>(
      `SELECT i.id, o.number, i.qty, p.pricing_config->'nameArt' AS art, i.config->'extras' AS extras FROM order_items i JOIN orders o ON o.id = i.order_id JOIN products p ON p.id = i.product_id
        WHERE i.order_id = $1 AND p.pricing_config ? 'nameArt' AND NOT EXISTS (SELECT 1 FROM order_files f WHERE f.order_item_id = i.id AND f.kind = 'print_pdf')`, [orderId])).rows;
    for (const it of rows) {
      if (it.art?.design !== 'cassette') continue;
      const given = it.extras?.[it.art.field], name = cleanName(typeof given === 'string' ? given : ''), base = safeName(`${it.number}_${it.id}_cassette_${it.qty}`), print = await makeNameSheet(name, base);
      const { png } = await pdfPagePng(print, 1800, {}), sheets = it.qty * (Number(it.art.pieces) || 1), meta = { sheet: '48 × 33', sheets, perSheet: 1, copies: sheets, sides: 1, name: name || null };
      const files = [{ kind: 'print_pdf', name: `${base}.pdf`, mime: 'application/pdf', data: print }, { kind: 'cut_file', name: `${base}_CUT.pdf`, mime: 'application/pdf', data: Buffer.from(CASSETTE_CUT_B64, 'base64') }, { kind: 'proof', name: `${base}_PROOF.png`, mime: 'image/png', data: png }];
      for (const x of files) {
        const key = `orders/${orderId}/${it.id}/name/${x.name}`; await store.write(key, x.data, x.mime);
        await pool.query(`INSERT INTO order_files (order_item_id, storage_key, original_name, mime, bytes, check_status, expires_at, kind, meta) VALUES ($1,$2,$3,$4,$5,'ok', now() + make_interval(days => $6), $7, $8) ON CONFLICT (storage_key) DO NOTHING`,
          [it.id, key, x.name, x.mime, x.data.length, days, x.kind, JSON.stringify(meta)]);
      }
      made++;
    }
  } catch (e) { console.error('name print files failed', orderId, e instanceof Error ? e.message : e); }
  return made;
}
