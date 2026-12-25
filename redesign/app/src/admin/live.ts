/** Maps the server's staff board onto the shapes the admin screens already use. Only used in the connected build. */
import type { Customer, Order, OrderAddress, OrderItem, Stage } from '../shared/data';

type L = { en: string; ar: string };
type BoardOrder = {
  id: number; number: string; test?: boolean; seen?: boolean; coupon?: string | null; stage: string; placedAt: string; dueAt: string | null; promisedAt?: string | null; completedAt?: string | null; reviewSentAt?: string | null; eta: string | null; deliveryMethod: 'delivery' | 'pickup' | 'digital'; proofRequired: boolean; proofStatus: string;
  totals: { subtotal: number; discount: number; delivery: number; total: number };
  contact: { name: string; phone: string | null; email: string | null; whatsapp: boolean }; customerNote: string | null;
  company: { name: string; taxNumber: string | null } | null;
  address: OrderAddress | null;
  payment: { method: string; gateway: string | null; status: string; ref: string | null; tranId?: string | null; trackId?: string | null } | null;
  shipment: { driver: string | null; driverPhone: string | null; tracking: string | null; status: string } | null;
  items: { productId: number | null; name: L; qty: number; total: number; spec: { group: L; value: L }[] | null; production: L | null; artwork: string; image: string | null; files: { name: string; status: string }[] }[];
  notes: { by: string; at: string; text: string }[];
  production: { material: L; amount: L }[];
};
export type Board = { orders: BoardOrder[]; drivers: { id: number; name: string; phone: string }[] };

const num = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);
const PAYMENT: Record<string, Order['payment']['method']> = { knet: 'knet', card: 'card', deema: 'deema' };
const PAY_STATUS: Record<string, Order['payment']['status']> = { paid: 'paid', pending: 'pending', failed: 'failed', refunded: 'refunded', partially_refunded: 'refunded', authorized: 'pending' };

const addressOf = (a: NonNullable<BoardOrder['address']>): L => {
  const part = (l: 'en' | 'ar') => [a.governorate?.[l], a.area?.[l], a.block && (l === 'ar' ? `قطعة ${a.block}` : `Block ${a.block}`), a.street && (l === 'ar' ? `شارع ${a.street}` : `St ${a.street}`), a.avenue && (l === 'ar' ? `جادة ${a.avenue}` : `Ave ${a.avenue}`), a.house && (l === 'ar' ? `منزل ${a.house}` : `House ${a.house}`), a.building && (l === 'ar' ? `مبنى ${a.building}` : `Bldg ${a.building}`), a.floor && (l === 'ar' ? `دور ${a.floor}` : `Floor ${a.floor}`), a.apartment && (l === 'ar' ? `شقة ${a.apartment}` : `Apt ${a.apartment}`)].filter(Boolean).join(l === 'ar' ? '، ' : ', ');
  return { en: part('en'), ar: part('ar') };
};

export function fromBoard(b: Board): { orders: Order[]; customers: Customer[] } {
  const customers: Customer[] = [];
  const keyOf = new Map<string, number>();
  const orders = b.orders.map<Order>(o => {
    const key = (o.contact.email || o.contact.phone || o.contact.name || String(o.id)).toLowerCase();
    let cid = keyOf.get(key);
    if (cid === undefined) {
      cid = customers.length + 1; keyOf.set(key, cid);
      const gov = o.address?.governorate?.en ?? '';
      customers.push({
        id: cid, name: o.contact.name, nameAr: o.contact.name, company: o.company?.name, phone: o.contact.phone ?? '', email: o.contact.email ?? '', whatsapp: o.contact.whatsapp,
        orders: 0, spent: 0, since: o.placedAt, governorate: gov.toLowerCase(),
        addresses: [{ id: `a${cid}`, label: 'Order address', governorate: gov.toLowerCase(), area: o.address?.area?.en ?? '', block: o.address?.block ?? '', street: o.address?.street ?? '', house: o.address?.house ?? '', isDefault: true }],
      });
    }
    const c = customers[cid - 1]; c.orders += 1; c.spent += num(o.totals.total);
    const items = o.items.map<OrderItem>(i => ({
      productId: i.productId ?? 0, name: i.name, img: i.image ?? 'logo-navy.png', qty: i.qty, total: num(i.total),
      spec: (i.spec ?? []).map(s => s.value), artwork: i.artwork === 'upload' || i.artwork === 'uploaded' ? 'uploaded' : i.artwork === 'designer' ? 'designer' : i.artwork === 'none' ? 'none' : 'missing',
      production: i.production ?? undefined, file: i.files[0]?.name, detail: (i.spec ?? []).map(x => ({ group: x.group, value: x.value })), files: i.files,
    }));
    const proof: Order['proof'] = o.proofStatus === 'sent' || o.proofStatus === 'approved' || o.proofStatus === 'changes' ? o.proofStatus : 'none';
    return {
      production: o.production ?? [], id: o.id, number: o.number, test: !!o.test, seen: !!o.seen, coupon: o.coupon ?? undefined, customerId: cid, created: o.placedAt, due: o.dueAt ?? o.placedAt, promisedAt: o.promisedAt ?? undefined, completedAt: o.completedAt ?? undefined, reviewSentAt: o.reviewSentAt ?? undefined, area: o.address?.area ? { en: o.address.area.en ?? '', ar: o.address.area.ar ?? '' } : undefined, stage: o.stage as Stage, items,
      subtotal: num(o.totals.subtotal), delivery: num(o.totals.delivery), discount: num(o.totals.discount), total: num(o.totals.total),
      payment: { method: PAYMENT[o.payment?.method ?? ''] ?? 'card', status: PAY_STATUS[o.payment?.status ?? ''] ?? 'pending', ref: o.payment?.ref ?? '', tranId: o.payment?.tranId ?? undefined, trackId: o.payment?.trackId ?? undefined },
      contact: { name: o.contact.name, phone: o.contact.phone ?? '', address: o.address ?? undefined },
      shipping: { method: o.deliveryMethod, tracking: o.shipment?.tracking ?? undefined, driver: o.shipment?.driver ?? undefined, eta: undefined,
        mapUrl: o.deliveryMethod === 'delivery' && o.address?.location ? `https://www.google.com/maps/search/?api=1&query=${o.address.location.lat},${o.address.location.lng}` : undefined },
      proof, companyInvoice: o.company ? { name: o.company.name, crn: o.company.taxNumber ?? '' } : undefined,
      extra: { email: o.contact.email ?? undefined, phone: o.contact.phone ?? undefined, customerNote: o.customerNote ?? undefined, payGateway: o.payment?.gateway ?? undefined, taxNumber: o.company?.taxNumber ?? undefined, address: o.address ? addressOf(o.address) : undefined },
      notes: o.notes, late: !!o.dueAt && new Date(o.dueAt).getTime() < Date.now() && !['delivered', 'cancelled'].includes(o.stage),
    };
  });
  return { orders, customers };
}
