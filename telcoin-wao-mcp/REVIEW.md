# Review record: telcoin-wao-mcp

## Round 2: fresh independent review, Dec 27, 2026

**Result: PASS WITH FIXES.** No blockers. 2 majors and 8 minors found; all fixed. No path moved value without an approval token, settled twice, or broke the ledger supply. Tests: 32 of 32 before, 43 of 43 after (11 new adversarial tests in `test/review.test.mjs`).

Method: a new reviewer agent with no build context read every file and wrote an attack script (`attack.mjs`). The agent ended before writing its prose report, so its findings below come from running its script and reading the output. Nothing faked human input to `bin/approve.mjs`.

### What held (verified by the attack script)

- Pending proposals cannot settle. Old tokens die on reissue. A token for one proposal cannot settle another. Rejected and lapsed proposals cannot settle.
- Five concurrent settles plus a recovery in the middle produced exactly one credit; supply unchanged; no negative balances.
- Amounts: float inputs, exponents, excess precision and leading zeros refused; the cap holds.
- Adiri adapter: chain 1 and the string "2017" refused; `privateKey` option refused; settle refused.

### Findings and fixes

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | Major | "Agents cannot approve" was overstated. Any process on the same account could call `confirmProposal` in process, with no terminal, using any `human:` id. | Approvers now register once with a passphrase (scrypt hash stored, never the passphrase). Approve, reject and recover verify it. The first approver bootstraps; later approvers need a sponsor. README states the remaining limit honestly. |
| 2 | Major | A memo or contribution ref could carry a newline or terminal escape codes, so a crafted proposal could redraw lines on the approval screen (for example a fake "To" line). | Memo refuses control characters, line breaks and direction overrides; contribution refs must be plain ASCII ids; the CLI escapes all displayed text as a second layer. |
| 3 | Minor | The expiry sweep ran inside the same transaction as the call, so a failing call rolled the sweep back and lapsed escrow stayed locked. | The sweep now runs in its own transaction first. |
| 4 | Minor | An idempotent replay of `propose_transfer` returned the old snapshot (pending) after the proposal had expired. | Replays now return the proposal as it is now. |
| 5 | Minor | One FX quote could lock the rate for many proposals. | A quote now locks one proposal. |
| 6 | Minor | Unicode lookalike contribution refs (Cyrillic "а") bypassed the one-credit-per-contribution check. | ASCII-only ref pattern in the core and the MCP schema. |
| 7 | Minor | `recover` could run while a settlement was still in flight. | Refused until 10 minutes after the settlement started. |
| 8 | Minor | A `tools/call` sent as a JSON-RPC notification ran the tool, and the caller never saw the result. | Notifications never execute tools. |
| 9 | Minor | File-system errors reached the agent with their codes and full paths. | Only domain errors (lowercase codes) are returned; anything else is logged to stderr and returned as `internal_error`. |
| 10 | Minor | Key-material guard only checked `WAO_*` names: `PRIVATE_KEY` and `WAO_PK` were accepted; a plain-http RPC URL was accepted. | Any env name with private key, mnemonic or seed phrase is refused; `WAO_*_PK` too; RPC must be https without credentials. |
| 11 | Nit | `" 5 "` was accepted as an amount through the library API. | Surrounding spaces refused. |

### What remains (not fixed, by design or out of scope)

- A process that can **write the state file** can still replace the approver record or edit a proposal and recompute its hash. The real fix is an on-chain release signed in the human's own wallet. Documented in README and the ADR.
- Node's recursive `mkdir` hangs on an unwritable `/proc` path, so `WAO_TELCOIN_STATE` pointed there hangs the server. Operator-set only; not reachable by an agent.
- The interactive approval CLI's passphrase prompt was not exercised in a terminal, because a human must do that; its non-terminal refusal is tested.
- FX rates are a fixed illustrative table.

## Round 1: first checker, Dec 26, 2026

APPROVE WITH NITS. Four minor findings fixed: settle replay with a wrong token, case and space variants of contribution refs, approved proposals that never lapsed, and no recovery for a stuck settlement. One lock nit fixed (a lock is never broken automatically).
