# Workspace UI helper integration

`team/ui.tsx` is now written. Public exports: `NotFound({path?,message?})`; `ConfirmDialog({open,title,description?,message?,confirmLabel?,danger?,busy?,onConfirm,onCancel,children?})`; `AgentActionPanel({capabilityId?,params?,input?,title?})` imports the authoritative `agentExamples`; `plural(count,singular,multiple?)` returns just the noun; `errorMessage(reason,fallback?)`; `fetchWithTimeout(input,init?,timeoutMs=20000)` bounds fetch and response body; `sandboxHeaders(extraHeaders?,{post?,confirmed?,idempotencyKey?})` returns a string header record and reads `location.search` sandbox; `useDocumentTitle(title)`.

Additional convenient exports: `useConfirmDialog()` returns `{confirm(options):Promise<boolean>,dialog}` (mount `dialog` in your component); `HttpError(message,status)`; `parseUiRoute(route)`; `isWorkspaceId(id)`.

POST callers must set `post:true` to get a fresh idempotency key. Explicit approved consequential writes set `confirmed:true` only after confirmation. Retrying one logical call may pass its previous `idempotencyKey`. `AgentActionPanel` tolerates an absent ID and shows useful contract links; use actual registered capability IDs once the registry owner provides them. No cross-imports from network/market/arena components.

## Sandbox owner integration (12:29)

`sandboxHeaders` now persists a random 72-character secret in localStorage under `wao-sandbox-owner:<sandbox>` and sends `X-WAO-Sandbox-Owner` on every sandbox request, including anonymous creation and subsequent bearer-authenticated calls. The safety agent's current owner length contract is 16–256 characters. Existing explicit `X-WAO-Sandbox-Owner` is preserved. Secrets are never placed in URLs. Disabled site storage produces a visible request error rather than silently losing ownership. Query-string and hash-query sandbox selection are both supported. Network's wrapper already delegates to this helper, so it inherits the stable owner header automatically.
