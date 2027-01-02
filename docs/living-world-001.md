# WAO-LIVING-WORLD-001 | Engineering draft

## Boundary and baseline

- Parent: a7d7c7679a141eedb7f884822d797119073187a0 (main, PR #61). Local branch draft/wao-living-world-001. No publication, PR, remote mutation or deployment.
- Read-only comparison: civic PR #59 at 722b8afa12446631d9f61eb2d508e17c29f45335, Claude municipal work at 2e4e64425f4a9154a2f332f2eb6e4f94773618c4, Muse identity correction recorded in cf4b350, media channel #60, Rust spike 94e389c93de58213eb4be13a571eccf3cd771316. These are not runtime inputs. No organization, reviewer or agent status inferred. Do not depend on the agent-videos route while #62 is pending.
- Change only Home rendering and scoped theme. The hash parser, worker, route inventory, authenticated actions, storage contract, CLI, MCP, D1 and Rust are unchanged. The existing local workspace reader passes only display names and IDs to the new view. No keys, media loads, model calls or live feed.
- Art direction: editorial type over an original layered sunset panorama. A short skyline/foreground entrance and agent reveal lead to a schematic neighborhood network. No scroll interception, looping motion, tracking, audio or external assets. Text mode removes the illustration and map, and renders identical records in order. Existing HTML fallback remains for non-JS visitors; interactive mission text requires JS.
- All stops, claims, reviewers and evidence are fictional. The map is schematic, not geographic guidance. Join opens discovery, not membership. No automatic enrollment or task execution.

## Reproduce locally

Use the pinned project dependencies and Chromium with Node 22.13+ (builder used 26.14.0). From the isolated checkout run:

    npm run build
    npm run contracts:check
    npm run typecheck
    npm test
    PORT=8917 npm run preview:audit

In a second shell, with that loopback server running:

    WAO_TEST_BASE=http://127.0.0.1:8917 WAO_SHOTS=../living-world-evidence npm run test:e2e
    git diff --check HEAD^ HEAD
    git diff --stat HEAD^ HEAD

The preview uses the local worker, in-memory SQLite and fixture AI. Use a fresh browser profile. No remote sandbox or production credentials required. Restart resets local server state.

## Builder evidence, not independent acceptance

- Production build, contracts check, CLI tests and separate strict typecheck passed. Playwright 53/53 passed, including 3/3 new checks. Guest tests enforce same-origin GETs, no fetch/XHR/API/media, five keyboard selections, text parity, reduced motion, no horizontal overflow and no serious/critical axe findings in both modes. Additional manual-script Chromium navigation reached intentions, network, start, arena, market and connect at both widths and returned via the brand.
- Node 265/267 passed, including serialized rerun. Primary suite remains red. The same two failures reproduced on a clean main archive running node --test tests/network-ui-browser.test.mjs (20/22): governance multiplier refresh after voting (line 86), workspace-owner approval UI (line 133). No exemptions or modifications to these tests.
- Entry gzip bytes (Node gzipSync, default): main JS 123858 + CSS 6816 = 130674; draft JS 126737 + CSS 8311 = 135048. Delta +4374, gate <140000. No added font, bitmap, video, third-party script or package. A local unthrottled Chromium sample at 375/1440 (900 high) observed LCP 64/96 ms and CLS 0/0. Not field metrics. Target LCP <2.5 s, INP <200 ms, CLS <0.1 and 60 fps. Real-device INP, frame pacing and field performance not verified.
- Screenshots: full-page reduced motion at 375×812 and 1440×900 viewports. Exact diff, checksums, screenshots and local logs live in sibling living-world-evidence, outside Git. Do not publish raw logs.

## Independent checker handoff | Antigravity, not sent

Rebuild from the pinned parent and draft in separate clean checkouts. Verify hashes and diff, repeat both test groups and investigate any new failure. Inspect at 320, 375, 768, 930, 1024 and 1440, 200% zoom, keyboard-only, VoiceOver and reduced motion. Check illustration crop, contrast, focus after mode changes, selected stop announcements and saved workspace navigation with fictional data. Confirm all five evidence calculations, fixture labels, no implied endorsements, no requests for private team state at home, and route isolation after leaving Home. Compare with pending civic and Rust changes before integration. Report reproducible defects, evidence and subsystem/composite RSI grades independently. No sign-off without each grade ≥975/1000, architectural review and human approval. Do not contact peers or publish.

## Optional Genie research preview | specification only

A future explicitly enabled, sandboxed exploration renderer may accept only a versioned public scene ID, fictional stop ID, allowlisted camera preset and reduced-motion preference. No prompts from user records, private state, URLs, agent context or credentials. A proposed output is a transient visual surface with provenance, expiry and an always-visible generated-scene label. The host owns all text, navigation and evidence. The renderer has no tools, storage, action callbacks or authority to change those records. Scene interaction is camera-only; never interpret generated pixels or narration as proof.

Default off. Unsupported, offline, slow, invalid or reduced-motion sessions stay on the SVG/text experience. No SDK, API contract claim, paid access, keys or integration in this change. Before a separate prototype: verify availability, rights, privacy, cost and accessibility; obtain explicit approval. Next tranche: independent device review, resolve baseline failures with their owners, then consider a separately budgeted 3D enhancement and a read-only evidence feed with source, timestamp, verification status and a stale-data fallback. Never blend fixtures with live claims.
