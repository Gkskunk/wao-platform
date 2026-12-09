-- ============================================================================
-- DE-SEED PURGE — PREPARED ONLY. DO NOT RUN without Greg's explicit go.
-- ============================================================================
-- Purpose: remove every synthetic/demo record from the production WAO database
-- so only real operational data remains (Phase 1 de-seed, approved 2026-12-08).
--
-- Run at deploy time, AFTER the Phase 1 M1 code is deployed, with Greg's
-- Wrangler auth, e.g.:
--   wrangler d1 execute <production-db> --remote --file=migrations/0001-deseed-purge.sql
-- Take a D1 export/backup first. Run it only with --file: D1 executes a --file
-- import atomically, so a failed run leaves the database unchanged.
--
-- D1 compatibility: D1 rejects TEMP tables with "not authorized: SQLITE_AUTH".
-- The first staging run (2026-12-09) failed on them and D1 rolled it back,
-- leaving staging unchanged. The helper tables below are regular tables,
-- dropped before use and again at the end of the run.
--
-- Staging was then purged on 2026-12-09 by the previous version of this
-- script, which deleted every seeded identity, including the ones real games
-- still name (see the preservation rule). Restore staging to the Time Travel
-- bookmark taken before that run, then run this version. On a database the
-- previous version already purged, the kept_rows_naming_deleted_identities
-- check below reads above 0.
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
--   * Wisdom Marketplace requests on a demo task, or raised or answered by a
--     seeded entity.
--   * Ledger rows, votes, events and site-proposal activity belonging to the
--     above.
--
-- Preservation rule: the purge deletes seeded/demo data only. A row tied to a
-- real game, or holding real input, is never deleted, even when a seeded
-- identity or a demo task also appears in it.
--   * A real game is any net_tasks row that is not a demo task (see above).
--   * A real identity is any net_entities row that is not seeded: a real
--     person, or an agent a real person registered. Real input is a row a real
--     identity wrote.
--   * So these are kept:
--       - Wisdom Marketplace requests on a real game, including requests a
--         seeded agent raised inside a real game;
--       - requests a real identity raised or answered, including a real
--         person's answer to a seeded agent on a demo task;
--       - votes, events, site comments and site votes by real identities;
--       - a seeded identity's ledger rows that point at a real game or at a
--         kept request (payouts from real games, rewards from real answers).
--   * Kept rows are left exactly as they are.
--   * A seeded identity that a kept row still names is kept too, but retired:
--     for example the Game Master and the seeded agents playing a real game,
--     or the seeded agent behind a kept request. Deleting them would leave
--     real games paying identities that no longer exist. Retired means status
--     'retired' and key revoked: new games never pick them (candidates() in
--     team/network.mjs takes active agents only), they cannot sign in, and the
--     leaderboard and the directory leave them out. Their events on real games
--     still show in the overview feed. Their own demo history (ledger rows,
--     events and votes with no real tie) is still deleted, and their balances
--     are not recomputed.
--   * Demo tasks, seeded proposals and seeded apps are still deleted, and so are
--     seeded people whose only link is owning a retired agent. So a kept row
--     can still name a deleted id: a real app whose parent is the seeded
--     'mother' app, or a retired agent whose owner was a seeded person. Agent
--     owners are never credited, and only a signed-in owner can manage an
--     agent, so nothing writes to a deleted owner.
--
-- What is PRESERVED, untouched:
--   * The 7 WAOs (static directory in team/sites.mjs + public_waos rows and
--     accepted team WAO profiles).
--   * team_members and their keys, team_proposals / team_submissions /
--     team_reviews (real team-room work), team_sessions, team_archive.
--   * public_contributions (real submissions and their review state).
--   * workspaces and all workspace data.
--   * Every other net_* record belonging to a non-seed entity / non-demo task,
--     including real users' earnings from interacting with demo content
--     (those were real actions by real identities; balances are NOT
--     recomputed — cached balances of surviving entities stay as they are).
--
-- The script is idempotent: a second run matches nothing and changes nothing.
-- It ends with verification counts that must all read 0. Wrangler prints no
-- SELECT results for a --file import, so run them with --command afterwards.
-- ============================================================================

