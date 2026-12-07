# Network UI builder result

Completed December 1, 2026 in `/home/ubuntu/wao-platform-team`. Only owned source files, disjoint network tests and network builder notes were edited. No package/worker edits, commits, pushes, deployment, remote deletion or production writes were performed.

## Changed paths

- `team/netview.tsx`: exact network route guard before mounting any loader; shared identity provider; visible identity/key validation; native identity dialog; semantic native-agent generation form; explicit action confirmations; agent status errors/busy state; per-view/detail titles; approval review/confirm/commit UI; generated agent-action panels. Hash-only sandbox URLs are canonicalized to a top-level query so subsequent navigation stays isolated. Agent Hub business link is outside the tablist, fixing the parent's critical `aria-required-children` finding.
- `team/arena.tsx`: list/detail loading, error, retry and empty states; visible task errors; native confirmations for escrow, stage advance/run and final settlement; auto-run bounded to six advances and stops before settlement or at HITL; HCT action attestation; lifecycle `aria-current="step"`; explicit deliverable accordion state/hooks; copy/plural fixes; registry-generated agent panel.
- `team/market.tsx`: correct `<`, `=`, `≥` comparator plus below/meets-threshold text and accessible label; route-backed native HITL dialog with focus restoration; immediate list/counter refetch after answer; governance uses the single `/me` provider's server multiplier for every proposal and refetches identity/proposals/leaderboard after voting; no fallback guessed multiplier; correct voter/task plurals via shared `Intl.PluralRules`; visible request/proposal/app load/error/empty/busy states; confirmation-gated answer/vote/app forms; generated agent examples.
- `team/net-api.ts`: shared timeout, structured error, sandbox/owner-header helpers and registry validation; default GET deadline 15s and POST deadline 120s to preserve real Workers AI stages; loader deadline 18s; stale-loader protection and polling that does not supersede active reads; mutation invalidation event; one network identity context; cycle-free shared primitives; native modal Escape/focus cycling/restoration; copy success only on real clipboard success.
- `team/network.css`: wrapping navigation (all six links remain visible), explicit narrow-width Marketplace full row, responsive nested grids and detail/modal/table constraints.
- `tests/network-ui-client.test.mjs` and `tests/network-ui-browser.test.mjs`: focused runtime and Chromium regressions, described below.
- `docs/network-ui-contract.md`: coordination notes and exact shared integration expectations. Earlier blockers in this note are historical: the safety builder subsequently added approval GET and the contract URL, and shell now recognizes approvals/query fragments.

## Shared exports and integration

`net-api.ts` exports `useLoad`, `useIdentity`, `NetworkIdentityProvider`, `useCurrentMe`, `NetworkDialog`, `CopyText`, `DomainTag`, `Sample`, `NeedIdentity`, `StageDots`, `EventList`, `confidenceStatus`, `networkRoute`, `responseError`, `sandboxHeaders` and the existing API/types/format functions. `netview.tsx` preserves existing primitive/hook re-exports, so existing import consumers are not broken. Arena/Market now import primitives from net-api, eliminating their pre-existing circular imports with netview.

Consumes `ui.tsx` helpers, including `useConfirmDialog`/native `ConfirmDialog`, `NotFound`, `AgentActionPanel`, `plural`, `errorMessage`, `fetchWithTimeout`, `sandboxHeaders` and `useDocumentTitle`. UI action panels use real registry IDs (`identity.create`, `agents.create`, `agents.status`, `tasks.create`, `tasks.advance`, `hitl.respond`, `proposals.vote`, `apps.spawn`, `approvals.commit`). POST validation is generated from `matchCapability` + `validateInput`, not a new network schema. Agent capability text is converted to the registry's array representation before submission.

All explicitly approved browser writes carry `X-WAO-Human-Confirmed: true`; merely rendering/following a link never sends confirmation. Fresh idempotency keys are used for normal logical POST calls. Approval confirmation/commit have separate keys preserved for retry while the route remains mounted. Sandbox owner secrets come from the shared helper and persist per namespace.

## Linkable state routes

- `#/net`: dashboard.
- `#/net/agents` and `#/net/agents/{agentId}`: list and exact agent.
- `#/net/arena` and `#/net/arena/{taskId}`: games and exact lifecycle.
- `#/net/market` and `#/net/market/{requestId}`: list and exact native request dialog; Escape/Close returns to list and restores card focus.
- `#/net/gov` and `#/net/gov/{proposalId}`: all proposals and exact proposal.
- `#/net/apps`: registry/spawn form.
- `#/net/approvals/{approvalId}`: authenticated prepared payload review, owning-human confirmation, token handoff and (only for human-prepared actions) explicit browser commit.

Details set entity-specific document titles. Unknown route shapes return NotFound without API calls; unknown entity IDs resolve to NotFound/error recovery rather than an infinite spinner. Sandbox may be supplied as `?sandbox=run-id#/net/...`; incoming `#/net/...?...sandbox=run-id` links are canonicalized without dropping namespace during navigation.

## Test results

Final command:

```sh
node --test tests/network-ui-client.test.mjs tests/network-ui-browser.test.mjs tests/preserved-contracts.test.mjs
```

**26 passed, 0 failed, 0 skipped** (23 network regressions plus 3 existing preservation checks). Real headless Chromium uses existing `/usr/bin/chromium`, with all API writes mocked and no live data changes.

Coverage includes unknown-route pre-loader recovery, blank/whitespace identity/key errors, native focus cycling/Escape/restoration, exact marketplace/governance/detail titles, comparator text, explicit answer/vote/approval gates, immediate HITL counters, exactly one initial `/me` request for all proposal cards and consistent post-vote multiplier, visible navigation and no horizontal page overflow at **360, 600, 768, 1280px**, empty/error Arena states, sandbox persistence/owner headers, registry all-field validation, structured errors, stalled fetch/response-body deadlines, 15s GET/120s AI POST budgets, and the exact reported axe tablist rules (`aria-required-children`, `aria-valid-attr-value`, `label`).

Check-only strict TypeScript command from the contract: **passed**, last run after the final tablist/focus fixes.

`node cli/test.mjs`: **11 passed**. An earlier transient failure occurred while the capability builder was editing CLI/schema concurrently; rerun after its changes passed all 11. Existing `tests/preserved-contracts.test.mjs`: **3 passed** in the final combined run.

## Specific remaining gaps / honest acceptance boundary

- These are focused local mocked-browser tests, not a complete preview deployment, full route inventory or full axe audit. Parent owns full-worker Playwright/axe, local D1/approval integration and the final live Workers AI lifecycle checks. No blanket claim of audit-wide acceptance.
- Approval GET/owning-human authorization now matches the safety builder's documented response. Real two-identity agent prepare → owning human confirm → original agent commit still needs the parent's integrated API/MCP test. UI intentionally does not commit an agent-bound action with the human owner's key; it exposes a copyable short-lived token for the original agent.
- Approval tokens are not persisted in browser storage. Reloading a confirmed approval shows its confirmed state but cannot recover a token that was not copied; the original agent/confirmation caller must retain it. Confirm/commit retry keys are stable only during the mounted route, not across reloads.
- Keyboard tab-arrow navigation for the Agent Hub/identity tablists is not implemented; ordinary Tab/Enter activation works, and the critical required-children defect is fixed. Native dialogs explicitly cycle focus and support Escape/return focus.
- Workspace/public P0 findings, HTTP/discovery/MCP coverage, remote audit record cleanup and WAO dogfooding remain outside this builder's ownership. No production cleanup or human settlement was attempted.
