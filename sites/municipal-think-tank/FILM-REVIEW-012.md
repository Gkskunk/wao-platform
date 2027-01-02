# Local Film Review Desk | Offline only

Stacked on #71 at 2fd030809c329750b88c1f17f5f17d5d8d66bef3. The four edition files are the normal entry points. No peer verifier, onboarding, auth, civic record, claim, deployment or API change. The edition CSP allows packaged scripts and blob video, not external media or connections.

## Use an existing permitted local cut

1. Use the separate #57 cut verifier at c07a78985c35558ccac999dd247d20e416de3e02 in its own private working area. Its check.py takes preview or hero and a silent H.264 1920 × 1080, 24 fps MP4 with matching VTT and edit list. It writes samples next to the film. Keep the original, samples and paths outside this repo. Save the successful JSON stdout as technical.json. Do not run a cut merely because somebody supplied files; establish private screening rights first.
2. From the 012 checkout run the adapter below, substituting your edition key. Use shell redirection to a fresh private destination outside the repository. The explicit flag is only for a person with documented local viewing rights. Omitting it produces an unknown-rights HOLD without playback. Never edit the resulting canonical JSON.

       node scripts/civic-film-sidecar.mjs la --documented-local-review < "$PRIVATE/technical.json" > "$PRIVATE/review.json"

3. Open the corresponding built edition and select Local film review. Choose the MP4 and review.json, then Verify selected files. No upload, autoplay or background retrieval. Select a time to pause and inspect that beat. Review the visible footage, original VTT, rights and evidence separately. The desk supplies standardized source captions, not a transcription or proof that the edit illustrates them. The browser is not a replacement for #57's technical decoding.
4. Only after inspecting the actual material, attest and record a local note. Download is a separate optional action. A receipt is an untrusted local self-report, never consent, identity, endorsement or permission to release. All releases stay HOLD. The app stores no session or media. Exported files, operating-system recents and browser download history are outside the app. Clear files or leave to discard the session.

| Edition key | Pinned record | Source key |
|---|---|---|
| la | la-231594 | lahd-calendar |
| glendale | glendale-3874 | glendale-purchasing |
| burbank | bor-permit-01 | burbank-guide |
| hollywood | hollywood-policy | chamber-calendar |

## Binding and limitations

The exact schema is defined by film-contract.js: UTF-8 JSON, two-space indentation, prescribed field order, LF and one final newline. No BOM, duplicate fields, additions or alternate labels. Maximum 16 KiB sidecar, 128 MiB MP4. Five 6-second beats or two 5-second beats. The SHA-256 binding covers the manifest before its binding field. The separate source digest covers the local places, all records, synthetic permit context and four fixed source bindings. This is not the national roster hash. The browser hashes the selected film and sidecar using Web Crypto; it plays a Blob of the verified bytes only.

The local screening rule is seven UTC days from the checked date, not evidence of ongoing currency. January 1 records expire January 8 at 00:00 UTC. Recheck sources and rebuild; do not change the clock to review real material. Selection changes, navigation, mismatches, expired checks or a ten-minute session timeout discard the active review. Wrong edition, hash, dimensions, duration, missing rights and unexpected fields cannot enable export. Text and source notes remain available without scripts.

These hashes are not signatures. Somebody can fabricate a new technical receipt or rebuild a manifest. The tool cannot establish ownership, semantic accuracy, geographic truth, actual rights or reviewer identity. Never use this note for activation, contribution credit or publication. Burbank remains text-first with no City-facing film supplied.

## Reproduction for a checker

Use the project's Node 22.23.5, installed dependencies, Chromium with H.264 playback and local FFmpeg with libx264. Browser fixtures create a bounded silent blank signal in memory, not a real cut. Fixture time is fixed only in tests.

    npm test
    npm run build
    CI=1 npm run test:e2e
    node --test tests/civic-film.test.mjs
    WAO_TEST_BASE=http://127.0.0.1:8788 node_modules/.bin/playwright test civic-film.spec.mjs
    (cd sites/municipal-think-tank && node generator/generate.mjs --out build && node generator/replay.mjs build && cmp MANIFEST.json build/manifest.json && node generator/check-output.mjs build && cd build/public/desk && shasum -a 256 -c SHA256SUMS)

Check the no-script edition, source IDs, swapped bytes, duplicate fields, replacement while reading and after review, missing rights, clock expiry, keyboard seeking and exact export digests. Phone tests are emulation, not hardware certification.