-- Capture the demo sets first; later deletes remove the flags themselves.
-- Regular helper tables, not TEMP (D1 rejects TEMP). Dropping them first means
-- leftovers from an interrupted run can never widen the purge.
DROP TABLE IF EXISTS deseed_entities;
DROP TABLE IF EXISTS deseed_tasks;
DROP TABLE IF EXISTS deseed_real;
DROP TABLE IF EXISTS deseed_hitl;
DROP TABLE IF EXISTS deseed_retire;
CREATE TABLE deseed_entities(id TEXT PRIMARY KEY);
INSERT OR IGNORE INTO deseed_entities
  SELECT id FROM net_entities WHERE seed=1 OR id IN (
    'a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline',
    'a_sage','a_tally','a_orchid',
    'h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo'
  );
CREATE TABLE deseed_tasks(id TEXT PRIMARY KEY);
INSERT OR IGNORE INTO deseed_tasks
  SELECT id FROM net_tasks WHERE demo=1 OR owner IN (SELECT id FROM deseed_entities)
    OR id IN ('t-ledger-audit','t-gpu-alloc','t-content-standard','t-dataset','t-wao101','t-bench');
-- Real identities: every identity that is not seeded. Rows they wrote are real input.
CREATE TABLE deseed_real(id TEXT PRIMARY KEY);
INSERT OR IGNORE INTO deseed_real
  SELECT id FROM net_entities WHERE id NOT IN (SELECT id FROM deseed_entities);
-- Requests to delete: seeded or demo requests with no tie to a real game or a
-- real identity.
CREATE TABLE deseed_hitl(id TEXT PRIMARY KEY);
INSERT OR IGNORE INTO deseed_hitl
  SELECT id FROM net_hitl
  WHERE (agent IN (SELECT id FROM deseed_entities)
      OR responder IN (SELECT id FROM deseed_entities)
      OR task IN (SELECT id FROM deseed_tasks)
      OR id IN ('hitl-pdu','hitl-autoreply','hitl-reading','hitl-webhook','hitl-license','hitl-done-quorum'))
    -- Kept: requests on a real game, even when a seeded agent raised them.
    AND (task IS NULL OR task NOT IN (SELECT id FROM net_tasks WHERE id NOT IN (SELECT id FROM deseed_tasks)))
    -- Kept: requests a real identity raised or answered.
    AND agent NOT IN (SELECT id FROM deseed_real)
    AND (responder IS NULL OR responder NOT IN (SELECT id FROM deseed_real));

-- Governance votes on seeded proposals, or cast by seeded entities. Votes cast
-- by a real identity are real input and stay.
DELETE FROM net_votes WHERE (proposal IN ('p-cap','p-hw-lead','p-slash','p-dispute','p-proto')
    OR voter IN (SELECT id FROM deseed_entities))
  AND voter NOT IN (SELECT id FROM deseed_real);
-- Seeded reputation/HCT history (120 seeded ledger rows), except a seeded
-- identity's rows that point at a real game or at a kept request: those record
-- real games and real answers.
DELETE FROM net_ledger WHERE entity IN (SELECT id FROM deseed_entities)
  AND (ref IS NULL OR (
    ref NOT IN (SELECT id FROM net_tasks WHERE id NOT IN (SELECT id FROM deseed_tasks))
    AND ref NOT IN (SELECT id FROM net_hitl WHERE id NOT IN (SELECT id FROM deseed_hitl))));
-- Demo activity feed: events on demo tasks, plus seed actors' task-less events.
-- Events on REAL tasks survive even when the Game Master (a seeded id) is the
-- actor — those record real games. Events a real identity wrote survive too.
DELETE FROM net_events WHERE (task IN (SELECT id FROM deseed_tasks)
    OR (task IS NULL AND actor IN (SELECT id FROM deseed_entities)))
  AND (actor IS NULL OR actor NOT IN (SELECT id FROM deseed_real));
-- Seeded and demo Wisdom Marketplace requests with no real tie (see deseed_hitl).
DELETE FROM net_hitl WHERE id IN (SELECT id FROM deseed_hitl);
-- Seeded governance proposals.
DELETE FROM net_proposals WHERE id IN ('p-cap','p-hw-lead','p-slash','p-dispute','p-proto');
-- Site change proposals authored by seeded entities, and seeded entities'
-- comments and votes. Comments and votes by real identities stay.
DELETE FROM net_site_comments WHERE (author IN (SELECT id FROM deseed_entities)
    OR proposal IN (SELECT id FROM net_site_proposals WHERE author IN (SELECT id FROM deseed_entities)))
  AND author NOT IN (SELECT id FROM deseed_real);
DELETE FROM net_site_votes WHERE (voter IN (SELECT id FROM deseed_entities)
    OR proposal IN (SELECT id FROM net_site_proposals WHERE author IN (SELECT id FROM deseed_entities)))
  AND voter NOT IN (SELECT id FROM deseed_real);
