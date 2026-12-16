// Step 2 of the WooCommerce import: plan, report, and (with --apply) write the catalogue into the database.
//   node --experimental-strip-types --no-warnings scripts/import-woo/load.ts <snapshotDir>            # dry run, writes nothing
//   IMPORT_DATABASE_URL=... node ... scripts/import-woo/load.ts <snapshotDir> --apply
// Safe to re-run: every row keeps its woo_id. A product that already exists here under the same slug (the ones modelled by hand
// with real calculators) is only LINKED to its old id: its prices, options and texts are never overwritten.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { planCategories, planProduct, type PlannedProduct, type SrcProduct } from './map.ts';

const dir = process.argv[2];
const apply = process.argv.includes('--apply');
if (!dir) { console.error('Usage: load.ts <snapshotDir> [--apply]'); process.exit(1); }
const snap = JSON.parse(readFileSync(join(dir, 'snapshot.json'), 'utf8')) as { categories: { id: number; slug: string; parent: number; en: string; ar: string }[]; products: SrcProduct[] };

const linksFile = process.argv.find(a => a.startsWith('--links='))?.slice(8);
/** Old product id → slug of the product already modelled here (for example {"550":"business-cards"}). Those are linked, never created or overwritten. */
const links: Record<string, string> = linksFile ? JSON.parse(readFileSync(linksFile, 'utf8')) : {};
const url = process.env.IMPORT_DATABASE_URL;   // deliberately not DATABASE_URL: an import must never hit a database by accident
if (apply && !url) { console.error('--apply needs IMPORT_DATABASE_URL'); process.exit(1); }
const pool = url ? new pg.Pool({ connectionString: url, ssl: process.env.IMPORT_DATABASE_SSL === '1' ? { rejectUnauthorized: false } : undefined }) : null;
pg.types.setTypeParser(1700, v => Number(v));
pg.types.setTypeParser(20, v => Number(v));
const schema = process.env.DB_SCHEMA;   // e.g. "store" on the Supabase test project

const cats = planCategories(snap.categories);
const topOf = new Map<number, number>();
for (const c of cats) { let t = c; const seen = new Set<number>(); while (t.parentWooId && !seen.has(t.wooId)) { seen.add(t.wooId); t = cats.find(x => x.wooId === t.parentWooId) ?? t; if (!t.parentWooId) break; } topOf.set(c.wooId, t.wooId); }
const plans = snap.products.map(planProduct);
const existing = pool ? (await pool.query<{ slug_en: string; woo_id: number | null }>(`SELECT slug_en, woo_id FROM ${schema ? schema + '.' : ''}products`)).rows : [];
const haveSlug = new Set(existing.map(r => r.slug_en)), haveWoo = new Set(existing.filter(r => r.woo_id).map(r => r.woo_id));
for (const p of plans) if (links[p.wooId]) p.slug = links[p.wooId];   // a linked product keeps its own slug here
const isLinked = (p: PlannedProduct) => !!links[p.wooId] || haveSlug.has(p.slug);
const linked = plans.filter(p => isLinked(p) && !haveWoo.has(p.wooId));
const fresh = plans.filter(p => !isLinked(p) && !haveWoo.has(p.wooId));

// ───────────── report ─────────────
const by = <T,>(xs: T[], f: (x: T) => string) => xs.reduce<Record<string, number>>((m, x) => { const k = f(x); m[k] = (m[k] ?? 0) + 1; return m; }, {});
console.log(`\nCatalogue read from ${snap.products.length} published products and ${snap.categories.length} categories`);
console.log('Types:', by(snap.products, p => p.type));
console.log(`To create: ${fresh.length} · to link only (already modelled here): ${linked.length} · already imported: ${plans.length - fresh.length - linked.length}`);
console.log('New products by outcome:', by(fresh, p => (p.status === 'published' ? (p.review.length ? 'published, note' : 'published') : 'draft')));
console.log('  kinds:', by(fresh, p => `${p.kind}${p.groups.length ? '+options' : p.tiers.length > 1 ? '+tiers' : ''}`));
const why = by(fresh.flatMap(p => p.review), x => x);
console.log('Needs a person:', why);
const calc = fresh.filter(p => p.review.includes('no price'));
if (calc.length) console.log(`  ${calc.length} products have no fixed price on the old site: they are priced by Prime's calculators. If one of them is already modelled here, link it with --links=<file> instead of importing it as a draft.`);
console.log(`Arabic name missing: ${fresh.filter(p => !p.nameAr).length} · no photo: ${fresh.filter(p => !p.images.length).length}`);
console.log(`Option labels still English: ${fresh.reduce((n, p) => n + p.groups.reduce((m, g) => m + g.values.length + 1, 0), 0)}`);
if (linked.length) console.log('Linked to existing:', linked.map(p => p.slug).join(', '));
const drafts = fresh.filter(p => p.status === 'draft');
if (drafts.length) { console.log('\nDrafts (not shown in the store until priced or fixed):'); for (const d of drafts.slice(0, 40)) console.log(`  #${d.wooId} ${d.nameEn.slice(0, 50)} — ${d.review.join('; ')}`); if (drafts.length > 40) console.log(`  … and ${drafts.length - 40} more`); }
console.log('\nCategories (top level are kept, sub-categories fold into their parent):');
for (const c of cats.filter(c => !c.parentWooId)) console.log(`  ${c.slug}  ← ${cats.filter(x => topOf.get(x.wooId) === c.wooId).map(x => x.slug).join(', ')}`);


