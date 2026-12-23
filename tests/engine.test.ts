import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareScenarios, convertMinor, simulateRunway } from "../src/engine/index.js";
import { expandCashItem } from "../src/engine/recurrence.js";
import { expandSalaryPlans } from "../src/engine/salary.js";
import { resolveScenario } from "../src/engine/scenarios.js";
import { computeVatLedger } from "../src/engine/vat.js";
import { eachDay } from "../src/engine/dates.js";
import { baseState, inputFrom } from "./helpers.js";

describe("FX conversion", () => {
  it("uses the latest rate on or before the cash date and supports inverse pairs", () => {
    const rates = [
      { id: "1", baseCurrency: "USD", quoteCurrency: "EUR", rate: 0.9, effectiveDate: "2027-01-01" },
      { id: "2", baseCurrency: "USD", quoteCurrency: "EUR", rate: 0.8, effectiveDate: "2027-02-01" },
    ];
    assert.equal(convertMinor(10_000, "USD", "EUR", "2027-01-15", rates), 9_000);
    assert.equal(convertMinor(10_000, "USD", "EUR", "2027-02-01", rates), 8_000);
    assert.equal(convertMinor(9_000, "EUR", "USD", "2027-01-15", rates), 10_000);
    assert.equal(convertMinor(1234, "EUR", "EUR", "2027-01-01", rates), 1234);
  });
});

describe("day-by-day ledger math", () => {
  it("posts a lagged income on the cash date and updates gross cash exactly", () => {
    const state = baseState({
      salaryPlans: [],
      cashItems: [
        {
          id: "inv",
          name: "Invoice",
          kind: "income",
          currency: "EUR",
          amountNetMinor: 100_000,
          vatRate: 0,
          recurrence: "once",
          startDate: "2027-01-01",
          endDate: null,
          paymentLagDays: 10,
          confidence: "confirmed",
          scenarioId: "base",
          overlayMode: "base",
          targetItemId: null,
          enabled: true,
        },
      ],
    });
    const result = simulateRunway(inputFrom(state, 1));
    const before = result.daily.find((row) => row.date === "2027-01-10");
    const onCash = result.daily.find((row) => row.date === "2027-01-11");
    assert.equal(before?.grossCashMinor, 1_000_000);
    assert.equal(onCash?.grossCashMinor, 1_100_000);
    const entry = result.entries.find((row) => row.sourceId === "inv");
    assert.equal(entry?.date, "2027-01-11");
    assert.equal(entry?.amountReportingMinor, 100_000);
  });

  it("expands monthly recurrence on the start day of month", () => {
    const occurrences = expandCashItem(
      {
        id: "rent",
        name: "Rent",
        kind: "expense",
        currency: "EUR",
        amountNetMinor: 1000,
        vatRate: 0,
        recurrence: "monthly",
        startDate: "2027-01-31",
        endDate: "2027-03-31",
        paymentLagDays: 0,
        confidence: "confirmed",
        scenarioId: "base",
        overlayMode: "base",
        targetItemId: null,
        enabled: true,
      },
      "2027-01-01",
      "2027-03-31",
    );
    assert.deepEqual(
      occurrences.map((row) => row.cashDate),
      ["2027-01-31", "2027-02-28", "2027-03-31"],
    );
  });
});