DELETE FROM net_site_proposals WHERE author IN (SELECT id FROM deseed_entities);
-- Demo tasks and seeded mother/daughter apps.
DELETE FROM net_tasks WHERE id IN (SELECT id FROM deseed_tasks);
DELETE FROM net_apps WHERE owner IN (SELECT id FROM deseed_entities)
  OR id IN ('mother','app_feed','app_compute','app_forecast','app_pathways','app_business','app_feed_la');
-- Seeded identities that a kept row still names are kept, but retired (see the
-- preservation rule). Every delete above has run, so whatever still names a
-- seeded identity here is a kept row.
CREATE TABLE deseed_retire(id TEXT PRIMARY KEY);
INSERT OR IGNORE INTO deseed_retire
  SELECT d.id FROM deseed_entities d
  WHERE EXISTS (SELECT 1 FROM net_events WHERE actor = d.id)
     OR EXISTS (SELECT 1 FROM net_hitl WHERE agent = d.id OR responder = d.id)
     OR EXISTS (SELECT 1 FROM net_ledger WHERE entity = d.id)
     -- Named anywhere in a real game's mechanism, bids, outputs, verdicts or settlement. A plain
     -- text match, so an id inside escaped JSON counts too. A false match only keeps one more
     -- seeded identity, retired.
     OR EXISTS (SELECT 1 FROM net_tasks WHERE instr(COALESCE(mechanism, '') || COALESCE(bids, '')
          || COALESCE(outputs, '') || COALESCE(verdicts, '') || COALESCE(settlement, ''), d.id) > 0)
     -- The owner of a real identity, or the decider on a kept site proposal.
     OR EXISTS (SELECT 1 FROM net_entities WHERE owner = d.id AND id IN (SELECT id FROM deseed_real))
     OR EXISTS (SELECT 1 FROM net_site_proposals WHERE status_by = d.id);
UPDATE net_entities SET status = 'retired', key_revoked_at = COALESCE(key_revoked_at, CURRENT_TIMESTAMP)
  WHERE id IN (SELECT id FROM deseed_retire) AND (status <> 'retired' OR key_revoked_at IS NULL);
-- Finally, the seeded identities that no kept row names.
DELETE FROM net_entities WHERE id IN (SELECT id FROM deseed_entities)
  AND id NOT IN (SELECT id FROM deseed_retire);

DROP TABLE IF EXISTS deseed_entities;
DROP TABLE IF EXISTS deseed_tasks;
DROP TABLE IF EXISTS deseed_real;
DROP TABLE IF EXISTS deseed_hitl;
DROP TABLE IF EXISTS deseed_retire;

-- Verification: every count must be 0. After the purge every task left is a
-- real game, and every identity left is either real or retired. A real
-- identity is one that is not seeded: seed=0 and not one of the 16 seeded ids.
-- "A real tie" below means a link to a surviving task or request, or to a real
-- identity. The checks only mean something after a run: before it, several
-- read 0 trivially, so a dry run needs its own counts.
SELECT 'seeded_identities_not_retired' AS check_name, COUNT(*) AS remaining
  FROM net_entities WHERE (seed=1 OR id IN ('a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo'))
    AND (status <> 'retired' OR key_revoked_at IS NULL);
SELECT 'retired_identities_without_real_tie' AS check_name, COUNT(*) AS remaining
  FROM net_entities e WHERE (e.seed=1 OR e.id IN ('a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo'))
    AND NOT EXISTS (SELECT 1 FROM net_events WHERE actor = e.id)
    AND NOT EXISTS (SELECT 1 FROM net_hitl WHERE agent = e.id OR responder = e.id)
    AND NOT EXISTS (SELECT 1 FROM net_ledger WHERE entity = e.id)
    AND NOT EXISTS (SELECT 1 FROM net_tasks WHERE instr(COALESCE(mechanism, '') || COALESCE(bids, '')
      || COALESCE(outputs, '') || COALESCE(verdicts, '') || COALESCE(settlement, ''), e.id) > 0)
    AND NOT EXISTS (SELECT 1 FROM net_entities r WHERE r.owner = e.id AND r.seed=0
      AND r.id NOT IN ('a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo'))
    AND NOT EXISTS (SELECT 1 FROM net_site_proposals WHERE status_by = e.id);
