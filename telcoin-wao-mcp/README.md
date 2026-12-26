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
2. **propose_transfer** creates a pending proposal. Amounts outside `teUSD` need a `quoteId`, which locks the rate. One live proposal per contribution receipt. Cap: 5,000 teUSD.
3. A human runs `bin/approve.mjs approve`. The CLI shows the proposal, asks the approver to retype the amount, records the approver's id and name, locks escrow, and prints a one-time token that expires in 15 minutes. Approval is deliberately **not** an MCP tool, and the proposer can never approve its own proposal.
4. **settle_contribution_credit** takes the token, re-verifies the action hash, claims the proposal, calls the settlement backend, then consumes the escrow and credits the contributor in one transaction.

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
npm test                        # 32 tests, node:test
node bin/telcoin-wao-mcp.mjs    # MCP server on stdio
```

MCP client config:

```json
{ "mcpServers": { "telcoin-wao": { "command": "node", "args": ["/path/to/telcoin-wao-mcp/bin/telcoin-wao-mcp.mjs"], "env": { "WAO_AGENT_ID": "agent:cowork" } } } }
```

Human approval, from a terminal on the same machine:

```sh
node bin/approve.mjs list
node bin/approve.mjs show <proposalId>
node bin/approve.mjs approve <proposalId> --approver human:greg --name "Greg Kerr"
node bin/approve.mjs reject <proposalId> --approver human:greg --reason "..."
node bin/approve.mjs recover <proposalId> --approver human:greg   # stuck in settling after a crash
node bin/approve.mjs ledger
```

| Variable | Default | Meaning |
|---|---|---|
| `WAO_TELCOIN_STATE` | `~/.wao-telcoin-mcp/state.json` | Shared state file (mode 600) |
| `WAO_SETTLEMENT_BACKEND` | `simulated` | `simulated` or `adiri-evm` (placeholder, refuses to settle) |
| `WAO_AGENT_ID` | `agent:mcp-client` | Identity recorded as proposer |

Any `WAO_*` variable whose name looks like key material (private key, mnemonic, seed phrase, secret) makes the server refuse to start.

## Plugging in Adiri

`src/settlement/backend.mjs` defines the adapter: `settle({ proposal }) -> { reference, status }`. The payments core never changes when the backend does. To go on chain later:

1. Deploy the escrow and contribution credit contracts on Adiri from Greg's Mac (needs test TEL and his go).
2. Implement `adiriEvmBackend.settle()` to submit a release that the approving human signs in their own testnet wallet. `releaseIntent()` already shows the shape.
3. Index the transaction hash into the ledger row reference.

The backend refuses every chain except 2017 and refuses any option or environment variable that looks like key material.

## Honest limits

- The approval CLI is an attestation by whoever is at the keyboard, not proof of identity. Keep the state file private to the approver's account.
- Anyone holding a valid approval token can settle that one proposal until it expires.
- FX rates are a fixed illustrative table, not market data.
- The proposer and approver are compared as plain ids, so `agent:cowork` and `cowork` count as different people. Approver ids starting with `agent:` are refused.
- An approval left unused for a day after its token lapses expires and releases its escrow.
- With a real chain backend, check the explorer before running `recover`; with the simulated backend nothing moved.
- The file store uses a lock directory and atomic rename; it is meant for one machine, not a shared server. A lock left by a crash is never broken automatically; remove it by hand.
