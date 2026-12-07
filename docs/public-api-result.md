# Public API builder result — December 1, 2026

## Scope and changed paths

Read `docs/builder-contract.md`, `plan.md`, `TODO.md` and `docs/audit-2026-12-01.txt` before implementation. Work stayed in the assigned public API lane.

Changed paths:

- `team/http.mjs`
- `team/participation.mjs`
- `team/mcp.mjs`
- `tests/public-api-http.test.mjs`
- `tests/public-api-mcp.test.mjs`
- `tests/public-api-participation.test.mjs`
- `tests/public-api-d1.test.mjs`
- `docs/public-api-result.md`

No direct edits by this builder to parent-owned package/worker files or other builders’ modules/tests. Existing affected tests were executed. No unrelated DNS guide changes, commit, push, deploy, or remote deletion.

## Implemented audit fixes

### HTTP/error correctness (§2)

`Problem` retains the existing two-argument constructor, status and message. Optional details supply `code`, `fields`, `docs` and response `headers`. Shared `json` normalizes legacy REST string errors to `{error:{code,message,fields?,docs?}}`, preserving HTTP status, root metadata and extra compatibility fields already present in normalized error objects. JSON-RPC numeric errors are untouched. Unexpected exceptions get sanitized internal-error messages.

Public contribution validation reuses `CAPABILITIES` and `validateInput` from the shared registry. No duplicate contribution length/enum/URL/UUID rules remain. All seven missing fields and multiple invalid fields are aggregated before database access. Existing browser forms’ empty optional evidence URL is treated as omission; strings are trimmed before validation. Error fields carry their violated rules and `/llms.txt#contributions`.

**Final semantic-status contract, requested by the parent at 12:34 ET:** valid JSON with invalid schema/field/URL/UUID input returns **422 `validation_failed`**; malformed JSON remains **400 `invalid_json`**; missing/non-JSON Content-Type remains **415 `unsupported_media_type`**. This includes non-UUID receipt IDs, contribution validation, wrong JSON object shape, public listing field validation, moderation status and prompt arguments. Shared `field`/`artifactUrl` helpers now use 422 for semantic validation. Focused regressions cover JSON arrays/null/primitives as 422 rather than parse errors.

Only well-formed missing receipts return 404. Uppercase UUID input is supported against lowercase stored IDs. Receipt responses expose only intended public status fields.

GET `/api/public/contributions` returns 405 with `Allow: POST`. Recognized public directory/detail/receipt/manifest/guide routes have explicit methods and Allow headers; unknown/deeper public routes return JSON 404. Moderation and public listing management distinguish wrong methods, invalid input, missing records and already-reviewed conflicts.

Contribution responses remain 202 and pending human review. Identical submissions return their existing receipt, including after reaching the daily quota. Contribution 429s carry UTC-reset `Retry-After`, `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` headers. Real local D1 tests verify the promotion trigger creates a mission only after owner review, not on public submission.

JSON parsing distinguishes media type, syntax, semantic shape and size. MIME comparison is case-insensitive and accepts charset parameters. Existing same-origin/cross-site protection for cookie-authenticated writes remains. Oversized cloned streams are canceled without blocking on an unread tee branch. Shared CORS includes sandbox/idempotency/approval/workspace transport controls and exposes protocol, Allow and rate/retry headers.

### MCP correctness and public discoverability (§2–3)

Public/shared MCP rejects empty and nonempty batches with HTTP 400/-32600 without tool execution. Missing/non-JSON Content-Type returns HTTP 415/-32600; malformed JSON returns HTTP 400/-32700; oversized requests return 413/-32600. Invalid envelope/argument shapes are explicit errors, not empty successes. Notifications and legitimate client responses retain bodyless 202 behavior.

Known tool failures have `isError:true`, useful JSON text and the identical normalized `{error:{...}}` as `structuredContent`, including aggregated field errors. Unexpected tool exceptions do not expose internals. Initialize, tools/list, tools/call, ping, protocol negotiation and existing readOnlyHint/destructiveHint annotations are preserved; idempotentHint is additive.

Public MCP now implements resources/list, resources/templates/list, resources/read, prompts/list and prompts/get. Resources include `wao://protocol`, `wao://llms`, `wao://waos` and templates `wao://waos/{id}` and `wao://tasks/{id}`. Protocol reads reuse `PROTOCOL_PROMPT`; task reads invoke public read-only network routes with the inherited scoped environment. Guide resources and the owned `/llms.txt` handler reuse generated discovery text rather than duplicate documentation.

