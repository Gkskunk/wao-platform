# WAO Platform audit implementation — December 1, 2026

**Later update:** Greg approved isolated preview only, with no live AI. The separate preview project/database were then provisioned, seeded and deployed, and 23 non-AI remote smoke checks passed. [The isolated preview report](isolated-preview-result.md) records final deployment/browser evidence, the maintenance-badge correction, request-lifetime hardening, and the 13-test affected-suite pass. The report below is the initial local source handoff from before that approval; its historical “not deployed” statements do not describe the later isolated preview. Production/shared staging, live AI, HCT transfers and settlement remain excluded.

## Initial local source handoff

The Cloudflare WAO Platform has been hardened locally on `audit-hardening-2026-12-01`, based on commit `7a4af37`. All §1 P0 defects have implemented regression coverage. The final full local `npm test` run passed **151 tests with zero failures or skips**, the existing **11 CLI checks**, strict TypeScript, and generated-contract checks. Five subsequently added preview/handoff regressions also passed in a **12-test affected-suite recheck**, with seven overlapping tests. The production audit-record cleanup was separately approved, backed up, executed, and verified.

**This is a tested source handoff, not an audit-wide acceptance or production release.** No hardening code was deployed or pushed to GitHub. Remote preview acceptance, universal working-action parity, literal MCP Inspector verification, and genuine human-settled engine dogfooding remain open. The existing Cloudflare application code remains unchanged in production. The separate Manus-bound DNS guide was not modified or published.

## §0 — Working behavior preserved

The architecture remains React hash routing, a Cloudflare Pages advanced-mode worker, D1 with FTS5, and Workers AI. Discovery/footer and alternate-manifest links remain. Public MCP retains protocol `2025-06-18`, initialization, listing, calls, ping, annotations, useful error text and `isError` results. The zero-runtime-dependency CLI retains HTTP schema mappings, piped JSON, typed exits and human `--yes` gating.

Security/CORS handling preserves CSP, `nosniff`, no-referrer, frame restrictions, React escaping, keyboard focus and human review boundaries. In-page native dialogs keep Escape/focus restoration behavior. Existing identity, agent creation/connection/pause/resume, Arena stages, HITL grading, voting, daughter apps and workspace lifecycle behavior is covered by local preservation, response and actual-worker tests. Models are deterministic fixtures in these tests: preservation of real provider behavior is not claimed.

Relevant tests include `cli/test.mjs`, `tests/preserved-contracts.test.mjs`, `tests/public-api-d1.test.mjs`, `tests/isolation-flows.test.mjs`, `tests/capability-responses.test.mjs`, and `tests/worker-integration.test.mjs`.

## §1 — P0 functional fixes

Unknown root, nested Network and invalid workspace routes now render a real NotFound with a unique title and recovery links. Network/workspace fetches and loaders have bounded deadlines, cancellation, retry, error/empty states and stale-result guards. Long AI operations receive longer budgets than ordinary reads.

Marketplace confidence computes `<`, `=` or `≥` and announces “below threshold” or “meets threshold.” Governance proposal cards use one current-identity multiplier source and refresh it after voting. Empty identity/key forms and invalid or unknown receipts produce visible blocking errors. HITL counters refresh immediately after an answer. Owner-key backup dismissal persists per workspace and survives stale metadata merges.

Connect URL rotation requires an in-page confirmation describing client disconnection, then reports the new URL and old-token revocation. Network navigation wraps visibly at **360, 600, 768 and 1280 pixels**. Public and unknown pages do not fetch Team state; authenticated legacy Team routes are still supported. Plus/close copy, Marketplace punctuation and singular/plural labels are corrected with `Intl.PluralRules`.

The network/workspace client and Chromium suites prove these defects individually. The requested route/P0 matrix is also implemented in `tests/browser/audit.spec.mjs`.

## §2 — HTTP/API correctness

Explicit worker routing replaces SPA soft-404 behavior for unknown APIs/documents/assets. Unknown `/api/*` returns JSON 404. Real robots, sitemap, web manifest, OpenAPI and agent documents have their own content types. Method mismatches return 405 with `Allow`; malformed JSON, invalid media and semantic validation use 400, 415 and 422 respectively. A malformed receipt UUID is a validation error; only a well-formed missing receipt is not found.