// ───────────── --sql=<file>: the same import as a plain SQL script (for a database this machine cannot reach) ─────────────
const sqlFile = process.argv.find(a => a.startsWith('--sql='))?.slice(6);
if (sqlFile) {
  const { writeFileSync } = await import('node:fs');
  const q = (v: string | number | boolean | null | undefined) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? String(v) : `'${v.replace(/'/g, "''")}'`);
  const T = (n: string) => (schema ? `${schema}.${n}` : n);
  const mime2 = (u: string) => (/\.png/i.test(u) ? 'image/png' : /\.webp/i.test(u) ? 'image/webp' : /\.gif/i.test(u) ? 'image/gif' : 'image/jpeg');
  const base2 = (u: string) => decodeURIComponent(new URL(u).pathname.split('/').pop() ?? 'image.jpg');
  const out: string[] = [];
  const top = cats.filter(c => !c.parentWooId);
  const cap = Number(process.argv.find(a => a.startsWith('--desc-cap='))?.slice(11) ?? 100000);   // shorter descriptions make a smaller script
  const cut = (t: string | null) => (cap === 0 ? null : t && t.length > cap ? t.slice(0, cap).replace(/\s+\S*$/, '') + '…' : t);
  out.push(`INSERT INTO ${T('categories')}(slug,name_en,name_ar,position,woo_id) VALUES ${top.map(c => `(${q(c.slug)},${q(c.nameEn)},${q(c.nameAr)},${c.position},${c.wooId})`).join(',')} ON CONFLICT (slug) DO UPDATE SET woo_id = COALESCE(${T('categories')}.woo_id, EXCLUDED.woo_id);`);
  for (const p of linked) out.push(`UPDATE ${T('products')} SET woo_id = ${p.wooId} WHERE slug_en = ${q(p.slug)} AND woo_id IS NULL;`);
  const list = fresh as PlannedProduct[];
  const imgs = new Map<number, { src: string; alt?: string }>();
  for (const p of list) for (const img of p.images) imgs.set(img.id, img);
  const common = (() => { const srcs = [...imgs.values()].map(i => i.src); let pre = srcs[0] ?? ''; for (const x of srcs) while (!x.startsWith(pre)) pre = pre.slice(0, -1); return pre.replace(/[^/]*$/, ''); })();
  out.push(`INSERT INTO ${T('media')}(storage_key,mime,woo_id,source_url) SELECT 'woo/'||v.id||'/'||regexp_replace(v.rest,'^.*/',''), CASE WHEN v.rest ~* '\\.png' THEN 'image/png' WHEN v.rest ~* '\\.webp' THEN 'image/webp' WHEN v.rest ~* '\\.gif' THEN 'image/gif' ELSE 'image/jpeg' END, v.id, ${q(common)}||v.rest FROM (VALUES ${[...imgs.entries()].map(([id, i]) => `(${id},${q(i.src.slice(common.length).replace(/\?.*$/, ''))})`).join(',')}) AS v(id,rest) ON CONFLICT (woo_id) DO NOTHING;`);
  for (let at = 0; at < list.length; at += 28) out.push(`INSERT INTO ${T('products')}(slug_en,slug_ar,category_id,status,in_stock,name_en,name_ar,short_en,short_ar,description_en,description_ar,ar_status,kind,turnaround_days,woo_id,position) SELECT v.slug,v.slug_ar,(SELECT id FROM ${T('categories')} WHERE woo_id = v.cat),v.st::${T('product_status')},v.stock,v.ne,v.na,v.se,v.sa,v.de,v.da,v.ar::${T('ar_status')},v.kind::${T('product_kind')},3,v.id,v.pos FROM (VALUES ${list.slice(at, at + 28).map((p, j) => { const i = at + j; return `(${q(p.slug)},${q(p.slugAr)},${p.categoryWooId == null ? 'NULL::bigint' : topOf.get(p.categoryWooId) ?? p.categoryWooId},${q(p.status)},${q(p.inStock)},${q(p.nameEn)},${q(p.nameAr)},${q(p.shortEn || null)},${q(p.shortAr)},${q(cut(p.descEn || null))},${q(cut(p.descAr))},${q(p.arStatus)},${q(p.kind)},${p.wooId},${100 + i})`; }).join(',')}) AS v(slug,slug_ar,cat,st,stock,ne,na,se,sa,de,da,ar,kind,id,pos) ON CONFLICT (woo_id) DO NOTHING;`);
  out.push(`INSERT INTO ${T('price_tiers')}(product_id,qty,base_price) SELECT p.id,v.qty,v.price FROM (VALUES ${list.flatMap(p => p.tiers.map(t => `(${p.wooId},${t.qty},${t.price})`)).join(',')}) AS v(woo,qty,price) JOIN ${T('products')} p ON p.woo_id = v.woo ON CONFLICT DO NOTHING;`);
  const groups = list.flatMap(p => p.groups.map((g, gi) => ({ p, g, gi })));
  if (groups.length) {
    out.push(`INSERT INTO ${T('option_groups')}(product_id,key,label_en,label_ar,position) SELECT p.id,v.k,v.l,v.l,v.pos FROM (VALUES ${groups.map(({ p, g, gi }) => `(${p.wooId},${q(g.key)},${q(g.labelEn)},${gi})`).join(',')}) AS v(woo,k,l,pos) JOIN ${T('products')} p ON p.woo_id = v.woo ON CONFLICT (product_id,key) DO NOTHING;`);
    out.push(`INSERT INTO ${T('option_values')}(group_id,key,label_en,label_ar,add_price,is_default,position) SELECT g.id,v.k,v.l,v.l,v.add,v.def,v.pos FROM (VALUES ${groups.flatMap(({ p, g }) => g.values.map((x, vi) => `(${p.wooId},${q(g.key)},${q(x.key)},${q(x.labelEn)},${x.add},${x.add === 0 && vi === 0},${vi})`)).join(',')}) AS v(woo,gk,k,l,add,def,pos) JOIN ${T('products')} p ON p.woo_id = v.woo JOIN ${T('option_groups')} g ON g.product_id = p.id AND g.key = v.gk ON CONFLICT DO NOTHING;`);
  }
  out.push(`INSERT INTO ${T('product_images')}(product_id,media_id,position) SELECT p.id,m.id,v.pos FROM (VALUES ${list.flatMap(p => p.images.map((img, i) => `(${p.wooId},${img.id},${i})`)).join(',')}) AS v(woo,img,pos) JOIN ${T('products')} p ON p.woo_id = v.woo JOIN ${T('media')} m ON m.woo_id = v.img ON CONFLICT DO NOTHING;`);
  writeFileSync(sqlFile, out.join('\n') + '\n');
  if (process.argv.includes('--parts')) out.forEach((st, i) => writeFileSync(`${sqlFile}.part${String(i + 1).padStart(2, '0')}`, st + '\n'));
  console.log(`\nWrote ${out.length} statements (${Math.round(out.join('\n').length / 1024)} KB) to ${sqlFile}. Nothing was run.`);
  await pool?.end(); process.exit(0);
}
if (!apply) { console.log('\nDry run: nothing was written. Add --apply to import.'); await pool?.end(); process.exit(0); }

