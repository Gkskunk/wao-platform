import { buildFacts, decide } from "./checks.ts";
import { templateDrafter, type Drafter } from "./draft.ts";
import { ENVELOPE_VERSION, validateApprovalRequest, type ApprovalRequest } from "./envelope.ts";
import { simulatedPaymentLink } from "./payments.ts";
import type { Store } from "./store.ts";
import type { Tracer } from "./trace.ts";
import type { Invoice, InvoiceState, Ledger, RunState } from "./types.ts";
import { checkGrounding } from "./verify.ts";

export const AGENT_ID = "agent:chamber-clerk";
const MAX_MODEL_ATTEMPTS = 2;

export class StopRequested extends Error {
  readonly afterSteps: number;
  constructor(afterSteps: number) {
    super(`stopped after ${afterSteps} steps (simulated interruption)`);
    this.afterSteps = afterSteps;
  }
}

export interface RunOptions {
  ledger: Ledger;
  store: Store;
  drafter: Drafter;
  tracer: Tracer;
  today: string;
  /** Simulate a crash: stop right after this many saved steps. */
  stopAfter?: number;
  now?: () => Date;
}

export interface RunSummary {
  steps: number;
  counts: Record<string, number>;
  sentThisRun: string[];
  waitingForOwner: string[];
}

/** Stages the loop stops at within one run. Only "rejected" and "sent" are final across runs. */
const STOP = new Set(["skipped", "needs_owner", "rejected", "sent"]);

/** The record and the date a decision depends on. */
function fingerprint(invoice: Invoice, today: string): string {
  return JSON.stringify([today, invoice]);
}

function factsKey(invoice: Invoice, ledger: Ledger): string | null {
  return invoice.dueOn === null ? null : JSON.stringify(buildFacts(invoice, ledger.business));
}

export async function runAgent(opts: RunOptions): Promise<RunSummary> {
  const { ledger, store, drafter, tracer, today } = opts;
  const now = opts.now ?? (() => new Date());
  const state: RunState = store.loadState() ?? { version: 1, today, invoices: {} };
  state.today = today;
  for (const inv of ledger.invoices) {
    const s = (state.invoices[inv.id] ??= { stage: "new", attempts: 0 });
    // A skip or a question for the owner is looked at again when the record or the date changes:
    // an invoice that was not yet due becomes due, a fixed record becomes chaseable.
    if ((s.stage === "skipped" || s.stage === "needs_owner") && s.decidedFor !== fingerprint(inv, today)) s.stage = "new";
  }

  let steps = 0;
  const sentThisRun: string[] = [];
  const checkpoint = (): void => {
    store.saveState(state);
    steps += 1;
    if (opts.stopAfter !== undefined && steps >= opts.stopAfter) throw new StopRequested(steps);
  };

  for (const invoice of ledger.invoices) {
    const s = state.invoices[invoice.id];
    if (!s) continue;
    // Advance this invoice as far as it can go without the owner.
    while (!STOP.has(s.stage)) {
      const before = s.stage;
      await tracer.span(`invoice.${before}`, { "invoice.id": invoice.id, stage: before }, async (set) => {
        await advance(invoice, s, opts, now, sentThisRun);
        set({ "stage.next": s.stage });
      });
      if (s.stage === before) break; // waiting on the owner
      checkpoint();
    }
  }

  const counts: Record<string, number> = {};
  const waitingForOwner: string[] = [];
  for (const [id, s] of Object.entries(state.invoices)) {
    counts[s.stage] = (counts[s.stage] ?? 0) + 1;
    if (s.stage === "awaiting_approval" || s.stage === "needs_owner") waitingForOwner.push(id);
  }
  store.saveState(state);
  return { steps, counts, sentThisRun, waitingForOwner };
}

