-- WAO MCP OAuth hardening (review fixes, 2026-12-26). Run ONCE, after
-- 2026-12-22-mcp-oauth.sql, on staging only.
--
-- Order matters. The unique index runs first: if two active rows exist for one
-- human + entity it fails and nothing changes (resolve the duplicates, then
-- rerun). The ALTER runs second and is not repeatable in SQLite: a second run
-- fails with "duplicate column name: binding" after the index already exists,
-- which the launcher checks for (it confirms the index and the column).
--
-- binding: 'explicit' = a grant Greg approved (scope_ceiling is Greg's);
-- 'self' / 'owned' = created at consent with a default ceiling. Tokens carry
-- the row id; revoking the row kills them.
CREATE UNIQUE INDEX IF NOT EXISTS mcp_identity_grants_active
  ON mcp_identity_grants(human_id, entity_id) WHERE revoked_at IS NULL;
ALTER TABLE mcp_identity_grants ADD COLUMN binding TEXT NOT NULL DEFAULT 'explicit'
  CHECK (binding IN ('explicit', 'self', 'owned'));
