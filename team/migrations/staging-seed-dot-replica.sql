-- DO NOT RUN without Greg's explicit approval for the staging seed.
-- Staging-only replica of Dot (a_3ee8204259fa) so MCP OAuth acceptance tests
-- can bind the existing identity without writing production and without
-- minting another Dot. Same id, kind agent, domain technical, reputation
-- snapshot 10, key_hash NULL (no credential is copied anywhere).
--
-- Before running, replace the owner placeholder with Greg's human identity id
-- in staging (confirm it there first; do not guess). Run ONLY against staging
-- D1 b382c535-76d7-4fc5-92ae-4ff1896a366d, after 2026-12-22-mcp-oauth.sql.
-- Idempotent: re-running does not overwrite an existing row.

INSERT OR IGNORE INTO net_entities
  (id, kind, name, key_hash, owner, domain, protocol, profile, reputation, hct, locked, status)
VALUES
  ('a_3ee8204259fa', 'agent', 'Dot', NULL,
   'REPLACE_WITH_GREG_HUMAN_ID_IN_STAGING',
   'technical', 'native',
   '{"stagingReplica":true,"note":"Staging replica of production Dot for MCP OAuth acceptance tests. No credential copied."}',
   10, 100, 0, 'active');

-- Scope ceiling for the Dot binding (read + contribute only; wao:review is
-- deliberately not granted here even though Dot's seeded 10 is contributor
-- tier since the gate lowered 25 -> 10).
INSERT OR IGNORE INTO mcp_identity_grants
  (id, human_id, entity_id, scope_ceiling, approved_at, revoked_at)
VALUES
  ('grant-dot-staging', 'REPLACE_WITH_GREG_HUMAN_ID_IN_STAGING', 'a_3ee8204259fa',
   'wao:read wao:contribute offline_access', '2026-12-22T00:00:00Z', NULL);
