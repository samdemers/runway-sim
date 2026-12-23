import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { compareScenarios, simulateRunway } from "../engine/index.js";
import { parseBalanceCsv, parseCashItemCsv, parseStateExport, serializeState } from "../io/index.js";
import type { RunwayStore } from "../storage/store.js";
import type { CashItem, SalaryPlan } from "../types.js";

function resolvePublicDir(): string {
  const candidates = [
    fileURLToPath(new URL("./public", import.meta.url)),
    fileURLToPath(new URL("../../../dist/web/public", import.meta.url)),
    fileURLToPath(new URL("../../../src/web/public", import.meta.url)),
    fileURLToPath(new URL("../../src/web/public", import.meta.url)),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return candidates[0]!;
}

const PUBLIC_DIR = resolvePublicDir();

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
};

export interface ServerOptions {
  store: RunwayStore;
  port: number;
  host: string;
}

function send(res: ServerResponse, status: number, body: string, type = "application/json; charset=utf-8"): void {
  res.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store",
  });
  res.end(body);
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  send(res, status, `${JSON.stringify(payload)}\n`);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parseUrl(req: IncomingMessage): URL {
  return new URL(req.url ?? "/", "http://127.0.0.1");
}

function monthsParam(url: URL): number {
  const raw = url.searchParams.get("months");
  const months = raw ? Number(raw) : 18;
  if (!Number.isInteger(months) || months < 1 || months > 60) {
    throw new Error("months must be an integer between 1 and 60");
  }
  return months;
}

