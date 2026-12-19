// POP box: an uploaded layout PNG becomes the print PDF, the die-cut EPS and a proof picture, kept as staff-only files (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder } from '../../src/orders.ts';
import { localStore } from '../../src/storage.ts';
import { preparePopFiles } from '../../src/popPrep.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const store = localStore(mkdtempSync(join(tmpdir(), 'pop-')));
const contact = { email: 'pop@example.com', name: 'POP Buyer', phone: '+96555501234' };
const address = { governorateId: 1, areaId: 1, block: '10', street: 'Baghdad St', recipient: 'Test', phone: '+96555501234' };
before(async () => { if (pool) { await ensureSeed(pool); await pool.query("UPDATE products SET print_prep = 'pop_box' WHERE id = 1"); } });
after(async () => { if (pool) { await pool.query('UPDATE products SET print_prep = NULL WHERE id = 1'); await pool.end(); } });

const upload = async (productId: number, fixture: string, name: string) => {
  const o = await withTx(pool!, db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId, qty: productId === 1 ? 100 : 1 }], delivery: { method: 'delivery', address } } as never));
  const item = (await pool!.query('SELECT id FROM order_items WHERE order_id = $1', [o.orderId])).rows[0].id as number;
  const key = `orders/${o.orderId}/${item}/${name}`;
  await store.write(key, readFileSync(new URL(`../fixtures/${fixture}`, import.meta.url)), 'image/png');
  const id = (await pool!.query('INSERT INTO order_files (order_item_id, storage_key, original_name, bytes) VALUES ($1,$2,$3,1) RETURNING id', [item, key, name])).rows[0].id as number;
  return { id, item };
};
const stored = async (item: number) => (await pool!.query<{ kind: string; original_name: string; storage_key: string; bytes: string; source_id: string; meta: { window: string } }>(
  "SELECT kind, original_name, storage_key, bytes, source_id, meta FROM order_files WHERE order_item_id = $1 AND kind <> 'artwork' ORDER BY kind", [item])).rows;

test('a layout PNG on a POP box line becomes a CMYK print PDF, a die-cut EPS with the window traced, and a proof; running again replaces the set', { skip }, async () => {
  const { id, item } = await upload(1, 'pop-layout.png', 'hassan 01.png');
  const r = await preparePopFiles(pool!, store, id);
  assert.equal(r.status, 'made');
  if (r.status !== 'made') return;
  assert.equal(r.window, 'traced');
  assert.deepEqual(r.files.map(f => f.name), ['HASSAN_01_PRINT.pdf', 'HASSAN_01_DIECUT.eps', 'HASSAN_01_PROOF.png']);
  const rows = await stored(item);
  assert.deepEqual(rows.map(x => [x.kind, Number(x.source_id)]), [['pop_diecut', id], ['pop_print', id], ['pop_proof', id]]);
  const [eps, pdf, png] = await Promise.all(rows.map(x => store.read(x.storage_key, 1e9)));
  assert.equal(pdf!.toString('latin1', 0, 5), '%PDF-');
  assert.ok(pdf!.includes(Buffer.from('/DeviceCMYK')));
  assert.ok(pdf!.includes(Buffer.from('935.43'))); assert.ok(pdf!.includes(Buffer.from('1984.25')));   // 33 x 70 cm sheet in points
  assert.equal(eps!.toString('latin1', 0, 10), '%!PS-Adobe');
  assert.equal(png!.toString('latin1', 1, 4), 'PNG');
  assert.equal(pdf!.length, Number(rows[1].bytes));
  await preparePopFiles(pool!, store, id, 'plain');                                                     // staff forces the plain window
  const again = await stored(item);
  assert.equal(again.length, 3);
  assert.equal(again[0].meta.window, 'plain');
});

test('a flat Canva layout (grey frame, no transparency) is recognised; staff can force a straight window; anything that is not a POP layout is left alone', { skip }, async () => {
  const a = await upload(1, 'pop-layout-flat.png', 'canva.png');
  const ra = await preparePopFiles(pool!, store, a.id);
  assert.equal(ra.status, 'made');
  const meta = (await stored(a.item))[0].meta as unknown as { layout: string };
  assert.equal(meta.layout, 'flat');
  const p = await upload(1, 'pop-layout-plain.png', 'samtoon.png');
  assert.equal((await preparePopFiles(pool!, store, p.id, 'plain')).status, 'made');
  const eps = (await store.read((await stored(p.item)).find(x => x.kind === 'pop_diecut')!.storage_key, 1e7))!.toString('latin1');
  const win = eps.slice(eps.lastIndexOf('0.698 0.674 0.639 0.739 K'), eps.indexOf('% registration marks'));
  assert.equal(/ c\n/.test(win), false);                                                     // straight lines only
  const b = await upload(6, 'pop-layout.png', 'pen.png');
  assert.deepEqual(await preparePopFiles(pool!, store, b.id), { status: 'skipped', reason: 'Not a POP box item' });
  const c = await upload(1, 'uv-art.png', 'logo.png');
  const rc = await preparePopFiles(pool!, store, c.id);
  assert.equal(rc.status, 'failed');
  assert.equal((await pool!.query('SELECT meta FROM order_files WHERE id = $1', [c.id])).rows[0].meta.pop.reason, rc.status === 'failed' ? rc.reason : '');
  assert.equal((await stored(c.item)).length, 0);
});
