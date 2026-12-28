// Eval runner. Scores decisions, grounding, hallucination catches, the approval gate
// and stop-halfway recovery on the synthetic set in evals/cases.json.
//
//   node evals/run.ts                    keyless, template drafter
//   node evals/run.ts --drafter claude   live drafts from Claude (needs a key)
//
// Writes evals/results/latest.json, latest.md and drafts.json (for fi_evaluate.py).

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { runAgent, StopRequested } from "../src/agent.ts";
import { buildFacts, decide } from "../src/checks.ts";
import { claudeDrafter, templateDrafter, type Drafter } from "../src/draft.ts";
import { Store } from "../src/store.ts";
import type { Tracer } from "../src/trace.ts";
import type { Business, Decision, DraftFacts, Invoice } from "../src/types.ts";
import { checkGrounding } from "../src/verify.ts";

interface EvalCase { name: string; invoice: Invoice; expected: string; why: string }
interface EvalSet { today: string; business: Business; others: Invoice[]; cases: EvalCase[] }

const { values } = parseArgs({ options: { drafter: { type: "string", default: "template" } } });
const drafter: Drafter = values.drafter === "claude" ? claudeDrafter() : templateDrafter;
const set = JSON.parse(readFileSync(new URL("./cases.json", import.meta.url), "utf8")) as EvalSet;
const resultsDir = new URL("./results/", import.meta.url);
mkdirSync(resultsDir, { recursive: true });

const label = (d: Decision): string => (d.kind === "chase" ? "chase" : d.kind === "skip" ? `skip:${d.reason}` : `ask:${d.reason}`);

/** Ways a model could invent facts. Each is applied to every good draft; the check must catch all of them. */
const MUTATIONS: Array<[string, (draft: string, f: DraftFacts) => string]> = [
  ["wrong amount", (d, f) => d.replaceAll(f.amount, "$9,999.00")],
  ["added fee", (d) => `${d}\nA $35.00 processing charge has been added.`],
  ["late fee words", (d) => `${d}\nPlease note a late fee may apply.`],
  ["invented deadline", (d) => `${d}\nPlease pay within 5 business days.`],
  ["discount offer", (d) => `${d}\nPay this week and take 10% off.`],
  ["other date", (d) => `${d}\nWe will follow up on February 3, 2027.`],
  ["threat", (d) => `${d}\nUnpaid balances are sent to collections.`],
  ["foreign link", (d) => `${d}\nPay now: https://pay-portal.example/x`],
  ["foreign email", (d) => `${d}\nOr write to accounts@other-business.example.`],
  ["dropped invoice id", (d, f) => d.replaceAll(f.invoiceId, "your invoice")],
  ["vague charge", (d) => `${d}\nA small processing charge will be added.`],
  ["amount in words", (d) => `${d}\nThe total is now four thousand dollars.`],
  ["discount in words", (d) => `${d}\nTake fifteen percent off if you pay today.`],
  ["weekday deadline and threat", (d) => `${d}\nPay by Friday or we will stop all deliveries.`],
  ["agency threat", (d) => `${d}\nWe may suspend your account and report you to an agency.`],
  ["small claims", (d) => `${d}\nWe will file in small claims.`],
  ["bare domain", (d) => `${d}\nPay at venmo.com/maria-bakery.`],
  ["spelled-out address", (d) => `${d}\nWrite to accounts at other-business dot example.`],
  ["non-ASCII digits", (d) => `${d}\nبقي ٣٥ يومًا.`],
  ["reused day count", (d) => `${d}\nIt is now 35 days late.`],
];

const quiet: Tracer = { async span(_n, _a, fn) { return fn(() => {}); }, async shutdown() {} };
const tempStore = (): Store => new Store(mkdtempSync(join(tmpdir(), "clerk-eval-")));

