-- Migration for Google and GitHub sign-in (2026-12-08). Additive only: creates three new tables and
-- changes no existing table. Safe to run more than once. Apply to production D1 before deploying.
-- Google and GitHub sign-in (OAuth). One human identity per verified provider account; a verified email
-- shared by a Google and a GitHub account links both to the same identity. Only a SHA-256 of the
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
CREATE INDEX IF NOT EXISTS net_oauth_accounts_email ON net_oauth_accounts(email_hash);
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
  domain TEXT NOT NULL DEFAULT '',
  entity TEXT,
  created INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS net_oauth_logins_expiry ON net_oauth_logins(expires_at);
