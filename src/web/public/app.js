const state = {
  workspace: null,
  simulation: null,
  comparison: null,
};

const $ = (id) => document.getElementById(id);

function money(minor, currency) {
  const digits = currency === "JPY" ? 0 : 2;
  const value = (minor / 10 ** digits).toFixed(digits);
  return `${value} ${currency}`;
}

function setStatus(message) {
  $("status").textContent = message;
}

async function api(path, options) {
  const response = await fetch(path, options);
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(data?.error || data?.errors?.join("; ") || response.statusText);
  }
  return data;
}

function selectedScenario() {
  return $("scenario").value || "Base";
}

function selectedMonths() {
  return Number($("months").value || 18);
}

function showGross() {
  return $("cash-mode").checked;
}

async function loadAll() {
  state.workspace = await api("/api/state");
  fillScenarioControls();
  fillVatForm();
  renderLists();
  await refreshSimulation();
}

function checkedCompareNames() {
  return [...document.querySelectorAll("[data-compare]:checked")].map((el) => el.dataset.compare);
}

function fillScenarioControls() {
  const scenarios = state.workspace.scenarios;
  const current = selectedScenario();
  const previous = new Set(checkedCompareNames());
  $("scenario").innerHTML = scenarios
    .map((scenario) => `<option value="${scenario.name}">${scenario.name}</option>`)
    .join("");
  if (scenarios.some((scenario) => scenario.name === current)) {
    $("scenario").value = current;
  }
  $("item-scenario").innerHTML = scenarios
    .map((scenario) => `<option value="${scenario.id}">${scenario.name}</option>`)
    .join("");
  const selected = selectedScenario();
  $("compare-toggles").innerHTML = scenarios
    .map((scenario) => {
      const checked =
        previous.size === 0
          ? scenario.isBase || scenario.name === selected
          : previous.has(scenario.name) || scenario.name === selected;
      return `<label class="inline"><input type="checkbox" data-compare="${scenario.name}" ${
        checked ? "checked" : ""
      } /> ${scenario.name}</label>`;
    })
    .join("");
}

function fillVatForm() {
  const vat = state.workspace.vatSettings;
  const form = $("vat-form");
  form.reportingCurrency.value = vat.reportingCurrency;
  form.settlementCadence.value = vat.settlementCadence;
  form.settlementLagDays.value = vat.settlementLagDays;
  form.openingVat.value = (vat.openingVatLiabilityMinor / 100).toFixed(2);
}

async function refreshSimulation() {
  const months = selectedMonths();
  const scenario = selectedScenario();
  state.simulation = await api(`/api/simulate?scenario=${encodeURIComponent(scenario)}&months=${months}`);
  const names = [...document.querySelectorAll("[data-compare]:checked")].map((el) => el.dataset.compare);
  const compareNames = names.length ? names : [scenario];
  state.comparison = await api(
    `/api/compare?scenarios=${encodeURIComponent(compareNames.join(","))}&months=${months}`,
  );
  renderCards();
  renderChart();
  renderMonthly();
  setStatus(`Simulated ${scenario} over ${months} months.`);
}

function renderCards() {
  const sim = state.simulation;
  const m = sim.metrics;
  const ccy = sim.reportingCurrency;
  const cards = [
    ["Payable salaries", String(m.payableSalaries)],
    ["First uncovered salary", m.firstUncoveredSalaryDate || "None in horizon"],
    ["Lowest cash trough", `${money(m.troughNetOfVatMinor, ccy)} on ${m.troughDate}`],
    ["Current net-of-VAT cash", money(m.openingNetOfVatCashMinor, ccy)],
  ];
  $("cards").innerHTML = cards
    .map(([label, value]) => `<div class="card"><span>${label}</span><strong>${value}</strong></div>`)
    .join("");
}

function seriesFor(result) {
  const gross = showGross();
  return result.daily.map((row) => ({
    date: row.date,
    value: gross ? row.grossCashMinor : row.netOfVatCashMinor,
  }));
}

