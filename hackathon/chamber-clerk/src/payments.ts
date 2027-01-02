import type { Invoice } from "./types.ts";

/**
 * Simulated payment link in the shape of the WAO Telcoin (Adiri testnet) stub.
 * The .invalid domain can never resolve, so no real money can move from this demo.
 * Swap this function for the real testnet stub once it is wired in; the agent
 * attaches the link only after the owner approves the reminder.
 */
export function simulatedPaymentLink(invoice: Invoice): string {
  const amount = (invoice.amountCents / 100).toFixed(2);
  const params = new URLSearchParams({ amount, currency: invoice.currency, simulated: "1" });
  return `https://pay.invalid/telcoin-adiri-testnet/${encodeURIComponent(invoice.id)}?${params.toString()}`;
}
