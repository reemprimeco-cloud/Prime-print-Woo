import test from 'node:test';
import assert from 'node:assert/strict';
import { flowFor, nextStage } from '../src/flow.ts';
import { can } from '../src/auth/permissions.ts';

test('flow: three stages for every printed order; proofs are handled in Prime Flow', () => {
  assert.deepEqual(flowFor({ proofRequired: false, deliveryMethod: 'delivery' }), ['new', 'production', 'delivered']);
  assert.deepEqual(flowFor({ proofRequired: true, deliveryMethod: 'delivery' }), ['new', 'production', 'delivered']);
  assert.deepEqual(flowFor({ proofRequired: false, deliveryMethod: 'digital' }), ['new', 'delivered']);
});
test('flow: pickup and delivery are the same in the store (Prime Flow handles both)', () => {
  assert.deepEqual(flowFor({ proofRequired: false, deliveryMethod: 'pickup' }), ['new', 'production', 'delivered']);
  assert.equal(nextStage({ stage: 'new', proofRequired: false, deliveryMethod: 'pickup' }), 'production');
  assert.equal(nextStage({ stage: 'production', proofRequired: false, deliveryMethod: 'delivery' }), 'delivered');
  assert.equal(nextStage({ stage: 'delivered', proofRequired: false, deliveryMethod: 'delivery' }), null);
  assert.equal(nextStage({ stage: 'cancelled', proofRequired: false, deliveryMethod: 'delivery' }), null);
});
test('permissions: an employee updates orders and nothing else', () => {
  assert.equal(can('employee', 'orders.update'), true);
  for (const p of ['orders.cancel', 'orders.override', 'products.edit', 'customers', 'offers', 'reports', 'revenue', 'settings'] as const) assert.equal(can('employee', p), false, p);
  assert.equal(can('owner', 'orders.cancel'), true);
});