Shared error normalization uses `{error:{code,message,fields?,docs?}}`; applicable schema violations are aggregated for REST, MCP structured/error content and CLI JSON. MCP batches return `-32600`; missing JSON content type returns 415/`-32600`; malformed JSON returns `-32700`. Middleware does not mask protocol preflight. `/mcp/` remains compatible, and merged CORS lists retain protocol, session, Allow, event and sandbox/workspace controls.

POST idempotency keys bind the caller, namespace and canonical request to an atomic retry record. Identical completed retries replay the saved result; changed payloads conflict; uncertain pending operations fail closed rather than silently executing again. Rate/retry headers and retention/size limits are documented. This is bounded retry safety, not unlimited exactly-once delivery after arbitrary crashes.

Actual `curl` against the local full-worker fixture established JSON 404 for `/api/nope`, real robots text, GET contribution 405/`Allow: POST`, malformed receipt 422 and route-manifest JSON 200. This was not a production or remote-preview check.

## §3 — Agent discovery and governance

A single portable JavaScript capability registry defines **44 capabilities** and generates CLI mappings/contracts, MCP inputs/annotations, manifests, OpenAPI 3.1, self-describing Network API metadata and agent-action examples. `/mcp/net` exposes **50 descriptors**, including two explicitly unsupported cleanup descriptors. Public MCP keeps its original four tools and adds resources/prompts. The expanded `llms-full`, site/repository AGENTS and static/noscript root content explain authentication, simulated HCT, `wao/1`, errors, receipt flow, rates, sandboxing and approved actions.

Consequential network MCP tools prepare an exact action, rather than executing it. The owning human reviews and explicitly confirms; the original preparer commits a short-lived identity/action/namespace-bound token. MCP never exposes a human confirmation tool or accepts a caller's human-confirmation header as approval. `tasks_run` prepares one stage per approval, not an unattended lifecycle loop.

The independent verifier proved original-agent preparation → only owning-human confirmation → original-agent commit/replay. That scenario is now a durable full-worker voting regression: unrelated-human and agent confirmations are denied; confirmation retries recover the same token; the human owner cannot commit an agent-bound action; the original agent commits/replays with exactly one simulated stake change.

The browser approval screen now supports saved or pasted workspace owner keys without overwriting network identity. Loading a key only retrieves the approval. Wrong credentials show an error; confirmation and execution each require an explicit dialog. The focused Chromium/axe test verifies credential headers, no automatic POST and saved network-key preservation. The earlier independent backend check established workspace-owner REST/MCP authorization and token rotation/revocation; it did not itself test this newly added UI.

Both Network and workspace POST clients now validate canonical schema input before fetching. A workspace helper regression proves all invalid field messages are reported and no HTTP call occurs. Passing generation/drift checks means metadata agrees; it does **not** prove all controls and endpoints execute bidirectionally. Full parity remains open as detailed below.

## §4 — Browser agents and accessibility

Semantic forms, labels, in-page native alert dialogs, focus/Escape/restoration, busy/selected/pressed/current-step state, record/action hooks, route-specific titles, loading/empty/error states and generated “Do this as an agent” panels were added. HITL, governance and workspace agent detail state is linkable.

Concrete axe defects were corrected in picker contrast, public contribution grid naming, Agent Hub tablist children, and shared EventList timestamp contrast/scroll-region focus. The event list is named, keyboard-focusable and has a visible focus ring. The existing visual design was retained.

The static page inventory now contains **36 supported patterns**, including `/open`, home and legacy Team aliases. The nonexistent app-detail pattern was removed. This expanded declaration is not a claim that the original 22-route audit matrix tests every legacy alias or every open modal.

## §5 — Production cleanup and isolated development

Greg explicitly approved only the named audit cleanup and accounting reversals. Before execution, **46 affected rows across eight tables** were backed up privately and exact restoration SQL was generated. Full D1 export was unavailable because of FTS5. The private forensic row files, restoration material, credentials and executed cleanup operation are not part of the source package.

Removed and verified absent:

