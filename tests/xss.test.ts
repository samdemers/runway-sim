import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { seedDemo } from "../src/io/seed.js";
import { RunwayStore } from "../src/storage/store.js";
import {
  escapeHtml,
  renderAccountList,
  renderCashItemList,
  renderChartSvg,
  renderCompareToggles,
  renderFxList,
  renderScenarioList,
  renderScenarioOptions,
  renderWorkspaceLists,
} from "../src/web/html.js";
import { createAppServer } from "../src/web/server.js";

const HOSTILE = `<img src=x onerror=alert(1)>`;
const HOSTILE_ATTR = `" onclick="alert(1)`;

describe("HTML escaping", () => {
  it("escapes markup and attribute delimiters", () => {
    assert.equal(
      escapeHtml(HOSTILE),
      "&lt;img src=x onerror=alert(1)&gt;",
    );
    assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
  });
});

describe("stored XSS rendering", () => {
  it("renders hostile SQLite values as escaped plain text", async () => {
    const db = join(mkdtempSync(join(tmpdir(), "runway-xss-")), "runway.sqlite");
    const store = new RunwayStore(db);
    seedDemo(store);

    store.upsertAccount({
      id: `acct-${HOSTILE_ATTR}`,
      name: HOSTILE,
      currency: "EUR",
      verifiedBalanceMinor: 100,
      snapshotDate: "2027-01-01",
    });
    store.upsertFxRate({
      id: `fx-${HOSTILE_ATTR}`,
      baseCurrency: "USD",
      quoteCurrency: "EUR",
      rate: 0.91,
      effectiveDate: "2027-01-01",
    });
    store.upsertScenario({
      id: `scn-${HOSTILE_ATTR}`,
      name: HOSTILE,
      description: HOSTILE,
    });
    store.upsertCashItem({
      id: `item-${HOSTILE_ATTR}`,
      name: HOSTILE,
      kind: "expense",
      currency: "EUR",
      amountNetMinor: 1000,
      vatRate: 0,
      recurrence: "once",
      startDate: "2027-01-01",
      confidence: "confirmed",
    });

    const state = store.getState();
    const lists = renderWorkspaceLists(state);
    const rendered = [
      lists.accounts,
      lists.fxRates,
      lists.cashItems,
      lists.scenarios,
      renderAccountList(state.accounts),
      renderFxList(state.fxRates),
      renderCashItemList(state.cashItems),
      renderScenarioList(state.scenarios),
      renderScenarioOptions(state.scenarios),
      renderCompareToggles(state.scenarios, HOSTILE, [HOSTILE]),
      renderChartSvg([{ name: HOSTILE, points: [{ value: 1 }, { value: 2 }] }]),
    ].join("\n");

    assert.equal(rendered.includes(HOSTILE), false);
    assert.equal(rendered.includes("<img"), false);
    assert.equal(rendered.includes("onerror=alert(1)"), true);
    assert.match(rendered, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.equal(rendered.includes(HOSTILE_ATTR), false);
    assert.match(rendered, /&quot; onclick=&quot;alert\(1\)/);

    const server = createAppServer(store);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert.ok(address && typeof address === "object");
    try {
      const html = await fetch(`http://127.0.0.1:${address.port}/html.js`);
      assert.equal(html.status, 200);
      const source = await html.text();
      assert.match(source, /escapeHtml/);
      const app = await fetch(`http://127.0.0.1:${address.port}/app.js`);
      const appSource = await app.text();
      assert.match(appSource, /from "\.\/html\.js"/);
      assert.equal(appSource.includes("${account.name}"), false);
      assert.equal(appSource.includes("${scenario.name}"), false);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
      store.close();
    }
  });
});