function renderChart() {
  const comparison = state.comparison;
  const names = Object.keys(comparison.results);
  const series = names.map((name) => ({ name, points: seriesFor(comparison.results[name]) }));
  const values = series.flatMap((item) => item.points.map((point) => point.value));
  values.push(0);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const width = 900;
  const height = 280;
  const pad = 36;
  const legendTop = 18 + series.length * 14;
  const span = Math.max(1, max - min);
  const x = (index, count) => pad + (index / Math.max(1, count - 1)) * (width - pad * 2);
  const y = (value) => height - pad - ((value - min) / span) * (height - pad - legendTop);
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
        `<text x="${pad}" y="${16 + idx * 14}" fill="${colors[idx % colors.length]}" font-size="12">${item.name}</text>`,
    )
    .join("");
  $("chart").innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Cash flow curve">
      <line x1="${pad}" y1="${zeroY}" x2="${width - pad}" y2="${zeroY}" stroke="#9b2c2c" stroke-dasharray="4 4" />
      ${paths}
      ${legend}
    </svg>
  `;
}

function renderMonthly() {
  const sim = state.simulation;
  const ccy = sim.reportingCurrency;
  const rows = sim.metrics.monthlyPostSalary
    .map((row) => {
      const bal = row.postSalaryNetOfVatMinor;
      const cls = bal !== null && bal < 0 ? "neg" : "";
      return `<tr>
        <td>${row.month}</td>
        <td>${row.salaryPayDate || "—"}</td>
        <td class="${cls}">${bal === null ? "—" : money(bal, ccy)}</td>
        <td>${row.covered === null ? "—" : row.covered ? "yes" : "no"}</td>
      </tr>`;
    })
    .join("");
  $("monthly").innerHTML = `<thead><tr><th>Month</th><th>Pay date</th><th>Post-salary net cash</th><th>Covered</th></tr></thead><tbody>${rows}</tbody>`;
}

function renderLists() {
  const ws = state.workspace;
  $("account-list").innerHTML = ws.accounts
    .map(
      (account) => `<li>
        <span>${account.name}: ${money(account.verifiedBalanceMinor, account.currency)} @ ${account.snapshotDate}</span>
        <span>
          <button type="button" data-edit-account="${account.id}">Edit</button>
          <button type="button" data-del-account="${account.id}">Delete</button>
        </span>
      </li>`,
    )
    .join("");
  $("fx-list").innerHTML = ws.fxRates
    .map(
      (rate) => `<li>
        <span>${rate.baseCurrency}/${rate.quoteCurrency} ${rate.rate} from ${rate.effectiveDate}</span>
        <span>
          <button type="button" data-edit-fx="${rate.id}">Edit</button>
          <button type="button" data-del-fx="${rate.id}">Delete</button>
        </span>
      </li>`,
    )
    .join("");
  $("item-list").innerHTML = ws.cashItems
    .map(
      (item) => `<li>
        <span>${item.enabled ? "" : "[off] "}${item.name} · ${item.kind} · ${item.overlayMode} · ${item.confidence}</span>
        <span>
          <button type="button" data-toggle-item="${item.id}">${item.enabled ? "Disable" : "Enable"}</button>
          <button type="button" data-edit-item="${item.id}">Edit</button>
          <button type="button" data-del-item="${item.id}">Delete</button>
        </span>
      </li>`,
    )
    .join("");
  $("scenario-list").innerHTML = ws.scenarios
    .map(
      (scenario) => `<li>
        <span>${scenario.name}${scenario.isBase ? " (base)" : ""}</span>
        ${scenario.isBase ? "" : `<button type="button" data-del-scenario="${scenario.id}">Delete</button>`}
      </li>`,
    )
    .join("");
}

function formValue(form, name) {
  return form.elements[name].value;
}

document.addEventListener("click", async (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  try {
    if (target.dataset.delAccount) {
      await api(`/api/accounts/${target.dataset.delAccount}`, { method: "DELETE" });
      await loadAll();
    }
    if (target.dataset.delFx) {
      await api(`/api/fx-rates/${target.dataset.delFx}`, { method: "DELETE" });
      await loadAll();
    }
    if (target.dataset.delItem) {
      await api(`/api/cash-items/${target.dataset.delItem}`, { method: "DELETE" });
      await loadAll();
    }
    if (target.dataset.delScenario) {
      await api(`/api/scenarios/${target.dataset.delScenario}`, { method: "DELETE" });
      await loadAll();
    }
    if (target.dataset.toggleItem) {
      const item = state.workspace.cashItems.find((row) => row.id === target.dataset.toggleItem);
      await api("/api/cash-items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...item, enabled: !item.enabled }),
      });
      await loadAll();
    }
    if (target.dataset.editAccount) {
      const account = state.workspace.accounts.find((row) => row.id === target.dataset.editAccount);
      const form = $("account-form");
      form.id.value = account.id;
      form.name.value = account.name;
      form.currency.value = account.currency;
      form.balance.value = (account.verifiedBalanceMinor / 100).toFixed(2);
      form.snapshotDate.value = account.snapshotDate;
    }
    if (target.dataset.editFx) {
      const rate = state.workspace.fxRates.find((row) => row.id === target.dataset.editFx);
      const form = $("fx-form");
      form.id.value = rate.id;
      form.baseCurrency.value = rate.baseCurrency;
      form.quoteCurrency.value = rate.quoteCurrency;
      form.rate.value = rate.rate;
      form.effectiveDate.value = rate.effectiveDate;
    }
    if (target.dataset.editItem) {
      const item = state.workspace.cashItems.find((row) => row.id === target.dataset.editItem);
      const form = $("item-form");
      form.id.value = item.id;
      form.name.value = item.name;
      form.kind.value = item.kind;
      form.currency.value = item.currency;
      form.amount.value = (item.amountNetMinor / 100).toFixed(2);
      form.vatRate.value = item.vatRate;
      form.recurrence.value = item.recurrence;
      form.startDate.value = item.startDate;
      form.endDate.value = item.endDate || "";
      form.paymentLagDays.value = item.paymentLagDays;
      form.confidence.value = item.confidence;
      form.scenarioId.value = item.scenarioId || "";
      form.overlayMode.value = item.overlayMode;
      form.targetItemId.value = item.targetItemId || "";
      form.enabled.checked = item.enabled;
    }
  } catch (error) {
    setStatus(error.message);
  }
});

$("refresh").addEventListener("click", () => refreshSimulation().catch((error) => setStatus(error.message)));
$("scenario").addEventListener("change", () => {
  fillScenarioControls();
  refreshSimulation().catch((error) => setStatus(error.message));
});
$("months").addEventListener("change", () => refreshSimulation().catch((error) => setStatus(error.message)));
$("cash-mode").addEventListener("change", () => renderChart());
$("compare-toggles").addEventListener("change", () => refreshSimulation().catch((error) => setStatus(error.message)));

$("account-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  try {
    await api("/api/accounts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: formValue(form, "id") || undefined,
        name: formValue(form, "name"),
        currency: formValue(form, "currency"),
        verifiedBalanceMinor: Math.round(Number(formValue(form, "balance")) * 100),
        snapshotDate: formValue(form, "snapshotDate"),
      }),
    });
    form.reset();
    await loadAll();
  } catch (error) {
    setStatus(error.message);
  }
});

$("fx-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  try {
    await api("/api/fx-rates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: formValue(form, "id") || undefined,
        baseCurrency: formValue(form, "baseCurrency"),
        quoteCurrency: formValue(form, "quoteCurrency"),
        rate: Number(formValue(form, "rate")),
        effectiveDate: formValue(form, "effectiveDate"),
      }),
    });
    form.reset();
    await loadAll();
  } catch (error) {
    setStatus(error.message);
  }
});

$("item-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const overlayMode = formValue(form, "overlayMode");
  try {
    await api("/api/cash-items", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: formValue(form, "id") || undefined,
        name: formValue(form, "name"),
        kind: formValue(form, "kind"),
        currency: formValue(form, "currency"),
        amountNetMinor: Math.round(Number(formValue(form, "amount")) * 100),
        vatRate: Number(formValue(form, "vatRate") || 0),
        recurrence: formValue(form, "recurrence"),
        startDate: formValue(form, "startDate"),
        endDate: formValue(form, "endDate") || null,
        paymentLagDays: Number(formValue(form, "paymentLagDays") || 0),
        confidence: formValue(form, "confidence"),
        scenarioId: overlayMode === "base" ? formValue(form, "scenarioId") : formValue(form, "scenarioId"),
        overlayMode,
        targetItemId: formValue(form, "targetItemId") || null,
        enabled: form.enabled.checked,
      }),
    });
    form.reset();
    form.enabled.checked = true;
    await loadAll();
  } catch (error) {
    setStatus(error.message);
  }
});

$("scenario-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  try {
    await api("/api/scenarios", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: formValue(form, "name"),
        description: formValue(form, "description"),
        isBase: false,
      }),
    });
    form.reset();
    await loadAll();
  } catch (error) {
    setStatus(error.message);
  }
});

$("vat-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  try {
    await api("/api/vat-settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        reportingCurrency: formValue(form, "reportingCurrency"),
        settlementCadence: formValue(form, "settlementCadence"),
        settlementLagDays: Number(formValue(form, "settlementLagDays")),
        openingVatLiabilityMinor: Math.round(Number(formValue(form, "openingVat")) * 100),
      }),
    });
    await loadAll();
  } catch (error) {
    setStatus(error.message);
  }
});

loadAll().catch((error) => setStatus(error.message));
