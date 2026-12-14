-- ============================================================================
-- GAME OF INTENTIONS SCHEMA — PREPARED ONLY. DO NOT RUN without Greg's explicit go.
-- ============================================================================
-- Companion to Game of Intentions PR 1 (create/join/status). Fresh databases get
-- this shape from team/intentions.sql (and the sandbox mirror in
-- team/sandbox-schema.mjs); an existing production database needs these additive
-- statements, applied at deploy time with Greg's Wrangler auth.
-- This file was NOT executed against any live database while it was prepared.
-- ============================================================================

-- Game of Intentions (PR 1 of the build sequence): the invite experience.
-- Two players (host + guest) declare seeking/offering/stakes sealed, reveal together,
-- and turn overlap into real work. This schema is additive only; declarations and
-- proposals tables land now and are first written by PRs 2-3.
-- Privacy: games are visible only to their two players. Nothing here is public,
-- and no net_events rows are written for gameplay.
CREATE TABLE IF NOT EXISTS net_intention_games (
  id TEXT PRIMARY KEY,
  host TEXT NOT NULL,
  guest TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','declared','revealed','proposing','committed','closed','expired')),
  link_expires_at TEXT NOT NULL,
  link_revoked_at TEXT,
  joined_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS net_intention_games_host ON net_intention_games(host, created_at DESC);
CREATE INDEX IF NOT EXISTS net_intention_games_guest ON net_intention_games(guest, created_at DESC);
CREATE TABLE IF NOT EXISTS net_intention_declarations (
  game TEXT NOT NULL REFERENCES net_intention_games(id),
  identity TEXT NOT NULL,
  items TEXT NOT NULL,
  commitment_hash TEXT NOT NULL,
  submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (game, identity)
);
CREATE TABLE IF NOT EXISTS net_intention_proposals (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL REFERENCES net_intention_games(id),
  proposer TEXT NOT NULL,
  matched_pair TEXT,
  terms TEXT NOT NULL,
  stake TEXT,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','accepted','passed','committed')),
  task_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS net_intention_proposals_game ON net_intention_proposals(game, created_at);
