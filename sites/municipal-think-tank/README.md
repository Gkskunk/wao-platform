# Municipal WAO Think Tank site (draft)

Static site for the municipal WAO think tank. Draft only: nothing is deployed, no DNS is changed.

## What is here

- `public/index.html`: the Los Angeles pilot site. Home page, one page each for the City of
  Los Angeles, LA County and the LA Area Chamber of Commerce (profile, agenda, decisions,
  budget accountability, two accountability reviews, unconfirmed items, sources), plus
  Take part (comment, policy proposal, poll, email sign up) and How we work.
- `content/`: where generated per organization content lands (see below).
- `deploy-mac.command`: click-to-run deploy for a Mac. It asks you to type GO first.

## Host: Cloudflare Pages

Picked because waoofwaos.com already uses Cloudflare DNS (Free plan), so attaching the
domain later is one step with no transfer; Pages is free for static sites; and Pages
Functions with D1 or KV (already used by the WAO platform) can store form entries later.
Hostinger blocks the cloud browser and needs manual uploads. GitHub Pages has no server
side for forms and would need DNS edits.

## Forms

The forms do not save or send anything yet. A later change can add a Pages Function that
writes to D1, with spam protection and a privacy notice, before any form goes live.

## Content rules

- Every fact links to a public source with the date read.
- Analysis is labeled "interpretation, not fact" and includes counterpoints.
- No positions on candidates, parties or ballot measures.
- Public safety: aggregate data only (police and sheriff budgets, clearance rates).
  Never individual cases, victims or suspects.
- Not affiliated with or endorsed by any government or chamber named.

## Scaling to every municipality and chamber

One template, many generated pages. Generated content goes in `content/` as:

- `content/orgs/<state>/<slug>.json`: profile, schema `wao.municipal_profile.v0`
  (spec in `PROFILE_SPEC.md` beside this README).
- `content/waos/<state>/<slug>.json`: draft WAO, schema `wao.organization_definition.v0`.
- `public/<state>/<slug>/index.html`: the page built from the LA template.

## Candidate directory (separate from the pilot)

From this folder run `node generator/generate.mjs --out build/review-v2`, then
`node generator/check-output.mjs build/review-v2` with the repository test dependencies
and Chromium installed. Preview with
`python3 -m http.server 8080 --bind 127.0.0.1 --directory build/review-v2/public`.
Open http://127.0.0.1:8080/ locally. Search by organization, filing city or ZIP, or browse
by state without JavaScript. The output excludes pilot forms and contains no claim flow.
Use the full build for national ZIP search and the audit. A state-only build may lack
cross-border ZIP indexes. The audit checks the organization document sets, local links
on those pages and selected browser routes, not external destinations.
The digest covers emitted paths and bytes in writer order except the marker and manifest.
Counts below are candidates, not verified participation or complete coverage.

`node generator/generate.mjs` builds everything offline into `build/` (ignored by git, about
540 MB on disk). Needs Node 22 or later and no packages.

| Output | Count |
| --- | ---: |
| Organization pages, each with a profile and a draft WAO definition | 27,273 |
| Cities, towns and villages | 19,399 |
| Counties | 3,046 |
| Combined city and county governments | 71 |
| Puerto Rico municipios | 78 |
| Chambers of commerce | 4,679 |
| State and territory pages | 56 |

`MANIFEST.json` has the full counts, the source rows without their own page and why, the held
web addresses, and hashes of the inputs and output. `samples/` holds six finished pages for review.

- `--state DE` builds one state; `--out DIR` and `--date YYYY-MM-DD` change the folder and date;
  `--csv-dir DIR` accepts reviewed files matching the exact projected schemas only.
- `--samples` refreshes `samples/`.
- To preview: `python3 -m http.server -d build/public -b 127.0.0.1 8080`, then open
  `http://127.0.0.1:8080/directory/index.html`. ZIP search does not work from `file://`.
- To add checked facts to a page, save a profile as `content/orgs/<state>/<slug>.json`. It is
  matched by Census code (or by slug for chambers) and replaces the generated fields. A fact
  without its source stops the build. The draft notice cannot be turned off.
- Tests: `node --test tests/municipal-sites.test.mjs` from the repository root.

### Sources

| File in `sources/` | From |
| --- | --- |
| `counties.csv`, `places.csv` | Geographic facts, categorical matching keys and registry candidates from the Dec 28, 2026 directory snapshot. No GSA leads, raw verification text or contact fields. |
| `population_2020.csv` | [Census Bureau TIGERweb, 2020 Census](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Census2020/MapServer) |
| `dotgov_domains.csv` | Current [.gov registry](https://github.com/cisagov/dotgov-data), domain, state and type only |
| `chambers_irs.csv` | [IRS Exempt Organizations file](https://www.irs.gov/charities-non-profits/exempt-organizations-business-master-file-extract-eo-bmf): classified as a chamber and named as one |
| `chambers_verified.json` | Three chamber websites checked in PR 46 and PR 54 |

`node generator/fetch-sources.mjs` rebuilds the last four except the verified list (about 345 MB download).

### Reuse and privacy boundary

The [US Copyright Office](https://www.copyright.gov/help/faq/faq-general.html) distinguishes facts
from protected expression. This is not a license to republish a compilation. The original mixed
directories lack a verified redistribution grant and are excluded at this tip, not erased from history.
The optional `node generator/project-geography.mjs` migration accepts only locally authorized
copies in `sources/` matching its two pinned SHA-256 values. It emits a separate FIPS-ordered
fact table with category labels and equality keys instead of copied notes or directory counts.
Normal builds require neither original. For new snapshots obtain geography and counts from
[Census open data](https://www.census.gov/topics/research/research-transparency-public-access/open-data.html),
and domains from the [registry](https://get.gov/about/data/); review joins and rights before replacing inputs.
The [IRS reuse notice](https://www.irs.gov/about-irs/use-of-content-from-irsgov) covers federal work,
not all third-party material. Keep only organizational filing facts, not forms, logos or site text.
The fetch script records retrieval metadata in `sources/retrieval.json`. Never commit raw downloads.
The ZIP output keeps only Census area and geography IDs from the peer shards. Website review
is not a membership claim. Automated field checks do not replace human review of free text.

### Known limits

- Only `population_2020.csv` supplies counts. The opaque match key only compares directory
  values within this snapshot for consolidation and flags zero values; it is not a population.
- A website is linked only when the directory rates it high and the current .gov registry lists it
  for the same state. Leads, and addresses matched to two same-named places, are shown as text.
- Townships and New England towns are not in the places CSV, so they have no page.
- Chambers come from tax filings. Some may be inactive, some are trade or heritage chambers, and
  some local chambers are missing. Filing city is not service area.
- Officials, budgets, meetings and the ten key page types are blank until someone checks them.
- `build/public` has about 27,500 files. Cloudflare Pages allows [20,000 files on the Free plan and
  100,000 on paid plans](https://developers.cloudflare.com/pages/platform/limits/), so the host is an open decision. `deploy-mac.command` publishes `public/` only
  and does not run this generator.

## Deploy (only when Greg says go)

Double-click `deploy-mac.command` on the Mac. It clones this branch, asks for GO, signs in
to Cloudflare if needed, and publishes `public/` to the Pages project `wao-think-tank`
at a pages.dev address. Adding waoofwaos.com as a custom domain is a separate step.
