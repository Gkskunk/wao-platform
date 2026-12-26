// Wires the store, FX, backend and payments core from environment variables.
//   WAO_TELCOIN_STATE        path to the shared JSON state file (default ~/.wao-telcoin-mcp/state.json)
//   WAO_SETTLEMENT_BACKEND   simulated (default) | adiri-evm (refuses to settle; placeholder)
//   WAO_AGENT_ID             identity recorded as the proposer (default agent:mcp-client)

import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileStore } from './store.mjs';
import { createFx } from './fx.mjs';
import { createPayments } from './payments.mjs';
import { backendFromEnv } from './settlement/index.mjs';

export function statePath(env = process.env) {
  return env.WAO_TELCOIN_STATE || join(homedir(), '.wao-telcoin-mcp', 'state.json');
}

export function paymentsFromEnv(env = process.env) {
  const backend = backendFromEnv(env);
  return createPayments({ store: fileStore(statePath(env)), fx: createFx(), backend });
}
