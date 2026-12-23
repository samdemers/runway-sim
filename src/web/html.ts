import type { Account, CashItem, FxRate, Scenario, SimulationResult, WorkspaceState } from "../types.js";

export function escapeHtml(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatMoney(minor: number, currency: string): string {
  const digits = currency === "JPY" ? 0 : 2;
  const amount = (minor / 10 ** digits).toFixed(digits);
  return `${amount} ${currency}`;
}

export function renderScenarioOptions(scenarios: Scenario[]): string {
  return scenarios
    .map(
      (scenario) =>
        `<option value="${escapeHtml(scenario.name)}">${escapeHtml(scenario.name)}</option>`,
    )
    .join("");
}

export function renderScenarioIdOptions(scenarios: Scenario[]): string {
  return scenarios
    .map(
      (scenario) =>
        `<option value="${escapeHtml(scenario.id)}">${escapeHtml(scenario.name)}</option>`,
    )
    .join("");
}

export function renderCompareToggles(
  scenarios: Scenario[],
  selectedName: string,
  previouslyChecked: string[],
): string {
  const previous = new Set(previouslyChecked);
  return scenarios
    .map((scenario) => {
      const checked =
        previous.size === 0
          ? scenario.isBase || scenario.name === selectedName
          : previous.has(scenario.name) || scenario.name === selectedName;
      return `<label class="inline"><input type="checkbox" data-compare="${escapeHtml(scenario.name)}" ${
        checked ? "checked" : ""
      } /> ${escapeHtml(scenario.name)}</label>`;
    })
    .join("");
}

export function renderCards(result: SimulationResult): string {
  const metrics = result.metrics;
  const currency = result.reportingCurrency;
  const cards: Array<[string, string]> = [
    ["Payable salaries", String(metrics.payableSalaries)],
    ["First uncovered salary", metrics.firstUncoveredSalaryDate || "None in horizon"],
    [
      "Lowest cash trough",
      `${formatMoney(metrics.troughNetOfVatMinor, currency)} on ${metrics.troughDate}`,
    ],
    ["Current net-of-VAT cash", formatMoney(metrics.openingNetOfVatCashMinor, currency)],
  ];
  return cards
    .map(
      ([label, value]) =>
        `<div class="card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`,
    )
    .join("");
}

export function renderMonthlyTable(result: SimulationResult): string {
  const currency = result.reportingCurrency;
  const rows = result.metrics.monthlyPostSalary
    .map((row) => {
      const balance = row.postSalaryNetOfVatMinor;
      const cls = balance !== null && balance < 0 ? "neg" : "";
      const balanceText = balance === null ? "—" : formatMoney(balance, currency);
      const covered = row.covered === null ? "—" : row.covered ? "yes" : "no";
      return `<tr>
        <td>${escapeHtml(row.month)}</td>
        <td>${escapeHtml(row.salaryPayDate || "—")}</td>
        <td class="${escapeHtml(cls)}">${escapeHtml(balanceText)}</td>
        <td>${escapeHtml(covered)}</td>
      </tr>`;
    })
    .join("");
  return `<thead><tr><th>Month</th><th>Pay date</th><th>Post-salary net cash</th><th>Covered</th></tr></thead><tbody>${rows}</tbody>`;
}

export function renderAccountList(accounts: Account[]): string {
  return accounts
    .map(
      (account) => `<li>
        <span>${escapeHtml(account.name)}: ${escapeHtml(formatMoney(account.verifiedBalanceMinor, account.currency))} @ ${escapeHtml(account.snapshotDate)}</span>
        <span>
          <button type="button" data-edit-account="${escapeHtml(account.id)}">Edit</button>
          <button type="button" data-del-account="${escapeHtml(account.id)}">Delete</button>
        </span>
      </li>`,
    )
    .join("");
}

export function renderFxList(rates: FxRate[]): string {
  return rates
    .map(
      (rate) => `<li>
        <span>${escapeHtml(rate.baseCurrency)}/${escapeHtml(rate.quoteCurrency)} ${escapeHtml(rate.rate)} from ${escapeHtml(rate.effectiveDate)}</span>
        <span>
          <button type="button" data-edit-fx="${escapeHtml(rate.id)}">Edit</button>
          <button type="button" data-del-fx="${escapeHtml(rate.id)}">Delete</button>
        </span>
      </li>`,
    )
    .join("");
}

export function renderCashItemList(items: CashItem[]): string {
  return items
    .map(
      (item) => `<li>
        <span>${item.enabled ? "" : "[off] "}${escapeHtml(item.name)} · ${escapeHtml(item.kind)} · ${escapeHtml(item.overlayMode)} · ${escapeHtml(item.confidence)}</span>
        <span>
          <button type="button" data-toggle-item="${escapeHtml(item.id)}">${item.enabled ? "Disable" : "Enable"}</button>
          <button type="button" data-edit-item="${escapeHtml(item.id)}">Edit</button>
          <button type="button" data-del-item="${escapeHtml(item.id)}">Delete</button>
        </span>
      </li>`,
    )
    .join("");
}

export function renderScenarioList(scenarios: Scenario[]): string {
  return scenarios
    .map(
      (scenario) => `<li>
        <span>${escapeHtml(scenario.name)}${scenario.isBase ? " (base)" : ""}</span>
        ${
          scenario.isBase
            ? ""
            : `<button type="button" data-del-scenario="${escapeHtml(scenario.id)}">Delete</button>`
        }
      </li>`,
    )
    .join("");
}

export function renderChartSvg(
  series: Array<{ name: string; points: Array<{ value: number }> }>,
): string {
  const values = series.flatMap((item) => item.points.map((point) => point.value));
  values.push(0);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const width = 900;
  const height = 280;
  const pad = 36;
  const legendTop = 18 + series.length * 14;
  const span = Math.max(1, max - min);
  const x = (index: number, count: number) => pad + (index / Math.max(1, count - 1)) * (width - pad * 2);
  const y = (value: number) => height - pad - ((value - min) / span) * (height - pad - legendTop);
  const colors = ["#0f6e56", "#1d4e89", "#9b2c2c", "#8a5a00", "#5b3a8c"];
  const zeroY = y(0);
  const paths = series
    .map((item, idx) => {
      const d = item.points
        .map((point, index) => `${index === 0 ? "M" : "L"}${x(index, item.points.length)},${y(point.value)}`)
        .join(" ");
      return `<path d="${d}" fill="none" stroke="${colors[idx % colors.length]}" stroke-width="2" />`;
    })
    .join("");
  const legend = series
    .map(
      (item, idx) =>
        `<text x="${pad}" y="${16 + idx * 14}" fill="${colors[idx % colors.length]}" font-size="12">${escapeHtml(item.name)}</text>`,
    )
    .join("");
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Cash flow curve">
      <line x1="${pad}" y1="${zeroY}" x2="${width - pad}" y2="${zeroY}" stroke="#9b2c2c" stroke-dasharray="4 4" />
      ${paths}
      ${legend}
    </svg>`;
}

export function renderWorkspaceLists(state: WorkspaceState): {
  accounts: string;
  fxRates: string;
  cashItems: string;
  scenarios: string;
} {
  return {
    accounts: renderAccountList(state.accounts),
    fxRates: renderFxList(state.fxRates),
    cashItems: renderCashItemList(state.cashItems),
    scenarios: renderScenarioList(state.scenarios),
  };
}
