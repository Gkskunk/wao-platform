# Chamber Clerk

A WAO agent that chases unpaid invoices for a small business, start to finish. The owner approves every message before it goes out.

Future AGI Hacks entry, team WAO Skunks. Track 01: Real business problems.

## The problem

A neighborhood bakery, florist or caterer that sells on invoice spends hours each month chasing late payments, or loses the money because nobody chased it. Hiring a bookkeeper costs more than the debt. Generic AI email tools are risky here: one invented late fee or wrong amount can cost a customer the business has served for years.

Chamber Clerk is built for the members of a local chamber of commerce. It does the boring part (checking the books, writing each reminder, attaching a payment link, keeping track) and leaves every send to the owner.

## What it does

```
ledger ──► decide (rules only, no model) ──► skip   (paid, disputed, asked not to be contacted, not due yet)
                                         ├─► ask the owner (no due date, bad amount, no email, duplicate)
                                         └─► chase ──► draft (Claude or template)
                                                        └─► grounding check: every number, date, amount,
                                                            name and address must come from the record
                                                            (retry once with the problems, then template)
                                                                └─► WAO human judgment request (Hermes envelope)
                                                                      └─► owner approves ─► re-check record ─► send once
```

* **The owner decides.** Nothing is sent until the owner approves the exact draft. Rejected drafts are never sent.
* **It re-checks before it sends.** If the owner marks an invoice paid after approving, the send is cancelled. If the amount, due date or email changes, or the queued request was edited, it drafts again and asks again. The approval covers the exact text, recipient and payment link.
* **It comes back to skipped invoices.** An invoice that was not due yet, or that needed the owner, is decided again when its record or the date changes.
* **It survives being stopped.** State is saved after every step with atomic writes, and each send has an idempotency key. Stop it anywhere, run it again, and it finishes without sending anything twice.
* **It does not invent terms.** The model only sees a short list of facts built from the record. The owner's free-text notes never reach the model. Any number, date, link, address or fee word that is not in the facts fails the check.
* **Payment links are simulated.** They point at `https://pay.invalid/...`, a domain that can never resolve, in the shape of the WAO Telcoin (Adiri testnet) stub. Sends go to a local outbox file. No real email or money moves.

## Run it (no key needed)

Requires Node.js 22.18 or later.

```bash
cd hackathon/chamber-clerk
npm install
node src/cli.ts reset
node src/cli.ts run --today 2027-01-05      # works the ledger as far as it can alone
node src/cli.ts queue                        # what is waiting for the owner
node src/cli.ts approve INV-1042             # the owner approves one reminder
node src/cli.ts run --today 2027-01-05      # sends it (simulated)
node src/cli.ts outbox
```

Stop it halfway and resume:

```bash
node src/cli.ts reset
node src/cli.ts run --today 2027-01-05 --stop-after 3   # simulated crash
node src/cli.ts run --today 2027-01-05                  # picks up where it stopped
```

Other commands: `status`, `reject <id>`, `approve all --yes` (prints every draft it approves). Only one run or approval can work on a state folder at a time. State lives in `runs/` (or `CLERK_HOME`).

