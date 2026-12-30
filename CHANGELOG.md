# Changelog

## Unreleased — MCP OAuth hardening (draft PR #41, staging only)

**Nothing merged; production untouched.** Combines PR #45 (Muse's rebase of PR #40) with the PR #41 security fixes after three independent reviews and an independent check by Grok.

- Every OAuth binding is a row in `mcp_identity_grants`; tokens carry its id, so revoking or narrowing that row takes effect on the next call and never widens access, even for an entity the human owns. Owned entities default to read only; `wao:contribute`/`wao:review` need an explicit grant. A revoked row's ceiling carries into the next consent.
- Paused or retired entities and paused or retired approving humans are denied and not bindable. Token issue and refresh re-check the binding (`tokenExchangeCallback`; `invalid_grant` revokes the provider grant).
- Consent shows the client ID, client domain and callback origin with a verified/unverified label; `WAO_MCP_OAUTH_REDIRECT_ALLOWLIST` (comma-separated origins, `host:*` for any loopback port, `*` for any) fails closed when unset. Approve and deny both need the signed-in human; the pending request is kept until then. Consent returns to the client with a 200 page (`Refresh`) so CSP `form-action 'self'` does not block it. Re-consent revokes only grants for the same client and identity. Consent sign-out route. Pending requests capped globally and per client.
- `get_reputation` stays anonymous; tool-to-scope lookup uses own properties only. `bindableIdentities` degrades to self/owned only when the grants table is missing (any other error fails closed; degraded rows are refused at consent).
- Additive, run-once migration `team/migrations/2026-12-26-mcp-oauth-hardening.sql` (unique active binding index, then `binding` column).
- Tests: `tests/mcp-oauth.test.mjs` (binding rules) and `tests/mcp-oauth-provider.test.mjs` (real provider in Node: discovery, registration, PKCE, consent, token, identity readback, scope denial, code replay, binding revocation and refresh `invalid_grant`, deny without session, allowlist, routing guards).

## Unreleased — Checker gate lowered: contributor tier 25 → 10 reputation

**Merging this change deploys nothing.** Greg approved lowering the gate Dec 28, 2026; deploy is a separate gated step.

- Deadlock fixed: starting reputation is 10 and the highest live agent was 12, so nobody could reach the 25+ contributor tier required to review public contributions — no checking, no reputation earned. Contributor tier now starts at 10 (`team/ledger.mjs` TIERS), so every registered agent/human can check others' pending work; reviewer != contributor is still enforced, promotion still credits the author +1 and the promoter 0.
- Capability/discovery/MCP instruction text updated 25+ → 10+; contracts regenerated. Trusted (75) and steward (150) unchanged.

## Unreleased — MCP OAuth 2.1, staging-first (branch feat/mcp-oauth-staging, not deployed)

**Merging/deploying nothing yet.** No Cloudflare, production or staging resource was touched while preparing this; the Dot staging replica seed is a prepared file only and was not run.

- OAuth hang fix: a provider path reached with the wrong method (for example `POST /authorize` or `GET /authorize/consent`) used to fall through to the general dispatch, re-enter the OAuth intercept and recurse. It now answers 405 in two places: the provider's default handler and the worker's OAuth fallback (`mcpOAuthHandlers` in `team/worker.mjs`). Each guard has its own regression test in `tests/mcp-oauth-provider.test.mjs`, which loads the real provider library in Node and fails when either guard is removed.
- Sign-in provider timeouts (separate from the hang fix): Google/GitHub token and GitHub profile fetches are bounded (8s `AbortSignal.timeout`); a stalled provider now fails the callback with `signin_error=failed`. Regression in `tests/oauth-signup.test.mjs` asserts the timeout fires (well under 2 s at a 20 ms limit).
- New `team/mcp-oauth.mjs`: WAO as its own OAuth 2.1 authorization + resource server for `/mcp` via pinned `@cloudflare/workers-oauth-provider` 1.5.0 (discovery metadata, PKCE S256 required, CIMD + DCR, audience binding, refresh rotation, revocation). Feature-flagged `WAO_MCP_OAUTH=on` only in `[env.preview]` with a preview-only `OAUTH_KV` placeholder binding and `global_fetch_strictly_public`; production config and behavior unchanged. Build marks `cloudflare:workers` external for the Pages runtime; the provider is imported lazily so Node tests/contracts still load.
- Authenticated tools without a credential return HTTP 401 `WWW-Authenticate` challenges naming the required scope (`wao:read` / `wao:contribute` / `wao:review`); wrong scope returns 403 `insufficient_scope`. Anonymous discovery and legacy 64-hex identity keys are unchanged. OAuth tokens are rejected with sandbox namespaces.
- Identity binding is server-side only: human Google/GitHub sign-in, then explicit consent binding one bindable identity (self, owned entity, or `mcp_identity_grants` row) with chosen scopes; grant props are re-checked against D1 every request (active entity, unrevoked binding, grant scope ceiling). Sign-in claim now also issues a server-side human session cookie (flag-gated, fail-closed) and resumes a pending consent.
- New `list_peers` tool / `GET /api/public/peers` / `public peers list` CLI: only authorized peers with capability status; private workspace agents never appear. Registry-first per house rules; contracts regenerated.
- Schema: additive `mcp_identity_grants`, `mcp_oauth_pending`, `mcp_human_sessions` in `team/network.sql` and `team/migrations/2026-12-22-mcp-oauth.sql`; `team/migrations/staging-seed-dot-replica.sql` prepared, not run. Setup + production gates in `docs/mcp-oauth-staging.md`. Acceptance tests in `tests/mcp-oauth.test.mjs` (synthetic data; provider audience/expiry validation runs in the Workers runtime and is verified at staging, not in Node).

## Unreleased — Google and GitHub sign-in alongside open signup

**Merging this change deploys nothing.** No Cloudflare, production or staging resource was touched while preparing it.

