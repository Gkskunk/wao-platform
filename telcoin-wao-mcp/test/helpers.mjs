import { memoryStore } from '../src/store.mjs';
import { createFx } from '../src/fx.mjs';
import { createPayments } from '../src/payments.mjs';
import { simulatedBackend } from '../src/settlement/simulated.mjs';

export function harness({ backend = simulatedBackend(), start = Date.parse('2026-12-26T19:00:00Z') } = {}) {
  let now = start;
  const clock = () => now;
  const store = memoryStore();
  const payments = createPayments({ store, fx: createFx(), backend, clock });
  return { payments, store, advance: ms => { now += ms; }, clock };
}

let n = 0;
export const key = () => `k-${++n}-${Math.random().toString(36).slice(2)}`;

export const HUMAN = { approverId: 'human:greg', approverName: 'Greg Kerr' };
