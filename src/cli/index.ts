#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { compareScenarios, simulateRunway } from "../engine/index.js";
import { parseBalanceCsv, parseCashItemCsv, parseStateExport, seedDemo, serializeState } from "../io/index.js";
import { RunwayStore } from "../storage/index.js";
import { startServer } from "../web/server.js";
import { formatComparison, formatSimulation } from "./format.js";

const DEFAULT_DB = process.env.RUNWAY_SIM_DB ?? resolve(process.cwd(), "data", "runway.sqlite");

function usage(): string {
  return `runway-sim — local-first cash-flow, VAT timing, and salary runway simulator

Usage:
  runway-sim init [--db <path>]
  runway-sim seed-demo [--db <path>]
  runway-sim simulate [--db <path>] [--scenario <name>] [--months 18] [--start YYYY-MM-DD] [--json]
  runway-sim compare <scenarioA> <scenarioB> [--db <path>] [--months 18] [--json]
  runway-sim export [--db <path>] [--out <file>]
  runway-sim import <file> [--db <path>]
  runway-sim import-csv <file> --kind balances|items [--db <path>]
  runway-sim serve [--db <path>] [--port 3456]
`;
}

function openStore(dbPath: string): RunwayStore {
  return new RunwayStore(dbPath);
}

async function main(argv: string[]): Promise<number> {
  const command = argv[0];
  if (!command || command === "-h" || command === "--help") {
    process.stdout.write(usage());
    return command ? 0 : 1;
  }

  if (command === "init") {
    const { values } = parseArgs({
      args: argv.slice(1),
      options: { db: { type: "string" } },
    });
    const dbPath = values.db ?? DEFAULT_DB;
    const store = openStore(dbPath);
    store.close();
    process.stdout.write(`Initialized ${dbPath}\n`);
    return 0;
  }

  if (command === "seed-demo") {
    const { values } = parseArgs({
      args: argv.slice(1),
      options: { db: { type: "string" } },
    });
    const dbPath = values.db ?? DEFAULT_DB;
    const store = openStore(dbPath);
    seedDemo(store);
    store.close();
    process.stdout.write(`Loaded demo dataset into ${dbPath}\n`);
    return 0;
  }

  if (command === "simulate") {
    const { values } = parseArgs({
      args: argv.slice(1),
      options: {
        db: { type: "string" },
        scenario: { type: "string" },
        months: { type: "string" },
        start: { type: "string" },
        json: { type: "boolean", default: false },
      },
    });
    const store = openStore(values.db ?? DEFAULT_DB);
    try {
      const partial = {
        months: values.months ? Number(values.months) : 18,
        ...(values.scenario ? { scenarioName: values.scenario } : {}),
        ...(values.start ? { startDate: values.start } : {}),
      };
      const result = simulateRunway(store.toSimulationInput(store.defaultOptions(partial)));
      if (values.json) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        process.stdout.write(formatSimulation(result));
      }
    } finally {
      store.close();
    }
    return 0;
  }

  if (command === "compare") {
    const { values, positionals } = parseArgs({
      args: argv.slice(1),
      allowPositionals: true,
      options: {
        db: { type: "string" },
        months: { type: "string" },
        start: { type: "string" },
        json: { type: "boolean", default: false },
      },
    });
    if (positionals.length < 2) {
      throw new Error("compare requires two scenario names");
    }
    const store = openStore(values.db ?? DEFAULT_DB);
    try {
      const partial = {
        months: values.months ? Number(values.months) : 18,
        ...(values.start ? { startDate: values.start } : {}),
      };
      const comparison = compareScenarios(store.toSimulationInput(store.defaultOptions(partial)), [
        positionals[0]!,
        positionals[1]!,
      ]);
      if (values.json) {
        process.stdout.write(`${JSON.stringify(comparison, null, 2)}\n`);
      } else {
        process.stdout.write(formatComparison(comparison));
      }
    } finally {
      store.close();
    }
    return 0;
  }

  if (command === "export") {
    const { values } = parseArgs({
      args: argv.slice(1),
      options: {
        db: { type: "string" },
        out: { type: "string" },
      },
    });
    const store = openStore(values.db ?? DEFAULT_DB);
    try {
      const payload = serializeState(store.getState());
      if (values.out) {
        writeFileSync(values.out, payload, "utf8");
        process.stdout.write(`Wrote ${values.out}\n`);
      } else {
        process.stdout.write(payload);
      }
    } finally {
      store.close();
    }
    return 0;
  }

  if (command === "import") {
    const { values, positionals } = parseArgs({
      args: argv.slice(1),
      allowPositionals: true,
      options: { db: { type: "string" } },
    });
    const file = positionals[0];
    if (!file) throw new Error("import requires a JSON file path");
    const store = openStore(values.db ?? DEFAULT_DB);
    try {
      const parsed = parseStateExport(JSON.parse(readFileSync(file, "utf8")));
      store.replaceState(parsed);
      process.stdout.write(`Imported state into ${store.path}\n`);
    } finally {
      store.close();
    }
    return 0;
  }

  if (command === "import-csv") {
    const { values, positionals } = parseArgs({
      args: argv.slice(1),
      allowPositionals: true,
      options: {
        db: { type: "string" },
        kind: { type: "string" },
      },
    });
    const file = positionals[0];
    if (!file) throw new Error("import-csv requires a CSV file path");
    if (values.kind !== "balances" && values.kind !== "items") {
      throw new Error("--kind must be balances or items");
    }
    const store = openStore(values.db ?? DEFAULT_DB);
    try {
      const text = readFileSync(file, "utf8");
      if (values.kind === "balances") {
        const parsed = parseBalanceCsv(text);
        if (parsed.errors.length > 0) {
          throw new Error(parsed.errors.join("\n"));
        }
        for (const row of parsed.rows) {
          store.upsertAccount(row);
        }
        process.stdout.write(`Imported ${parsed.rows.length} balance snapshot(s)\n`);
      } else {
        const parsed = parseCashItemCsv(text);
        if (parsed.errors.length > 0) {
          throw new Error(parsed.errors.join("\n"));
        }
        for (const row of parsed.rows) {
          store.upsertCashItem(row);
        }
        process.stdout.write(`Imported ${parsed.rows.length} cash item(s)\n`);
      }
    } finally {
      store.close();
    }
    return 0;
  }

  if (command === "serve") {
    const { values } = parseArgs({
      args: argv.slice(1),
      options: {
        db: { type: "string" },
        port: { type: "string" },
      },
    });
    const dbPath = values.db ?? DEFAULT_DB;
    const port = values.port ? Number(values.port) : 3456;
    const store = openStore(dbPath);
    await startServer({ store, port, host: "127.0.0.1" });
    return 0;
  }

  process.stderr.write(`Unknown command: ${command}\n\n${usage()}`);
  return 1;
}

main(process.argv.slice(2)).then(
  (code) => {
    if (code !== 0) process.exitCode = code;
  },
  (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  },
);
