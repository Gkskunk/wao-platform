# ADR 0003 — Per WAO treasuries on mock Digital Cash

Status: proposed. Simulated settlement only; builds on ADR 0002 (draft PR #51).

## Context

ADR 0002 pays every contribution credit from one root account, `wao:treasury`. The WAO of WAOs needs each WAO to run its own small economy: its own balance, its own limits, and a human who decides how much it may pay out. Greg chose the Telcoin Builder WAO as the first one on a call on Jan 1, 2027 (relayed by the main chat). Muse confirmed on Jan 1 that the fee, the token and the charge model are still open, so this design decides none of them.

## Decision

Add per WAO treasuries to `telcoin-wao-mcp/` (`src/treasuries.mjs`):

- Each WAO gets an account `treasury:<waoId>` (for example `treasury:telcoin-builder-wao`) with a per transfer cap and a rolling 24 hour approval budget, both at most the prototype cap of 5,000 teUSD.
- Only a registered human approver opens, funds, pauses or resumes a treasury, through `bin/approve.mjs` with their passphrase and a retyped confirmation. None of these is an MCP tool.
- Funding moves mock teUSD from `wao:treasury` to the WAO account (`treasury_funding` ledger rows). Nothing is minted, so total supply stays fixed.
- `propose_transfer` takes an optional `waoId`. The WAO treasury becomes the payer and its per transfer cap applies. Without `waoId`, behavior is unchanged.
- The budget is checked when a human approves, the moment escrow locks. A token reissue keeps the first approval time, so it never frees budget; a rejection or lapse does.
- A paused treasury refuses new proposals, approvals, token reissues and settlement; escrow stays locked until a human resumes or rejects. Settled credits stay settled.
- A fourth MCP tool, `treasury_status`, is read only.

No new runtime or dependency.

## Consequences

- One WAO's bad week cannot drain another WAO or the root treasury.
- Fee, token and charge model stay open and can be added later as treasury settings without changing the approval gate.
- Same honest limit as ADR 0002: a process that can rewrite the state file can bypass the gate. On chain, each treasury becomes an escrow contract whose release the human signs in their own wallet.
- Risk: low. No network calls, no keys, no production data, no merge or deploy.
