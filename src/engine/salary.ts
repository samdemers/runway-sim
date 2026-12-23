import type { IsoDate, SalaryPlan } from "../types.js";
import { addMonths, compareIso, dateOnDay, parseIsoDate } from "./dates.js";

export interface SalaryCashEvent {
  date: IsoDate;
  plan: SalaryPlan;
  kind: "salary_net" | "payroll_tax";
  amountMinor: number;
}

function monthCursor(date: IsoDate): IsoDate {
  const { year, month } = parseIsoDate(date);
  return dateOnDay(year, month, 1);
}

/**
 * Expand salary plans into net payout and payroll-tax remittance events.
 * Tax remittance can fall inside the window even when the related salary was
 * paid before the simulation start, as long as the salary date is on or after
 * the plan start and on or before the plan end.
 */
export function expandSalaryPlans(
  plans: SalaryPlan[],
  windowStart: IsoDate,
  windowEnd: IsoDate,
): SalaryCashEvent[] {
  const events: SalaryCashEvent[] = [];

  for (const plan of plans) {
    if (plan.salaryPayDay < 1 || plan.salaryPayDay > 31) {
      throw new Error(`Salary plan ${plan.id} has invalid salaryPayDay`);
    }
    if (plan.taxRemittanceDay < 1 || plan.taxRemittanceDay > 31) {
      throw new Error(`Salary plan ${plan.id} has invalid taxRemittanceDay`);
    }
    if (plan.taxRemittanceMonthOffset < 0 || !Number.isInteger(plan.taxRemittanceMonthOffset)) {
      throw new Error(`Salary plan ${plan.id} has invalid taxRemittanceMonthOffset`);
    }

    let cursor = monthCursor(plan.startDate);
    const lastMonth = monthCursor(windowEnd);
    // Look back far enough for delayed tax remittances of pre-window salaries.
    const lookbackMonths = plan.taxRemittanceMonthOffset + 1;
    cursor = addMonths(cursor, 0);
    const earliest = addMonths(monthCursor(windowStart), -lookbackMonths);
    if (compareIso(cursor, earliest) < 0) {
      cursor = earliest;
    }

    while (compareIso(cursor, lastMonth) <= 0) {
      const { year, month } = parseIsoDate(cursor);
      const payDate = dateOnDay(year, month, plan.salaryPayDay);
      const inPlan =
        compareIso(payDate, plan.startDate) >= 0 &&
        (plan.endDate === null || compareIso(payDate, plan.endDate) <= 0);

      if (inPlan) {
        if (compareIso(payDate, windowStart) >= 0 && compareIso(payDate, windowEnd) <= 0) {
          events.push({
            date: payDate,
            plan,
            kind: "salary_net",
            amountMinor: plan.netPayoutMinor,
          });
        }

        const taxMonth = addMonths(dateOnDay(year, month, 1), plan.taxRemittanceMonthOffset);
        const taxParts = parseIsoDate(taxMonth);
        const taxDate = dateOnDay(taxParts.year, taxParts.month, plan.taxRemittanceDay);
        if (compareIso(taxDate, windowStart) >= 0 && compareIso(taxDate, windowEnd) <= 0) {
          events.push({
            date: taxDate,
            plan,
            kind: "payroll_tax",
            amountMinor: plan.payrollTaxMinor,
          });
        }
      }

      cursor = addMonths(cursor, 1);
    }
  }

  events.sort((a, b) => compareIso(a.date, b.date) || a.kind.localeCompare(b.kind));
  return events;
}
