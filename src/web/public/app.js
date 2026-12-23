import {
  renderAccountList,
  renderCards,
  renderCashItemList,
  renderChartSvg,
  renderCompareToggles,
  renderFxList,
  renderMonthlyTable,
  renderScenarioIdOptions,
  renderScenarioList,
  renderScenarioOptions,
} from "./html.js";

const state = {
  workspace: null,
  simulation: null,
  comparison: null,
};

const $ = (id) => document.getElementById(id);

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
  const previous = checkedCompareNames();
  $("scenario").innerHTML = renderScenarioOptions(scenarios);
  if (scenarios.some((scenario) => scenario.name === current)) {
    $("scenario").value = current;
  }
  $("item-scenario").innerHTML = renderScenarioIdOptions(scenarios);
  $("compare-toggles").innerHTML = renderCompareToggles(scenarios, selectedScenario(), previous);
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
  renderCardsView();
  renderChart();
  renderMonthly();
  setStatus(`Simulated ${scenario} over ${months} months.`);
}

function renderCardsView() {
  $("cards").innerHTML = renderCards(state.simulation);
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
  $("chart").innerHTML = renderChartSvg(series);
}

function renderMonthly() {
  $("monthly").innerHTML = renderMonthlyTable(state.simulation);
}

function renderLists() {
  const ws = state.workspace;
  $("account-list").innerHTML = renderAccountList(ws.accounts);
  $("fx-list").innerHTML = renderFxList(ws.fxRates);
  $("item-list").innerHTML = renderCashItemList(ws.cashItems);
  $("scenario-list").innerHTML = renderScenarioList(ws.scenarios);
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
