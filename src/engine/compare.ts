import type {
  MonthlyBalanceComparison,
  ScenarioComparison,
  ScenarioComparisonRow,
  SimulationInput,
  SimulationResult,
} from "../types.js";
import { BASE_SCENARIO_NAME } from "../types.js";
import { simulateRunway } from "./simulate.js";

function postSalaryMap(result: SimulationResult): Map<string, number | null> {
  return new Map(
    result.metrics.monthlyPostSalary.map((row) => [row.month, row.postSalaryNetOfVatMinor]),
  );
}

export function compareScenarios(
  input: SimulationInput,
  scenarioNames: string[],
): ScenarioComparison {
  if (scenarioNames.length === 0) {
    throw new Error("compareScenarios requires at least one scenario name");
  }

  const baseName = input.scenarios.find((scenario) => scenario.isBase)?.name ?? BASE_SCENARIO_NAME;
  const names = scenarioNames.includes(baseName)
    ? scenarioNames
    : [baseName, ...scenarioNames];

  const unique = [...new Set(names)];
  const results: Record<string, SimulationResult> = {};
  for (const name of unique) {
    const options = {
      startDate: input.options.startDate,
      months: input.options.months,
      scenarioName: name,
      ...(input.options.includeConfidence
        ? { includeConfidence: input.options.includeConfidence }
        : {}),
    };
    results[name] = simulateRunway({ ...input, options });
  }

  const base = results[baseName] ?? results[unique[0]!]!;
  const rows: ScenarioComparisonRow[] = unique.map((name) => {
    const result = results[name]!;
    return {
      scenarioName: name,
      payableSalaries: result.metrics.payableSalaries,
      runwayDeltaMonths: result.metrics.payableSalaries - base.metrics.payableSalaries,
      troughNetOfVatMinor: result.metrics.troughNetOfVatMinor,
      troughDeltaMinor: result.metrics.troughNetOfVatMinor - base.metrics.troughNetOfVatMinor,
      firstUncoveredSalaryDate: result.metrics.firstUncoveredSalaryDate,
      monthlyNewRevenueNeededMinor: result.metrics.monthlyNewRevenueNeededMinor,
    };
  });

  const months = base.metrics.monthlyPostSalary.map((row) => row.month);
  const maps = Object.fromEntries(unique.map((name) => [name, postSalaryMap(results[name]!)]));
  const monthlyBalances: MonthlyBalanceComparison[] = months.map((month) => {
    const balances: Record<string, number | null> = {};
    for (const name of unique) {
      balances[name] = maps[name]?.get(month) ?? null;
    }
    return { month, balances };
  });

  return {
    baseScenarioName: base.scenarioName,
    months: input.options.months,
    startDate: input.options.startDate,
    rows,
    monthlyBalances,
    results,
  };
}
