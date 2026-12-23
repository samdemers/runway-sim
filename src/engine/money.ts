import type { CurrencyCode } from "../types.js";

const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND"]);

export function minorDigits(currency: CurrencyCode): number {
  return ZERO_DECIMAL.has(currency.toUpperCase()) ? 0 : 2;
}

export function minorFactor(currency: CurrencyCode): number {
  return 10 ** minorDigits(currency);
}

export function toMinor(amountMajor: number, currency: CurrencyCode): number {
  return Math.round(amountMajor * minorFactor(currency));
}

export function toMajor(amountMinor: number, currency: CurrencyCode): number {
  return amountMinor / minorFactor(currency);
}

export function formatMinor(amountMinor: number, currency: CurrencyCode): string {
  const digits = minorDigits(currency);
  const sign = amountMinor < 0 ? "-" : "";
  const abs = Math.abs(amountMinor);
  const major = (abs / minorFactor(currency)).toFixed(digits);
  return `${sign}${major} ${currency.toUpperCase()}`;
}

export function assertIntegerMinor(value: number, label: string): void {
  if (!Number.isInteger(value)) {
    throw new Error(`${label} must be an integer minor-unit amount, got ${value}`);
  }
}
