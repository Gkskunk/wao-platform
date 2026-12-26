import { simulatedBackend } from './simulated.mjs';
import { adiriEvmBackend } from './adiri-evm.mjs';
import { SettlementError, assertNoKeyMaterial } from './backend.mjs';

export { SettlementError } from './backend.mjs';

// WAO_SETTLEMENT_BACKEND=simulated (default) | adiri-evm
export function backendFromEnv(env = process.env) {
  assertNoKeyMaterial({}, env);
  const choice = (env.WAO_SETTLEMENT_BACKEND || 'simulated').trim();
  if (choice === 'simulated') return simulatedBackend();
  if (choice === 'adiri-evm') return adiriEvmBackend({ escrowAddress: env.WAO_ADIRI_ESCROW_ADDRESS || null, rpcUrl: env.WAO_ADIRI_RPC_URL || undefined }, env);
  throw new SettlementError('unknown_backend', `Unknown settlement backend "${choice}". Use simulated or adiri-evm.`);
}
