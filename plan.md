# WAO audit hardening — December 1, 2026

Implement the user's attached audit in priority order while preserving the existing Cloudflare Pages advanced-mode worker, React hash-routed UI, D1 data, Workers AI, MCP discovery, CLI exit codes, human review, and security headers. The Cloudflare source is `/home/ubuntu/wao-platform-team`; the Manus-bound DNS guide at `/home/ubuntu/waodns` is a separate project and must not be changed or published.

## Implementation

The existing dark institutional terminal visual style remains. Replace silent/loading failures with accessible states, native in-page dialogs, correct route matching, and stable action hooks. Keep data functions and view components separated. Use one capability registry to generate discovery contracts, the CLI command tree, network MCP, OpenAPI, agent-action examples, and validation. Preserve existing command compatibility and add rather than replace network/workspace APIs.

A worker middleware layer owns explicit HTTP routing, security/CORS/error headers, bounded idempotency, dry runs and sandbox namespaces. Sandbox requests use isolated D1 table namespaces and never enter production lists or review queues. Use local isolated D1 first. Any external preview must use a NEW dedicated D1 and separate per-branch Pages project, never production or shared staging bindings. Do not assume that a branch deployment isolates project-level preview bindings. Live AI is omitted from generated preview configuration unless explicitly opted in after separate human approval. Greg's exactly approved production audit-record cleanup is completed; no broader cleanup or release is authorized.

## Ownership

- Network UI agent: `netview.tsx`, `arena.tsx`, `market.tsx`, `net-api.ts`, `network.css`, network UI regression tests.
- Workspace/shell UI agent: `business.tsx`, `team.tsx`, `team.css`, shared UI helpers, workspace/shell regressions.
- Public API agent: `http.mjs`, `participation.mjs`, `mcp.mjs`, public contract tests.
- Capability/MCP agent: new registry/schema/network-MCP/discovery modules, `cli/`, contract generator/tests.
- Isolation agent: new sandbox/idempotency/dry-run/approval middleware modules, additive SQL, `network.mjs`, `workspaces.mjs`, isolation tests.
- Parent: worker integration, build/test infrastructure, docs/AGENTS/CHANGELOG and integration fixes; separate read-only verifier after builders.

## Structure

`team/` contains worker/server modules and React views; `cli/` contains the downloadable Node tool; `scripts/` contains build, seed/reset and parity tooling; `tests/` contains HTTP/MCP/CLI contract and browser/axe regressions; `docs/` records operation, authority boundaries and remaining gaps.

No production deploy, broad deletion, GitHub push, or auto-publish is authorized by this edit request. Report exact implemented/tested scope and remaining gaps; do not claim the entire audit passes unless all acceptance evidence exists.
