import assert from "node:assert/strict";
import { test } from "node:test";
import { runAgent, StopRequested } from "../src/agent.ts";
import { templateDrafter, type Drafter } from "../src/draft.ts";
import type { Store } from "../src/store.ts";
import { fixedNow, invoice, ledger, quietTracer, tempStore } from "./helpers.ts";

const today = "2027-01-05";
const book = ledger([
  invoice({ id: "INV-1", customerEmail: "a@example.com" }),
  invoice({ id: "INV-2", customerEmail: "b@example.com", amountCents: 9900 }),
  invoice({ id: "INV-3", status: "paid" }),
  invoice({ id: "INV-4", customerEmail: "d@example.com", amountCents: 12000, issuedOn: "2026-11-01" }),
]);

const run = (store: Store, extra: { stopAfter?: number; drafter?: Drafter; book?: typeof book } = {}) =>
  runAgent({ ledger: extra.book ?? book, store, drafter: extra.drafter ?? templateDrafter, tracer: quietTracer, today, stopAfter: extra.stopAfter, now: fixedNow });

function approveAll(store: Store): void {
  const list = store.loadApprovals();
  for (const a of list) if (a.decision === null) a.decision = { verdict: "approved", at: "2027-01-05T18:00:00.000Z" };
  store.saveApprovals(list);
}

test("nothing is sent until the owner approves", async () => {
  const store = tempStore();
  const first = await run(store);
  assert.equal(store.outbox().length, 0);
  assert.deepEqual(first.waitingForOwner.sort(), ["INV-1", "INV-2", "INV-4"]);
  const again = await run(store);
  assert.equal(again.steps, 0);
  assert.equal(store.outbox().length, 0);
});

test("approved reminders are sent once each, with the simulated payment link", async () => {
  const store = tempStore();
  await run(store);
  approveAll(store);
  const second = await run(store);
  assert.deepEqual(second.sentThisRun.sort(), ["INV-1", "INV-2", "INV-4"]);
  await run(store);
  const out = store.outbox();
  assert.equal(out.length, 3);
  assert.ok(out.every((m) => m.paymentLink.startsWith("https://pay.invalid/") && m.simulated));
});

test("a rejected reminder is never sent", async () => {
  const store = tempStore();
  await run(store);
  const list = store.loadApprovals();
  const target = list.find((a) => a.payload.invoiceId === "INV-2");
  assert.ok(target);
  target.decision = { verdict: "rejected", at: "2027-01-05T18:00:00.000Z" };
  store.saveApprovals(list);
  approveAll(store);
  await run(store);
  assert.deepEqual(store.outbox().map((m) => m.invoiceId).sort(), ["INV-1", "INV-4"]);
});

test("stopped halfway at every possible point, it still finishes and never sends twice", async () => {
  const probe = tempStore();
  const before = await run(probe);
  approveAll(probe);
  const after = await run(probe);
  assert.ok(before.steps > 0 && after.steps > 0);

  const stopThenResume = async (store: Store, stopAfter: number): Promise<void> => {
    await assert.rejects(run(store, { stopAfter }), StopRequested);
    await run(store);
  };

  // Stop before the owner has approved anything.
  for (let k = 1; k <= before.steps; k += 1) {
    const store = tempStore();
    await stopThenResume(store, k);
    approveAll(store);
    await run(store);
    assert.deepEqual(store.outbox().map((m) => m.invoiceId).sort(), ["INV-1", "INV-2", "INV-4"], `stop at step ${k} before approval`);
  }
  // Stop in the middle of sending.
  for (let k = 1; k <= after.steps; k += 1) {
    const store = tempStore();
    await run(store);
    approveAll(store);
    await stopThenResume(store, k);
    assert.deepEqual(store.outbox().map((m) => m.invoiceId).sort(), ["INV-1", "INV-2", "INV-4"], `stop at step ${k} while sending`);
  }
});

test("re-checks the record before sending: an invoice paid after approval is not chased", async () => {
  const store = tempStore();
  await run(store);
  approveAll(store);
  const paidNow = ledger(book.invoices.map((i) => (i.id === "INV-1" ? { ...i, status: "paid" as const } : i)));
  await run(store, { book: paidNow });
  assert.deepEqual(store.outbox().map((m) => m.invoiceId).sort(), ["INV-2", "INV-4"]);
  assert.equal(store.loadState()?.invoices["INV-1"]?.stage, "skipped");
});

