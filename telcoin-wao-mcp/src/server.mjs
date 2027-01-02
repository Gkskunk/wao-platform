// MCP server over stdio: newline-delimited JSON-RPC 2.0, zero dependencies.
// Supports initialize, ping, tools/list, tools/call. Logs go to stderr only (stdout is the protocol).

import { createInterface } from 'node:readline';
import { TOOLS, toolHandlers, validate } from './tools.mjs';
import { ADIRI_CHAIN_ID, DIGITAL_CASH } from './config.mjs';

export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export const SERVER_INFO = { name: 'telcoin-wao-mcp', title: 'WAO payments on Telcoin Adiri (testnet stub)', version: '0.1.0' };

export const INSTRUCTIONS = [
  `WAO payments prototype for Telcoin Adiri testnet (chain ${ADIRI_CHAIN_ID}). Digital Cash here is ${DIGITAL_CASH.symbol}, a mock token with no value.`,
  'Flow: quote_fx (optional, for non-teUSD amounts) -> propose_transfer (creates a pending proposal; nothing moves) -> a human approves outside MCP and gives you a one-time token -> settle_contribution_credit with that token.',
  'Each WAO can have its own treasury (treasury_status reads it); pass waoId to propose_transfer to pay from it. Only a human opens, funds, pauses or resumes a treasury, outside MCP.',
  'Never invent or guess an approval token. Never ask for or handle a private key. Settlement is simulated unless the operator configured otherwise; on-chain settlement is disabled.',
].join(' ');

export function createDispatcher(payments, { proposer = 'agent:mcp-client', log = () => {} } = {}) {
  const handlers = toolHandlers(payments, { proposer });
  return async function dispatch(message) {
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return { jsonrpc: '2.0', id: message?.id ?? null, error: { code: -32600, message: 'Invalid JSON-RPC request.' } };
    }
    const isNotification = message.id === undefined;
    const ok = result => (isNotification ? null : { jsonrpc: '2.0', id: message.id, result });
    const fail = (code, msg) => (isNotification ? null : { jsonrpc: '2.0', id: message.id, error: { code, message: msg } });
    switch (message.method) {
      case 'initialize': {
        const requested = message.params?.protocolVersion;
        const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : SUPPORTED_PROTOCOL_VERSIONS[0];
        return ok({ protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS });
      }
      case 'notifications/initialized':
      case 'notifications/cancelled':
        return null;
      case 'ping':
        return ok({});
      case 'tools/list':
        return ok({ tools: TOOLS });
      case 'tools/call': {
        if (isNotification) return null; // never run a tool whose result nobody can receive
        const name = message.params?.name;
        const args = message.params?.arguments ?? {};
        const tool = TOOLS.find(t => t.name === name);
        if (!tool) return fail(-32602, `Unknown tool: ${name}`);
        const errors = validate(tool.inputSchema, args);
        if (errors.length) return ok(toolError('validation_failed', 'Invalid arguments.', { fields: errors }));
        try {
          const result = await handlers[name](args);
          return ok({ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], structuredContent: result, isError: false });
        } catch (error) {
          // Domain errors use lowercase snake_case codes. Anything else (fs errors carry codes such
          // as ENOENT, plus paths in their messages) is logged to stderr and returned generically.
          const domain = typeof error?.code === 'string' && /^[a-z][a-z_]+$/.test(error.code);
          if (!domain) {
            log(`internal error in ${name}: ${error?.stack || error}`);
            return ok(toolError('internal_error', 'The tool failed. Retry with the same idempotencyKey.'));
          }
          return ok(toolError(error.code, error.message, error.details));
        }
      }
      default:
        return fail(-32601, `Method not found: ${message.method}`);
    }
  };
}

function toolError(code, message, details) {
  const body = { error: { code, message, ...(details ? { details } : {}) } };
  return { content: [{ type: 'text', text: JSON.stringify(body, null, 2) }], structuredContent: body, isError: true };
}

export function serveStdio(dispatch, { input = process.stdin, output = process.stdout, log = msg => process.stderr.write(msg + '\n') } = {}) {
  const rl = createInterface({ input, crlfDelay: Infinity });
  const pending = new Set();
  rl.on('line', line => {
    if (!line.trim()) return;
    let message;
    try { message = JSON.parse(line); }
    catch { output.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error.' } }) + '\n'); return; }
    if (Array.isArray(message)) { output.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'JSON-RPC batching is not supported.' } }) + '\n'); return; }
    const job = dispatch(message).then(reply => { if (reply) output.write(JSON.stringify(reply) + '\n'); })
      .catch(error => log(`dispatch failed: ${error?.stack || error}`))
      .finally(() => pending.delete(job));
    pending.add(job);
  });
  return new Promise(resolve => rl.on('close', async () => { await Promise.allSettled([...pending]); resolve(); }));
}
