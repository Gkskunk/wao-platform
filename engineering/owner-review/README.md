# WAO-HUMAN-APPROVAL-001 | Engineering only

Double-click Open Review.command on macOS, or run
`node engineering/owner-review/server.mjs` from the repository root with Node 22.13+.
The browser opens a random loopback port. Use only synthetic fixtures.
Stop with Ctrl+C. Relaunch to reset. No installation required for the demo.

## Boundary

This is a standalone local fixture in the platform repository, not a new
platform route, OAuth provider, MCP capability, queue adapter or decision endpoint
for an existing service. No app build, discovery, worker, registry, account,
database, permission, reputation or activation changes. No import of queued IDs,
past approvals, chat messages or live tokens. No execution path, even after approval.

The one-use launch fragment expires in 60 seconds, is removed from the URL and
exchanged for a random 15-minute tab session. Only the synthetic owner is
provisioned in memory. The local launcher is trusted; anyone able to run it
can open their own simulation. The fragment can be visible to local processes.
This does not authenticate a real human or prove a physical click.

## Local test protocol

Same-origin JSON POST /fixture only. Open takes launch. All subsequent operations
require the session bearer. List returns permitted proposals and current revision
receipts. Digest is SHA-256 of the exact UTF-8 JSON shown under Exact proposal,
in fixture field order, excluding derived fields. Challenge binds session, owner,
object, version, digest and choice for 60 seconds. A new challenge for the same
card replaces the old one. Cancel consumes its nonce. Confirm requires that nonce,
confirmed=true and a UUIDv4 key. Exact retries return the existing receipt only
while current; changed keys cannot append a second decision. A decline is final;
an approval can only be revoked. No automatic retries. Reload after uncertain
responses. A disconnected dialog may leave a nonce until expiry or replacement.

Successful decisions append unsigned in-memory evidence only. No durable audit,
denial log, cross-process locking or distributed replay protection. Before live
connection require an authenticated provider-side human decision mechanism,
current ownership and role verification, immutable revision and evidence binding,
signed handoff and signed receipt, durable transactional replay and revocation
checks, and separate authorization for activation. Never translate this receipt
to a live grant or award reputation for a click.

## Independent check for Dot

Base a7d7c7679a141eedb7f884822d797119073187a0. Reserve only
engineering/owner-review/; shared builder logs and peer files deliberately untouched.
On a clean disposable checkout verify the supplied SHA-256 and git apply --check,
then apply the patch locally. Use existing repository Playwright and axe
dependencies (or NODE_PATH pointing at a compatible existing node_modules).
Set CHROMIUM_PATH to installed Chrome if needed.

    node --test engineering/owner-review/*.test.mjs tests/oauth-signup.test.mjs tests/isolation-safety.test.mjs tests/worker-integration.test.mjs

Builder: 46 passed (7 fixture API, 2 Chrome including axe, 37 existing).
Independently repeat; check keyboard focus, Escape, fresh confirmation, digest,
single receipt after retry, decline and revocation, narrow layout and no remote
traffic. Verify no production import, activation or reputation path. Return base,
patch hash, tool versions, failures and independent gate score. Full platform
suite, Finder launch, screen reader and real-device review remain unverified.
Hold for independent check and human review. No publishing or deployment.
