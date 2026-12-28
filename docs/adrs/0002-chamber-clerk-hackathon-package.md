# ADR 0002 — Chamber Clerk hackathon package

Status: proposed (draft PR). No production change.

Context. Team WAO Skunks is entering Future AGI Hacks (submissions close Jan 7, 2027) on the Real business problems track. The entry is a WAO agent that chases unpaid invoices for a small business, with the owner approving every send through a Hermes human judgment request. The rules require a public repository that runs from its README.

Decision. The entry lives in `hackathon/chamber-clerk/` as a standalone package with its own `package.json`, so it adds nothing to the root build, root dependencies or the deployed worker. It can be copied to a public repository for submission without the rest of this codebase.

* Runtime: Node.js 22.18+ running TypeScript directly (type stripping), so there is no build step. Tests use `node:test`, matching the root `test:contracts` suite, rather than adding Vitest.
* Dependencies: `@anthropic-ai/sdk` for live drafts; `typescript` and `@types/node` for type checking. Future AGI packages (`@traceai/fi-core`, `@opentelemetry/api`) are optional and loaded only when installed and keyed; they are not added by this change.
* Schema-backed I/O: the approval request crossing the agent to human boundary validates against `schemas/approval-request.v1.json` (package local), with valid and invalid fixtures under test.
* Safety: sends go to a local outbox file and payment links use the never-resolving `pay.invalid` domain. No email, payment or external agent activation happens.

Consequences. If the agent graduates beyond the hackathon, the approval envelope should move into the shared `/schemas` set with a schema-auditor pass, and `Store.send` and `simulatedPaymentLink` should be replaced by Hermes-routed adapters under a separate decision.
