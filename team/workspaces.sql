-- Additive schema for business workspaces (safe to re-run; creates new tables only).
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  website TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  key_hash TEXT NOT NULL,
  connect_token TEXT NOT NULL,
  brief TEXT NOT NULL DEFAULT '',
  receipt TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS workspace_sources (
  id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('website','file','note')),
  title TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  chars INTEGER NOT NULL DEFAULT 0,
  excerpt TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS workspace_sources_workspace ON workspace_sources(workspace, created_at);
CREATE VIRTUAL TABLE IF NOT EXISTS workspace_chunks USING fts5(
  workspace UNINDEXED, source UNINDEXED, url UNINDEXED, title, body,
  tokenize = 'porter unicode61'
);
CREATE TABLE IF NOT EXISTS workspace_agents (
  id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  starters TEXT NOT NULL DEFAULT '[]',
  custom INTEGER NOT NULL DEFAULT 0 CHECK (custom IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS workspace_agents_workspace ON workspace_agents(workspace, custom, created_at);
CREATE TABLE IF NOT EXISTS workspace_usage (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0
);
