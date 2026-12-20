import { api, ApiError } from '../shared/api';
import { governorates, type Address } from '../shared/data';

/** A saved address as the server keeps it: governorate and area are table ids (governorate n = list index + 1, area = n * 100 + index + 1). */
export type ServerAddress = {
  id: number; label: string | null; governorateId: number; areaId: number; block: string; street: string;
  avenue?: string; house?: string; building?: string; floor?: string; apartment?: string; notes?: string; recipient: string; phone: string; isDefault: boolean; lat?: number; lng?: number;
};

export const serverId = (a: Address) => (/^s\d+$/.test(a.id) ? Number(a.id.slice(1)) : null);

export function fromServer(s: ServerAddress): Address {
  const g = governorates[s.governorateId - 1];
  const area = g?.areas[(s.areaId % 100) - 1]?.en ?? '';
  return {
    id: `s${s.id}`, label: s.label ?? '', governorate: g?.id ?? '', area, block: s.block, street: s.street, avenue: s.avenue, house: s.house ?? '',
    floor: s.floor, apartment: s.apartment, notes: s.notes, isDefault: s.isDefault, recipient: s.recipient, phone: s.phone.replace(/^\+965/, ''), lat: s.lat, lng: s.lng,
  };
}

/** The body the server expects. Throws a readable message when the place or the phone is incomplete. */
export function toServer(a: Address, fallback: { name: string; phone: string }, ar: boolean) {
  const gi = governorates.findIndex(g => g.id === a.governorate);
  const ai = gi >= 0 ? governorates[gi].areas.findIndex(x => x.en === a.area) : -1;
  if (gi < 0 || ai < 0) throw new Error(ar ? 'اختر المحافظة والمنطقة.' : 'Choose the governorate and area.');
  const digits = (a.phone || fallback.phone || '').replace(/\D/g, '').replace(/^965/, '');
  if (digits.length !== 8) throw new Error(ar ? 'اكتب رقم جوال من 8 أرقام لهذا العنوان.' : 'Add an 8-digit mobile number for this address.');
  const opt = (v?: string) => (v && v.trim() ? v.trim() : undefined);
  return {
    label: opt(a.label), governorateId: gi + 1, areaId: (gi + 1) * 100 + ai + 1, block: a.block.trim(), street: a.street.trim(),
    avenue: opt(a.avenue), house: opt(a.house), floor: opt(a.floor), apartment: opt(a.apartment), notes: opt(a.notes),
    recipient: (a.recipient || fallback.name || '').trim().slice(0, 100) || (ar ? 'العميل' : 'Customer'), phone: `+965${digits}`, isDefault: a.isDefault || undefined,
    ...(Number.isFinite(a.lat) && Number.isFinite(a.lng) ? { lat: a.lat, lng: a.lng } : {}),
  };
}

type List = { addresses: ServerAddress[] };
export const loadAddresses = async () => (await api.get<List>('/me/addresses')).addresses.map(fromServer);
export async function saveToServer(a: Address, fallback: { name: string; phone: string }, ar: boolean): Promise<Address[]> {
  const body = toServer(a, fallback, ar), id = serverId(a);
  return (await api.post<List>(id ? `/me/addresses/${id}` : '/me/addresses', body)).addresses.map(fromServer);
}
export const defaultOnServer = async (a: Address) => (await api.post<List>(`/me/addresses/${serverId(a)}/default`, {})).addresses.map(fromServer);
export const removeFromServer = async (a: Address) => (await api.del<List>(`/me/addresses/${serverId(a)}`)).addresses.map(fromServer);
export const errorText = (e: unknown, ar: boolean) => (e instanceof ApiError || e instanceof Error ? e.message : ar ? 'حدث خطأ، حاول مجدداً.' : 'Something went wrong. Try again.');
