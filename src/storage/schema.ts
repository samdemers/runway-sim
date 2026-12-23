export const SCHEMA_VERSION = 1;

export const MIGRATIONS: Array<{ version: number; sql: string }> = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scenarios (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        is_base INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        currency TEXT NOT NULL,
        verified_balance_minor INTEGER NOT NULL,
        snapshot_date TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS fx_rates (
        id TEXT PRIMARY KEY,
        base_currency TEXT NOT NULL,
        quote_currency TEXT NOT NULL,
        rate REAL NOT NULL,
        effective_date TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cash_items (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        currency TEXT NOT NULL,
        amount_net_minor INTEGER NOT NULL,
        vat_rate REAL NOT NULL,
        recurrence TEXT NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT,
        payment_lag_days INTEGER NOT NULL DEFAULT 0,
        confidence TEXT NOT NULL,
        scenario_id TEXT,
        overlay_mode TEXT NOT NULL DEFAULT 'base',
        target_item_id TEXT,
        enabled INTEGER NOT NULL DEFAULT 1,
        FOREIGN KEY (scenario_id) REFERENCES scenarios(id)
      );

      CREATE TABLE IF NOT EXISTS salary_plans (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        currency TEXT NOT NULL,
        gross_salary_minor INTEGER NOT NULL,
        net_payout_minor INTEGER NOT NULL,
        payroll_tax_minor INTEGER NOT NULL,
        salary_pay_day INTEGER NOT NULL,
        tax_remittance_day INTEGER NOT NULL,
        tax_remittance_month_offset INTEGER NOT NULL DEFAULT 1,
        start_date TEXT NOT NULL,
        end_date TEXT,
        scenario_id TEXT,
        overlay_mode TEXT NOT NULL DEFAULT 'base',
        target_plan_id TEXT,
        enabled INTEGER NOT NULL DEFAULT 1,
        FOREIGN KEY (scenario_id) REFERENCES scenarios(id)
      );

      CREATE TABLE IF NOT EXISTS vat_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        reporting_currency TEXT NOT NULL,
        settlement_cadence TEXT NOT NULL,
        settlement_lag_days INTEGER NOT NULL,
        opening_vat_liability_minor INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `,
  },
];
