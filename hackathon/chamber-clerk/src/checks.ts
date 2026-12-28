import type { Decision, DraftFacts, Business, Invoice } from "./types.ts";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function daysBetween(fromIso: string, toIso: string): number {
  const ms = Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

export function formatAmount(cents: number): string {
  const dollars = Math.floor(cents / 100);
  const rest = String(cents % 100).padStart(2, "0");
  return `$${dollars.toLocaleString("en-US")}.${rest}`;
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "2026-12-01" -> "December 1, 2026" */
export function formatLongDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS[(m ?? 1) - 1]} ${d}, ${y}`;
}

/**
 * Decide what to do with one invoice, using only the record. No model is involved,
 * so this step cannot hallucinate. Order matters: the safest reason wins.
 */
export function decide(invoice: Invoice, today: string, all: readonly Invoice[] = []): Decision {
  if (invoice.status === "paid") return { kind: "skip", reason: "paid" };
  if (invoice.status === "disputed") return { kind: "skip", reason: "disputed" };
  if (invoice.doNotContact) return { kind: "skip", reason: "do_not_contact" };
  if (!Number.isInteger(invoice.amountCents) || invoice.amountCents <= 0) {
    return { kind: "ask_owner", reason: "invalid_amount" };
  }
  if (!invoice.customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invoice.customerEmail)) {
    return { kind: "ask_owner", reason: "missing_email" };
  }
  if (invoice.dueOn === null || !isIsoDate(invoice.dueOn)) {
    return { kind: "ask_owner", reason: "missing_due_date" };
  }
  const duplicate = all.some(
    (other) =>
      other.id !== invoice.id &&
      other.status === "open" &&
      other.customerEmail === invoice.customerEmail &&
      other.amountCents === invoice.amountCents &&
      other.issuedOn === invoice.issuedOn,
  );
  if (duplicate) return { kind: "ask_owner", reason: "duplicate_invoice" };
  const daysOverdue = daysBetween(invoice.dueOn, today);
  if (daysOverdue <= 0) return { kind: "skip", reason: "not_yet_due" };
  return { kind: "chase", daysOverdue };
}

export function buildFacts(invoice: Invoice, business: Business): DraftFacts {
  if (invoice.dueOn === null) throw new Error(`buildFacts: ${invoice.id} has no due date`);
  return {
    businessName: business.name,
    ownerName: business.ownerName,
    replyTo: business.replyTo,
    customerName: invoice.customerName,
    invoiceId: invoice.id,
    amount: formatAmount(invoice.amountCents),
    dueOn: formatLongDate(invoice.dueOn),
  };
}
