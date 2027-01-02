import { memoryStore } from '../src/store.mjs';
import { createFx } from '../src/fx.mjs';
import { createPayments } from '../src/payments.mjs';
import { simulatedBackend } from '../src/settlement/simulated.mjs';

export const HUMAN = { approverId: 'human:greg', approverPassphrase: 'correct horse battery staple' };
export const OTHER = { approverId: 'human:other', approverPassphrase: 'another long passphrase' };

// Registers the test approvers the way bin/approve.mjs register would (bootstrap, then sponsored).
export async function registerApprovers(payments) {
  await payments.registerApprover({ approverId: HUMAN.approverId, approverName: 'Greg Kerr', passphrase: HUMAN.approverPassphrase });
  await payments.registerApprover({ approverId: OTHER.approverId, approverName: 'Someone Else', passphrase: OTHER.approverPassphrase, sponsorId: HUMAN.approverId, sponsorPassphrase: HUMAN.approverPassphrase });
}

export async function harness({ backend = simulatedBackend(), start = Date.parse('2026-12-26T19:00:00Z') } = {}) {
  let now = start;
  const clock = () => now;
  const store = memoryStore();
  const payments = createPayments({ store, fx: createFx(), backend, clock });
  await registerApprovers(payments);
  return { payments, store, advance: ms => { now += ms; }, clock };
}

let n = 0;
export const key = () => `k-${++n}-${Math.random().toString(36).slice(2)}`;
