-- Additive safety state. Never modifies existing production entity records.
CREATE TABLE IF NOT EXISTS wao_sandbox_runs (
  namespace TEXT PRIMARY KEY,
  prefix TEXT NOT NULL UNIQUE,
  owner_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  initialized INTEGER NOT NULL DEFAULT 0,
  lease TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS wao_sandbox_expiry ON wao_sandbox_runs(expires_at);
CREATE TABLE IF NOT EXISTS wao_idempotency (
  scope TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending',
  response TEXT,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY(scope,key_hash)
);
CREATE INDEX IF NOT EXISTS wao_idempotency_expiry ON wao_idempotency(expires_at);
CREATE TABLE IF NOT EXISTS wao_approvals (
  id TEXT PRIMARY KEY,
  identity_hash TEXT NOT NULL,
  namespace TEXT NOT NULL,
  action TEXT NOT NULL,
  action_hash TEXT NOT NULL,
  token_hash TEXT,
  state TEXT NOT NULL DEFAULT 'prepared',
  response TEXT,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS wao_approval_expiry ON wao_approvals(expires_at);
CREATE TABLE IF NOT EXISTS wao_safety_rate (
  scope TEXT NOT NULL,
  window INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(scope,window)
);
