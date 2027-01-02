# Municipal coverage 003

Local extension of draft #67 at eafe802d002d41c327e6be3d56d355e3d4db767b. No live claim or account flow.
Use Node 22.23.5 with the repository's installed dependencies and Playwright Chromium. From this directory:

    node generator/generate.mjs --out build
    node generator/replay.mjs build
    cmp MANIFEST.json build/manifest.json
    node generator/check-output.mjs build
    (cd build/public/desk && shasum -a 256 -c SHA256SUMS)
    python3 -m http.server 8080 --bind 127.0.0.1 --directory build/public

Use a fresh output directory for a separate run. The writer replaces its own marked output.
Browse http://127.0.0.1:8080/coverage/ or follow the directory link. Search by ID, name or filing city.
Try us:place:0644000, an IRS-only chamber filter, and the shared-domain filter. The state table and
exceptions work without JavaScript. Search needs local HTTP. The offline peer desks remain separate.
The UI reads a local roster, not the live network. No external search, storage or contact submission.

From the repository root:

    node --test tests/municipal-coverage.test.mjs
    npm test
    npm run build
    CI=1 npm run test:e2e

## Reading evidence

- The paired JSON documents carry the same binding. Five-digit county and seven-digit place codes
  stay strings with leading zeros. State prefixes must agree. Consolidated aliases are resolved once.
- Chamber IDs use a versioned SHA-256 prefix of the normalized state, IRS name and filing city.
  This is a snapshot matching key, not an EIN or a legal identifier. A change in filing name or city
  needs human reconciliation. The four pilot desk keys are unchanged, not claim credentials.
- Duplicate IDs or routes, missing required evidence, inconsistent registry rows and unresolved aliases
  fail the build. Same-state names in different filing cities remain separate and held, as are shared
  domains. These are deterministic screens, not comprehensive fuzzy matching or proof of uniqueness.
- All rows are candidates and unclaimed. A reviewed website is not a verified organization.
  No reviewed claim authority is present in this snapshot. Geographic scope, affiliation, active status
  and current service areas remain unverified. IRS candidates are nonprofit filing records, not a licensed
  chamber directory. Do not infer national completeness from 56 indexes or assume zero where no source exists.
- The report includes state × type × source intersections. Evidence overlaps. Registry references include
  leads and shared domains, not just state matches. Missing population omits chambers. Missing topics
  counts profiles with zero linked topics. Territory, township and ZIP limitations remain as in README.

## Replay and refresh

Read public/coverage/receipt.json and roster.json together. Each records entry identifies the one-based
data row in the corresponding sourceFiles item, excluding the CSV header. File digests, retrieval metadata,
the geography projection and ZIP reference bind the source snapshot. The roster digest separately binds
its scope, sorted candidates, evidence links, counts and exceptions. The CLI recomputes from local inputs
and compares both documents and the manifest, returning nonzero on drift. It does not authenticate the
publisher, certify source accuracy or verify every unrelated output byte. Compare the independently
rebuilt manifest for full generator parity. This is not a signature.

No new download is needed. See README and sources/retrieval.json for upstream URLs, reuse boundaries
and raw checksums where available. Census queries have recorded counts and a pinned local projection,
not raw response hashes. A new input needs explicit reuse/privacy review, updated pins and new tests
before use. The current snapshot does not accept arbitrary replacement datasets or unpinned site reviews.
No hidden raw directory, chamber membership list or private contact export is required.

## Opt-in boundary

Only a non-held candidate offers draft preparation. The checkbox starts unchecked. Changing filters,
withdrawing consent or pressing Escape clears the draft. This page cannot request a key or submit a claim.
The JSON is untrusted input. The internal claimPreflight(buildDirectory) function replays trusted local
data, requires the exact opt-in fields and existing explicit human attestation, then reads /api/net/me
through the existing WAO worker with the caller's authorization and sandbox isolation. It rejects absent,
inactive, demo, app and agent identities. Test actors exist only in isolated in-memory fixtures.
Even a successful preflight returns manual-review-required with claimed and submitted false.
No live endpoint, receipt of authority, rights transfer, admin approval, registration, contact or deployment.
Any future submission must independently verify representation and require separate human approval.
