import type {
  DailyBalance,
  IsoDate,
  LedgerEntry,
  SimulationInput,
  SimulationResult,
} from "../types.js";
import type { VatAccrual } from "./vat.js";
import { BASE_SCENARIO_NAME, DEFAULT_CONFIDENCE } from "../types.js";
import { convertMinor } from "./fx.js";
import { compareIso, eachDay, horizonEndDate } from "./dates.js";
import { expandCashItem } from "./recurrence.js";
import { expandSalaryPlans } from "./salary.js";
import { resolveScenario } from "./scenarios.js";
import { computeVatLedger } from "./vat.js";
import { computeRunwayMetrics } from "./metrics.js";
import { minorFactor } from "./money.js";

interface PendingCash {
  date: IsoDate;
  kind: LedgerEntry["kind"];
  sourceId: string;
  sourceName: string;
  currency: string;
  amountOriginalMinor: number;
  signedNetMinor: number;
  vatRate: number;
}

function signedGrossOriginal(netMinor: number, vatRate: number, inflow: boolean): {
  grossMinor: number;
  vatMinor: number;
} {
  const vatMinor = Math.round(netMinor * vatRate);
  const grossMinor = netMinor + vatMinor;
  return {
    grossMinor: inflow ? grossMinor : -grossMinor,
    vatMinor: inflow ? vatMinor : -vatMinor,
  };
}

function openingCash(
  input: SimulationInput,
  startDate: IsoDate,
  reporting: string,
): number {
  let total = 0;
  for (const account of input.accounts) {
    total += convertMinor(
      account.verifiedBalanceMinor,
      account.currency,
      reporting,
      startDate,
      input.fxRates,
    );
  }
  return total;
}

