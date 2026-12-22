import type { Db } from './db/types.ts';

/**
 * Turns the pin a customer drops on the delivery map into address fields. The lookup runs on the server with OpenStreetMap's
 * free service: only the rounded coordinates are sent, never who the customer is. Whatever it cannot find is left for the customer.
 */
export type GeoArea = { id: number; governorate_id: number; en: string; ar: string };
export type GeoGuess = { governorateId?: number; areaId?: number; block?: string; street?: string; house?: string };
type OsmAddress = Record<string, string | undefined>;

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u0652]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/\b(al|el|as|ash|ar|area|city|district)\b/g, ' ').replace(/(^|\s)ال/g, '$1').replace(/^(منطقه|ضاحيه)\s+/, '')
  .replace(/[^a-z0-9\u0621-\u064a]+/g, '').replace(/y/g, 'i').replace(/(.)\1+/g, '$1').replace(/h$/, '').replace(/ia$/, 'i').replace(/iah$/, 'i');
const ORDER = ['neighbourhood', 'quarter', 'suburb', 'residential', 'city_district', 'village', 'town', 'municipality', 'city'];
const latin = (s: string) => s.replace(/[\u0660-\u0669]/g, c => String(c.charCodeAt(0) - 0x660));

export function readAddress(a: OsmAddress, areas: GeoArea[], display = ''): GeoGuess {
  const out: GeoGuess = {};
  const parts = [...ORDER.map(k => a[k]), ...display.split(/[,،]/)].filter((x): x is string => !!x?.trim()).map(x => latin(x.trim()));
  const byName = new Map<string, GeoArea>();
  for (const x of areas) for (const n of [x.en, x.ar]) { const k = norm(n); if (k && !byName.has(k)) byName.set(k, x); }
  for (const part of parts) { const hit = byName.get(norm(part)); if (hit) { out.areaId = hit.id; out.governorateId = hit.governorate_id; break; } }
  for (const part of [...parts, ...Object.values(a).filter((x): x is string => !!x).map(latin)]) { const m = /(?:\bblock|\bblk|قطع[ةه])\s*\.?\s*(\d+[a-z]?)/i.exec(part); if (m) { out.block = m[1]; break; } }
  const road = latin(a.road ?? a.pedestrian ?? '').trim();
  if (road) out.street = (/^(?:street|st\.?|شارع)\s*(\d+[a-z]?)$/i.exec(road)?.[1] ?? /^(\d+[a-z]?)\s*(?:street|st\.?)$/i.exec(road)?.[1] ?? road).slice(0, 100);
  const house = latin(a.house_number ?? '').trim(); if (house) out.house = house.slice(0, 30);
  return out;
}

const cache = new Map<string, { at: number; v: GeoGuess }>();
export async function reverseGeocode(db: Db, lat: number, lng: number, fetchImpl: typeof fetch = fetch): Promise<GeoGuess> {
  const key = `${lat.toFixed(5)},${lng.toFixed(5)}`, hit = cache.get(key);
  if (hit && Date.now() - hit.at < 864e5) return hit.v;
  const areas = (await db.query<GeoArea>('SELECT id, governorate_id, name_en AS en, name_ar AS ar FROM areas')).rows.map(x => ({ ...x, id: Number(x.id), governorate_id: Number(x.governorate_id) }));
  const ask = async (lang: string) => {
    const r = await fetchImpl(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}&accept-language=${lang}`, { headers: { 'user-agent': 'PrimeStore/1.0 (online shop checkout)' }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`map lookup HTTP ${r.status}`);
    const j = await r.json() as { address?: OsmAddress; display_name?: string };
    return readAddress(j.address ?? {}, areas, j.display_name);
  };
  let v = await ask('en');
  if (!v.areaId || !v.block) { const ar = await ask('ar').catch(() => ({} as GeoGuess)); v = { ...ar, ...v }; }
  if (cache.size > 500) cache.clear();
  cache.set(key, { at: Date.now(), v });
  return v;
}
