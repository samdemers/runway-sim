import type { CurrencyCode, FxRate, IsoDate } from "../types.js";
import { compareIso } from "./dates.js";
import { minorDigits, minorFactor } from "./money.js";

export class FxConversionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FxConversionError";
  }
}

function normalize(code: CurrencyCode): CurrencyCode {
  return code.trim().toUpperCase();
}

function latestRate(
  rates: FxRate[],
  base: CurrencyCode,
  quote: CurrencyCode,
  date: IsoDate,
): FxRate | undefined {
  let best: FxRate | undefined;
  for (const rate of rates) {
    if (normalize(rate.baseCurrency) !== base || normalize(rate.quoteCurrency) !== quote) {
      continue;
    }
    if (compareIso(rate.effectiveDate, date) > 0) {
      continue;
    }
    if (!best || compareIso(rate.effectiveDate, best.effectiveDate) > 0) {
      best = rate;
    } else if (rate.effectiveDate === best.effectiveDate && rate.id > best.id) {
      best = rate;
    }
  }
  return best;
}

/**
 * Convert an integer minor-unit amount from `from` to `to` using the latest
 * user-managed FX rate effective on or before `date`. Direct and inverse pairs
 * are supported. Same-currency conversion is identity.
 */
export function convertMinor(
  amountMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
  date: IsoDate,
  rates: FxRate[],
): number {
  const source = normalize(from);
  const target = normalize(to);
  if (source === target) {
    return amountMinor;
  }

  const direct = latestRate(rates, source, target, date);
  const inverse = latestRate(rates, target, source, date);

  let majorTarget: number;
  const majorSource = amountMinor / minorFactor(source);

  if (direct) {
    if (!(direct.rate > 0)) {
      throw new FxConversionError(`FX rate ${direct.id} must be positive`);
    }
    majorTarget = majorSource * direct.rate;
  } else if (inverse) {
    if (!(inverse.rate > 0)) {
      throw new FxConversionError(`FX rate ${inverse.id} must be positive`);
    }
    majorTarget = majorSource / inverse.rate;
  } else {
    throw new FxConversionError(
      `No FX rate for ${source}/${target} effective on or before ${date}`,
    );
  }

  const digits = minorDigits(target);
  const factor = 10 ** digits;
  return Math.round(majorTarget * factor);
}
