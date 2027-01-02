import type { DraftFacts, GroundingResult } from "./types.ts";

/**
 * Words that signal an invented term the owner never authorized: fees, threats,
 * discounts, deadlines and consequences. A reminder states the debt and nothing more.
 */
const BANNED: RegExp[] = [
  /\bfees?\b/iu,
  /\b(sur)?charges?\b/iu,
  /\binterest\b/iu,
  /\bpenalt(y|ies)\b/iu,
  /\bcollections?\b/iu,
  /\bagenc(y|ies)\b/iu,
  /\blegal\b/iu,
  /\blawyers?\b|\battorneys?\b/iu,
  /\bcourt\b/iu,
  /\bclaims?\b/iu,
  /\breport(ed|ing)?\b/iu,
  /\bsuspend(ed|ing)?\b|\bsuspension\b/iu,
  /\bstop(ped|ping)?\s+(all\s+)?(deliver|service|order)/iu,
  /\bdiscounts?\b/iu,
  /\bwaive/iu,
  /\boff\b/iu,
  /\bdeadline\b/iu,
  /\bfinal\s+notice\b/iu,
  /\bwithin\b/iu,
  /\bby\s+(the\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|tonight|today|end|close|next)\b/iu,
];

/** Amounts and counts written in words. */
const NUMBER_WORDS =
  /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|percent|half|dozen|double|twice)\b/giu;

const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[\p{L}]{2,}/gu;
const URL = /\bhttps?:\/\/\S+|\bwww\.\S+/giu;
/** Bare domains such as venmo.com/maria. The reply address is removed before this runs. */
const DOMAIN = /\b[\p{L}\p{Nd}-]+(\.[\p{L}\p{Nd}-]+)*\.(com|net|org|io|co|me|app|biz|info|us|pay|link|example|xyz|ai|gg|cash|money|shop|store)\b/giu;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Check a draft against the facts it was written from. Every number, date,
 * amount, invoice id and address in the draft must come from the facts.
 * The check removes each allowed value (names included, so "Pier 9 Market" or
 * "Discount Tire Co" are fine), then fails on any digit, number word, address,
 * link, domain or banned term that is left. It is strict on purpose: a false
 * alarm costs one regeneration, a missed invention costs the owner a customer.
 * Known limit: it is lexical, so a phrase with none of these markers can still
 * mislead. The owner's approval of the exact text is the last check.
 */
export function checkGrounding(draft: string, facts: DraftFacts): GroundingResult {
  const problems: string[] = [];
  const text = draft.normalize("NFKC");

  if (!text.includes(facts.invoiceId)) problems.push(`missing invoice id ${facts.invoiceId}`);
  if (!text.includes(facts.amount)) problems.push(`missing exact amount ${facts.amount}`);
  if (!text.includes(facts.customerName)) problems.push(`missing customer name ${facts.customerName}`);

  const allowed = [
    facts.customerName,
    facts.businessName,
    facts.ownerName,
    facts.amount,
    facts.dueOn,
    facts.invoiceId,
    facts.replyTo,
  ].sort((a, b) => b.length - a.length);
  let rest = text;
  for (const value of allowed) rest = rest.replace(new RegExp(escapeRegExp(value), "gu"), " ");

  for (const pattern of BANNED) {
    const m = rest.match(pattern);
    if (m) problems.push(`unauthorized term "${m[0]}"`);
  }
  for (const m of rest.matchAll(URL)) problems.push(`link not allowed in draft: ${m[0]}`);
  for (const m of rest.matchAll(EMAIL)) problems.push(`unknown email address ${m[0]}`);
  for (const m of rest.matchAll(DOMAIN)) problems.push(`unknown web address ${m[0]}`);
  if (/\bdot\s+\p{L}{2,}\b/iu.test(rest)) problems.push('spelled-out address ("dot")');

  const words = rest.match(NUMBER_WORDS);
  if (words) for (const w of new Set(words.map((x) => x.toLowerCase()))) problems.push(`number word not in the record: ${w}`);

  const stray = rest.match(/[$€£¥]?\p{Nd}[\p{Nd},.:/-]*%?/gu);
  if (stray) for (const s of new Set(stray)) problems.push(`number not in the record: ${s}`);

  return { ok: problems.length === 0, problems };
}
