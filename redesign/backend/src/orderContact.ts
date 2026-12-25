import type { Db } from './db/types.ts';
import { can } from './auth/permissions.ts';
import { FlowError, type Actor } from './orderFlow.ts';

export type ContactEdit = { name: string; phone: string; address?: { governorateId: number; areaId: number; block: string; street: string; avenue?: string; house?: string; building?: string; floor?: string; apartment?: string; notes?: string; keepPin: boolean } };
const KW_PHONE = /^\+965[0-9]{8}$/;

/**
 * Corrects what the customer typed wrong on one order: name, phone and, for a delivery, the address. Money, items, email and the customer's account stay as they are.
 * The history says which details were changed and by whom, never the old values (they are personal data).
 */
export async function editOrderContact(db: Db, actor: Actor, orderId: number, e: ContactEdit): Promise<{ changed: string[]; atPrimeFlow: boolean }> {
  if (actor.kind !== 'staff' || !can(actor.role, 'customers')) throw new FlowError('FORBIDDEN', 'Only the owner can change customer details');
  const o = (await db.query<{ stage: string; delivery_method: string; contact_name: string; contact_phone: string | null; address_snapshot: Record<string, unknown> | null }>(
    'SELECT stage, delivery_method, contact_name, contact_phone, address_snapshot FROM orders WHERE id = $1 FOR UPDATE', [orderId])).rows[0];
  if (!o) throw new FlowError('NOT_FOUND', 'Order not found');
  const digits = e.phone.replace(/[^\d+]/g, ''), phone = /^\d{8}$/.test(digits) ? `+965${digits}` : /^(00)?965\d{8}$/.test(digits) ? `+${digits.replace(/^00/, '')}` : digits;
  const name = e.name.trim();
  if (!name) throw new FlowError('NOTE_REQUIRED', 'Enter the customer’s name');
  if (!KW_PHONE.test(phone)) throw new FlowError('NOTE_REQUIRED', 'Enter a Kuwait mobile number: 8 digits');
  const old = o.address_snapshot; let next = old;
  if (old) {
    // the person receiving it is usually the customer: corrected together, unless someone else was named
    next = { ...old, ...(old.recipient === o.contact_name ? { recipient: name } : {}), ...(old.phone === o.contact_phone ? { phone } : {}) };
    if (e.address) {
      if (o.delivery_method !== 'delivery') throw new FlowError('BAD_TRANSITION', 'This order is picked up from the shop');
      const a = e.address, area = (await db.query<{ ge: string; ga: string; ae: string; aa: string }>(
        'SELECT g.name_en AS ge, g.name_ar AS ga, a.name_en AS ae, a.name_ar AS aa FROM areas a JOIN governorates g ON g.id = a.governorate_id WHERE a.id = $1 AND g.id = $2', [a.areaId, a.governorateId])).rows[0];
      if (!area) throw new FlowError('NOTE_REQUIRED', 'Choose the governorate and area');
      if (!a.block.trim() || !a.street.trim()) throw new FlowError('NOTE_REQUIRED', 'Enter the block and the street');
      const text = Object.fromEntries((['block', 'street', 'avenue', 'house', 'building', 'floor', 'apartment', 'notes'] as const).map(k => [k, (a[k] ?? '').trim()]));
      next = { ...next, governorate: { en: area.ge, ar: area.ga }, area: { en: area.ae, ar: area.aa }, ...text };
      if (!a.keepPin) delete next.location;
    }
  }
  const plain = (v: unknown) => (v && typeof v === 'object' ? JSON.stringify(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : String(v ?? ''));   // the database does not keep the order of the keys
  const same = (k: string) => plain(old?.[k]) === plain(next?.[k]);
  const changed = [name !== o.contact_name && 'name', phone !== o.contact_phone && 'phone', old && !['governorate', 'area', 'block', 'street', 'avenue', 'house', 'building', 'floor', 'apartment', 'notes', 'location'].every(same) && 'address'].filter(Boolean) as string[];
  if (changed.length) {
    await db.query('UPDATE orders SET contact_name = $2, contact_phone = $3, address_snapshot = $4 WHERE id = $1', [orderId, name, phone, next ? JSON.stringify(next) : null]);
    await db.query("INSERT INTO order_events (order_id, actor_staff, kind, note, data) VALUES ($1,$2,'contact_edited',$3,$4)", [orderId, actor.id, `Customer details corrected: ${changed.join(', ')}`, JSON.stringify({ changed })]);
  }
  const atPrimeFlow = !!(await db.query("SELECT 1 FROM primeflow_sync WHERE order_id = $1 AND status = 'sent'", [orderId])).rows[0];
  return { changed, atPrimeFlow };
}