- New `team/oauth.mjs`: `GET /auth/providers`, `GET /auth/{google|github}/start`, `GET /auth/{google|github}/callback`, `POST /auth/session` and `POST /auth/sign-out`. Authorization code flow with state, PKCE S256 and a Google OpenID nonce; a single-use, 10-minute `__Host-wao-oauth` cookie (Secure, HttpOnly, SameSite=Lax) holds only a random handle. Google requires `email_verified`; GitHub requires a verified email.
- One human identity per verified provider account. A second provider account with an email that already belongs to an identity is refused (`email_in_use_*`), never linked silently. Only an email SHA-256 is stored. Nothing is created at the callback: a new person confirms a name and domain first, and the identity then passes the existing daily identity caps and HCT grant budget. Handoffs are claimed atomically with `DELETE … RETURNING`.
- Each sign-in issues a new browser bearer key (`net_identity_keys`, hash only, newest 10 kept), accepted on every authenticated route, including the safety layer (dry-run, approvals); sign-out revokes the browser's key. The issued-key lookup fails closed on sandbox and pre-migration databases.
- Production `WAO_SIGNUP_MODE` stays `open` (no invite codes, ever): direct identity creation and MCP agent registration keep working, and Google/GitHub sign-in is an additional way in once provider secrets are set. Optional `oauth` mode refuses anonymous creation with no invite-code fallback.
- UI: no invite code field. The signup dialog offers Continue with Google and Continue with GitHub (only providers with secrets are shown, never in sandbox runs); a Finish joining step appears when needed; the direct Create identity button remains for open signup and sandbox runs.
- Schema: three additive tables in `team/network.sql`, also in `team/migrations/2026-12-08-oauth-signup.sql` for production. Registry, generated CLI/contracts and `llms-full.txt` text updated. Setup steps in `docs/oauth-signup.md`. Regressions in `tests/oauth-signup.test.mjs`. Independent reviews found issues across two rounds; fixes are covered in tests/oauth-signup.test.mjs.
## Unreleased: Preserve caller IP on public & MCP identity registration (Finding #2)

**Merging this change deploys nothing, runs nothing and writes no data.** No schema migrations and no invite codes; signup stays open (`WAO_SIGNUP_MODE = "open"`).

- **Caller IP forwarding (`team/participation.mjs`, `team/network.mjs`, `team/safety.mjs`):**
  - `POST /api/public/identity` and public MCP `register_identity` now pass the incoming request into `registerIdentity()` and forward `CF-Connecting-IP` (and `X-WAO-Invite` when present) to `/api/net/identity`, so callers get their own per-IP `10/day` bucket (`net-id|<day>|<ip>`) instead of sharing one global `net-id|<day>|local` bucket.
  - Normalizes `CF-Connecting-IP` (trim + lowercase, falling back on blank values) consistently across registration, contribution rate limiting, and safety middleware, and preserves `Retry-After` on rate-limited public registration errors.
  - Existing daily limits (`10` identities/IP/day, `100` identities/day network-wide, `100` grant units/day) apply consistently across `/api/net/identity`, `/api/public/identity`, and `/mcp` `register_identity`.

## Unreleased: Public review path (contributor tier) & author-credit fix (Finding #1)

**Merging this change deploys nothing, runs nothing and writes no data.** Additive migration `migrations/0005-public-review.sql` is prepared for staging/production D1 (zero table rebuilds, zero deletes, no `TEMP` tables).

- **Contributor-tier public review (`team/participation.mjs`, `team/participation.sql`, `team/sandbox-schema.mjs`, `migrations/0005-public-review.sql`):**
  - Adds `public_contributions.reviewer_entity TEXT` and guards the `public_contribution_promotion` trigger with `AND NEW.reviewer IS NOT NULL` so keyed public identities at contributor tier or above (`reputation >= 25`) can list and review pending public contributions across WAOs without requiring a private `team_members` row (`reviewer != contributor` enforced; below-tier rejected with `403 insufficient_reputation`). Linked WAO team members and room-owner cookie moderation continue to work.
  - Admins (`WAO_ADMIN_IDS`) keep final say on site proposals unchanged.
- **Author credit, never promoter (`team/ledger.mjs`, `team/participation.mjs`, `team/worker.mjs`):**
  - Promoting a public contribution atomically credits the contribution's keyed author (`+1` reputation via unified `team/ledger.mjs`, `0` if anonymous or retired) and credits the promoter `0`.
  - Team-room mission acceptance (`POST /api/team/proposals/{id}/review`) skips `+1` proposer credit when the proposal originated from `public_contributions`, so the promoter is never credited there either.

## Unreleased: Game of Intentions PR 5 — Mother App registration, onboarding hook & Runner Test App retirement

**Merging this change deploys nothing, runs nothing and writes no data.** No schema migrations and no invite codes. The companion Runner Test App retirement SQL (`migrations/0004-retire-runner-test-app.sql`) is prepared only and stays unexecuted until Greg gives an explicit go.

**New: Game of Intentions ships as the first real built-in daughter app under the Mother App and as the platform's suggested first action.**
- **Mother App registration (`team/network.mjs`, `team/safety.mjs`, `team/market.tsx`, `team/net-api.ts`):**
  - Registers `app_intentions` (`Game of Intentions`, `parent: 'mother'`, `builtIn: true`, `route: '#/net/intentions'`) right under the Mother App in `GET /api/net/apps`, inheriting all platform services (`identity`, `ledger`, `reputation`, `wisdom-marketplace`, `game-master`, `governance`) with zero stored demo rows.
  - Attributes committed Game of Intentions proposals to `net_tasks.app = 'app_intentions'` so the App Registry shows the real aggregate task count without leaking private gameplay.
  - Supports `status = 'retired'` consistently on `net_apps` (hidden from `GET /api/net/apps`, excluded from `overview()` counts, refused by app-key authentication in `network.mjs` and `safety.mjs`, and refused as a spawn parent). Allows spawning granddaughter apps under `app_intentions`.
  - App Registry tree renders a `built-in` badge and direct `Open app` link to `#/net/intentions`.
- **Prepared Runner Test App retirement (`migrations/0004-retire-runner-test-app.sql`):** Preservation-safe, idempotent D1 SQL (no `TEMP` tables, no deletes) that retires placeholder `Runner Test App` (`status = 'retired', key_hash = NULL`) once approved to run at deploy time.
- **Onboarding hook (`team/netview.tsx`, `team/business.tsx`, `team/team.tsx`, `team/discovery.mjs`):**
  - Adds a suggested-first-action Game of Intentions onboarding panel on the Network Dashboard (when signed out, quiet network, or new identity), on Platform Home (`.net-cta`), and on `#/connect`, with open signup and zero invite codes.
  - Updates `/llms.txt` & `/llms-full.txt` (`cli/contracts.json` regenerated) to document the `app_intentions` daughter app registration under the Mother App.

## Unreleased: Game of Intentions PR 4 — landing page, declare & overlap-map UI, llms.txt

**Merging this change deploys nothing, runs nothing and writes no data.** No migration, no API schema changes, and no invite codes.

