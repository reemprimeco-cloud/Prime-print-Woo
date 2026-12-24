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
/** The map's own spelling where it is not ours, by our English name. Without these the area is only found in the other language, or not at all. */
const ALSO: Record<string, string[]> = {
  'Dhajeej': ['Dajeej'], 'Ghornata': ['Granada'], 'Bneid Al Qar': ['Bnaid Al Qar'], 'Qortuba': ['Qurtuba'], 'Daiya': ["Da'iya"], 'Nahda': ['Nahdha'],
  'Sulaibikhat': ['الصليبخات'], 'North West Sulaibikhat': ['Northwest Sulaibikhat', 'شمال غرب الصليبخات'], 'Mishrif': ['Mishref'], 'Maidan Hawally': ['Maidan Hawalli'], 'Hawally': ['Hawalli'],
  'Ministries Zone': ['Ministries Area'], 'Siddiq': ["As'siddīq", 'Siddeeq'], 'Andalous': ['Andalus'], 'Ardiya Small Industrial': ['Herafi Ardiya'], 'Ashbeliah': ['Ishbilya', 'Ishbiliya'],
  'Ferdous': ['Firdous'], 'Jeleeb Al-Shuyoukh': ['Jaleeb Al Shoyoukh', 'Jileeb Al-Shiyukh'], 'Reggai': ['Riggai'], 'Rehab': ['Rihab'],
  'Abdullah Al-Mubarak': ['Abdullah Mubarak Al-Sabah', 'عبدالله المبارك الصباح', 'West of Abdullah Al Mubarak Al Sabah', 'غرب عبدالله المبارك الصباح'], 'Airport': ['International Airport', 'المطار الدولي'],
  'Abu Ftaira': ['Abu Fatira'], 'Abu Hasaniya': ['Abu Al-Hasani', 'أبو الحصاني'], 'Fnaitess': ['Al-Funaitees'], 'Mubarak Al-Kabir': ['Mubarak Al-Kabeer'], 'Sabhan Industrial': ['Industrial Sabhan', 'Industrial Subhan'],
  'West Abu Fetera Small Industrial': ['West Abu Ftirah Hirafyia'], 'Dhaher': ['Dahar'], 'Egaila': ['Eqaila'], 'Fahad Al Ahmed': ['Fahad Al-Ahmad'], 'Al-Ahmadi': ['East Ahmadi', 'شرق الأحمدي'],
  'Alsulaibiya': ['Sulaibiya Residential', 'الصليبية السكنية'], 'Jahra Area': ['Jahra'], 'Alnasseem': ['Nasseem'], 'Aloyoun': ['Oyoun'], 'Alqairawan': ['Qairawan'], 'Alqasr': ['Qasr'], 'Alwaha': ['Waha'],
};
/** The map's governorate code: our governorate id. */
const GOV: Record<string, number> = { 'KW-KU': 1, 'KW-HA': 2, 'KW-FA': 3, 'KW-MU': 4, 'KW-AH': 5, 'KW-JA': 6 };
// Small places first; the city last: the map calls much of the country "Kuwait City".
const ORDER = ['neighbourhood', 'quarter', 'commercial', 'industrial', 'residential', 'suburb', 'city_district', 'county', 'village', 'town', 'municipality', 'city'];
const latin = (s: string) => s.replace(/[\u0660-\u0669]/g, c => String(c.charCodeAt(0) - 0x660));
const BLOCK = /(?:\bblock|\bblk|قطع[ةه])\s*\.?\s*(\d+[a-z]?|(?<=\s)[a-z]|(?<=\s)[أ-ي])(?![a-z0-9\u0621-\u064a])/i;

