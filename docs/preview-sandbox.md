# Preview and sandbox operations

Greg approved isolated preview only, with no live AI. The audit hardening code is deployed to the separate Pages project `wao-preview-audit-hardening` and its dedicated D1 database `9a559df6-2293-4b84-a1e7-8bf38f03a19c`. See [the preview result](isolated-preview-result.md) for the exact deployment and evidence. Existing production and shared staging configuration remain unchanged and must NOT be used for parallel branch testing. Local regressions use an in-memory SQLite/FTS5 D1 adapter and deterministic AI fixtures, not production Workers AI.

## Local seed and reset

`npm run build && npm run preview:audit` runs the full worker at `http://127.0.0.1:8788`. The fixture server resets its in-memory seed on restart. Playwright manages this server automatically. A local persistent branch database can be seeded or reset separately:

```sh
node scripts/seed-preview.mjs --branch audit-hardening
node scripts/seed-preview.mjs --branch audit-hardening --reset --yes
```

Only `.wao-preview/<branch>/preview.sqlite` is affected; the script has no remote API access. This persistent local file is for developer inspection and is not automatically used by the in-memory Playwright server.

## Remote branch isolation — approval required

After the human approves provision/deploy scope, create a NEW D1 database named `wao-preview-<branch>`. Do not reuse production `67c8120a-c60b-4acd-9d85-25914debdd3e` or shared staging `b382c535-76d7-4fc5-92ae-4ff1896a366d`. The configuration generator refuses both IDs:

```sh
npx wrangler d1 create wao-preview-audit-hardening
node scripts/preview-resources.mjs --branch audit-hardening --d1-id <NEW_UUID> --d1-name wao-preview-audit-hardening
```

The generator only writes `.wao-preview/audit-hardening/wrangler.json`; it does not create resources, send data, or deploy. It targets the NEW separate Pages project `wao-preview-audit-hardening` rather than `wao-platform-team`, whose shared preview environment must remain unchanged. Inspect its TEAM_DB binding and `pages_build_output_dir` before use. Initialize the new database with `team/schema.sql`, `team/participation.sql`, `team/workspaces.sql`, `team/network.sql`, `team/network-seed.sql`, `team/safety.sql`, and `team/site-proposals.sql` using `wrangler d1 execute <NEW_NAME> --remote --file <FILE>` with the generated config. The application currently uses no KV; if KV is added, provision a dedicated per-branch namespace as well. Live AI is omitted by default: generation/chat/model-backed lifecycle checks cannot pass on that remote configuration. After separate human approval of real-model usage, `--live-ai true` includes the live AI binding; the flag itself is not spending approval. Otherwise use no-cost local fixtures.

After explicit approval, first verify the preview project name is unused, then create that separate project with `wrangler pages project create wao-preview-audit-hardening --production-branch main`. Wrangler Pages rejects `account_id` in its config and does not expose `--config` on `pages deploy`; select the approved account through `CLOUDFLARE_ACCOUNT_ID` and the generated config directory through `--cwd`. Use `CLOUDFLARE_ACCOUNT_ID=04d8079822ee6775e70dbd7272509368 wrangler pages deploy <ABSOLUTE_DIST_TEAM> --project-name=wao-preview-audit-hardening --branch=audit-hardening --cwd <ABSOLUTE_CONFIG_DIRECTORY>`. Confirm the resulting deployment and effective D1 binding before testing. Do not restore old `/tmp/wrangler.toml.local`: it points to production. No deployment should follow from a local Git commit or CI run. CI has no deploy step.

Remote seed/reset is intentionally manual. A reset requires a precise approval to remove the dedicated preview database, never a generic cleanup command that could target production. Prefer a new disposable database per branch/test cycle rather than replaying non-idempotent seed adjustments against a shared database.

## Sandbox ownership

Send `X-WAO-Sandbox: <high-entropy-run-id>` on EVERY request in a test run, or use `?sandbox=<run-id>`. IDs permit 1–64 letters, digits, hyphens, and underscores. Use a stable random `X-WAO-Sandbox-Owner` secret of 16–256 characters across anonymous identity/workspace creation and later authentication. Browser clients persist it per run in localStorage; CLI uses `--sandbox-owner` / `WAO_SANDBOX_OWNER` and its per-run local configuration. MCP forwards the header or `sandboxOwner` argument. A valid key created within a run can also prove membership when no owner header is supplied. A deliberately wrong explicit owner header is rejected.

