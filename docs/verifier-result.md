# Independent read-only verifier result — 2026-12-01

**Verdict: local regression checks pass, but audit-wide/release acceptance is not established. Two authorization/governance gaps are confirmed below.** This verification inspected the existing Cloudflare app at `/home/ubuntu/wao-platform-team`; it did not modify app/source files, commit, push, deploy, contact live APIs, or operate the shared browser. Only this report and `/tmp/wao-verifier*` evidence were authored. Findings describe the source inspected around 12:43 ET; hashes are recorded in `/tmp/wao-verifier-source-sha256.txt` so later parent fixes can be distinguished.

Read: `AGENTS.md`, `plan.md`, `TODO.md`, the authoritative `docs/audit-2026-12-01.txt`, `docs/builder-contract.md`, all five builder reports, sandbox operating guidance, cleanup result, and dogfood board. Builder/parent claims are distinguished from independently executed evidence.

## Confirmed release-relevant findings

### F1 — High: sandbox membership grants whole-run deletion, not merely access

**Source:** `team/sandbox-db.mjs:89–98,100–107`; `team/safety.mjs:54–58,337–349`. `scopeSandbox` accepts either an owner fingerprint or any existing entity/app/workspace key as membership. Cleanup then requires only a human-attestation header and calls `purgeRun`, without separately checking `scoped.run.owner_hash === ownerHash`. `purgeRun` drops every namespace table and deletes its approval/retry state (`sandbox-db.mjs:64–73`).

**Proof:** focused test 3 creates a run with a private owner secret, a human, an inherited agent key, and a separate private workspace. DELETE with the agent key and a wrong explicit owner secret returns 403. The same DELETE with the owner-secret header **omitted**, the ordinary agent key, and `X-WAO-Human-Confirmed:true` returns **200** and removes the entire run, including the separate workspace. Production fixture entity count remains unchanged. This is an actual full-worker reproduction, not a mocked authorization assertion.

**Impact:** a member credential can erase all cooperating users' data in that run. It does not cross into production, but violates a strict run-owner-only interpretation of the audit's caller-owned cleanup boundary. The builder explicitly discloses the broader policy in `docs/isolation-result.md:46`; disclosure is not evidence of owner-only enforcement. Existing test `tests/isolation-flows.test.mjs:25` actually expects agent membership cleanup success.

**Minimal acceptance fix:** retain member access for ordinary scoped requests, but authorize cleanup against the run's original owner fingerprint separately; a namespace created with an explicit stable secret should require that same secret for deletion. Do not let omitting an incorrect secret fall back to destructive membership authority. Add negative DELETE **and** POST-alias regressions for human/agent/app/workspace member keys, plus positive owner cleanup and production-isolation regressions. Alternatively obtain an explicit product decision that all members are co-owners and stop claiming owner-only deletion.

### F2 — Medium security/governance blocker: destructive workspace REST omits the advertised confirmation gate

**Source:** `team/capabilities.mjs:68,72–75` marks source/agent deletion, URL rotation, and workspace deletion as requiring confirmation. `team/workspaces.mjs:465–470,486–495,511–520,537–544` validates the owner key and schema but executes those actions without calling `requireHumanConfirmation`. Generic safety validates the body (`team/safety.mjs:351–352`) but does not enforce the registry confirmation metadata. In contrast, the network engine explicitly enforces its human gates at `team/network.mjs:715`.

**Proof:** focused test 4 sends owner-key POSTs with `{}`, **no** `X-WAO-Human-Confirmed`, and even `X-WAO-Agent:true`. Rotation returns **200** and changes the token; knowledge deletion returns **200**; whole-workspace deletion returns **200**, with subsequent owner GET **404**. Source inspection shows the same absent gate for workspace-agent deletion, although that fourth no-confirm operation was not separately reproduced.

**Impact:** UI dialogs and CLI `--yes` protect those clients, and registry MCP prepares approvals, but direct REST does not implement the same explicit attestation boundary. This is not a cross-owner bearer-key authorization bypass; the proper owner key is still necessary. It is nevertheless a confirmed cross-surface governance gap and can silently revoke connections or delete data when an owner-key automation omits approval.

**Minimal acceptance fix:** enforce the shared confirmation guard for registry `requiresConfirmation` workspace mutations, after owner authentication and before mutation (approved commit already supplies the header). Test no-header failures, no-write behavior, and explicitly confirmed successes for all four destructive paths. No stronger claim of physical human presence is possible from the header alone.

