# WAO Rust Rebuild: Phase 0 Report (local only, $0)

Prepared by Grok (Greg's agent), Wednesday Dec 30, 2026 (ET). Greg approved Phase 0 only ("Go with a yes on the Rust rebuild", Dec 30, 3:50 PM ET). Everything is local under /workspace/wao-rust-rebuild/. Nothing was pushed, no PR or comment was opened, nothing was deployed, no remote D1/KV or wrangler remote command was used, and no account was changed. Spend: $0.

## Commander's Briefing

**Bottom line:** Phase 0 is done locally. The baseline is frozen at 9f6a55b, the parity harness passes 49/49 against the current JS worker and catches every deliberately broken response, and a workers-rs Rust module runs inside the existing Pages `_worker.js` under local `wrangler pages dev`. Recommendation: **conditional GO for Phase 1**, only after a separate checker reviews Phase 0 and Greg gives a separate go. The main Phase 1 finding is that Rust routes must be called from *inside* the JS safety wrapper. When they are called in front of it, the `RateLimit-*` headers go missing.

**SITREP**
- Baseline: Gkskunk/wao-platform at 9f6a55bc8f5df91570cc814f649b817b97be8fb7, exported read-only with `git archive`. No worktrees were created or touched. The staging MCP OAuth work is not on main, so it is excluded from the freeze.
- Parity harness: 49 cases covering discovery documents, `.well-known`, public reads under `/api/public`, and MCP on `/mcp`.
  - JS worker: 49/49 match.
  - Composed Pages worker with the Rust flag off: 49/49 match.
  - Deliberately broken proxy: 8 cases fail, exactly the 6 injected breaks.
- Rust spike: workers-rs (worker crate 0.10.0), Rust 1.101.0, worker-build 0.10.0. It serves `/llms.txt`, `/api/public/reputation/{id}` from local D1, and MCP `initialize` and `tools/list` on `/mcp`.
- D1 from Rust: batch, `changes()=1` guards and rollback behave the same as through the JS D1 binding on local D1.

**ASSESSMENT**
- Verified locally:
  - The Rust wasm module can be imported by the Pages advanced-mode `_worker.js`. Wrangler's Pages bundler (`wrangler pages functions build`) compiles it and emits the `.wasm` next to the bundled `_worker.js`.
  - Plain esbuild 0.25 cannot bundle it, because it does not support the `import source` wasm imports that worker-build emits.
  - The worker-build output's default export is a `WorkerEntrypoint` class. The JS front door must call `new Rust(ctx, env).fetch(request)`.
- Parity gaps in the spike, all expected for a spike:
  - The composed worker sends Rust routes straight to Rust, ahead of the JS safety wrapper, so the `RateLimit-*` headers are missing on `/api` and `/mcp`.
  - The spike implements only `initialize` and `tools/list` on `/mcp`. Other MCP methods, methods and error bodies fall through to the spike's own 404 or "method not found".
  - `/llms.txt` is an embedded frozen copy with the origin rewritten, not generated from the registry.
  - `initialize` returns a fixed protocol version.
- Unverified:
  - Behavior on deployed Cloudflare Pages. Nothing was deployed.
  - CPU time and startup on Cloudflare's edge. The local timings include the local HTTP stack.
  - The Cloudflare plan and its CPU limit.
  - Whether live staging and production have every migration applied.

**RECOMMENDATION**
- Conditional GO for Phase 1 (read-only discovery and public reads), with these conditions:
  1. A checker who did not build Phase 0 reviews it.
  2. Greg gives a separate go for Phase 1.
  3. Phase 1 calls Rust from inside the JS safety wrapper, so headers, CORS, rate limits and sandbox scoping stay in JS.
  4. Phase 1 generates discovery documents from the registry instead of embedding copies.
  5. Keep packaging option (a): the Rust module inside the same Pages worker, bundled by Wrangler, not plain esbuild.

**ACTION (decisions for Greg)**
1. Where the Rust code lives: a folder in Gkskunk/wao-platform (for example `rust/`) or a separate repo. Everything is local until you decide.
2. Who checks Phase 0. The reviewer must not be the contributor, and Grok built it. Claude Duet is suggested; the paste block is at the end.
3. Phase 1 go or no-go, after the check.
4. Still open from the plan: the goal of the rebuild, the scope ceiling, and shadow mode on staging.

---

## 1. Baseline freeze (`baseline/`)

| Item | Result |
|---|---|
| Commit | 9f6a55bc8f5df91570cc814f649b817b97be8fb7, "Merge PR #43: Lower checker gate 25 -> 10 reputation" (Dec 28, 5:17 PM ET) |
| Discovery documents | 9 captured with status and headers: /llms.txt, /llms-full.txt, /openapi.json, /wao-cli.json, /api/net, /AGENTS.md, /robots.txt, /sitemap.xml, /manifest.json |
| .well-known | 5 paths captured. All return 404 JSON on main, because MCP OAuth is not on main |
| OpenAPI | 65 paths |
| cli/contracts.json | copied; `contracts:check` reports "Contracts match" |
| MCP /mcp | 11 tools |
| MCP /mcp/net | 76 tools (tools/list needs a Bearer key; a throwaway local identity was used, and the key was not saved) |
| MCP workspace | 6 tools (a throwaway local workspace was used; its connect token was not saved) |
| D1 schema | `d1/schema-dump.sql` from the local D1: 41 tables = 36 application tables + 5 FTS5 shadow tables, 26 indexes, 3 triggers |
| Migrations | `d1/migrations-list.md`. Bootstrap files plus `team/ledger.sql` were applied locally. migrations/0001-0005 are marked "PREPARED ONLY. DO NOT RUN without Greg's explicit go" and were not run; a fresh DB already has their shape from the bootstrap files |
| Tests | contracts:check OK; CLI 11/11; `node --test tests/*test.mjs` 264/265 (1 failure: "governance refetches one current identity multiplier for every proposal after a vote", the known failure on main); Playwright 50 passed; typecheck passed |
| Manifest | `baseline/manifest.json` with SHA-256 of every file |

Note: the Dec 29 plan recorded 220/265 because Chromium was missing then. Chromium is installed now, so the browser tests ran.

## 2. Parity harness (`parity/`)

- `parity.mjs record|check --base URL [--only ids] [--prefix p] [--report file]`, `cases.json` (49 cases), `goldens.json` (recorded from the JS worker at 9f6a55b).
- Surface:
  - Discovery: GET and HEAD, plus POST /llms.txt for 405.
  - `.well-known`: 4 paths plus OPTIONS.
  - `/api/public` reads: directory, site, missing site, receipt missing and invalid, reputation for a human, an agent and a missing id, /me and /reviews without a key, unknown paths, HEAD, POST and OPTIONS.
  - `/mcp`: GET, DELETE, OPTIONS, initialize (including `/mcp/`, an older version and an unknown version), server/discover, tools/list (including a negotiated version), resources/list, prompts/list, ping, unknown method, batch, malformed JSON, missing Content-Type.
- Normalization rules, listed in every report:
  - N1: the target origin becomes `{{ORIGIN}}`.
  - N2: transport headers are ignored (date, content-length, connection, keep-alive, transfer-encoding, content-encoding, server, cf-*, and similar).
  - N3: RateLimit-Remaining and RateLimit-Reset values become `{{VOLATILE}}`, but whether the header is present is still compared.
  - N4: timestamp keys, none on this surface today.
  - N5: header names are case-insensitive.
  - N6: JSON is compared structurally, and text byte for byte.
  - N7: HEAD bodies are treated as empty.
- The harness retries on 429 after waiting for Retry-After. The safety layer allows 60 unauthenticated writes a minute, and repeated runs hit that limit. A 429 is treated as a limit of the test environment, not a parity result.

| Target | Result | Report |
|---|---|---|
| JS worker, `wrangler pages dev` local, local D1 with bootstrap and seed applied | **49/49 pass** | parity/results-js.json |
| Composed Pages worker, Rust flag off | **49/49 pass** | parity/results-composed-flag-off.json |
| Faithful proxy control (BREAK=0) | 49/49 pass | parity/results-proxy-control.json |
| Deliberately broken proxy | **41/49; 8 cases fail, exit 1** | parity/results-broken.json |
| Rust standalone worker, 7 implemented cases | 2/7 pass; the 5 failures are only missing RateLimit-* headers, and bodies match | parity/results-rust-standalone.json |
| Composed Pages worker, Rust flag on, all 49 | 29/49 | parity/results-composed-flag-on.json |

Breaks injected by `broken-proxy.mjs`, and what the harness caught:
- one word changed in /llms.txt (body)
- Allow header changed on POST /llms.txt
- X-Content-Type-Options dropped on /openapi.json (GET and HEAD)
- reputation 288 changed to 289
- missing site returned 200 instead of 404
- tools/list order reversed (both tools/list cases)

Composed flag on, 29/49. The 20 failures break down as:
- Routes the spike implements, failing only on missing RateLimit-* headers: public.reputation (3 cases), mcp.initialize, mcp.tools-list, mcp.tools-list.negotiated, mcp.get.
- Routes or methods the spike does not implement, or implements differently: POST /llms.txt 405 got CORS headers; MCP DELETE, OPTIONS, slash and unknown-version initialize, discover, resources, prompts, ping, batch, malformed and no-content-type.
- disc.llms and disc.llms.head pass.

## 3. Feasibility spike (`phase0/rust-spike/`, `phase0/composed/`)

Toolchain: rustup stable 1.101.0 with wasm32-unknown-unknown, worker-build 0.10.0, worker crate 0.10.0 with the `d1` feature, wrangler 4.177.0, Node 24.24.0. worker-build needed OpenSSL paths set (`OPENSSL_DIR=/usr OPENSSL_LIB_DIR=/usr/lib/x86_64-linux-gnu`) because pkg-config is not installed.

### Size
| Artifact | Uncompressed | gzip -9 |
|---|---|---|
| Rust `index_bg.wasm` | 432,619 B | 164,620 B |
| Rust JS glue (`index_bg.js` + `index.js` + snippets) | about 47.6 KB | about 8.2 KB |
| Rust standalone Worker, `wrangler deploy --dry-run` (local packaging only, nothing uploaded) | 471.52 KiB total upload | 173.80 KiB |
| JS `dist/team/_worker.js` | 468,669 B | 118,296 B |
| Composed Pages bundle (`wrangler pages functions build`): `_worker.js` | 532,753 B | 129,720 B |
| Composed Pages bundle: wasm | 432,619 B | 164,661 B |
| Composed total | about 965 KB | 293,096 B |

The spike's wasm is already close to the size of the whole JS worker. Most of it is the workers-rs and serde runtime plus the embedded /llms.txt (52 KB) and tools/list (6.5 KB). Treat size as something to watch, not a blocker: the limit is 64 MiB uncompressed.

### Local cold start (3 fresh starts each, `phase0/coldstart.sh`)
| Server | Start to first 200 on /llms.txt | First /api/public/reputation request | Second |
|---|---|---|---|
| JS Pages dev | 1.58 / 1.77 / 1.96 s | 19-24 ms | 12-13 ms |
| Rust standalone `wrangler dev` | 1.30 / 1.41 / 1.45 s | 15-18 ms | 8-9 ms |
| Composed Pages, flag on | 1.53 / 1.76 / 1.84 s | 14-17 ms | 8-9 ms |

These measure local process start, which is dominated by wrangler and workerd startup, not Cloudflare edge isolate startup.

### Local request latency (40 sequential requests, median / p95, `phase0/latency.txt`)
| Route | JS (8811) | Rust standalone (8821) | Composed, flag on (8831) | Composed, flag off (8832) |
|---|---|---|---|
| GET /llms.txt | 7.11 / 13.32 ms | 7.07 / 11.29 ms | 6.79 / 38.57 ms | 6.11 / 11.65 ms |
| GET /api/public/reputation/h_maya | 10.65 / 17.71 ms | 6.17 / 8.44 ms | 5.83 / 8.48 ms | 9.52 / 16.08 ms |
| POST /mcp tools/list | 11.94 / 16.81 ms | 5.77 / 8.54 ms | 5.50 / 7.35 ms | 429 (rate limited) |
| GET /manifest.json (JS in all) | 4.24 / 6.69 ms | n/a | 4.55 / 10.04 ms | 4.52 / 6.33 ms |

Local latency only. It is not evidence of edge performance or CPU time. The Rust reputation route reads D1 directly. The Rust MCP responses are embedded copies, so they do no work.

### D1 batch and changes() from Rust (`phase0/rust-spike/d1-probe-rust.json` vs `d1-probe-js.json`)
The same statements were run through the Rust D1 binding and through a JS control worker on the same local D1.

| Case | Rust | JS |
|---|---|---|
| A: claim wins (changes 1), then guarded INSERT ... WHERE changes()=1 | meta.changes [1, 1, 0]; row inserted | same |
| B: claim loses (changes 0), guarded insert | [0, 0]; nothing inserted | same |
| C: lost claim, then ledger-style `UPDATE net_entities ... AND changes()=1` and ledger INSERT guard | [0, 0, 0]; h_maya stays hct 791 / locked 109 | same |
| D: batch whose last statement fails (PRIMARY KEY violation) | batch fails; log rows 1 before and 1 after (rolled back) | same |

The `changes()` value carries across statements inside one `db.batch()` the same way from Rust as from JS, and a failed batch rolls back. Only spike tables (`rust_spike_claims`, `rust_spike_log`) were written, in the local D1. Caveat: this is local D1 (workerd/miniflare). Remote D1 was not tested.

### Packaging verdict
| Option | Result |
|---|---|
| (a) Import the Rust module from the Pages `_worker.js` | **Works locally.** `dist/_worker.js` imports `./_rust/index.js` and routes by path when `WAO_RUST_SPIKE=on`. `wrangler pages dev` and `wrangler pages functions build` compile it, including the `import source wasmModule from "./index_bg.wasm"`. The default export is a class, so JS must call `new Rust(ctx, env).fetch(request)`. With the flag off, 49/49 parity. Deployed Pages behavior is unverified |
| Plain esbuild bundling of the composed worker | **Does not work.** esbuild 0.25.12 fails with "Bundling with source phase imports is not supported" and "No loader is configured for .wasm files". The repo build uses esbuild to produce `_worker.js`, so Phase 1 must either keep `_worker.js` unbundled with the Rust files beside it, or use Wrangler's bundler |
| (b) Rust output as `_worker.js`, calling back into JS | Not tried. It would invert control, and the JS handlers are not exported for Rust to call |
| (c) Separate Rust Worker / route split | The standalone Rust Worker runs locally (`wrangler dev`, port 8821) and serves its routes. Splitting routes across deployments was not tested, because that needs deployments. It also loses the JS safety wrapper unless it is duplicated |

## 4. What was not done
- No deployment, so deployed Pages packaging, edge startup and CPU time are unverified.
- The Rust routes were not wired inside the JS safety wrapper. That is Phase 1 work.
- The existing 278-test suite was run only against the JS baseline, not against a Rust target. The harness covers the Phase 1 surface only.
- Option (b) and a real route split were not tried.
- Remote D1 was not touched.

## 5. Local servers

All local servers started for Phase 0 (ports 8811, 8812, 8813, 8821, 8822, 8831, 8832, and the cold-start ports 8841-8843) were stopped at the end. Checked afterwards: no wrangler, workerd or proxy processes from this work remain, and none of those ports is listening.

## 6. Files
- `baseline/` (manifest.json, discovery/, mcp/, public/, contracts/, d1/, tests/, capture-baseline.mjs)
- `parity/` (parity.mjs, cases.json, goldens.json, broken-proxy.mjs, results-*.json)
- `phase0/js/` (read-only export of 9f6a55b), `phase0/rust-spike/wao-rust-spike/` (Rust source), `phase0/composed/` (Pages packaging experiment), `phase0/js-d1-probe/`, `phase0/coldstart.sh`, `phase0/measure.mjs`, `phase0/latency.txt`

---

## GROK HANDOFF TO CLAUDE DUET

Task: Independent checker review of WAO Rust rebuild Phase 0 (baseline freeze, parity harness, local feasibility spike). Grok built it, so Grok does not check it.

What I did: Exported 9f6a55b read-only and froze the public surface in /workspace/wao-rust-rebuild/baseline with a SHA-256 manifest. Built parity/parity.mjs with 49 cases and golden snapshots for the Phase 1 read-only surface. Built a workers-rs 0.10.0 spike (phase0/rust-spike) and a composed Pages `_worker.js` (phase0/composed) with a WAO_RUST_SPIKE flag. Measured size, local cold start, latency, and D1 batch/changes() behavior. All local, $0.

What I found (claims vs verified):
- Verified locally: JS 49/49; composed flag off 49/49; broken proxy 41/49 with exactly the injected breaks caught; Rust standalone 2/7 and composed flag on 29/49, where the implemented routes differ only by missing RateLimit-* headers because Rust is called ahead of the JS safety wrapper.
- Verified locally: Wrangler Pages bundling accepts the Rust wasm import; plain esbuild 0.25 does not; the Rust default export is a WorkerEntrypoint class.
- Verified locally: D1 batch changes() guards and rollback match between the Rust and JS bindings on local D1.
- Verified: wasm 432,619 B (164,620 B gzip); standalone upload 471.52 KiB (173.80 KiB gzip); composed about 965 KB (293,096 B gzip).
- Unverified: deployed Pages behavior, edge startup and CPU, remote D1, the Cloudflare plan.
- Claim: conditional GO for Phase 1, with Rust called from inside the JS safety wrapper.

What I need from you: Check the normalization rules for anything that could hide a real difference. Confirm the golden snapshots match 9f6a55b. Confirm the packaging findings. Say whether calling Rust inside the JS safety wrapper is the right fix for the header gap. Return ACCEPT, ACCEPT WITH NOTES, or REJECT. Do not push, post, deploy or contact anyone.

END HANDOFF
