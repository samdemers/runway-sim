import type { CashItem, IsoDate, RecurrenceRule } from "../types.js";
import { addDays, addMonths, compareIso } from "./dates.js";

export interface Occurrence {
  accrualDate: IsoDate;
  cashDate: IsoDate;
}

function step(rule: RecurrenceRule, start: IsoDate, index: number): IsoDate {
  switch (rule) {
    case "once":
      return start;
    case "weekly":
      return addDays(start, index * 7);
    case "monthly":
      return addMonths(start, index);
    case "quarterly":
      return addMonths(start, index * 3);
    case "annual":
      return addMonths(start, index * 12);
  }
}

/**
 * Expand a cash item into cash-dated occurrences whose cash date falls inside
 * `[windowStart, windowEnd]`. Accrual may precede the window when payment lag
 * pushes cash into the horizon. Accrual after `item.endDate` is excluded.
 */
export function expandCashItem(
  item: CashItem,
  windowStart: IsoDate,
  windowEnd: IsoDate,
): Occurrence[] {
  if (item.paymentLagDays < 0 || !Number.isInteger(item.paymentLagDays)) {
    throw new Error(`Cash item ${item.id} has invalid paymentLagDays`);
  }

  const occurrences: Occurrence[] = [];
  const lastAccrual = item.endDate ?? windowEnd;
  const maxIndex = item.recurrence === "once" ? 0 : 10_000;

  for (let index = 0; index <= maxIndex; index += 1) {
    const accrualDate = step(item.recurrence, item.startDate, index);
    if (compareIso(accrualDate, lastAccrual) > 0) {
      break;
    }
    if (compareIso(accrualDate, item.startDate) < 0) {
      continue;
    }
    const cashDate = addDays(accrualDate, item.paymentLagDays);
    if (compareIso(cashDate, windowEnd) > 0 && compareIso(accrualDate, windowEnd) > 0) {
      break;
    }
    if (compareIso(cashDate, windowStart) >= 0 && compareIso(cashDate, windowEnd) <= 0) {
      occurrences.push({ accrualDate, cashDate });
    }
    if (item.recurrence === "once") {
      break;
    }
  }

  return occurrences;
}
