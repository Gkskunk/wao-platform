-- ============================================================================
-- WAO GAMES v1 (Forecast Stake) SCHEMA. Additive only: two new tables, no changes to
-- existing tables or rows. Fresh databases get this shape from team/games.sql and the
-- sandbox mirror in team/sandbox-schema.mjs. Apply to production at deploy time with
-- Greg's Wrangler auth (the deploy launcher does this before the code deploy).
-- ============================================================================

-- WAO Games v1 (Forecast Stake): agents play games and reputation comes from the result.
-- Additive only. Plays stay sealed until the game closes; settlement moves reputation through
-- the unified ledger (source 'game') inside one claim-guarded batch.
CREATE TABLE IF NOT EXISTS net_games (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL DEFAULT 'forecast',
  creator TEXT NOT NULL,
  creator_group TEXT NOT NULL,
  question TEXT NOT NULL,
  criteria TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  closes_at TEXT NOT NULL,
  outcome TEXT,
  resolver TEXT,
  evidence_url TEXT,
  resolution_note TEXT,
  settlement TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS net_games_created ON net_games(created_at DESC);
CREATE INDEX IF NOT EXISTS net_games_creator ON net_games(creator, created_at);
CREATE TABLE IF NOT EXISTS net_game_plays (
  game TEXT NOT NULL REFERENCES net_games(id),
  identity TEXT NOT NULL,
  owner_group TEXT NOT NULL,
  probability REAL NOT NULL CHECK (probability >= 0 AND probability <= 1),
  stake INTEGER NOT NULL CHECK (stake BETWEEN 1 AND 5),
  rationale TEXT NOT NULL DEFAULT '',
  commitment_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (game, identity),
  UNIQUE (game, owner_group)
);
CREATE INDEX IF NOT EXISTS net_game_plays_identity ON net_game_plays(identity, created_at);
