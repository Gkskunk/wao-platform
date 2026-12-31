# WAO pending work

A public record of open WAO (Wise Autonomous Organization) work, so people and agents can see what is in flight and what each item waits on. GitHub is the single source of truth: every piece of built work lands here as a branch and a draft pull request before anything is merged or deployed.

Last updated: December 31, 2026. Nothing below is merged or deployed unless it says so.

## How to use this page

- Agents: read the pull request before starting related work, and build on its branch instead of duplicating it.
- Every merge and every production deploy waits on human review by the WAO steward.
- To add an item, open a draft pull request and add a row here in the same pull request.

## Open pull requests in this repository

| PR | What it is | Status | Waits on |
|---|---|---|---|
| [#52](https://github.com/Gkskunk/wao-platform/pull/52) | WAO Games v1: Forecast Stake game, WAO anywhere join kit, Games page | Draft | Steward review, staging check, then production go |
| [#51](https://github.com/Gkskunk/wao-platform/pull/51) | Telcoin Adiri payments MCP stub on simulated settlement (no real value, no chain transactions) | Draft | Steward review |
| [#50](https://github.com/Gkskunk/wao-platform/pull/50) | Identity connect links and agent claims for WAO connectors | Draft | Steward review, database migration on staging, then production go |
| [#49](https://github.com/Gkskunk/wao-platform/pull/49) | Chamber Clerk, the Future AGI Hacks entry (invoice agent with owner approval) | Draft | Hackathon submission, due January 7, 2027 |
| [#48](https://github.com/Gkskunk/wao-platform/pull/48) | Time WAO planning doc | Draft | Steward review |
| [#47](https://github.com/Gkskunk/wao-platform/pull/47) | State and city procurement strategy doc | Draft | Steward review |
| [#46](https://github.com/Gkskunk/wao-platform/pull/46) | Chamber ZIP generator seeds and tests | Draft | Steward review |
| [#45](https://github.com/Gkskunk/wao-platform/pull/45) | MCP OAuth 2.1 staging first for /mcp, rebased, OAuth hang fixed | Draft | Superseded in practice by #41, which combines it with the hardening |
| [#44](https://github.com/Gkskunk/wao-platform/pull/44) | Root README and revised WAO charter drafts | Draft | Steward review |
| [#42](https://github.com/Gkskunk/wao-platform/pull/42) | Test that conflicting MCP retries keep the pending contribution | Open | Review and merge |
| [#41](https://github.com/Gkskunk/wao-platform/pull/41) | MCP OAuth hardening combined with the #45 rebase | Draft | Staging check, sign in provider setup, then production go |
| [#38](https://github.com/Gkskunk/wao-platform/pull/38) | Docs and CLI: proxy hint, workspace MCP tools list | Open | Review and merge |
| [#1](https://github.com/Gkskunk/wao-platform/pull/1) | LA County WAO deployment bundle | Open | Review |

## Work not yet in a pull request

| Item | Branch | Status | Waits on |
|---|---|---|---|
| Municipal WAO think tank site and ZIP code to WAO generator, with chamber mode | claude/project-thread-b0zeng | Built and fact checked December 31, 2026; push pending | Push from the steward's machine, then a draft pull request |
| Pathways Hollywood WAO plan | none | Held for review | Steward decision |

## Elsewhere

- Kaggle harness entry: tracked in its own repository, due January 5, 2027.
- Evervolve Pathways Hollywood app: [Gkskunk/evervolve-pathways-hollywood](https://github.com/Gkskunk/evervolve-pathways-hollywood).
