# Capability / CLI / network MCP builder result

**Status:** owned files are complete and released for parent integration. No worker, package.json, engine, existing UI, commit, push, deployment or remote deletion was performed by this builder. Work was confined to the assigned Cloudflare project.

## Changed paths

- `team/capabilities.mjs` — canonical registry: 44 public/network/workspace/approval/sandbox REST capabilities, explicit path/query parameters, JSON Schema request and response contracts, UI metadata, CLI aliases, MCP mappings, safety annotations, aggregate validation and generated examples.
- `team/discovery.mjs` — registry-derived OpenAPI 3.1, capability/CLI manifest, network root descriptor, full and concise agent guides, AGENTS.md, robots.txt, sitemap.xml and Web App manifest responders. GET/HEAD serve correct media types; unsupported methods return structured 405/Allow.
- `team/network-mcp.mjs` — authenticated stateless Streamable HTTP MCP at `/mcp/net`: registry tools, resources/templates and three prompts, strict JSON-RPC batch/media-type handling, normalized tool errors, middleware-protected REST dispatch and prepare/commit approval safety.
- `scripts/generate-contracts.mjs` — generation plus `--check` drift detection.
- `cli/wao.mjs` — single downloadable dependency-free CLI with embedded generated registry; existing handlers/commands and numeric exits retained; public, workspace, approval, identity and sandbox command coverage added. JSON error is now a normalized object; success `{ok,command,data}` remains compatible.
- `cli/contracts.json` — generated snapshots of discovery documents, OpenAPI, manifest, network descriptor, command schema and network tool schemas.
- `cli/test.mjs` — existing compatibility tests retained; one-character identity fixture corrected to the actual server's two-character minimum, and confirmation expectations now derive from registry instead of hardcoding the previous incomplete list.
- `cli/README.md` — command examples, owner-key distinctions, stable sandbox owner credentials, retry/dry-run behavior and honest confirmation boundaries.
- `tests/capability-registry.test.mjs`, `tests/capability-mcp.test.mjs`, `tests/capability-cli.test.mjs`, `tests/capability-responses.test.mjs` — focused drift, discovery, transport, approval, CLI and actual local D1 response-schema regressions.
- `docs/capability-result.md` — this report.

## Integration exports

`capabilities.mjs` exports `CAPABILITIES`, `validateInput(schema,input)`, `matchCapability(method,path)`, `commandSchema()` and `agentExamples(id,params)` as required. Additional exports: `ERROR_SCHEMA`, `mcpTools`, `consequential`, `normalizeError`, `validationError`, `capabilityInputSchema`, `GLOBAL_FLAGS`, `DOMAINS`, `SCHEMA_VERSION`.

`requestSchema` describes the REST body only. `parameters` explicitly describes path/query values. `matchCapability` returns the capability object or null. `validateInput` returns all field errors and covers every JSON Schema construct used by this registry, including conditional webhook/source inputs. It is not a general-purpose validator for arbitrary external schemas/$refs.

`agentExamples(id,{...pathParams,input:{...body},command?:'CLI alias'})` returns `{capabilityId,method,path,input,params,mcp,cli,curl}`; unknown ID returns null. Fixed body values select the correct alias (native/external agent; pause/resume). Nested and repeatable flags are generated correctly. Shell origin/key variables interpolate rather than being single-quoted literals.

`discovery.mjs` exports `discoveryResponse(request,url)` returning Response/null, plus `openApi`, `networkDescriptor`, `capabilityManifest`, `llmsText`, `agentsText`, `discoveryDocuments`. It merges `publicManifest`/`publicParticipationManifest` from the public API owner, preserving existing public MCP resources/prompts, discovery fields and tool schemas. `/api/net` describes both writes and reads with schema refs, auth and HCT/reputation flags.

`network-mcp.mjs` exports `networkMcp(request,env,url,dispatch)`. Every REST request, including authentication and resources, goes through `dispatch(Request,env)`; it never calls raw engine mutation functions. Parent must supply middleware-protected dispatch and must not outer-wrap network MCP a second time with safety. Normal connections authenticate via `/api/net/me`; workspace-owner connections send `X-WAO-Workspace: <workspaceId>` and authenticate through that owner's workspace REST endpoint.

Build sequence: `node scripts/generate-contracts.mjs` before bundling/copying the CLI. CI: `node scripts/generate-contracts.mjs --check`. The downloadable CLI has only Node built-in imports; no registry module fetch/import is required at runtime.

## Functioning changes and safety

There are 54 CLI commands and 50 network MCP tool descriptors (including two explicitly unsupported sandbox-cleanup descriptors). Existing CLI commands remain available. Public tools retain `list_waos`, `get_wao`, `submit_contribution`, `contribution_status`. Public REST get-WAO is the direct site object, **not** `{site}`; real local D1 tests verify this envelope and workspace rotate's full workspace view. The source-link response is a list of URL strings. Optional blank workspace website/name fields remain compatible with browser forms and the engine's name/URL fallback.