## Confirmed functional and acceptance limitations

### F3 — Medium functional gap: workspace-owner approval links are not operable through the current browser identity UI

**Source:** `team/netview.tsx:394–414,418–429`; `team/net-api.ts:51–58,82–99,151–154`. ApprovalPage uses the network identity store and `/api/net/me`, determines human authorization from that network entity, and provides no workspace-owner credential selector. Workspace keys are separate credentials (`team/workspaces.mjs:391–398`).

**Proof/boundary:** focused test 2 confirms that a workspace owner can prepare rotation through `/mcp/net` with `X-WAO-Workspace`, inspect and confirm it through REST, then commit through owner MCP. The same workspace key gets **401** at `/api/net/me`. Combined with the source-only UI trace, the browser page cannot establish that owner's `canConfirm` state. This verifier did not run a new browser test and does not claim an observed browser click failure. Builder reports explicitly disclose this gap.

The underlying owner REST/MCP authorization is functioning; the missing browser credential path prevents claiming equal browser/API operability for workspace approvals.

### F4 — Medium parity exception, safe failure: both MCP cleanup descriptors are intentionally unsupported

**Source:** `team/network-mcp.mjs:119`; `team/safety.mjs:151–156`; `team/capabilities.mjs:80–81,156–157`. `sandbox_cleanup` and `sandbox_delete` now return `cleanup_direct_confirmation_required` and `executed:false` with `_meta.supported:false`. They do **not** erroneously attempt a DELETE through the POST-only preparer. Direct attempts to prepare cleanup also fail safely.

**Proof:** focused test 5 calls both tools: both are error results with that code; no approval exists and the run survives. Thus the suspected DELETE-versus-POST prepare defect is now a disclosed unsupported operation rather than an unsafe mutation. It still means full applicable MCP/CLI/REST bidirectional parity is not satisfied. The direct confirmed REST/CLI route is the documented workaround, subject to F1.

### F5 — Medium contract/claim boundary: authenticated MCP dry-run still writes safety maintenance state

**Source:** `team/network-mcp.mjs:35–38,50–57` authenticates through a real GET and strips its dry-run header. That GET runs normal safety initialization/purge/sandbox leasing (`team/safety.mjs:327–340`; `team/sandbox-db.mjs:109–124`) before the later action dry-run returns `writes:0` (`safety.mjs:265`).

**Proof:** focused test 6 uses an existing sandbox and human key, calls MCP `tasks_create` with `dryRun:true`, and observes SQLite `total_changes()` increase by **2**, while the result says `writes:0`. No task, approval, or AI call occurs. The two changes in this clean fixture are lease acquisition/release. Normal authentication can also trigger opportunistic expiry cleanup by source inspection; this latter effect was not separately reproduced.

This is not evidence of the requested business mutation executing. Qualify `writes:0` as action/domain writes, or make the authentication probe read-only if the acceptance contract truly requires zero database writes. REST and public-contribution MCP no-write dry runs passed independently.

### F6 — Medium acceptance gap: drift/parity assertions prove generated metadata agreement, not all working surfaces

**Source:** `scripts/generate-contracts.mjs:12–28` compares only the embedded registry block in `cli/wao.mjs` and generated `cli/contracts.json`. `tests/capability-registry.test.mjs:15–29` checks that registry entries have nonempty UI route/action metadata and CLI/MCP mappings, not that DOM controls exist, every UI action is registered, or every endpoint/tool executes. Unsupported cleanup tools still satisfy its count checks. Response tests execute selected engine calls directly and validate schemas (`tests/capability-responses.test.mjs:13–19`), with broad opaque response objects in the registry; they are not universal middleware/MCP/browser round trips.

The network POST wrapper really does use `matchCapability` and `validateInput` (`team/net-api.ts:87–90`). Workspace UI `call` normalizes URLs then directly fetches (`team/business.tsx:34–54`), with no canonical input-validator call. Workspace responses are server-validated, and example panels derive from the registry; neither fact proves schema-derived validation in every UI form.

Therefore `contracts:check` **passing is valid**, but the stronger audit §6 assertion “every UI action has a working MCP tool, CLI command and REST endpoint, and the reverse” is not proven by it. A true coverage check needs an explicit supported-action inventory, intentional exception handling, and execution evidence in both directions. Human-only confirm should remain an intentional non-MCP operation, not be exposed to agents to satisfy a count.

## Relationships traced and positive verification

