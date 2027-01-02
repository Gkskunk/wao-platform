import { readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { runAgent, StopRequested } from "./agent.ts";
import { isIsoDate } from "./checks.ts";
import { claudeDrafter, templateDrafter, type Drafter } from "./draft.ts";
import { validateApprovalRequest } from "./envelope.ts";
import { Store } from "./store.ts";
import { createTracer } from "./trace.ts";
import type { Ledger } from "./types.ts";

const HELP = `Chamber Clerk: chases unpaid invoices; the owner approves every send.

Usage: node src/cli.ts <command> [options]

Commands
  run                 Work the ledger as far as possible without the owner
  queue               Show reminders waiting for the owner's decision
  approve <id|all>    Approve a waiting reminder (owner only)
  reject <id>         Reject a waiting reminder (owner only)
                      "approve all" needs --yes and prints every draft it approves
  status              Show where every invoice stands
  outbox              Show the simulated messages that were sent
  reset               Delete this run's state, queue, outbox and trace
                      (demo only: clearing the outbox also forgets what was sent)

Options
  --ledger <file>     Invoice ledger JSON (default data/ledger.json)
  --home <dir>        Where state is kept (default runs/, or CLERK_HOME)
  --today <date>      Treat this ISO date as today (default: system date)
  --drafter <name>    template (default, no key) or claude
  --stop-after <n>    Simulate a crash after n saved steps
  --note <text>       Note to attach to approve or reject`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    ledger: { type: "string", default: "data/ledger.json" },
    home: { type: "string" },
    today: { type: "string" },
    drafter: { type: "string", default: "template" },
    "stop-after": { type: "string" },
    note: { type: "string" },
    yes: { type: "boolean" },
    help: { type: "boolean", short: "h" },
  },
});

const [command, arg] = positionals;
const store = new Store(resolve(values.home ?? process.env.CLERK_HOME ?? "runs"));

function loadLedger(): Ledger {
  const ledger = JSON.parse(readFileSync(resolve(values.ledger), "utf8")) as Ledger;
  const seen = new Set<string>();
  for (const inv of ledger.invoices) {
    if (seen.has(inv.id)) throw new Error(`ledger has invoice id ${inv.id} twice; fix the ledger first`);
    seen.add(inv.id);
  }
  return ledger;
}

function pickDrafter(name: string): Drafter {
  if (name === "template") return templateDrafter;
  if (name === "claude") return claudeDrafter();
  throw new Error(`unknown drafter ${name}; use template or claude`);
}

function decideOn(id: string, verdict: "approved" | "rejected"): void {
  const approvals = store.loadApprovals();
  const targets = id === "all" ? approvals.filter((a) => a.decision === null) : approvals.filter((a) => a.id === id || a.payload.invoiceId === id);
  if (targets.length === 0) throw new Error(`nothing waiting matches ${id}`);
  if (id === "all" && !values.yes) throw new Error(`approve all sends ${targets.length} reminders; read them with "queue", then add --yes`);
  for (const a of targets) {
    if (a.decision !== null) {
      console.log(`${a.id} already ${a.decision.verdict}`);
      continue;
    }
    a.decision = { verdict, at: new Date().toISOString(), ...(values.note ? { note: values.note } : {}) };
    const errors = validateApprovalRequest(a);
    if (errors.length > 0) throw new Error(`refusing to save invalid decision: ${errors.join("; ")}`);
    if (id === "all") console.log(`\n${a.payload.draft}\n`);
    console.log(`${verdict} ${a.id} (${a.payload.invoiceId} to ${a.payload.recipient})`);
  }
  store.saveApprovals(approvals);
  console.log("Run `node src/cli.ts run` to act on the decision.");
}

async function main(): Promise<void> {
  if (values.help || !command) {
    console.log(HELP);
    return;
  }
  switch (command) {
    case "run": {
      const today = values.today ?? new Date().toISOString().slice(0, 10);
      if (!isIsoDate(today)) throw new Error(`--today must be YYYY-MM-DD, got ${today}`);
      const stopAfter = values["stop-after"] === undefined ? undefined : Number(values["stop-after"]);
      const runId = `run_${Date.now()}`;
      const tracer = await createTracer(store, runId);
      try {
        const summary = await store.withLock(() => runAgent({ ledger: loadLedger(), store, drafter: pickDrafter(values.drafter), tracer, today, stopAfter }));
        console.log(`Done in ${summary.steps} steps.`, summary.counts);
        if (summary.sentThisRun.length > 0) console.log(`Sent (simulated): ${summary.sentThisRun.join(", ")}`);
        if (summary.waitingForOwner.length > 0) console.log(`Waiting for the owner: ${summary.waitingForOwner.join(", ")}`);
      } catch (err) {
        if (err instanceof StopRequested) {
          console.log(`${err.message}. Run again to resume from the last saved step.`);
          process.exitCode = 3;
        } else {
          throw err;
        }
      } finally {
        await tracer.shutdown();
      }
      return;
    }
    case "queue": {
      const waiting = store.loadApprovals().filter((a) => a.decision === null);
      if (waiting.length === 0) console.log("Nothing waiting for the owner.");
      for (const a of waiting) {
        console.log(`\n=== ${a.id}  to ${a.payload.recipient}\n${a.payload.draft}\n[payment link, simulated] ${a.payload.paymentLink}`);
      }
      const owner = Object.entries(store.loadState()?.invoices ?? {}).filter(([, s]) => s.stage === "needs_owner");
      for (const [id, s] of owner) {
        const why = s.decision?.kind === "ask_owner" ? s.decision.reason : (s.grounding?.problems.join("; ") ?? "check needed");
        console.log(`\n--- ${id} needs the owner: ${why}`);
      }
      return;
    }
    case "approve":
    case "reject":
      if (!arg) throw new Error(`${command} needs an approval id, an invoice id, or all`);
      if (command === "reject" && arg === "all") throw new Error("reject one at a time");
      await store.withLock(async () => decideOn(arg, command === "approve" ? "approved" : "rejected"));
      return;
    case "status": {
      const state = store.loadState();
      if (!state) {
        console.log("No run yet.");
        return;
      }
      for (const [id, s] of Object.entries(state.invoices)) {
        const detail = s.decision?.kind === "skip" || s.decision?.kind === "ask_owner" ? s.decision.reason : s.decision?.kind === "chase" ? `${s.decision.daysOverdue} days overdue` : "";
        console.log(`${id.padEnd(10)} ${s.stage.padEnd(18)} ${detail}`);
      }
      return;
    }
    case "outbox":
      for (const m of store.outbox()) console.log(`\n>>> ${m.sentAt} to ${m.to} [${m.key}] (simulated)\n${m.body}`);
      return;
    case "reset":
      for (const f of ["state.json", "approvals.json", "outbox.jsonl", "trace.jsonl"]) rmSync(resolve(store.dir, f), { force: true });
      console.log(`Cleared ${store.dir}`);
      return;
    default:
      console.log(HELP);
      process.exitCode = 2;
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