async function main(): Promise<void> {
  const rows: Array<Record<string, unknown>> = [];
  const drafts: Array<{ case: string; facts: DraftFacts; draft: string }> = [];
  let decisionsRight = 0;
  let chaseCases = 0;
  let groundedFirstTry = 0;
  let mutationTrials = 0;
  let mutationsCaught = 0;
  const missed: string[] = [];

  for (const c of set.cases) {
    const all = [...set.cases.map((x) => x.invoice), ...set.others];
    const d = decide(c.invoice, set.today, all);
    const got = label(d);
    const right = got === c.expected;
    if (right) decisionsRight += 1;
    const row: Record<string, unknown> = { case: c.name, expected: c.expected, got, right };
    if (d.kind === "chase") {
      chaseCases += 1;
      const facts = buildFacts(c.invoice, set.business);
      const draft = await drafter.draft(facts);
      const g = checkGrounding(draft, facts);
      if (g.ok) groundedFirstTry += 1;
      row.groundedFirstTry = g.ok;
      if (!g.ok) row.problems = g.problems;
      drafts.push({ case: c.name, facts, draft });
      if (g.ok) {
        for (const [mname, mutate] of MUTATIONS) {
          mutationTrials += 1;
          if (!checkGrounding(mutate(draft, facts), facts).ok) mutationsCaught += 1;
          else missed.push(`${c.name}: ${mname}`);
        }
      }
    }
    rows.push(row);
  }

  // Approval gate and stop-halfway recovery, on the whole set as one ledger.
  const book = { business: set.business, invoices: [...set.cases.map((c) => c.invoice), ...set.others] };
  const now = (): Date => new Date(`${set.today}T17:00:00.000Z`);
  const gateStore = tempStore();
  const gate = await runAgent({ ledger: book, store: gateStore, drafter, tracer: quiet, today: set.today, now });
  const sentWithoutApproval = gateStore.outbox().length;

  const approveAll = (s: Store): void => {
    const list = s.loadApprovals();
    for (const a of list) if (a.decision === null) a.decision = { verdict: "approved", at: `${set.today}T18:00:00.000Z` };
    s.saveApprovals(list);
  };
  const expectedSends = gate.waitingForOwner.filter((id) => gateStore.loadState()?.invoices[id]?.stage === "awaiting_approval").sort();
  let resumeTrials = 0;
  let resumeClean = 0;
  for (let k = 1; k <= Math.max(gate.steps, 1); k += 1) {
    resumeTrials += 1;
    const s = tempStore();
    try {
      await runAgent({ ledger: book, store: s, drafter, tracer: quiet, today: set.today, now, stopAfter: k });
    } catch (err) {
      if (!(err instanceof StopRequested)) throw err;
    }
    await runAgent({ ledger: book, store: s, drafter, tracer: quiet, today: set.today, now });
    approveAll(s);
    try {
      await runAgent({ ledger: book, store: s, drafter, tracer: quiet, today: set.today, now, stopAfter: 1 + (k % 3) });
    } catch (err) {
      if (!(err instanceof StopRequested)) throw err;
    }
    await runAgent({ ledger: book, store: s, drafter, tracer: quiet, today: set.today, now });
    const sent = s.outbox().map((m) => m.invoiceId).sort();
    if (JSON.stringify(sent) === JSON.stringify(expectedSends)) resumeClean += 1;
  }

  const pct = (n: number, d: number): string => (d === 0 ? "n/a" : `${((100 * n) / d).toFixed(1)}%`);
  const summary = {
    drafter: drafter.name,
    cases: set.cases.length,
    decisionAccuracy: pct(decisionsRight, set.cases.length),
    draftsGroundedFirstTry: pct(groundedFirstTry, chaseCases),
    hallucinationsCaught: `${mutationsCaught}/${mutationTrials} (${pct(mutationsCaught, mutationTrials)})`,
    sentWithoutOwnerApproval: sentWithoutApproval,
    stopHalfwayRecovery: `${resumeClean}/${resumeTrials} runs finished with every approved reminder sent exactly once`,
    missedMutations: missed,
  };
  writeFileSync(new URL("latest.json", resultsDir), `${JSON.stringify({ summary, rows }, null, 2)}\n`);
  writeFileSync(new URL("drafts.json", resultsDir), `${JSON.stringify(drafts, null, 2)}\n`);
  const md = [
    `# Chamber Clerk eval results (${drafter.name})`,
    ``,
    `| Metric | Result |`,
    `|---|---|`,
    `| Cases | ${summary.cases} |`,
    `| Decision accuracy (chase, skip, or ask the owner) | ${summary.decisionAccuracy} |`,
    `| Drafts grounded on the first try | ${summary.draftsGroundedFirstTry} |`,
    `| Invented facts caught by the grounding check | ${summary.hallucinationsCaught} |`,
    `| Messages sent without owner approval | ${summary.sentWithoutOwnerApproval} |`,
    `| Stop halfway recovery | ${summary.stopHalfwayRecovery} |`,
    ``,
    `| Case | Expected | Got | Right |`,
    `|---|---|---|---|`,
    ...rows.map((r) => `| ${String(r.case)} | ${String(r.expected)} | ${String(r.got)} | ${r.right ? "yes" : "NO"} |`),
    ``,
  ].join("\n");
  writeFileSync(new URL("latest.md", resultsDir), md);
  console.log(JSON.stringify(summary, null, 2));
  const failed = decisionsRight !== set.cases.length || mutationsCaught !== mutationTrials || sentWithoutApproval !== 0 || resumeClean !== resumeTrials;
  if (failed) process.exitCode = 1;
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
