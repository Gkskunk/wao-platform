# WAO Rust Phase 1: dormant contract slice

See [TASKS.md](TASKS.md) for the subsequent CORE-002 read-only task projection, synthetic export/replay harness, registry discrepancy and verification boundaries.

This is an opt-in library, not a service or a route. Nothing loads it in the app, CLI, Worker, MCP, JS test runner, package build or CI. No D1 or HTTP client, credentials, writes, grants, approvals, rewards, bindings or WASM packaging. JS remains authoritative. The only child process is the test-only Node oracle.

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
