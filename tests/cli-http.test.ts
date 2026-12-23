import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createAppServer } from "../src/web/server.js";
import { RunwayStore } from "../src/storage/store.js";
import { seedDemo } from "../src/io/seed.js";

const cli = join(process.cwd(), "dist", "cli", "index.js");

function runCli(args: string[], db: string) {
  return spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", cli, ...args, "--db", db], {
    encoding: "utf8",
  });
}

describe("CLI commands", () => {
  it("inits, seeds, simulates, compares, exports, and imports", () => {
    const dir = mkdtempSync(join(tmpdir(), "runway-cli-"));
    const db = join(dir, "runway.sqlite");
    const init = runCli(["init"], db);
    assert.equal(init.status, 0, init.stderr);

    const seed = runCli(["seed-demo"], db);
    assert.equal(seed.status, 0, seed.stderr);

    const sim = runCli(["simulate", "--months", "6"], db);
    assert.equal(sim.status, 0, sim.stderr);
    assert.match(sim.stdout, /Payable salaries:/);
    assert.match(sim.stdout, /Cash trough/);

    const json = runCli(["simulate", "--months", "3", "--json"], db);
    assert.equal(json.status, 0, json.stderr);
    const parsed = JSON.parse(json.stdout) as { metrics: { payableSalaries: number } };
    assert.equal(typeof parsed.metrics.payableSalaries, "number");

    const compare = runCli(["compare", "Base", "Hire contractor", "--months", "6"], db);
    assert.equal(compare.status, 0, compare.stderr);
    assert.match(compare.stdout, /Hire contractor/);

    const exported = join(dir, "state.json");
    const exp = spawnSync(
      process.execPath,
      ["--disable-warning=ExperimentalWarning", cli, "export", "--db", db, "--out", exported],
      { encoding: "utf8" },
    );
    assert.equal(exp.status, 0, exp.stderr);

    const db2 = join(dir, "copy.sqlite");
    const init2 = runCli(["init"], db2);
    assert.equal(init2.status, 0, init2.stderr);
    const imp = spawnSync(
      process.execPath,
      ["--disable-warning=ExperimentalWarning", cli, "import", exported, "--db", db2],
      { encoding: "utf8" },
    );
    assert.equal(imp.status, 0, imp.stderr);

    const csv = join(dir, "balances.csv");
    writeFileSync(csv, "name,currency,balance,snapshot_date\nPetty,EUR,12.00,2027-01-01\n");
    const csvImp = spawnSync(
      process.execPath,
      ["--disable-warning=ExperimentalWarning", cli, "import-csv", csv, "--kind", "balances", "--db", db],
      { encoding: "utf8" },
    );
    assert.equal(csvImp.status, 0, csvImp.stderr);
  });
});

describe("local HTTP API", () => {
  it("serves health, state, simulate, compare, and mutations", async () => {
    const db = join(mkdtempSync(join(tmpdir(), "runway-http-")), "runway.sqlite");
    const store = new RunwayStore(db);
    seedDemo(store);
    const server = createAppServer(store);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const base = `http://127.0.0.1:${address.port}`;

    try {
      const health = await fetch(`${base}/api/health`);
      assert.equal(health.status, 200);

      const ui = await fetch(`${base}/`);
      assert.equal(ui.status, 200);
      const html = await ui.text();
      assert.match(html, /runway-sim/);
      assert.doesNotMatch(html, /https?:\/\/cdn/);

      const sim = await fetch(`${base}/api/simulate?months=4&scenario=Base`);
      assert.equal(sim.status, 200);
      const simBody = (await sim.json()) as { metrics: { troughDate: string } };
      assert.ok(simBody.metrics.troughDate);

      const compare = await fetch(`${base}/api/compare?months=4&scenarios=Base,Lose%20retainer`);
      assert.equal(compare.status, 200);

      const created = await fetch(`${base}/api/accounts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Petty cash",
          currency: "EUR",
          verifiedBalanceMinor: 5000,
          snapshotDate: "2027-01-01",
        }),
      });
      assert.equal(created.status, 200);

      const state = await fetch(`${base}/api/state`);
      const workspace = (await state.json()) as { accounts: Array<{ name: string }> };
      assert.equal(workspace.accounts.some((account) => account.name === "Petty cash"), true);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
      store.close();
    }
  });
});
