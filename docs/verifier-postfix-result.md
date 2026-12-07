# Focused independent post-fix verification — 2026-12-01

**Verdict: F2 and F5 are resolved for the inspected source and the focused local regression paths. This is not audit-wide or remote release acceptance.** This report supersedes only the F2/F5 open-status statements in `docs/verifier-result.md`. F1's prior independently verified fixed status is unchanged; F3/F4 remain explicitly open.

Verification ran around **12:51–12:52 ET (17:51–17:52 UTC)** in `/home/ubuntu/wao-platform-team`. No application/source edits, commits, deployments, remote calls, production database operations, or browser operations were performed. Only this requested report was authored. The broad 147-test suite was **not** rerun.

## Actual executed check

Command: `node --test tests/worker-integration.test.mjs`

Runtime: **Node v22.23.4**. Result: **7 tests, 7 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo; exit 0; 807.107777 ms overall duration**. Node emitted its experimental SQLite warning, not a test failure.

| # | Actual test name | Result |
| --- | --- | --- |
| 1 | full worker returns real discovery documents, JSON 404s, method errors and all receipt validation fields | Pass |
| 2 | public MCP rejects batches and missing content type through the actual safety-protected worker | Pass |
| 3 | idempotency replays identity creation once and detects changed payloads; dry-run performs zero writes | Pass |
| 4 | sandbox identities and workspace owner credentials survive authentication but stay invisible to production and other runs | Pass |
| 5 | authenticated MCP completes a sandbox game with a visible approval gate, HITL grading, voting and app creation | Pass |
| 6 | all four destructive workspace REST actions require owner authentication and explicit confirmation before domain writes | Pass |
| 7 | authenticated MCP write dry-run includes authentication without even lease or expiry maintenance writes | Pass |

The fixture invokes the **actual worker** in process with synthetic `https://test.wao.invalid` Request objects (`tests/worker-integration.test.mjs:7–28`), not HTTP requests to that host. `tests/helpers/d1.mjs:1–6,50–55` uses memory-only `node:sqlite` with the repository SQL/FTS5 schema and seed. `tests/helpers/ai-fixture.mjs:1–25` implements deterministic local responses; it does not invoke a remote model. Test 5's approval, grading and settlement are fixture mechanics, not observed human/browser decisions or real model assessments.

## F2 — Resolved: destructive workspace REST enforces explicit attestation

**Focused source trace:**

- `team/capabilities.mjs:68,72–75` marks source deletion, agent deletion, connection rotation, and whole-workspace deletion with `requiresConfirmation: true` and workspace-owner authentication.
- `team/workspaces.mjs:4` imports the shared `requireHumanConfirmation` guard. `ownerWorkspace` validates the workspace ID, bearer format, workspace existence and owner-key hash at `391–398`.
- `team/workspaces.mjs:465–471` first authenticates the owner, then validates the POST body and retrieves the matched capability, then calls `requireHumanConfirmation(request)` when the capability requires confirmation.
- That guard is before the four mutation branches: source/chunk deletion at `487–495`, agent deletion at `512–517`, connection-token update at `519–522`, and workspace/cascade deletion at `538–545`.
- `team/safety.mjs:16–18` denies absent/non-true `X-WAO-Human-Confirmed` with **403 `human_confirmation_required`**. Approved commit still supplies the attestation header before its stored action executes (`233–240`).

**Actual regression evidence:** `tests/worker-integration.test.mjs:113–125` creates a synthetic workspace, knowledge source and agent. All four owner-key destructive POSTs without attestation, including `X-WAO-Agent:true`, return **403 `human_confirmation_required`**. The subsequent workspace read has the unchanged connection URL and unchanged source/agent counts. All four explicitly attested POSTs return **200**, and the final owner read returns **404** after deletion.

**Precision limits:** this test checks workspace-visible domain state, not zero safety-table maintenance writes during ordinary denied POSTs. It does not separately assert source/chunk row equality or each confirmed intermediate side effect, and it does not add wrong-owner/missing-key cases for each destructive route; the common owner-authentication ordering is verified by source. The confirmation header is a caller attestation boundary, **not proof of physical human presence** and not an agent-proof channel.

## F5 — Resolved: authenticated MCP write dry-run avoids maintenance writes

**Focused source trace:**

