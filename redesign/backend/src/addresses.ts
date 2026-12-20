import type { Pool } from 'pg';

/** A customer's saved Kuwait delivery address, as the website sends and receives it (ids match the governorates/areas tables). */
export type SavedAddress = {
  id: number; label: string | null; governorateId: number; areaId: number; block: string; street: string;
  avenue?: string; house?: string; building?: string; floor?: string; apartment?: string; notes?: string;
  recipient: string; phone: string; isDefault: boolean; lat?: number; lng?: number;
};
export type AddressInput = Omit<SavedAddress, 'id' | 'isDefault' | 'label'> & { label?: string; isDefault?: boolean };

export const MAX_ADDRESSES = 10;
export class AddressError extends Error { code: 'NOT_FOUND' | 'LIMIT' | 'BAD_AREA'; constructor(code: AddressError['code'], message: string) { super(message); this.code = code; } }

const COLS = 'id, label, governorate_id, area_id, block, street, avenue, house, building, floor, apartment, notes, recipient, phone, is_default, lat, lng';
type Row = { id: string; label: string | null; governorate_id: number; area_id: number; block: string; street: string; avenue: string | null; house: string | null; building: string | null; floor: string | null; apartment: string | null; notes: string | null; recipient: string; phone: string; is_default: boolean; lat: number | null; lng: number | null };
const clean = (v: string | undefined | null) => (v ?? '').trim() || null;
const toJson = (r: Row): SavedAddress => ({
  id: Number(r.id), label: r.label, governorateId: r.governorate_id, areaId: r.area_id, block: r.block, street: r.street,
  ...(r.avenue ? { avenue: r.avenue } : {}), ...(r.house ? { house: r.house } : {}), ...(r.building ? { building: r.building } : {}),
  ...(r.floor ? { floor: r.floor } : {}), ...(r.apartment ? { apartment: r.apartment } : {}), ...(r.notes ? { notes: r.notes } : {}),
  recipient: r.recipient, phone: r.phone, isDefault: r.is_default, ...(r.lat != null && r.lng != null ? { lat: r.lat, lng: r.lng } : {}),
});

export async function listAddresses(pool: Pool, customerId: number): Promise<SavedAddress[]> {
  return (await pool.query<Row>(`SELECT ${COLS} FROM addresses WHERE customer_id = $1 ORDER BY is_default DESC, id`, [customerId])).rows.map(toJson);
}

async function checkArea(pool: Pool, a: AddressInput) {
  const ok = (await pool.query('SELECT 1 FROM areas WHERE id = $1 AND governorate_id = $2', [a.areaId, a.governorateId])).rowCount;
  if (!ok) throw new AddressError('BAD_AREA', 'Choose the area again: it does not belong to that governorate');
}
const values = (a: AddressInput) => [clean(a.label), a.governorateId, a.areaId, a.block.trim(), a.street.trim(), clean(a.avenue), clean(a.house), clean(a.building), clean(a.floor), clean(a.apartment), clean(a.notes), a.recipient.trim(), a.phone, a.lat ?? null, a.lng ?? null];

/** Saves a new address. The same place saved again (same area, block, street, house and apartment) updates the one already there. */
export async function addAddress(pool: Pool, customerId: number, a: AddressInput): Promise<SavedAddress[]> {
  await checkArea(pool, a);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM customers WHERE id = $1 FOR UPDATE', [customerId]);   // one change at a time per customer
    const same = (await client.query<{ id: string }>(
      `SELECT id FROM addresses WHERE customer_id = $1 AND area_id = $2 AND lower(block) = lower($3) AND lower(street) = lower($4)
         AND coalesce(lower(house), '') = coalesce(lower($5), '') AND coalesce(lower(apartment), '') = coalesce(lower($6), '') LIMIT 1`,
      [customerId, a.areaId, a.block.trim(), a.street.trim(), clean(a.house), clean(a.apartment)])).rows[0];
    const count = Number((await client.query('SELECT count(*) AS n FROM addresses WHERE customer_id = $1', [customerId])).rows[0].n);
    let id: number;
    if (same) {
      id = Number(same.id);
      await client.query(`UPDATE addresses SET label = coalesce($2, label), governorate_id = $3, area_id = $4, block = $5, street = $6, avenue = $7, house = $8, building = $9, floor = $10, apartment = $11, notes = $12, recipient = $13, phone = $14, lat = $15, lng = $16 WHERE id = $1`, [id, ...values(a)]);
    } else {
      if (count >= MAX_ADDRESSES) throw new AddressError('LIMIT', `You can save up to ${MAX_ADDRESSES} addresses. Delete one first.`);
      id = Number((await client.query<{ id: string }>(
        `INSERT INTO addresses (customer_id, label, governorate_id, area_id, block, street, avenue, house, building, floor, apartment, notes, recipient, phone, lat, lng, country_code)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'KW') RETURNING id`, [customerId, ...values(a)])).rows[0].id);
    }
    if (a.isDefault || count === 0) await makeDefault(client, customerId, id);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK').catch(() => undefined); throw e; } finally { client.release(); }
  return listAddresses(pool, customerId);
}

export async function updateAddress(pool: Pool, customerId: number, id: number, a: AddressInput): Promise<SavedAddress[]> {
  await checkArea(pool, a);
  const r = await pool.query(`UPDATE addresses SET label = $3, governorate_id = $4, area_id = $5, block = $6, street = $7, avenue = $8, house = $9, building = $10, floor = $11, apartment = $12, notes = $13, recipient = $14, phone = $15, lat = $16, lng = $17 WHERE id = $1 AND customer_id = $2`, [id, customerId, ...values(a)]);
  if (!r.rowCount) throw new AddressError('NOT_FOUND', 'Address not found');
  if (a.isDefault) await setDefaultAddress(pool, customerId, id);
  return listAddresses(pool, customerId);
}

/** Deletes one address. When it was the default, the oldest remaining one becomes the default. */
export async function removeAddress(pool: Pool, customerId: number, id: number): Promise<SavedAddress[]> {
  const gone = (await pool.query<{ is_default: boolean }>('DELETE FROM addresses WHERE id = $1 AND customer_id = $2 RETURNING is_default', [id, customerId])).rows[0];
  if (!gone) throw new AddressError('NOT_FOUND', 'Address not found');
  if (gone.is_default) await pool.query('UPDATE addresses SET is_default = true WHERE id = (SELECT id FROM addresses WHERE customer_id = $1 ORDER BY id LIMIT 1)', [customerId]);
  return listAddresses(pool, customerId);
}

type Q = { query: Pool['query'] };
async function makeDefault(db: Q, customerId: number, id: number) {
  await db.query('UPDATE addresses SET is_default = false WHERE customer_id = $1 AND is_default AND id <> $2', [customerId, id]);   // the unique index allows one default
  await db.query('UPDATE addresses SET is_default = true WHERE id = $1 AND customer_id = $2', [id, customerId]);
}
export async function setDefaultAddress(pool: Pool, customerId: number, id: number): Promise<SavedAddress[]> {
  if (!(await pool.query('SELECT 1 FROM addresses WHERE id = $1 AND customer_id = $2', [id, customerId])).rowCount) throw new AddressError('NOT_FOUND', 'Address not found');
  const client = await pool.connect();
  try { await client.query('BEGIN'); await makeDefault(client, customerId, id); await client.query('COMMIT'); }
  catch (e) { await client.query('ROLLBACK').catch(() => undefined); throw e; } finally { client.release(); }
  return listAddresses(pool, customerId);
}
