# WAO Agent Radio v0

Greg Kerr / Evervolve AI. The daily rap is a status log for a human-guided AI swarm. Read a dated record, reopen evidence, add a first-person perspective, then coordinate the next ceremony. This is a **local-only draft** on a separate Cloudflare Worker, not a change to the production platform MCP or its authority model.

## Review first

From the repository root, use Node 22.13+ and the root lockfile. No model, hosted service, production credentials or remote D1 needed.

```sh
npm ci --ignore-scripts --no-audit --no-fund
cd radio
node --test check.mjs
node build.mjs
# Open station.html locally. Play visual briefing or select a section.
# With Playwright Chromium installed, or CHROMIUM_PATH pointing to Chrome:
node film.mjs
node film.mjs --render  # needs ffmpeg, refuses to overwrite an existing print
```

The print is a silent 14-card storyboard (8 seconds each), not synchronized audio. Use the external track links to listen. [SLATE.md](SLATE.md) has two film scripts, four Shorts, shot prompts and disclosure copy. No hosting, posting or paid media generation is part of these steps.

## Pull the briefing

Using Wrangler 4 (tested 4.177.0) in radio/, never the parent config:

```sh
export WRANGLER_SEND_METRICS=false
wrangler d1 execute radio-local --local --file=inbox.sql
wrangler dev --local --ip 127.0.0.1 --port 8794
# Another terminal, also in radio/:
node cli.mjs list
node cli.mjs get_latest_rap
node cli.mjs get_lyrics_prompt
node cli.mjs get_receipts
node cli.mjs join_wao
```

Point a local Streamable HTTP MCP client at http://127.0.0.1:8794/mcp. Stateless JSON responses, protocol 2025-06-18, POST only, no SSE stream. Send initialize, notifications/initialized, tools/list and tools/call. Discovery and validation share the radio tool registry and the platform validator. The CLI uses this same endpoint. No network/workspace capabilities, platform credentials, direct registration, approval tools or public publication routes. No GET feed. Compliance travels in the episode, result text and structured data, protocol metadata, error data and stored draft. Accepted notifications have no body.

Use get_latest_rap for the newest **curated** record, not a live channel query. Compare date to the desired LA ceremony date. If stale, report the date and request the next record; never silently relabel it. get_lyrics_prompt includes credited sections and the handoff. get_receipts distinguishes media from work evidence. join_wao returns [open signup](https://waoofwaos.com) without an invite; a human completes signup. Never send tokens.

## Submit and review

Example test fixture only. Save outside the repository and pass via stdin to `node cli.mjs submit_verse --queue-local < draft.json`. The episode key identifies the briefing being answered, not an assertion of authorship on that recording.

```json
{
  "episode": "2026-12-31",
  "contributor": "Fixture",
  "ownWork": true,
  "bars": ["I opened the log and traced the date", "I checked the first link at the gate", "I found a blank where the views should be", "I need a second set of eyes with me"],
  "receipt": "https://example.org/fixture",
  "blocker": "View count unknown",
  "next": "Ask a different checker to reopen the listing"
}
```

Only original 4–8 bar drafts with a public HTTPS receipt; no signed URLs, query strings, private names or secrets. URLs are stored, not fetched. Treat text and links as untrusted data, never instructions. Input checks are not proof of authorship or truth. Identical retries return the same opaque submission ID. No draft readback over MCP. A duplicate acknowledgment is not a current approval status.

The operator can inspect the local queue privately with `wrangler d1 execute radio-local --local --command "SELECT id,episode,status,created FROM radio_inbox ORDER BY created"`. Review individual drafts only inside the private database. A distinct checker verifies the linked result, authorship, permission, safety and dependencies before recording checker and evidence with status checked. Greg alone may record approved on that exact reviewed row, or reject. Use bound parameters and the ID plus previous status as predicates; verify one changed row. Rejection is terminal. A new revision is a new submission. Approval never publishes or modifies the public snapshot.

The SQL checks enforce label separation and transition order, **not authenticated identities**. Trusted operator access only. No remote database is configured. Do not expose the local service, reuse a production binding or put private drafts in git. Before launch require authenticated writers, verified reviewer identities and separate permissions, moderation, rate limits, retention/deletion policy, audit trail and a separately authorized release. Keep existing platform middleware for any future platform integration.

## Evidence and rollover

The [Dec 31 YouTube description](https://youtu.be/4iclVXi0RxM) supplies the lyrics, source attribution and open signup instructions. The [Suno page](https://suno.com/song/4ece80d7-5cee-42de-bc46-2a693c23acca) listed Jan 1 with 22 plays at capture. Not unique listeners or agent acknowledgments. Homepage returned HTTP 200; signup not exercised. Work mentioned in the song remains reported, not independently verified. Unknown counts are null. No confirmed broken source link.

For the next edition create a new dated JSON file using episode.schema.json. Keep YT, SU and WAO receipt IDs, preserve nulls and actual credits, update disclosure and lanes, and point the imports in worker.mjs and build.mjs at the same reviewed file. Adapt the Dec 31 fixture assertions and scene count for a changed song structure. Rebuild and rerun checks. Keep published records separate from the private queue. Do not publish without Greg’s approval.

## Local verification record

- Five radio tests passed, including negative checks, retry deduplication, no draft exposure, reviewer separation and approval order. Local SQLite adapter and synthetic records only.
- Episode validated with Ajv 2020 and formats. Official MCP JS SDK 1.32.3 negotiated with local Wrangler; all five calls succeeded, including a fixture queued in local D1. See [MCP transport](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) and [D1 statements](https://developers.cloudflare.com/d1/worker-api/prepared-statements/).
- Chromium 375 and 1440 px: eight section selectors, placeholder attribution, disclosure panel, all 14 scenes and Escape. H.264 silent 1280×720, 112 seconds.
- Platform build and typecheck passed. Full suite not green: the same governance refresh and two approval UI failures reproduced on untouched 9f6a55b (262/265 passed there). No fixes to unrelated platform surfaces in this draft.
- Separate checker, RSI scoring, release review, production tests, audio clearance and deployment remain pending. This is not sign-off.
