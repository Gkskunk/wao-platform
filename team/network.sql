-- WAO of WAOs network: identities, agents, Game Master tasks, Wisdom Marketplace, governance, apps, ledger.
-- Additive. HCT (Hardware Credit Tokens) here are SIMULATED credits with no monetary value.
CREATE TABLE IF NOT EXISTS net_entities (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('human', 'agent')),
  name TEXT NOT NULL,
  key_hash TEXT UNIQUE,
  owner TEXT,
  template TEXT,
  role TEXT,
  domain TEXT NOT NULL DEFAULT 'technical',
  protocol TEXT NOT NULL DEFAULT 'native',
  endpoint TEXT,
  profile TEXT NOT NULL DEFAULT '{}',
  reputation REAL NOT NULL DEFAULT 10,
  hct REAL NOT NULL DEFAULT 100,
  locked REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  seed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS net_entities_kind ON net_entities(kind, reputation DESC);
CREATE TABLE IF NOT EXISTS net_tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  domain TEXT NOT NULL,
  bounty REAL NOT NULL DEFAULT 50,
  owner TEXT NOT NULL,
  app TEXT,
  status TEXT NOT NULL DEFAULT 'submitted',
  mechanism TEXT,
  bids TEXT,
  outputs TEXT,
  verdicts TEXT,
  settlement TEXT,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS net_tasks_updated ON net_tasks(updated_at DESC);
CREATE TABLE IF NOT EXISTS net_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task TEXT,
  actor TEXT,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  data TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS net_events_task ON net_events(task, id);
CREATE INDEX IF NOT EXISTS net_events_actor ON net_events(actor, id);
CREATE TABLE IF NOT EXISTS net_hitl (
  id TEXT PRIMARY KEY,
  task TEXT,
  agent TEXT NOT NULL,
  domain TEXT NOT NULL,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '',
  missing TEXT NOT NULL DEFAULT '',
  reasoning TEXT NOT NULL DEFAULT '',
  trigger TEXT NOT NULL DEFAULT 'low-confidence',
  confidence REAL NOT NULL DEFAULT 0.5,
  threshold REAL NOT NULL DEFAULT 0.7,
  bounty REAL NOT NULL DEFAULT 10,
  rep_boost REAL NOT NULL DEFAULT 5,
  status TEXT NOT NULL DEFAULT 'open',
  response TEXT,
  responder TEXT,
  grade REAL,
  feedback TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS net_hitl_status ON net_hitl(status, created_at DESC);
CREATE TABLE IF NOT EXISTS net_proposals (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  domain TEXT NOT NULL,
  options TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  closes_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS net_votes (
  proposal TEXT NOT NULL,
  voter TEXT NOT NULL,
  option TEXT NOT NULL,
  tokens REAL NOT NULL,
  multiplier REAL NOT NULL,
  power REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (proposal, voter)
);
CREATE TABLE IF NOT EXISTS net_apps (
  id TEXT PRIMARY KEY,
  parent TEXT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  services TEXT NOT NULL DEFAULT '[]',
  key_hash TEXT,
  owner TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS net_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity TEXT NOT NULL,
  hct REAL NOT NULL DEFAULT 0,
  rep REAL NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  ref TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS net_ledger_entity ON net_ledger(entity, id DESC);
CREATE INDEX IF NOT EXISTS net_ledger_time ON net_ledger(created_at);
-- Google and GitHub sign-in (OAuth). One human identity per verified provider account; a verified email
-- shared by a Google and a GitHub account is refused for the second provider, never linked
-- silently. Only a SHA-256 of the
-- lowercased email is stored, never the address itself.
CREATE TABLE IF NOT EXISTS net_oauth_accounts (
  provider TEXT NOT NULL CHECK (provider IN ('google', 'github')),
  subject TEXT NOT NULL,
  entity TEXT NOT NULL,
  email_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at TEXT,
  PRIMARY KEY (provider, subject)
);
CREATE UNIQUE INDEX IF NOT EXISTS net_oauth_accounts_email ON net_oauth_accounts(email_hash);
CREATE INDEX IF NOT EXISTS net_oauth_accounts_entity ON net_oauth_accounts(entity);
-- Bearer keys issued to a human identity at each OAuth sign-in (one per browser). Only SHA-256 is stored;
-- the newest 10 per identity stay valid.
CREATE TABLE IF NOT EXISTS net_identity_keys (
  key_hash TEXT PRIMARY KEY,
  entity TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS net_identity_keys_entity ON net_identity_keys(entity, created_at);
-- Short-lived, single-use OAuth sign-in attempts, bound to the browser's __Host-wao-oauth cookie
-- (stored as SHA-256). Rows expire after 10 minutes and are deleted when used.
CREATE TABLE IF NOT EXISTS net_oauth_logins (
  cookie_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  state TEXT NOT NULL,
  verifier TEXT NOT NULL,
  nonce TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  entity TEXT,
  subject TEXT,
  email_hash TEXT,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS net_oauth_logins_expiry ON net_oauth_logins(expires_at);
-- Identity connect links (2026-12-22): one rotatable MCP connect link per identity, for connector
-- clients (ChatGPT, Claude) that cannot send an Authorization header. Separate from the identity key,
-- only SHA-256 of the 40-hex token is stored, and rotating or revoking the identity key deletes it.
CREATE TABLE IF NOT EXISTS net_connect_links (
  entity TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  issued_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
