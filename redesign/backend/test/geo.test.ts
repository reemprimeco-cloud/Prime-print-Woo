import test from 'node:test';
import assert from 'node:assert/strict';
import { nearestStreet, readAddress, reverseGeocode, type GeoArea } from '../src/geo.ts';
import type { Db } from '../src/db/types.ts';

const areas: GeoArea[] = [
  { id: 218, governorate_id: 2, en: 'Salmiya', ar: 'السالمية' }, { id: 203, governorate_id: 2, en: 'Hawally', ar: 'حولي' }, { id: 205, governorate_id: 2, en: 'Jabriya', ar: 'الجابرية' },
  { id: 309, governorate_id: 3, en: 'Dhajeej', ar: 'الضجيج' }, { id: 110, governorate_id: 1, en: 'Jaber Al Ahmad', ar: 'جابر الأحمد' },
];
test('the pin becomes area, block, street and house, in either language', () => {
  assert.deepEqual(readAddress({ house_number: '14', road: 'Street 5', neighbourhood: 'Block 10', suburb: 'Salmiyah', state: 'Hawalli Governorate' }, areas), { areaId: 218, governorateId: 2, block: '10', street: '5', house: '14' });
  assert.deepEqual(readAddress({ road: 'شارع ١٢', neighbourhood: 'قطعة ٣', suburb: 'الجابرية' }, areas), { areaId: 205, governorateId: 2, block: '3', street: '12' });
  assert.deepEqual(readAddress({ road: 'Baghdad Street', suburb: 'Al Salmiya' }, areas), { areaId: 218, governorateId: 2, street: 'Baghdad Street' });
  assert.deepEqual(readAddress({ town: 'Jaber al-Ahmad' }, areas), { areaId: 110, governorateId: 1 });
  assert.deepEqual(readAddress({}, areas, 'Street 79, Block 1, Al-Dhajeej, Farwaniya'), { areaId: 309, governorateId: 3, block: '1' });
});
test('an area it does not know is left for the customer', () => { assert.deepEqual(readAddress({ suburb: 'Somewhere', road: 'Ring Road 6' }, areas), { street: 'Ring Road 6' }); });

const city: GeoArea = { id: 113, governorate_id: 1, en: 'Kuwait City', ar: 'مدينة الكويت' }, more = [...areas, city, { id: 132, governorate_id: 1, en: 'Shuwaikh Industrial 3', ar: 'الشويخ الصناعية 3' }];
test('the country name is never read as Kuwait City, and the map’s own spelling is known', () => {
  const dajeej = { commercial: 'Dajeej', suburb: 'Dajeej', state: 'Farwaniya Governorate', 'ISO3166-2-lvl4': 'KW-FA', postcode: '81014', country: 'Kuwait' };
  assert.deepEqual(readAddress(dajeej, more, 'Dajeej, Farwaniya Governorate, 81014, Kuwait'), { areaId: 309, governorateId: 3 });
  // an area that is not on our list: only the governorate is filled in
  assert.deepEqual(readAddress({ ...dajeej, commercial: undefined, suburb: 'Elsewhere' }, more, 'Elsewhere, Farwaniya Governorate, 81014, Kuwait'), { governorateId: 3 });
  assert.deepEqual(readAddress({ suburb: 'مكان', state: 'محافظة العاصمة', country: 'الكويت' }, more, 'مكان, محافظة العاصمة, الكويت'), {});
  assert.deepEqual(readAddress({ road: 'Street 85', neighbourhood: 'Shuwaikh Industrial 3 - Block A', suburb: 'Shuwaikh Industrial', 'ISO3166-2-lvl4': 'KW-KU' }, more), { areaId: 132, governorateId: 1, block: 'A', street: '85' });
  assert.deepEqual(readAddress({ city: 'Kuwait City', 'ISO3166-2-lvl4': 'KW-KU' }, more), { areaId: 113, governorateId: 1 });
  assert.equal(readAddress({ road: 'Two Blocks Street' }, more).block, undefined);
});
test('a road without a name takes the nearest named street of the same suburb', async () => {
  const at = { lat: 29.2635, lng: 47.963 };
  const map = (async (u: string) => {
    const q = new URL(u).searchParams, la = Number(q.get('lat')), lo = Number(q.get('lon')), a = { suburb: 'الضجيج', 'ISO3166-2-lvl4': 'KW-FA' };
    const j = la > at.lat + 0.0005 ? { lat: String(at.lat + 0.0006), lon: String(at.lng), address: { ...a, road: 'شارع 79' } }
      : lo > at.lng + 0.0005 ? { lat: String(at.lat), lon: String(at.lng + 0.0001), address: { suburb: 'خيطان', road: 'شارع 5' } }   // nearer, but another suburb
      : { lat: String(la), lon: String(lo), address: a };
    return new Response(JSON.stringify(j));
  }) as typeof fetch;
  const db = { query: async () => ({ rows: more.map(x => ({ ...x })) }) } as unknown as Db;
  assert.deepEqual(await reverseGeocode(db, at.lat, at.lng, 'ar', map, 0), { areaId: 309, governorateId: 3 });
  assert.deepEqual(await nearestStreet(at.lat, at.lng, 'ar', map, 0), { street: '79' });
});
