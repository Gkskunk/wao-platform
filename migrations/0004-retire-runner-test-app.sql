-- ============================================================================
-- RETIRE RUNNER TEST APP — PREPARED ONLY. DO NOT RUN without Greg's explicit go.
-- ============================================================================
-- Companion to Game of Intentions PR 5 (Mother App registration + onboarding).
-- Retires the placeholder "Runner Test App" (staging app_cd705e3d38, production
-- app_7115658ad7) once Game of Intentions ships as the first real daughter app
-- under the Mother App.
--
-- Preservation rule: keeps the row intact so historical task references are
-- never broken; marks status = 'retired' and revokes key_hash = NULL so it is
-- hidden from GET /api/net/apps, excluded from overview counts, refused at
-- app-key authentication, and refused as a spawn parent.
--
-- Idempotent and D1-safe (no TEMP tables). NOT executed when PR 5 merges.
-- ============================================================================

UPDATE net_apps
SET status = 'retired', key_hash = NULL
WHERE name = 'Runner Test App'
  AND kind = 'custom'
  AND description = 'test'
  AND (status != 'retired' OR key_hash IS NOT NULL);

-- Verification (should return remaining = 0)
SELECT 'active_runner_test_apps' AS check_name, COUNT(*) AS remaining
FROM net_apps
WHERE name = 'Runner Test App'
  AND kind = 'custom'
  AND description = 'test'
  AND status != 'retired';
