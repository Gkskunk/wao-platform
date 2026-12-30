# D1 schema and migrations at 9f6a55b

Bootstrap schema files (fresh database), in the order applied to the local D1 for Phase 0:

| Order | File | Role | Applied locally |
|---|---|---|---|
| 1 | team/schema.sql | team room (6 tables) | yes |
| 2 | team/participation.sql | public participation (4 tables) | yes |
| 3 | team/workspaces.sql | workspaces (5 tables incl. FTS5 workspace_chunks) | yes |
| 4 | team/network.sql | network, ledger, Google/GitHub sign-in tables | yes |
| 5 | team/ledger.sql | one-time additive ledger/registration migration (ADD COLUMN) | yes, once |
| 6 | team/network-seed.sql | demo seed data (no tables) | yes (demo seed, local only) |
| 7 | team/site-proposals.sql | site proposals (3 tables) | yes |
| 8 | team/intentions.sql | Game of Intentions (3 tables) | yes |
| 9 | team/safety.sql | safety (4 tables) | yes |

Migration files for EXISTING databases (repo marks 0001-0005 "PREPARED ONLY. DO NOT RUN without Greg's explicit go"):

| File | Purpose | Applied locally |
|---|---|---|
| migrations/0001-deseed-purge.sql | removes synthetic demo records | no (purge; not needed for a fresh local DB; marked do-not-run) |
| migrations/0002-mcp-hardening.sql | additive shape already in team/participation.sql for fresh DBs | no (fresh DB already has the shape) |
| migrations/0003-game-of-intentions.sql | additive shape already in team/intentions.sql | no (fresh DB already has the shape) |
| migrations/0004-retire-runner-test-app.sql | retires a placeholder app row | no (data change; marked do-not-run) |
| migrations/0005-public-review.sql | additive shape already in team/participation.sql | no (fresh DB already has the shape) |
| team/migrations/2026-12-08-oauth-signup.sql | 3 Google/GitHub sign-in tables, already in team/network.sql | no (fresh DB already has the tables) |

Result on the local D1: 41 sqlite tables = 36 application tables + 5 FTS5 shadow tables
(workspace_chunks_config, _content, _data, _docsize, _idx). 26 indexes, 3 triggers.
See d1/schema-dump.sql.

Whether every migration is applied on live staging or production was NOT checked (no remote access used).