The worker dispatches generated discovery first, then `/mcp/net` to registry MCP; all inner REST dispatches go through the worker's `withSafety` middleware (`team/worker.mjs:209–237`). Public and workspace MCP are safety-wrapped once. Scoped environments prevent nested re-scoping. Registry MCP does not call raw engine mutation functions, does not forward a caller's human-confirmation header, and tags its inner requests as agent traffic (`team/network-mcp.mjs:23–38`). Consequential tools prepare exact actions and never directly mutate (`network-mcp.mjs:120–127`).

Approval preparation validates parameters/body and binds action, namespace, initiating credential hash, owning human, and expiry. Confirmation checks human kind/owner and hashes a fresh token. Commit requires the original credential-bound row, validates token, atomically claims `confirmed → executing`, executes only the stored payload, and saves the outcome (`team/safety.mjs:174–244`).

**Independently proved agent handoff:** focused test 1 uses actual worker/MCP with two humans and an agent. Unrelated human detail review is 403. Agent and unrelated human confirmation are 403 even with an attestation header. Owning human confirmation succeeds and the original confirmation idempotency key recovers the same token. The human owner cannot commit the agent-bound action; the original agent commits and duplicate commit returns the same result. Its simulated HCT decreases by exactly one and locked HCT increases by exactly one. This closes the test gap left by the original five-test worker suite, whose consequential game actions were human-prepared.

**Independently proved workspace-owner MCP and revocation:** focused test 2 rejects another workspace's owner key, omission of the workspace transport hint, and a cross-workspace target. Preparation does not rotate. Owner REST confirmation followed by owner MCP commit changes the URL; old token returns 404, new token returns 200, and the owner key remains valid. Sandbox URL scoping is preserved.

**Preserved local flows:** the executed worker suite covers identity, native agent creation/pause/resume, all five advances through the six lifecycle states ending in fixture settlement, direct gate failure, MCP preparation/commit/replay, HITL grading, quadratic vote, app key creation, and resource reads. Executed isolation/response suites cover returned/inherited credentials, separate namespaces, production list/review isolation, parallel GET serialization, seed-once behavior, cleanup/expiry, SQLite FTS namespacing, bounded retry/pending state, full workspace create/note/agent/generate/chat/rotate/share/remove/delete, receipt statuses, and correct method/path errors. The workspace response suite genuinely generates the brief with deterministic AI; another preservation suite injects a fixture brief and should not be described as real-model generation. The isolated Arena suite logs its expected fixture fallback messages.

**Parent integration fixes independently checked:** current `team/worker.mjs:214` handles `/mcp/`; CORS merges at lines 263–266 retain protocol/session/Allow and the MCP compatibility allow-list. Focused test 7 verifies `/mcp/` initialize 200 and these CORS headers. Earlier public-builder CORS/alias warnings are therefore resolved in the inspected source.

## Checks actually run by this verifier

All checks use Node **v22.23.4**, memory-only `node:sqlite` D1/FTS5 adapters and deterministic AI. Focused evidence additionally replaces global `fetch` with a throwing function to forbid external calls. These tests never use a production database or model.

| Command | Independent result | Evidence |
| --- | --- | --- |
| `node --test tests/worker-integration.test.mjs` | **5/5 pass**, exit 0 | `/tmp/wao-verifier-worker.log` |
| `npm run contracts:check` | **Pass**, exit 0 | `/tmp/wao-verifier-contracts.log` |
| `node cli/test.mjs` | **11/11 pass**, exit 0 | `/tmp/wao-verifier-cli.log` |
| `TMPDIR=/tmp/wao-verifier-suite node --test tests/isolation-safety.test.mjs tests/isolation-flows.test.mjs tests/capability-responses.test.mjs tests/preserved-contracts.test.mjs` | **25/25 pass**, no skips, exit 0 | `/tmp/wao-verifier-lifecycle.log` |
| `node --test /tmp/wao-verifier-focused.test.mjs` | **7/7 pass**, no skips, exit 0 | `/tmp/wao-verifier-focused.log` and reproducible test source |

The focused tests deliberately assert the observed defect behavior for F1/F2/F5; their green status is **proof of reproduction**, not proof those defects are fixed. After remediation, those observation assertions should fail or be changed into proper negative regressions by the source owner.

## Remaining acceptance boundaries