CLI writes generate idempotency keys per logical action; explicit keys get distinct suffixes in lifecycle loops. Sandbox ownership stays stable across anonymous identity creation and authenticated human/agent/app/owner requests: the CLI retains a private per-run secret, overridable with `--sandbox-owner` or `WAO_SANDBOX_OWNER`. MCP accepts `sandboxOwner` and the `X-WAO-Sandbox-Owner` header; tool-call namespace arguments also scope authentication. Reads do not receive dry-run headers that would incorrectly trigger a dry-run GET error.

Task creation, all potential stake/settlement advancement, HITL grading, voting and destructive workspace calls require CLI user confirmation. `tasks advance` checks a verified game's status before mutation instead of accidentally settling then throwing. Dry-run selects a generic registry handler, so identity dry-run does not save a nonexistent key and legacy renderers do not assume an AI result/resource ID exists.

Consequential MCP tools prepare the exact registered payload, return `isError:true`, `human_confirmation_required`, `approvalId`/`approvalUrl` and `executed:false`, and never dispatch the direct mutation. URLs use `/#/net/approvals/{id}`. Commit forwards only the human-approved token to the safety commit endpoint; the middleware binds identity, payload, namespace and expiry and executes once. MCP never exposes confirm, never forwards user-provided `X-WAO-Human-Confirmed`, and marks inner requests `X-WAO-Agent:true`. Confirmation headers are documented as user attestation, not biometric proof.

Resources: `wao://protocol`, `wao://llms`, `wao://waos`, `wao://tasks`, plus WAO/task ID templates. Prompts: `contribute_to_wao`, `answer_hitl_request`, `propose_task`.

## Final checks (December 1, 2026)

- `node scripts/generate-contracts.mjs --check` — **PASS**, embedded CLI and generated snapshots match.
- `node --test tests/capability-*.test.mjs tests/public-api-*.test.mjs tests/preserved-contracts.test.mjs tests/isolation-safety.test.mjs` — **87/87 PASS**. This includes aggregate validation, generated surface parity, deliberate drift tampering, sandbox-owner persistence, blocked HCT preparation, human-token commit, resources/prompts, public method/error contracts, actual in-memory D1 response schemas and isolation/retry/approval behavior. SQLite emits only its normal Node experimental warning.
- `node cli/test.mjs` — **11/11 PASS**, including original command/handler coverage, typed exits, saved-key permissions and explicit task/vote gates.
- `npx tsc --noEmit --strict --jsx react-jsx --moduleResolution bundler --module esnext --target es2022 --skipLibCheck --lib es2023,dom,dom.iterable team/team.tsx team/env.d.ts` — **PASS**, no diagnostics.
- `node --check` on `cli/wao.mjs`, all three new team modules and the generator — **PASS**.

Earlier a concurrent isolation test still expected the old `/#/approve/` URL; that owner updated it and the final combined suite above passes. No tests contacted production. Real response checks use memory-only local D1 and the parent's deterministic test-only AI fixture.

## Specific remaining gaps / authority decisions

1. **MCP sandbox cleanup remains intentionally unsupported.** Isolation explicitly rejects prepared cleanup because approval/retry records cannot safely live inside the namespace being deleted. `sandbox_cleanup` and `sandbox_delete` return `cleanup_direct_confirmation_required` without preparing/confirming/deleting, and registry `_meta.supported:false`, manifest and docs disclose the gap. Human-attested CLI/REST POST or DELETE cleanup works. Full bidirectional agent parity is therefore not claimed for these two cleanup operations; no fake confirmation shortcut was added.
2. **MCP `tasks_run` is approval-stepwise rather than an unattended loop.** It prepares one lifecycle step; after an approved commit the client repeats with a new logical action key until verified, then prepares `tasks_approve`. CLI retains its bounded loop after explicit user attestation and stops before settlement. This is deliberate safety behavior documented in the tools and guides.
3. Workspace owner approval-page UX uses separate owner credentials; the network human identity screen does not automatically adopt workspace owner keys. Owner REST/CLI commands and `/mcp/net` with `X-WAO-Workspace` function, but end-to-end owner approval UI convenience was not changed in this builder's scope.
4. This builder did not run live MCP Inspector, preview Playwright/axe, production record inspection/cleanup, or deployment. Parent owns worker/build integration and browser acceptance evidence. Source contract/CLI generation parity is tested; this report does not claim every UI control or every live network action has passed browser acceptance.

No new product policy or financial decision was made on behalf of a human. The sandbox cleanup authority restriction and stepwise MCP lifecycle approval are explicitly disclosed for parent/human review.