export function simulateRunway(input: SimulationInput): SimulationResult {
  const months = input.options.months;
  const startDate = input.options.startDate;
  const endDate = horizonEndDate(startDate, months);
  const scenarioName = input.options.scenarioName ?? BASE_SCENARIO_NAME;
  const includeConfidence = input.options.includeConfidence ?? DEFAULT_CONFIDENCE;
  const reporting = input.vatSettings.reportingCurrency.toUpperCase();

  const resolved = resolveScenario(input, scenarioName, includeConfidence);
  const pending: PendingCash[] = [];

  for (const item of resolved.cashItems) {
    if (item.amountNetMinor < 0) {
      throw new Error(`Cash item ${item.id} amountNetMinor must be non-negative`);
    }
    if (item.vatRate < 0) {
      throw new Error(`Cash item ${item.id} vatRate must be non-negative`);
    }
    const inflow = item.kind === "income";
    for (const occurrence of expandCashItem(item, startDate, endDate)) {
      const { grossMinor } = signedGrossOriginal(item.amountNetMinor, item.vatRate, inflow);
      pending.push({
        date: occurrence.cashDate,
        kind: item.kind,
        sourceId: item.id,
        sourceName: item.name,
        currency: item.currency,
        amountOriginalMinor: grossMinor,
        signedNetMinor: inflow ? item.amountNetMinor : -item.amountNetMinor,
        vatRate: item.vatRate,
      });
    }
  }

  for (const event of expandSalaryPlans(resolved.salaryPlans, startDate, endDate)) {
    pending.push({
      date: event.date,
      kind: event.kind,
      sourceId: event.plan.id,
      sourceName: event.plan.name,
      currency: event.plan.currency,
      amountOriginalMinor: -event.amountMinor,
      signedNetMinor: -event.amountMinor,
      vatRate: 0,
    });
  }

  pending.sort(
    (a, b) =>
      compareIso(a.date, b.date) ||
      a.kind.localeCompare(b.kind) ||
      a.sourceId.localeCompare(b.sourceId),
  );

  const days = [...eachDay(startDate, endDate)];
  const vatAccruals: VatAccrual[] = [];
  const convertedByDate = new Map<IsoDate, PendingCash[]>();

  for (const item of pending) {
    const list = convertedByDate.get(item.date) ?? [];
    list.push(item);
    convertedByDate.set(item.date, list);

    if (item.vatRate > 0 && (item.kind === "income" || item.kind === "expense" || item.kind === "tax")) {
      const vatOriginal = Math.round(Math.abs(item.signedNetMinor) * item.vatRate);
      const signedVatOriginal = item.kind === "income" ? vatOriginal : -vatOriginal;
      const vatReporting = convertMinor(
        signedVatOriginal,
        item.currency,
        reporting,
        item.date,
        input.fxRates,
      );
      vatAccruals.push({ date: item.date, deltaMinor: vatReporting });
    }
  }

  const vatLedger = computeVatLedger(
    input.vatSettings,
    vatAccruals,
    startDate,
    endDate,
    days,
  );
  const settlementByDate = new Map(vatLedger.settlements.map((row) => [row.date, row]));

  const openingGross = openingCash(input, startDate, reporting);
  let gross = openingGross;
  const entries: LedgerEntry[] = [];
  const daily: DailyBalance[] = [];

  const openingLiability = input.vatSettings.openingVatLiabilityMinor;
  entries.push({
    date: startDate,
    kind: "opening",
    sourceId: "opening",
    sourceName: "Opening cash",
    currency: reporting,
    amountOriginalMinor: openingGross,
    amountReportingMinor: 0,
    vatLiabilityDeltaMinor: 0,
    grossCashMinor: gross,
    vatLiabilityMinor: openingLiability,
    netOfVatCashMinor: gross - openingLiability,
  });

  for (const date of days) {
    const dayItems = convertedByDate.get(date) ?? [];
    for (const item of dayItems) {
      const cashReporting = convertMinor(
        item.amountOriginalMinor,
        item.currency,
        reporting,
        date,
        input.fxRates,
      );
      let vatDelta = 0;
      if (item.vatRate > 0 && (item.kind === "income" || item.kind === "expense" || item.kind === "tax")) {
        const vatOriginal = Math.round(Math.abs(item.signedNetMinor) * item.vatRate);
        const signedVatOriginal = item.kind === "income" ? vatOriginal : -vatOriginal;
        vatDelta = convertMinor(
          signedVatOriginal,
          item.currency,
          reporting,
          date,
          input.fxRates,
        );
      }
      gross += cashReporting;
      const liability = vatLedger.liabilityByDate.get(date) ?? openingLiability;
      // Liability after the day's accruals but the map is end-of-day after settlement.
      // Running liability for intra-day entries is reconstructed below after the loop
      // using a sequential pass. Placeholder overwritten after settlement handling.
      entries.push({
        date,
        kind: item.kind,
        sourceId: item.sourceId,
        sourceName: item.sourceName,
        currency: item.currency.toUpperCase(),
        amountOriginalMinor: item.amountOriginalMinor,
        amountReportingMinor: cashReporting,
        vatLiabilityDeltaMinor: vatDelta,
        grossCashMinor: gross,
        vatLiabilityMinor: liability,
        netOfVatCashMinor: gross - liability,
      });
    }

    const settlement = settlementByDate.get(date);
    if (settlement && settlement.amountMinor !== 0) {
      // Positive liability due => cash outflow. Negative due => refund inflow.
      const cashImpact = -settlement.amountMinor;
      gross += cashImpact;
      const liability = vatLedger.liabilityByDate.get(date) ?? 0;
      entries.push({
        date,
        kind: "vat_settlement",
        sourceId: `vat:${settlement.periodEnd}`,
        sourceName: `VAT settlement for period ending ${settlement.periodEnd}`,
        currency: reporting,
        amountOriginalMinor: cashImpact,
        amountReportingMinor: cashImpact,
        vatLiabilityDeltaMinor: -settlement.amountMinor,
        grossCashMinor: gross,
        vatLiabilityMinor: liability,
        netOfVatCashMinor: gross - liability,
      });
    }

    const liability = vatLedger.liabilityByDate.get(date) ?? openingLiability;
    daily.push({
      date,
      grossCashMinor: gross,
      vatLiabilityMinor: liability,
      netOfVatCashMinor: gross - liability,
    });
  }

  // Recompute intra-day running liability so ledger rows are consistent even
  // before the end-of-day settlement snapshot.
  recomputeEntryBalances(entries, openingGross, openingLiability, vatLedger.settlements);

  const metrics = computeRunwayMetrics(
    daily,
    resolved.salaryPlans,
    startDate,
    endDate,
    openingGross,
    openingLiability,
  );

  return {
    scenarioName,
    reportingCurrency: reporting,
    startDate,
    endDate,
    entries,
    daily,
    vatSettlements: vatLedger.settlements,
    metrics,
  };
}

function recomputeEntryBalances(
  entries: LedgerEntry[],
  openingGross: number,
  openingLiability: number,
  settlements: Array<{ date: IsoDate; amountMinor: number }>,
): void {
  let gross = openingGross;
  let liability = openingLiability;
  const settlementQueue = [...settlements];
  let settlementIndex = 0;

  for (const entry of entries) {
    if (entry.kind === "opening") {
      entry.grossCashMinor = gross;
      entry.vatLiabilityMinor = liability;
      entry.netOfVatCashMinor = gross - liability;
      continue;
    }
    if (entry.kind === "vat_settlement") {
      const settlement = settlementQueue[settlementIndex];
      settlementIndex += 1;
      const amount = settlement?.amountMinor ?? -entry.vatLiabilityDeltaMinor;
      gross += -amount;
      liability -= amount;
    } else {
      gross += entry.amountReportingMinor;
      liability += entry.vatLiabilityDeltaMinor;
    }
    entry.grossCashMinor = gross;
    entry.vatLiabilityMinor = liability;
    entry.netOfVatCashMinor = gross - liability;
  }
}

export function reportingMinorFactor(currency: string): number {
  return minorFactor(currency);
}
