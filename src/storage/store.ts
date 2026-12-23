import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  Account,
  CashItem,
  CashItemKind,
  ConfidenceTier,
  CurrencyCode,
  FxRate,
  IsoDate,
  OverlayMode,
  RecurrenceRule,
  SalaryPlan,
  Scenario,
  SimulationInput,
  SimulationOptions,
  VatCadence,
  VatSettings,
  WorkspaceState,
} from "../types.js";
import { BASE_SCENARIO_NAME, DEFAULT_CONFIDENCE } from "../types.js";
import { isIsoDate } from "../engine/dates.js";
import { currentSchemaVersion, openDatabase, SCHEMA_VERSION } from "./db.js";

function asString(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new Error(`Expected string for ${label}`);
  }
  return value;
}

function asNumber(value: unknown, label: string): number {
  if (typeof value !== "number") {
    throw new Error(`Expected number for ${label}`);
  }
  return value;
}

function asNullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new Error("Expected string or null");
  }
  return value;
}

function boolInt(value: boolean): number {
  return value ? 1 : 0;
}

export class RunwayStore {
  readonly db: DatabaseSync;
  readonly path: string;

  constructor(path: string) {
    this.path = path;
    this.db = openDatabase(path);
    this.ensureDefaults();
  }

  close(): void {
    this.db.close();
  }

  schemaVersion(): number {
    return currentSchemaVersion(this.db);
  }

  expectedSchemaVersion(): number {
    return SCHEMA_VERSION;
  }

  private ensureDefaults(): void {
    const vat = this.db.prepare("SELECT id FROM vat_settings WHERE id = 1").get();
    if (!vat) {
      this.db
        .prepare(
          `INSERT INTO vat_settings (
            id, reporting_currency, settlement_cadence, settlement_lag_days, opening_vat_liability_minor
          ) VALUES (1, 'EUR', 'quarterly', 30, 0)`,
        )
        .run();
    }
    const base = this.db.prepare("SELECT id FROM scenarios WHERE is_base = 1").get();
    if (!base) {
      this.db
        .prepare(
          "INSERT INTO scenarios (id, name, description, is_base) VALUES (?, ?, ?, 1)",
        )
        .run(randomUUID(), BASE_SCENARIO_NAME, "Unmodified baseline plan");
    }
  }

  getState(): WorkspaceState {
    return {
      accounts: this.listAccounts(),
      fxRates: this.listFxRates(),
      cashItems: this.listCashItems(),
      salaryPlans: this.listSalaryPlans(),
      vatSettings: this.getVatSettings(),
      scenarios: this.listScenarios(),
    };
  }

  toSimulationInput(options: SimulationOptions): SimulationInput {
    return { ...this.getState(), options };
  }

  defaultStartDate(): IsoDate {
    const accounts = this.listAccounts();
    if (accounts.length === 0) {
      return new Date().toISOString().slice(0, 10);
    }
    return accounts.map((account) => account.snapshotDate).sort().at(-1)!;
  }

  defaultOptions(partial: Partial<SimulationOptions> = {}): SimulationOptions {
    const options: SimulationOptions = {
      startDate: partial.startDate ?? this.defaultStartDate(),
      months: partial.months ?? 18,
    };
    if (partial.scenarioName !== undefined) {
      options.scenarioName = partial.scenarioName;
    }
    if (partial.includeConfidence !== undefined) {
      options.includeConfidence = partial.includeConfidence;
    } else {
      options.includeConfidence = DEFAULT_CONFIDENCE;
    }
    return options;
  }

  listAccounts(): Account[] {
    return this.db
      .prepare(
        "SELECT id, name, currency, verified_balance_minor, snapshot_date FROM accounts ORDER BY name",
      )
      .all()
      .map((row) => {
        const r = row as Record<string, unknown>;
        return {
          id: asString(r.id, "id"),
          name: asString(r.name, "name"),
          currency: asString(r.currency, "currency"),
          verifiedBalanceMinor: asNumber(r.verified_balance_minor, "verified_balance_minor"),
          snapshotDate: asString(r.snapshot_date, "snapshot_date"),
        };
      });
  }

