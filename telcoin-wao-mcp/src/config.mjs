// Fixed facts for the prototype. Everything here is testnet or simulated.

export const ADIRI_CHAIN_ID = 2017; // Telcoin Network Adiri testnet (Chainlist, read live from Greg's Mac on Dec 15, 2026)

// Digital Cash for the prototype is a mock token with no value ("teUSD"), pegged 1:1 to USD
// in simulation. Telcoin's real eUSD is not confirmed on Telcoin Network, and real funds are out of scope.
export const DIGITAL_CASH = Object.freeze({
  symbol: 'teUSD',
  name: 'Test eUSD (mock Digital Cash, no value)',
  decimals: 6,
  peg: 'USD',
  simulated: true,
});

export const TREASURY_ID = 'wao:treasury';
export const TREASURY_SEED = '10000'; // simulated teUSD granted to the treasury on first run

export const QUOTE_TTL_MS = 60_000;          // an FX quote must be used within a minute
export const PROPOSAL_TTL_MS = 24 * 3600_000; // a pending proposal lapses after a day
export const APPROVAL_TOKEN_TTL_MS = 15 * 60_000; // same window as team/safety.mjs APPROVAL_TTL

export const MAX_TRANSFER = '5000'; // per-proposal cap in teUSD for the prototype

// Per WAO treasuries. Each WAO gets its own account, funded only by a human approver from
// wao:treasury, with its own per transfer cap and rolling 24 hour approval budget.
export const WAO_TREASURY_PREFIX = 'treasury:';
export const WAO_BUDGET_WINDOW_MS = 24 * 3600_000;
