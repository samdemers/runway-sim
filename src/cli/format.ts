import type { ScenarioComparison, SimulationResult } from "../types.js";
import { formatMinor } from "../engine/money.js";

export function formatSimulation(result: SimulationResult): string {
  const ccy = result.reportingCurrency;
  const m = result.metrics;
  const lines = [
    `Scenario: ${result.scenarioName}`,
    `Horizon: ${result.startDate} → ${result.endDate} (${result.reportingCurrency})`,
    `Payable salaries: ${m.payableSalaries}`,
    `First uncovered salary: ${m.firstUncoveredSalaryDate ?? "none within horizon"}`,
    `Cash trough (net of VAT): ${formatMinor(m.troughNetOfVatMinor, ccy)} on ${m.troughDate}`,
    `Opening net-of-VAT cash: ${formatMinor(m.openingNetOfVatCashMinor, ccy)}`,
    `Ending net-of-VAT cash: ${formatMinor(m.endingNetOfVatCashMinor, ccy)}`,
    `Monthly new revenue needed: ${formatMinor(m.monthlyNewRevenueNeededMinor, ccy)}`,
    "",
    "Month     Pay date    Post-salary net cash    Covered",
  ];
  for (const row of m.monthlyPostSalary) {
    const pay = row.salaryPayDate ?? "—";
    const bal =
      row.postSalaryNetOfVatMinor === null ? "—" : formatMinor(row.postSalaryNetOfVatMinor, ccy);
    const covered = row.covered === null ? "—" : row.covered ? "yes" : "no";
    lines.push(
      `${row.month.padEnd(8)}  ${pay.padEnd(10)}  ${bal.padEnd(22)}  ${covered}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

export function formatComparison(comparison: ScenarioComparison): string {
  const lines = [
    `Base: ${comparison.baseScenarioName}`,
    `Start: ${comparison.startDate}  Months: ${comparison.months}`,
    "",
    "Scenario                 Salaries  Δ months  Trough net-of-VAT     Δ trough",
  ];
  const currency =
    comparison.results[comparison.baseScenarioName]?.reportingCurrency ?? "EUR";
  for (const row of comparison.rows) {
    lines.push(
      `${row.scenarioName.padEnd(24)} ${String(row.payableSalaries).padStart(8)}  ${String(row.runwayDeltaMonths).padStart(8)}  ${formatMinor(row.troughNetOfVatMinor, currency).padEnd(20)}  ${formatMinor(row.troughDeltaMinor, currency)}`,
    );
  }
  lines.push("", "Month     " + comparison.rows.map((row) => row.scenarioName).join("    "));
  for (const month of comparison.monthlyBalances) {
    const cells = comparison.rows.map((row) => {
      const value = month.balances[row.scenarioName];
      return value === null || value === undefined ? "—" : formatMinor(value, currency);
    });
    lines.push(`${month.month.padEnd(8)}  ${cells.join("    ")}`);
  }
  return `${lines.join("\n")}\n`;
}
