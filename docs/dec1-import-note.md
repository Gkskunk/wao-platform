# Dec 1 Import Note — Root Manifest Replacement (WAO Unification PR 1)

**What changed.** The Dec 1, 2026 audit-hardening import (branch
`unify/dec1-source-of-truth`, recovered from the Manus Library archive
`wao-platform-audit-hardening-2026-12-01.zip`) replaced the repository root
`package.json` and `package-lock.json` with the Dec 1 Cloudflare manifest
(package name `wao-platform-team`). That manifest builds and tests the
Cloudflare team/network generation: vite + esbuild worker build, contract
generation, and the node/playwright test suites.

**What that displaced.** Main's root manifest belonged to the older
Express/SQLite generation (package name `rest-express`), including its
`dev`, `start`, `db:push`, and `check` scripts and its dependency set
(Express, Drizzle, tsx, and the Radix/shadcn client stack). Those scripts
and dependencies are no longer wired at the root.

**Status of the Express/SQLite generation.** Archived source-only. Its
source tree (`server/`, `client/`, `shared/`, `drizzle.config.ts`, etc.)
remains in the repository and its manifest remains in git history, but on
this branch it is not built, started, or deployed, and no root command runs
it. Treat it as read-only reference source.

**Pending disposition (Phase 1 decision, not made by this import).** Either:

1. restore the Express/SQLite manifest under a subpath (e.g.
   `legacy/express/package.json`) so the generation can be installed and run
   side-by-side with the Cloudflare generation, or
2. retire the Express/SQLite generation formally and remove its source in a
   dedicated change.

**Deployment statement.** Nothing in this import deploys or changes
production. Production continues to run the November 29, 2026 generation on
the `wao-platform-team` Cloudflare project; the Dec 1 tree ran only on the
isolated preview project `wao-preview-audit-hardening`. Reconciling
production onto this source is a separate, deliberate step (PR 2), and no
`wrangler.toml` for production exists in any recovered tree — deploy
configuration is authored as part of that step.
