-- Phase 1 Milestone 1: unified ledger + registration protocol v1 (additive migration).
--
-- Apply ONCE to an existing database created from the pre-M1 schema files, after
-- team/schema.sql and team/network.sql. Fresh databases get the same final shape from the
-- updated bootstrap files (the sandbox schema in team/sandbox-schema.mjs carries these
-- columns in its CREATE TABLE statements). SQLite has no ADD COLUMN IF NOT EXISTS, so —
-- like every schema change in this repo — this file is a one-time migration, not a
-- statement to re-run against a database that already has the columns.
--
-- Key lifecycle for net_entities (registration protocol v1, protocols/registration-v1.md):
ALTER TABLE net_entities ADD COLUMN key_scopes TEXT NOT NULL DEFAULT 'play,work,read';
ALTER TABLE net_entities ADD COLUMN key_expires_at TEXT;
ALTER TABLE net_entities ADD COLUMN key_revoked_at TEXT;
-- Ledger provenance: which flow wrote each row (grant | task_settlement | wisdom |
-- team_room | governance | migration | adjustment | network).
ALTER TABLE net_ledger ADD COLUMN source TEXT NOT NULL DEFAULT 'network';
-- Team-room bridge: the net_entities row a team member's reputation lives on.
ALTER TABLE team_members ADD COLUMN net_entity_id TEXT;
CREATE INDEX IF NOT EXISTS net_ledger_source ON net_ledger(source, id DESC);
CREATE INDEX IF NOT EXISTS team_members_net_entity ON team_members(net_entity_id);
