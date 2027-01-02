import test from 'node:test';
import assert from 'node:assert/strict';
import { toMinor, fromMinor, applyRate, rescale } from '../src/amounts.mjs';

test('decimal strings convert exactly to minor units and back', () => {
  assert.equal(toMinor('25.5', 6), 25_500_000n);
  assert.equal(toMinor('0.000001', 6), 1n);
  assert.equal(fromMinor(25_500_000n, 6), '25.500000');
  assert.equal(fromMinor(-150n, 2), '-1.50');
});

test('rejects negatives, exponents, junk and excess precision', () => {
  for (const bad of ['-1', '1e3', 'abc', '', '01', '1.0000001', '1.', '.5']) assert.throws(() => toMinor(bad, 6), /decimal|places|Amount/);
  assert.throws(() => toMinor({}, 6));
});

test('rate application and rescaling round half up', () => {
  assert.equal(applyRate(100n, 150_000_000n, 8), 150n);
  assert.equal(rescale(1_005n, 3, 2), 101n);
  assert.equal(rescale(5n, 2, 4), 500n);
});
