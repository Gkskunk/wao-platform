import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/store.ts";
import type { Tracer } from "../src/trace.ts";
import type { Business, Invoice, Ledger } from "../src/types.ts";

export const business: Business = { name: "Harbor Street Bakery", ownerName: "Maria Alvarez", replyTo: "billing@harborstreetbakery.example" };

export function invoice(over: Partial<Invoice> = {}): Invoice {
  return {
    id: "INV-1", customerName: "Rosa Delgado", customerEmail: "rosa@example.com", amountCents: 48000, currency: "USD",
    issuedOn: "2026-11-15", dueOn: "2026-12-01", status: "open", doNotContact: false, ...over,
  };
}

export function ledger(invoices: Invoice[]): Ledger {
  return { business, invoices };
}

export function tempStore(): Store {
  return new Store(mkdtempSync(join(tmpdir(), "clerk-test-")));
}

export const quietTracer: Tracer = {
  async span(_name, _attrs, fn) {
    return fn(() => {});
  },
  async shutdown() {},
};

export const fixedNow = (): Date => new Date("2027-01-05T17:00:00.000Z");