export function createAppServer(store: RunwayStore) {
  return createServer(async (req, res) => {
    try {
      const url = parseUrl(req);
      const method = req.method ?? "GET";

      if (url.pathname === "/api/health" && method === "GET") {
        sendJson(res, 200, { ok: true, schemaVersion: store.schemaVersion() });
        return;
      }

      if (url.pathname === "/api/state" && method === "GET") {
        sendJson(res, 200, store.getState());
        return;
      }

      if (url.pathname === "/api/simulate" && method === "GET") {
        const scenario = url.searchParams.get("scenario") ?? undefined;
        const start = url.searchParams.get("start") ?? undefined;
        const options = store.defaultOptions({
          months: monthsParam(url),
          ...(scenario ? { scenarioName: scenario } : {}),
          ...(start ? { startDate: start } : {}),
        });
        sendJson(res, 200, simulateRunway(store.toSimulationInput(options)));
        return;
      }

      if (url.pathname === "/api/compare" && method === "GET") {
        const names = (url.searchParams.get("scenarios") ?? "")
          .split(",")
          .map((name) => name.trim())
          .filter(Boolean);
        if (names.length === 0) {
          throw new Error("scenarios query parameter is required");
        }
        const start = url.searchParams.get("start") ?? undefined;
        const options = store.defaultOptions({
          months: monthsParam(url),
          ...(start ? { startDate: start } : {}),
        });
        sendJson(res, 200, compareScenarios(store.toSimulationInput(options), names));
        return;
      }

      if (url.pathname === "/api/export" && method === "GET") {
        send(res, 200, serializeState(store.getState()));
        return;
      }

      if (url.pathname === "/api/import" && method === "POST") {
        const body = JSON.parse(await readBody(req)) as unknown;
        store.replaceState(parseStateExport(body));
        sendJson(res, 200, store.getState());
        return;
      }

      if (url.pathname === "/api/accounts" && method === "POST") {
        const body = JSON.parse(await readBody(req)) as Parameters<RunwayStore["upsertAccount"]>[0];
        sendJson(res, 200, store.upsertAccount(body));
        return;
      }

      if (url.pathname.startsWith("/api/accounts/") && method === "DELETE") {
        store.deleteAccount(decodeURIComponent(url.pathname.slice("/api/accounts/".length)));
        sendJson(res, 200, { ok: true });
        return;
      }

      if (url.pathname === "/api/fx-rates" && method === "POST") {
        const body = JSON.parse(await readBody(req)) as Parameters<RunwayStore["upsertFxRate"]>[0];
        sendJson(res, 200, store.upsertFxRate(body));
        return;
      }

      if (url.pathname.startsWith("/api/fx-rates/") && method === "DELETE") {
        store.deleteFxRate(decodeURIComponent(url.pathname.slice("/api/fx-rates/".length)));
        sendJson(res, 200, { ok: true });
        return;
      }

      if (url.pathname === "/api/cash-items" && method === "POST") {
        const body = JSON.parse(await readBody(req)) as CashItem;
        sendJson(res, 200, store.upsertCashItem(body));
        return;
      }

      if (url.pathname.startsWith("/api/cash-items/") && method === "DELETE") {
        store.deleteCashItem(decodeURIComponent(url.pathname.slice("/api/cash-items/".length)));
        sendJson(res, 200, { ok: true });
        return;
      }

      if (url.pathname === "/api/salary-plans" && method === "POST") {
        const body = JSON.parse(await readBody(req)) as SalaryPlan;
        sendJson(res, 200, store.upsertSalaryPlan(body));
        return;
      }

      if (url.pathname === "/api/vat-settings" && method === "POST") {
        const body = JSON.parse(await readBody(req)) as Parameters<RunwayStore["setVatSettings"]>[0];
        sendJson(res, 200, store.setVatSettings(body));
        return;
      }

      if (url.pathname === "/api/scenarios" && method === "POST") {
        const body = JSON.parse(await readBody(req)) as Parameters<RunwayStore["upsertScenario"]>[0];
        sendJson(res, 200, store.upsertScenario(body));
        return;
      }

      if (url.pathname.startsWith("/api/scenarios/") && method === "DELETE") {
        store.deleteScenario(decodeURIComponent(url.pathname.slice("/api/scenarios/".length)));
        sendJson(res, 200, { ok: true });
        return;
      }

      if (url.pathname === "/api/import-csv" && method === "POST") {
        const body = JSON.parse(await readBody(req)) as { kind: string; csv: string };
        if (body.kind === "balances") {
          const parsed = parseBalanceCsv(body.csv);
          if (parsed.errors.length) {
            sendJson(res, 400, { errors: parsed.errors });
            return;
          }
          sendJson(
            res,
            200,
            parsed.rows.map((row) => store.upsertAccount(row)),
          );
          return;
        }
        if (body.kind === "items") {
          const parsed = parseCashItemCsv(body.csv);
          if (parsed.errors.length) {
            sendJson(res, 400, { errors: parsed.errors });
            return;
          }
          sendJson(
            res,
            200,
            parsed.rows.map((row) => store.upsertCashItem(row)),
          );
          return;
        }
        throw new Error("kind must be balances or items");
      }

      if (method === "GET") {
        const relative = url.pathname === "/" ? "/index.html" : url.pathname;
        const safe = normalize(relative).replace(/^(\.\.[/\\])+/, "");
        const filePath = join(PUBLIC_DIR, safe);
        if (!filePath.startsWith(PUBLIC_DIR) || !existsSync(filePath)) {
          send(res, 404, "Not found", "text/plain; charset=utf-8");
          return;
        }
        const ext = extname(filePath);
        send(res, 200, readFileSync(filePath, "utf8"), MIME[ext] ?? "application/octet-stream");
        return;
      }

      send(res, 405, "Method not allowed", "text/plain; charset=utf-8");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sendJson(res, 400, { error: message });
    }
  });
}

export function startServer(options: ServerOptions): Promise<void> {
  const server = createAppServer(options.store);
  return new Promise((resolve, reject) => {
    server.listen(options.port, options.host, () => {
      process.stdout.write(`runway-sim UI http://${options.host}:${options.port}\n`);
      resolve();
    });
    server.on("error", reject);
  });
}
