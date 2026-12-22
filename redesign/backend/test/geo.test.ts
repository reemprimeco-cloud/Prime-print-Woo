import test from 'node:test';
import assert from 'node:assert/strict';
import { readAddress, type GeoArea } from '../src/geo.ts';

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
