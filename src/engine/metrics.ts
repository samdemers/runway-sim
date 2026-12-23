import type {
  DailyBalance,
  IsoDate,
  MonthlySalaryBalance,
  RunwayMetrics,
  SalaryPlan,
} from "../types.js";
import { compareIso, monthKey, monthsBetweenInclusive } from "./dates.js";
import { expandSalaryPlans } from "./salary.js";

function dailyMap(daily: DailyBalance[]): Map<IsoDate, DailyBalance> {
  return new Map(daily.map((row) => [row.date, row]));
}

export function computeRunwayMetrics(
  daily: DailyBalance[],
  salaryPlans: SalaryPlan[],
  startDate: IsoDate,
  endDate: IsoDate,
  openingGrossCashMinor: number,
  openingVatLiabilityMinor: number,
): RunwayMetrics {
  if (daily.length === 0) {
    throw new Error("Cannot compute runway metrics on an empty daily series");
  }

  const byDate = dailyMap(daily);
  let trough = daily[0]!;
  for (const row of daily) {
    if (row.netOfVatCashMinor < trough.netOfVatCashMinor) {
      trough = row;
    }
  }

  const salaryEvents = expandSalaryPlans(salaryPlans, startDate, endDate).filter(
    (event) => event.kind === "salary_net",
  );
  const payDates = [...new Set(salaryEvents.map((event) => event.date))].sort(compareIso);

  let payableSalaries = 0;
  let firstUncoveredSalaryDate: IsoDate | null = null;
  for (const payDate of payDates) {
    const row = byDate.get(payDate);
    if (!row) continue;
    if (row.netOfVatCashMinor >= 0 && firstUncoveredSalaryDate === null) {
      payableSalaries += 1;
    } else if (firstUncoveredSalaryDate === null) {
      firstUncoveredSalaryDate = payDate;
    }
  }

  const months = monthsBetweenInclusive(startDate, endDate);
  const monthlyPostSalary: MonthlySalaryBalance[] = months.map((month) => {
    const datesInMonth = payDates.filter((date) => monthKey(date) === month);
    if (datesInMonth.length === 0) {
      return {
        month,
        salaryPayDate: null,
        postSalaryNetOfVatMinor: null,
        covered: null,
      };
    }
    const salaryPayDate = datesInMonth[datesInMonth.length - 1]!;
    const row = byDate.get(salaryPayDate);
    const post = row ? row.netOfVatCashMinor : null;
    return {
      month,
      salaryPayDate,
      postSalaryNetOfVatMinor: post,
      covered: post === null ? null : post >= 0,
    };
  });

  const last = daily[daily.length - 1]!;
  const openingNet = openingGrossCashMinor - openingVatLiabilityMinor;
  const monthlyNewRevenueNeededMinor = estimateMonthlyRevenueNeeded(
    daily,
    firstUncoveredSalaryDate,
    last.netOfVatCashMinor,
    startDate,
    endDate,
  );

  return {
    payableSalaries,
    firstUncoveredSalaryDate,
    troughNetOfVatMinor: trough.netOfVatCashMinor,
    troughGrossMinor: trough.grossCashMinor,
    troughDate: trough.date,
    openingGrossCashMinor,
    openingNetOfVatCashMinor: openingNet,
    endingGrossCashMinor: last.grossCashMinor,
    endingNetOfVatCashMinor: last.netOfVatCashMinor,
    monthlyPostSalary,
    monthlyNewRevenueNeededMinor,
    horizonEndDate: endDate,
  };
}

function estimateMonthlyRevenueNeeded(
  daily: DailyBalance[],
  firstUncoveredSalaryDate: IsoDate | null,
  endingNet: number,
  startDate: IsoDate,
  endDate: IsoDate,
): number {
  if (firstUncoveredSalaryDate === null) {
    return 0;
  }
  const after = daily.filter((row) => compareIso(row.date, firstUncoveredSalaryDate) >= 0);
  if (after.length === 0) {
    return Math.max(0, -endingNet);
  }
  const first = after[0]!;
  const last = after[after.length - 1]!;
  const daySpan = Math.max(1, after.length - 1);
  const decline = first.netOfVatCashMinor - last.netOfVatCashMinor;
  const monthlyBurn = Math.round((decline / daySpan) * 30);
  const remainingMonths = Math.max(
    1,
    monthsBetweenInclusive(firstUncoveredSalaryDate, endDate).length,
  );
  const horizonRepair = endingNet < 0 ? Math.ceil(-endingNet / remainingMonths) : 0;
  void startDate;
  return Math.max(0, monthlyBurn, horizonRepair);
}
