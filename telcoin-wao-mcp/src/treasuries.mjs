// Per WAO treasuries on mock Digital Cash. A WAO (for example telcoin-builder-wao) gets its own
// ledger account, treasury:<waoId>, so each WAO runs its own small economy:
//   - only a registered human approver can open, fund, pause or resume a treasury (bin/approve.mjs);
//     none of these is an MCP tool, and agents can only read treasury status
//   - funding moves mock teUSD from the root treasury (wao:treasury); nothing is minted
//   - each treasury sets a per transfer cap and a rolling 24 hour approval budget; the budget is
//     checked when a human approves (the moment escrow locks), so agents can propose freely but
//     a human can never approve past the budget by mistake
//   - a paused treasury refuses new proposals and new approvals; settled credits stay settled

import { DIGITAL_CASH, MAX_TRANSFER, TREASURY_ID, WAO_BUDGET_WINDOW_MS, WAO_TREASURY_PREFIX } from './config.mjs';
import { fromMinor, toMinor } from './amounts.mjs';
import { balanceOf } from './ledger.mjs';

export const WAO_ID = /^[a-z0-9][a-z0-9-]{1,47}$/;
const COUNTED = new Set(['approved', 'settling', 'settled']);

export const treasuryAccount = waoId => `${WAO_TREASURY_PREFIX}${waoId}`;
export const isTreasuryAccount = id => { const v = String(id).toLowerCase(); return v === TREASURY_ID.toLowerCase() || v.startsWith(WAO_TREASURY_PREFIX); };

// Own-property lookup with the id pattern checked first, so names such as constructor or
// __proto__ can never resolve to an object prototype.
export function getTreasury(state, waoId) {
  if (typeof waoId !== 'string' || !WAO_ID.test(waoId)) return null;
  const map = state.treasuries;
  return map && Object.hasOwn(map, waoId) ? map[waoId] : null;
}

// Sum of escrowed or paid amounts first approved for this WAO inside the window. A token reissue
// keeps the first approval time, so reissuing never frees budget.
export function spentInWindow(state, waoId, now) {
  let total = 0n;
  for (const p of Object.values(state.proposals)) {
    if (p.action.wao !== waoId || !COUNTED.has(p.state) || !p.approval) continue;
    const first = Date.parse(p.approval.firstApprovedAt ?? p.approval.approvedAt);
    if (now - first < WAO_BUDGET_WINDOW_MS) total += BigInt(p.action.settleAmountMinor);
  }
  return total;
}

export function treasuryView(state, waoId, now) {
  const t = getTreasury(state, waoId);
  if (!t) return null;
  const d = DIGITAL_CASH.decimals;
  const bal = balanceOf(state, t.account);
  const spent = spentInWindow(state, waoId, now);
  const budget = BigInt(t.dailyBudgetMinor);
  return {
    waoId,
    name: t.name,
    account: t.account,
    status: t.status,
    asset: DIGITAL_CASH.symbol,
    simulated: true,
    available: fromMinor(bal.available, d),
    locked: fromMinor(bal.locked, d),
    perTransferCap: fromMinor(t.perTransferCapMinor, d),
    dailyBudget: fromMinor(budget, d),
    approvedLast24h: fromMinor(spent, d),
    budgetLeft: fromMinor(spent >= budget ? 0n : budget - spent, d),
    openedBy: t.openedBy,
    openedAt: t.openedAt,
  };
}

// Validates and normalises treasury settings. Caps never exceed the prototype MAX_TRANSFER.
export function treasurySettings({ perTransferCap, dailyBudget }, need) {
  const d = DIGITAL_CASH.decimals;
  const cap = toMinor(perTransferCap, d);
  const budget = toMinor(dailyBudget, d);
  need(cap > 0n && budget > 0n, 'validation_failed', 'perTransferCap and dailyBudget must be greater than zero.');
  need(cap <= toMinor(MAX_TRANSFER, d), 'over_limit', `perTransferCap cannot exceed the prototype cap of ${MAX_TRANSFER} ${DIGITAL_CASH.symbol}.`);
  need(cap <= budget, 'validation_failed', 'perTransferCap cannot be larger than dailyBudget.');
  return { perTransferCapMinor: cap.toString(), dailyBudgetMinor: budget.toString() };
}
