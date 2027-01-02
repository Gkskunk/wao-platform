# Civic cinema 013 | Three municipal resource editions

Base #73 at 45a6c7421df63e3aa33ed600dfb201cad310f71c. No change to #76's separate homepage or assembly. The regional route is part of the existing static generator, evidence explorer and private drafting desk. There is no new server, worker, official integration or claim path.

## Run and verify locally

From the repository root, with Node 22 and existing dependencies:

    node sites/municipal-think-tank/generator/generate.mjs --out sites/municipal-think-tank/build
    open sites/municipal-think-tank/build/public/desk/oxnard.html
    open sites/municipal-think-tank/build/public/desk/duluth.html
    open sites/municipal-think-tank/build/public/desk/santa-fe.html
    open 'sites/municipal-think-tank/build/public/desk/index.html'
    (cd sites/municipal-think-tank && node generator/replay.mjs build && cmp MANIFEST.json build/manifest.json && node generator/check-output.mjs build && cd build/public/desk && shasum -a 256 -c SHA256SUMS)

Use Compare cities on the desk, or Explore policy data from a regional edition. The resource collection is separate from the original four-body ZIP view. Select a record, compare both sources and open the private proposal. The local JSON preserves both sources, the limits, alternative choices and a pending independent task. A self-review cannot settle the question.

### Evidence present

The versioned public extract is generator/desk/regional.json. Its byte digest is pinned in regional.mjs. The output desk/regional-manifest.json records the matching digest, regional film source snapshot, linked profile keys, hold status and absence of media. Regional bindings cover all three records pairs, including uncertainty, editorial cues and Census data; the older four use their original digest input. Regenerate the extract and pin only after an independent source check. An unexpected change stops the build rather than silently accepting a new source. A state-only build may lack out-of-state profile pages; the desk still offers the three text editions, not nonexistent profile links.

### Evidence unavailable

    node sites/municipal-think-tank/generator/generate.mjs --state CA --without-regional-evidence --out .wao-preview/013-absent
    open .wao-preview/013-absent/public/desk/oxnard.html

An absent input or explicit omission generates a dated HOLD with no regional film or proposal controls. A changed pack is an error, not an absence. This tests static generator behavior only. It does not exercise or replace the optional loopback package or hosted missing-package fallback in sibling #76 (7a66d0dc5a3fa7fccf670f8d75fc9cef50c3b468). CI builds both local states from public code; it neither downloads private films nor asserts that the hosted homepage has the package.

## Source ledger | Read January 2, 2027

For each record, source and checked apply to its observed fact and qualification. day is interpreted only with dateKind. For undated pages it denotes the observation date, not a publication, meeting or deadline. constraint and unknown mark limits; question, task, comparisons and options are independent exercises, never city policy. No individual contact data is needed.

- Oxnard, CA (0654652): [park amenities](https://www.oxnard.gov/locations/parks/beach-park) list a picnic shelter and tables. [Reserve a Park](https://www.oxnard.gov/public-works/parks/reserve-a-park) names Oxnard Beach Park Pavilions as an exception to the general rule. Neither record maps a particular shelter to an available booking. Check facility identifiers separately.
- Duluth, MN (2717000): [route description](https://duluthmn.gov/parks/parks-trails/parks-listing/lakewalk/) is not a dated accessibility claim. The [project update](https://duluthmn.gov/parks/parks-trails/current-projects/lakewalk-coastal-improvements/) describes the December 30, 2026 winter pause and gravel patches. March or April 2027 is conditional. The maintenance notice exercise is not a procurement solicitation.
- Santa Fe, NM (3570500): the [recreation directory](https://santafenm.gov/community-services/recreation/recreation-programs-and-leagues) and the [December 2026 Senior Scene](https://santafenm.gov/December_2026_SeniorScene-WEB.pdf) activity calendar concern different audiences. Ceramics is not evidence of a beginner wheel course, eligibility, fees or an open seat.
- Map: [US Census TIGERweb 2020, layer 26](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Census2020/MapServer/26/query?where=GEOID%20IN%20%28%270654652%27%2C%272717000%27%2C%273570500%27%29&outFields=GEOID%2CNAME%2CINTPTLAT%2CINTPTLON&returnGeometry=false&f=json). INTPTLAT/INTPTLON are internal reference points for the named incorporated places, not film locations, venues, boundaries or routes. The coordinates are also readable without the plot.

## Film and browser checks

Use the procedure in FILM-REVIEW-012.md with keys oxnard, duluth or santa-fe. The five six-second hero beats and two five-second teaser beats are editorial summaries of the January 1 briefs. They are not transcripts, evidence of local capture or a claim that new January 2 findings appeared in the original cuts. Keep the original VTT, technical receipt and rights records private. A valid hash is not permission. Recheck the January 2 pack before January 9 UTC playback expiry. All releases stay on HOLD.

    export WAO_FILM_BROWSER=chrome
    node tests/helpers/film-codec-preflight.mjs
    node --test tests/civic-regional.test.mjs
    WAO_TEST_BASE=http://127.0.0.1:8788 node_modules/.bin/playwright test civic-regional.spec.mjs
    npm test
    npm run build
    CI=1 npm run test:e2e

The browser spec uses offline file URLs and the existing synthetic fixture. It checks the four sizes 320, 390, 768 and 1280 CSS pixels, keyboard, touch emulation, accessibility rules, city matching, export, unknown rights, replacement inputs and absent data. No real media, personal records, private manifests or stock sources belong in the checkout.
