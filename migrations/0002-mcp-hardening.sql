-- ============================================================================
-- MCP HARDENING SCHEMA — PREPARED ONLY. DO NOT RUN without Greg's explicit go.
-- ============================================================================
-- Companion to the Phase 1 MCP hardening/expansion milestone. Fresh databases
-- get this shape from team/participation.sql (and the sandbox mirror in
-- team/sandbox-schema.mjs); an existing production database needs these two
-- additive statements, applied at deploy time with Greg's Wrangler auth.
-- This file was NOT executed against any live database while it was prepared.
-- ============================================================================

-- Who submitted a public contribution, when they presented an identity key
-- (NULL for anonymous submissions). Reviewer != contributor is enforced
-- against this column.
ALTER TABLE public_contributions ADD COLUMN contributor TEXT;

-- Client idempotency keys for public contribution submissions: a retried
-- submission with the same key returns the original receipt instead of
-- creating a duplicate queue entry.
CREATE TABLE IF NOT EXISTS public_idempotency (
  key_hash TEXT PRIMARY KEY,
  payload_hash TEXT NOT NULL,
  receipt TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