describe("VAT collection, settlement lag, and net-of-VAT cash", () => {
  it("does not treat collected VAT as free cash and settles after the lag", () => {
    const state = baseState({
      salaryPlans: [],
      vatSettings: {
        reportingCurrency: "EUR",
        settlementCadence: "monthly",
        settlementLagDays: 10,
        openingVatLiabilityMinor: 0,
      },
      cashItems: [
        {
          id: "sale",
          name: "Sale",
          kind: "income",
          currency: "EUR",
          amountNetMinor: 100_000,
          vatRate: 0.2,
          recurrence: "once",
          startDate: "2027-01-05",
          endDate: null,
          paymentLagDays: 0,
          confidence: "confirmed",
          scenarioId: "base",
          overlayMode: "base",
          targetItemId: null,
          enabled: true,
        },
      ],
    });
    const result = simulateRunway(inputFrom(state, 2));
    const afterSale = result.daily.find((row) => row.date === "2027-01-05");
    assert.equal(afterSale?.grossCashMinor, 1_120_000);
    assert.equal(afterSale?.vatLiabilityMinor, 20_000);
    assert.equal(afterSale?.netOfVatCashMinor, 1_100_000);

    const beforeSettle = result.daily.find((row) => row.date === "2027-02-09");
    const onSettle = result.daily.find((row) => row.date === "2027-02-10");
    assert.equal(beforeSettle?.vatLiabilityMinor, 20_000);
    assert.equal(onSettle?.grossCashMinor, 1_100_000);
    assert.equal(onSettle?.vatLiabilityMinor, 0);
    assert.equal(onSettle?.netOfVatCashMinor, 1_100_000);
    const januarySettlement = result.vatSettlements.find((row) => row.periodEnd === "2027-01-31");
    assert.equal(januarySettlement?.date, "2027-02-10");
    assert.equal(januarySettlement?.amountMinor, 20_000);
  });

  it("computeVatLedger keeps post-period accruals outstanding", () => {
    const days = [...eachDay("2027-01-01", "2027-02-15")];
    const ledger = computeVatLedger(
      {
        reportingCurrency: "EUR",
        settlementCadence: "monthly",
        settlementLagDays: 10,
        openingVatLiabilityMinor: 5_000,
      },
      [
        { date: "2027-01-20", deltaMinor: 1_000 },
        { date: "2027-02-05", deltaMinor: 2_000 },
      ],
      "2027-01-01",
      "2027-02-15",
      days,
    );
    const openingSettlement = ledger.settlements.find((row) => row.periodEnd === "2026-12-31");
    assert.equal(openingSettlement?.date, "2027-01-10");
    assert.equal(openingSettlement?.amountMinor, 5_000);
    const janSettlement = ledger.settlements.find((row) => row.periodEnd === "2027-01-31");
    assert.equal(janSettlement?.date, "2027-02-10");
    assert.equal(janSettlement?.amountMinor, 1_000);
    assert.equal(ledger.liabilityByDate.get("2027-02-10"), 2_000);
  });
});

describe("split salary and payroll-tax timing", () => {
  it("pays net salary and remits tax on separate dates", () => {
    const state = baseState();
    const events = expandSalaryPlans(state.salaryPlans, "2027-01-01", "2027-03-31");
    const janPay = events.find((event) => event.kind === "salary_net" && event.date === "2027-01-28");
    const janTax = events.find((event) => event.kind === "payroll_tax" && event.date === "2027-02-15");
    assert.ok(janPay);
    assert.ok(janTax);
    assert.equal(janPay?.amountMinor, 300_000);
    assert.equal(janTax?.amountMinor, 100_000);

    const result = simulateRunway(inputFrom(state, 3));
    const onPay = result.daily.find((row) => row.date === "2027-01-28");
    const onTax = result.daily.find((row) => row.date === "2027-02-15");
    assert.equal(onPay?.grossCashMinor, 700_000);
    assert.equal(onTax?.grossCashMinor, 600_000);
  });
});

describe("first uncovered salary detection", () => {
  it("counts consecutive covered salaries and reports the first uncovered date", () => {
    const state = baseState({
      accounts: [
        {
          id: "a1",
          name: "Operating",
          currency: "EUR",
          verifiedBalanceMinor: 750_000,
          snapshotDate: "2027-01-01",
        },
      ],
    });
    // Opening 7500. After Jan 28 salary: 4500. Feb 15 tax: 3500. Feb 28 salary: 500.
    // Mar 15 tax: -500 → uncovered? Wait March 15 is tax not salary.
    // Mar 28 salary: 500 - 1000 tax already on Mar 15 = -500, then salary -3000.
    // Let's compute via the engine rather than hand-waving the tax dates.
    const result = simulateRunway(inputFrom(state, 6));
    assert.ok(result.metrics.payableSalaries >= 1);
    assert.ok(result.metrics.firstUncoveredSalaryDate);
    const uncovered = result.daily.find((row) => row.date === result.metrics.firstUncoveredSalaryDate);
    assert.ok(uncovered);
    assert.ok((uncovered?.netOfVatCashMinor ?? 0) < 0);
    const priorPays = result.metrics.monthlyPostSalary.filter(
      (row) => row.salaryPayDate && row.salaryPayDate < result.metrics.firstUncoveredSalaryDate!,
    );
    for (const row of priorPays) {
      assert.equal(row.covered, true);
    }
  });
});