  upsertAccount(input: Omit<Account, "id"> & { id?: string }): Account {
    const account: Account = {
      id: input.id ?? randomUUID(),
      name: input.name.trim(),
      currency: input.currency.trim().toUpperCase(),
      verifiedBalanceMinor: input.verifiedBalanceMinor,
      snapshotDate: input.snapshotDate,
    };
    if (!account.name) throw new Error("Account name is required");
    if (!isIsoDate(account.snapshotDate)) throw new Error("Invalid snapshotDate");
    if (!Number.isInteger(account.verifiedBalanceMinor)) {
      throw new Error("verifiedBalanceMinor must be an integer");
    }
    this.db
      .prepare(
        `INSERT INTO accounts (id, name, currency, verified_balance_minor, snapshot_date)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           currency = excluded.currency,
           verified_balance_minor = excluded.verified_balance_minor,
           snapshot_date = excluded.snapshot_date`,
      )
      .run(
        account.id,
        account.name,
        account.currency,
        account.verifiedBalanceMinor,
        account.snapshotDate,
      );
    return account;
  }

  deleteAccount(id: string): void {
    this.db.prepare("DELETE FROM accounts WHERE id = ?").run(id);
  }

  listFxRates(): FxRate[] {
    return this.db
      .prepare(
        "SELECT id, base_currency, quote_currency, rate, effective_date FROM fx_rates ORDER BY effective_date, base_currency",
      )
      .all()
      .map((row) => {
        const r = row as Record<string, unknown>;
        return {
          id: asString(r.id, "id"),
          baseCurrency: asString(r.base_currency, "base_currency"),
          quoteCurrency: asString(r.quote_currency, "quote_currency"),
          rate: asNumber(r.rate, "rate"),
          effectiveDate: asString(r.effective_date, "effective_date"),
        };
      });
  }

  upsertFxRate(input: Omit<FxRate, "id"> & { id?: string }): FxRate {
    const rate: FxRate = {
      id: input.id ?? randomUUID(),
      baseCurrency: input.baseCurrency.trim().toUpperCase(),
      quoteCurrency: input.quoteCurrency.trim().toUpperCase(),
      rate: input.rate,
      effectiveDate: input.effectiveDate,
    };
    if (!(rate.rate > 0)) throw new Error("FX rate must be positive");
    if (!isIsoDate(rate.effectiveDate)) throw new Error("Invalid effectiveDate");
    this.db
      .prepare(
        `INSERT INTO fx_rates (id, base_currency, quote_currency, rate, effective_date)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           base_currency = excluded.base_currency,
           quote_currency = excluded.quote_currency,
           rate = excluded.rate,
           effective_date = excluded.effective_date`,
      )
      .run(rate.id, rate.baseCurrency, rate.quoteCurrency, rate.rate, rate.effectiveDate);
    return rate;
  }

  deleteFxRate(id: string): void {
    this.db.prepare("DELETE FROM fx_rates WHERE id = ?").run(id);
  }

  listCashItems(): CashItem[] {
    return this.db
      .prepare("SELECT * FROM cash_items ORDER BY start_date, name")
      .all()
      .map((row) => mapCashItem(row as Record<string, unknown>));
  }

  upsertCashItem(input: Partial<CashItem> & Pick<CashItem, "name" | "kind" | "currency" | "amountNetMinor" | "vatRate" | "recurrence" | "startDate" | "confidence">): CashItem {
    const item: CashItem = {
      id: input.id ?? randomUUID(),
      name: input.name.trim(),
      kind: input.kind,
      currency: input.currency.trim().toUpperCase(),
      amountNetMinor: input.amountNetMinor,
      vatRate: input.vatRate,
      recurrence: input.recurrence,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      paymentLagDays: input.paymentLagDays ?? 0,
      confidence: input.confidence,
      scenarioId: input.scenarioId ?? null,
      overlayMode: input.overlayMode ?? "base",
      targetItemId: input.targetItemId ?? null,
      enabled: input.enabled ?? true,
    };
    validateCashItem(item);
    this.db
      .prepare(
        `INSERT INTO cash_items (
          id, name, kind, currency, amount_net_minor, vat_rate, recurrence, start_date, end_date,
          payment_lag_days, confidence, scenario_id, overlay_mode, target_item_id, enabled
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          kind = excluded.kind,
          currency = excluded.currency,
          amount_net_minor = excluded.amount_net_minor,
          vat_rate = excluded.vat_rate,
          recurrence = excluded.recurrence,
          start_date = excluded.start_date,
          end_date = excluded.end_date,
          payment_lag_days = excluded.payment_lag_days,
          confidence = excluded.confidence,
          scenario_id = excluded.scenario_id,
          overlay_mode = excluded.overlay_mode,
          target_item_id = excluded.target_item_id,
          enabled = excluded.enabled`,
      )
      .run(
        item.id,
        item.name,
        item.kind,
        item.currency,
        item.amountNetMinor,
        item.vatRate,
        item.recurrence,
        item.startDate,
        item.endDate,
        item.paymentLagDays,
        item.confidence,
        item.scenarioId,
        item.overlayMode,
        item.targetItemId,
        boolInt(item.enabled),
      );
    return item;
  }

