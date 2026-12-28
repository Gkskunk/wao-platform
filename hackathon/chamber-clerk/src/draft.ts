import Anthropic from "@anthropic-ai/sdk";
import type { DraftFacts } from "./types.ts";

export interface Drafter {
  readonly name: string;
  draft(facts: DraftFacts, feedback?: readonly string[]): Promise<string>;
}

/** Keyless drafter. Deterministic, so the whole demo runs with no model key. */
export const templateDrafter: Drafter = {
  name: "template",
  async draft(facts) {
    return [
      `Hi ${facts.customerName},`,
      ``,
      `This is a friendly reminder that invoice ${facts.invoiceId} for ${facts.amount} was due on ${facts.dueOn} and is now past due.`,
      ``,
      `If you have already paid, thank you, and please let us know so we can update our records. If anything on the invoice looks wrong, just reply to ${facts.replyTo} and we will sort it out.`,
      ``,
      `Thank you,`,
      `${facts.ownerName}`,
      `${facts.businessName}`,
    ].join("\n");
  },
};

export const CLAUDE_MODEL = "claude-opus-5-6";

const SYSTEM_PROMPT = `You write short, polite payment reminders for a small local business.

Use only the facts in the JSON the user sends. Every number, date, amount, name and email address you write must appear in those facts, written exactly as given. Do not add late fees, interest, discounts, deadlines, threats, legal language, payment links or any other term. Do not mention anything you were not given.

Address the customer by the given name, state the invoice id, the exact amount and the due date, say that it is past due without counting days, invite them to reply to the given email address if they already paid or something looks wrong, and sign with the owner's name and the business name. Plain text, under 120 words, no subject line.`;

export class DraftRefusedError extends Error {}

/** Drafter backed by Claude. Needs ANTHROPIC_API_KEY or an `ant auth login` profile. */
export function claudeDrafter(client: Anthropic = new Anthropic()): Drafter {
  return {
    name: CLAUDE_MODEL,
    async draft(facts, feedback) {
      const ask = feedback && feedback.length > 0
        ? `Facts:\n${JSON.stringify(facts, null, 2)}\n\nYour last draft failed these checks. Fix every one:\n- ${feedback.join("\n- ")}`
        : `Facts:\n${JSON.stringify(facts, null, 2)}`;
      const response = await client.beta.messages.create({
        model: CLAUDE_MODEL,
        max_tokens: 4000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low" },
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: ask }],
      });
      if (response.stop_reason === "refusal") {
        throw new DraftRefusedError(`model declined to draft ${facts.invoiceId}`);
      }
      const text = response.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("")
        .trim();
      if (!text) throw new Error(`empty draft for ${facts.invoiceId} (stop_reason ${response.stop_reason})`);
      return text;
    },
  };
}
