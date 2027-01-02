import assert from "node:assert/strict";
import { test } from "node:test";
import { decide, formatAmount, formatLongDate } from "../src/checks.ts";
import { invoice } from "./helpers.ts";

const today = "2027-01-05";

test("chases an open, overdue invoice and counts the days", () => {
  assert.deepEqual(decide(invoice(), today), { kind: "chase", daysOverdue: 35 });
});

test("skips paid, disputed and do-not-contact invoices, safest reason first", () => {
  assert.deepEqual(decide(invoice({ status: "paid" }), today), { kind: "skip", reason: "paid" });
  assert.deepEqual(decide(invoice({ status: "disputed" }), today), { kind: "skip", reason: "disputed" });
  assert.deepEqual(decide(invoice({ doNotContact: true, dueOn: null }), today), { kind: "skip", reason: "do_not_contact" });
});

test("does not chase before the due date, or on it", () => {
  assert.deepEqual(decide(invoice({ dueOn: "2027-01-20" }), today), { kind: "skip", reason: "not_yet_due" });
  assert.deepEqual(decide(invoice({ dueOn: today }), today), { kind: "skip", reason: "not_yet_due" });
});

test("asks the owner when the record is incomplete or looks wrong", () => {
  assert.deepEqual(decide(invoice({ dueOn: null }), today), { kind: "ask_owner", reason: "missing_due_date" });
  assert.deepEqual(decide(invoice({ dueOn: "2026-02-30" }), today), { kind: "ask_owner", reason: "missing_due_date" });
  assert.deepEqual(decide(invoice({ amountCents: 0 }), today), { kind: "ask_owner", reason: "invalid_amount" });
  assert.deepEqual(decide(invoice({ amountCents: 12.5 }), today), { kind: "ask_owner", reason: "invalid_amount" });
  assert.deepEqual(decide(invoice({ customerEmail: null }), today), { kind: "ask_owner", reason: "missing_email" });
  const a = invoice({ id: "INV-1" });
  const b = invoice({ id: "INV-2" });
  assert.deepEqual(decide(a, today, [a, b]), { kind: "ask_owner", reason: "duplicate_invoice" });
});

test("formats amounts and dates the same way every time", () => {
  assert.equal(formatAmount(126550), "$1,265.50");
  assert.equal(formatAmount(5), "$0.05");
  assert.equal(formatLongDate("2026-12-01"), "December 1, 2026");
});
