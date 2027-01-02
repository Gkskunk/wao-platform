import assert from "node:assert/strict";
import { test } from "node:test";
import { buildFacts } from "../src/checks.ts";
import { templateDrafter } from "../src/draft.ts";
import { checkGrounding } from "../src/verify.ts";
import { business, invoice } from "./helpers.ts";

const facts = buildFacts(invoice(), business);

test("the template draft passes its own grounding check", async () => {
  const draft = await templateDrafter.draft(facts);
  assert.deepEqual(checkGrounding(draft, facts), { ok: true, problems: [] });
});

test("a digit inside a name is not an invented number (fix found in a trace)", async () => {
  const f = buildFacts(invoice({ customerName: "Pier 9 Market" }), business);
  const draft = await templateDrafter.draft(f);
  assert.equal(checkGrounding(draft, f).ok, true);
});

test("catches invented amounts, dates, fees, deadlines, links and addresses", async () => {
  const good = await templateDrafter.draft(facts);
  const cases: Array<[string, string]> = [
    ["wrong amount", good.replace("$480.00", "$4,800.00")],
    ["extra amount", `${good}\nA $25.00 fee applies.`],
    ["late fee", `${good}\nA late fee will be added.`],
    ["discount", `${good}\nPay today for a 10% discount.`],
    ["invented deadline", `${good}\nPlease pay within 7 days.`],
    ["other date", `${good}\nWe expect payment by January 15, 2027.`],
    ["threat", `${good}\nOtherwise we will send this to collections.`],
    ["link", `${good}\nPay here: https://evil.example/pay`],
    ["other email", `${good}\nWrite to owner@gmail.com instead.`],
    ["missing invoice id", good.replaceAll("INV-1", "your invoice")],
    ["vague charge", `${good}\nA small processing charge will be added.`],
    ["surcharge", `${good}\nA surcharge applies.`],
    ["amount in words", `${good}\nThat is four thousand dollars.`],
    ["percent in words", `${good}\nTake fifteen percent off.`],
    ["weekday deadline", `${good}\nPay by Friday or we will stop all deliveries.`],
    ["agency", `${good}\nWe will suspend your account and report you to an agency.`],
    ["small claims", `${good}\nWe will file in small claims.`],
    ["bare domain", `${good}\nPay at venmo.com/maria-bakery`],
    ["spelled-out address", `${good}\nWrite to accounts at other-business dot example.`],
    ["non-ASCII digits", `${good}\n٣٥`],
    ["day count", `${good}\nIt is 35 days late.`],
  ];
  for (const [label, draft] of cases) {
    assert.equal(checkGrounding(draft, facts).ok, false, `should catch: ${label}`);
  }
});

test("names that contain banned words or digits do not trip the check", async () => {
  for (const name of ["Food Court Deli", "Discount Tire Co", "Legal Aid Society", "Collections Boutique", "Penalty Box Pub", "Route 66 Diner"]) {
    const f = buildFacts(invoice({ customerName: name }), business);
    const draft = await templateDrafter.draft(f);
    assert.deepEqual(checkGrounding(draft, f), { ok: true, problems: [] }, name);
  }
});
