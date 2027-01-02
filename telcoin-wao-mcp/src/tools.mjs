// The four MCP tools. Schemas are the single source for tools/list and for input validation.
// There is deliberately no approve tool: human confirmation lives in bin/approve.mjs, matching
// the wao-platform rule that a human-only approval confirmation is never an MCP tool.

import { DIGITAL_CASH, MAX_TRANSFER } from './config.mjs';
import { CURRENCIES, QUOTE_LABEL } from './fx.mjs';

const decimal = { type: 'string', pattern: '^(0|[1-9][0-9]{0,17})(\\.[0-9]+)?$', description: 'Plain positive decimal string, for example "25.00".' };
const currencyCode = { type: 'string', enum: Object.keys(CURRENCIES) };
const idempotencyKey = { type: 'string', minLength: 1, maxLength: 200, pattern: '^[\\x21-\\x7e]+$', description: 'New key per logical action; reuse it only to retry the same request.' };

export const TOOLS = [
  {
    name: 'quote_fx',
    title: 'Quote FX (simulated)',
    description: `Quote an exchange rate between two currencies, including ${DIGITAL_CASH.symbol} (mock Digital Cash on Telcoin Adiri testnet). ${QUOTE_LABEL} Quotes expire after 60 seconds. Pass the quoteId to propose_transfer to lock the rate.`,
    inputSchema: {
      type: 'object',
      properties: {
        from: { ...currencyCode, description: 'Currency to convert from.' },
        to: { ...currencyCode, description: `Currency to convert to. Defaults to ${DIGITAL_CASH.symbol}.` },
        amount: { ...decimal, description: 'Optional amount in the from currency to convert.' },
      },
      required: ['from'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'propose_transfer',
    title: 'Propose a contribution credit transfer (needs human approval)',
    description: `Create a pending transfer that pays a WAO contributor a contribution credit in ${DIGITAL_CASH.symbol} (mock Digital Cash, testnet only, no value). Nothing moves when you call this. The proposal cannot settle until a named human approves it outside MCP; the result says how. Amounts in other currencies need a quoteId from quote_fx. Each quote locks one proposal. One live proposal per contributionRef. Cap: ${MAX_TRANSFER} ${DIGITAL_CASH.symbol}, or the WAO treasury's own cap when waoId is set.`,
    inputSchema: {
      type: 'object',
      properties: {
        contributorId: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9:_.@-]{0,63}$', description: 'WAO identity id of the contributor receiving the credit.' },
        recipientAddress: { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$', description: 'Optional Adiri testnet address for future on-chain settlement. Never a private key.' },
        amount: decimal,
        currency: { ...currencyCode, description: `Currency of amount. Defaults to ${DIGITAL_CASH.symbol}.` },
        quoteId: { type: 'string', pattern: '^q_[0-9a-f-]{36}$', description: 'quoteId from quote_fx, required when currency is not the Digital Cash token.' },
        contributionRef: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9:_.-]{0,119}$', description: 'Receipt id of the contribution being credited (ASCII letters, digits, : _ . -).' },
        waoId: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{1,47}$', description: 'Optional WAO whose own treasury pays, for example telcoin-builder-wao. The WAO treasury\'s per transfer cap applies. Omit to pay from the root treasury.' },
        memo: { type: 'string', maxLength: 280, description: 'Plain text, no control characters or line breaks.' },
        idempotencyKey,
      },
      required: ['contributorId', 'amount', 'contributionRef', 'idempotencyKey'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'treasury_status',
    title: 'Read WAO treasury status (read only)',
    description: `Read one WAO's treasury, or all of them: balance in ${DIGITAL_CASH.symbol} (mock Digital Cash, no value), per transfer cap, 24 hour approval budget and what is left of it, and whether it is paused. Read only. Only a human approver can open, fund, pause or resume a treasury, and never through MCP.`,
    inputSchema: {
      type: 'object',
      properties: {
        waoId: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{1,47}$', description: 'WAO site id, for example telcoin-builder-wao. Omit to list every WAO treasury.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'settle_contribution_credit',
    title: 'Settle an approved contribution credit',
    description: `Settle a proposal that a human has approved, using the one-time approval token the approver gives you. Credits the contributor in ${DIGITAL_CASH.symbol} on the configured settlement backend (simulated ledger by default; no chain transaction, no real funds). Refuses pending, rejected, expired or already settled proposals, a wrong or expired token, and any action changed after approval.`,
    inputSchema: {
      type: 'object',
      properties: {
        proposalId: { type: 'string', pattern: '^tp_[0-9a-f-]{36}$' },
        approvalToken: { type: 'string', pattern: '^[0-9a-f]{64}$', description: 'Token from the human approver. Never invent one.' },
        idempotencyKey,
      },
      required: ['proposalId', 'approvalToken', 'idempotencyKey'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

// Minimal JSON Schema check for the subset used above (no dependency, same approach as
// wao-platform team/capabilities.mjs validateInput: collect every error).
export function validate(schema, input) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return ['arguments must be an object'];
  for (const name of schema.required ?? []) if (input[name] === undefined) errors.push(`${name} is required`);
  for (const [name, value] of Object.entries(input)) {
    const rule = schema.properties?.[name];
    if (!rule) { if (schema.additionalProperties === false) errors.push(`${name} is not allowed`); continue; }
    if (rule.type === 'string') {
      if (typeof value !== 'string') { errors.push(`${name} must be a string`); continue; }
      if (rule.minLength !== undefined && value.length < rule.minLength) errors.push(`${name} is too short`);
      if (rule.maxLength !== undefined && value.length > rule.maxLength) errors.push(`${name} is too long`);
      if (rule.pattern && !new RegExp(rule.pattern).test(value)) errors.push(`${name} has an invalid format`);
      if (rule.enum && !rule.enum.includes(value)) errors.push(`${name} must be one of ${rule.enum.join(', ')}`);
    }
  }
  return errors;
}

export function toolHandlers(payments, { proposer }) {
  return {
    quote_fx: args => payments.quoteFx(args),
    propose_transfer: args => payments.proposeTransfer(args, { proposer }),
    settle_contribution_credit: args => payments.settleContributionCredit(args),
    treasury_status: args => payments.treasuryStatus(args),
  };
}
