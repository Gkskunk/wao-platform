# Civic editions 4D | Local review only

Parent: 722b8afa12446631d9f61eb2d508e17c29f45335. No remote mutation or public preview. The existing directory, candidate identity, simulated claim controls and policy studio remain distinct. No identity or claim is needed to read or draft.

## Reproduce at the repository root

Use Node 22.23.5, installed lockfile dependencies, local Playwright Chromium, Rust and the installed wasm32-unknown-unknown target. No network install needed on the review Mac.

    node scripts/civic-permit.mjs
    node sites/municipal-think-tank/generator/generate.mjs --state CA
    open sites/municipal-think-tank/build/public/desk/la.html
    npm test
    WAO_TEST_BASE=http://127.0.0.1:8788 node_modules/.bin/playwright test civic-editions civic-interop
    (cd sites/municipal-think-tank && node generator/check-output.mjs && cd build/public/desk && shasum -a 256 -c SHA256SUMS)

The test base disables the default server. The two specs use file URLs and offline contexts only. Edition HTML has no scripts or media. The studio requires JavaScript. All visible source links are optional external navigation. Pathways is the existing local demo, not a service. Do not enter personal data. JSON exports remain on disk.

## Checker handoff

1. Start at desk/index.html#discover. Search 90028: distinguish Los Angeles from the Chamber. Open each local profile and its think tank. Check that non-pilot profiles do not acquire an edition or claim path.
2. LA: preserve both clocks and hold for addenda. Glendale: do not infer the license, walk, bond or time zone from SPEC 3874. Hollywood: distinguish a historical committee listing from a position or City action. URLs, checked dates and limits come from generator/desk/records.json, not refreshed live.
3. Burbank: compare the Step 2 text at https://www.burbankca.gov/web/police-department/permit-process-guidelines with the FAQ before real use. Source snapshot checked 2027-01-01. Four qualifying days must hold; five meets only the extraordinary timing threshold. Check holidays and evidence independently. No Friday inference, filing, fee calculation or permit. Film Burbank controls issuance. No City authorship, creative clearance or approval implied.
4. Rust computes missing qualifying days for pre-counted inputs. Node runs the WASM at verification time and compares both examples to permit.json. Only use --write after reviewing a policy change. The generator rejects unexpected projections. No browser WASM exception, calendar engine or new claim evidence.
5. Open a draft by keyboard. Change the source and check the suggested task clears. Try a mismatched story and place. Check the role, source, task, pending independent review and pending human decision in the local export. Confirm backtracking resets export and no network or activation occurs.

Builder evidence: 310 tests, typecheck, 5 Chromium cases, automated axe WCAG 2 A/AA and 2.1 AA tag checks on four front doors at 320/390/1366 CSS pixels, 804 WASM input pairs, 965 candidate pages and 7,780 local links. No real devices beyond the build Mac, manual screen reader audit, live source refresh, full unrelated platform browser suite or independent score claimed. Hold for independent review and human decision.