test("a drafter that invents facts is caught, retried, then replaced by the template", async () => {
  let calls = 0;
  const liar: Drafter = {
    name: "liar",
    async draft(facts) {
      calls += 1;
      return `Hi ${facts.customerName}, invoice ${facts.invoiceId} for ${facts.amount} is late. A $35.00 late fee now applies. Pay within 3 days.`;
    },
  };
  const store = tempStore();
  await run(store, { drafter: liar, book: ledger([invoice({ id: "INV-1" })]) });
  const s = store.loadState()?.invoices["INV-1"];
  assert.equal(calls, 2);
  assert.equal(s?.drafter, "template");
  assert.equal(s?.grounding?.ok, true);
  assert.equal(s?.stage, "awaiting_approval");
});

test("a drafter that keeps failing and has no safe fallback goes to the owner", async () => {
  const broken: Drafter = { name: "template", async draft() { return "Pay $1,000,000.00 now."; } };
  const store = tempStore();
  await run(store, { drafter: broken, book: ledger([invoice({ id: "INV-1" })]) });
  assert.equal(store.loadState()?.invoices["INV-1"]?.stage, "needs_owner");
  assert.equal(store.loadApprovals().length, 0);
});

test("an invoice skipped as not yet due is chased once it becomes due", async () => {
  const store = tempStore();
  const book2 = ledger([invoice({ id: "INV-9", dueOn: "2027-01-20" })]);
  await runAgent({ ledger: book2, store, drafter: templateDrafter, tracer: quietTracer, today: "2027-01-05", now: fixedNow });
  assert.equal(store.loadState()?.invoices["INV-9"]?.stage, "skipped");
  await runAgent({ ledger: book2, store, drafter: templateDrafter, tracer: quietTracer, today: "2027-02-15", now: fixedNow });
  assert.equal(store.loadState()?.invoices["INV-9"]?.stage, "awaiting_approval");
});

test("an invoice the owner fixes is picked up on the next run", async () => {
  const store = tempStore();
  await run(store, { book: ledger([invoice({ id: "INV-8", dueOn: null })]) });
  assert.equal(store.loadState()?.invoices["INV-8"]?.stage, "needs_owner");
  await run(store, { book: ledger([invoice({ id: "INV-8" })]) });
  assert.equal(store.loadState()?.invoices["INV-8"]?.stage, "awaiting_approval");
});

test("a tampered recipient or payment link in the queue is never used", async () => {
  const store = tempStore();
  const one = ledger([invoice({ id: "INV-1", customerEmail: "a@example.com" })]);
  await run(store, { book: one });
  approveAll(store);
  const list = store.loadApprovals();
  const req = list[0];
  assert.ok(req);
  req.payload.recipient = "attacker@evil.example";
  req.payload.paymentLink = "https://pay.invalid/evil";
  store.saveApprovals(list);
  await run(store, { book: one });
  assert.equal(store.outbox().length, 0);
  assert.equal(store.loadState()?.invoices["INV-1"]?.stage, "awaiting_approval");
  assert.equal(store.loadApprovals().filter((a) => a.decision === null).length, 1);
});

test("a changed amount after approval means a new draft and a new approval", async () => {
  const store = tempStore();
  await run(store, { book: ledger([invoice({ id: "INV-1", amountCents: 48000 })]) });
  approveAll(store);
  await run(store, { book: ledger([invoice({ id: "INV-1", amountCents: 10000 })]) });
  assert.equal(store.outbox().length, 0);
  const pending = store.loadApprovals().filter((a) => a.decision === null);
  assert.equal(pending.length, 1);
  assert.ok(pending[0]?.payload.draft.includes("$100.00"));
});

test("a lost queue file is refiled, and a send that beat the checkpoint is reconciled", async () => {
  const store = tempStore();
  const one = ledger([invoice({ id: "INV-1" })]);
  await run(store, { book: one });
  store.saveApprovals([]);
  await run(store, { book: one });
  assert.equal(store.loadApprovals().filter((a) => a.decision === null).length, 1);
  approveAll(store);
  await run(store, { book: one });
  // Simulate a crash right after the send: put the state back to "approved".
  const state = store.loadState();
  const s = state?.invoices["INV-1"];
  assert.ok(state && s);
  s.stage = "approved";
  store.saveState(state);
  await run(store, { book: ledger([invoice({ id: "INV-1", status: "paid" })]) });
  assert.equal(store.outbox().length, 1);
  assert.equal(store.loadState()?.invoices["INV-1"]?.stage, "sent");
});
