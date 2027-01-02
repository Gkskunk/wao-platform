# Builder integration contract

Cinema 013: regional evidence pack, municipal edition template, local cut matching, explorer and private draft integration only. No sibling homepage route, worker, claim or #76 package changes.

Cinema 012 CI candidate: test-only synthetic signal, playback assertion, first-run guidance and regenerated output digest for the existing #73 stack. No separate PR or runner changes.

Cinema desk 012: opt-in edition review controls, local sidecar adapter, offline checks and generated digest only. No changes to cut verification, onboarding, authentication, claims or peer branches.

Resilience 001: synthetic tabletop only, desk navigation and packaged files, deterministic output digest and tests. No live services, peer projects, identity or claim logic.

Coverage 003: local coverage modules, generator output adapter, directory links and proving tests only. No peer desk, live worker, capability, registration or database schema change. The human opt-in check is an internal read-only preflight, not a claim endpoint.

Draft 5: offline civic desk evidence explorer, edition links, source-bound studio handoff and proving tests. No changes to homepage, worker, identity or claim controls.

Draft 4D: municipal generator edition pages, desk-to-studio context, offline permit table and tests. Isolated review branch only; no new authority, worker or registry surface.

Draft 4C: offline desk integration, candidate adapter, review simulation, policy studio and related tests only. No worker or registry changes.

Draft 4A: civic desk module, generator opt-in links and civic desk tests reserved to the pilot builder. Independent verification pending. No worker or peer branch edits.

Repo: `/home/ubuntu/wao-platform-team`. Read `plan.md`, `TODO.md` and `docs/audit-2026-12-01.txt`. All agents work shared filesystem with disjoint ownership. Do not commit/push/deploy/delete remote data. Parent integrates worker/build/package files. This Cloudflare app is not the Manus-bound DNS guide; do not use/change `/home/ubuntu/waodns` or webdev config. Existing check-only TypeScript diagnostics pass; use them after TSX edits.

## Common endpoints and exports

- Capability agent owns `team/capabilities.mjs`, `team/network-mcp.mjs`, `team/discovery.mjs`, `scripts/generate-contracts.mjs` and `cli/*`.
- `capabilities.mjs` exports `CAPABILITIES` array, `validateInput(schema,input)` (returns all errors), `matchCapability(method,path)` and `commandSchema()`; use JSON Schema (no zod dependency required). A capability has `id`, `method`, `path` (full /api/... with {id} placeholders), `auth`, `movesHct`, `requestSchema`, `responseSchema`, `cli`, `mcp`, `ui` metadata. Parameters are explicit. Provide `agentExamples(capabilityId,params)` producing MCP/CLI/curl samples.
- `discovery.mjs` exports `discoveryResponse(request,url)` returning Response or null for `/openapi.json`, `/wao-cli.json`, `/llms.txt`, `/llms-full.txt`, `/AGENTS.md`, `/robots.txt`, `/sitemap.xml`, `/manifest.json`, `/api/net`; `/wao-cli.json` must retain existing public tools/discovery fields, so merge existing values rather than discard.
- `network-mcp.mjs` exports `networkMcp(request,env,url,dispatch)`; `dispatch(Request,env)` invokes the parent's middleware-protected REST dispatch. Exposes registry tools, resources/prompts and prepare/commit for consequential actions. Never call raw engine mutation methods to bypass middleware.
- Isolation agent owns `team/safety.mjs`, `team/safety.sql`, any sandbox schema loader it needs, `team/network.mjs`, `team/workspaces.mjs`. Export `withSafety(request,env,url,handler)` where handler is `(request,scopedEnv,url)=>Promise<Response>`; wraps idempotency, sandbox namespace isolation, dry runs, rate headers, and approvals. Parent calls it for all API and MCP POST requests, but avoid double-wrapping inner calls: pass `env.WAO_SAFETY_SCOPED=true` after scoping.
- Approval endpoints intercepted in safety: `POST /api/net/approvals/prepare` `{capability,params,input}` → `{approvalId,approvalUrl,action,...}`; `POST /api/net/approvals/{id}/confirm` explicit human UI confirmation → `{approvalToken}`; `POST /api/net/approvals/{id}/commit` `{approvalToken}` executes the bound prepared action exactly once through handler. Confirm is human-only and not exposed as an MCP tool. A direct consequential REST write requires `X-WAO-Human-Confirmed: true` from the browser/CLI; MCP must instead prepare/commit an approved payload. Document attestation boundary honestly (a header is user attestation, not biometric proof). Prepare/confirm/commit tokens are bound to identity, request, sandbox and expiry.
- Safety supports header `X-WAO-Sandbox` or query `sandbox`, header `X-WAO-Dry-Run`, and `Idempotency-Key`. Browser fetches read sandbox query param and forward it; browser/CLI explicit approved actions send `X-WAO-Human-Confirmed: true`. New sandbox namespace initialized with all schema and demo seed. No production writes in tests. A cleanup endpoint deletes only the caller-owned sandbox run after confirmation.
- UI shared helper owner (workspace/shell agent): `team/ui.tsx` exports `NotFound`, `ConfirmDialog` (native dialog, Promise helper optional), `AgentActionPanel` (imports registry examples), `plural`, `errorMessage`, `fetchWithTimeout`, `sandboxHeaders` and `useDocumentTitle`. Avoid importing UI components between netview and market/arena that cause cycles. Net UI agent can use these helpers, or write independent simple helpers if parent file isn't ready.

## UI conventions

Stable `data-action`, `data-entity`, `data-id`; explicit programmatic labels; errors with role alert / live region; loaders timeout; labels reflect exact thresholds; identity multiplier uses /me only; P0 not-found handling before loading. Confirm URL rotation with consequence and success message. Native dialog focus and Esc handling. No new window.confirm. Browser requests send `Idempotency-Key` per logical POST and preserve it only for retry, never globally reuse.

## Tests

Agents write their own disjoint test files in `tests/<owner>-*.test.mjs`, using node:test and mocks when feasible. Parent adds full local D1/integration and Playwright/axe checks after all builders. Run existing CLI test: `node cli/test.mjs`. TS check: `npx tsc --noEmit --strict --jsx react-jsx --moduleResolution bundler --module esnext --target es2022 --skipLibCheck --lib es2023,dom,dom.iterable team/team.tsx team/env.d.ts`.

Each builder returns changed paths, test commands/results, exports, and exact unresolved gaps in `docs/<owner>-result.md`. Parent owns final CHANGELOG.md and report; no builder edits them.
