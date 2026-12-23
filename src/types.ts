/** ISO-8601 calendar date, `YYYY-MM-DD`. */
export type IsoDate = string;

/** ISO-4217 currency code, uppercase. */
export type CurrencyCode = string;

export type ConfidenceTier = "confirmed" | "likely" | "upside";
export type RecurrenceRule = "once" | "weekly" | "monthly" | "quarterly" | "annual";
export type CashItemKind = "income" | "expense" | "tax";
export type OverlayMode = "base" | "add" | "override" | "disable";
export type VatCadence = "monthly" | "quarterly" | "annual";
export type LedgerKind =
  | "opening"
  | "income"
  | "expense"
  | "tax"
  | "salary_net"
  | "payroll_tax"
  | "vat_settlement";

export interface Account {
  id: string;
  name: string;
  currency: CurrencyCode;
  /** Verified cash balance in minor units (cents for 2-decimal currencies). */
  verifiedBalanceMinor: number;
  snapshotDate: IsoDate;
}

export interface FxRate {
  id: string;
  baseCurrency: CurrencyCode;
  quoteCurrency: CurrencyCode;
  /** Units of quote currency per 1 unit of base currency. */
  rate: number;
  effectiveDate: IsoDate;
}

export interface CashItem {
  id: string;
  name: string;
  kind: CashItemKind;
  currency: CurrencyCode;
  /** Net amount excluding VAT, always stored as a non-negative integer of minor units. */
  amountNetMinor: number;
  /** VAT rate as a decimal fraction, e.g. 0.2 for 20%. */
  vatRate: number;
  recurrence: RecurrenceRule;
  startDate: IsoDate;
  endDate: IsoDate | null;
  paymentLagDays: number;
  confidence: ConfidenceTier;
  scenarioId: string | null;
  overlayMode: OverlayMode;
  targetItemId: string | null;
  enabled: boolean;
}

export interface SalaryPlan {
  id: string;
  name: string;
  currency: CurrencyCode;
  grossSalaryMinor: number;
  netPayoutMinor: number;
  payrollTaxMinor: number;
  salaryPayDay: number;
  taxRemittanceDay: number;
  /** 0 = same month as salary, 1 = following month, etc. */
  taxRemittanceMonthOffset: number;
  startDate: IsoDate;
  endDate: IsoDate | null;
  scenarioId: string | null;
  overlayMode: OverlayMode;
  targetPlanId: string | null;
  enabled: boolean;
}

export interface VatSettings {
  reportingCurrency: CurrencyCode;
  settlementCadence: VatCadence;
  settlementLagDays: number;
  /** Positive = VAT owed to the authority; negative = reclaimable credit. */
  openingVatLiabilityMinor: number;
}

export interface Scenario {
  id: string;
  name: string;
  description: string;
  isBase: boolean;
}

export interface WorkspaceState {
  accounts: Account[];
  fxRates: FxRate[];
  cashItems: CashItem[];
  salaryPlans: SalaryPlan[];
  vatSettings: VatSettings;
  scenarios: Scenario[];
}

export interface SimulationOptions {
  startDate: IsoDate;
  months: number;
  scenarioName?: string;
  includeConfidence?: ConfidenceTier[];
}

export interface SimulationInput extends WorkspaceState {
  options: SimulationOptions;
}

export interface LedgerEntry {
  date: IsoDate;
  kind: LedgerKind;
  sourceId: string;
  sourceName: string;
  currency: CurrencyCode;
  amountOriginalMinor: number;
  /** Signed reporting-currency cash impact: positive inflow, negative outflow. */
  amountReportingMinor: number;
  /**
   * Signed VAT liability delta in reporting currency:
   * positive = output VAT collected, negative = input VAT paid.
   */
  vatLiabilityDeltaMinor: number;
  grossCashMinor: number;
  vatLiabilityMinor: number;
  netOfVatCashMinor: number;
}

export interface DailyBalance {
  date: IsoDate;
  grossCashMinor: number;
  vatLiabilityMinor: number;
  netOfVatCashMinor: number;
}

export interface VatSettlement {
  date: IsoDate;
  periodEnd: IsoDate;
  amountMinor: number;
}

export interface MonthlySalaryBalance {
  month: string;
  salaryPayDate: IsoDate | null;
  postSalaryNetOfVatMinor: number | null;
  covered: boolean | null;
}

export interface RunwayMetrics {
  payableSalaries: number;
  firstUncoveredSalaryDate: IsoDate | null;
  troughNetOfVatMinor: number;
  troughGrossMinor: number;
  troughDate: IsoDate;
  openingGrossCashMinor: number;
  openingNetOfVatCashMinor: number;
  endingGrossCashMinor: number;
  endingNetOfVatCashMinor: number;
  monthlyPostSalary: MonthlySalaryBalance[];
  monthlyNewRevenueNeededMinor: number;
  horizonEndDate: IsoDate;
}

export interface SimulationResult {
  scenarioName: string;
  reportingCurrency: CurrencyCode;
  startDate: IsoDate;
  endDate: IsoDate;
  entries: LedgerEntry[];
  daily: DailyBalance[];
  vatSettlements: VatSettlement[];
  metrics: RunwayMetrics;
}

export interface MonthlyBalanceComparison {
  month: string;
  balances: Record<string, number | null>;
}

export interface ScenarioComparisonRow {
  scenarioName: string;
  payableSalaries: number;
  runwayDeltaMonths: number;
  troughNetOfVatMinor: number;
  troughDeltaMinor: number;
  firstUncoveredSalaryDate: IsoDate | null;
  monthlyNewRevenueNeededMinor: number;
}

export interface ScenarioComparison {
  baseScenarioName: string;
  months: number;
  startDate: IsoDate;
  rows: ScenarioComparisonRow[];
  monthlyBalances: MonthlyBalanceComparison[];
  results: Record<string, SimulationResult>;
}

export const DEFAULT_CONFIDENCE: ConfidenceTier[] = ["confirmed", "likely"];

export const BASE_SCENARIO_NAME = "Base";
