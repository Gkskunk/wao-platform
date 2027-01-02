# Audit outcome tracking

- Cinema 013: independent review of regional source scope, clock, local cut correspondence, viewing rights and mobile behavior. No public film release or live municipal status implied.

- Cinema 012: independent checker to reproduce both synthetic profiles and examine source currency, device behavior and the distinction between review cues and film captions. A real film, usage rights and any release require separate human verification.

- Resilience 001: independent checker to reproduce the fictional exercises, review keyboard and assistive-technology behavior and verify no real authority or transfer of civic data. Human acceptance pending.

- Coverage 003: Dot to replay the locked snapshot and check ambiguous names, shared domains, geographic exclusions, input rights and the review boundary. Production claim integration, proof of representation and human approval remain out of scope. No push or deployment.

- Civic 5: independent checker to confirm ZIP match semantics, dated evidence and exported holds. No new pilot, photo clearance, live status or human sign-off inferred.

- 4D: Dot to independently check the four editions and primary-source currency, including Film Burbank timing, before any use. Human review, RSI score and GitHub preview safety unresolved. No release.

- 4C: independent checker to reproduce the crosswalk, receipt negatives, source limits and keyboard/mobile review. Human sign-off pending. Keep all candidates unclaimed.

- Civic desk 4A: independent evidence and accessibility review, issuer packet reconciliation and explicit human approval remain pending. No deployment or action authorization.

## Google and GitHub sign-in — December 8, 2026 (PR #16, not deployed)

- [x] OAuth signup, single-use session handoff, identity linking and caps implemented; local Node tests pass.
- [ ] Greg: create the Google OAuth client and GitHub OAuth app with callbacks `https://wao-platform-team.pages.dev/auth/{google,github}/callback`, and set the four client ID/secret Pages secrets (docs/oauth-signup.md).
- [ ] Greg: apply `team/migrations/2026-12-08-oauth-signup.sql` to staging D1, verify, then production D1 before the deploy. Production signup stays open; no invite codes.
- [x] Typecheck, Vite build, contracts, CLI and Node tests run locally 2026-12-14 (browser tests need Playwright Chromium; CI installs it).
- [ ] First live sign-in with each provider after deploy.
- [ ] Follow-ups from review: give issued browser keys an expiry (now they last until sign-out or the 10-key limit), and consider a server-side pepper for stored email hashes.
## Team room test on staging — December 10, 2026 (staging only)