  deleteCashItem(id: string): void {
    this.db.prepare("DELETE FROM cash_items WHERE id = ?").run(id);
  }

  listSalaryPlans(): SalaryPlan[] {
    return this.db
      .prepare("SELECT * FROM salary_plans ORDER BY name")
      .all()
      .map((row) => mapSalaryPlan(row as Record<string, unknown>));
  }

  upsertSalaryPlan(
    input: Partial<SalaryPlan> &
      Pick<
        SalaryPlan,
        | "name"
        | "currency"
        | "grossSalaryMinor"
        | "netPayoutMinor"
        | "payrollTaxMinor"
        | "salaryPayDay"
        | "taxRemittanceDay"
        | "startDate"
      >,
  ): SalaryPlan {
    const plan: SalaryPlan = {
      id: input.id ?? randomUUID(),
      name: input.name.trim(),
      currency: input.currency.trim().toUpperCase(),
      grossSalaryMinor: input.grossSalaryMinor,
      netPayoutMinor: input.netPayoutMinor,
      payrollTaxMinor: input.payrollTaxMinor,
      salaryPayDay: input.salaryPayDay,
      taxRemittanceDay: input.taxRemittanceDay,
      taxRemittanceMonthOffset: input.taxRemittanceMonthOffset ?? 1,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      scenarioId: input.scenarioId ?? null,
      overlayMode: input.overlayMode ?? "base",
      targetPlanId: input.targetPlanId ?? null,
      enabled: input.enabled ?? true,
    };
    validateSalaryPlan(plan);
    this.db
      .prepare(
        `INSERT INTO salary_plans (
          id, name, currency, gross_salary_minor, net_payout_minor, payroll_tax_minor,
          salary_pay_day, tax_remittance_day, tax_remittance_month_offset, start_date, end_date,
          scenario_id, overlay_mode, target_plan_id, enabled
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          currency = excluded.currency,
          gross_salary_minor = excluded.gross_salary_minor,
          net_payout_minor = excluded.net_payout_minor,
          payroll_tax_minor = excluded.payroll_tax_minor,
          salary_pay_day = excluded.salary_pay_day,
          tax_remittance_day = excluded.tax_remittance_day,
          tax_remittance_month_offset = excluded.tax_remittance_month_offset,
          start_date = excluded.start_date,
          end_date = excluded.end_date,
          scenario_id = excluded.scenario_id,
          overlay_mode = excluded.overlay_mode,
          target_plan_id = excluded.target_plan_id,
          enabled = excluded.enabled`,
      )
      .run(
        plan.id,
        plan.name,
        plan.currency,
        plan.grossSalaryMinor,
        plan.netPayoutMinor,
        plan.payrollTaxMinor,
        plan.salaryPayDay,
        plan.taxRemittanceDay,
        plan.taxRemittanceMonthOffset,
        plan.startDate,
        plan.endDate,
        plan.scenarioId,
        plan.overlayMode,
        plan.targetPlanId,
        boolInt(plan.enabled),
      );
    return plan;
  }

  deleteSalaryPlan(id: string): void {
    this.db.prepare("DELETE FROM salary_plans WHERE id = ?").run(id);
  }

