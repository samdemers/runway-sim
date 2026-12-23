import { createRequire } from "node:module";

export interface SqliteStatement {
  run(...params: unknown[]): unknown;
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}

export interface SqliteDb {
  exec(sql: string): unknown;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

const require = createRequire(import.meta.url);

function loadDriver(): { open(path: string): SqliteDb } {
  try {
    const sqlite = require("node:sqlite") as { DatabaseSync?: new (path: string) => SqliteDb };
    if (sqlite.DatabaseSync) {
      const DatabaseSync = sqlite.DatabaseSync;
      return {
        open(path: string): SqliteDb {
          return new DatabaseSync(path);
        },
      };
    }
  } catch {
    // Node 20 does not ship node:sqlite.
  }

  const loaded = require("better-sqlite3") as
    | (new (path: string) => SqliteDb)
    | { default: new (path: string) => SqliteDb };
  const BetterSqlite3 = typeof loaded === "function" ? loaded : loaded.default;
  return {
    open(path: string): SqliteDb {
      return new BetterSqlite3(path);
    },
  };
}

const driver = loadDriver();

export function openSqliteDatabase(path: string): SqliteDb {
  return driver.open(path);
}
