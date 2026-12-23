import type { WorkspaceState } from "../types.js";
import { BASE_SCENARIO_NAME } from "../types.js";

export const EXPORT_FORMAT = "runway-sim-state";
export const EXPORT_VERSION = 1;

export interface StateExport {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  exportedAt: string;
  state: WorkspaceState;
}

export function exportState(state: WorkspaceState, exportedAt = new Date().toISOString()): StateExport {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt,
    state,
  };
}

export function parseStateExport(raw: unknown): WorkspaceState {
  if (!raw || typeof raw !== "object") {
    throw new Error("Import payload must be a JSON object");
  }
  const payload = raw as Partial<StateExport> & Partial<WorkspaceState>;
  const state = payload.format === EXPORT_FORMAT ? payload.state : (payload as WorkspaceState);
  if (!state || typeof state !== "object") {
    throw new Error("Import payload is missing state");
  }
  if (!Array.isArray(state.accounts) || !Array.isArray(state.fxRates) || !Array.isArray(state.cashItems)) {
    throw new Error("Import payload is missing required collections");
  }
  if (!Array.isArray(state.salaryPlans) || !Array.isArray(state.scenarios) || !state.vatSettings) {
    throw new Error("Import payload is missing salary plans, scenarios, or VAT settings");
  }
  if (!state.scenarios.some((scenario) => scenario.isBase || scenario.name === BASE_SCENARIO_NAME)) {
    throw new Error("Import payload must include a Base scenario");
  }
  return {
    accounts: state.accounts,
    fxRates: state.fxRates,
    cashItems: state.cashItems,
    salaryPlans: state.salaryPlans,
    vatSettings: state.vatSettings,
    scenarios: state.scenarios,
  };
}

export function serializeState(state: WorkspaceState): string {
  return `${JSON.stringify(exportState(state), null, 2)}\n`;
}
