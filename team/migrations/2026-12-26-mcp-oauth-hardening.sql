-- WAO MCP OAuth hardening (review fixes, 2026-12-26). Run ONCE, after
-- 2026-12-22-mcp-oauth.sql, on staging only. ALTER TABLE is not repeatable in
-- SQLite: a second run fails with "duplicate column name: binding" and changes
-- nothing, which the launcher treats as already applied.
--
-- binding: 'explicit' = a grant Greg approved for an entity the human neither
-- is nor owns (scope_ceiling is Greg's); 'self' / 'owned' = created at consent
-- with a default ceiling. Tokens carry the row id; revoking the row kills them.
ALTER TABLE mcp_identity_grants ADD COLUMN binding TEXT NOT NULL DEFAULT 'explicit'
  CHECK (binding IN ('explicit', 'self', 'owned'));
-- At most one active binding per human + entity, so the ceiling is never ambiguous.
CREATE UNIQUE INDEX IF NOT EXISTS mcp_identity_grants_active
  ON mcp_identity_grants(human_id, entity_id) WHERE revoked_at IS NULL;