Sandbox credentials are test credentials, separate from production identity keys. Use the same owner secret for cooperating test agents, but do not commit it, publish it, or place it in example screenshots. A remote human opening an approval URL must have a key created in that run or receive the owner secret privately. The URL carries the run ID, never the owner secret.

Browser helpers always send their persisted owner secret. A different browser will generate a different secret, which fails closed even with a valid member key. Privately provision the original run secret in that browser's `wao-sandbox-owner:<run-id>` localStorage entry before opening the test URL; never put it in a URL. The approval screen accepts a saved workspace or pasted workspace owner key in memory without replacing the network identity.

Each run has its own schema/seed namespace. Its records are absent from production lists and human review queues. The TTL is 24 hours, with opportunistic expiry cleanup on subsequent requests, not a guaranteed clock-triggered deletion job. The service caps runs at 8 per owner and 32 total. No request may supply a raw namespace table prefix. Leases protect active work from cleanup; contention returns a retryable `sandbox_busy` when its bounded acquisition wait is exhausted.

The worker tracks dispatch, including its final lease release, with `context.waitUntil` so ordinary browser navigation does not immediately cancel cleanup. This is bounded request-lifetime protection, not a durable job: Cloudflare permits up to 30 seconds after a response or disconnect. A crash or operation exceeding that grace period can still leave a lease until its existing 10-minute expiry. Do not force-clear a lease or change an uncertain mutation's idempotency key. See [Cloudflare's context documentation](https://developers.cloudflare.com/workers/runtime-apis/context/#waituntil).

## Dry runs, retries, and cleanup

`X-WAO-Dry-Run: true`, CLI `--dry-run`, or MCP `dryRun: true` validates registered input and authentication without writes, AI, or external fetches. It reports the would-execute input, not a fictional successful result. Balances, task-stage transitions, and uniqueness are only checked on real execution. Authenticated dry runs require an already-initialized sandbox/key.

Authenticated network MCP dry-run probes return before initialization, expiry cleanup, rate updates, or leases. MCP read-tool dry-runs return validation metadata only, not resource contents; they do not check resource existence or target ownership. Whole-worker regressions compare actual SQLite `total_changes()` before and after write, settlement-alias, read, and rejected-key dry-runs. Legacy workspace-MCP aliases with no declared dry-run mapping still fail safely rather than claiming simulation support.

Use `Idempotency-Key` for each logical POST. Retry the SAME request with the SAME key; a changed payload returns 409. Replayed responses carry `Idempotency-Replayed: true`. An uncertain pending mutation is not automatically reclaimed. Do not evade rate limits or pending results by generating a new key. Rate headers are returned; 429 and retryable conflicts include Retry-After.

`DELETE /api/net/sandbox` with the original run-owner credentials and explicit `X-WAO-Human-Confirmed: true` deletes only that caller-owned sandbox. For a run created with an owner secret, that same secret is required: ordinary member human/agent/app/workspace keys cannot delete the whole run by omitting it. Sharing the owner secret intentionally delegates whole-run ownership. The POST alias `/api/net/sandbox/cleanup` additionally requires `{ "confirm": true }`. Production cleanup requests without a namespace are rejected. This cleanup is not a general endpoint for deleting other people's production records or fine-grained member-created records. Both network MCP cleanup descriptors are explicitly unsupported; ask the original owning human to use attested REST or `wao sandbox cleanup --sandbox <run> --sandbox-owner <secret> --yes`.

## Approval boundary

Consequential MCP calls prepare a payload, not execute it. A human reviews `/#/net/approvals/:id` and explicitly confirms; the preparer then calls `approvals_commit` with the returned token. Tokens bind the identity, action, namespace, and 15-minute expiry, and replay the same outcome rather than executing twice. Direct REST/CLI human-approved actions use explicit attestation instead. This is not cryptographic proof that a human, rather than software, pressed a button; UI/CLI clients and agents must honor the governance rule.

Destructive workspace REST also enforces the registry's confirmation requirement after validating the owner key: source/agent removal, URL rotation, and workspace deletion all reject unattested requests before domain mutation. The browser approval page supports workspace-owner credentials as well as network humans; loading a key is never confirmation.

Approved isolated provisioning, schema seeding, actual remote sandbox initialization, and 23 non-AI HTTP/isolation/MCP smoke checks are complete. The final preview report distinguishes initial browser results from affected-case rechecks. Full model-backed lifecycle acceptance, a literal MCP Inspector session, human settlement, and production deployment remain separate unperformed steps. No AI binding is installed on this preview; the provisioning examples above are for a future explicitly approved new cycle, not instructions to repeat the completed seed.
