# telcoin-wao-mcp

WAO payments MCP stub for Telcoin's Adiri testnet (chain 2017). It quotes FX, proposes a contribution credit transfer that a human must approve, and settles the approved credit in mock Digital Cash (`teUSD`, no value).

**Status:** prototype. Settlement is simulated on a local ledger. No chain transactions, no real funds, no private keys. The Adiri EVM backend is a guarded placeholder that refuses to settle.

## Flow

```
agent                              human approver                    ledger
quote_fx (optional) ──────────┐
propose_transfer ─────────────┴─> pending_approval (nothing moves)
                                   bin/approve.mjs approve <id> ───> escrow lock from wao:treasury
                                   <── one-time approval token
settle_contribution_credit(token) ────────────────────────────────> escrow consumed, contributor credited
```

1. **quote_fx** returns a simulated reference rate, clearly labeled as a quote and not a live price. It expires after 60 seconds.
2. **propose_transfer** creates a pending proposal. Amounts outside `teUSD` need a `quoteId`, which locks the rate for that one proposal. One live proposal per contribution receipt (ASCII ids, compared case insensitively). Memos may not contain control characters or line breaks. Cap: 5,000 teUSD.
3. A registered human approver runs `bin/approve.mjs approve`. The CLI shows the proposal (control characters escaped), asks the approver to retype the amount and enter their passphrase (never echoed; only a scrypt hash is stored), records the approver's id and name, locks escrow, and prints a one-time token that expires in 15 minutes. Approval is deliberately **not** an MCP tool, the proposer can never approve its own proposal, and approver ids starting with `agent:` are refused.
4. **settle_contribution_credit** takes the token, re-verifies the action hash, claims the proposal, calls the settlement backend, then consumes the escrow and credits the contributor in one transaction.

## Per WAO treasuries

Each WAO can run its own economy on mock Digital Cash (ADR 0003). A human approver opens a treasury for one WAO, funds it from `wao:treasury`, and sets a per transfer cap and a rolling 24 hour approval budget. Agents pass `waoId` to `propose_transfer` so that WAO's treasury pays, and read `treasury_status`. Opening, funding, pausing and resuming are human-only and never MCP tools.

First WAO, chosen by Greg on Jan 1, 2027: the Telcoin Builder WAO. Suggested starting settings, all simulated with no value:

```sh
node bin/approve.mjs treasury-open telcoin-builder-wao --approver human:greg --name "Telcoin Builder WAO" --cap 100 --daily 250
node bin/approve.mjs treasury-fund telcoin-builder-wao --approver human:greg --amount 1000
node bin/approve.mjs treasuries
```

The budget is checked when the human approves, because that is when escrow locks. A reissued token keeps the first approval time; a rejected or lapsed proposal frees its budget. Fee, token choice and charge model are not decided and are not in this design.

## Patterns reused from wao-platform

| wao-platform | Here |
|---|---|
| `team/ledger.mjs` single write path, `lock` / `refundEscrow` / settle, `source` on every row | `src/ledger.mjs`, same rules on BigInt minor units; overdraft is an error instead of clamping to zero |
| `team/safety.mjs` approvals: prepare, human confirm, commit with token bound to action hash and expiry; confirm is not an MCP tool | `src/payments.mjs` + `bin/approve.mjs` |
| Idempotency keys that replay the original response and refuse a changed payload | `propose_transfer`, `settle_contribution_credit` |
| Claim-guarded settlement (`settling:<uuid>`) so a race never pays twice | `settling` state with a claim id |

## Run

Node 22.13 or later. No dependencies.

```sh
cd telcoin-wao-mcp
npm test                        # 60 tests, node:test
node bin/telcoin-wao-mcp.mjs    # MCP server on stdio
```

MCP client config:

```json
{ "mcpServers": { "telcoin-wao": { "command": "node", "args": ["/path/to/telcoin-wao-mcp/bin/telcoin-wao-mcp.mjs"], "env": { "WAO_AGENT_ID": "agent:cowork" } } } }
```

Human approval, from a terminal on the same machine. Register once; the first approver bootstraps the registry and every later approver needs an existing one as sponsor:

```sh
node bin/approve.mjs register --approver human:greg --name "Greg Kerr"
node bin/approve.mjs list
node bin/approve.mjs show <proposalId>
node bin/approve.mjs approve <proposalId> --approver human:greg
node bin/approve.mjs reject <proposalId> --approver human:greg --reason "..."
node bin/approve.mjs recover <proposalId> --approver human:greg   # stuck in settling after a crash
node bin/approve.mjs ledger
node bin/approve.mjs treasuries
node bin/approve.mjs treasury-pause telcoin-builder-wao --approver human:greg
node bin/approve.mjs treasury-resume telcoin-builder-wao --approver human:greg
```

| Variable | Default | Meaning |
|---|---|---|
| `WAO_TELCOIN_STATE` | `~/.wao-telcoin-mcp/state.json` | Shared state file (mode 600) |
| `WAO_SETTLEMENT_BACKEND` | `simulated` | `simulated` or `adiri-evm` (placeholder, refuses to settle) |
| `WAO_AGENT_ID` | `agent:mcp-client` | Identity recorded as proposer |

The server refuses to start if any environment variable name mentions a private key, mnemonic or seed phrase, or if a `WAO_*` name looks like a secret or key (`SECRET`, `SIGNER_KEY`, `_PK`). The Adiri RPC URL must be https with no credentials.

## Plugging in Adiri

`src/settlement/backend.mjs` defines the adapter: `settle({ proposal }) -> { reference, status }`. The payments core never changes when the backend does. To go on chain later:

1. Deploy the escrow and contribution credit contracts on Adiri from Greg's Mac (needs test TEL and his go).
2. Implement `adiriEvmBackend.settle()` to submit a release that the approving human signs in their own testnet wallet. `releaseIntent()` already shows the shape.
3. Index the transaction hash into the ledger row reference.

The backend refuses every chain except 2017 and refuses any option or environment variable that looks like key material.

## Honest limits

- The approver passphrase stops an agent that can only call the MCP tools, or call the library in process, from approving. It does not stop a process that can rewrite the state file itself (it could replace the approver record, or edit a proposal and its hash). Until settlement is signed in the human's own wallet on chain, run the MCP server under an account that cannot write the approver's state file, or treat the simulated ledger as advisory. The CLI is an attestation by whoever knows the passphrase, not proof of identity.
- The first approver to register bootstraps the registry. Register before connecting any agent.
- Anyone holding a valid approval token can settle that one proposal until it expires.
- FX rates are a fixed illustrative table, not market data.
- The proposer and approver are compared as plain ids, so `agent:cowork` and `cowork` count as different people; approvers must also be registered with a passphrase.
- An approval left unused for a day after its token lapses expires and releases its escrow.
- `recover` is refused until 10 minutes after a settlement started. With a real chain backend, check the explorer before running it; with the simulated backend nothing moved.
- The file store uses a lock directory and atomic rename; it is meant for one machine, not a shared server. A lock left by a crash is never broken automatically; remove it by hand.
