# runway-sim

Local-first cash-flow, VAT timing, and salary runway simulator for solo founders and small companies.

The tool stores a plan in a SQLite file, projects cash day by day, and reports how many monthly salaries can be paid before net-of-VAT cash goes negative. It runs entirely offline: no bank APIs, no live FX feeds, and no hosted services.

## Requirements

- Node.js 22 or newer
- A writable directory for the SQLite database

No Docker, database server, or network access is required.

## Quickstart

```bash
npm install
npm run build
node bin/runway-sim.mjs init
node bin/runway-sim.mjs seed-demo
node bin/runway-sim.mjs simulate --months 18
node bin/runway-sim.mjs serve --port 3456
```

Open [http://127.0.0.1:3456](http://127.0.0.1:3456). The demo dataset is a multi-currency solo-founder plan with VAT lag, salary timing, and overlay scenarios.

Default database path: `./data/runway.sqlite` (override with `--db` or `RUNWAY_SIM_DB`).

## Financial model

### Cash and currencies

Amounts are stored as integer minor units. Each account has a verified balance snapshot. Opening cash is the sum of those snapshots converted into the VAT reporting currency with user-managed FX rates.

FX rates are offline and date-versioned. Conversion uses the latest rate effective on or before the cash date. Direct and inverse pairs are supported. There is no live FX lookup.

### Cash items

A cash item is income, expense, or tax. Amounts are **net of VAT**. Recurrence is once, weekly, monthly, quarterly, or annual. `paymentLagDays` shifts the cash date after the accrual/invoice date, so a January invoice with a 14-day lag hits cash in mid-January or later.

Confidence tiers:

- `confirmed` and `likely` are included in the default simulation
- `upside` is stored and can be included by the library API, but is excluded from the default CLI/UI runway

### VAT ledger and timing lag

VAT is recognised on the cash date:

- income increases output VAT (cash in = net + VAT)
- expenses increase input VAT (cash out = net + VAT)

Outstanding VAT liability is:

```
opening liability + output VAT − input VAT − settlements
```

A positive liability is VAT owed. A negative liability is a reclaimable credit.

Settlement follows the configured cadence (monthly, quarterly, or annual). On `period end + settlementLagDays`, the simulator pays or refunds the liability that belongs to that period. VAT collected after the period end stays outstanding until the next settlement.

**Gross cash** is bank cash, including VAT collected but not yet remitted.

**Net-of-VAT cash** is `gross cash − outstanding VAT liability`. Runway metrics use net-of-VAT cash so VAT sitting in the account does not create false runway. Input VAT already paid but not yet reclaimed increases net-of-VAT cash relative to gross cash.

### Split salary and payroll-tax timing

A salary plan posts two cash outflows:

- **net payout** on `salaryPayDay`
- **payroll/employer tax** on `taxRemittanceDay` in the month given by `taxRemittanceMonthOffset` (1 = the following month)

Salary cash is not subject to VAT in this model. Gross salary is stored for reference; cash uses the net payout and the remittance amount.

### Salary runway semantics

A salary date is **covered** when end-of-day net-of-VAT cash is greater than or equal to zero after that day's postings.

- **Payable salaries**: consecutive covered salary dates from the start of the horizon until the first uncovered date
- **First uncovered salary**: the first salary pay date whose end-of-day net-of-VAT cash is negative
- **Cash trough**: lowest net-of-VAT balance and its date
- **Monthly post-salary series**: net-of-VAT cash on the last salary date of each month
- **Monthly new revenue needed**: after runway ends, the monthly amount implied by the subsequent burn and any ending deficit

If every salary in the horizon is covered, monthly new revenue needed is zero.

### Scenarios

`Base` is the unmodified plan. Overlay scenarios can:

- **add** items
- **override** a Base item
- **disable** a Base item

Overlays never mutate Base records. `compare` runs Base and the named overlays and diffs runway length, trough, and monthly post-salary balances.

## CLI

```bash
runway-sim init [--db path]
runway-sim seed-demo [--db path]
runway-sim simulate [--scenario name] [--months 18] [--start YYYY-MM-DD] [--json]
runway-sim compare <scenarioA> <scenarioB> [--months 18] [--json]
runway-sim export [--out file.json]
runway-sim import file.json
runway-sim import-csv file.csv --kind balances|items
runway-sim serve [--port 3456]
```

Balance CSV columns: `name,currency,balance,snapshot_date` (`balance` in major units).

Cash-item CSV columns: `name,kind,amount_net,currency,start_date` plus optional `vat_rate,recurrence,end_date,payment_lag_days,confidence,id`.

JSON export/import is a full-state snapshot and is idempotent when records keep stable ids.

## Library

```ts
import { RunwayStore, simulateRunway, compareScenarios, computeVatLedger } from "runway-sim";

const store = new RunwayStore("./data/runway.sqlite");
const input = store.toSimulationInput(store.defaultOptions({ months: 18, scenarioName: "Base" }));
const result = simulateRunway(input);
const comparison = compareScenarios(input, ["Base", "Hire contractor"]);
store.close();
```

`simulateRunway`, `compareScenarios`, and `computeVatLedger` are pure: they perform no I/O. `RunwayStore` owns SQLite persistence. That split is the embedding seam for other applications.

## Web UI

`runway-sim serve` binds to `127.0.0.1` and serves a local interface with:

- runway headline cards
- an inline SVG cash-flow curve (scenario comparison, zero line, gross vs net-of-VAT toggle)
- monthly post-salary table
- forms to add, edit, and toggle accounts, cash items, FX rates, and scenarios

Static assets are local. The UI does not load fonts or scripts from a CDN.

## Tests

```bash
npm run build
npm test
npx tsc --noEmit
```

## Bare-metal / systemd

Build on the host, copy the repository to `/opt/runway-sim`, create a `runway-sim` user, and install the unit file:

```bash
sudo mkdir -p /var/lib/runway-sim
sudo cp deploy/runway-sim.service /etc/systemd/system/runway-sim.service
sudo systemctl daemon-reload
sudo systemctl enable --now runway-sim
```

The sample unit runs `serve` on port 3456 and stores the database at `/var/lib/runway-sim/runway.sqlite`. Adjust paths if Node is not at `/usr/bin/node`. A reverse proxy can terminate TLS; the process itself speaks HTTP on localhost.

## Open challenges

See [docs/CHALLENGES.md](docs/CHALLENGES.md) for the technical problems left open on purpose, with the code seams where each one should plug in.

## License

MIT. See [LICENSE](LICENSE).
