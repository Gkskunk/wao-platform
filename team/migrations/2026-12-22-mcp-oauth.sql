-- WAO MCP OAuth 2.1 (staging-first). Additive and idempotent; safe to run twice.
-- Apply to staging D1 first and verify; production only on Greg's separate approval.
-- Grants/tokens themselves live in the preview OAUTH_KV namespace, never in D1.

-- Greg-approved identity bindings: which human may bind which entity to an
-- MCP OAuth client, and the maximum scopes that binding may ever receive.
-- Revoking a row (revoked_at) kills access on the next request, even if the
-- client's access token has not expired yet.
CREATE TABLE IF NOT EXISTS mcp_identity_grants (
  id TEXT PRIMARY KEY,
  human_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  scope_ceiling TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS mcp_identity_grants_human ON mcp_identity_grants(human_id, entity_id);
CREATE INDEX IF NOT EXISTS mcp_identity_grants_entity ON mcp_identity_grants(entity_id);

-- Pending authorization requests spanning human sign-in + consent.
-- handle_hash is SHA-256 of a random handle held in an HttpOnly cookie;
-- auth_request is the provider-parsed AuthRequest JSON. Single use, 15 min.
CREATE TABLE IF NOT EXISTS mcp_oauth_pending (
  handle_hash TEXT PRIMARY KEY,
  auth_request TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mcp_oauth_pending_expiry ON mcp_oauth_pending(expires_at);

-- Server-side human sessions issued at Google/GitHub sign-in claim, so
-- /authorize knows which human is consenting. Cookie holds a random handle;
-- only its SHA-256 is stored. 12 hour expiry.
CREATE TABLE IF NOT EXISTS mcp_human_sessions (
  session_hash TEXT PRIMARY KEY,
  human_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mcp_human_sessions_expiry ON mcp_human_sessions(expires_at);
