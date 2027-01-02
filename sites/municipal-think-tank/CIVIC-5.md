# Policy evidence explorer | Offline civic desk

Base: #63 at 1d58899072aa809b7331783990b08447bd281f03. Reviewed #64 at 2829ff48acfdceb9a7d833e5e9bf76d3ef3b8087 read-only. Its fictional stops and app hash router are not offline municipal identities. Retain existing file routes and the equivalent text/list view. No homepage import, worker, authentication, claim, API, credential or deployment changes.

## Local reproduction

From the repository root with installed dependencies, Node 22.23.5, local Chromium, Rust and wasm32-unknown-unknown:

    node sites/municipal-think-tank/generator/generate.mjs --state CA
    open sites/municipal-think-tank/build/public/desk/explore.html
    node scripts/civic-permit.mjs
    npm run build
    npm test
    CI=1 npm run test:e2e
    node scripts/civic-desk-browser.mjs
    (cd sites/municipal-think-tank && node generator/check-output.mjs && cd build/public/desk && shasum -a 256 -c SHA256SUMS)

The platform browser audit uses the in-memory loopback fixture. The civic specs generate temporary CA builds and browse file URLs offline. Do not set WAO_TEST_BASE for the full audit. JavaScript is required for filtering and comparison. Without it use the linked static editions or JSON. No photo, film, audio or external embed is included. The only external navigation is a reader's deliberate source-link choice.

## Data contract and independent checks

- The four editions and desk link to explore.html. Use ?place=la, glendale, burbank or hollywood. Place keys come from the pinned catalog, not a legal claim. The schematic positions are fixed for legibility, not coordinates. Edges derive from the intersection of non-held catalog ZIP sets, not distance. Compare 90028 (City / Chamber) and 91504 (two cities) in both modes. Absence of a shared ZIP is not absence of a relationship. The source ZIP vintage is unconfirmed.
- Fourteen dated records in generator/desk/records.json and the separate Film Burbank policy exercise from editions.mjs retain their checked dates, URLs and unknowns. Guide: https://www.burbankca.gov/web/police-department/permit-process-guidelines. Its review day is not a production date. No new evidence refresh, verified fifth pilot or asset rights assumed. Clock and expiry holds use the local device date and existing Pacific rules. Matrix entries are labels, not eligibility or a live availability determination.
- Filters drive cards, matrix, timeline and procurement. Each storyboard is a three-caption reading of a single source, not footage. Only solicitations enter procurement. Check the LA clock conflict, Glendale's unconfirmed zone and cancelled meeting, separate Burbank reports and Chamber non-government status. Source URLs are reviewed snapshot references, not an assertion that they remain current.
- A comparison is independent of filters. Swap or change the two selectors. Identical IDs must disable drafting. Shared URLs are not independent confirmation; different bodies do not share authority. Contradictions come from explicit source flags, not automated interpretation. No pair can resolve its own hold.
- The studio accepts existing IDs only: place + evidence and optional against. A mismatched primary, missing secondary or duplicate cannot import a comparison. The primary sets the initial scope, and the evidence selection stays locked for the imported example. Choosing a different example resets the review. Check both full sources, reasons, missing fields and pending decisions in the synthetic export. No text, private identity or arbitrary source URL is carried in the link. Keep downloaded drafts private.
- Test keyboard and touch emulation, small screens, reduced motion, no third-party requests, no authority transitions and preservation of the original edition flows. Automated axe is not manual assistive-technology verification. Independent review, primary-source recheck and human acceptance remain open.
