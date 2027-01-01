# Civic desk 4A | Offline pilot and verification receipt

Independent, not an issuer, chamber service or resident intake system. Stacked on #56 at 584b2a8; peer heads checked: #54 2e4e644, #47 f1b33ab, #46 b60b11d. No peer code imported or modified on those branches.

## Run from the repository root

Use installed repository dependencies and Playwright Chromium. No credentials, network fetches or directory exports are needed for the pilot build.

```sh
node sites/municipal-think-tank/generator/generate.mjs --state CA
node --test tests/municipal-sites.test.mjs tests/civic-desk.test.mjs
node scripts/civic-desk-browser.mjs
(cd sites/municipal-think-tank && node generator/check-output.mjs build)
(cd sites/municipal-think-tank/build/public/desk && shasum -a 256 -c SHA256SUMS && shasum -a 256 SHA256SUMS)
```

Open sites/municipal-think-tank/build/public/desk/index.html directly or start at the California directory and use Open civic desk on one of the four profiles. Generated files stay outside the patch. The previous sample pages remain unchanged; use a generated build, not samples.

## Snapshot checked January 1, 2027

Each row in generator/desk/records.json has its own source, read date, event or decision date, source clock (null if absent), zone, qualification, constraint, unknown, question and task. Read date is not publication date. The question and task are analyst suggestions, not issuer statements. Check original pages again before use; rolling calendars change. No live refresh.

- Los Angeles city: [LAHD 231594](https://housing.lacity.gov/event-type-7/january) has competing clock labels. Hold until the controlling documents and addenda resolve them. [Pensions REQ26-05](https://lafpp.lacity.gov/about/request-proposals) requires specialized experience. Compare [committee recommendations](https://councildistrict5.lacity.gov/city-council-budget-and-finance-committee-advances-revised-fy-26-27-budget) to the adopted budget, not to a county award.
- Glendale city: [SPEC 3874](https://www.glendaleca.gov/government/departments/finance/purchasing/rfp-rfq-bid-page) lacks a zone in the listing. Do not infer appropriation from the [budget hearing](https://www.glendaleca.gov/government/departments/finance/budget). Check [council dates](https://www.glendaleca.gov/home/showdocument?id=83650&t=639184151369575904) separately from the [cancelled commission](https://www.glendaleca.gov/residents/calendar-mobile).
- Burbank city: three [forecast items](https://www.burbankca.gov/web/city-clerks-office/agenda-forecast) on two dates, not three meetings or active calls. Verify Bid 1467 disposition, the proposed housing amendment and the proposed street grant separately. [Purchasing](https://www.burbankca.gov/web/financial-services/purchasing) is a discovery route only.
- Hollywood Chamber: [workshop](https://business.hollywoodchamber.net/ap/Events/Register/xRF6zg6SMCYC7), [open house](https://business.hollywoodchamber.net/ap/Events/Register/b3Fqa6NSNCRCw) and a past [policy committee listing](https://business.hollywoodchamber.net/events/details/legislative-action-committee-meeting-7679). No government powers, verified financial statements, public contract or legislative outcome inferred.

## Contract and boundaries

Add a reviewed California profile by exact slug, kind and official source host in places, then add distinct dated records. deskFor rejects unrelated kinds and states. To extend across states also parameterize the state path, timezone, date comparisons and test fixture. Do not derive opportunities from directory entries. No county or state feeds are included. No new REST, worker, OAuth, CLI or MCP surface.

All records are held for individual qualification or applicability review. Conflicts, cancellations, forecasts, uncertain times and elapsed dates remain separate reasons. The clock uses California civil dates and only compares exact times for explicit Pacific zones. A past session is evidence, not an open opportunity. The hold filter is evaluated locally; reload after clock changes. Pathways uses fixed topics only. No personal data, local persistence, referral, availability, eligibility or funding determination.

The synthetic WAO game models researcher, checker and human in sequence. One visitor can play the roles; this is not authentication or independent review. No role can repeat, skip a gate or remove a hold. Each receipt hashes UTF-8 JSON.stringify([record, body]) with SHA-256, where body is the receipt minus digest in emitted order, including the previous digest. Replay checks every step. Receipts are unsigned, copyable from Receipt JSON, and reset on reload. No scores, payments or external effects.

## Builder receipt | 2027-01-01

- npm test passed including contract checks, CLI, 304 Node tests and typecheck. Focused suite 25/25 (included, not additional). npm run build passed.
- California build: 965 candidate profiles, 7,776 internal links checked. Only four profiles link to one desk. 13 records: three solicitations, seven calendar items including one cancellation, three historical policy records.
- Chromium offline at 360 and 1280 px: four profile round trips per width, search, filters, empty state, keyboard, gate, receipt replay and anonymous help. No remote requests or console errors. Generator audit: no serious/critical axe findings on tested JS pages at both widths; 768 px no-JS directory/profile smoke test only.
- All six generated payload checksums passed. SHA-256 of SHA256SUMS: ca488f1de1d2857642dc0356906f543e96030177955e8526a55dea90dd294e89.
- Independent source review, scoring, real human approval and any release remain pending. This builder receipt is not sign-off.
