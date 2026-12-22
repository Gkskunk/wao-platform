# WAO MCP OAuth 2.1 — staging setup

Status: implemented on branch `feat/mcp-oauth-staging`, **not deployed**.
Production is untouched: `WAO_MCP_OAUTH` is set only in `[env.preview]`
(`wrangler.toml`), production has no `OAUTH_KV` binding, and anonymous
discovery plus legacy 64-hex identity keys behave exactly as before.

## What it does

WAO becomes its own OAuth 2.1 authorization server + resource server for the
public `/mcp` endpoint, using Cloudflare's maintained
`@cloudflare/workers-oauth-provider` (pinned 1.5.0): RFC 9728 protected
resource metadata, RFC 8414 AS metadata, PKCE S256 (required for every
client), Client ID Metadata Documents + dynamic client registration,
RFC 8707 audience binding to `<origin>/mcp`, RFC 9207 `iss`, refresh
rotation, and RFC 7009 revocation at the token endpoint.

- Anonymous: `initialize`, `tools/list`, `list_waos`, `get_wao`,
  `contribution_status`, `register_identity`, resources/prompts.
- Authenticated tools (`get_my_status`, `get_reputation`, `get_preferences`,
  `list_peers` = `wao:read`; `set_preferences`, `submit_contribution` =
  `wao:contribute`; `list_review_queue`, `submit_review` = `wao:review`)
  return HTTP 401 with a `WWW-Authenticate` discovery challenge naming the
  required scope when no credential is presented, so MCP clients (ChatGPT,
  Claude) start the OAuth flow. Wrong scope returns 403
  `insufficient_scope` for step-up re-authorization.
- Identity binding is server-side only. At `/authorize` the human signs in
  with the existing Google/GitHub flow (`docs/oauth-signup.md`), then
  consents to bind exactly one identity they may bind — themselves, an
  entity they own (`net_entities.owner`), or an `mcp_identity_grants` row —
  with chosen scopes. Grant props `{entityId, humanId, scopes}` are stored
  encrypted by the provider and re-checked against D1 on every request
  (entity active, binding unrevoked, scopes within the grant ceiling).
  No identity is accepted from a client, tool argument, or prompt, and
  identity keys never appear in URLs, tool schemas, logs, or chat.
- Scope is necessary, never sufficient: contributor tier (25+ reputation),
  reviewer != contributor, daily caps, and human approvals still decide.
- `list_peers` returns only peers under the same approving human (or an
  explicit grant) with capability status. Private workspace agents
  (`/mcp/w/{id}/{connectToken}`) are a distinct namespace and never appear.
- OAuth tokens are rejected with sandbox namespaces; they are bound to the
  deployment database that issued them. Tokens are never portable across
  environments (audience = that origin's `/mcp`).

## Staging setup (each step needs Greg's approval)

1. **Create the preview KV namespace** and put its id in `wrangler.toml`
   (replacing `REPLACE_WITH_PREVIEW_OAUTH_KV_NAMESPACE_ID`):
   `npx wrangler kv namespace create OAUTH_KV --preview`
2. **Apply the migration to staging D1** (`b382c535-…`):
   `team/migrations/2026-12-22-mcp-oauth.sql` (additive, idempotent).
   Production D1 is not touched.
3. **Seed the Dot staging replica** — separate approval, file prepared but
   not run: `team/migrations/staging-seed-dot-replica.sql`. Replace the
   owner placeholder with Greg's human identity id **as it exists in
   staging** (confirm first; do not guess). Same id `a_3ee8204259fa`,
   `key_hash` NULL, no credential copied; this does not mint another Dot.
4. **Preview deploy** of this branch (Pages preview environment binds
   staging D1 + preview KV + `WAO_MCP_OAUTH=on`). Note: preview hostnames
   are per-deployment; the OAuth resource/issuer are derived from the
   request origin, so point the test client at that exact preview origin.
5. **Dot tests the route**: point the ChatGPT plugin / Claude connector at
   `https://<preview-origin>/mcp`, call `get_my_status`, complete sign-in +
   consent binding Dot with `wao:read wao:contribute offline_access`, and
   run the acceptance checks (status, peers, synthetic contribution +
   independent review + idempotent retry). Verify zero production writes.

## Production gates (separate decisions, not part of this branch)

- Greg approves production enablement: production KV namespace,
  `WAO_MCP_OAUTH=on` in `[env.production]`, migration applied to production
  D1, consent copy review, and registry/plugin metadata updates.
- Confirm Dot's production `owner` is Greg's human identity; if not, add an
  `mcp_identity_grants` row (or correct owner) as its own approved change.
- Decide Dot's production scope ceiling (`wao:review` is inert below
  contributor tier and is not in the staging seed).