- `team/worker.mjs:209–237` routes `/mcp/net` to `networkMcp` with the same dispatch function; its inner REST requests pass through `withSafety`. This trace verifies the middleware path rather than assuming an isolated MCP mock.
- `team/network-mcp.mjs:55–58` derives `sandbox`/`sandboxOwner` and dry-run status from a `tools/call` request before authoritative authentication. `rest` strips GET action dry-run/idempotency headers but now sets **`X-WAO-Read-Only-Auth: true`** for the dry-run authentication probe (`35–39`). It authenticates through `/api/net/me` or the owner workspace GET path.
- `team/safety.mjs:319–334` recognizes the marked GET **only on those credential-read paths**. It reads sandbox metadata, requires an active initialized run, checks owner/membership, uses `sandboxDatabase(..., true)`, and calls the ordinary `authenticate` routine before returning a minimal authenticated response. The marker does not bypass key authentication.
- The read-only probe returns **before** `initializeSafety`/`purgeExpired`/rate handling at `343–346` and before sandbox lease acquisition at `353–355`. `scoped` is never set by that probe, so the `finally` release at `379` does not run a lease UPDATE for it.
- `team/sandbox-db.mjs:33–58` constructs the scoped wrapper without initialization and rejects non-SELECT prepared statements in read-only mode; `sandboxMember` at `89–98` performs SELECTs. The normal write-bearing lease acquisition/release at `109–124` is not on the probe path.
- For consequential `tasks_create`, `team/network-mcp.mjs:121–125` invokes the preparer with dry-run options; `team/safety.mjs:246–265,338–342` validates the registered payload and authentication, returning the preview **before** normal maintenance or an action handler. No persisted approval is prepared in this dry-run branch.

**Actual regression evidence:** `tests/worker-integration.test.mjs:128–134` creates the sandbox human normally, records SQLite `total_changes()`, executes authenticated MCP `tasks_create` with `dryRun:true`, and asserts success, advertised `writes:0`, **AI calls 0**, and **the exact same `total_changes()` value afterward (delta 0)**. This replaces the prior independently observed **delta 2** lease-maintenance defect for that path. Source ordering additionally supports the absence of expiry maintenance on the probe.

**Precision limits:** the new regression covers an initialized local sandbox, a human bearer key, and argument-level `dryRun:true` on `tasks_create`. It does not exhaustively execute every MCP tool, header variation, workspace-owner dry-run, expired-run case, or multi-isolate race. Dry-run checks schema/authentication only; runtime balance, uniqueness and lifecycle success remain unpromised.

## Remaining gaps and acceptance boundaries

**F3 remains open:** the owner approval page's workspace-owner credential path is not established. This task did not recheck that UI in a browser or claim it works. **F4 remains open as a safe unsupported parity exception:** cleanup tools are still explicitly unsupported (`team/capabilities.mjs:80–81`) and the MCP branch returns `cleanup_direct_confirmation_required` / `executed:false` (`team/network-mcp.mjs:120`); no cleanup-tool execution was attempted here.

**F6 is partially improved, not closed:** `team/business.tsx:5,47–53` now imports the registry validator and validates normalized workspace POST payloads before fetch. This source check is not proof of every form/action or full bidirectional UI/REST/CLI/MCP coverage. The parent owns the targeted workspace-browser check after this change; this verifier neither ran it nor claims its outcome.

No broad-suite, build, TypeScript, CLI, MCP Inspector, full-browser/axe, remote Cloudflare/D1/Workers AI, real external reading, physical-human confirmation, human settlement, or deployment acceptance is established by this focused report. Carry those conditions and the earlier report's applicable unverified runtime limits forward explicitly. No remote release was performed or authorized.

## Source fingerprints

SHA-256 captured at `2026-12-01T17:52:32+00:00` so the inspected snapshot can be distinguished from later edits:

```text
693c87f8ff4d4c04a7a642bf51d73f5556d6c9f79b762c668239d2208c3e7401  team/workspaces.mjs
279906a81d4d75abac74a7101f3c35ab6050a35579f88e7f206e16dfc756c6fd  team/safety.mjs
8d1f75ede74c2fe246b3004f26a63e20e3d1482fd2f3b131df91672221df8cf4  team/network-mcp.mjs
56ecc1fc64723aea143bc3f8255c241f9fb6f7da24c6a6c5ce2de5290fc9c70e  team/worker.mjs
a16f2b9bd3d9c7662311dd764d32ff18510e52ee06eb3f83dd497299e9e88308  team/capabilities.mjs
6e24e1ecfe2f7a54f8ba1ebdcb5fc9fcc7b1379f90344fd10721bca3bfe76cc8  team/sandbox-db.mjs
77b613d38eb2df4d87eeb92f4d530caab54163f4054e49df7d5f0b5d3b8c3213  tests/worker-integration.test.mjs
ebf707b7720a034003a6916898886f95c0f974fb8c42bd9504301f4fbf26ad4b  team/business.tsx
```
