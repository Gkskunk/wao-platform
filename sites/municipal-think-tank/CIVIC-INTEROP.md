# 4C | Offline civic integration contract

This is a local extension of the municipal generator, not a second platform. No live claims, official representation, real identities, authentication, provisioning, submission, deployment or network mutation. No worker, shared API, CLI or MCP change.

## Run from the repository root

Use the pinned Node 22 toolchain with dependencies installed. The generator and file preview need no server or network.

    node sites/municipal-think-tank/generator/generate.mjs --state CA
    open sites/municipal-think-tank/build/public/desk/index.html
    node --test tests/civic-interop.test.mjs tests/civic-desk.test.mjs
    node scripts/civic-desk-browser.mjs
    (cd sites/municipal-think-tank && node generator/check-output.mjs && cd build/public/desk && shasum -a 256 -c SHA256SUMS)
    npm test
    npm run build
    npm run test:e2e

The Playwright suite uses a local fixture server and preinstalled Chromium. The 4C spec separately generates a temporary CA build, disables browser networking and opens file URLs. No remote browser or media calls. Public source links leave the preview only when explicitly opened.

## Identity and discovery

- Base: #58 ef1c139 on #56 584b2a8, including #54 2e4e644. #47 f1b33ab is strategy context, not proof of authority, eligibility or a procurement deadline.
- #54 returns area drafts. Never treat a ZIP, join hash, suggested chamber or draft seat as jurisdiction, membership or a claim. Normalize ZIP+4 for lookup only. #56 profiles and the Census place crosswalk supply explicit candidate links. County and city are not interchangeable.
- #46 b60b11d is separate. Its many-to-many bundle is reduced to ZIP, seed slug, chamber name, state of claim, confirmed primary flag and proposed-only route/provisioning check. Run `node scripts/civic-peer-check.mjs` with that exact Git object available to compare the pinned projection to actual generator output. No dependency on the peer branch in CI, no activation helper import in the preview. Do not auto-refresh this reviewed mapping.
- City IDs: us:place:0644000 (Los Angeles), us:place:0630000 (Glendale), us:place:0608954 (Burbank). Chamber ID: us:ca:chamber:hollywood-chamber-of-commerce-ca. This is a pinned local key, not a legal identifier. A rename needs manual crosswalk review. Hollywood is not a separate city. Los Angeles is the filing city, not the service area. 90028 shows both candidates; a filing-city-only match is insufficient. Missing, duplicated, claimed, regional-only or inconsistent identities do not unlock review. Other pages remain unclaimed without rehearsal controls.
- Try 90012, 91201, 91501 and 90028. Select a profile, follow Open civic desk and inspect its evidence. The navigation is a text hierarchy, not a boundary map. No fabricated shapes or addresses.

## Rehearsal and evidence

Demo author → independent demo checker → simulated human owner. The allowlist and distinct owner groups are fixed. A document-local pending entry binds a random nonce, ordered roles, candidate, record, purpose and SHA-256 over the precise JSON snapshot bytes (UTF-8, fixed generator field order). A ticket must match the stored stage exactly. Changes, duplicate evidence, bad order, wrong actor, rollback, expiry at ten minutes and consumed stages fail closed. Reload discards pending state. Output stays unclaimed. No import, persistent identity, real independent human verification, or authority is implied. This is not secure against a person modifying the local program. A public record is not evidence of organizational control.

Burbank, checked 2027-01-01: [January 12 forecast](https://www.burbankca.gov/web/city-clerks-office/agenda-forecast), report 5 is winter shelter discussion only; consent 7 separately proposes $463,500 for prevention and rapid rehousing. Both held pending final records. [Fire Department information](https://www.burbankca.gov/web/fire-department/el-ni%C3%B1o) separately lists County 211 nights, weekends and holidays. No referral, placement or availability determination. [LAHD calendar](https://housing.lacity.gov/event-type-7/january) is a lead; preserve the clock conflict and require the current packet and addenda.

## Think tank factory

Independent of claims. Select a scope, edit the question, choose a dated public source, compare distinct options and tradeoffs, and contribute a verification task. Six starting cases include a fictional neighborhood, an individual proposal and a chamber policy exercise. Public records are context, not validation of a scenario. Budget bars require two hypothetical inputs; the adopted baseline stays null. The timeline, source trail and three documentary frames are readable text. No generated media or music.

Review is local self-review, not approval of a policy. Backtracking clears the export confirmation. Export creates a local JSON file only; its contents are not encrypted. Keep personal data out. Reload to clear working state; downloaded files remain with the reviewer. Independent review and human sign-off are still required before any wider use.
