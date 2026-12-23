import type { SimulationInput, WorkspaceState } from "../src/types.js";
import { BASE_SCENARIO_NAME } from "../src/types.js";

export function baseState(overrides: Partial<WorkspaceState> = {}): WorkspaceState {
  const state: WorkspaceState = {
    accounts: [
      {
        id: "a1",
        name: "Operating",
        currency: "EUR",
        verifiedBalanceMinor: 1_000_000,
        snapshotDate: "2027-01-01",
      },
    ],
    fxRates: [],
    cashItems: [],
    salaryPlans: [
      {
        id: "s1",
        name: "Founder",
        currency: "EUR",
        grossSalaryMinor: 400_000,
        netPayoutMinor: 300_000,
        payrollTaxMinor: 100_000,
        salaryPayDay: 28,
        taxRemittanceDay: 15,
        taxRemittanceMonthOffset: 1,
        startDate: "2027-01-01",
        endDate: null,
        scenarioId: "base",
        overlayMode: "base",
        targetPlanId: null,
        enabled: true,
      },
    ],
    vatSettings: {
      reportingCurrency: "EUR",
      settlementCadence: "quarterly",
      settlementLagDays: 30,
      openingVatLiabilityMinor: 0,
    },
    scenarios: [
      { id: "base", name: BASE_SCENARIO_NAME, description: "", isBase: true },
      { id: "overlay", name: "Overlay", description: "", isBase: false },
    ],
  };
  return { ...state, ...overrides };
}

export function inputFrom(state: WorkspaceState, months = 3, scenarioName = BASE_SCENARIO_NAME): SimulationInput {
  return {
    ...state,
    options: {
      startDate: "2027-01-01",
      months,
      scenarioName,
      includeConfidence: ["confirmed", "likely", "upside"],
    },
  };
}
