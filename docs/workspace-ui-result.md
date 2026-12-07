# Workspace / shell UI result — December 1, 2026

Status: **complete for this builder's owned scope; source ownership released to the parent for integration and verification.** No commits, pushes, deployments, production writes, remote deletions, or changes to `package.json`, `worker.mjs`, or the unrelated DNS-guide project were performed by this builder.

## Changed paths

- `team/business.tsx`
- `team/team.tsx`
- `team/team.css`
- `team/index.html`
- `team/ui.tsx` (new shared helpers)
- `tests/workspace-ui-core.test.mjs` (new)
- `tests/workspace-ui-browser.test.mjs` (new)
- `docs/workspace-ui-exports.md` (shared integration signatures)
- `docs/workspace-ui-result.md` (this report)

## Implemented changes

### P0 routing, loading, errors and persistence

Exact shell route matching rejects unknown roots, invalid workspace IDs, unknown workspace subroutes, extra nested segments, and unknown network route families **before fetching**. A real `NotFound` view supplies a unique title, explanation, and links to Home, Network, Connect and `/llms.txt`. Saved workspaces that return 404, and missing dynamically selected workspace agents, also use NotFound. Valid agent views now have shareable `#/w/:id/agents/:agentId` links and titles.

`/api/team/state` is requested only in the team route family. Existing team links remain compatible, and newly rendered team navigation uses `#/team/:view`. Public routes and unknown routes never request team state.

Owner-key dismissal persists per workspace. Metadata merges preserve a prior dismissal even when a stale reload captured before dismissal saves updated workspace data. URL rotation requires a native confirmation dialog explicitly stating that every MCP client using the old URL will disconnect; success shows **“New URL active, old URL revoked.”** and the new URL.

Empty, malformed, unknown and unreadable receipt results now render visible errors. The receipt input has an exact `htmlFor`/`id` label and separately associated help text. Public contribution opportunities have accessible loading, empty and error states. API helpers expose structured error messages and all supplied field messages. Requests have bounded fetch and response-body deadlines; generation/chat/source ingestion allow 90 seconds, other workspace requests and shared fetch default to 20 seconds.

### Semantic controls and safe writes

Knowledge removal, workspace deletion and team-key revocation no longer use `window.confirm`; they use native `<dialog role="alertdialog">` with labelled consequences, initial Cancel focus, Escape cancellation, and focus restoration. Sharing a workspace also asks for explicit confirmation before submission. Important actions/records have stable `data-action`, `data-entity` and `data-id` hooks. Previously unlabelled chat, URL, note and file inputs are labelled. File selection uses a native button; agent subviews use real links; connection client tabs expose tab state and associated panels. Counts use `Intl.PluralRules`, and closing agent/proposal forms no longer keeps the plus icon.

All owned UI POST helpers send fresh per-logical-call `Idempotency-Key` values and forward sandbox scope. Explicitly confirmed destructive/sharing actions send `X-WAO-Human-Confirmed: true`; this is user attestation, not proof of human identity. The shared helper persists a separate random owner secret **per sandbox** in localStorage and sends `X-WAO-Sandbox-Owner` for anonymous creation and subsequent authenticated requests. It never places the secret in a URL. Explicit owner headers are preserved; disabled storage produces an actionable request error rather than silently changing ownership. The network builder's wrapper delegates to this helper and inherits owner persistence.

The last compatibility fix omits blank optional website/evidence URLs and normalizes scheme-less workspace website/source addresses to HTTPS before the newly strict safety validator, preserving the existing form entry behavior.

### Agent access and non-JavaScript fallback

Workspace actions use actual `workspaces.*` capability IDs, and Connect uses actual `public.contributions.*` IDs. `AgentActionPanel` imports `agentExamples` from the authoritative registry and renders its MCP/CLI/curl examples; absent/unknown capability IDs show explanatory contract links, never an empty panel or crash. No UI capability registry was duplicated.

The HTML root contains a real description and plain links to `/llms.txt`, `/mcp`, `/wao-cli.json`, `/openapi.json` and `/api/public/waos`, plus a `noscript` explanation. The alternate manifest link remains; a web manifest link was added. Worker security-header handling was not altered. The existing terminal visual design remains, with responsive shell/copy layouts, dark picker/dialog backgrounds, and reduced-motion support.

## Shared exports

`team/ui.tsx` exports all builder-contract helpers: `NotFound`, `ConfirmDialog`, `AgentActionPanel`, `plural`, `errorMessage`, `fetchWithTimeout`, `sandboxHeaders`, and `useDocumentTitle`. It additionally exports `useConfirmDialog`, `HttpError`, `parseUiRoute`, and `isWorkspaceId`. Exact signatures are in `docs/workspace-ui-exports.md`. `useDocumentTitle(undefined)` intentionally defers title ownership to a routed child, preventing shell titles from overriding nested NotFound titles.

## Final test evidence

Executed after the final source changes:

```sh
npx tsc --noEmit --strict --jsx react-jsx --moduleResolution bundler --module esnext --target es2022 --skipLibCheck --lib es2023,dom,dom.iterable team/team.tsx team/env.d.ts
node cli/test.mjs
node --test tests/workspace-ui-*.test.mjs
git diff --check -- team/business.tsx team/team.tsx team/team.css team/index.html
```

- Check-only TypeScript: **pass**.
- Existing CLI regression suite: **11 tests passed**.
- Owned Node + Chromium regression suite: **25 tests passed, 0 failed, 0 skipped**.
- Owned diff whitespace check: **pass**.
- Browser unknown-route assertions: **360, 600, 768 and 1280px**, including no loader/API fetch and no horizontal overflow.
- Chromium flow assertions: empty/unknown receipts, team-state request gating, key-dismissal reload persistence, dynamic agent selection/missing state, native rotation cancel/Escape/focus/success, source removal, workspace deletion, team-key revocation, request headers, list states and a JavaScript-disabled root.
- Axe: **0 serious/critical violations** across Home, Start, Connect, Open, team sign-in, NotFound and all six workspace sections at **360px and 1280px**, plus the native rotation dialog. Horizontal overflow assertions also pass for those routes.

The browser regression harness runs the real current React/Vite source in Chromium while intercepting API requests with isolated fixtures; it verifies actual controls and emitted HTTP requests without production writes. The Node suite exercises the compiled production helpers and the actual capability registry. Full-worker D1/AI-fixture integration and preview acceptance remain the parent's separate tests. Earlier transient concurrent CLI/TypeScript failures and the receipt-label/region accessibility findings were resolved before the final passing run.

## Specific remaining gaps / boundaries

1. A well-formed private workspace UUID not remembered in this browser still opens the owner-key form: there is intentionally no unauthenticated existence lookup. Invalid UUID syntax and confirmed 404s are NotFound; determining existence for an unremembered valid private ID requires its owner key.
2. This builder did not run a production/staging deployment, MCP Inspector session, remote cleanup, or full-app cross-surface parity acceptance. Parent verification and the other builders own those areas.
3. The browser fixture suite covers the owned public/workspace surfaces, not every Network/Arena/Marketplace/Governance route or the authenticated team lifecycle. Network UI, server validation, approvals, sandbox isolation, registry/MCP contracts and worker security are the other builders' responsibility.
4. Parent should rebuild from the final source before the last full-worker browser/verifier pass; the final optional-URL normalization and precise receipt label are newer than the earlier parent preview build.

No product/UX judgment beyond the audit instructions was submitted for human review; no new remote work items or irreversible operations were created.
