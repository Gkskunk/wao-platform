// FX quotes. The default rate source is a fixed table of simulated reference rates, so the
// stub never depends on network access and nobody can mistake a quote for a live price.
// A different RateSource (for example a public rate API reached from Greg's Mac) can be passed
// to createFx() later; it must keep the same shape and set `live` honestly.

import { randomUUID } from 'node:crypto';
import { DIGITAL_CASH, QUOTE_TTL_MS } from './config.mjs';
import { applyRate, fromMinor, rescale, toMinor } from './amounts.mjs';

export const RATE_SCALE = 8;
const SCALE = 10n ** BigInt(RATE_SCALE);

export const CURRENCIES = Object.freeze({
  USD: { decimals: 2 }, EUR: { decimals: 2 }, GBP: { decimals: 2 }, CAD: { decimals: 2 },
  MXN: { decimals: 2 }, PHP: { decimals: 2 }, KES: { decimals: 2 }, NGN: { decimals: 2 }, BRL: { decimals: 2 },
  [DIGITAL_CASH.symbol]: { decimals: DIGITAL_CASH.decimals },
});

// Units of each currency per 1 USD. Illustrative values only, frozen for repeatable tests.
const SIMULATED_PER_USD = Object.freeze({
  USD: '1', EUR: '0.92', GBP: '0.79', CAD: '1.37', MXN: '17.10', PHP: '56.50', KES: '129.00', NGN: '1550.00', BRL: '5.00',
  [DIGITAL_CASH.symbol]: '1', // mock Digital Cash is pegged 1:1 to USD in simulation
});

export const simulatedRateSource = Object.freeze({
  name: 'simulated-reference-table-v1',
  live: false,
  perUsdScaled(code) {
    const value = SIMULATED_PER_USD[code];
    return value === undefined ? null : toMinor(value, RATE_SCALE);
  },
});

export const QUOTE_LABEL = 'Simulated reference rate for testnet prototyping. This is a quote, not a live market price, and it moves no money.';

export class FxError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function currency(code) {
  if (typeof code !== 'string') throw new FxError('unsupported_currency', 'Currency must be a code such as "USD".');
  const normalized = code.trim() === DIGITAL_CASH.symbol ? DIGITAL_CASH.symbol : code.trim().toUpperCase();
  if (!CURRENCIES[normalized]) throw new FxError('unsupported_currency', `Currency ${code} is not supported. Supported: ${Object.keys(CURRENCIES).join(', ')}.`);
  return normalized;
}

export function createFx({ source = simulatedRateSource, spreadBps = 50, ttlMs = QUOTE_TTL_MS } = {}) {
  if (!Number.isInteger(spreadBps) || spreadBps < 0 || spreadBps > 1000) throw new FxError('invalid_spread', 'spreadBps must be an integer from 0 to 1000.');
  return {
    source,
    normalize: currency,
    // Creates a quote record. The caller stores it so propose_transfer can lock the rate.
    quote({ from, to, amount }, now = Date.now()) {
      const f = currency(from);
      const t = currency(to);
      const fromPerUsd = source.perUsdScaled(f);
      const toPerUsd = source.perUsdScaled(t);
      if (!fromPerUsd || !toPerUsd) throw new FxError('rate_unavailable', `No rate for ${f}/${t}.`);
      const mid = (toPerUsd * SCALE + fromPerUsd / 2n) / fromPerUsd; // units of `to` per 1 `from`
      const sameValue = f === t || fromPerUsd === toPerUsd;
      const spread = sameValue ? 0 : spreadBps; // no spread on a 1:1 peg such as USD -> teUSD
      const rate = mid * BigInt(10_000 - spread) / 10_000n;
      const record = {
        quoteId: `q_${randomUUID()}`,
        kind: 'quote',
        label: QUOTE_LABEL,
        live: Boolean(source.live),
        source: source.name,
        from: f,
        to: t,
        midRate: fromMinor(mid, RATE_SCALE),
        rate: fromMinor(rate, RATE_SCALE),
        rateScaled: rate.toString(),
        spreadBps: spread,
        asOf: new Date(now).toISOString(),
        expiresAt: new Date(now + ttlMs).toISOString(),
      };
      if (amount !== undefined && amount !== null && amount !== '') {
        const fromMinorUnits = toMinor(amount, CURRENCIES[f].decimals);
        const inTo = applyRate(rescale(fromMinorUnits, CURRENCIES[f].decimals, CURRENCIES[t].decimals + RATE_SCALE), rate, RATE_SCALE);
        const converted = rescale(inTo, CURRENCIES[t].decimals + RATE_SCALE, CURRENCIES[t].decimals);
        record.amount = fromMinor(fromMinorUnits, CURRENCIES[f].decimals);
        record.convertedAmount = fromMinor(converted, CURRENCIES[t].decimals);
      }
      return record;
    },
    // Converts an amount in `from` to Digital Cash minor units at a stored quote's rate.
    convertWithQuote(quoteRecord, amountMinor) {
      const fd = CURRENCIES[quoteRecord.from].decimals;
      const td = CURRENCIES[quoteRecord.to].decimals;
      const scaled = applyRate(rescale(amountMinor, fd, td + RATE_SCALE), BigInt(quoteRecord.rateScaled), RATE_SCALE);
      return rescale(scaled, td + RATE_SCALE, td);
    },
  };
}
