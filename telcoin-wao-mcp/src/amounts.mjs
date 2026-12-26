// Exact decimal amounts as BigInt minor units. No floating point touches money,
// even simulated money, so the same math is safe when an EVM backend is plugged in.

export class AmountError extends Error {
  constructor(message) { super(message); this.code = 'invalid_amount'; }
}

const DECIMAL = /^(?:0|[1-9]\d{0,17})(?:\.(\d+))?$/;

// "12.5" with 6 decimals -> 12500000n. Rejects negatives, exponents, extra precision.
export function toMinor(value, decimals) {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string') throw new AmountError('Amount must be a decimal string such as "25.00".');
  const match = DECIMAL.exec(text.trim());
  if (!match) throw new AmountError(`Amount "${text}" is not a plain positive decimal.`);
  const fraction = match[1] ?? '';
  if (fraction.length > decimals) throw new AmountError(`Amount "${text}" has more than ${decimals} decimal places.`);
  const [whole] = text.trim().split('.');
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0');
}

export function fromMinor(minor, decimals) {
  const value = BigInt(minor);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const fraction = (abs % base).toString().padStart(decimals, '0');
  return `${negative ? '-' : ''}${whole}${decimals ? '.' + fraction : ''}`;
}

// Multiply minor units by a rate scaled by 10^rateScale, rounding half up.
export function applyRate(minor, rateScaled, rateScale) {
  const base = 10n ** BigInt(rateScale);
  return (BigInt(minor) * BigInt(rateScaled) + base / 2n) / base;
}

// Rescale minor units between decimal precisions (rounding half up when shrinking).
export function rescale(minor, fromDecimals, toDecimals) {
  const value = BigInt(minor);
  if (toDecimals === fromDecimals) return value;
  if (toDecimals > fromDecimals) return value * 10n ** BigInt(toDecimals - fromDecimals);
  const base = 10n ** BigInt(fromDecimals - toDecimals);
  return (value + base / 2n) / base;
}