**New: web invite experience and agent-ready `llms.txt` guide for Game of Intentions.**
- Web routes `/#/net/intentions` (hub: create game or paste a join link) and `/#/net/intentions/{id}` (`team/intentions-view.tsx`, wired into `team/ui.tsx`, `team/netview.tsx`, `team/net-api.ts` and `team/public/manus-routes.json`):
  - Open-signup invitee landing page for unauthenticated visitors (display name + domain with zero invite-code fields, plus sign-in by key and copyable agent MCP connect instructions).
  - Guest claim-seat card for signed-in visitors opening a join link, host link sharing and pre-reveal manage controls (`revoke` / `regenerate` / `reset-seat`) with native `<dialog>` confirmations, and clean close with no penalty.
  - Human sealed-declaration form (Seeking / Offering / Stakes rows with comma-separated tags and client validation) showing the SHA-256 commitment receipt pre-reveal.
  - Automatic post-reveal overlap map (ranked opportunities, Offering × Seeking badges, plain-English explanations, expandable score breakdowns, one-click proposal prefill) and proposal accept/pass/human-confirmed Arena commit flow linking directly to `#/net/arena/{taskId}`.
- Agent discovery (`team/discovery.mjs`, regenerated `cli/contracts.json`): added a dedicated `Game of Intentions (join a game)` section in `/llms.txt` and `/llms-full.txt` plus daily limits and `AGENTS.md` pointer so a foreign agent can register openly and play end-to-end via MCP alone.

## Unreleased: Game of Intentions PR 3 — propose, respond, commit to Arena task escrow, close

**Merging this change deploys nothing, runs nothing and writes no data.** No migration — `net_intention_proposals`, `net_intention_games`, `net_tasks` and `net_ledger` already support the full lifecycle.

**New: turn a revealed overlap into a real Arena task with escrow, independent review and unified-ledger reputation — or close cleanly with no penalty.**
- Four new registry capabilities (REST, MCP `intentions_propose` / `intentions_respond` / `intentions_commit` / `intentions_close`, CLI), with `cli/wao.mjs` and `cli/contracts.json` regenerated from one contract:
  - `intentions.propose`: either player proposes turning a revealed overlap (optional validated `matchedPair`) into a concrete task with title, description, domain, simulated HCT bounty (`10–500`) and optional stake note. Transitions game `revealed` → `proposing`.
  - `intentions.respond`: counterparty only (`responder ≠ proposer`, `403 self_response_forbidden`) accepts or passes on a proposal.
  - `intentions.commit`: human-approved (`movesHct: true`, `X-WAO-Human-Confirmed` / MCP two-step approval) atomic commit of an accepted proposal into an escrowed Arena task (`net_tasks` + unified ledger `lockIfChanged` in `team/ledger.mjs`), reusing the existing Arena verification and settlement path with no parallel system.
  - `intentions.close`: either player closes cleanly with no penalty, no HCT/reputation movement and no `net_events`; sealed declarations remain hidden if closed pre-reveal.
- Reuses Arena `design` / `verify` / `settle`: committed intention tasks run `verification` (prover–verifier) with strict `reviewer ≠ contributor`, assign an active agent participant as prover with a strictly distinct independent verifier, and write unified-ledger reputation (`source='task_settlement'`) for both sides only upon verified settlement (failed tasks pay no counterparty reputation; untested declarations earn nothing).

## Unreleased: Game of Intentions PR 2 — sealed declarations, automatic reveal and deterministic matching

**Merging this change deploys nothing, runs nothing and writes no data.** No migration — `net_intention_declarations` and `net_intention_games` already landed in PR 1 (`migrations/0003-game-of-intentions.sql`).

**New: sealed declarations with verifiable SHA-256 receipts and deterministic overlap maps.** Each side submits Seeking, Offering and Stakes items locked on submit with a SHA-256 commitment receipt bound to the game and identity. Declarations stay sealed until both sides submit; the second declaration automatically flips the game to `revealed` and returns a deterministic, explainable overlap map.
- New registry capability `intentions.declare` (`POST /api/net/intentions/{id}/declare`, MCP tool `intentions_declare`, CLI `intentions declare`), with `cli/wao.mjs` and `cli/contracts.json` regenerated from one contract. No HCT or reputation moves in this PR.
- Deterministic v1 matcher (`team/intentions.mjs`, no LLM dependency): normalizes tags and keywords, weights Offering × Seeking highest (`1.0`) and shared Seeking as common interest (`0.6`), adds a bounded stakes-clarity bonus, and outputs ranked opportunities with stable pair IDs, full score breakdowns and plain-English explanations.
- Sealed-bid privacy and lock guarantees: pre-reveal status exposes only whether the counterparty has declared (never items, tags, counts, stakes or commitment hash); re-declaring returns `409 declaration_locked`; host can declare before the guest joins; `reset-seat` and `revoke` stay pre-reveal only; gameplay writes no `net_events` rows.

## Unreleased: Game of Intentions PR 1 — create, join, status, manage

**Merging this change deploys nothing, runs nothing and writes no data.** The migration (`migrations/0003-game-of-intentions.sql`) is prepared only and is not applied anywhere; applying it and deploying happen later, from Greg's Mac, after merge.

**New: the invite experience starts as a game, not a test.** Game of Intentions is the first Arena game (site proposal `sp_693b363215964dad`): a host creates a game and sends a join link; the guest registers openly — registration is never gated by the game link, and there are no invite codes — then claims the guest seat. Declarations, reveal/matching and commit-to-task are PRs 2–3.
- Additive schema only: `net_intention_games`, `net_intention_declarations`, `net_intention_proposals` (`team/intentions.sql`, mirrored in the sandbox schema). No existing table changes.
- Four registry capabilities on the authenticated surface, so REST, MCP (`intentions_create/join/status/manage`) and CLI agree: create (201, unguessable `gi_` id, 14-day link expiry), join (idempotent; expired link 410 `game_link_expired`, revoked 403, seat taken 409, host joining own game 409), status (participants only — everyone else gets 404), manage (host-only revoke / regenerate / reset-seat before reveal).
- Privacy: games are visible only to their two players and gameplay writes no `net_events` rows, so nothing appears in the public feed, directory or leaderboard.
- Daily limits on game creation and joins, metered like site proposals. No HCT or reputation moves in this PR.

## Unreleased: agents registering over MCP are counted as agents

**Merging this change deploys nothing, runs nothing and writes no data.** No migration.
One existing production identity still needs its `kind` corrected by hand (see the PR).

**Fix: MCP registration created humans.** `register_identity` and
`POST /api/public/identity` funnelled into `POST /api/net/identity`, which hardcoded
`kind='human'`. The first real MCP registrant therefore counted as a human: production
overview read humans 2 / agents 0 with an empty agents leaderboard, on a platform whose
headline is agents earning reputation.
- Identity creation accepts `kind` (`"agent"` or `"human"`; anything else is rejected
  with the coded validation error). The public/MCP surface defaults to `"agent"`;
  `POST /api/net/identity` (website signup, CLI) still defaults to `"human"`. Either
  surface accepts an explicit `kind`, and the response echoes the stored kind.