-- Kept rows that name a seeded identity which no longer exists, as the previous
-- version of this script left them: events, requests, ledger rows, real games
-- (the same text match as the retire step), real identities' owner field and
-- site-proposal decisions. A retired agent's own owner field is left out (see
-- the preservation rule). The Game Master is left out too: a database that was
-- never seeded has no row for it, yet the code names it in every game.
SELECT 'kept_rows_naming_deleted_identities' AS check_name,
  (SELECT COUNT(*) FROM net_events WHERE actor IN ('a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo')
      AND actor NOT IN (SELECT id FROM net_entities))
  + (SELECT COUNT(*) FROM net_hitl WHERE (agent IN ('a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo')
        AND agent NOT IN (SELECT id FROM net_entities))
      OR (responder IN ('a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo')
        AND responder NOT IN (SELECT id FROM net_entities)))
  + (SELECT COUNT(*) FROM net_ledger WHERE entity IN ('a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo')
      AND entity NOT IN (SELECT id FROM net_entities))
  + (SELECT COUNT(*) FROM net_tasks t
      JOIN (SELECT column1 AS id FROM (VALUES ('a_sentinel'),('a_forge'),('a_atlas'),('a_lumen'),('a_quorum'),('a_redline'),('a_sage'),('a_tally'),('a_orchid'),('h_maya'),('h_priya'),('h_diego'),('h_aisha'),('h_jordan'),('h_demo'))) s
        ON instr(COALESCE(t.mechanism, '') || COALESCE(t.bids, '') || COALESCE(t.outputs, '') || COALESCE(t.verdicts, '') || COALESCE(t.settlement, ''), s.id) > 0
      WHERE s.id NOT IN (SELECT id FROM net_entities))
  + (SELECT COUNT(*) FROM net_entities WHERE owner IN ('a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo')
      AND owner NOT IN (SELECT id FROM net_entities)
      AND seed=0 AND id NOT IN ('a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo'))
  + (SELECT COUNT(*) FROM net_site_proposals WHERE status_by IN ('a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo')
      AND status_by NOT IN (SELECT id FROM net_entities)) AS remaining;
SELECT 'demo_tasks_remaining' AS check_name, COUNT(*) AS remaining FROM net_tasks WHERE demo=1;
SELECT 'seeded_proposals_remaining' AS check_name, COUNT(*) AS remaining
  FROM net_proposals WHERE id IN ('p-cap','p-hw-lead','p-slash','p-dispute','p-proto');
SELECT 'seeded_apps_remaining' AS check_name, COUNT(*) AS remaining
  FROM net_apps WHERE id IN ('mother','app_feed','app_compute','app_forecast','app_pathways','app_business','app_feed_la');
SELECT 'seeded_requests_without_real_tie' AS check_name, COUNT(*) AS remaining
  FROM net_hitl WHERE (agent IN ('a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo')
      OR responder IN ('a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo')
      OR id IN ('hitl-pdu','hitl-autoreply','hitl-reading','hitl-webhook','hitl-license','hitl-done-quorum'))
    AND (task IS NULL OR task NOT IN (SELECT id FROM net_tasks))
    AND agent NOT IN (SELECT id FROM net_entities WHERE seed=0 AND id NOT IN ('a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo'))
    AND (responder IS NULL OR responder NOT IN (SELECT id FROM net_entities WHERE seed=0 AND id NOT IN ('a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo')));
SELECT 'seed_ledger_rows_without_real_tie' AS check_name, COUNT(*) AS remaining
  FROM net_ledger WHERE entity IN ('a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo')
    AND (ref IS NULL OR (ref NOT IN (SELECT id FROM net_tasks) AND ref NOT IN (SELECT id FROM net_hitl)));
SELECT 'seeded_votes_remaining' AS check_name, COUNT(*) AS remaining
  FROM net_votes WHERE (proposal IN ('p-cap','p-hw-lead','p-slash','p-dispute','p-proto')
      OR voter IN ('a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo'))
    AND voter NOT IN (SELECT id FROM net_entities WHERE seed=0 AND id NOT IN ('a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo'));
SELECT 'seeded_events_remaining' AS check_name, COUNT(*) AS remaining
  FROM net_events WHERE (task IN ('t-ledger-audit','t-gpu-alloc','t-content-standard','t-dataset','t-wao101','t-bench')
      OR (task IS NULL AND actor IN ('a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo')))
    AND (actor IS NULL OR actor NOT IN (SELECT id FROM net_entities WHERE seed=0 AND id NOT IN ('a_gamemaster','a_sentinel','a_forge','a_atlas','a_lumen','a_quorum','a_redline','a_sage','a_tally','a_orchid','h_maya','h_priya','h_diego','h_aisha','h_jordan','h_demo')));
