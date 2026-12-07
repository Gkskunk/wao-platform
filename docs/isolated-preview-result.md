# WAO Platform isolated preview — December 1, 2026

The audit-hardening application is deployed to [the isolated Cloudflare branch preview](https://audit-hardening.wao-preview-audit-hardening.pages.dev). Live AI is intentionally disabled. The existing production application and shared staging configuration were not changed by this deployment. This is a limited non-AI preview handoff, not full audit acceptance or a production release.

## Approved resources and deployed source

Greg approved: **“Approve isolated preview only—no live AI.”** Both requested resource names were confirmed unused before creation. The new Pages project and dedicated D1 database are named `wao-preview-audit-hardening`, in Cloudflare account `04d8079822ee6775e70dbd7272509368`. D1 is `9a559df6-2293-4b84-a1e7-8bf38f03a19c`, region ENAM. Only that database received the six application schema/seed imports: schema, participation, workspaces, network, network-seed, and safety.

The current successful deployment is `be02f06f-0730-4cbb-94f7-dd1f9d21c4af`, environment `preview`, branch `audit-hardening`. Its [immutable deployment URL](https://be02f06f.wao-preview-audit-hardening.pages.dev) corresponds to application commit `957decad2cc6b84df0d7da6ff50e531387cde203`. The branch alias above points to that deployment. The new project's `main` production branch remains undeployed. Later local documentation/evidence commits do not constitute another deployment.

Live control-plane metadata confirms `TEAM_DB` points only to the new D1 and the preview has no AI binding. The protected `wao-platform-team` deployment configuration, canonical deployment, and latest deployment were compared with the pre-provisioning baseline and remained unchanged. Its production deployment remains `8bb443b5-14bd-4296-9562-4e7d6dc5e361`. No production/shared-staging deployment, DNS change, GitHub push, or unrelated Manus DNS-guide publication was made.

## §0–§4 — Implementation and remote checks

[The initial implementation report](audit-implementation-report.md) describes the source changes by audit section: P0 route/loader/state fixes; explicit HTTP routing and normalized errors; canonical discovery and authenticated MCP; human approval handoff; and semantic, accessible browser controls. The [changelog](../CHANGELOG.md) records the proving tests and later corrections.

The first isolated deployment passed **23/23 non-AI remote smoke checks**. These included JSON 404s, actual text/XML/JSON discovery documents, method and receipt-validation errors, a 36-pattern route manifest, and meaningful static/noscript root content. Actual remote sandbox identity creation and idempotent replay succeeded; authenticated identity reading and workspace creation/reading succeeded. The synthetic identity stayed out of root lists, and the scoped workspace returned 404 when requested outside its sandbox. Network MCP initialization, listing of 50 descriptors, and authenticated read-tool dry-run succeeded. Two cleanup descriptors remain explicitly unsupported; descriptor counts are not proof of universal execution parity.

The smoke receipt is [remote-smoke.json](evidence/remote-smoke.json). The test was performed before the subsequent CSS/request-lifetime corrections; it was not silently rerun as a second 23-check suite. The final deployment received a separate seven-GET read-only check, recorded independently in [final-deployment-checks.json](evidence/final-deployment-checks.json).

## §4 and §7 — Browser evidence and maintenance-state limitation

The original remote read-only browser matrix covered 22 routes at 360 and 1280 pixels, plus navigation visibility at 360, 600, 768, and 1280 pixels: **46/48 checks passed**. The two failures were the Network dashboard's maintenance-status badge contrast, one at each route width. Browser POSTs and all other non-read methods were blocked throughout, with **zero unexpected write attempts**. The matrix was not a live AI or lifecycle test. See [remote-browser-initial.json](evidence/remote-browser-initial.json).

The badge's faded text was replaced by full-opacity text and a dashed border. **Two deterministic local Chromium/axe maintenance-state regressions passed**, at 360 and 1280 pixels. Those fixtures deliberately render maintenance and therefore exercise the actual defect. See [local-maintenance-regressions.txt](evidence/local-maintenance-regressions.txt).

An earlier remote recheck appeared to pass axe but actually displayed `sandbox_busy` errors and no badge. That result was rejected as acceptance, retained in [remote-browser-rejected-error-shell.json](evidence/remote-browser-rejected-error-shell.json), and not counted as two valid passes. Read-only D1 inspection found an active lease after the browser run had ended. Early navigation was the suspected interruption, not a proven cross-isolate root cause.

The worker now registers its dispatch promise with `context.waitUntil`, including the safety middleware's final lease release. A permanent actual-worker regression proves the lifetime promise reaches lease release before the caller awaits its response and handles dispatch errors without an unhandled background rejection. The affected worker/config suite passed **13/13**, with zero failures or skips; the rebuild passed. Cloudflare documents a maximum 30-second grace period after a response or disconnect, so this is bounded protection, not durable execution.[1] No lease was force-reset and no synthetic records were deleted.

After the original lease naturally expired, the strict final remote dashboard recheck loaded both widths with **zero alerts, zero serious/critical axe violations, and zero blocked write attempts**. A read-only database query confirmed `lease_until = 0` and the lease released. However, **the strict badge-specific recheck remains incomplete: 0/2 met its maintenance-state coverage requirement**, because neither route rendered maintenance. The telemetry code is time-dependent: one simulated node enters maintenance only during a particular 15-minute interval every seven intervals. The original matrix occurred during maintenance; the later check did not. See [remote-browser-strict-recheck.json](evidence/remote-browser-strict-recheck.json) and [remote-lease-check.json](evidence/remote-lease-check.json).

This report does **not** claim a final single 48/48 remote run, a final 50/50 local run, or a valid remote maintenance-state pass. The deployed CSS fix has deterministic local coverage; remote maintenance-state coverage remains open.

## §5 — Isolation, initialization, retention, and cleanup

The remote test run is `audit-668f8371-f0de-4426-85b1-14d38ae08885`, synthetic human `h_cb2814469750`, and workspace `969d3a1a-e091-4a22-b1a5-7e02c1713e81`. Keys and the original owner secret remain private and are excluded from Git and the source archive. Do not open the existing test namespace from another browser without privately provisioning its original owner secret; a newly generated owner secret correctly fails closed. The public branch link deliberately omits that private run.

D1 read checks found 60 tables, one initialized namespace, six seeded root humans, and zero root workspaces. This proves one real namespace/schema batch completed within this deployment's current D1/worker budgets. It does not establish all-plan budgets, multi-isolate race safety, or uninterrupted long operation guarantees. The read-only schema receipt is [remote-schema-check.json](evidence/remote-schema-check.json).

The synthetic run's expiry metadata is **2026-12-02T18:23:29.127Z**. Expiry cleanup is opportunistic on later requests, not a scheduled deletion guarantee. The preview approval did not authorize a separate reset/cleanup, and the synthetic records were retained. Use [the operations guide](preview-sandbox.md) for owner-secret handling, safe retries, future isolated provisioning, and separately approved cleanup.

Production audit-record cleanup was a separate earlier approval and was completed before this preview scope. Its exact affected-row backup, deletions, and simulated balance/reputation reversals are documented in [the cleanup result](audit-cleanup-result.md). Private forensic backups/restoration SQL are not in the archive.

During this preview work, **zero live AI calls, HCT transfers, or settlements were performed**. Only the approved new D1 was seeded and used for synthetic creation. Browser inspection initiated no write requests. Safety middleware can maintain its own namespace/lease metadata on ordinary reads; “read-only browser” describes the HTTP test actions and does not mean every GET makes zero SQLite changes.

## §6 — Human decisions and remaining acceptance

The five builders, independent verifier, file-ownership integration, repository AGENTS guide, and no-deploy CI are complete locally. The persistent local dogfood board has 12 submitted retrospective audit games, 11 unfiled drafts, six prover/verifier identities, and two pending Wisdom Marketplace judgments. Builders did not execute their work through Arena, and no human settlement or independent real-model judgment is claimed. The outstanding human decisions remain in [the dogfood board](dogfood-board.json).

Full acceptance remains open for live AI generation/chat and provider-backed lifecycle preservation; a literal MCP Inspector identity→agent→task→HITL→vote demonstration with the human gate; real human settlement; universal bidirectional working-action parity; legacy workspace-MCP dry-run coverage; and remote maintenance-state coverage. Whole-run cleanup MCP is intentionally unsupported and has a direct-owner REST/CLI workaround. None of these gaps permits an agent to manufacture human confirmation.

## Source handoff and local validation

The updated source archive contains application source, CLI, schemas, lockfile, proving tests, original audit, reports, and sanitized evidence. It excludes `.audit`, `.wao-preview`, dependencies, build output, environment/owner keys, raw Cloudflare configuration snapshots, and private production cleanup artifacts. It is a local source handoff, not a GitHub synchronization or Manus checkpoint.

Use Node 22.13 or later and the pinned npm lockfile. To run locally: `npm ci`, `npm test`, `npm run build`, then `npm run preview:audit`. The local preview uses in-memory SQLite/FTS5 and deterministic AI fixtures; restarting resets its seed. Remote configuration/provisioning is separate and must remain within the approved resources.

Historical full local validation passed **151/151 tests**, 11 CLI checks, strict TypeScript, and generated-contract drift checks. Five later preview/handoff regressions passed in a 12-test affected-suite run; the request-lifetime addition passed in the subsequent 13-test worker/config run. The local maintenance tests passed separately, 2/2. These are distinct overlapping runs, not one invented aggregate full-suite count. Current build evidence and the affected-suite log are [preview-build.txt](evidence/preview-build.txt) and [worker-preview-regressions.txt](evidence/worker-preview-regressions.txt).

## References

[1]: https://developers.cloudflare.com/workers/runtime-apis/context/ "Cloudflare Workers context and waitUntil limits"