export function readAddress(a: OsmAddress, areas: GeoArea[], display = ''): GeoGuess {
  const out: GeoGuess = {};
  const country = new Set([a.country, a.state, a.postcode, 'Kuwait', 'الكويت'].filter(Boolean));   // "Kuwait", the country, is not Kuwait City
  const parts = [...ORDER.map(k => a[k]), ...display.split(/[,،]/)].filter((x): x is string => !!x?.trim()).map(x => latin(x.trim())).filter(x => !country.has(x));
  const gov = GOV[a['ISO3166-2-lvl4'] ?? ''];
  // the same name can exist in two governorates: the one the pin is in wins
  const byName = new Map<string, GeoArea>();
  for (const x of [...areas].sort((p, q) => Number(q.governorate_id === gov) - Number(p.governorate_id === gov))) for (const n of [x.en, x.ar, ...(ALSO[x.en] ?? [])]) { const k = norm(n); if (k && !byName.has(k)) byName.set(k, x); }
  // "Salmiya - Block 4" and "Abdullah Al-Salem (Dahya)" carry the area's name with something after it
  const names = parts.flatMap(x => [x, x.replace(/\s*\(.*?\)/g, ''), ...x.split(/\s+-\s+/).filter(y => !BLOCK.test(y))]);
  for (const n of names) { const hit = byName.get(norm(n)); if (hit) { out.areaId = hit.id; out.governorateId = hit.governorate_id; break; } }
  if (!out.governorateId && gov) out.governorateId = gov;
  for (const part of [...parts, ...Object.values(a).filter((x): x is string => !!x).map(latin)]) { const m = BLOCK.exec(part); if (m) { out.block = m[1]; break; } }
  const street = streetOf(a); if (street) out.street = street;
  const house = latin(a.house_number ?? '').trim(); if (house) out.house = house.slice(0, 30);
  return out;
}
/** "Street 79" and "شارع ٧٩" as 79; a named street keeps its name. */
const streetOf = (a: OsmAddress) => {
  const road = latin(a.road ?? a.pedestrian ?? '').trim();
  return (/^(?:street|st\.?|شارع)\s*(\d+[a-z]?)$/i.exec(road)?.[1] ?? /^(\d+[a-z]?)\s*(?:street|st\.?)$/i.exec(road)?.[1] ?? road).slice(0, 100);
};

export type GeoLang = 'ar' | 'en';
type Osm = { address?: OsmAddress; display_name?: string; lat?: string; lon?: string };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
/** The free service asks for at most one question a second. */
let next = 0;
async function osm(lat: number, lng: number, lang: GeoLang, zoom: number, fetchImpl: typeof fetch, gap: number): Promise<Osm> {
  const now = Date.now(), at = Math.max(now, next); next = at + gap;
  if (at > now) await wait(at - now);
  const r = await fetchImpl(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=${zoom}&lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}&accept-language=${lang}`, { headers: { 'user-agent': 'PrimeStore/1.0 (online shop checkout)' }, signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`map lookup HTTP ${r.status}`);
  return await r.json() as Osm;
}
const cache = new Map<string, { at: number; v: GeoGuess }>();
async function kept(key: string, make: () => Promise<GeoGuess>): Promise<GeoGuess> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 864e5) return hit.v;
  const v = await make();
  if (cache.size > 500) cache.clear();
  cache.set(key, { at: Date.now(), v });
  return v;
}

export const reverseGeocode = (db: Db, lat: number, lng: number, lang: GeoLang = 'ar', fetchImpl: typeof fetch = fetch, gap = 1000) => kept(`${lang}:${lat.toFixed(5)},${lng.toFixed(5)}`, async () => {
  const areas = (await db.query<GeoArea>('SELECT id, governorate_id, name_en AS en, name_ar AS ar FROM areas')).rows.map(x => ({ ...x, id: Number(x.id), governorate_id: Number(x.governorate_id) }));
  const ask = async (l: GeoLang) => { const j = await osm(lat, lng, l, 18, fetchImpl, gap); return readAddress(j.address ?? {}, areas, j.display_name); };
  const v = await ask(lang);
  return v.areaId ? v : { ...await ask(lang === 'ar' ? 'en' : 'ar').catch(() => ({})), ...v };
});

const metres = (a: number, b: number, c: number, d: number) => Math.hypot((a - c) * 111_320, (b - d) * 111_320 * Math.cos(a * Math.PI / 180));
/** Many side roads have no name on the map. The nearest named street within 150 m, in the same suburb, so the customer has something to check. */
export const nearestStreet = (lat: number, lng: number, lang: GeoLang = 'ar', fetchImpl: typeof fetch = fetch, gap = 1000) => kept(`near:${lang}:${lat.toFixed(5)},${lng.toFixed(5)}`, async () => {
  const home = (await osm(lat, lng, lang, 17, fetchImpl, gap)).address ?? {}, d = 90 / 111_320;
  if (streetOf(home)) return { street: streetOf(home) };
  let best: { street: string; m: number } | undefined;
  for (const [y, x] of [[d, 0], [-d, 0], [0, d], [0, -d]]) {
    const j = await osm(lat + y, lng + x / Math.cos(lat * Math.PI / 180), lang, 17, fetchImpl, gap).catch(() => ({} as Osm)), street = streetOf(j.address ?? {});
    if (!street || j.address?.suburb !== home.suburb) continue;
    const m = metres(lat, lng, Number(j.lat), Number(j.lon));
    if (m <= 150 && (!best || m < best.m)) best = { street, m };
  }
  return best ? { street: best.street } : {};
});