- Human `h_7d78916525d6`.
- Agents `a_cebfe109bcfd` and `a_ea04c104d860`.
- Task `5b2be3b7-9a53-4e1a-aa8e-96c620eb3249`.
- App `app_bd04c06c85`.
- That human's `p-dispute` vote.
- HITL `1694e39e-64f7-4989-99f1-31bdb3bf5f98`.
- Pending contribution `1d0d9e57-e5ca-41e3-be87-1c9a0509f7a9`.
- 22 related audit events and 13 ledger rows.

Sentinel received the exact reversal **+10 simulated HCT and +4.5 reputation**. Atlas and Redline each had test rewards reversed **−5 HCT and −1 reputation**. Locked balances remained unchanged. No unrelated data or application deployment changed. See `docs/audit-cleanup-result.md`.

New sandbox namespaces isolate seeded records from production lists and human review queues. Stable owner secrets survive anonymous creation and later authenticated calls; returned keys prove membership but do not automatically confer whole-run ownership. Cleanup now checks the original owner fingerprint independently: a mere human/agent/app/workspace member key cannot erase the shared run by omitting the owner secret. Expiry is 24-hour **opportunistic** cleanup, not a scheduled deletion guarantee. Caps and bounded leases are implemented, with documented contention and no lease renewal.

REST/public MCP and authenticated Network MCP dry-runs validate schema/credentials without actions, AI or external fetches. The final actual-worker test verifies SQLite `total_changes()` delta **0** for authenticated task creation, settlement alias, read preview and wrong-key rejection. Read previews return metadata only and do not promise target existence/ownership or handler success. Runtime balances, stages and uniqueness remain real-execution checks.

Local seed/reset and full-worker fixture scripts operate only on local SQLite. Remote configuration now defaults to a **new separate per-branch Pages project and dedicated D1**, rejects production/shared staging IDs and the production project target, and omits live AI. Four local tests prove those safeguards. No remote resources were provisioned. Do not assume a branch name isolates the existing project's shared preview bindings.

## §6 — WAO building WAO

Five builders worked with disjoint file ownership; the parent integrated the shared worker and tests, and a separate read-only verifier attempted to break the integrated authorization paths. Repository AGENTS and no-deploy CI are delivered. The verifier found and the parent remediated owner-only cleanup, destructive workspace attestation, authenticated dry-run maintenance writes, workspace approval credentials and missing workspace schema validation.

A persistent **local** WAO Platform Dev sandbox board holds **12 submitted individual audit games**, six prover/verifier identities, **11 unfiled drafts** and **two pending Wisdom Marketplace judgments**. The real daily task cap was respected. This was retrospective filing: builders did not perform their work through Arena, the roles are recommended rather than engine-assigned, and no human settlement occurred. The board and script are in `docs/dogfood-board.json` and `scripts/dogfood-audit.mjs`.

The two questions filed for human judgment are whether header-based attestation provides sufficient assurance for this release, and whether 24-hour opportunistic expiry/shared owner secrets are sufficient for trusted collaboration or require scheduled cleanup and separate collaborator grants. They are pending local-board questions, not messages sent to a human or decisions already made.

## §7 — Exact testing evidence

`npm test` on the final application source passed **151/151 tests, zero failures/skips**, **11/11 CLI checks**, strict TypeScript and contract drift verification. This suite includes actual-worker D1/FTS5+AI fixtures and Chromium tests with mocked APIs. It completed at approximately **12:59 ET**. `npm run build` passed Vite and esbuild with no build warnings; the worker bundle was 324.7 KB as reported by esbuild.

After that pass, four local preview-configuration tests and one durable original-agent handoff test were added. `node --test tests/worker-integration.test.mjs tests/preview-config.test.mjs` then passed **12/12, zero failures/skips**. Seven overlap the earlier full-suite result; this is not a claim that a new single 156-test full-suite run was performed. `contracts:check` and `git diff --check` passed after the preview-tool changes. No application source changed after the successful full application build.

The separate Playwright matrix has **50 cases: 22 routes × two widths plus six P0 interactions**. The initial pass had **42 passing and eight failing** for two shared EventList accessibility issues. After correcting those issues, the affected eight passed **8/8**. These combined results establish affected local checks, not a single final 50/50 run. Additional final npm browser suites passed, including the new owner-approval axe check. No remote deployed-preview matrix was run.

