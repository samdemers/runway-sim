import type { IsoDate, VatCadence, VatSettings, VatSettlement } from "../types.js";
import { addDays, compareIso, endOfMonth, formatIsoDate, parseIsoDate } from "./dates.js";

export interface VatAccrual {
  date: IsoDate;
  deltaMinor: number;
}

export function periodEndFor(date: IsoDate, cadence: VatCadence): IsoDate {
  const { year, month } = parseIsoDate(date);
  if (cadence === "monthly") {
    return endOfMonth(date);
  }
  if (cadence === "quarterly") {
    const quarterEndMonth = Math.ceil(month / 3) * 3;
    return endOfMonth(formatIsoDate(year, quarterEndMonth, 1));
  }
  return formatIsoDate(year, 12, 31);
}

export function nextPeriodEnd(periodEnd: IsoDate, cadence: VatCadence): IsoDate {
  if (cadence === "monthly") {
    const { year, month } = parseIsoDate(periodEnd);
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    return endOfMonth(formatIsoDate(nextYear, nextMonth, 1));
  }
  if (cadence === "quarterly") {
    const { year, month } = parseIsoDate(periodEnd);
    const nextMonth = month + 3;
    if (nextMonth > 12) {
      return endOfMonth(formatIsoDate(year + 1, nextMonth - 12, 1));
    }
    return endOfMonth(formatIsoDate(year, nextMonth, 1));
  }
  const { year } = parseIsoDate(periodEnd);
  return formatIsoDate(year + 1, 12, 31);
}

export function previousPeriodEnd(date: IsoDate, cadence: VatCadence): IsoDate {
  const current = periodEndFor(date, cadence);
  if (compareIso(current, date) < 0) {
    return current;
  }
  // date is itself a period end; previous period ended before this date
  if (cadence === "monthly") {
    const { year, month } = parseIsoDate(date);
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    return endOfMonth(formatIsoDate(prevYear, prevMonth, 1));
  }
  if (cadence === "quarterly") {
    const { year, month } = parseIsoDate(date);
    const prevMonth = month - 3;
    if (prevMonth < 1) {
      return endOfMonth(formatIsoDate(year - 1, prevMonth + 12, 1));
    }
    return endOfMonth(formatIsoDate(year, prevMonth, 1));
  }
  const { year } = parseIsoDate(date);
  return formatIsoDate(year - 1, 12, 31);
}

/**
 * Settlement dates that fall inside `[windowStart, windowEnd]`, including a
 * settlement whose period ended before the window (opening liability).
 */
export function settlementSchedule(
  settings: VatSettings,
  windowStart: IsoDate,
  windowEnd: IsoDate,
): Array<{ periodEnd: IsoDate; settlementDate: IsoDate }> {
  const lag = settings.settlementLagDays;
  if (lag < 0 || !Number.isInteger(lag)) {
    throw new Error("settlementLagDays must be a non-negative integer");
  }

  const schedule: Array<{ periodEnd: IsoDate; settlementDate: IsoDate }> = [];
  let periodEnd = previousPeriodEnd(windowStart, settings.settlementCadence);
  // Include the period that contains windowStart as well.
  const startPeriodEnd = periodEndFor(windowStart, settings.settlementCadence);
  if (compareIso(periodEnd, startPeriodEnd) > 0) {
    periodEnd = previousPeriodEnd(startPeriodEnd, settings.settlementCadence);
  }

  for (let i = 0; i < 240; i += 1) {
    const settlementDate = addDays(periodEnd, lag);
    if (compareIso(settlementDate, windowEnd) > 0 && compareIso(periodEnd, windowEnd) > 0) {
      break;
    }
    if (compareIso(settlementDate, windowStart) >= 0 && compareIso(settlementDate, windowEnd) <= 0) {
      schedule.push({ periodEnd, settlementDate });
    }
    periodEnd = nextPeriodEnd(periodEnd, settings.settlementCadence);
  }
  return schedule;
}

export interface VatLedgerResult {
  settlements: VatSettlement[];
  liabilityByDate: Map<IsoDate, number>;
}

/**
 * Compute VAT settlements and end-of-day liability.
 * Accruals are applied on their cash date. A settlement on date S for period
 * ending E pays/refunds opening liability plus accruals dated on or before E,
 * minus amounts already settled. Accruals after E remain outstanding.
 */
export function computeVatLedger(
  settings: VatSettings,
  accruals: VatAccrual[],
  windowStart: IsoDate,
  windowEnd: IsoDate,
  eachDay: IsoDate[],
): VatLedgerResult {
  const sorted = [...accruals].sort((a, b) => compareIso(a.date, b.date));
  const schedule = settlementSchedule(settings, windowStart, windowEnd);
  const settlements: VatSettlement[] = [];
  const liabilityByDate = new Map<IsoDate, number>();

  let accrued = 0;
  let settledNet = 0;
  let accrualIndex = 0;
  let settlementIndex = 0;

  const accruedThrough = (periodEnd: IsoDate): number => {
    let sum = 0;
    for (const accrual of sorted) {
      if (compareIso(accrual.date, periodEnd) <= 0) {
        sum += accrual.deltaMinor;
      }
    }
    return sum;
  };

  for (const date of eachDay) {
    while (accrualIndex < sorted.length && sorted[accrualIndex]?.date === date) {
      accrued += sorted[accrualIndex]!.deltaMinor;
      accrualIndex += 1;
    }

    while (
      settlementIndex < schedule.length &&
      schedule[settlementIndex]?.settlementDate === date
    ) {
      const step = schedule[settlementIndex]!;
      const due = settings.openingVatLiabilityMinor + accruedThrough(step.periodEnd) - settledNet;
      if (due !== 0) {
        settlements.push({
          date,
          periodEnd: step.periodEnd,
          amountMinor: due,
        });
        settledNet += due;
      }
      settlementIndex += 1;
    }

    const liability = settings.openingVatLiabilityMinor + accrued - settledNet;
    liabilityByDate.set(date, liability);
  }

  return { settlements, liabilityByDate };
}