Prompts `contribute_to_wao`, `answer_hitl_request` and `propose_task` actually produce useful messages with human-review/prepare–confirm–commit boundaries; none mutates data. The contribution prompt reads the selected WAO opportunity.

`publicManifest` preserves existing public/business/CLI/API fields and includes actual public tools/resources/prompts. The capability builder integrated its merge; regression checks generated discovery retains these tools and resources. Public tool inputs derive from canonical REST bodies and explicit path/query parameters. Public `/mcp` uses transport-header controls; `/mcp/net` has its separately advertised tool-argument controls.

## Exports and integration

All previous HTTP exports remain. Added `normalizeError(failure,status)` (inner error object), `problemResponse(failure,headers)` (Response preserving Problem headers), `allowMethod(request,methods)` (405 with Allow), and `Problem.toJSON()` (error envelope).

`participation.mjs` exports `publicManifest(originOrURL)`, alias `publicParticipationManifest`, `publicTools`, `publicResources`, `publicResourceTemplates`, `publicPrompts`, `contributionFields` and `contributionSchema`. Existing route/submission/moderation/management exports remain.

`serveMcp` retains existing options and adds `resources`, `resourceTemplates`, `readResource(uri)`, `prompts`, `getPrompt(name,args)`. Callbacks return MCP `{contents:[...]}` and `{messages:[...]}` objects. Existing workspace callers need not supply them.

`mcp.mjs` exports `mcpPreflight(request,url)`: read-only clone parsing with the 64000-byte limit, no DB/tool/AI work, returning a transport-error Response or null. **The isolation owner has now integrated this preflight before generic safety parsing.** Full-worker tests verify that real middleware no longer masks MCP batch/media-type/syntax errors. Isolation also implemented public MCP dry-run dispatch, and the worker integration test checks it returns zero writes.

## Verification

Latest runs completed at approximately 12:37 ET:

| Command | Result |
| --- | --- |
| `node --test tests/public-api-*.test.mjs` | **39/39 pass**, including real in-memory D1 review-trigger and quota tests plus 422 semantic-status regressions |
| `node --test tests/worker-integration.test.mjs tests/capability-registry.test.mjs tests/capability-mcp.test.mjs tests/capability-cli.test.mjs tests/capability-responses.test.mjs` | **36/36 pass**, including all five full-worker integration tests |
| `node --test tests/isolation-safety.test.mjs tests/preserved-contracts.test.mjs` | **15/15 pass**; earlier concurrent retry/approval assertion mismatches are resolved |
| `node cli/test.mjs` | **11/11 pass** |
| `npx tsc --noEmit --strict --jsx react-jsx --moduleResolution bundler --module esnext --target es2022 --skipLibCheck --lib es2023,dom,dom.iterable team/team.tsx team/env.d.ts` | **Pass** |
| `node --check team/http.mjs` / `team/mcp.mjs` / `team/participation.mjs` | All pass |
| `git diff --check -- team/http.mjs team/mcp.mjs team/participation.mjs` | Pass |

The full-worker tests cover public JSON/404/method/receipt validation, MCP transport failures and initialize, idempotent identity creation, zero-write dry-run, sandbox isolation/cleanup, and an authenticated MCP game with explicit approval, HITL grading, vote and app creation. Those tests use local D1 and a fixture AI, not production Workers AI or a remote deployment. All database work was mocked or local in-memory D1/SQLite; no production records were written. Node’s experimental SQLite warning is expected.

## Current remaining gaps

1. **Parent CORS overrides still drop some shared compatibility fields at the latest inspection.** The worker adds Sandbox-Owner/Workspace but overwrites exposed headers, dropping `Mcp-Session-Id`, `Mcp-Protocol-Version` and `Allow`, and omits allowed Mcp-Method/Mcp-Name/Last-Event-ID. Merge shared `corsHeaders` lists rather than replace them. This builder did not edit the parent worker.

2. **`/mcp/` dispatch alias remains unhandled by the parent worker at the latest inspection.** The owned participation route supports both `/mcp` and `/mcp/`; parent dispatch currently matches only `/mcp`. Preserve the alias or explicitly redirect it so existing exact endpoint URLs do not silently become an asset 404.

3. This builder did not run browser/axe tests, an MCP Inspector session, live cleanup, deployment or production Workers AI. Local integration passing does not certify the entire audit, full browser accessibility, or remote behavior. Parent owns those acceptance checks and final cross-lane review.

Owned changes and regression tests are complete. No human-policy decisions were fabricated or routed through production data.
