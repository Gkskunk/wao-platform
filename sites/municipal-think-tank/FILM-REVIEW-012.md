# Local Film Review Desk | Offline only

Stacked on #71 at 2fd030809c329750b88c1f17f5f17d5d8d66bef3. The four edition files are the normal entry points. No peer verifier, onboarding, auth, civic record, claim, deployment or API change. The edition CSP allows packaged scripts and blob video, not external media or connections.

## First run: prepare one private cut

Start with a fresh folder outside this repository. Use only material you have permission to edit and screen privately. Record the actual license or permission for every source ID separately. If rights are unclear, stop and use the text edition. Do not use the CI test signal as footage. No upload, music, narration, public release or account is needed.

### Edit in a local timeline

| Profile | Shot boundaries in seconds | Required content in order | Frames at 24 fps |
|---|---|---|---:|
| preview | 0, 5, 10 | Question; dated evidence | 240 |
| hero | 0, 6, 12, 18, 24, 30 | Question; dated evidence; evidence limit; practical check; invitation to contribute to an unofficial proposed WAO | 720 |

Use at least two distinct authorized source IDs. Alternate context and detail. Keep the labels “Illustrative geography”, “Unofficial” and “Fictional scenario” visible throughout. Compare each caption with the edition's source notes, especially dates and evidence limits. Never present generic imagery as a verified location. Burbank stays text-first; private inspection is not a City promotion.

Export the finished timeline as cut.mp4: H.264, 1920 × 1080, 24 fps constant, YUV420p, one video stream, no audio track (muting alone is insufficient), at most 128 MiB. Use the exact duration with no extra title frames. Keep the original untouched.

### Prepare matching text files

Save UTF-8 with LF line endings. For a preview, cut.vtt could look like this. Replace the example text with accurate captions for your authorized edit; keep the exact timestamps, blank lines and plain WEBVTT header. Do not add cue IDs.

    WEBVTT

    00:00:00.000 --> 00:00:05.000
    Which deadline controls this notice?

    00:00:05.000 --> 00:00:10.000
    The January 1, 2027 snapshot shows two conflicting clock labels.

In cut.edl.csv use seconds, exclusive end times and actual source offsets. Here the first clip starts 12 seconds into source A and the second starts 3 seconds into source B:

    recordIn,recordOut,stockID,srcIn,srcOut
    0,5,A,12,17
    5,10,B,3,8

For a hero, instead make five VTT cues and five CSV rows spanning 0–6, 6–12, 12–18, 18–24 and 24–30 seconds. For example the last cue is 00:00:24.000 --> 00:00:30.000 and its row could be 24,30,B,8,14. Each source interval must be exactly six seconds. Keep source IDs private and do not include personal names or paths.

### Verify and create the review manifest

Run from this checkout's root. Set PRIVATE to the absolute path of the fresh folder with all three cut files. Set CHECKER to the absolute path of the separately reviewed #57 scripts/civic-cinema/check.py at c07a78985c35558ccac999dd247d20e416de3e02. For this private preparation step only, #57 needs Python 3.11+, FFmpeg and FFprobe. It creates adjacent sample images. Use a fresh copy for each attempt. Do not install a runner dependency for the browser tests.

    (set -euC
      : "${PRIVATE:?Set the private folder}" "${CHECKER:?Set the reviewed checker path}"
      profile=preview
      edition=la
      python3 -B "$CHECKER" "$profile" "$PRIVATE/cut.mp4" > "$PRIVATE/technical.json"
      node scripts/civic-film-sidecar.mjs "$edition" < "$PRIVATE/technical.json" > "$PRIVATE/unknown-rights.json"
    )

Choose hero instead of preview for a 30-second cut and the correct edition key below. The default output holds playback. Inspect the samples, source evidence and rights. Only if local screening permission is actually documented, use the same edition key to generate the viewing manifest:

    (set -euC
      : "${PRIVATE:?Set the private folder}"
      edition=la
      node scripts/civic-film-sidecar.mjs "$edition" --documented-local-review < "$PRIVATE/technical.json" > "$PRIVATE/review.json"
    )

Do not edit review.json. If either step fails, stop; never use a partial output. The flags above prevent overwriting earlier outputs. A technical HOLD is expected, not a release or authentication of rights.

### Inspect in the local desk

With Node 22 and project dependencies installed, generate the pilot pages and open your edition. Replace la with the same key used for the sidecar:

    node sites/municipal-think-tank/generator/generate.mjs --state CA --out .wao-preview/civic-local-preview
    open .wao-preview/civic-local-preview/public/desk/la.html

Select Local film review, choose cut.mp4 and review.json, then verify. The original VTT and CSV are inputs to #57, not browser manifests. Inspect the shots, standardized source cues and original captions separately. A mismatch, stale source or missing rights means stop. The optional local receipt remains untrusted and on HOLD. Clear files to end the session; downloaded files stay on disk.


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

Use the project's Node 22.23.5, installed dependencies and Playwright Chromium with H.264 playback. The browser tests read a SHA-256-pinned blank MP4 from tests/fixtures. No FFmpeg or FFprobe is required for parity. Fixture time is fixed only in tests. See tests/fixtures/README.md for the exact generation recipe.

    npm test
    npm run build
    CI=1 npm run test:e2e
    node --test tests/civic-film.test.mjs
    WAO_TEST_BASE=http://127.0.0.1:8788 node_modules/.bin/playwright test civic-film.spec.mjs
    (cd sites/municipal-think-tank && node generator/generate.mjs --out build && node generator/replay.mjs build && cmp MANIFEST.json build/manifest.json && node generator/check-output.mjs build && cd build/public/desk && shasum -a 256 -c SHA256SUMS)

Check the no-script edition, source IDs, swapped bytes, duplicate fields, replacement while reading and after review, missing rights, clock expiry, keyboard seeking and exact export digests. Phone tests are emulation, not hardware certification.
