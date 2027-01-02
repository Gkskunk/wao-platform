# WAO Rust Phase 1: dormant contract slice

See [DIRECTORY.md](DIRECTORY.md) for CORE-004's offline public WAO list/detail example, local browsing, synthetic replay and Worker oracle.

## CORE-003 | Offline evidence review

From the platform repository root, run this one command with the existing cached Rust toolchain:

~~~sh
cargo run --quiet --offline --locked --manifest-path rust/phase1/Cargo.toml --bin wao-verify -- demo
~~~

This verifies an embedded synthetic Wise Autonomous Organization (WAO) case. It does not read an external submission. For a supplied synthetic packet, use **verify**, not demo. No command defaults to a passing result.

~~~sh
cd rust/phase1
cargo build --quiet --offline --locked --bin wao-verify
bin=target/debug/wao-verify
"$bin" emit | "$bin" verify
"$bin" emit open | "$bin" verify open
~~~

Use the configured target directory if CARGO_TARGET_DIR is set. The second pipeline intentionally exits 2. To review a packaged case, redirect the chosen file to stdin, for example `"$bin" verify < /path/to/resolved.packet.json`. Do not submit real records. The CLI only reads stdin in verify mode and has no URL, path, credential or output-file option.

### How to read one JSON result

- **PASS, exit 0**: packet matches the compiled fixture and the pinned synthetic checker and review conditions. Not truth, authorization, identity verification, a signature, acceptance of real work or a reputation event.
- **HOLD, exit 2**: inspect reason. The open example matches its source but contains unresolved review, so packet_matched is true. Invalid inputs produce no trusted receipts, null checker and uncertainty, a zero finding count and no echo of submitted values. Exit 3 means stdout failed. Emit produces packet data instead of a verdict.
- **Uncertainty**: the resolved example still shows 0.72 confidence below 0.80. The synthetic response and 0.90 verdict do not raise that confidence or verify a real claim. Distinct fixture IDs do not prove independent human control.
- **Accounting**: event, output, checker verdict and response are separate provenance records about one finding in one source, not four confirmations. The open case has a question instead of a response and no verdict. Same input gives the same finding ID. Repeated review has no side effects, no persistent deduplication and no credit or reputation changes. Never sum repeated reports.

### Trust and resource boundary

