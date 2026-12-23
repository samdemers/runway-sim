import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { parseBalanceCsv, parseCashItemCsv, parseStateExport, seedDemo, serializeState } from "../src/io/index.js";
import { RunwayStore } from "../src/storage/store.js";
import { simulateRunway } from "../src/engine/simulate.js";

function tempDb(): string {
  return join(mkdtempSync(join(tmpdir(), "runway-sim-")), "test.sqlite");
}

describe("SQLite migrations and persistence", () => {
  it("initializes schema version 1 and persists accounts", () => {
    const path = tempDb();
    const store = new RunwayStore(path);
    assert.equal(store.schemaVersion(), 1);
    store.upsertAccount({
      name: "Cash",
      currency: "EUR",
      verifiedBalanceMinor: 12345,
      snapshotDate: "2027-01-01",
    });
    store.close();

    const reopened = new RunwayStore(path);
    assert.equal(reopened.listAccounts()[0]?.verifiedBalanceMinor, 12345);
    assert.equal(reopened.listScenarios().some((scenario) => scenario.isBase), true);
    reopened.close();
  });
});

describe("JSON and CSV import/export", () => {
  it("round-trips full state through JSON", () => {
    const store = new RunwayStore(tempDb());
    seedDemo(store);
    const exported = serializeState(store.getState());
    const parsed = parseStateExport(JSON.parse(exported));
    const other = new RunwayStore(tempDb());
    other.replaceState(parsed);
    other.replaceState(parsed);
    assert.equal(other.listAccounts().length, store.listAccounts().length);
    assert.equal(other.listCashItems().length, store.listCashItems().length);
    assert.equal(other.getVatSettings().openingVatLiabilityMinor, 80_000);
    store.close();
    other.close();
  });

  it("imports balance and cash-item CSV with validation", () => {
    const balances = parseBalanceCsv(
      "name,currency,balance,snapshot_date\nOps,EUR,100.50,2027-01-01\n",
    );
    assert.equal(balances.errors.length, 0);
    assert.equal(balances.rows[0]?.verifiedBalanceMinor, 10050);

    const bad = parseBalanceCsv("name,currency\nOps,EUR\n");
    assert.ok(bad.errors.length > 0);

    const items = parseCashItemCsv(
      "name,kind,amount_net,currency,start_date,vat_rate,recurrence\nRent,expense,1200,EUR,2027-01-03,0.2,monthly\n",
    );
    assert.equal(items.errors.length, 0);
    assert.equal(items.rows[0]?.amountNetMinor, 120000);
  });
});

describe("demo seed simulation", () => {
  it("runs the seeded multi-currency plan", () => {
    const store = new RunwayStore(tempDb());
    seedDemo(store);
    const result = simulateRunway(store.toSimulationInput(store.defaultOptions({ months: 12 })));
    assert.equal(result.reportingCurrency, "EUR");
    assert.ok(result.daily.length > 300);
    assert.ok(result.metrics.monthlyPostSalary.length >= 12);
    store.close();
  });
});