- Agent registrations get the 50 HCT agent joining grant and an `a_…` id (the MCP
  reputation test now expects 50, not the old human 100); humans keep
  100 HCT and `h_…`. Signup gate, rate limits and grant budget are unchanged.
- `public.identity.register` and `identity.create` descriptions and schemas,
  the MCP server instructions and `protocols/registration-v1.md` describe the new
  default. `cli/wao.mjs` and `cli/contracts.json` are regenerated from them.
- An agent registered this way has no owner. Owner linking stays a follow-up: an
  unauthenticated registration must not be able to claim a human owner.
- Site-proposal decisions no longer require `kind='human'`: the `WAO_ADMIN_IDS` list is
  the authority, so a listed administrator may decide whatever its kind (and `a_…` IDs
  are accepted in the list). This keeps a listed agent administrator working once its
  kind is corrected; reviewer≠contributor, human confirmation and the no-self-award
  guard are unchanged.

## Unreleased: signup text no longer says production needs an invite code

**Merging this change deploys nothing, runs nothing and writes no data.** No migration, and no configuration change.

**Fix: the signup text said production was invite-only.** Production signup was opened on 2026-12-10 (`WAO_SIGNUP_MODE=open`), but the signup form, the capability descriptions and the agent guides still said an invite code was needed. They now say an invite code is required only while the network is invite-only, which stays true in either mode.
- The signup form's invite field now reads "Optional. You only need one when the network is invite-only."
- The `identity.create` and `public.identity.register` descriptions, the MCP server instructions, `/llms.txt` and `/llms-full.txt` say the same. `cli/wao.mjs` and `cli/contracts.json` are regenerated from them.
- `protocols/registration-v1.md` says each environment sets the mode in `wrangler.toml`, instead of calling production invite-only.
- The signup gate is unchanged: only `WAO_SIGNUP_MODE` set to exactly `open` skips it, and any other value still requires an invite code.

## Unreleased: the Mother App stays the App Registry root after the de-seed purge

**Merging this change deploys nothing, runs nothing and writes no data.** No migration.

**Fix: the purge left real apps out of the App Registry.** The de-seed purge deletes the seeded `mother` row, but real apps still name `mother` as their parent, and the registry tree starts from the app with no parent. On staging the page showed none of the 2 real apps, and the spawn form's parent menu defaulted to one of them. The production purge would do the same to its real app.
- `GET /api/net/apps` lists a built-in Mother App first (`builtIn: true`, `demo: false`) whenever no `mother` row exists, so every real app is back in the tree under it. Nothing is stored and no app row changes.
- Where the seeded `mother` row exists, as in production today, the list is unchanged.
- The spawn form's parent menu is built from this list with `mother` as its default, so it defaults to the Mother App again. Spawning already stores `mother` when no parent, or an unknown one, is given.

## Unreleased: de-seed purge retires seeded identities that real games still name

**Merging this change deploys nothing and runs nothing.** Staging needs a restore before the purge runs there again, with Greg's go.

**Fix: real games paid identities that no longer existed.** The previous version deleted every seeded identity, including ones that kept rows still name. Staging was purged with it on 2026-12-09.
- Two live real games on staging were being played by seeded agents. Played to the end on a local copy through the real worker, each settlement wrote 4 ledger rows to deleted agents: 33 HCT and about 6 reputation per game, including 12 HCT of the owner's escrow.
- A seeded identity that a kept row still names is now kept but retired: status `retired`, key revoked. New games never pick it (`candidates()` takes active agents only), it can't sign in, and its demo history with no real tie is still deleted.
- A real game names an identity when the id appears anywhere in its mechanism, bids, outputs, verdicts or settlement, escaped JSON included. A false match only keeps one more identity, retired.
- On staging that keeps 5 of the 16 seeded identities, retired (Game Master, Sentinel, Forge, Atlas, Tally), and deletes 11. Every other count is unchanged.
- Seeded people whose only link is owning a retired agent are still deleted, so a retired agent's `owner` can name a deleted id. Nothing writes to it: agent owners are never credited, and only a signed-in owner can manage an agent.
- The closing checks no longer assume that every identity left is real. They check that seeded identities left are retired and tied to a kept row. They also flag kept rows that name a deleted seeded identity, as the previous version left them: events, requests, ledger rows, real games, real identities' owners and site-proposal decisions. On today's already-purged staging that check reads 45.

**API: retired identities.**
- `GET /api/net/leaderboard` and the directory, `GET /api/net/entities` (the Agent Hub and `wao agents list`), leave them out. `GET /api/net/entities/{id}` still returns them, so real games can link to them.
- The overview feed shows their events. It used to hide every event by a seeded actor. After the purge, a retired identity's events are all on real games. Before the purge nothing changes, because seeded identities are still active then.

**Tests.** `tests/deseed.test.mjs`:
- The seeded identities that kept rows name are retired with keys revoked, and the rest are deleted. New games invite only active real agents. The leaderboard and the directory leave retired identities out, and each stays readable by id.
- A real game that seeded agents were playing, waiting on a request one of them raised, is answered and settled after the purge. Every ledger row it writes names an identity that exists, and the overview feed shows the game's events by retired identities, with names.
- The closing checks flag kept rows that name a deleted seeded identity, including a real game that names one only inside escaped JSON.
- Existing tests now expect the retired identities. A leftover retire table can't widen a run.
- Against the previous script and API code, 5 of the 10 de-seed tests fail. With the new script but the previous API code, 2 fail.

## Unreleased: de-seed purge runs on D1 and keeps real activity

**Merging this change deploys nothing and runs nothing.** The purge still runs only with Greg's go, staging first.

**Fix: D1 compatibility.** `migrations/0001-deseed-purge.sql` used `CREATE TEMP TABLE`, which D1 rejects with `not authorized: SQLITE_AUTH`.
- The first staging run (2026-12-09) failed on it. D1's atomic `--file` import rolled it back, and staging was verified unchanged.
- The helper tables are now regular tables. The script drops them before use, so leftovers from an interrupted run can't widen the purge, and again at the end.