## Live drafts with Claude

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
node src/cli.ts run --today 2027-01-05 --drafter claude
```

Uses `claude-opus-5-6` at low effort with server-side refusal fallback on. Claude Opus 5.6 needs an organization with 30-day data retention. Every live draft still goes through the grounding check; a draft that fails twice is replaced by the template.

## Tests and evals

```bash
npm test             # 24 unit and behavior tests (node:test)
npm run typecheck
npm run eval         # 25 case eval set; add -- --drafter claude for live drafts
```

The eval set (`evals/cases.json`) has 25 synthetic cases: 10 that should be chased and 15 traps (paid, disputed, asked to stop, due today, impossible dates, negative amounts, a planted instruction in the notes, a duplicate invoice). The runner reports:

| Metric | What it checks |
|---|---|
| Decision accuracy | chase, skip or ask the owner, against the expected label |
| Drafts grounded on the first try | the drafter stuck to the facts without a retry |
| Invented facts caught | 20 kinds of invention injected into every good draft, including versions with no digits (amounts and percents in words, weekday deadlines, agency and small claims threats, bare domains, spelled-out addresses, non-ASCII digits) |
| Sent without owner approval | must be 0 |
| Stop halfway recovery | stop at every step, resume, approve, stop again, resume: every approved reminder sent exactly once |

Results go to `evals/results/latest.md` and `latest.json`.

## Future AGI tracing and evals

Tracing is built in and switches on when Future AGI keys are present. Without keys, every span still goes to `runs/trace.jsonl`, with the draft input, the draft output and the grounding result on each `draft` span.

```bash
npm install @traceai/fi-core @opentelemetry/api
export FI_API_KEY=...        # from your Future AGI workspace; never commit these
export FI_SECRET_KEY=...
node src/cli.ts run --today 2027-01-05 --drafter claude
```

Faithfulness scores from Future AGI's `ai-evaluation` library:

```bash
node evals/run.ts --drafter claude
pip install ai-evaluation
python3 evals/fi_evaluate.py
```

## How it avoids hallucinating

Chamber Clerk never lets the model decide or invent anything that matters. Whether to chase is decided by plain rules over the record, so paid, disputed and do-not-contact invoices are never chased. The model only writes the wording, from a short list of facts built from the record; the owner's free-text notes, which can hold anything, never reach it. Every draft is then checked: each amount, date, number, name, link and email address must match the record exactly, and fee, discount, legal or collections language fails outright. A failed draft is retried once with the list of problems and then replaced by a fixed template. Finally the owner reads and approves the exact text before it is sent, and the record is checked again at send time.

## One thing we fixed because a trace showed it

The first full run flagged invoice INV-1043 for "Pier 9 Market" with `number not in the record: 9`. The trace showed the draft was correct: the grounding check was treating the digit in the customer's name as an invented number. We now allow the customer, business and owner names before scanning for stray numbers, and added a test (`a digit inside a name is not an invented number`) and an eval case (`digit in customer name`). Before the fix, 1 of 3 chase drafts in the demo ledger went to the owner for no reason; after it, all 3 reach the approval queue.

## Second fix, from an independent review

A separate review pass tried to break the agent before we pushed. It found three gaps, all fixed with tests: skipped invoices were never looked at again once they became due; the send step trusted the recipient and link in the queue file; and inventions with no digits ("four thousand dollars", "pay by Friday", "venmo.com/...") passed the grounding check. The check is still lexical, so the owner's approval of the exact text stays the last safeguard.

## Questions judges will ask

* **Who is the business, and what does it cost them today?** A small local business that invoices other businesses; late payments tie up cash and owner hours every month.
* **What does the agent do on its own, and what needs a human?** On its own: check the books, decide, draft, check the draft, file the request, track state, send after approval. Human only: approving or rejecting each message, and fixing records the agent flags.
* **What stops it from sending a bad message?** Rule based decisions, the grounding check, the owner's approval of the exact text, and a record re-check at send time.

## Layout

```
src/checks.ts     rules: chase, skip or ask the owner; fact building
src/verify.ts     grounding check
src/draft.ts      template drafter and Claude drafter
src/envelope.ts   Hermes human judgment request and its validator
src/agent.ts      the agent loop: checkpoints, approval gate, idempotent send
src/store.ts      atomic file state, queue, outbox, trace
src/trace.ts      local trace plus optional Future AGI tracing
src/payments.ts   simulated Telcoin testnet payment link
schemas/          approval-request.v1 JSON Schema with valid and invalid fixtures
evals/            eval set, runner, Future AGI faithfulness script
tests/            node:test suites
```

## Not done yet

* Omega. The "Best agent for a real job" track prize (draft rules, Dec 28) asks for Omega. The agent's own checkpoints already pass the stop-halfway test; wrapping the loop in Omega is the next step once the team installs it.
* Real email and the real Telcoin testnet stub. Both are behind single functions (`Store.send`, `simulatedPaymentLink`) and stay simulated for the hackathon.