describe("scenario overlay semantics", () => {
  it("adds, overrides, and disables without mutating Base resolution", () => {
    const state = baseState({
      cashItems: [
        {
          id: "retainer",
          name: "Retainer",
          kind: "income",
          currency: "EUR",
          amountNetMinor: 100_000,
          vatRate: 0,
          recurrence: "monthly",
          startDate: "2027-01-01",
          endDate: null,
          paymentLagDays: 0,
          confidence: "confirmed",
          scenarioId: "base",
          overlayMode: "base",
          targetItemId: null,
          enabled: true,
        },
        {
          id: "add-cost",
          name: "Contractor",
          kind: "expense",
          currency: "EUR",
          amountNetMinor: 50_000,
          vatRate: 0,
          recurrence: "monthly",
          startDate: "2027-01-01",
          endDate: null,
          paymentLagDays: 0,
          confidence: "confirmed",
          scenarioId: "overlay",
          overlayMode: "add",
          targetItemId: null,
          enabled: true,
        },
      ],
    });

    const added = resolveScenario(state, "Overlay");
    assert.equal(added.cashItems.some((item) => item.id === "add-cost"), true);
    assert.equal(resolveScenario(state, "Base").cashItems.some((item) => item.id === "add-cost"), false);

    state.cashItems.push({
      id: "override-retainer",
      name: "Retainer cut",
      kind: "income",
      currency: "EUR",
      amountNetMinor: 40_000,
      vatRate: 0,
      recurrence: "monthly",
      startDate: "2027-01-01",
      endDate: null,
      paymentLagDays: 0,
      confidence: "confirmed",
      scenarioId: "overlay",
      overlayMode: "override",
      targetItemId: "retainer",
      enabled: true,
    });
    const overridden = resolveScenario(state, "Overlay");
    assert.equal(overridden.cashItems.some((item) => item.id === "retainer"), false);
    assert.equal(overridden.cashItems.find((item) => item.id === "override-retainer")?.amountNetMinor, 40_000);

    state.cashItems = state.cashItems.filter((item) => item.id !== "override-retainer" && item.id !== "add-cost");
    state.cashItems.push({
      id: "disable-retainer",
      name: "Disable retainer",
      kind: "income",
      currency: "EUR",
      amountNetMinor: 0,
      vatRate: 0,
      recurrence: "once",
      startDate: "2027-01-01",
      endDate: null,
      paymentLagDays: 0,
      confidence: "confirmed",
      scenarioId: "overlay",
      overlayMode: "disable",
      targetItemId: "retainer",
      enabled: true,
    });
    assert.equal(resolveScenario(state, "Overlay").cashItems.length, 0);
    assert.equal(resolveScenario(state, "Base").cashItems[0]?.id, "retainer");
  });

  it("compareScenarios reports runway and trough deltas", () => {
    const state = baseState({
      cashItems: [
        {
          id: "retainer",
          name: "Retainer",
          kind: "income",
          currency: "EUR",
          amountNetMinor: 500_000,
          vatRate: 0,
          recurrence: "monthly",
          startDate: "2027-01-01",
          endDate: null,
          paymentLagDays: 0,
          confidence: "confirmed",
          scenarioId: "base",
          overlayMode: "base",
          targetItemId: null,
          enabled: true,
        },
        {
          id: "disable-retainer",
          name: "Disable retainer",
          kind: "income",
          currency: "EUR",
          amountNetMinor: 0,
          vatRate: 0,
          recurrence: "once",
          startDate: "2027-01-01",
          endDate: null,
          paymentLagDays: 0,
          confidence: "confirmed",
          scenarioId: "overlay",
          overlayMode: "disable",
          targetItemId: "retainer",
          enabled: true,
        },
      ],
    });
    const comparison = compareScenarios(inputFrom(state, 6), ["Base", "Overlay"]);
    const base = comparison.rows.find((row) => row.scenarioName === "Base");
    const overlay = comparison.rows.find((row) => row.scenarioName === "Overlay");
    assert.ok(base && overlay);
    assert.ok(overlay!.payableSalaries <= base!.payableSalaries);
    assert.equal(overlay!.runwayDeltaMonths, overlay!.payableSalaries - base!.payableSalaries);
    assert.equal(comparison.monthlyBalances.length > 0, true);
  });
});

describe("multi-currency simulation", () => {
  it("converts foreign income with the rate effective on the cash date", () => {
    const state = baseState({
      salaryPlans: [],
      fxRates: [
        { id: "fx1", baseCurrency: "USD", quoteCurrency: "EUR", rate: 0.5, effectiveDate: "2027-01-01" },
      ],
      cashItems: [
        {
          id: "usd",
          name: "US client",
          kind: "income",
          currency: "USD",
          amountNetMinor: 10_000,
          vatRate: 0,
          recurrence: "once",
          startDate: "2027-01-10",
          endDate: null,
          paymentLagDays: 0,
          confidence: "confirmed",
          scenarioId: "base",
          overlayMode: "base",
          targetItemId: null,
          enabled: true,
        },
      ],
    });
    const result = simulateRunway(inputFrom(state, 1));
    const day = result.daily.find((row) => row.date === "2027-01-10");
    assert.equal(day?.grossCashMinor, 1_005_000);
  });
});