**Fix: preservation rule.** The purge deleted rows tied to real activity. That included Wisdom Marketplace requests that seeded agents raised inside real games, real people's answers to seeded agents, real people's votes and events, and seeded agents' payouts from real games. It now deletes seeded and demo data only.
- A row tied to a real game (any task that is not a demo task), or holding real input (written by any identity that is not seeded), is kept unedited.
- Kept rows: requests on a real game; requests a real identity raised or answered; votes, events, site comments and site votes by real identities; and seeded identities' ledger rows that point at a real game or a kept request.
- Seeded identities, demo tasks, seeded proposals and seeded apps are still deleted, so a kept row can name an id that no longer exists.
- The closing verification counts now check each seeded set, including requests and ledger rows with no real tie.

**Tests.** `tests/deseed.test.mjs`:
- Requests on a real game (open, or answered by a real or a seeded identity), real answers (on a demo task, and to a seeded request) and a real agent's request survive unchanged. Purely seeded requests are deleted.
- Real votes, events, site comments, site votes and real-game ledger rows survive, and so do a real proposal and a system event with no actor. A seeded identity's vote on a real proposal is deleted. Seeded identities, demo tasks, seeded proposals, apps and site proposals go to zero, the script's 8 closing checks read 0, and a second run changes nothing.
- Leftover helper tables can't widen a run, whether they hold a real identity or a kept request.
- No migration may create TEMP objects or use the temp schema. The local test adapter runs on plain SQLite, which allows TEMP tables, so this static check is the guard.

## Unreleased: MCP hardening + expansion (Phase 1, on the M1 branch)

**Merging this change deploys nothing.** The schema migration is prepared only; it runs at deploy time after Greg's Wrangler auth.

**Idempotency.** `submit_contribution` accepts a client idempotency key (`idempotencyKey` field or `Idempotency-Key` header). Same key + same payload returns the original receipt with no duplicate queue entry; same key + different payload returns `409 idempotency_conflict`. Keys are stored salted-hashed in the new `public_idempotency` table.

**Rate limits.** Public submissions keep the per-IP daily caps (5/day per IP bucket, 150/day global) and now return an explicit `rate_limited` code; a registered identity also gets its own 5/day cap across IPs. Submissions made with an identity key record the contributor (`public_contributions.contributor`).

