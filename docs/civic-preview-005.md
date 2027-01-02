# Wise Autonomous Organization (WAO) | Seven-edition guest preview

Stacked only on #76 at 7a66d0dc5a3fa7fccf670f8d75fc9cef50c3b468. The independent #77 source is a read-only build input, not a merged branch. No external service or real authority is required. Keep the preview on loopback.

## Start

With installed dependencies, Node 22.23.5, Git, tar and an existing local repository containing the exact #77 object, run from this checkout:

    node scripts/assemble-seven.mjs "$CIVIC_REPO"
    npm run build
    WAO_CIVIC_MODE=seven PORT=8917 npm run preview:audit

Open the local server on port 8917 at /#/ and choose Explore civic evidence. The same seven links are on /#/practice/civic before a fictional submission. Pick an edition, read the dated source and limit, compare findings, select either proposal and inspect the tradeoff and independent check. Leave undecided clears the selection. Return to onboarding demo starts fresh; Back to the world returns home. No note, decision, identity or progress transfers. Stop the preview before running Playwright.

## Pins and boundaries

- #77 revision: 774e7d22c1e4b956c3a8b9eade88f4b769e68561
- Git tree: df63573395bd77598e3014c8c3a575d23127ed13
- National desk SHA256SUMS digest: 0490b95b2e713a86f51cabacee74ab27663bbd3699677bc1756e62909f7ed29f
- Regional input digest: ead759fb94f5b3af5398d3520f6ec26996480553a6aaa3909f446e6f28c5d09d
- Local .wao-preview/civic-005.json digest: ec3f581ef5909142244ffa1f1d22460e4347ecbf9d4ba95848f78e484c0c46c7

The assembler verifies the exact tree before running its generator in a temporary archive of only the municipal subtree. It replays the national roster, then checks the pinned manifest before processing its 30 members. It projects the edition headings, frames, dated evidence, source hostnames, questions and limits. Los Angeles and Burbank explicitly use two readings of one record, not independent corroboration. The regional options come from #77. The earlier four have local teaching alternatives. All seven are independent practice, not live findings.

Only the byte-pinned projection and stylesheet enter the ignored local packet. No executable peer HTML, peer script, media, absolute source link, cut manifest, file picker, private input, root app state or real message is passed to the edition renderer. It serves inert HTML and CSS with native disclosures and radio controls. The packet is installed by atomic rename; failure leaves the last valid packet intact. The server revalidates the bytes on each civic request. A marker in an already open tab is not authorization: stale links return 503 if the packet has changed. Reload to update the selector.

The default mode uses #76's civic-004.json and /__civic/ routes. Seven mode uses only civic-005.json and /__civic/005/. Neither mode substitutes the other. WAO_CIVIC_OFF=1 forces unavailability. Unsupported mode names stop startup. Unknown assets return 404 and non-GET civic requests return 405. No package or route is added to the production worker. The root guest selector requires the loopback preview marker.

## Recheck

For full local positive verification, the source repository must contain #71 and #77. Assemble both using the two separate commands. Do not commit the packets or generated assets.

    node scripts/assemble-civic.mjs "$CIVIC_REPO"
    node scripts/assemble-seven.mjs "$CIVIC_REPO"
    npm run build
    WAO_REQUIRE_CIVIC=1 WAO_REQUIRE_SEVEN=1 npm test
    CI=1 WAO_CIVIC_MODE=seven WAO_REQUIRE_SEVEN=1 npm run test:e2e
    CI=1 WAO_REQUIRE_CIVIC=1 npm run test:e2e -- civic-package.spec.mjs
    CI=1 WAO_CIVIC_MODE=seven WAO_CIVIC_OFF=1 npm run test:e2e -- civic-package.spec.mjs
    node scripts/check-civic-modes.mjs

The last command runs disposable loopback fixtures for wrong-slot, missing, altered, mixed, restored and wrong-revision packages. It never modifies the original packets. The positive seven tests cover keyboard navigation, reduced motion, mobile width, axe serious/critical findings, no browser storage, same-origin GET only and the return to fresh practice. In a fresh checkout without .wao-preview run npm test, npm run build and CI=1 npm run test:e2e for hosted-style fallback. That run cannot substantiate the optional positive path. Neither run constitutes a hosted CI result, independent approval, publication or a real action.
