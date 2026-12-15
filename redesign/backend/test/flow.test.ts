import test from 'node:test';
import assert from 'node:assert/strict';
import { flowFor, nextStage } from '../src/flow.ts';
import { can } from '../src/auth/permissions.ts';

test('flow: proof and approved are skipped when the order has no proof', () => {
  assert.deepEqual(flowFor({ proofRequired: false, deliveryMethod: 'delivery' }), ['new', 'artwork', 'production', 'ready', 'delivery', 'delivered']);
  assert.deepEqual(flowFor({ proofRequired: true, deliveryMethod: 'delivery' }), ['new', 'artwork', 'proof', 'approved', 'production', 'ready', 'delivery', 'delivered']);
});
test('flow: pickup has no delivery stage', () => {
  assert.deepEqual(flowFor({ proofRequired: false, deliveryMethod: 'pickup' }), ['new', 'artwork', 'production', 'ready', 'delivered']);
  assert.equal(nextStage({ stage: 'ready', proofRequired: false, deliveryMethod: 'pickup' }), 'delivered');
  assert.equal(nextStage({ stage: 'ready', proofRequired: false, deliveryMethod: 'delivery' }), 'delivery');
  assert.equal(nextStage({ stage: 'delivered', proofRequired: false, deliveryMethod: 'delivery' }), null);
  assert.equal(nextStage({ stage: 'cancelled', proofRequired: false, deliveryMethod: 'delivery' }), null);
});
test('permissions: an employee updates orders and nothing else', () => {
  assert.equal(can('employee', 'orders.update'), true);
  for (const p of ['orders.cancel', 'orders.override', 'products.edit', 'customers', 'offers', 'reports', 'revenue', 'settings'] as const) assert.equal(can('employee', p), false, p);
  assert.equal(can('owner', 'orders.cancel'), true);
});
