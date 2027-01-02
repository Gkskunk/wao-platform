# Opportunity watch | Wise Autonomous Organization

From this folder run `node generator/generate.mjs --out build`. Open
`build/public/desk/index.html` locally and choose Opportunity watch. The
policy explorer also links there. No server, login or external connection
is required. Select two notices, mark practice tasks for the first, then
save a plain-text checklist. A separate checker remains pending regardless
of the marks. Never use the export as a bid, approval or proof of eligibility.

## Inspection log | 2027-01-02

- [Glendale purchasing](https://www.glendaleca.gov/government/departments/finance/purchasing/rfp-rfq-bid-page):
  SPEC 3874 listed Open, January 6 at 5 pm, zone not established. Bidders
  must retrieve addenda. No specification or bidder qualification inferred.
- [LAHD event](https://housing.lacity.gov/events/submission-deadline-information-technology-professional-services-request-for-proposals-rfp-2):
  RAMP 231594, January 11. Narrative says 5 pm PT; widget says 5 pm GMT.
  [Scope](https://housing.lacity.gov/uncategorized/information-technology-professional-services-request-for-proposals-rfp)
  distinguishes IT and ServiceNow. No controlling amendment verified.
- [Burbank clerk](https://www.burbankca.gov/web/city-clerks-office/agenda-forecast):
  January 12 forecast for Bid Schedule 1467 is tentative. The ID belongs
  to the underlying procurement, not to a new call for offers.
- [Hollywood Chamber](https://business.hollywoodchamber.net/ap/Events/Register/xRF6zg6SMCYC7):
  January 21 workshop, 11:30 to 14:30 PST, three per organization.
  Event time is not a registration cutoff. No capacity check.

## Manual adapter and trust boundary

Use generator/desk/watch.json as ordered configuration. Copy a row only
after inspecting the public issuer page. Record the exact HTTPS public
URL, issuer, territory (California only), type, stage, title, ID or null,
ISO milestone and check dates, explicit reported Open/Closed or Unknown,
and each [source label, HH:mm or null, printed zone or null] separately.
Do not convert dates, merge conflicting readings or infer a result from
the schedule. Keep requirements separate from proposed task and verification
steps. No contacts, directory extracts, user inputs or tracking parameters.
Keep at least two distinct titles and territories, sorted by date.

Review the complete diff, run `shasum -a 256 generator/desk/watch.json`,
and manually update the exact-byte pin in watch-policy.js and evidence
tests only after independent review. Never derive a trusted pin during
build. Regenerate, replay and compare the national manifest. Do not
replace the separate homepage consumer's pinned #77 package.

Missing or edited source stops generation. The browser checks the inert
embedded bytes before rendering and again before download. Missing script
or digest support leaves the desk held. Verify SHA256SUMS against a trusted
build separately: a data hash cannot authenticate replaced executable code.
The local clock is not an authority. Check-day expiry at 00:00 UTC next
day is a conservative review rule, not the issuer's deadline. Even before
expiry, current status is unknown. Historical practice remains possible.

## Review

From repository root with existing dependencies and Chrome, run
`node tests/helpers/film-codec-preflight.mjs` with WAO_FILM_BROWSER=chrome,
`npm test`, `npm run build`, then `CI=1 WAO_FILM_BROWSER=chrome npm run test:e2e`.
From this folder run `node generator/replay.mjs build`,
`node generator/check-output.mjs build`, `cmp MANIFEST.json build/manifest.json`
and `(cd build/public/desk && shasum -a 256 -c SHA256SUMS)`.
Release remains HOLD pending independent replay and human review.
