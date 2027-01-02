# ADR 0002 — Telcoin Adiri payments MCP stub

Status: proposed. Simulated settlement only; on-chain settlement not authorized.

## Context

The WAO needs a pay model that can move from simulated HCT to a testnet Digital Cash token on Telcoin's Adiri testnet (chain 2017). The platform already has an append-only ledger, escrow, and a prepare / human confirm / commit approval gate. No Telcoin MCP exists.

## Decision

Add `telcoin-wao-mcp/`, a standalone, zero-dependency Node stdio MCP server with three tools: `quote_fx`, `propose_transfer`, `settle_contribution_credit`. It reuses the ledger and approval rules of `team/ledger.mjs` and `team/safety.mjs` instead of inventing new ones. Human confirmation is a separate CLI, never an MCP tool, and needs a registered approver's passphrase (scrypt hash stored). Digital Cash is a mock `teUSD` token with no value. Settlement goes through an adapter; the default backend is a local simulated ledger, and the Adiri EVM backend is a placeholder that refuses to settle.

No new runtime or dependency is added: plain Node 22 and `node:test`.

## Consequences

- The Worker app is untouched. Folding the tools into `/mcp/net` later means porting `src/payments.mjs` onto D1 and the existing safety middleware.
- Going on chain needs deployed contracts, test TEL, a human-held signer, and a new ADR for any EVM client library.
- The simulated ledger's approval gate holds against MCP-only and in-process callers, not against a process that can rewrite the state file. Real separation comes from on-chain release signed in the human's own wallet.
- Risk: low. No network calls, no keys, no production data.
