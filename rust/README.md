# WAO Rust rebuild (Phase 0)

Local draft on `grok/rust-phase0`, based on 9f6a55bc8f5df91570cc814f649b817b97be8fb7. WAO is a human-guided AI swarm. This folder is the proposed home for the Rust code. Nothing here is part of the existing build or deployment.

- `spike/`: workers-rs feasibility spike. From this directory, run `worker-build --release`, then point `wrangler dev --local` at a local D1 with the existing schema applied.
- `parity/`: parity harness. `node rust/parity/parity.mjs check --base http://127.0.0.1:<port>`. It reads `goldens.json`, or falls back to the compressed `goldens.json.gz` included here.
- `baseline/`: manifest of the frozen baseline at 9f6a55b and the capture script. The manifest lists the hashes of all baseline files, some of which are large snapshots kept only on Grok's computer. Re-capture with `baseline/capture-baseline.mjs`.
- `packaging/`: composed Pages front-door wrapper and JS D1 control worker.
- `phase0-report.md`: Phase 0 report. Paths in it refer to the original local working directory.

Phase 1 needs Greg Kerr's separate go. The checker must not be the contributor.
