# WAO-RUST-CORE-002 | Offline task and decision projections

Base: local #66 candidate c2fbafad175ebd74ffb9a8bf9893a196e7dc2282. This change is confined to the existing optional crate. No application imports, Worker, registry, routes, bindings, package scripts, migration, identity, payment, approvals or settlement code changes. No new dependencies. A title, name, role, owner, reviewer label or observed status cannot grant authority. No mutation methods.

## Reproduce on a cached toolchain

Run from rust/phase1 with Node 26.14.0 and Cargo/Rust 1.100.1 as tested. The new Node oracle runs with read permission only for tests and team. It uses Request/Response objects and a SELECT-only adapter, not a listener or HTTP client. No package installation. Use the parent README for the 17 targeted JS tests.

~~~sh
cargo fmt --all -- --check
cargo clippy --locked --offline --all-targets -- -D warnings
cargo test --offline --locked --all-targets
cargo build --offline --locked --release --lib --examples
cargo test --offline --locked --release --tests
bin=target/release/examples/task_dry_run
"$bin" list
"$bin" detail task-4
"$bin" export | "$bin" replay
~~~

If CARGO_TARGET_DIR is set, substitute it for target. The example prints JSON to stdout only. It accepts no paths, endpoints or credentials. The production app is not needed. Use only synthetic data: the library is not a PII detector.

## Interface and invariants

- Snapshot::parse(&[u8]) accepts one version-1 JSON object, not a database dump. See tests/tasks.json for the complete fixture. Required root keys: version, positive safe-integer revision, tasks, events, hitl. Typed rows in src/tasks.rs reject unknown keys, duplicate fields, unknown enums and invalid joins. Input consists of the selected columns with JSON blobs decoded by the caller. The fixture adapter encodes the corresponding blobs for the JS handler. Raw malformed storage blobs and undocumented nested shapes are unsupported.
- Limits: 262,144 input bytes, 40 tasks, 256 events, 100 human-review records, four assignments, five rules, 16 bids, outputs, verdicts and verifiers per task. The JS list query selects the top 40; Rust expects that window, not a larger input that it can silently truncate. Timestamps are Gregorian UTC seconds in SQLite format. Evidence outside the task creation/update window is rejected; this is a stricter offline consistency check, not a wall-clock freshness guarantee.
- Snapshot::list() mirrors GET /api/net/tasks. Snapshot::detail(id) mirrors GET /api/net/tasks/{id} including a valid missing ID's 404. Each returns the status and JSON body, not headers. A malformed lookup is a local error. Stages are submitted 0, designed 1, committed 2, executed or escalated 3, verified 4 and settled 5. No transition occurs. Only null settlement is supported, even for the synthetic settled case. Unknown JS status maps to stage -1; Rust explicitly rejects that state, tested separately.
- Lists omit detail joins (empty events and hitl); details join by task ID. Missing outputs are omitted and present empty arrays preserved. Each output inherits task demo, and the JS HITL demo exceptions are reproduced. Roles remain data. Unique output and verifier IDs cannot overlap. No signature, claim of identity, independent approval or permission follows from these checks.
- Tasks sort by updated_at descending then ASCII ID ascending, events by numeric ID ascending, human-review items by creation time then ID ascending. Ties are a fixture convention; main SQL does not promise secondary ordering. Nested plan and output arrays preserve source order. Reject orphan or duplicated evidence rather than choosing a winner.
- Snapshot::export() emits a bounded JSON envelope with format wao-task-v1, rows and lowercase SHA-256 over normalized typed rows serialized by the locked Rust implementation. Snapshot::replay(bytes) is relative to a separately trusted Snapshot, not an embedded claim. It validates the version, revision, bounds, relationships, hash and exact canonical bytes. Replays have no side effects. A changed packet with a recomputed digest still fails. This is integrity checking, not signing or general-purpose canonical JSON. Export can reject if normalization expands a near-limit input. The CLI pins tests/tasks.json at compile time; replay accepts at most 262,400 bytes from stdin. Invalid input exits 2 without a response body.

## What the tests prove

The new oracle invokes team/network.mjs networkApi directly. Five synthetic variants (seven stages, empty, reversed, empty-output/demo edge, 40 tied tasks) compare 71 complete parsed JS status/body pairs, including missing IDs, with Rust. The harness validates successful responses against the existing capabilities. These comparisons exclude HTTP headers, live database behavior, authentication, routing middleware, Worker packaging and WASM. The player-only intention status route is deliberately excluded.

Four further cases invoke team/participation.mjs publicParticipation across synthetic human/agent rows with null and non-null domain/status. Each Rust body matches the JS body exactly. The authoritative public.reputation.get schema in team/capabilities.mjs rejects precisely domain and status as additionalProperties. Removing both in a temporary test copy passes validation. The actual responses and registry are untouched. A future registry owner should decide whether to declare both as optional nullable fields after reviewing consumers. JS remains authoritative; do not silently strip them.

Together with the parent suite: 27 + 71 + 4 = 102 response comparisons per profile, plus five declaration commitments and 25 ranked pairs. The 14 Rust tests include these comparisons. Debug and release runs are not distinct coverage. No speed claim. See the separate review archive for logs.

## Review boundary

Local project context: AGENTS.md, CLAUDE.md, team/network.sql, network.mjs taskView and hitlView, capabilities.mjs, safety.mjs, parent Rust tests and local Muse identity-kind history. No Muse service, peer call, live identity lookup or external branch refresh. The supplied parent is pinned locally, not reverified on GitHub. The optional dry-run crate is the only integration surface. A later review must address out-of-window data, real query ordering, richer payload variants and auth boundaries before even considering an adapter. No activation requested.
