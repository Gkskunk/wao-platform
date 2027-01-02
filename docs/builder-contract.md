# Builder integration contract

Integration 005: opt-in seven-edition loopback package, local guest selector, evidence comparison and private proposal tests. No changes to four-edition bytes, peer branches, worker, authentication or live actions.

Integration 004: local audit preview, pinned civic package adapter, guest
entry links and tests only. No worker or production route, no peer edits.

Integration 003: guest mission links, guided source steps and private practice
receipts on #68, plus two browser synchronization fixes. No API or auth work.

Onboarding integration 002 stacks on #64. Scope: LivingWorld, practice fixture,
scoped styling and tests only. No worker, identity, route or ledger changes.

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

WAO-LIVING-WORLD-001 reserves the Home body in business.tsx, living-world component/style and associated browser spec on its isolated draft only. No worker, civic, radio, Rust or contract changes.