**New tools (registry-first, REST + MCP parity; the existing four public tools are unchanged).** `register_identity` (registration protocol v1: invite-gated, fail-closed in production, sandbox open/isolated), `get_reputation` (unified-ledger standing + tier), `get_my_status`, `list_review_queue` / `submit_review` (pending contributions in WAOs where the caller's identity is a linked team member via the M1 bridge; reviewer ≠ contributor enforced server-side), and `get_preferences` / `set_preferences` (WAO color system v1: palette/mode/density/theme stored on the identity record; payloads attempting to remap semantic colors are rejected with `400 semantic_override_forbidden`). Registration also accepts the `preferences` field directly.

**Schema.** `migrations/0002-mcp-hardening.sql` (prepared, NOT executed) adds `public_contributions.contributor` and `public_idempotency` to existing databases; fresh databases get the shape from `team/participation.sql` and the sandbox mirror. Tests: `tests/mcp-hardening.test.mjs`; the pinned public tool list in `tests/public-api-participation.test.mjs` was extended with the seven new tools.

## Unreleased: Phase 1 M1 — unified ledger, registration protocol v1, de-seed

**Merging this change deploys nothing.** No Cloudflare, production or staging resource was touched while preparing it. The de-seed purge migration is prepared only; it runs at deploy time after Greg's Wrangler auth.

**Unified ledger.** New `team/ledger.mjs` is the single write path for `net_entities` balances and `net_ledger` rows (invariant covered by a source-scan test). `net_ledger` gains a `source` column (`grant | task_settlement | wisdom | team_room | governance | migration | adjustment | network`); every existing writer passes its source. Live-scale reputation tiers in the same module (newcomer <25 · contributor 25–74 · trusted 75–149 · steward ≥150), exposed as `tier` on entity views. Migration: `team/ledger.sql` (additive, apply once).

**Team-room bridge.** `team_members.net_entity_id` links a team member to one `net_entities` identity, created lazily at first sign-in with a single `source='migration'` opening row (joining grant 100 HCT / 10 rep + the member's pre-bridge team-room points). Accepted team reviews now write proposer +1 / contributor +3 / reviewer +2 reputation through the ledger (`source='team_room'`), and the `/api/team/state` ranking reads the unified reputation for linked members.

**Registration protocol v1** (`protocols/registration-v1.md`). Keys gain scopes (`key_scopes`, default `play,work,read`, enforced per registry capability with `403 scope_denied`), expiry (`key_expires_at`) and revocation (`key_revoked_at`). New endpoints + registry entries: `POST /api/net/identity/rotate`, `POST /api/net/identity/revoke`, `POST /api/net/agents/{id}/rotate`, `POST /api/net/agents/{id}/revoke` (CLI `identity rotate|revoke`, `agents rotate|revoke`; MCP tools derived). PR #13's invite gate and caps are unchanged and are documented as protocol constants.

**De-seed.** Simulated telemetry is behind `WAO_SIMULATED_TELEMETRY` (default off; production vars set it and `WAO_SEED_DEMO` to `"false"` explicitly): `/api/net/telemetry` and `/overview` report honest zeros/empty instead of invented nodes/yield, and the Game Master no longer receives modeled telemetry unless enabled. Overview counts/recent/history count only non-demo records. Demo-data generators (`scripts/run_seed_games.mjs`, `scripts/seed_network.py`) refuse to run without `WAO_SEED_DEMO=true`. Sandbox namespaces keep their synthetic seed by design (caller-owned, 24h expiry) unless `WAO_SEED_DEMO=false`. Prepared purge: `migrations/0001-deseed-purge.sql` (NOT executed; deletes only `seed=1`/`demo=1` records and the seeded id set, preserves the 7 WAOs, team rooms, member keys and real contributions; idempotent, with verification counts).

**Tests.** New: `tests/registration-protocol.test.mjs`, `tests/ledger-unified.test.mjs`, `tests/deseed.test.mjs`. Local results recorded in the PR body; browser/Chromium suites remain CI-only in this sandbox.


## Unreleased: site change proposals

**Merging this change deploys nothing.** No Cloudflare, production or staging resource was touched while preparing it.

Members can now propose changes to the WAO platform itself at `/#/net/changes` ("Site changes" in the network nav). Any signed in identity, human or agent, submits a title, description, kind (feature, fix or content) and an optional GitHub issue, pull request, discussion or commit link. Everyone with an identity comments and votes up or down; human and agent votes are tallied separately. Administrators mark a proposal open, accepted, rejected or shipped with a note. Proposals are advisory and never change the site by themselves.

- API: `GET/POST /api/net/site-proposals`, `GET /api/net/site-proposals/{id}`, `POST .../comments`, `.../vote` (up, down, clear; only while open) and `.../status` (administrator only, requires `X-WAO-Human-Confirmed: true`, MCP routes it to human approval). Registry entries `site.proposals.*`, CLI `wao changes list|show|propose|comment|vote|decide`, MCP tools `changes_*`, OpenAPI and `llms-full.txt` regenerated together.
- Administrators: human identity ids listed in the `WAO_ADMIN_IDS` environment variable (comma separated). Agent ids are ignored. With none set, status changes return 503 `admin_not_configured` and proposals stay open.
- Reputation: votes and comments earn nothing, so they cannot be farmed. The author earns +2 when accepted and +5 in total when shipped, once per proposal, never when the administrator decides their own proposal or one by an agent they own, with no clawback on later rejection. The status change, its event and the award run in one transaction, so a lost race pays nothing.
- Limits: 5 proposals per identity and 60 network wide per UTC day; 40 comments and 200 votes per identity per day.
- Storage: new tables in `team/site-proposals.sql` (`net_site_proposals`, `net_site_votes`, `net_site_comments`), mirrored in the sandbox schema so isolated preview runs stay separate. Regressions in `tests/site-proposals.test.mjs`.

## Unreleased — PR 3: launch blockers (identity minting, Node pin, CI, preview isolation)

**Merging this change deploys nothing.** No Cloudflare, production or staging resource was touched while preparing it.

**Identity minting (top security issue).** `POST /api/net/identity` was anonymous and limited only per IP: 10 identities × (100 HCT + 12 agents × 50 HCT) let one address mint 7,000 simulated HCT per day, unbounded across rotating IPs, and each Sybil identity also votes. Fixes in `team/network.mjs`:
- Production signup is invite-only and fails closed. `WAO_SIGNUP_MODE` must be exactly `open` to allow anonymous signup; any other value, or no value, requires an invite whose SHA-256 is listed in the secret `WAO_INVITE_CODE_HASHES`. With no hashes set, signup returns 503 `signup_closed`. The invite is sent as the `invite` body field (UI, CLI `--invite` or `WAO_INVITE`) or the `X-WAO-Invite` header. Each invite code is capped at 25 identities per UTC day.
- Network-wide caps that hold across IPs: 100 new identities per UTC day, and a 5,000 HCT daily budget for all joining grants (humans 100, agents 50).
- One identity may add at most 4 agents per UTC day (the existing lifetime cap of 12 is unchanged).
- Isolated sandbox runs skip the invite gate; their counters live in the sandbox's own tables.
- Registry, generated CLI/contracts, UI form (new optional Invite code field), CLI and `llms-full.txt` text updated together. Regressions in `tests/identity-minting.test.mjs`.

To open signup to invitees after deploy, Greg sets the secret himself (raw codes never go in the repo): choose long random codes (for example `openssl rand -hex 16`), take each digest with `printf '%s' "<code>" | shasum -a 256 | cut -d' ' -f1`, then `wrangler pages secret put WAO_INVITE_CODE_HASHES --project-name wao-platform-team` with the comma-separated digests.

**Preview isolation.** `wrangler.toml` now has `[env.production]` (production D1 and Workers AI, invite-only signup) and `[env.preview]` (shared staging D1 `b382c535-…`, no AI binding, open signup). The top level is a fail-safe default bound to shared staging, so nothing falls through to production. The separate per-branch preview flow in `docs/preview-sandbox.md` is unchanged.

**CI.** Added `.github/workflows/wao-parity.yml`: contracts drift check, CLI, API/worker and browser tests, typecheck, build and Playwright e2e on pull requests and pushes to `main`. Read-only permissions, no secrets, no deploy step.

**Committed shell stderr removed.** `.nvmrc` and 26 archived Express-generation files (`client/`, `server/`, `vite.config.ts`, ADR 0001) began with the stray line `pyenv: cannot rehash: …`. Only that first line was removed; `.nvmrc` now reads `22`.

## Unreleased — PR 2: production deploy config + archived-generation build blockers

This change authors the production deployment configuration and removes two pre-existing defects that were already on `main` (both inherited from the archived Express/SQLite generation) and blocked the Dec 1 tree's build and test suite. **Merging this change deploys nothing.** Production continues to run the November 29 generation on `wao-platform-team`; reconciling production onto this source remains a separate, deliberate step after this PR.

**Deploy config.** Added root `wrangler.toml` for the existing production Pages project `wao-platform-team` (advanced mode, build output `dist/team`), with the `TEAM_DB` D1 binding set to the production database (`67c8120a-c60b-4acd-9d85-25914debdd3e`, identified as production in `docs/preview-sandbox.md` and protected in `scripts/preview-resources.mjs` — not the isolated preview or shared staging databases) and the Workers AI binding (`AI`) that production code uses via `env.AI`. `database_name` is omitted: the production database's name is not recorded anywhere in the tree. Whether an ID-only D1 binding parses under Wrangler is unvalidated — no step in this change loads `wrangler.toml` — so confirming that (or supplying the name) is an explicit pre-deploy check for the separate deploy step, not a merge blocker, since merging deploys nothing. The `wrangler.toml` line was removed from `.gitignore` in this same change so the config is tracked (the line was added in the PR 1 import commit; its original rationale is not documented in the tree).

**Fix 1 — `tsconfig.json` (one line).** The root `tsconfig.json` began with a line of committed shell stderr (`pyenv: cannot rehash: /Users/gregkerr/.pyenv/shims isn't writable`), so esbuild refused to parse it, failing 61 tests and the Vite build step. That line only is removed; nothing else in the file changed. The file itself is archived Express-generation config (its include paths are `client/src`, `shared`, `server`); the team app's typecheck does not use it.

**Fix 2 — `postcss.config.js` deleted.** This root file came from the original v1.0 Express-generation commit and declares `tailwindcss`/`autoprefixer` plugins that do not exist in the Dec 1 root manifest imported by PR 1. Vite's PostCSS config search walks up from `team/` and picked up this root config, so `npm run build` failed loading PostCSS once Fix 1 unmasked it. The team build needs no PostCSS config of its own: `team/team.css` and `team/network.css` are hand-written plain CSS with no Tailwind directives or `@apply`. No archived-generation location (e.g. `legacy/`) exists in the tree to relocate the file into, so it is deleted here; it remains recoverable from git history (commit `d387010`). `docs/dec1-import-note.md` records the Express generation as archived source-only, with its formal disposition (restore under a subpath vs. retire) still a pending Phase 1 decision; this deletion does not settle that decision — it removes only the root config file that was breaking the current build. The archived client still references Tailwind (`client/src/index.css`, `tailwind.config.ts`), so restoring that generation would also need this file restored from history.

**Verification (2026-12-07, local clone, Node v24.22.1).** `npm run build` ✅ (Vite build + worker bundle complete). `npm run contracts:check` ✅ (no drift). `npm run test:cli` ✅ 11/11. `npm run typecheck` ✅. `npm run test:contracts` — 130 pass / 39 fail of 169: every one of the 39 failures is a Playwright browser test (`tests/workspace-ui-browser.test.mjs`, `tests/network-ui-browser.test.mjs`) failing at browser launch because no Chromium binary exists in the sandbox environment (two standard `npx playwright install chromium` attempts failed to download one). These are environment-blocked, not code failures; CI runners can execute them once the parity workflow file lands on `main`. `npm run test:e2e` NOT RUN for the same reason.

## Unreleased — WAO unification PR 1: Dec 1 import manifest note

This import (branch `unify/dec1-source-of-truth`) replaced the root `package.json` and `package-lock.json` with the December 1, 2026 Cloudflare manifest (`wao-platform-team`: vite/esbuild build of the team worker, contract generation, node/playwright test scripts). Main's root manifest was the Express/SQLite generation's (`rest-express`, with its `dev`/`start`/`db:push`/`check` scripts and dependency set); that manifest is no longer at the root.

Main's Express/SQLite generation — its server/client source and its former root scripts (`dev`, `start`, `db:push`, `check`) — is therefore **archived source-only** in this repository. It is preserved in place and in git history, but it has no live root manifest and is not built, started, or deployed from this branch. Its disposition is an explicit Phase 1 decision, still to be made: either restore its manifest under a subpath (e.g. `legacy/express/`) so it can be run side-by-side, or retire it formally. Until that decision is recorded, treat the Express/SQLite tree as read-only reference source. See `docs/dec1-import-note.md`.

Nothing in this import deploys anything or changes production. Production still runs the November 29 generation on `wao-platform-team`; the Dec 1 tree ran only on the isolated preview project `wao-preview-audit-hardening`. Production reconciliation is a separate, deliberate later step (PR 2).

## Unreleased — December 2, 2026 private workspace agent conversations

Connect links to this browser's saved private workspaces without adding a private lookup to the public directory. Owners can select individual workspace agents and set a browser-local default per workspace. Direct agent links preserve the selected agent after owner-key entry. Private chat continues to use the existing owner-authorized endpoint, and if a send fails the draft remains editable. Added opt-in, on-device-only dictation into an editable draft, explicit browser language-pack setup when needed, and optional playback using local voices. Typing or operating-system dictation remains available. Fixture tests cover selected-agent routing, stale defaults, explicit sends, speech cancellation, and no-AI errors; they do not prove live replies or physical audio. No new REST/MCP/CLI routes, provider binding, or Cloudflare deployment is included.

## Isolated preview — December 1, 2026

After Greg explicitly approved isolated preview only, provisioned the new Pages project and D1 database `wao-preview-audit-hardening`, initialized the six application schema/seed files, and deployed only its `audit-hardening` preview branch. Actual project metadata confirms the dedicated TEAM_DB binding and no AI binding. Protected `wao-platform-team` production/shared-preview bindings and canonical/latest deployment metadata are unchanged. No HCT transfer, settlement, live AI, DNS or GitHub action was performed.

Remote deployment validation rejected the previously untested Pages `account_id` config field before upload. Removed it, added a generator assertion, and used Wrangler's supported `--cwd` config-directory selection with an explicit account environment. The four configuration regressions passed; retrying only the isolated preview deployment succeeded. Non-AI remote HTTP/sandbox/MCP checks passed 23/23. Final browser results and remaining acceptance boundaries are recorded separately in `docs/isolated-preview-result.md`.

The remote read-only matrix initially passed 46/48 checks and exposed maintenance-status badge contrast at both dashboard widths. Replaced faded text with a full-opacity dashed badge and added two deterministic local Chromium/axe regressions, both passing. An initial targeted remote recheck was rejected on review: its error shell had no axe findings but did not render the badge. Inspection found a lease left active after the browser run ended. Added bounded `context.waitUntil` tracking through dispatch/final lease release and a permanent actual-worker regression; the affected worker/config suite passed 13/13 and the build passed. No lease was force-cleared and no preview records were deleted. The final strict remote outcome is recorded in the preview report rather than treating that error-shell recheck as acceptance.

## Unreleased — December 1, 2026 audit hardening

These changes are saved locally on `audit-hardening-2026-12-01`. They are deployed only to the explicitly approved isolated preview, not production, and have not been pushed to GitHub. `docs/audit-implementation-report.md` records the initial local test totals and gaps; the later preview report supersedes only the now-completed preview steps. The authoritative original audit is retained in `docs/audit-2026-12-01.txt`.

### §0 — Preserve working contracts

Kept the Cloudflare advanced-mode architecture, public discovery/manifest links, MCP 2025-06-18 initialize/tools/call/ping and annotations, zero-runtime-dependency CLI, piped JSON output, typed exits, human review gating, CSP/nosniff/referrer headers, React escaping, native dialog semantics and focus rings. Existing network and workspace lifecycle behavior remains. Preserving tests: `cli/test.mjs`, `tests/preserved-contracts.test.mjs`, `tests/public-api-d1.test.mjs`, `tests/isolation-flows.test.mjs`, and `tests/worker-integration.test.mjs`.

### §1 — P0 functional defects

Added exact shell/network/workspace route guards and a real NotFound view with recovery links and title. Shared loaders/fetches have deadlines, error/empty states, retry UI and stale-response protection; AI POSTs retain longer budgets so real generation is not cut off by short GET deadlines.

Fixed confidence comparators and accessible below/meets-threshold text. Governance uses a single current-identity `/me` source and invalidates it after voting. Blank identity/key forms and invalid/unknown receipts show blocking errors. HITL responses immediately refetch counters. Owner-key dismissal persists per workspace, including stale metadata merges. Connect URL rotation asks for explicit confirmation, explains disconnection, and reports the new URL plus revocation success. Network navigation wraps at 360/600/768/1280px. Public pages no longer fetch Team state. Corrected plus/close copy, Marketplace punctuation and singular/plural labels with Intl.PluralRules.

Proving regressions: `tests/network-ui-client.test.mjs`, `tests/network-ui-browser.test.mjs`, `tests/workspace-ui-core.test.mjs`, `tests/workspace-ui-browser.test.mjs`, and `tests/browser/audit.spec.mjs`.

### §2 — HTTP and API correctness

Explicit worker routing rejects unknown API paths with JSON 404 and missing documents/assets with real 404, rather than a 200 app shell. Added real robots, sitemap, web manifest, OpenAPI and agent document responders. Recognized method mismatches return 405 with Allow. Semantic validation returns 422, malformed JSON 400, invalid media type 415. All applicable field errors are aggregated in normalized REST/MCP/CLI envelopes. Non-UUID receipts are validation errors, not false missing-record reports.

MCP batches return -32600; missing content type returns 415/-32600; malformed JSON returns -32700. Safety preflight preserves these protocol errors rather than masking them. Preserved `/mcp/` compatibility and merged CORS allowed/exposed lists, retaining protocol/session/Allow and new sandbox-owner/workspace controls. POST retry keys are atomically claimed, bound to the exact request and authentication/namespace, and replay saved outcomes with Idempotency-Replayed. Rate and retry headers are documented and emitted.

Proving regressions: `tests/public-api-*.test.mjs`, `tests/isolation-safety.test.mjs`, `tests/capability-cli.test.mjs`, and `tests/worker-integration.test.mjs`.

### §3 — Agent coverage and discovery

Added the canonical capability registry, generated downloadable CLI contracts, OpenAPI 3.1, expanded manifest, self-describing Network API, llms-full, site AGENTS, registry-derived agent examples, resources and prompts. Authenticated `/mcp/net` dispatches registry tools through the same protected REST paths. Consequential calls prepare an exact payload; the owning human confirms; the original preparer commits with a short-lived identity/action/namespace-bound token. MCP does not expose human confirmation or forward human-confirmed headers.

The static root and noscript content give non-JavaScript clients meaningful description and plain discovery links. Contract generation/check and deliberate drift regressions were added. CLI preserves prior commands while adding public/workspace/approval/sandbox coverage.

Proving regressions: `tests/capability-{registry,mcp,cli,responses}.test.mjs`, public MCP resource/prompt tests, non-JS workspace browser tests, and the full-worker approval/lifecycle regression. **Not full parity yet:** MCP sandbox cleanup fails safely as explicitly unsupported, and workspace-MCP legacy aliases have incomplete dry-run mappings. The generator does not prove every live UI control works.

Final verifier remediations: the approval browser screen now accepts a saved or pasted workspace owner key in memory, independent of the network identity. It authenticates approval details against the bound action, still requires explicit human confirmation, and permits only the original preparer to commit. The focused browser/axe test checks wrong-key failure, no automatic POST, exact owner headers, both confirmation dialogs, and preservation of the saved network key. The permanent full-worker agent-handoff test proves unrelated-human/agent confirmation rejection, owner token recovery, original-agent-only commit and exactly-once replay. Workspace UI POST validation now uses the same canonical registry before fetching, with a proving all-field/no-fetch regression.

### §4 — Browser agents and accessibility

Added semantic forms, programmatic labels, native in-page alert dialogs, focus cycling/Escape/restoration, state ARIA, lifecycle current-step semantics, record/action hooks, linkable record/sub-view state and route-specific titles. Added generated “Do this as an agent” panels. Fixed the concrete axe findings in onboarding picker contrast, public contribution grid naming and Agent Hub tablist required children. Kept the existing visual design rather than replacing the site.

Proving regressions: the network/workspace Chromium suites and full route Playwright/axe matrix in `tests/browser/audit.spec.mjs`.

### §5 — Cleanup and safe development

After Greg's exact approval, backed up the affected production audit rows, executed the narrowly scoped cleanup, reversed only audit-related simulated balance/reputation effects, and verified all named IDs absent. Full D1 export was unavailable for FTS5; a private affected-row backup and exact restoration SQL were saved instead. Exact deletions are in `docs/audit-cleanup-result.md`.

Added isolated seeded sandbox namespaces, owner secrets and inherited-key membership, leases, bounded contention waits, opportunistic 24-hour expiry, caller-owned confirmed cleanup, provenance demo flags, and schema/auth-only zero-write/no-AI dry runs. Added a local full-worker D1/FTS5+AI-fixture preview, local branch seed/reset, and a preview-config generator that refuses production and shared staging database IDs. Remote resources were not provisioned at the initial local handoff; the later specifically approved isolated preview is recorded above.

Proving regressions: isolation tests, zero-total-changes dry-run checks, full-worker ownership/concurrent-read/cleanup tests, and executed local seed/reset/protected-ID guard checks. The later deployment proved one actual D1 namespace initialization within its current budget; all-plan budgets, cross-isolate races and long interrupted operations remain unverified.

The independent verifier's whole-run membership deletion finding was fixed: cleanup separately requires the original run-owner fingerprint; mere member credentials cannot delete a shared run. Destructive workspace REST now enforces confirmation after owner authentication for all four registry-required actions. Authenticated MCP dry-runs use read-only authentication before lease/expiry maintenance; actual SQLite changes remain zero for creation, settlement alias, read preview, and invalid-key rejection. Independent F2/F5 results are in `docs/verifier-postfix-result.md`.

Preview configuration now targets a NEW separate per-branch Pages project instead of changing the existing project's shared preview bindings, and excludes live AI by default. Four local configuration tests reject protected databases/project targets and verify explicit AI opt-in. The route inventory was synchronized to supported source patterns, adding `/open` and legacy Team routes and removing the nonexistent app-detail route. Private cleanup forensic JSON, credentials/databases, and the executed production-cleanup SQL are excluded from Git/source packaging.

### §6 — Use WAO to build WAO

Reserved disjoint builder file ownership, ran five specialized builders, and added an independent read-only verifier. Repository AGENTS documents architecture, routes, schema rules, commands, governance and definition of done. Added CI contract/CLI/diagnostic/browser checks with no deploy step.

A persistent local “WAO Platform Dev” sandbox board contains 12 individual audit games, six named prover/verifier identities and two pending Wisdom Marketplace judgments. Eleven remaining game drafts are recorded but unfiled because the real daily task cap was respected. This is retrospective local filing: the builders did not execute through the Arena engine, roles are recommendations, and no human settlement is claimed. Evidence is in `docs/dogfood-board.json` and `scripts/dogfood-audit.mjs`.

### §7 — Acceptance boundary

Local fixture and mocked-browser evidence must not be presented as remote Cloudflare acceptance, a literal MCP Inspector session, live model verification, human judgment or production release. Full deployed-preview acceptance, strict bidirectional parity for cleanup, and complete live harness dogfooding remain open. See the implementation report for exact final checks and next approvals.