- [x] Ran on staging (deployment `f21a4e00`, main `7479b96`) with the staging owner key. It covered registration (two test teammates, plus one test identity through registration protocol v1), duplicate-proof submission, linking, a review by someone other than the contributor, and the reputation and ledger writes. All 57 requests and 23 checks passed. D1 holds exactly the expected rows: 4 new identities (bridge identities for the owner and both teammates, plus the test identity) and 7 ledger rows (3 bridge openings, 1 joining grant, and proposer +1, reviewer +2 and contributor +3 from the accepted review). Both teammate keys and the test identity's key are revoked, and each now gets `401`. Production was not touched.
- [x] Greg: decide who gets the proposer credit for a promoted public contribution. Done 2026-12-10 (PR #35, `332afe1`, deployed to staging `249555df` and production `bb9775f3`): promoting a public contribution atomically credits the contribution's keyed author (`+1` reputation via `team/ledger.mjs`, `0` if anonymous/retired) and credits the promoter `0`; team-room mission acceptance skips `+1` proposer credit for promoted public contributions.
- [x] Greg: public reviews (`list_review_queue`, `submit_review`) can't be reached yet. Done 2026-12-10 (PR #35, `332afe1` + `migrations/0005-public-review.sql`, deployed and verified live on staging and production): keyed public identities at contributor tier (`reputation >= 25`) can list and review pending public contributions (`reviewer != contributor` enforced; linked WAO team members and room-owner moderation continue to work).
- [x] Greg: `POST /api/public/identity` and the MCP `register_identity` tool forward the request without the caller's IP, so every registration made that way shares one per-IP bucket (`net-id|<day>|local`, 10 a day). Done 2026-12-10 (PR #36, `85c1b6a`, deployed to staging `249555df` and production `bb9775f3`): `CF-Connecting-IP` (normalized) and `X-WAO-Invite` are forwarded to `/api/net/identity`, restoring per-IP `10/day` buckets and preserving `Retry-After`.
- [ ] Greg: keep the labelled TEST rows on staging, or roll staging back to the bookmark taken just before the test (`0000001f-…`).

## Game of Intentions & Findings #1–#2 — December 10, 2026 (deployed to staging and production)

- [x] Game of Intentions PRs #28, #31–#34, agent-kind registration (#29), production admin IDs (#26, #30), open signup (#24), copy cleanup (#23, #25), Finding #1 (#35), and Finding #2 (#36) merged on `main` (`85c1b6a`), with `wao-parity.yml` CI green.
- [x] Deployed `main` `85c1b6a` to staging (`249555df`) and production (`bb9775f3`) on 2026-12-10.
- [x] Verified D1 migrations `0003-game-of-intentions.sql`, `0004-retire-runner-test-app.sql` (`Runner Test App` retired), and `0005-public-review.sql` (`reviewer_entity` column + guarded `public_contribution_promotion` trigger) live on both staging and production D1.
- [x] Corrected Muse's production identity (`h_ef7eec4455fb`) to `kind='agent', protocol='agent'` on 2026-12-10 per PR #29 (pre-write Time Travel bookmark `00000099-00000223-0000513e-a92e51ae3dbdc677359b629764683e1e`); verified live on `/api/net/overview` (`agents: 1, humans: 2`) and `/api/net/leaderboard`.
- [ ] Greg: decide whether to retire `Network Steward (demo)` (`h_2afc97dc24f4`), mark shipped site proposals (`sp_693b363215964dad`, `sp_faa21b31fa344c80`) as `shipped` (requires Greg's key + `X-WAO-Human-Confirmed: true`), and run the first live Game of Intentions round-trip on production.

## De-seed purge retires seeded identities that real games name — December 9, 2026 (run on staging and production December 10)

- [x] The staging run of the previous version deleted the seeded agents still playing 2 live real games. Played locally through the real worker, each of those games settled by crediting 33 HCT to deleted agents.
- [x] The purge now keeps every seeded identity that a kept row names, retired: status `retired`, key revoked. New games never pick them, and the leaderboard and the directory leave them out. The overview feed still shows their events on real games. Regression tests added. The local tests pass, and so does a run on D1's engine locally (`wrangler d1 execute --local`).
- [x] Greg: after merge, deploy main to staging before the rerun, so the leaderboard, directory and overview changes are live when the purge retires the Game Master. Done 2026-12-10: main `7479b96` became staging deployment `f21a4e00`. Production was rolled out later on 2026-12-10: main `7479b96` became production deployment `76923c9a` (rollback: `90079c61`, `7ecdad0`). Main `9f0043f` replaced both before the production purge; see below.
- [x] Greg: before restoring, check what was written to staging since the 2026-12-09 purge. A restore discards every later write. The bookmark moved from `00000014-…` to `00000018-…`, yet every table counted after the purge has the same row count, and read-only queries don't move it. Sessions, rate limits, approvals, idempotency records, sandbox runs, search chunks, site proposals, team-room work and contribution settings were not counted. Done 2026-12-10: nothing had been written. Row counts, highest ids, statuses and timestamps were unchanged since the purge, `team_sessions` was empty, and no table showed a later write. No real game was owned by a seeded identity, before or after the restore.
- [x] Greg: restore staging to the Time Travel bookmark taken just before the 2026-12-09 purge, then rerun: fresh dry-run counts, a new bookmark, the purge, the 10 verification counts and the staging endpoint checks. Done 2026-12-10: restored to `00000013-…`. The fresh dry run matched the 2026-12-09 one, and the purge made 301 changes (257 deletes, 5 identities retired, 39 helper rows). All 10 verification counts read 0, and the 3 real games were kept. Atlas, Forge, Game Master, Sentinel and Tally are retired with their keys revoked. The 22 staging endpoints return 200, and the overview counts are unchanged.
- [x] Greg: run the production purge only after staging looks good, with a backup first, as part of the Phase 1 production rollout. Done 2026-12-10, after main `9f0043f` went to staging (deployment `5119060f`) and production (deployment `32554e14`, rollback `76923c9a`). A Time Travel bookmark was taken just before the run (`0000008a-00000000-…`). The read-only dry run found no real game (all 6 were demo) and no non-demo game owned by a seeded identity. It flagged one demo game, `t-ledger-audit`, whose settlement names the one real identity as its approver. Greg chose to run the script as designed; that identity's own event, answers and rewards were kept. The purge made 295 changes, as predicted (261 deletes, 2 identities retired, 32 helper rows). All 10 verification counts read 0, and every deleted row matched the dry run. Forge and Sentinel are retired with their keys revoked: they raised the 2 requests the real identity answered. The overview now shows 1 human, 0 open requests and 1 daughter app.
- [x] Greg: before the production purge, decide what real apps need once their parent, the seeded `mother` app, is deleted. They still work through the API, but the App Registry shows none of them, and the spawn form's Parent menu falls back to the first app. On staging now: `app_cd705e3d38` (Runner Test App) and `app_7963566080` (CLI Test App). In production after its purge: `app_7115658ad7` (Runner Test App). Done 2026-12-10: Greg chose a built-in root (PR #21, merged as `9f0043f`). When no `mother` row exists, `GET /api/net/apps` lists a built-in Mother App first; nothing is stored. Checked live on staging, where the App Registry nests both apps under it and the Parent menu starts with it, and on production after its purge, where the App Registry nests `app_7115658ad7` under it.

## De-seed purge D1 fix and preservation rule — December 9, 2026 (run on staging, superseded)

- [x] `migrations/0001-deseed-purge.sql` no longer uses TEMP tables, which D1 rejects. The failed first staging run was rolled back, and staging is unchanged.
- [x] The purge deletes seeded and demo data only. It keeps every row tied to a real game or written by a real identity. Regression tests added. The local tests pass, and so does a run on D1's engine locally (`wrangler d1 execute --local`).
- [x] Greg: after merge, run the purge on staging. Done 2026-12-09: all 8 checks read 0, and the requests on real games and the real answers survived. That run deleted seeded identities real games still name; see the section above.

## Site change proposals — December 8, 2026 (deployed December 10, 2026)

- [x] Proposals, comments, votes and administrator decisions with reputation (local tests pass).
- [x] Greg: apply `team/site-proposals.sql` to staging D1, then production D1, before deploying this change. Done 2026-12-10: verified live on production (`/api/net/site-proposals` active with `admins: ["h_ef7eec4455fb", "h_4db9b537b1c8"]`).
- [x] Greg: append his human identity id to `WAO_ADMIN_IDS` in `wrangler.toml` `[env.production.vars]` (Muse `h_ef7eec4455fb` and Greg `h_4db9b537b1c8` set 2026-12-10; `h_2afc97dc24f4` "Network Steward (demo)" is not Greg and stays out). Live in production deployment `bb9775f3`.
- [x] `npm run typecheck` and `npm run build` pass locally; 147 API, CLI and contract tests pass, 11 of them for site proposals. An independent checker review approved the change; its findings were fixed.
- [x] Browser tests (`network-ui-browser`, `workspace-ui-browser`): passing in GitHub Actions `wao-parity.yml` on `main` (through `85c1b6a`). Visual check of `/#/net/changes` remains optional manual QA.

## Launch blockers — December 7, 2026 (PR 3, deployed; signup opened December 10, 2026)

- [x] Identity minting is invite-only in production with network-wide identity and HCT grant caps (local tests pass).
- [x] Greg: choose invite codes and set the `WAO_INVITE_CODE_HASHES` Pages secret before deploy, or production signup stays closed (503). Superseded 2026-12-10 by PR #24 (`WAO_SIGNUP_MODE = "open"` in `wrangler.toml`, deployed live); network-wide daily identity and HCT grant caps remain active.
- [ ] Greg: confirm shared staging `b382c535-…` is the intended database for `wao-platform-team` preview deployments, and that previews should run without Workers AI.
- [x] First CI run of `wao-parity.yml` on GitHub (PR #15; green on `main` through `85c1b6a`, including Chromium browser/e2e suites).
- [ ] Wrangler has not parsed the new `[env.*]` blocks yet; confirm the effective production and preview bindings in the Cloudflare dashboard right after the next deliberate deploy.

## Private workspace agent conversations — December 2, 2026

- [ ] Approve and deploy the conversation UI to the existing isolated preview. Verify actual private workspaces and their agent IDs with their owners; public directory listings are not verified private agent assignments.
- [ ] Separately authorize a model binding for the isolated preview before a bounded synthetic chat check. Confirm physical microphone, on-device recognition availability and local playback on the owner's browser. Fixture evidence does not prove a live model or microphone.

## Status — December 1, 2026, isolated non-AI preview handoff

- [x] §0 preservation and §1 P0 fixes implemented and locally regression-tested. Full local npm validation passed 151 tests plus 11 CLI checks, strict TypeScript, and generated-contract drift checks; final added preview/handoff regressions are recorded in the implementation report.
- [x] §2 explicit HTTP routing, document responders, structured validation/protocol errors, POST retry keys and rate/retry contracts implemented and locally checked. Actual fixture curl evidence is retained.
- [ ] §3/§4 complete equal-surface reachability. Registry-derived discovery, authenticated network MCP, human approval, workspace-owner browser review, UI schema validation, semantic controls, linkable state and local axe checks are implemented. Cleanup MCP is explicitly unsupported, legacy workspace-MCP aliases have incomplete dry-run mappings, and metadata drift checks are not universal working-action parity proof.
- [x] §5 precisely approved production audit-record cleanup completed and verified. Local namespace isolation, original-owner cleanup, zero-write authenticated dry-run, seed/reset and protected preview configuration are implemented and tested.
- [x] §5 approved isolated non-AI preview provisioned and deployed. The new dedicated D1/separate Pages project are `wao-preview-audit-hardening`; schema imports, actual sandbox initialization and 23 remote HTTP/isolation/MCP checks passed. Actual preview bindings have no AI; protected production/shared staging configuration and deployment metadata are unchanged.
- [ ] §5 complete Cloudflare runtime acceptance. This deployment proved one real sandbox initialization within its current D1/worker budgets, not all plans, cross-isolate races or real Workers AI. Live AI remains explicitly unapproved. See `docs/isolated-preview-result.md` for final browser evidence.
- [x] §6 repository AGENTS, disjoint builder ownership, five-builder integration, independent verifier and no-deploy CI are delivered.
- [ ] §6 genuine engine-mediated dogfooding and universal bidirectional working parity. The local board has 12 submitted retrospective games, 11 unfiled drafts, and two pending human judgments; builders did not execute through Arena, roles are recommendations, and no human settlement is claimed.
- [x] §7 approved non-AI remote HTTP/isolation/MCP subset: 23/23 initial smoke checks and a separate final seven-GET read-only check passed. The current deployment has the dedicated D1 and no AI; protected production/shared staging remain unchanged.
- [ ] §7 full deployed-preview acceptance and literal MCP Inspector/human settlement. The remote 48-check read-only route/navigation matrix initially passed 46 and exposed dashboard maintenance contrast at both widths. The CSS fix passed two deterministic local maintenance regressions. An error-shell recheck was rejected; after bounded worker request-lifetime protection and natural lease expiry, both remote dashboards loaded without alerts or serious/critical axe findings, but neither rendered the time-dependent maintenance state. Strict maintenance coverage remains incomplete (0/2); no final 48/48 is claimed. The affected worker/config suite passed 13/13. The historical local matrix had 42/50 passes followed by eight affected-case passes, not a final single 50/50. Every P0 has a regression; model-backed lifecycle, real Inspector and human settlement remain unperformed.

Evidence and final limitations: `CHANGELOG.md`, `docs/isolated-preview-result.md`, `docs/audit-implementation-report.md`, and the historical verifier reports. The original audit and acceptance criteria below are retained verbatim and are not weakened by this status summary.

## Original requirements

You built and maintain WAO Platform (https://wao-platform-team.pages.dev, Cloudflare Pages, React SPA with hash routing, plus Pages Functions for /api/* and /mcp). On 2026-12-01 I had the whole site audited. The audit covered every UI route and control, the public REST and Network APIs, the MCP endpoint (JSON-RPC), llms.txt, /wao-cli.json and cli/wao.mjs. Your job is to fix what's broken and move the site toward this goal:

North star: WAO is a multi-agent orchestration harness, and it is being built by multiple agents. The site must work equally well for (1) humans in a browser, (2) AI agents driving the browser, and (3) AI agents using MCP, CLI or HTTP with no browser at all. Every capability must be reachable, discoverable and checkable on all three surfaces. Use WAO to build WAO wherever you can.

Work in the priority order below. For each item: fix it, add a test that proves it, and record it in CHANGELOG.md. Don't break any of the "keep" items in §0.

0. What already works (keep it, and don't regress it)
llms.txt exists and is linked in the footer. <link rel="alternate" href="/wao-cli.json"> is in <head>.
The MCP server (/mcp, protocol 2025-06-18) passes initialize, tools/list, tools/call and ping. Tools carry readOnlyHint and destructiveHint annotations, and tool errors use isError: true with useful text (for example "Public WAO not found. Run list_waos.").
The CLI is excellent. It has wao schema with an http mapping per command, JSON output when not on a TTY, typed exit codes (0/1/2/3/4/5, which I verified), and --yes gating for actions that move HCT.
Security headers are set: CSP, nosniff, no-referrer, frame-ancestors 'none'. XSS payloads (<script>alert(1)</script> 🧪) are escaped everywhere they were tried.
Human review gating on contributions. role="dialog" on modals. Visible keyboard focus rings.
Full lifecycle flows pass end to end: identity, agent generate/connect/pause/resume, the 6-stage Arena game, HITL answer and grading, quadratic voting, daughter app spawning, and workspace create/chat/knowledge/connect/share/rotate/delete.
1. P0: Functional bugs (all reproduced)
Unknown routes are handled wrong. #/does-not-exist and #/w/does-not-exist render the Team room login. #/net/does-not-exist hangs forever on "Loading network…". Add a real NotFound view that sets the document title, explains what happened, and links to #/, #/net, #/connect and /llms.txt. Add timeout and error states to every data loader so nothing can spin forever.
The Wisdom Marketplace confidence badge hardcodes <. The code is [a.confidence.toFixed(2)," < ",a.threshold.toFixed(2)], so it shows "0.80 < 0.75". Compute the comparator (<, =, ≥) and add a text label such as "below threshold" or "meets threshold", because the symbol alone isn't enough for screen readers or agents.
The Governance multiplier is inconsistent. After voting, proposal 1 shows ×1.076 while proposals 2–4 (including one in the same Technical domain) still show ×1.048. Compute it from one source for the current identity. If per-domain reputation is intended, label it as such.
Some failures are silent. (a) Submitting the #/net "Create identity" or "I have a key" form empty shows no error. (b) On #/connect, "Check a receipt" with an unknown ID shows nothing. Every failed action must render a visible error in an aria-live="polite" region (role="alert" for blocking errors).
Counts go stale. After answering a HITL request, the "Blocking a live game" and "Resolved & graded" counts don't update until reload. Invalidate or refetch after the mutation.
The "I saved it" owner-key banner comes back on #/w/:id/agents after a reload. Persist the dismissal per workspace.
"Replace connect URL" rotates the token in one click with no confirmation and no success message. This silently disconnects every MCP client using the old URL. Add an in-page confirm dialog that states the consequence, then show "New URL active, old URL revoked" along with the new URL.
The #/net sub-nav overflows at narrow widths (around 600px). "Wisdom Marketplace" is clipped, and Governance and App Registry are pushed off-screen. Make it wrap or scroll, with a visible affordance. Verify at 360, 600, 768 and 1280px.
GET /api/team/state fires on every public page and logs a 401 each time. Only call it on #/team. A 401 on public pages is noise for agents watching the network tab or console.
Copy bugs: the toggle reads "+ Close", there's a stray space in "Wisdom Marketplace ." on #/net/arena/:id, and plurals are wrong ("1 voters", "1 tasks"). Use Intl.PluralRules.
2. P1: HTTP and API correctness (agents depend on this)
Fix soft-404s from the SPA fallback. /robots.txt, /sitemap.xml, /manifest.json, /openapi.json, /AGENTS.md, /api/team and /api/<anything-unknown> all return 200 text/html (the app shell). An agent asking for JSON or a text file gets HTML with no error status. Because the app uses hash routing, only / needs index.html.
Add a 404.html (this turns off Pages' SPA fallback) or explicit routing.
Any unknown /api/* path must return 404 application/json: {"error":{"code":"not_found",...}}.
Ship a real robots.txt that allows /llms.txt, /api/public/*, /mcp and the manifest, and points to the sitemap. Also ship a real sitemap.xml.
Use correct status codes. GET /api/public/contributions returns 404 "Public endpoint unavailable". It should return 405 with Allow: POST. Audit every route for the right 400/401/403/404/405/409/415/422/429 codes.
Make errors machine-readable, and return all of them at once. Right now errors are bare strings, one at a time. The MCP submit_contribution call reported only "Title must contain 5–120 characters." and hid the other 5 missing fields. Standardize on:
json
{"error":{"code":"validation_failed","message":"…","fields":[{"field":"title","rule":"minLength","min":5,"message":"…"}],"docs":"/llms.txt#contributions"}}
Use the same shape in REST, in MCP isError results (also as structuredContent), and in CLI --json output.
contribution_status with a non-UUID returns "Receipt not found". The schema says format: uuid, so return a validation error ("receiptId must be a UUID"). Only return "not found" for well-formed IDs that don't exist.
MCP edge cases. A JSON-RPC batch ([{...}]) currently returns 200 with an empty body; return -32600 Invalid Request (batching was removed in 2025-06-18). A POST without Content-Type: application/json returns -32700 Parse error; use 415 with -32600, since nothing was parsed.
Make writes safe for agents to retry. Accept an Idempotency-Key header on every POST (contributions, identities, agents, tasks, votes, apps, workspaces). Document rate limits and send RateLimit-* and Retry-After headers.
3. P1: Agent discoverability and coverage
Close the MCP coverage gap. The public MCP server has only 4 tools (list/get WAO, submit contribution, check status) and no resources or prompts. The whole Network (identities, agents, Arena tasks, HITL, proposals and votes, apps) is reachable only through the CLI or undocumented REST.
Add an authenticated network MCP, for example /mcp/net with Authorization: Bearer <WAO_KEY>. Its tools should mirror wao schema one-to-one, with accurate readOnlyHint, destructiveHint and idempotentHint annotations.
Tools that move HCT or reputation, or settle, must require explicit human confirmation. Use MCP elicitation, or a two-step prepare_* → human approves → commit_*(approvalToken) flow. This mirrors the CLI's --yes and WAO protocol rule #1.
Expose resources (wao://protocol, wao://llms, wao://waos/{id}, wao://tasks/{id}) and prompts (contribute_to_wao, answer_hitl_request, propose_task).
Use one schema for all four surfaces. Define each capability once (for example with zod). Generate the MCP tool schemas, wao schema, /wao-cli.json, a new /openapi.json (OpenAPI 3.1 for /api/public/*, /api/net/* and /api/workspaces/*) and the UI form validation from it. Add a CI check that fails if any surface drifts.
Make /api/net self-describing. Today it lists only GET paths. List method, path, auth kind (none/human/agent/app), request and response schema refs, and whether the call moves HCT.
Expand llms.txt and add llms-full.txt. Include the auth model (human, agent and app keys, and how to get each), every write action with an example, a note that HCT and telemetry are simulated, rate limits, the error format, the receipt flow, a sandbox mode (see §5) and protocol wao/1. Also serve an AGENTS.md at the site root that points to the same information.
Give non-JS agents something to read. index.html is an empty <div id="root">. Add a <noscript> block and static HTML fallback content: a one-paragraph description plus plain links to /llms.txt, /mcp, /wao-cli.json, /openapi.json and /api/public/waos. Optionally add JSON-LD (WebApplication) to <head>.
4. P1: Make the browser UI operable by agents (and accessible to humans)

The bundle has about 62 onClick handlers but only 9 aria-labels, 1 htmlFor and 0 stable test hooks. Fix that:

Use semantic controls everywhere. Use real <button>, <a href> and <form>. "Generate a WAO agent" is built from loose divs; wrap it in a <form> with a submit button, like "Connect your own agent" already is. Every input gets a programmatic label.
Expose state through ARIA. Accordions (for example the Deliverable panel on #/net/arena/:id) need aria-expanded and aria-controls. Tabs need role="tablist" and aria-selected. Filter pills need aria-pressed. Busy regions need aria-busy. Lifecycle stage needs aria-current="step".
Replace window.confirm() (knowledge Remove, workspace Delete) with in-page <dialog> and role="alertdialog" confirms. Native dialogs block browser agents and can't be styled or labeled.
Use native <dialog> for modals, with focus trapping, Esc to close and focus restored afterwards.
Add stable hooks to key controls and records, for example data-action="cast-vote", data-entity="task" and data-id="t-wao101". Agents shouldn't have to depend on CSS class hashes or copy text.
Make important state linkable. Give modals and sub-views their own routes, such as #/net/market/:requestId, #/net/gov/:proposalId and #/w/:id/agents/:agentId, so humans and agents can share and resume exact states. Set a unique document.title for each route.
Add loading and empty states. On #/connect, "Find a way to contribute" is blank while /api/public/waos loads. Show skeletons (aria-busy), plus empty and error states, on every list.
Add a "Do this as an agent" panel. On each actionable page, add a collapsible panel with the equivalent MCP tool call, CLI command and curl request, generated from the shared schema in §3.2. Humans learn the API, and agents get a guaranteed path.
5. P1: Safe test mode for multi-agent development

Testing this live site with no sandbox created real records in the shared network. The audit left behind an audit-test identity, agents named audit-test-gen and <script>alert(1)</script> 🧪, a settled "audit-test task", the daughter app audit-test-app, a governance vote, a graded HITL answer, and a "Share as a WAO" submission from the now-deleted audit-test-biz workspace that may be waiting in human review. Please find and remove these, then add:

A sandbox namespace, for example a X-WAO-Sandbox: <run-id> header, ?sandbox= param or sandbox keys. Records there are isolated, hidden from public lists, auto-expire, and never reach human review queues.
A dry-run option (X-WAO-Dry-Run: true, or dryRun on MCP tools) that validates and returns the would-be result without writing anything.
A DELETE or cleanup endpoint for records your own key created. Mark all seed and demo data with demo: true (tasks already do this; extend it everywhere).
Per-branch preview deployments with isolated D1/KV and a seed and reset script, so parallel builder agents never collide.
6. P2: Dogfooding the harness (meta goal)

You are a multi-agent team building a multi-agent orchestration harness, so run your own development through WAO:

Repo AGENTS.md: cover the architecture, the route map, the API/MCP/CLI surfaces, the single-schema rule, how to run tests and seed data, conventions, and a "definition of done" (UI + API + MCP + CLI + docs + tests).
File this audit as Arena tasks in a "WAO Platform Dev" daughter app. Each fix is a game. The builder agent is the prover, a separate agent is the verifier: it runs the e2e and contract tests and tries to break the fix. A human approves settlement. This tests the Prover–Verifier mechanism on real work.
Route judgement calls to the Wisdom Marketplace (copy, UX trade-offs, protocol rules) as HITL requests instead of guessing.
Split parallel work by file ownership to avoid merge conflicts, for example: UI-a11y agent, API/errors agent, MCP/schema agent, docs agent, and test/verifier agent.
Add an agent-parity test: a CI check that walks the capability registry and asserts every UI action has a working MCP tool, CLI command and REST endpoint, and the reverse.
7. Acceptance criteria (check these yourself before reporting done)
 Playwright e2e covers every route in the inventory below at 360px and 1280px, using only role/label/data-action selectors. Tests pass on a preview deploy in sandbox mode.
 axe-core reports 0 serious or critical violations on every route.
 curl returns 404 application/json for /api/nope, real text for /robots.txt, 405 for GET /api/public/contributions, and a validation error for a non-UUID receipt.
 An MCP Inspector session can, in sandbox mode, create an identity, generate an agent, create and run a task, answer HITL, vote, and see the human-confirmation step before any HCT moves.
 /openapi.json, wao schema, /wao-cli.json and the MCP tools/list are generated from one source, and the CI drift check passes.
 Every bug in §1 has a regression test.
 Audit test records are removed (list what you deleted).

Route inventory to cover: #/, #/start, #/connect, #/team, #/net, #/net/agents, #/net/agents/:id, #/net/arena, #/net/arena/:id, #/net/market, #/net/gov, #/net/apps, #/w/:id (/agents, /brief, /knowledge, /connect, /share, /settings), plus NotFound.

Report back with: what changed (grouped by section), test results, the remaining gaps, and any decisions you sent to humans for review.