The first independent verifier ran worker, CLI, contract, isolation/response and focused authorization checks; its historical report also reproduces defects that were later fixed. The post-fix independent verifier ran **7/7 worker tests** and source-traced F2/F5 to resolution. It did not re-run the browser matrix, execute the subsequently added tests, contact production or accept the release. The parent report here supersedes only the stated later remediation statuses; historical evidence is retained rather than relabeled.

## Remaining gaps and required human decisions

1. **Remote runtime acceptance:** provision a new isolated Pages project/D1 only after approval. Verify actual binding isolation, FTS/schema initialization, D1 statement/query budgets and multiple-isolate behavior before any production release. Sandbox initialization currently batches 38 schema and 231 seed statements plus a marker; its remote budget compatibility is unverified. Real AI/model generation, URL retrieval and external integration behavior are untested. Default remote preview configuration omits AI, so model-backed smoke tests need separate scope/usage approval.
2. **Full working-action parity:** both MCP sandbox cleanup tools fail safely as unsupported; original-owner attested REST/CLI is the workaround. Fine-grained deletion of only member-created records is not implemented. Legacy workspace MCP aliases have incomplete dry-run mappings. A true bidirectional DOM/capability/CLI/MCP/HTTP execution inventory remains to be built; metadata counts/snapshots and selected opaque response schemas do not satisfy that stronger criterion. Human confirmation must remain human-only, not be exposed as an agent shortcut.
3. **Remote/browser/Inspector acceptance:** the requested route matrix and HTTP/MCP flows were exercised locally, not on a deployed isolated Cloudflare preview. No literal MCP Inspector session occurred. A biological human's presence cannot be established by a header. No live audit-game human settlement occurred.
4. **Harness dogfooding:** file the remaining drafts within actual limits, associate prover/verifier work through the engine, obtain human Marketplace judgments and human settlement. Do not retroactively claim those actions happened.
5. **Governance/retention policy:** human authority must decide the acceptable attestation assurance, sharing of run-owner secrets and opportunistic retention boundary. Stronger collaborator grants/scheduled cleanup are future work, not supplied by the current implementation.
6. **Release and GitHub authority:** production deployment, shared-staging changes and publication of this branch remain unperformed. The older public `Gkskunk/wao-platform` repository is a different codebase; integrate intentionally rather than overwrite it. The source is saved locally and packaged without secrets or forensic records. No Manus checkpoint is claimed.

## Setup and next action

Use Node 22 (validated on **22.23.4**) and the lockfile. Install dependencies with `npm ci`. Install Playwright Chromium with `npx playwright install chromium`, or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to an existing Chromium executable. Then run:

```sh
npm run contracts:generate
npm test
npm run build
npm run test:e2e
```

The last command uses the local full-worker fixture configured by Playwright. `npm run preview:audit` starts the same in-memory worker fixture manually at `http://127.0.0.1:8788`; restart resets its seed. `node scripts/seed-preview.mjs --branch <branch>` creates a separate persistent local inspection database; `--reset --yes` affects only that local branch file. No provider calls are needed for these tests. Read `docs/preview-sandbox.md` before any remote operation; do not reuse an old production-pointing Wrangler configuration.

**Recommended next action:** authorize only a new isolated Cloudflare preview and a non-AI binding/schema/route/HTTP smoke pass first, leaving production/shared staging untouched. Resolve remote limits and the explicit parity/governance gaps before requesting a separate production release approval.

## Evidence files

The authoritative prompt is `docs/audit-2026-12-01.txt`; outcomes remain explicit in `TODO.md` and `CHANGELOG.md`. Historical builder reports, `docs/verifier-result.md`, `docs/verifier-postfix-result.md`, `docs/audit-cleanup-result.md`, `docs/dogfood-board.json` and `docs/preview-sandbox.md` are included in source.

Parent terminal evidence is `/tmp/wao-release-local-test.log`, `/tmp/wao-release-local-build.log`, `/tmp/wao-final-extra-regressions.log`, `/tmp/wao-final-browser.log`, `/tmp/wao-axe-recheck.log`, and `.audit/curl-checks-final.txt`. The last curl recheck after the successful application build confirmed all five expected statuses and the synchronized 36-pattern inventory. Curated copies of the final successful test/build/affected-suite and fixture curl evidence are saved under `docs/evidence/` for the handoff. Private affected-row backups and restoration SQL remain outside the source package.