// ───────────── write ─────────────
const t = (name: string) => (schema ? `${schema}.${name}` : name);
const client = await pool!.connect();
const mime = (u: string) => (/\.png/i.test(u) ? 'image/png' : /\.webp/i.test(u) ? 'image/webp' : /\.gif/i.test(u) ? 'image/gif' : 'image/jpeg');
const base = (u: string) => decodeURIComponent(new URL(u).pathname.split('/').pop() ?? 'image.jpg');
try {
  await client.query('BEGIN');
  if (schema) await client.query(`SET LOCAL search_path TO ${schema}, extensions, public`);
  const run = (await client.query<{ id: number }>(`INSERT INTO ${t('import_runs')}(source) VALUES ($1) RETURNING id`, [`woo-public ${snap.products.length} products`])).rows[0].id;
  const catId = new Map<number, number>();
  for (const c of cats.filter(c => !c.parentWooId)) {
    const r = await client.query<{ id: number }>(`INSERT INTO ${t('categories')}(slug, name_en, name_ar, position, woo_id) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (slug) DO UPDATE SET woo_id = COALESCE(${t('categories')}.woo_id, EXCLUDED.woo_id) RETURNING id`, [c.slug, c.nameEn, c.nameAr, c.position, c.wooId]);
    catId.set(c.wooId, r.rows[0].id);
  }
  for (const c of cats) if (c.parentWooId) catId.set(c.wooId, catId.get(topOf.get(c.wooId)!)!);

  const mediaId = new Map<number, number>();
  const media = async (img: { id: number; src: string; alt?: string }) => {
    if (mediaId.has(img.id)) return mediaId.get(img.id)!;
    const key = `woo/${img.id}/${base(img.src)}`;
    const r = await client.query<{ id: number }>(`INSERT INTO ${t('media')}(storage_key, mime, alt_en, woo_id, source_url) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (woo_id) DO UPDATE SET source_url = EXCLUDED.source_url RETURNING id`, [key, mime(img.src), img.alt || null, img.id, img.src]);
    mediaId.set(img.id, r.rows[0].id); return r.rows[0].id;
  };

  for (const p of linked) await client.query(`UPDATE ${t('products')} SET woo_id = $2 WHERE slug_en = $1 AND woo_id IS NULL`, [p.slug, p.wooId]);
  let made = 0;
  for (const p of fresh as PlannedProduct[]) {
    const pr = (await client.query<{ id: number }>(
      `INSERT INTO ${t('products')}(slug_en, slug_ar, category_id, status, in_stock, name_en, name_ar, short_en, short_ar, description_en, description_ar, ar_status, kind, turnaround_days, woo_id, position)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,3,$14,$15) ON CONFLICT (woo_id) DO NOTHING RETURNING id`,
      [p.slug, p.slugAr, p.categoryWooId ? catId.get(p.categoryWooId) ?? null : null, p.status, p.inStock, p.nameEn, p.nameAr, p.shortEn || null, p.shortAr, p.descEn || null, p.descAr, p.arStatus, p.kind, p.wooId, 100 + made])).rows[0];
    if (!pr) continue;
    made++;
    for (const tier of p.tiers) await client.query(`INSERT INTO ${t('price_tiers')}(product_id, qty, base_price) VALUES ($1,$2,$3)`, [pr.id, tier.qty, tier.price]);
    for (const [gi, g] of p.groups.entries()) {
      const gr = (await client.query<{ id: number }>(`INSERT INTO ${t('option_groups')}(product_id, key, label_en, label_ar, position) VALUES ($1,$2,$3,$3,$4) RETURNING id`, [pr.id, g.key, g.labelEn, gi])).rows[0];
      for (const [vi, v] of g.values.entries()) await client.query(`INSERT INTO ${t('option_values')}(group_id, key, label_en, label_ar, add_price, is_default, position) VALUES ($1,$2,$3,$3,$4,$5,$6)`, [gr.id, v.key, v.labelEn, v.add, v.add === 0 && vi === 0, vi]);
    }
    for (const [i, img] of p.images.entries()) await client.query(`INSERT INTO ${t('product_images')}(product_id, media_id, position) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [pr.id, await media(img), i]);
  }
  await client.query(`UPDATE ${t('import_runs')} SET finished_at = now(), counts = $2, warnings = $3 WHERE id = $1`, [run, JSON.stringify({ created: made, linked: linked.length, categories: cats.filter(c => !c.parentWooId).length, media: mediaId.size }), JSON.stringify(drafts.map(d => ({ wooId: d.wooId, name: d.nameEn, why: d.review })))]);
  await client.query('COMMIT');
  console.log(`\nImported: ${made} products, ${mediaId.size} photos (still on the old site), ${cats.filter(c => !c.parentWooId).length} categories; ${linked.length} linked.`);
} catch (e) { await client.query('ROLLBACK'); console.error('Import failed, nothing was written:', e instanceof Error ? e.message : e); process.exitCode = 1; }
finally { client.release(); await pool!.end(); }
