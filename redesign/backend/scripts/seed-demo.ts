// Loads the preview's sample catalogue into a TEST database, so the connected test site shows the same products as the preview.
// Sample data only (names, prices and options come from the preview). It is never run against a live database:
// it needs SEED_DEMO=1 and refuses to run when orders already exist.
//   DATABASE_URL=... SEED_DEMO=1 DEMO_STAFF_PASSWORD='...' node --experimental-strip-types --no-warnings scripts/seed-demo.ts
import { createPool } from '../src/db/pool.ts';
import { hashPassword } from '../src/auth/password.ts';
import { categories, governorates, products } from '../../app/src/shared/data.ts';
import { glossaryAr } from '../../app/src/shared/glossary.ts';

if (process.env.SEED_DEMO !== '1' || !process.env.DATABASE_URL || !process.env.DEMO_STAFF_PASSWORD) {
  console.error('Needs DATABASE_URL, SEED_DEMO=1 and DEMO_STAFF_PASSWORD (test databases only).');
  process.exit(1);
}
const pool = createPool(process.env.DATABASE_URL);
const q = (s: string, p: unknown[] = []) => pool.query(s, p);

if (Number((await q('SELECT count(*)::int AS n FROM orders')).rows[0].n) > 0) { console.error('Refusing: this database already has orders.'); process.exit(1); }

const MODEL: Record<string, string> = { paper_sticker: 'paper_sticker', pp_sticker: 'pp_sticker', uv_dtf: 'uv_dtf', diecut_cards: 'diecut_cards' };
const mediaId = new Map<string, number>();
async function media(file: string) {
  if (mediaId.has(file)) return mediaId.get(file)!;
  const id = Number((await q(`INSERT INTO media (storage_key, mime) VALUES ($1, 'image/jpeg') ON CONFLICT (storage_key) DO UPDATE SET mime = 'image/jpeg' RETURNING id`, [file])).rows[0].id);
  mediaId.set(file, id); return id;
}

// Kuwait geography with stable ids the storefront can compute: governorate = position + 1, area = governorate × 100 + position + 1.
for (const [gi, g] of governorates.entries()) {
  await q('INSERT INTO governorates (id, name_en, name_ar) VALUES ($1,$2,$3) ON CONFLICT (id) DO UPDATE SET name_en = $2, name_ar = $3', [gi + 1, g.name.en, g.name.ar]);
  for (const [ai, a] of g.areas.entries()) await q('INSERT INTO areas (id, governorate_id, name_en, name_ar) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO UPDATE SET name_en = $3, name_ar = $4', [(gi + 1) * 100 + ai + 1, gi + 1, a.en, a.ar]);
}

const catId = new Map<string, number>();
for (const [i, c] of categories.entries()) {
  const r = await q(`INSERT INTO categories (slug, name_en, name_ar, position, image_id) VALUES ($1,$2,$3,$4,$5)
                     ON CONFLICT (slug) DO UPDATE SET name_en = $2, name_ar = $3, position = $4, image_id = $5 RETURNING id`, [c.id, c.name.en, c.name.ar, i, await media(c.img)]);
  catId.set(c.id, Number(r.rows[0].id));
}

for (const [pi, p] of products.entries()) {
  const model = p.calc ? MODEL[p.calc] : p.slug === 'paper-bags' ? 'paper_bag' : 'tiered';
  await q(`INSERT INTO products (id, slug_en, category_id, status, in_stock, name_en, name_ar, short_en, short_ar, badge_en, badge_ar, ar_status, pricing_model, turnaround_days, requires_proof, designer_enabled, position)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
           ON CONFLICT (id) DO UPDATE SET slug_en=$2, category_id=$3, status=$4, in_stock=$5, name_en=$6, name_ar=$7, short_en=$8, short_ar=$9, badge_en=$10, badge_ar=$11, ar_status=$12, pricing_model=$13, turnaround_days=$14, requires_proof=$15, designer_enabled=$16, position=$17`,
    [p.id, p.slug, catId.get(p.cat) ?? null, p.status, p.stock === 'in', p.name.en, p.name.ar, p.short.en, p.short.ar, p.badge?.en ?? null, p.badge?.ar ?? null, p.arStatus, model, p.turnaround, !!p.proof, p.designer, pi]);
  await q('DELETE FROM price_tiers WHERE product_id = $1', [p.id]);
  await q('DELETE FROM option_groups WHERE product_id = $1', [p.id]);
  await q('DELETE FROM product_images WHERE product_id = $1', [p.id]);
  if (model === 'tiered') {
    for (const [qty, base] of p.tiers) await q('INSERT INTO price_tiers (product_id, qty, base_price) VALUES ($1,$2,$3)', [p.id, qty, base]);
    for (const [gi, g] of p.options.entries()) {
      const gr = await q(`INSERT INTO option_groups (product_id, key, label_en, label_ar, position) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [p.id, g.id, g.label, glossaryAr(g.label), gi]);
      for (const [vi, v] of g.values.entries())
        await q('INSERT INTO option_values (group_id, key, label_en, label_ar, mult, add_price, is_default, position) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [gr.rows[0].id, v.id, v.label, glossaryAr(v.label), v.mult ?? 1, v.add ?? 0, vi === 0, vi]);
    }
  }
  for (const [ii, file] of p.images.entries()) await q('INSERT INTO product_images (product_id, media_id, position) VALUES ($1,$2,$3)', [p.id, await media(file), ii]);
}
await q("SELECT setval(pg_get_serial_sequence('products','id'), (SELECT max(id) FROM products))");

await q(`INSERT INTO coupons (code, kind, amount) VALUES ('PRIME10','percent',10), ('WELCOME5','percent',5) ON CONFLICT (code) DO NOTHING`);
await q(`INSERT INTO drivers (name, phone) SELECT 'Test driver', '+96555500001' WHERE NOT EXISTS (SELECT 1 FROM drivers)`);

const hash = await hashPassword(process.env.DEMO_STAFF_PASSWORD);
for (const [email, name, role] of [['owner@test.local', 'Owner (test)', 'owner'], ['staff@test.local', 'Employee (test)', 'employee']])
  await q(`INSERT INTO staff (email, name, role, password_hash) VALUES ($1,$2,$3,$4) ON CONFLICT (email) DO UPDATE SET name = $2, role = $3, password_hash = $4, active = true`, [email, name, role, hash]);

console.log(`Seeded ${products.length} products, ${categories.length} categories, ${governorates.length} governorates, 2 test staff accounts (owner@test.local, staff@test.local).`);
await pool.end();