async function advance(
  invoice: Invoice,
  s: InvoiceState,
  opts: RunOptions,
  now: () => Date,
  sentThisRun: string[],
): Promise<void> {
  const { ledger, store, tracer, today } = opts;
  switch (s.stage) {
    case "new": {
      const decision = decide(invoice, today, ledger.invoices);
      s.decision = decision;
      s.decidedFor = fingerprint(invoice, today);
      s.stage = decision.kind === "chase" ? "drafted" : decision.kind === "skip" ? "skipped" : "needs_owner";
      if (decision.kind === "chase") await writeDraft(invoice, s, opts);
      return;
    }
    case "drafted": {
      if (!s.draft || !s.grounding?.ok || !invoice.customerEmail) {
        s.stage = "needs_owner";
        return;
      }
      s.attempts += 1;
      const request: ApprovalRequest = {
        envelope: ENVELOPE_VERSION,
        id: `apr_${invoice.id}_${s.attempts}`,
        from: AGENT_ID,
        to: "human:owner",
        kind: "human_judgment_request",
        createdAt: now().toISOString(),
        payload: {
          invoiceId: invoice.id,
          action: "send_payment_reminder",
          recipient: invoice.customerEmail,
          draft: s.draft,
          paymentLink: simulatedPaymentLink(invoice),
          checks: { grounding: "pass", problems: [] },
        },
        decision: null,
      };
      const errors = validateApprovalRequest(request);
      if (errors.length > 0) throw new Error(`approval request failed schema: ${errors.join("; ")}`);
      const approvals = store.loadApprovals().filter((a) => a.id !== request.id);
      approvals.push(request);
      store.saveApprovals(approvals);
      s.approvalId = request.id;
      s.paymentLink = request.payload.paymentLink;
      s.stage = "awaiting_approval";
      return;
    }
    case "awaiting_approval": {
      if (recordChanged(invoice, s, opts)) return;
      const request = store.loadApprovals().find((a) => a.id === s.approvalId);
      if (!request) {
        s.stage = "drafted"; // the queue file was lost: file the request again
        return;
      }
      if (request.decision === null) return; // still waiting on the owner
      s.stage = request.decision.verdict === "approved" ? "approved" : "rejected";
      return;
    }
    case "approved": {
      // A crash after the send but before the checkpoint: the outbox is the source of truth.
      const sentKey = `${invoice.id}:${s.approvalId ?? ""}`;
      if (store.outbox().some((m) => m.key === sentKey)) {
        s.sentKey = sentKey;
        s.stage = "sent";
        return;
      }
      // Re-check the record right before sending: the owner may have marked it paid or changed it.
      if (recordChanged(invoice, s, opts)) return;
      const request = store.loadApprovals().find((a) => a.id === s.approvalId);
      // The approval covers the exact draft, recipient and link the agent filed, and nothing else.
      const intact =
        request !== undefined &&
        validateApprovalRequest(request).length === 0 &&
        request.decision?.verdict === "approved" &&
        request.payload.invoiceId === invoice.id &&
        request.payload.draft === s.draft &&
        request.payload.recipient === invoice.customerEmail &&
        request.payload.paymentLink === s.paymentLink &&
        request.payload.paymentLink === simulatedPaymentLink(invoice);
      if (!request || !intact) {
        s.stage = "new"; // draft again and ask the owner again
        return;
      }
      const key = `${invoice.id}:${request.id}`;
      const outcome = await tracer.span("send", { "invoice.id": invoice.id, key }, async () =>
        store.send({
          key,
          invoiceId: invoice.id,
          to: request.payload.recipient,
          replyTo: ledger.business.replyTo,
          body: `${request.payload.draft}\n\nPay online (simulated): ${request.payload.paymentLink}`,
          paymentLink: request.payload.paymentLink,
          approvalId: request.id,
          sentAt: now().toISOString(),
          simulated: true,
        }),
      );
      if (outcome === "sent") sentThisRun.push(invoice.id);
      s.sentKey = key;
      s.stage = "sent";
      return;
    }
    default:
      return;
  }
}

/**
 * True when the record no longer supports the pending reminder. Moves the invoice
 * to a skip, a question for the owner, or back to drafting.
 */
function recordChanged(invoice: Invoice, s: InvoiceState, opts: RunOptions): boolean {
  const fresh = decide(invoice, opts.today, opts.ledger.invoices);
  if (fresh.kind !== "chase") {
    s.decision = fresh;
    s.decidedFor = fingerprint(invoice, opts.today);
    s.stage = fresh.kind === "skip" ? "skipped" : "needs_owner";
    return true;
  }
  if (s.factsKey !== factsKey(invoice, opts.ledger)) {
    s.stage = "new";
    return true;
  }
  return false;
}

/** Draft, check every fact against the record, retry once with the problems, then fall back to the template. */
async function writeDraft(invoice: Invoice, s: InvoiceState, opts: RunOptions): Promise<void> {
  const { ledger, drafter, tracer } = opts;
  const facts = buildFacts(invoice, ledger.business);
  delete s.draft;
  delete s.factsKey;
  delete s.drafter;
  let feedback: string[] = [];
  const drafters: Drafter[] = drafter.name === templateDrafter.name ? [drafter] : [drafter, drafter, templateDrafter];
  for (const [i, d] of drafters.entries()) {
    const attempt = i + 1;
    const result = await tracer.span("draft", { "invoice.id": invoice.id, drafter: d.name, attempt }, async (set) => {
      let text: string;
      try {
        text = await d.draft(facts, feedback);
      } catch (err) {
        set({ "draft.error": String(err) });
        return null;
      }
      const grounding = checkGrounding(text, facts);
      set({ "input.value": JSON.stringify(facts), "output.value": text, "eval.grounding": grounding.ok, "eval.problems": grounding.problems.join(" | ") });
      return { text, grounding };
    });
    if (result && result.grounding.ok) {
      s.draft = result.text;
      s.drafter = d.name;
      s.factsKey = JSON.stringify(facts);
      s.grounding = result.grounding;
      return;
    }
    if (result) feedback = result.grounding.problems;
    if (attempt >= MAX_MODEL_ATTEMPTS + 1) break;
  }
  s.grounding = { ok: false, problems: feedback.length > 0 ? feedback : ["no draft passed the checks"] };
}