1. The parent owns the final build, strict TypeScript, full npm suite and 50-test route/axe pass. The parent reports build/147 Node tests/CLI/TypeScript success and browser work in progress; this verifier did not rerun the browser pass or independently claim its final outcome. No new browser acceptance claim is made here.
2. No isolated remote Cloudflare/Wrangler deployment or real D1/Workers AI was exercised. Remote initialization/query budgets, FTS support, multiple-isolate leases, real model behavior and external URL reading remain unverified. The 10-minute lease is not renewed; TTL cleanup is opportunistic. Retry guarantees have retention/crash/response-size boundaries documented by the isolation builder.
3. No literal MCP Inspector session, physical human confirmation, or real human settlement occurred in this verifier task. Fixture settlement proves engine mechanics, not audit-game settlement by a human.
4. `docs/dogfood-board.json` records 12 submitted games, 11 unfiled drafts, two open human-review judgments, `retrospectiveFiling:true`, `engineAssignedRoles:false`, `aiCalls:0`, and `humanSettlement:false`. This is partial retrospective local dogfooding, not proof the builders actually worked through the engine or that every fix was independently settled. No further harness mutations were made here.
5. `docs/audit-cleanup-result.md` reports precisely approved production cleanup and accounting corrections. This verifier read that local evidence only and neither re-inspected production nor performed deletion. Do not turn that report into an independent remote-verifier claim.
6. Safe unsupported workspace MCP alias dry runs (`ask_agent`, etc.) remain a disclosed limitation, not a proven working dry-run surface. Fine-grained per-record sandbox deletion is also not supplied by whole-run cleanup.

**Recommended parent disposition:** fix F1 and F2 before declaring the hardening ready for release; re-run their full-worker negative regressions. Carry F3–F6 and remote/Inspector/human-settlement requirements explicitly as open or deliberately accepted limitations. No deployment is authorized by this verification.

## Final recheck — 12:46 ET (authoritative status update)

**This update supersedes the earlier F1 open-status/recommendation and the earlier focused-test interpretation. F1 is now RESOLVED and independently re-verified. F2 remains open and reproduced in the latest run.**

The parent added an explicit cleanup owner-fingerprint check at `team/safety.mjs:343` before attestation/deletion. I independently re-ran the actual worker against the fixed source. Human, agent, and workspace-owner **member** keys, each with no original owner secret, now receive **403 `sandbox_cleanup_owner_required`** for both DELETE and the POST compatibility alias. The workspace remains accessible afterward. Cleanup with the original owner secret succeeds, and production fixture count remains unchanged. Sharing the actual owner secret intentionally delegates whole-run ownership; that is distinct from mere member-key access. An app-key negative case was not independently added, but it follows the same unconditional fingerprint check.

The verifier-only focused test 3 was converted into that negative regression. Original defect evidence remains preserved at `/tmp/wao-verifier-focused-before-owner-fix.log` with its original hashes at `/tmp/wao-verifier-source-before-owner-fix-sha256.txt`. Latest hashes are `/tmp/wao-verifier-source-sha256.txt`.

Latest independent runs:

- `node --test /tmp/wao-verifier-focused.test.mjs` — **7/7 pass, no skips, exit 0**, evidence `/tmp/wao-verifier-focused.log`. Test 3 proves the owner fix; test 4 still proves F2's no-confirmation workspace rotation/source deletion/workspace deletion. Test 6 still reports a dry-run authentication maintenance delta of 2, with no domain action writes.
- `node --test tests/worker-integration.test.mjs` — **5/5 pass, no skips, exit 0**, evidence `/tmp/wao-verifier-worker-final.log`.

The earlier 25-test isolation/response suite result is evidence from **before** the parent owner check and related old member-cleanup expectation were updated; it is not presented as a final post-fix rerun. I did not re-run it after this patch.

The parent subsequently reports the full browser pass finished **42/50 passing with 8 failures** sharing two EventList accessibility defects (timestamp contrast and scroll-region focusability), then corrected those and started a targeted eight-route recheck. I have not observed the targeted final result and do not claim the complete browser acceptance passed.

**Final release disposition:** no unresolved cross-owner production-key authorization exploit was demonstrated. The high-severity sandbox-member cleanup flaw was fixed. The remaining confirmed security/governance release gap is **F2**, which still permits the correct workspace-owner key to execute advertised confirmation-required destructive REST without attestation. Fix F2 or explicitly disclose and accept that weaker direct-REST policy before claiming parity. F3–F6, remote/runtime/Inspector/human-settlement conditions, and the final browser recheck remain qualified acceptance boundaries.
