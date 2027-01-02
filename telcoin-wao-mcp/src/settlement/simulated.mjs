// Simulated settlement: no network, no chain. Returns a deterministic reference derived from the
// proposal so a replay produces the same reference. The ledger write itself happens in the payments
// core, inside the same transaction as the proposal state change.

import { createHash } from 'node:crypto';

export function simulatedBackend() {
  return Object.freeze({
    name: 'simulated',
    chainId: null,
    simulated: true,
    async settle({ proposal }) {
      const digest = createHash('sha256').update(`${proposal.id}:${proposal.actionHash}`).digest('hex');
      return { reference: `sim:${digest.slice(0, 32)}`, status: 'settled', detail: { note: 'Simulated settlement. No chain transaction was made.' } };
    },
    describe() {
      return { name: 'simulated', simulated: true, chainId: null, note: 'Ledger only. No network or chain access.' };
    },
  });
}
