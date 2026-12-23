# Open technical challenges

Version 1 implements deterministic cash-flow, VAT timing, salary runway, scenario overlays, local SQLite storage, import/export, a CLI, and a local web UI. The items below are intentionally left open. Each one names the seam where a later implementation should plug in without rewriting the core ledger.

## 1. Monte Carlo and probabilistic receivables / FX volatility

**Why it is hard.** Confirmed, likely, and upside tiers are currently discrete filters. A useful runway distribution needs correlated uncertainty: invoice payment delay, partial collection, and FX paths that move together with client geography. Naive independent sampling produces misleading P10/P90 bands.

**Seam.** `SimulationInput` and `simulateRunway` in `src/engine/simulate.ts` are pure and deterministic. A future sampler can wrap them:

- draw paths for `CashItem.paymentLagDays`, collection probability, and `FxRate` shocks
- call `simulateRunway` once per path
- aggregate `RunwayMetrics` into P10/P50/P90 curves

Keep the core engine free of RNG so embeddings stay reproducible. Put sampling in a new module such as `src/engine/montecarlo.ts` that depends only on the public simulation types.

## 2. Automated bank-statement reconciliation and forecast-vs-actual drift

**Why it is hard.** Account snapshots are treated as opening cash. The engine does not ingest statement lines, match them to `cash_items`, or explain why actual cash diverged from the forecast. Matching is ambiguous when amounts repeat, FX moves, and VAT settlements land as lump sums.

**Seam.** CSV balance import lives in `src/io/csv.ts` (`parseBalanceCsv`). A reconciliation layer should:

- accept statement transactions
- match them to expanded occurrences from `expandCashItem` and `expandSalaryPlans`
- write verified snapshots through `RunwayStore.upsertAccount`
- emit a drift report comparing `SimulationResult.daily` with reconstructed actual balances

Do not fold matching into `simulateRunway`; keep the simulator a projection of the plan, not of the bank feed.

## 3. Multi-entity and inter-company cash-flow graphs

**Why it is hard.** The current model is one reporting currency and one VAT registration. Real founder groups often have a holding company, an operating company, shareholder loans, dividends versus salary, and corporate-tax installments with different calendars. Cash that is trapped in one entity is not runway for another.

**Seam.** `WorkspaceState` is a single-entity bag of accounts, items, salary plans, and VAT settings. A multi-entity model can introduce:

- `entities[]` each with its own `VatSettings` and accounts
- transfer edges (loans, dividends, management fees)
- a graph projector that calls the existing single-entity engine per node, then nets inter-company settlements

`compareScenarios` can later compare group-level policies without changing day-by-day posting rules inside one entity.

## 4. Inverse constraint solver (what-if optimizer)

**Why it is hard.** Founders ask inverse questions: “what monthly retainer keeps net cash above €10,000 through December?” or “what is the latest hire date that still funds 12 salaries?” That is a constrained search over dates, amounts, and scenario overlays, not a single forward simulation.

**Seam.** `simulateRunway` and `compareScenarios` are the forward model. An optimizer should treat them as a black box:

- decision variables: cash-item amounts/dates, salary start, overlay enablement
- constraints: `metrics.troughNetOfVatMinor`, `metrics.payableSalaries`, `metrics.firstUncoveredSalaryDate`
- objective: minimise new revenue, delay a hire, or maximise salary

Place this in `src/engine/optimize.ts`. Do not add search loops to the ledger poster.

## 5. Encrypted local-first multi-device sync without a hosted database

**Why it is hard.** JSON export/import is a manual backup. Multi-device use needs conflict-free merges of scenarios and cash items, encryption at rest and in transit, and key management that does not require a vendor database. Last-write-wins will silently drop overlay edits.

**Seam.** `serializeState` / `parseStateExport` in `src/io/json.ts` and `RunwayStore.replaceState` are the persistence boundary. A sync engine can:

- version records with stable ids already stored in SQLite
- encrypt export blobs client-side
- merge overlay scenarios by id without mutating Base
- apply the merged `WorkspaceState` through `replaceState`

Keep the HTTP UI bound to `127.0.0.1` until a deliberate sync transport exists.

## 6. Accrual-basis VAT, partial exemption, and credit carry rules

**Why it is hard.** Version 1 recognises VAT on the cash date, settles each period in full after a lag, and uses one reporting currency. Many jurisdictions use invoice/accrual VAT, partial exemption, annual adjustments, and credits that carry forward instead of being refunded in cash.

**Seam.** `computeVatLedger` in `src/engine/vat.ts` receives dated liability deltas and returns settlements plus end-of-day liability. A richer VAT policy can replace or wrap that function:

- accrue on invoice date rather than cash date
- carry credits instead of refunding
- split recoverable vs irrecoverable input VAT

`simulateRunway` already separates gross cash from net-of-VAT cash, so a new settlement policy can land without changing salary-runway definitions.