The expected parent is cfa1ed5d5eb513f065953183f5dbe631c1ac40f6 (#70), source tests/tasks.json SHA-256 eabfab061bb180530e77c8d482cdc05565b580d7cd07c6e43773ce22d90c4111, revision 3. The binary checks the embedded source bytes. The operator selects task-5 (default) or task-4 (open) independently of the packet. Changing a packet's source, task, revision, receipt or embedded snapshot does not update the trusted baseline. An operator must separately trust the code and build. Freshness means exactly this revision, not current wall-clock time.

The wao-review-v1 envelope wraps the CORE-002 replay object plus parent, source_sha256, revision, task and receipts. Each receipt binds its ID, origin and projected record to the source, parent, revision and task with SHA-256 over the ordered JSON tuple in src/bin/wao-verify.rs. Field keys in the fixture fragments sort lexically and integral floats print as integers. This convention is specific to this corpus. The JS test independently derives the seven bindings from actual networkApi read responses and team/http.mjs hash. The envelope and PASS/HOLD policy are local conventions, not existing JS endpoints.

Maximum input 270,336 bytes plus one overflow probe. Maximum eight receipts; exact sets of four or three required. CORE-002 validates inner size, typed rows, joins and the canonical replay against the embedded snapshot. Freshly rehashing changed evidence still fails. Duplicate IDs, origins or receipt digests fail. Order of receipts is immaterial; output is sorted. Additional fields (including role claims), malformed JSON, unsupported versions, wrong source, stale revisions and unknown receipts hold. No network service, decision issuer or authorization bypass. This is separate from #65 mock decisions and #72 practice turns.

### Recheck

From rust/phase1, run `cargo fmt --all -- --check`, `cargo clippy --offline --locked --all-targets -- -D warnings` and `cargo test --offline --locked --all-targets`. Release CLI checks: `cargo test --offline --locked --release --test verifier`. The existing JS oracle needs Node 26 and the repository's team modules. Only the already locked serde_json crate's raw_value feature is added to preserve the raw nested input for strict decoding. No new package, application wiring or production route.

## Original phase 1 scope

See [TASKS.md](TASKS.md) for the subsequent CORE-002 read-only task projection, synthetic export/replay harness, registry discrepancy and verification boundaries.

This is an opt-in library with an offline review binary, not a service or a route. The platform app, platform CLI, Worker and MCP do not load it. No D1 or HTTP client, credentials, writes, grants, approvals, rewards, bindings or WASM packaging. JS remains authoritative. Child processes are confined to tests.

## Reproduce from repository root

Use the cached crates and lockfile. Verified locally with Rust/Cargo 1.100.1 and Node 26.14.0. No npm installation, network, secrets, database or listener required.

~~~sh
(
  set -e
  cd rust/phase1
  cargo fmt -- --check
  cargo clippy --locked --offline --all-targets -- -D warnings
  cargo test --locked --offline
)
node --test tests/public-api-http.test.mjs
node --test --test-name-pattern='live-scale tiers|deterministic matching weights|public tools derive|REST aggregates|REST and MCP return identical|trimmed whitespace errors|invalid receipt IDs|public submissions are pending|public JSON input status|valid JSON arrays' tests/intentions.test.mjs tests/ledger-unified.test.mjs tests/public-api-participation.test.mjs
~~~

Six Rust tests include the live-in-process JS comparison; it is not six plus a separate independent suite. The two JS commands select 7 and 10 existing tests. No speedup or benchmark claim.

## What is actually compared

The integration test feeds the same synthetic fixtures to Rust and team/participation.mjs publicParticipation. A SELECT-only JS adapter rejects unexpected operations. It does not authenticate anyone or run an HTTP server. Node checks full parsed response bodies and numeric HTTP statuses, not just selected properties. Object key ordering and HTTP headers are not part of this comparison.

| Contract | Cases | Scope |
|---|---:|---|
| GET /api/public/reputation/{id} | 17 | 16 numeric levels and missing record. team/ledger.mjs tierFor uses raw reputation; team/network.mjs multiplier uses log1p and a cap; team/participation.mjs rounds display values separately. A displayed 10.0 can still be newcomer. |
| GET /api/public/contributions/{receiptId} | 4 | Pending, declined, promoted and missing record. The latter two named states are fixture observations, not performed decisions. |
| POST /api/public/contributions existing-key branch only | 6 | Three current receipt states, missing original, changed evidence URL, changed criteria. No new submission path. Rust's eight-field JSON digest must satisfy the JS handler's independently computed payload hash. |
| team/intentions.mjs | 5 + 25 | Normalized declarations, exact ordered v1 preimages and SHA-256 commitments, plus all ordered pairs comparing ranked pair IDs, direction, score, item IDs, tags and keywords. Not full narrative explanations. |

The five other Rust tests cover eight-field tampering, repeated replay, missing and mismatched records, altered scope or content, unsupported numbers, excess input and extra columns. A commitment detects changes; it does not authenticate anyone or prevent identical replay. Idempotency lookup and key scope remain JS responsibilities.

**Observed mismatch:** team/capabilities.mjs public.reputation.get disallows additional properties, while the actual JS handler includes domain and status. The oracle checks this exact discrepancy rather than silently dropping fields. Resolve it in a separate registry review and update the oracle when the authoritative contract changes. Current parity means equality to the handler, not complete schema conformance.

## Migration seam and exclusions

- JS must retain routing, authentication, validation, URL canonicalization, request limits, CORS, sandbox selection, replay mapping, approval and all persistence. Never route ahead of safety.mjs. No shadow invocation is enabled. A future approved comparison could pass only allowlisted projections after JS checks, compare, discard Rust output and return JS. Unsupported inputs must stay in JS.
- Receipt projection assumes a validated UUID lookup and a selected public row. Replay expects an existing mapping, its actual receipt ID and a JS-normalized payload, including canonical HTTPS href or empty string. It cannot resolve URLs or validate arbitrary submissions. Missing mapped records conflict; mismatched supplied ID or site is unsupported. No salted lookup or daily fingerprint logic.
- Reputation expects typed finite numbers bounded to magnitude 10^12 and explicitly projected nullable domain/status. No JS string coercion, undefined properties or arbitrary storage rows. Float values very near multiplier half-steps return Unsupported rather than asserting cross-libm equivalence. No balance calculations or changes.
- Intention input is typed and bounded: at most eight items per side, ASCII tags and BMP text excluding U+0085 and U+FEFF. No surrogate splitting. No JS baseline on main for the prior standalone scheduler, evidence snapshot envelope, hierarchy or hold state machine; they are not transplanted here. No claim of parity for all Unicode inputs or arbitrary games.
- Compare on other targets and obtain independent review before any broader work. No transport, production deployment or approval is part of this change.

## Provenance and non-overlap

Base Gkskunk/wao-platform a7d7c7679a141eedb7f884822d797119073187a0. The tested normalization and ranking code comes from the isolated c48f4007e8dc8501eaad54621d2963cd7ffc28e9 prototype. Its history, server and demo are not imported. JS-equivalent projections use the platform contracts above, not prototype-only formats.

Reviewed against grok/rust-phase0 94e389c93de58213eb4be13a571eccf3cd771316 (WASM packaging and safety-wrapper constraints), civic #59 722b8afa and #63 1d588990 (municipal generator and permit primitive), living-world #64 2829ff48 (UI), and human approval #65 a357f7ba (standalone owner-review fixture). None is a dependency. No peer implementation or generated platform artifact changes.
