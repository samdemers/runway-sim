import type {
  CashItem,
  ConfidenceTier,
  SalaryPlan,
  Scenario,
  WorkspaceState,
} from "../types.js";
import { BASE_SCENARIO_NAME, DEFAULT_CONFIDENCE } from "../types.js";

export class ScenarioError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScenarioError";
  }
}

export function findScenario(scenarios: Scenario[], name: string): Scenario {
  const match = scenarios.find((scenario) => scenario.name === name);
  if (!match) {
    throw new ScenarioError(`Unknown scenario: ${name}`);
  }
  return match;
}

export function baseScenario(scenarios: Scenario[]): Scenario {
  const marked = scenarios.find((scenario) => scenario.isBase);
  if (marked) return marked;
  const named = scenarios.find((scenario) => scenario.name === BASE_SCENARIO_NAME);
  if (named) return named;
  throw new ScenarioError("Workspace is missing a Base scenario");
}

function isBaseOwned(scenarioId: string | null, baseId: string): boolean {
  return scenarioId === null || scenarioId === baseId;
}

export interface ResolvedPlan {
  cashItems: CashItem[];
  salaryPlans: SalaryPlan[];
}

/**
 * Resolve Base items plus overlay add/override/disable operations.
 * Overlay scenarios never mutate Base records; they only change the resolved set.
 */
export function resolveScenario(
  state: WorkspaceState,
  scenarioName: string,
  includeConfidence: ConfidenceTier[] = DEFAULT_CONFIDENCE,
): ResolvedPlan {
  const base = baseScenario(state.scenarios);
  const scenario = findScenario(state.scenarios, scenarioName);
  const confidence = new Set(includeConfidence);

  const baseItems = state.cashItems.filter(
    (item) => item.enabled && isBaseOwned(item.scenarioId, base.id) && item.overlayMode === "base",
  );
  const basePlans = state.salaryPlans.filter(
    (plan) => plan.enabled && isBaseOwned(plan.scenarioId, base.id) && plan.overlayMode === "base",
  );

  let cashItems = [...baseItems];
  let salaryPlans = [...basePlans];

  if (!scenario.isBase) {
    const overlays = state.cashItems.filter((item) => item.scenarioId === scenario.id);
    for (const overlay of overlays) {
      if (overlay.overlayMode === "disable") {
        if (!overlay.targetItemId) {
          throw new ScenarioError(`Disable overlay ${overlay.id} is missing targetItemId`);
        }
        cashItems = cashItems.filter((item) => item.id !== overlay.targetItemId);
        continue;
      }
      if (overlay.overlayMode === "override") {
        if (!overlay.targetItemId) {
          throw new ScenarioError(`Override overlay ${overlay.id} is missing targetItemId`);
        }
        cashItems = cashItems.filter((item) => item.id !== overlay.targetItemId);
        if (overlay.enabled) {
          cashItems.push(overlay);
        }
        continue;
      }
      if (overlay.overlayMode === "add" && overlay.enabled) {
        cashItems.push(overlay);
      }
    }

    const planOverlays = state.salaryPlans.filter((plan) => plan.scenarioId === scenario.id);
    for (const overlay of planOverlays) {
      if (overlay.overlayMode === "disable") {
        if (!overlay.targetPlanId) {
          throw new ScenarioError(`Disable salary overlay ${overlay.id} is missing targetPlanId`);
        }
        salaryPlans = salaryPlans.filter((plan) => plan.id !== overlay.targetPlanId);
        continue;
      }
      if (overlay.overlayMode === "override") {
        if (!overlay.targetPlanId) {
          throw new ScenarioError(`Override salary overlay ${overlay.id} is missing targetPlanId`);
        }
        salaryPlans = salaryPlans.filter((plan) => plan.id !== overlay.targetPlanId);
        if (overlay.enabled) {
          salaryPlans.push(overlay);
        }
        continue;
      }
      if (overlay.overlayMode === "add" && overlay.enabled) {
        salaryPlans.push(overlay);
      }
    }
  }

  return {
    cashItems: cashItems.filter((item) => confidence.has(item.confidence)),
    salaryPlans,
  };
}
