// Core data types for Chamber Clerk. All dates are ISO calendar dates (YYYY-MM-DD).

export type InvoiceStatus = "open" | "paid" | "disputed";

export interface Invoice {
  id: string;
  customerName: string;
  customerEmail: string | null;
  amountCents: number;
  currency: "USD";
  issuedOn: string;
  dueOn: string | null;
  status: InvoiceStatus;
  /** The customer asked not to be contacted about this account. */
  doNotContact: boolean;
  /** Free text from the owner's books. Never sent to the model. */
  notes?: string;
}

export interface Business {
  name: string;
  ownerName: string;
  replyTo: string;
}

export interface Ledger {
  business: Business;
  invoices: Invoice[];
}

export type SkipReason = "paid" | "disputed" | "do_not_contact" | "not_yet_due";
export type AskReason = "missing_due_date" | "invalid_amount" | "missing_email" | "duplicate_invoice";

export type Decision =
  | { kind: "chase"; daysOverdue: number }
  | { kind: "skip"; reason: SkipReason }
  | { kind: "ask_owner"; reason: AskReason };

/** The only facts a drafter may use. Built from the record, never from free text. */
export interface DraftFacts {
  businessName: string;
  ownerName: string;
  replyTo: string;
  customerName: string;
  invoiceId: string;
  amount: string;
  dueOn: string;
}

export interface GroundingResult {
  ok: boolean;
  problems: string[];
}

export type Stage =
  | "new"
  | "skipped"
  | "needs_owner"
  | "drafted"
  | "awaiting_approval"
  | "approved"
  | "rejected"
  | "sent";

export interface InvoiceState {
  stage: Stage;
  /** Fingerprint of the record and date the last decision was made for. */
  decidedFor?: string;
  /** Exact facts the current draft was written and checked against. */
  factsKey?: string;
  decision?: Decision;
  draft?: string;
  drafter?: string;
  grounding?: GroundingResult;
  approvalId?: string;
  paymentLink?: string;
  sentKey?: string;
  attempts: number;
}

export interface RunState {
  version: 1;
  today: string;
  invoices: Record<string, InvoiceState>;
}
