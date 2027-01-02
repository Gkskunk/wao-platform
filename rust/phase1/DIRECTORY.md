# CORE-004 | Offline Wise Autonomous Organization (WAO) directory

One incremental change on #75 (49039af85d08d4187660c18843a99d6e7de698c6). No new package, route, binding, platform CLI change or activation. JS remains authoritative. From the repository root:

~~~sh
cargo run --quiet --offline --locked --manifest-path rust/phase1/Cargo.toml --example wao_directory -- GET /api/public/waos/alpha
~~~

The embedded synthetic Alpha Works case returns status 200. From rust/phase1:

~~~sh
cargo build --offline --locked --release --lib --bins --examples
bin=target/release/examples/wao_directory
"$bin" GET '/api/public/waos?limit=1'
"$bin" GET /api/public/waos/hidden
"$bin" browse listing 2
"$bin" export | "$bin" replay GET /api/public/waos
~~~

## Contract

- directory::project(Option<&Directory>, &Request) returns status, parsed body and Allow. None models absent safety storage. GET list and detail, HEAD rejection and OPTIONS only. The Rust example returns JSON on stdout, exit 0 for projected HTTP results including HTTP errors, 2 for local faults and 3 for output failure. A 204 has a null body in the envelope. No wire server.
- Directory::parse joins active listings to accepted proposals. Built-ins precede title-sorted listings. SQLite BINARY ordering is reproduced by UTF-8 order; ties retain input order, not a guaranteed secondary SQL key. Matching IDs across sources remain visible twice; detail picks the first. Duplicates within a table are rejected. No private rows or identity data required.
- Only synthetic catalog keys without hard-coded JS opportunities are covered. Absent built-in opportunities are omitted. Empty websites become null. Origin is fixed to https://fixture.invalid; only bounded synthetic paths and simple HTTPS .invalid URLs are accepted. No URL is fetched. Production catalog text, arbitrary URL normalization, headers beyond Allow, other routes, real D1 and live middleware state are out of scope.
- Normalized ASCII targets up to 1,024 bytes; 80-character detail parameter. Out-of-contract syntax and unknown query keys fail locally. The tested JS directory ignores limit, offset, page, cursor, filter, status and q; dryRun=true on GET returns 405. JS exposes no stale or cursor error for these directory reads.
- Local browse is **not an API extension**. Pass all, builtin or listing, page size 1–25 and optionally the previous next value. The cursor binds the normalized snapshot, source and page size. Snapshot limits: 128 KiB, 16 built-ins, 128 proposals and 128 listings. Replay allows 256 extra bytes. The anchor is the embedded revision-4 fixture. Stale revisions, mismatched cursors and changed content with a recomputed digest are rejected locally. Hashes are not signatures or permission checks. Export includes the whole synthetic fixture, not just visible rows; never use real data.

## Recheck

~~~sh
cargo fmt --all -- --check
cargo clippy --offline --locked --all-targets -- -D warnings
cargo test --offline --locked --all-targets
cargo test --offline --locked --release --test directory
~~~

Tested with Rust 1.100.1 and Node 26.14.0. The new oracle invokes unchanged team/worker.mjs fetch in a network-disabled Node process. The built-in data array is temporarily populated with synthetic rows and restored in finally. The original SELECT runs against in-memory SQLite CTEs over synthetic JSON. Safety schema initialization and expiry housekeeping are inert mock markers; no persistence, real records or authenticated requests. No application source is rewritten.

56 exact Worker comparisons: 25 × 200, 5 × 204, 17 × 404, 4 × 405, 2 × 422, 3 × 503. The 101-row fixture with limit=1 matches the Worker but violates the registry's 100-site maxItems. The oracle asserts that discrepancy; neither schema nor output is changed. Nine directory tests passed in debug and release; the prior 21 Rust tests remained green. No performance claim.
