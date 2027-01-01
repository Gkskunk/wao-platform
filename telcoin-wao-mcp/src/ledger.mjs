// Simulated Digital Cash ledger. Mirrors the write rules of wao-platform team/ledger.mjs:
//   - one sanctioned write path: every balance change appends a ledger row in the same transaction
//   - lock() moves available -> locked (escrow), refundEscrow() returns it, settleFromEscrow()
//     consumes the lock and credits the recipient
//   - every row carries a `source` naming the flow that wrote it
// Differences from team/ledger.mjs: balances are exact BigInt minor units (not REAL HCT), and
// an overdraft is an error instead of being clamped with MAX(0, ...).

import { DIGITAL_CASH } from './config.mjs';

export const LEDGER_SOURCES = ['grant', 'contribution_credit', 'escrow', 'adjustment', 'treasury_funding'];

export class LedgerError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function account(state, id) {
  if (!state.accounts[id]) state.accounts[id] = { available: '0', locked: '0' };
  return state.accounts[id];
}

function append(state, entity, available, locked, reason, ref, source, now) {
  if (!LEDGER_SOURCES.includes(source)) throw new LedgerError('invalid_source', `Unknown ledger source ${source}.`);
  const seq = (state.ledger.at(-1)?.seq ?? 0) + 1;
  state.ledger.push({ seq, at: new Date(now).toISOString(), entity, asset: DIGITAL_CASH.symbol, available: available.toString(), locked: locked.toString(), reason, ref: ref ?? null, source });
}

export function balanceOf(state, id) {
  const a = state.accounts[id] ?? { available: '0', locked: '0' };
  return { available: BigInt(a.available), locked: BigInt(a.locked) };
}

// Escrow: available -> locked. Refuses an overdraft.
export function lock(state, id, amount, { reason, ref, source = 'escrow', now = Date.now() }) {
  const amt = BigInt(amount);
  if (amt <= 0n) throw new LedgerError('invalid_amount', 'Lock amount must be positive.');
  const a = account(state, id);
  if (BigInt(a.available) < amt) throw new LedgerError('insufficient_funds', `${id} has too little available ${DIGITAL_CASH.symbol} to escrow this transfer.`);
  a.available = (BigInt(a.available) - amt).toString();
  a.locked = (BigInt(a.locked) + amt).toString();
  append(state, id, -amt, amt, reason, ref, source, now);
}

// Release an escrow back to available (proposal rejected, expired or cancelled).
export function refundEscrow(state, id, amount, { reason, ref, source = 'escrow', now = Date.now() }) {
  const amt = BigInt(amount);
  const a = account(state, id);
  if (BigInt(a.locked) < amt) throw new LedgerError('escrow_mismatch', `${id} escrow is smaller than the refund.`);
  a.locked = (BigInt(a.locked) - amt).toString();
  a.available = (BigInt(a.available) + amt).toString();
  append(state, id, amt, -amt, reason, ref, source, now);
}

// Settlement: consume the payer's lock and credit the recipient, as two ledger rows.
export function settleFromEscrow(state, payer, recipient, amount, { reason, ref, source = 'contribution_credit', now = Date.now() }) {
  const amt = BigInt(amount);
  const p = account(state, payer);
  if (BigInt(p.locked) < amt) throw new LedgerError('escrow_mismatch', `${payer} escrow is smaller than the settlement.`);
  p.locked = (BigInt(p.locked) - amt).toString();
  append(state, payer, 0n, -amt, reason, ref, source, now);
  const r = account(state, recipient);
  r.available = (BigInt(r.available) + amt).toString();
  append(state, recipient, amt, 0n, reason, ref, source, now);
}

// Move available balance between two accounts (a human funding a WAO treasury from the root
// treasury, or returning it). Two rows, no mint or burn; refuses an overdraft.
export function transfer(state, from, to, amount, { reason, ref, source = 'treasury_funding', now = Date.now() }) {
  const amt = BigInt(amount);
  if (amt <= 0n) throw new LedgerError('invalid_amount', 'Transfer amount must be positive.');
  if (from === to) throw new LedgerError('invalid_transfer', 'An account cannot transfer to itself.');
  const f = account(state, from);
  if (BigInt(f.available) < amt) throw new LedgerError('insufficient_funds', `${from} has too little available ${DIGITAL_CASH.symbol} for this transfer.`);
  f.available = (BigInt(f.available) - amt).toString();
  append(state, from, -amt, 0n, reason, ref, source, now);
  const t = account(state, to);
  t.available = (BigInt(t.available) + amt).toString();
  append(state, to, amt, 0n, reason, ref, source, now);
}

// Invariant used by tests and the checker: total supply only changes through 'grant' rows.
export function totalSupply(state) {
  return Object.values(state.accounts).reduce((sum, a) => sum + BigInt(a.available) + BigInt(a.locked), 0n);
}
