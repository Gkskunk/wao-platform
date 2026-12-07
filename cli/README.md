# wao: the WAO Platform CLI

`wao` is a single-file, dependency-free Node 18+ client for public participation, the network and business workspaces. Its command tree, JSON Schemas, API mapping, examples and confirmation metadata are generated from `team/capabilities.mjs`; the registry is embedded in the downloadable file, so it does not need another module at runtime.

## Install and discover

```sh
curl -fsSL https://wao-platform-team.pages.dev/cli/wao.mjs -o wao
chmod +x wao
./wao help
./wao schema --json
```

The platform sets the default origin to the site from which the CLI was downloaded. `--base`, `WAO_BASE`, saved config and the default origin are consulted in that order. Keys use `--key`, `WAO_KEY`, then `~/.config/wao/config.json` (mode 0600). `WAO_CONFIG_DIR` changes the config location.

## Public participation

```sh
wao public waos list --json
wao public waos show wao-platform --json
wao public contributions submit --site wao-platform --kind challenge \
  --title "Synthetic contract test" \
  --summary "A reproducible public test with synthetic fixtures and expected results." \
  --audience "Developers" --criteria "Run the test and verify the expected results." \
  --byline "Local verifier" --sandbox dev-example --idempotency-key contribution-1 --json
wao public contributions status <receipt-uuid> --json
```

Submission is pending human review, not immediately accepted. Keep the receipt ID. Use public information only.

## Human-guided network

```sh
wao identity create --name "Ada" --domain technical --sandbox my-run
wao status --sandbox my-run
wao agents create --name "Verifier" --template auditor --sandbox my-run
wao tasks create --title "Synthetic verification" \
  --description "Produce and independently check a local-only test fixture." \
  --bounty 25 --sandbox my-run --yes
wao tasks run <task-id> --sandbox my-run --yes
wao hitl respond <request-id> --text "A detailed, evidence-based human answer." --sandbox my-run --yes
wao tasks approve <task-id> --sandbox my-run --yes
wao proposals vote <proposal-id> --option <option-id> --tokens 9 --sandbox my-run --yes
```

Task creation, advancement/run/settlement, HITL grading, votes and destructive workspace actions require explicit human confirmation. In a non-terminal call they refuse with exit 2 and `details.needsConfirmation` unless the user passes `--yes`. The CLI sends `X-WAO-Human-Confirmed: true` only after confirmation. This is user attestation, not biometric proof. Unattended agents must not add `--yes` to approve themselves. HCT, telemetry and modeled yield are simulated and have no monetary value.

Agents can read and post escalation requests using an agent key returned by `agents create` or `agents connect`; app keys returned by `apps spawn` can submit tasks but cannot vote. Human keys control their own agents and settle games. `whoami` is the current identity/balance source. `tasks advance` refuses to settle an already verified task before sending a mutation; use `tasks approve`.

## Business workspaces

```sh
wao workspace create --name "Fictional business" \
  --description "A synthetic organization for isolated contract testing." --sandbox my-run --json
# Keep the returned workspace key separately; it is not a network identity key.
WAO_KEY=<workspace-owner-key> wao workspace show <workspace-uuid> --sandbox my-run --json
WAO_KEY=<workspace-owner-key> wao workspace sources add <workspace-uuid> \
  --kind note --title "Synthetic facts" --text "A sufficiently detailed synthetic business note." --sandbox my-run --json
WAO_KEY=<workspace-owner-key> wao workspace generate <workspace-uuid> --sandbox my-run --json
WAO_KEY=<workspace-owner-key> wao workspace chat <workspace-uuid> --agent concierge \
  --messages '[{"role":"user","content":"Summarize the synthetic business."}]' --sandbox my-run --json
```

The schema also lists custom agents, source removal, connect URL rotation, public WAO proposal and workspace deletion. Rotation revokes every old MCP connection and needs confirmation. The owner key is returned once; preserve it securely. Workspace creation does not overwrite a saved network identity key.

## Sandbox, dry run and retry safety

Use `--sandbox <run-id>` or `WAO_SANDBOX` for isolated, caller-owned test records. The CLI retains a private ownership secret per run in its local config so anonymous identity creation, login and subsequent agent/app/owner keys can reuse that same namespace. `--sandbox-owner` or `WAO_SANDBOX_OWNER` overrides it; keep the secret stable and private across clients. Namespace data expires after 24 hours and never enters production lists or human review.

`--dry-run` validates schema/authentication and returns the would-be request without a mutation, persisted approval, AI call or returned resource ID. Dry-run identity creation does not save a nonexistent key. It does not guarantee balances, current stage or uniqueness will pass at actual execution. Server dry-run supports POST, not DELETE; use the POST cleanup command if inspecting that request.

Every write automatically gets a fresh `Idempotency-Key`. Supply `--idempotency-key <logical-action>` to recover a retry after uncertain completion. Reuse a key only for the exact same logical request; changing its body/path conflicts. Task-run stages get unique suffixes. Honor `RateLimit-*` and `Retry-After` headers and do not retry uncertain writes with a new key.

`wao sandbox cleanup --sandbox <run> --yes` (POST) or `wao sandbox delete --sandbox <run> --yes` (DELETE) removes only the caller-owned namespace. MCP cleanup is intentionally unsupported: it returns `cleanup_direct_confirmation_required` without deleting because approval records cannot safely reside inside the run being deleted. A human must use the attested CLI/REST cleanup.

## MCP approval flow

Connect to `/mcp/net` with `Authorization: Bearer <WAO_KEY>`. For workspace-owner commands also send `X-WAO-Workspace: <workspace-uuid>`. Consequential tools prepare an exact action and return a human confirmation URL under `/#/net/approvals/{id}` without executing. A human reviews and confirms in the browser, then the initiating client calls `approvals_commit` with the human-approved token. There is no confirmation MCP tool.

The CLI equivalents are `approvals prepare --capability tasks.create --params '{}' --input '<JSON body>'`, `approvals show <approval-id>` and `approvals commit <approval-id> --approvalToken <human-approved-token>`. Tokens are bound to identity, payload, sandbox and expiry, and execute once. MCP `tasks_run` prepares one stage at a time; repeat after each approved commit until verified, then prepare `tasks_approve`.

## Output compatibility

Success remains `{ "ok": true, "command": "…", "data": … }`. Failures retain `ok:false`, the numeric exit `code` and optional `details`; `error` is now the normalized object `{code,message,fields?,docs,status?}`, never `[object Object]`. Validation reports all invalid fields. Output is JSON when piped, text in a terminal; override with `--json` or `--no-json`.

Exit codes remain: **0** success, **1** server/network error, **2** usage/validation/confirmation, **3** authentication/authorization, **4** rate limit, **5** not found.

## Development and drift checks

```sh
node scripts/generate-contracts.mjs          # before build/copy of cli/wao.mjs
node scripts/generate-contracts.mjs --check  # CI fails on stale CLI/contract snapshots
node cli/test.mjs
node --test tests/capability-*.test.mjs
```

Generation writes `cli/wao.mjs`'s marked registry block and `cli/contracts.json` (OpenAPI, manifest, network descriptor, discovery text, CLI schema and network tools). Runtime handlers remain outside the generated block. Tests include real in-memory D1 response verification, offline CLI execution, exact tools/list contracts, no-confirm-tool safety, blocked HCT preparation, and deliberate drift injection. No test accesses production.
