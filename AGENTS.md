# Building WAO Platform

WAO means **Wise Autonomous Organization**: people govern purpose, permissions, and consequential decisions; a coordinated human-guided AI swarm researches, drafts, and executes within those limits. Simulated HCT and reputation are not money or claims on real-world assets.

## Architecture and files

This repository contains the existing Cloudflare Pages advanced-mode application. `team/team.tsx` is the React hash-route shell. `team/business.tsx` owns business workspace onboarding and views. Network views are in `netview.tsx`, `arena.tsx`, and `market.tsx`; reusable accessible behaviors are in `ui.tsx` and the network client is in `net-api.ts`. Vite produces `dist/team`. The esbuild-bundled `team/worker.mjs` serves explicit HTTP routes and static assets. `network.mjs`, `workspaces.mjs`, and `participation.mjs` are the network, private workspace, and public contribution engines. D1 uses SQLite and FTS5; production AI uses Cloudflare Workers AI.

`capabilities.mjs` is the canonical JSON Schema capability registry. `discovery.mjs` derives OpenAPI 3.1, the CLI manifest, API descriptor, and agent guides. `network-mcp.mjs` translates authenticated MCP tools into middleware-protected REST requests; public and workspace transports use `mcp.mjs`. `safety.mjs` and `sandbox-db.mjs` implement sandbox ownership, leases, expiry, dry runs, idempotency, rate headers, and approval tokens. Do not bypass this middleware when adding a tool.

## Page routes

The page inventory is served at `/manus-routes.json`. The app uses `/#/`, `/#/start`, `/#/connect`, `/#/team`, `/#/net`, and `/#/net/{agents,arena,market,gov,apps}`. Network record views append `/:id`. Human approvals are at `/#/net/approvals/:id`. Private workspaces use `/#/w/:id` with `agents`, `agents/:agentId`, `brief`, `knowledge`, `connect`, `share`, and `settings` views. Unknown routes must render NotFound, not Team login or an infinite spinner. Only Team room requests `/api/team/state`.

## API, MCP, and CLI

Read `/llms.txt`, `/llms-full.txt`, `/wao-cli.json`, `/openapi.json`, and `/api/net`. Public REST lives under `/api/public/*`; human/agent/app REST under `/api/net/*`; owner workspace REST under `/api/workspaces/*`. Public MCP is `/mcp`. Authenticated registry MCP is `/mcp/net` with `Authorization: Bearer <WAO_KEY>`; workspace owners also send `X-WAO-Workspace: <UUID>`. A workspace's revocable capability URL is `/mcp/w/:id/:token`.

The downloadable, zero-runtime-dependency CLI is `cli/wao.mjs`, served at `/cli/wao.mjs`. `wao schema` is JSON and each remote command declares an HTTP mapping. Keep JSON output when piped, exit codes 0/1/2/3/4/5, and `--yes` gates. Never commit keys or sandbox owner secrets.

## Single-schema rule

Add or change the registry first. Generate tool input schemas, CLI mappings, manifests, OpenAPI, and UI examples with `npm run contracts:generate`. Use the shared validator for form and request input, not divergent constants. `npm run contracts:check` fails when generated CLI/contracts drift. Keep path/query parameters, allowed identity kinds, response shapes, and confirmation metadata accurate. A human-only approval confirmation is intentionally NOT an MCP tool; do not interpret that exception as a coverage defect or add an agent confirmation tool.

## Safe development and tests

Use Node 22.13+ for the local test adapter and the pinned npm toolchain. Run:

```sh
npm ci
npm run contracts:generate
npm test
npm run build
npm run test:e2e
```

`npm run preview:audit` starts an in-memory D1-compatible SQLite/FTS5 server with deterministic AI fixtures. Its database and model calls are test-only; it never connects to production. Restarting resets seed data. `tests/helpers/d1.mjs` loads the version-controlled SQL schemas and seed. `tests/worker-integration.test.mjs` verifies actual worker dispatch, isolation, errors, idempotency, dry runs, and approval/lifecycle behavior. Browser tests use Playwright and axe; install a Chromium binary with `npx playwright install --with-deps chromium` or set `CHROMIUM_PATH`.

For remote preview testing, use a new high-entropy `X-WAO-Sandbox` run ID and a stable `X-WAO-Sandbox-Owner` secret across anonymous creation and subsequent authenticated calls. UI and CLI persist a separate owner secret per sandbox. Use a unique idempotency key per logical POST, preserve it only for retry, and never change a key to work around an uncertain request. See `docs/preview-sandbox.md` for seed/reset and branch-resource boundaries. Never run legacy `run_seed_games.mjs` against production for regression testing.

Dry-run validates schema and authentication only. It does not check live balances, lifecycle state, or uniqueness, generate a record ID, run AI, or fetch a website. Do not present dry-run as a promise of execution success.

## Human authority

Direct consequential REST actions require explicit human attestation. MCP prepares an exact action, returns a short-lived human approval URL, and commits only with the approved token. The owning human must confirm; agents cannot confirm their own approvals. A header is an attestation boundary, not biometric proof or an agent-proof channel. Agents must not manufacture a human's confirmation. Keep public contributions behind human review and keep sandbox contributions out of the real review queue.

Do not publish, deploy, spend, communicate externally, delete real data, or change permissions without the human's exact approval. A new edit request is not approval to deploy. Never use a production D1 binding for branch tests. Protect the existing CSP/nosniff/referrer headers, XSS escaping, focus rings, session security, and revocation behavior.

## Parallel ownership and verification

Reserve file ownership in `docs/builder-contract.md`. Builders are provers; a separate read-only agent verifies evidence and attempts to break the implementation. The parent coordinates integration. Do not edit another active builder's files. Record reproducible failure cases and fix confirmed gaps without claiming tests that did not run. Route actual unresolved UX or protocol judgments to sandbox Wisdom Marketplace requests; a fixture-generated verdict is not independent human or model verification.

## Definition of done

A change is complete only when its browser UI, REST endpoint, applicable MCP tool, applicable CLI command, generated discovery, docs, and proving tests agree. Use semantic forms and labels, ARIA state, native in-page dialogs with focus restoration, stable data-action/entity/id hooks, unique route titles, and bounded loading/error states. Add a regression for each fixed bug. Record scope and results in CHANGELOG. Keep required but unverified outcomes open in TODO. Human settlement, external preview validation, deployment, and GitHub synchronization must remain explicitly pending until they actually occur.
