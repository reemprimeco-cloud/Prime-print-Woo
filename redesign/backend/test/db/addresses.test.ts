// Saved delivery addresses on a customer's account (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPool } from '../../src/db/pool.ts';
import { AddressError, MAX_ADDRESSES, addAddress, listAddresses, removeAddress, setDefaultAddress, updateAddress } from '../../src/addresses.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
before(async () => { if (pool) await ensureSeed(pool); });
after(async () => { await pool?.end(); });

const customer = async (tag: string) => Number((await pool!.query<{ id: string }>('INSERT INTO customers (email) VALUES ($1) RETURNING id', [`addr-${tag}-${Date.now()}@example.com`])).rows[0].id);
const home = { governorateId: 1, areaId: 1, block: '10', street: 'Baghdad St', house: '27', recipient: 'Sara Ali', phone: '+96555501234', label: 'Home' };

test('saved addresses: the first is the default, the same place updates instead of duplicating, defaults move, deleting the default promotes the next', { skip }, async () => {
  const id = await customer('a');
  let list = await addAddress(pool!, id, home);
  assert.deepEqual(list.map(a => [a.label, a.isDefault]), [['Home', true]]);
  list = await addAddress(pool!, id, { ...home, block: '10 ', street: 'baghdad st', notes: 'Blue gate', label: undefined });   // same place, different spelling
  assert.equal(list.length, 1);
  assert.equal(list[0].notes, 'Blue gate');
  assert.equal(list[0].label, 'Home', 'a missing label keeps the old one');
  list = await addAddress(pool!, id, { ...home, block: '3', street: 'Gulf Rd', label: 'Office' });
  assert.deepEqual(list.map(a => [a.label, a.isDefault]), [['Home', true], ['Office', false]]);
  const office = list.find(a => a.label === 'Office')!;
  list = await setDefaultAddress(pool!, id, office.id);
  assert.deepEqual(list.map(a => [a.label, a.isDefault]), [['Office', true], ['Home', false]]);
  list = await updateAddress(pool!, id, office.id, { ...home, block: '3', street: 'Gulf Road', label: 'Work' });
  assert.equal(list.find(a => a.id === office.id)!.street, 'Gulf Road');
  list = await removeAddress(pool!, id, office.id);
  assert.deepEqual(list.map(a => [a.label, a.isDefault]), [['Home', true]]);
});

test('saved addresses: another customer cannot see or change them; wrong area and the limit are refused', { skip }, async () => {
  const a = await customer('b'), b = await customer('c');
  const [mine] = await addAddress(pool!, a, home);
  assert.deepEqual(await listAddresses(pool!, b), []);
  await assert.rejects(removeAddress(pool!, b, mine.id), (e: unknown) => e instanceof AddressError && e.code === 'NOT_FOUND');
  await assert.rejects(updateAddress(pool!, b, mine.id, home), (e: unknown) => e instanceof AddressError && e.code === 'NOT_FOUND');
  await assert.rejects(addAddress(pool!, a, { ...home, governorateId: 2, areaId: 1 }), (e: unknown) => e instanceof AddressError && e.code === 'BAD_AREA');
  for (let i = 1; i < MAX_ADDRESSES; i++) await addAddress(pool!, a, { ...home, block: String(100 + i) });
  await assert.rejects(addAddress(pool!, a, { ...home, block: '999' }), (e: unknown) => e instanceof AddressError && e.code === 'LIMIT');
  await pool!.query('DELETE FROM customers WHERE id = $1', [a]);
  assert.deepEqual(await listAddresses(pool!, a), [], 'deleting the account deletes its addresses');
});
