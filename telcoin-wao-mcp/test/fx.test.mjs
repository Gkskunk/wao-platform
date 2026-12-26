import test from 'node:test';
import assert from 'node:assert/strict';
import { createFx, QUOTE_LABEL } from '../src/fx.mjs';

const fx = createFx();
const now = Date.parse('2026-12-26T19:00:00Z');

test('quotes are labeled simulated, not live, and expire in 60 seconds', () => {
  const q = fx.quote({ from: 'EUR', to: 'teUSD', amount: '100' }, now);
  assert.equal(q.kind, 'quote');
  assert.equal(q.live, false);
  assert.equal(q.label, QUOTE_LABEL);
  assert.match(q.label, /not a live market price/);
  assert.equal(q.source, 'simulated-reference-table-v1');
  assert.equal(Date.parse(q.expiresAt) - now, 60_000);
  assert.equal(q.spreadBps, 50);
  assert.equal(q.convertedAmount, '108.152173');
});

test('USD to teUSD is 1:1 with no spread', () => {
  const q = fx.quote({ from: 'usd', to: 'teUSD', amount: '42.10' }, now);
  assert.equal(q.from, 'USD');
  assert.equal(q.rate, '1.00000000');
  assert.equal(q.spreadBps, 0);
  assert.equal(q.convertedAmount, '42.100000');
});

test('unsupported currency and bad spread are refused', () => {
  assert.throws(() => fx.quote({ from: 'XYZ', to: 'USD' }, now), e => e.code === 'unsupported_currency');
  assert.throws(() => createFx({ spreadBps: -1 }), e => e.code === 'invalid_spread');
});