  getVatSettings(): VatSettings {
    const row = this.db.prepare("SELECT * FROM vat_settings WHERE id = 1").get() as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      throw new Error("VAT settings are missing");
    }
    return {
      reportingCurrency: asString(row.reporting_currency, "reporting_currency"),
      settlementCadence: asString(row.settlement_cadence, "settlement_cadence") as VatCadence,
      settlementLagDays: asNumber(row.settlement_lag_days, "settlement_lag_days"),
      openingVatLiabilityMinor: asNumber(
        row.opening_vat_liability_minor,
        "opening_vat_liability_minor",
      ),
    };
  }

  setVatSettings(settings: VatSettings): VatSettings {
    if (!["monthly", "quarterly", "annual"].includes(settings.settlementCadence)) {
      throw new Error("Invalid settlement cadence");
    }
    if (!Number.isInteger(settings.settlementLagDays) || settings.settlementLagDays < 0) {
      throw new Error("settlementLagDays must be a non-negative integer");
    }
    this.db
      .prepare(
        `INSERT INTO vat_settings (
           id, reporting_currency, settlement_cadence, settlement_lag_days, opening_vat_liability_minor
         ) VALUES (1, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           reporting_currency = excluded.reporting_currency,
           settlement_cadence = excluded.settlement_cadence,
           settlement_lag_days = excluded.settlement_lag_days,
           opening_vat_liability_minor = excluded.opening_vat_liability_minor`,
      )
      .run(
        settings.reportingCurrency.trim().toUpperCase(),
        settings.settlementCadence,
        settings.settlementLagDays,
        settings.openingVatLiabilityMinor,
      );
    return this.getVatSettings();
  }

  listScenarios(): Scenario[] {
    return this.db
      .prepare("SELECT id, name, description, is_base FROM scenarios ORDER BY is_base DESC, name")
      .all()
      .map((row) => {
        const r = row as Record<string, unknown>;
        return {
          id: asString(r.id, "id"),
          name: asString(r.name, "name"),
          description: asString(r.description, "description"),
          isBase: asNumber(r.is_base, "is_base") === 1,
        };
      });
  }

  upsertScenario(input: { id?: string; name: string; description?: string; isBase?: boolean }): Scenario {
    const existingBase = this.listScenarios().find((scenario) => scenario.isBase);
    const scenario: Scenario = {
      id: input.id ?? randomUUID(),
      name: input.name.trim(),
      description: input.description ?? "",
      isBase: input.isBase ?? false,
    };
    if (!scenario.name) throw new Error("Scenario name is required");
    if (scenario.isBase && existingBase && existingBase.id !== scenario.id) {
      throw new Error("A Base scenario already exists");
    }
    this.db
      .prepare(
        `INSERT INTO scenarios (id, name, description, is_base)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           is_base = excluded.is_base`,
      )
      .run(scenario.id, scenario.name, scenario.description, boolInt(scenario.isBase));
    return scenario;
  }

  deleteScenario(id: string): void {
    const scenario = this.listScenarios().find((row) => row.id === id);
    if (!scenario) return;
    if (scenario.isBase) throw new Error("The Base scenario cannot be deleted");
    this.db.prepare("DELETE FROM cash_items WHERE scenario_id = ?").run(id);
    this.db.prepare("DELETE FROM salary_plans WHERE scenario_id = ?").run(id);
    this.db.prepare("DELETE FROM scenarios WHERE id = ?").run(id);
  }

  replaceState(state: WorkspaceState): void {
    this.db.exec("BEGIN");
    try {
      this.db.exec(`
        DELETE FROM cash_items;
        DELETE FROM salary_plans;
        DELETE FROM fx_rates;
        DELETE FROM accounts;
        DELETE FROM scenarios;
        DELETE FROM vat_settings;
      `);
      for (const scenario of state.scenarios) {
        this.upsertScenario(scenario);
      }
      if (!state.scenarios.some((scenario) => scenario.isBase)) {
        this.upsertScenario({ name: BASE_SCENARIO_NAME, isBase: true, description: "Unmodified baseline plan" });
      }
      for (const account of state.accounts) this.upsertAccount(account);
      for (const rate of state.fxRates) this.upsertFxRate(rate);
      this.setVatSettings(state.vatSettings);
      for (const item of state.cashItems) this.upsertCashItem(item);
      for (const plan of state.salaryPlans) this.upsertSalaryPlan(plan);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}

function mapCashItem(r: Record<string, unknown>): CashItem {
  return {
    id: asString(r.id, "id"),
    name: asString(r.name, "name"),
    kind: asString(r.kind, "kind") as CashItemKind,
    currency: asString(r.currency, "currency") as CurrencyCode,
    amountNetMinor: asNumber(r.amount_net_minor, "amount_net_minor"),
    vatRate: asNumber(r.vat_rate, "vat_rate"),
    recurrence: asString(r.recurrence, "recurrence") as RecurrenceRule,
    startDate: asString(r.start_date, "start_date"),
    endDate: asNullableString(r.end_date),
    paymentLagDays: asNumber(r.payment_lag_days, "payment_lag_days"),
    confidence: asString(r.confidence, "confidence") as ConfidenceTier,
    scenarioId: asNullableString(r.scenario_id),
    overlayMode: asString(r.overlay_mode, "overlay_mode") as OverlayMode,
    targetItemId: asNullableString(r.target_item_id),
    enabled: asNumber(r.enabled, "enabled") === 1,
  };
}

function mapSalaryPlan(r: Record<string, unknown>): SalaryPlan {
  return {
    id: asString(r.id, "id"),
    name: asString(r.name, "name"),
    currency: asString(r.currency, "currency"),
    grossSalaryMinor: asNumber(r.gross_salary_minor, "gross_salary_minor"),
    netPayoutMinor: asNumber(r.net_payout_minor, "net_payout_minor"),
    payrollTaxMinor: asNumber(r.payroll_tax_minor, "payroll_tax_minor"),
    salaryPayDay: asNumber(r.salary_pay_day, "salary_pay_day"),
    taxRemittanceDay: asNumber(r.tax_remittance_day, "tax_remittance_day"),
    taxRemittanceMonthOffset: asNumber(r.tax_remittance_month_offset, "tax_remittance_month_offset"),
    startDate: asString(r.start_date, "start_date"),
    endDate: asNullableString(r.end_date),
    scenarioId: asNullableString(r.scenario_id),
    overlayMode: asString(r.overlay_mode, "overlay_mode") as OverlayMode,
    targetPlanId: asNullableString(r.target_plan_id),
    enabled: asNumber(r.enabled, "enabled") === 1,
  };
}

function validateCashItem(item: CashItem): void {
  if (!item.name) throw new Error("Cash item name is required");
  if (!["income", "expense", "tax"].includes(item.kind)) throw new Error("Invalid cash item kind");
  if (!Number.isInteger(item.amountNetMinor) || item.amountNetMinor < 0) {
    throw new Error("amountNetMinor must be a non-negative integer");
  }
  if (!(item.vatRate >= 0)) throw new Error("vatRate must be >= 0");
  if (!["once", "weekly", "monthly", "quarterly", "annual"].includes(item.recurrence)) {
    throw new Error("Invalid recurrence");
  }
  if (!isIsoDate(item.startDate)) throw new Error("Invalid startDate");
  if (item.endDate !== null && !isIsoDate(item.endDate)) throw new Error("Invalid endDate");
  if (!Number.isInteger(item.paymentLagDays) || item.paymentLagDays < 0) {
    throw new Error("paymentLagDays must be a non-negative integer");
  }
  if (!["confirmed", "likely", "upside"].includes(item.confidence)) {
    throw new Error("Invalid confidence tier");
  }
  if (!["base", "add", "override", "disable"].includes(item.overlayMode)) {
    throw new Error("Invalid overlay mode");
  }
}

function validateSalaryPlan(plan: SalaryPlan): void {
  if (!plan.name) throw new Error("Salary plan name is required");
  if (!isIsoDate(plan.startDate)) throw new Error("Invalid salary startDate");
  if (plan.endDate !== null && !isIsoDate(plan.endDate)) throw new Error("Invalid salary endDate");
  for (const [label, value] of [
    ["grossSalaryMinor", plan.grossSalaryMinor],
    ["netPayoutMinor", plan.netPayoutMinor],
    ["payrollTaxMinor", plan.payrollTaxMinor],
  ] as const) {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`${label} must be a non-negative integer`);
    }
  }
}
