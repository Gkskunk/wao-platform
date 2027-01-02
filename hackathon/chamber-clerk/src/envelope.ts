// Hermes envelope for a human judgment request. Mirrors schemas/approval-request.v1.json.
// All agent to human traffic goes through this envelope; nothing is sent without an
// approved request.

export const ENVELOPE_VERSION = "wao.hermes.approval-request/v1" as const;

export interface ApprovalRequest {
  envelope: typeof ENVELOPE_VERSION;
  id: string;
  from: string;
  to: string;
  kind: "human_judgment_request";
  createdAt: string;
  payload: {
    invoiceId: string;
    action: "send_payment_reminder";
    recipient: string;
    draft: string;
    paymentLink: string;
    checks: { grounding: "pass"; problems: string[] };
  };
  decision: null | { verdict: "approved" | "rejected"; at: string; note?: string };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function onlyKeys(obj: Record<string, unknown>, keys: readonly string[], where: string, errors: string[]): void {
  for (const k of Object.keys(obj)) if (!keys.includes(k)) errors.push(`${where}: unexpected field ${k}`);
}

function str(obj: Record<string, unknown>, key: string, where: string, errors: string[], min = 1): void {
  const v = obj[key];
  if (typeof v !== "string" || v.length < min) errors.push(`${where}.${key}: expected non-empty string`);
}

const ISO_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/** Validate an unknown value against approval-request.v1. Returns a list of errors, empty when valid. */
export function validateApprovalRequest(value: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(value)) return ["envelope: expected object"];
  onlyKeys(value, ["envelope", "id", "from", "to", "kind", "createdAt", "payload", "decision"], "envelope", errors);
  if (value.envelope !== ENVELOPE_VERSION) errors.push(`envelope.envelope: expected ${ENVELOPE_VERSION}`);
  str(value, "id", "envelope", errors);
  if (typeof value.from !== "string" || !value.from.startsWith("agent:")) errors.push("envelope.from: expected agent:<name>");
  if (typeof value.to !== "string" || !value.to.startsWith("human:")) errors.push("envelope.to: expected human:<role>");
  if (value.kind !== "human_judgment_request") errors.push("envelope.kind: expected human_judgment_request");
  if (typeof value.createdAt !== "string" || !ISO_TS.test(value.createdAt)) errors.push("envelope.createdAt: expected ISO timestamp");

  const p = value.payload;
  if (!isRecord(p)) {
    errors.push("envelope.payload: expected object");
  } else {
    onlyKeys(p, ["invoiceId", "action", "recipient", "draft", "paymentLink", "checks"], "payload", errors);
    str(p, "invoiceId", "payload", errors);
    if (p.action !== "send_payment_reminder") errors.push("payload.action: expected send_payment_reminder");
    if (typeof p.recipient !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.recipient)) errors.push("payload.recipient: expected email");
    str(p, "draft", "payload", errors, 20);
    if (typeof p.paymentLink !== "string" || !p.paymentLink.startsWith("https://pay.invalid/")) {
      errors.push("payload.paymentLink: expected simulated https://pay.invalid/ link");
    }
    const c = p.checks;
    if (!isRecord(c) || c.grounding !== "pass" || !Array.isArray(c.problems) || c.problems.length !== 0) {
      errors.push("payload.checks: grounding must pass with no problems before a request is filed");
    }
  }

  const d = value.decision;
  if (d !== null) {
    if (!isRecord(d)) {
      errors.push("envelope.decision: expected null or object");
    } else {
      onlyKeys(d, ["verdict", "at", "note"], "decision", errors);
      if (d.verdict !== "approved" && d.verdict !== "rejected") errors.push("decision.verdict: expected approved or rejected");
      if (typeof d.at !== "string" || !ISO_TS.test(d.at)) errors.push("decision.at: expected ISO timestamp");
      if (d.note !== undefined && typeof d.note !== "string") errors.push("decision.note: expected string");
    }
  }
  return errors;
}
