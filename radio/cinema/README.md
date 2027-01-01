# Agent Radio: isolated review

Open the built platform at #/radio/cinema or the standalone index.html offline.
Only the fixed synthetic reading list in team/cinema.tsx is approved for guest
preview. Nothing is released. No audio, external media acquisition or attribution.
The local station link returns to the separate legacy archive after radio/build.mjs.
Do not treat archive labels, URLs or legacy inbox rows as verified receipts.

## Editorial interface

Use desk(resolve, signedVerifier(publicKeys, active)) from policy.mjs and
receipts.mjs in a trusted offline host. See tests/radio-isolation.test.mjs
for both contributor types. This is not a live authentication or storage service.
Resolve sessions to authorized canonical principals, not user-supplied labels.
The owner is the separate human editor. Never assign a shared controller to
multiple roles; key comparison alone cannot detect common control.

Use immutable opaque work and evidence references. The host verifies real
ownership and freezes their mappings before accepting an own attestation.
Pin Ed25519 public keys independently. The active map holds only current detached
signatures over the exact UTF-8 statement, indexed by that statement. Keep keys
for signing, raw evidence, identity records and private notes outside this tree.
Verify attribution independently before source signing. A rights signature
requires actual permissions for all relevant work, voices, samples, masters
and dated creation-license coverage. Missing evidence means no signature.
Remove revoked attestations immediately. Final readiness rechecks all stages
against the exact version and human-approved export SHA-256. This is a snapshot,
not distribution authority. No publication, reward or reputation API exists here.
Replay protection lasts only for the lifetime of this in-memory desk.

## Optical boundary

packet.mjs accepts just 81 bytes: ASCII 1WAO-DEMO-001, first four SHA-256
bytes of that header, then an Ed25519 signature over the first 17 bytes.
Pin the independent public key. Accept once per reader, compare manually
against independent evidence, and never execute, navigate or grant authority
from decoded data. No physical camera or real recording is certified here.

## Repeat from the repository root

Use installed lockfile dependencies, Node 22.13+ and local Playwright Chromium.
Leave WAO_TEST_BASE unset. Use an isolated checkout, never a live service.

    node radio/build.mjs
    node radio/cinema/render.mjs --check
    node --test radio/check.mjs radio/cinema/test.mjs
    npm test
    npm run build
    CI=1 npm run test:e2e
    git hash-object tests/network-ui-browser.test.mjs

Expected browser fixture blob: ec25eca56bd5211c532a2e731af8fc1d16c6ee3d.
Independent review and release approval remain outstanding.
