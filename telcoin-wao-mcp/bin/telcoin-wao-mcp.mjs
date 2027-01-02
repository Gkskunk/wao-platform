#!/usr/bin/env node
// Start the WAO payments MCP stub on stdio.
import { createDispatcher, serveStdio } from '../src/server.mjs';
import { paymentsFromEnv, statePath } from '../src/runtime.mjs';

const log = msg => process.stderr.write(`[telcoin-wao-mcp] ${msg}\n`);
try {
  const payments = paymentsFromEnv();
  const proposer = process.env.WAO_AGENT_ID || 'agent:mcp-client';
  log(`state ${statePath()} | backend ${payments.backend.name} | proposer ${proposer}`);
  await serveStdio(createDispatcher(payments, { proposer, log }), { log });
} catch (error) {
  log(`startup refused: ${error.message}`);
  process.exit(1);
}
