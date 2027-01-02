# Wise Autonomous Organization (WAO) | Civic preview 004

Private, loopback-only extension of #72 at 1a53d5080a993c0c330a9d5eb4b1ebdb8a0b15df.
Use a separate checkout with the repository dependencies and Chromium available.
No remote fetch, deployment, authentication, model, additional package or secret
is needed. The input repository needs the exact #71 Git object, not a checkout
of any particular branch.

## Run from the new checkout

    node scripts/assemble-civic.mjs /path/to/local/repository-with-71
    npm run build
    PORT=8917 npm run preview:audit

Open http://127.0.0.1:8917/#/ or http://127.0.0.1:8917/#/practice/civic.
Choose a pilot, open its evidence, read the dated task and compare two possible
findings. Return to a fresh fictional practice session. No answer, profile,
reputation, claim, endorsement or submission passes between the pages.

## Chain of custody

- Source #71: 2fd030809c329750b88c1f17f5f17d5d8d66bef3
- Git tree: ab27aeeefbbd81b23f4c65f4512b3cd2281c337f
- SHA-256 of the reviewed desk SHA256SUMS: 19939eb434ca92cb33de476579a64c1fa1c0037bdba3ea2b76a6cb67a1d3036e
- SHA-256 of .wao-preview/civic-004.json: 37140e37922a31e6aece8bd1f6ba6e3d486c5052151e911e28fc60913037f272

The command archives only the municipal subtree into a fresh ignored local
staging directory. It generates California with the pinned 2027-01-01 date
and compares all 22 files to the pinned manifest before publishing a local
file by atomic rename. Failed assembly never replaces an existing valid
package. Stage directories are not served. Only four HTML editions, one CSS
file and an inert snapshot are retained with the manifest. The preview checks
the packet and retained members again on each page request. No dynamic link,
arbitrary ID, imported script or unverified output can select a page. Source
URLs are displayed as text. The input package is not a web root.

The adapter preserves the original edition cover, source notes, unresolved
questions and contribution task. The two-choice review is a local editorial
exercise, not an official action. Record dates differ from snapshot dates.
No freshness claim is made beyond the dated source check. Any new source
revision requires separate review and new pins, not automatic refresh.

| Pilot | Pinned ID | Lead record |
| --- | --- | --- |
| Los Angeles | us:place:0644000 | la-231594 |
| Glendale | us:place:0630000 | glendale-3874 |
| Burbank | us:place:0608954 | bor-permit-01 |
| Hollywood Chamber | us:ca:chamber:hollywood-chamber-of-commerce-ca | hollywood-policy |

## Recheck

Stop the manual preview before running the browser suite. In the same checkout:

    WAO_REQUIRE_CIVIC=1 npm test
    npm run typecheck
    npm run build
    mkdir -p .audit/shots
    CI=1 WAO_REQUIRE_CIVIC=1 WAO_SHOTS=.audit/shots npm run test:e2e
    CI=1 WAO_CIVIC_OFF=1 WAO_SHOTS=.audit/shots npm run test:e2e -- tests/browser/civic-package.spec.mjs

Without a local package, normal CI checks the unavailable path. The explicit
require flag makes a positive replay fail if evidence is absent. A malformed
or missing file never falls back to a live website. No route is added to the
production Worker, and the entry is gated on the loopback preview marker.
