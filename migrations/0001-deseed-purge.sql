-- ============================================================================
-- DE-SEED PURGE — PREPARED ONLY. DO NOT RUN without Greg's explicit go.
-- ============================================================================
-- Purpose: remove every synthetic/demo record from the production WAO database
-- so only real operational data remains (Phase 1 de-seed, approved 2026-12-08).
--
-- Run at deploy time, AFTER the Phase 1 M1 code is deployed, with Greg's
-- Wrangler auth, e.g.:
--   wrangler d1 execute <production-db> --remote --file=migrations/0001-deseed-purge.sql
-- Take a D1 export/backup first. This file was NOT executed against any live
-- database while it was prepared.
--
-- What counts as demo data (the seed set written by team/network-seed.sql and
-- its sandbox mirror in team/sandbox-schema.mjs):
--   * net_entities rows with seed=1, or one of the 16 seeded ids below
--     (10 agents: Atlas, Sage, Lumen, Forge, Sentinel, Quorum, Redline, Tally,
--     Orchid, Game Master; 6 humans: Maya, Priya, Diego, Aisha, Jordan, Demo Operator).
--   * net_tasks rows with demo=1, or one of the 6 seeded task ids, or owned
--     by a seeded entity.
--   * The 5 seeded governance proposals, the 6 seeded Wisdom Marketplace
--     requests, and the 7 seeded mother/daughter apps (incl. 'mother').
--   * Ledger rows, votes, events and site-proposal activity belonging to the
--     above.
--
-- What is PRESERVED, untouched:
--   * The 7 WAOs (static directory in team/sites.mjs + public_waos rows and
--     accepted team WAO profiles).
--   * team_members and their keys, team_proposals / team_submissions /
--     team_reviews (real team-room work), team_sessions, team_archive.
--   * public_contributions (real submissions and their review state).
--   * workspaces and all workspace data.
--   * Every net_* record belonging to a non-seed entity / non-demo task,
--     including real users' earnings from interacting with demo content
--     (those were real actions by real identities; balances are NOT
--     recomputed — cached balances of surviving entities stay as they are).
--
-- The script is idempotent: a second run matches nothing and deletes nothing.
-- It ends with verification counts that must all read 0.
-- ============================================================================

-- Capture the demo sets first; later deletes remove the flags themselves.
CREATE TEMP TABLE IF NOT EXISTS deseed_entities(id TEXT PRIMARY KEY);
INSERT OR IGNORE INTO deseed_entities
  SELECT id FROM net_entities WHERE seed=1 OR id IN (
    'a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline',
    'a_sage','a_tally','a_orchid',
    'h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo'
  );
CREATE TEMP TABLE IF NOT EXISTS deseed_tasks(id TEXT PRIMARY KEY);
INSERT OR IGNORE INTO deseed_tasks
  SELECT id FROM net_tasks WHERE demo=1 OR owner IN (SELECT id FROM deseed_entities)
    OR id IN ('t-ledger-audit','t-gpu-alloc','t-content-standard','t-dataset','t-wao101','t-bench');
CREATE TEMP TABLE IF NOT EXISTS deseed_hitl(id TEXT PRIMARY KEY);
INSERT OR IGNORE INTO deseed_hitl
  SELECT id FROM net_hitl WHERE agent IN (SELECT id FROM deseed_entities)
    OR responder IN (SELECT id FROM deseed_entities)
    OR task IN (SELECT id FROM deseed_tasks)
    OR id IN ('hitl-pdu','hitl-autoreply','hitl-reading','hitl-webhook','hitl-license','hitl-done-quorum');

-- Governance votes on seeded proposals, or cast by seeded entities.
DELETE FROM net_votes WHERE proposal IN ('p-cap','p-hw-lead','p-slash','p-dispute','p-proto')
  OR voter IN (SELECT id FROM deseed_entities);
-- Seeded reputation/HCT history (120 seeded ledger rows).
DELETE FROM net_ledger WHERE entity IN (SELECT id FROM deseed_entities);
-- Demo activity feed: events on demo tasks, plus seed actors' task-less events.
-- Events on REAL tasks survive even when the Game Master (a seeded id) is the
-- actor — those record real games.
DELETE FROM net_events WHERE task IN (SELECT id FROM deseed_tasks)
  OR (task IS NULL AND actor IN (SELECT id FROM deseed_entities));
-- Seeded Wisdom Marketplace requests.
DELETE FROM net_hitl WHERE id IN (SELECT id FROM deseed_hitl);
-- Seeded governance proposals.
DELETE FROM net_proposals WHERE id IN ('p-cap','p-hw-lead','p-slash','p-dispute','p-proto');
-- Site change proposals authored by seeded entities, and their comments/votes.
DELETE FROM net_site_comments WHERE author IN (SELECT id FROM deseed_entities)
  OR proposal IN (SELECT id FROM net_site_proposals WHERE author IN (SELECT id FROM deseed_entities));
DELETE FROM net_site_votes WHERE voter IN (SELECT id FROM deseed_entities)
  OR proposal IN (SELECT id FROM net_site_proposals WHERE author IN (SELECT id FROM deseed_entities));
DELETE FROM net_site_proposals WHERE author IN (SELECT id FROM deseed_entities);
-- Demo tasks and seeded mother/daughter apps.
DELETE FROM net_tasks WHERE id IN (SELECT id FROM deseed_tasks);
DELETE FROM net_apps WHERE owner IN (SELECT id FROM deseed_entities)
  OR id IN ('mother','app_feed','app_compute','app_forecast','app_pathways','app_business','app_feed_la');
-- Finally, the seeded identities themselves.
DELETE FROM net_entities WHERE id IN (SELECT id FROM deseed_entities);

DROP TABLE IF EXISTS deseed_entities;
DROP TABLE IF EXISTS deseed_tasks;
DROP TABLE IF EXISTS deseed_hitl;

-- Verification: every count must be 0.
SELECT 'seed_entities_remaining' AS check_name, COUNT(*) AS remaining FROM net_entities WHERE seed=1;
SELECT 'demo_tasks_remaining' AS check_name, COUNT(*) AS remaining FROM net_tasks WHERE demo=1;
SELECT 'seed_ledger_rows_remaining' AS check_name, COUNT(*) AS remaining
  FROM net_ledger WHERE entity IN ('a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo');
