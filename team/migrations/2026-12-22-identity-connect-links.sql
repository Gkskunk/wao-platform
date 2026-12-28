-- Migration for identity connect links (2026-12-22). PREPARED ONLY: apply to staging first, then
-- production only on Greg's go. Additive: creates one new table and changes no existing table.
-- Safe to run more than once. Until it is applied, /mcp/i/... links fail closed (404) and issuing
-- a link returns 503, so deploying the code first is harmless.
--
-- One rotatable MCP connect link per WAO identity, for connector clients (ChatGPT, Claude) that
-- cannot send an Authorization header. Only SHA-256 of the 40-hex token is stored.
CREATE TABLE IF NOT EXISTS net_connect_links (
  entity TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  issued_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
