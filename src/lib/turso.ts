import dns from "node:dns";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { Client } from "@libsql/client";

// Ensure IPv4 first if environment has IPv6 routing/NAT64 quirks
if (typeof dns?.setDefaultResultOrder === "function") {
  try {
    dns.setDefaultResultOrder("ipv4first");
  } catch {
    // Ignore in edge environments
  }
}
if (typeof dns?.lookup === "function") {
  const origLookup = dns.lookup;
  // @ts-expect-error Monkey patching dns.lookup to force IPv4 when IPv6 route is broken
  dns.lookup = function (hostname: string, options: unknown, callback: unknown) {
    if (typeof options === "function") {
      callback = options;
      options = { family: 4 };
    } else if (typeof options === "object" && options !== null) {
      options = { ...options, family: 4 };
    } else if (typeof options === "number") {
      options = 4;
    }
    // @ts-expect-error call original lookup
    return origLookup.call(this, hostname, options, callback);
  };
}

/**
 * Unified Database access for Turso Cloud (production) and local libSQL (development).
 * Both use @libsql/client seamlessly.
 */
const url = process.env.TURSO_DATABASE_URL || "file:./dev.db";
const authToken = process.env.TURSO_AUTH_TOKEN;

const isLocal = url.startsWith("file:") || url === "";

interface NodeSqliteStatement {
  all: (...params: unknown[]) => unknown[];
  run: (...params: unknown[]) => unknown;
}

interface NodeSqliteDatabase {
  prepare: (sql: string) => NodeSqliteStatement;
  exec: (sql: string) => void;
  close: () => void;
}

/**
 * Local SQLite fallback for Termux/Android, where `@libsql/client`'s native
 * binding is unavailable. Node's built-in `node:sqlite` (Node 22.5+) lets the
 * local preview persist sessions, attempts, comments and weekly rankings to
 * the same `file:` database the rest of the app expects.
 *
 * Returns null when `node:sqlite` is unavailable so the caller can fall back
 * to the rejecting stub.
 */
function tryCreateNodeSqliteClient(databaseUrl: string): Client | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { DatabaseSync } = require("node:sqlite") as {
      DatabaseSync: new (file: string) => NodeSqliteDatabase;
    };

    let filePath = databaseUrl.replace(/^file:/, "") || "./dev.db";
    if (filePath.startsWith("//")) filePath = filePath.slice(2);
    if (filePath !== ":memory:") {
      const dir = path.dirname(path.resolve(filePath));
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    }

    const db = new DatabaseSync(filePath);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");

    const executeStatement = (
      sql: string,
      args: unknown[] = []
    ): { rows: unknown[]; columns: string[]; rowsAffected: number } => {
      const stmt = db.prepare(sql);
      const params = args as never[];
      const returnsRows =
        /^\s*(select|with|pragma|explain)\b/i.test(sql) ||
        /\breturning\b/i.test(sql);
      if (returnsRows) {
        return {
          rows: stmt.all(...params),
          columns: [],
          rowsAffected: 0,
        };
      }
      stmt.run(...params);
      return { rows: [], columns: [], rowsAffected: 0 };
    };

    const batch = async (
      statements: Array<string | { sql: string; args?: unknown[] }>,
      mode?: string
    ) => {
      const list = statements.map((s) =>
        typeof s === "string" ? { sql: s, args: [] as unknown[] } : { sql: s.sql, args: (s.args ?? []) as unknown[] }
      );
      if (mode === "write") {
        db.exec("BEGIN");
        try {
          const results = list.map((s) => executeStatement(s.sql, s.args));
          db.exec("COMMIT");
          return results;
        } catch (err) {
          try {
            db.exec("ROLLBACK");
          } catch {
            /* ignore rollback failure */
          }
          throw err;
        }
      }
      return list.map((s) => executeStatement(s.sql, s.args));
    };

    return {
      execute: async (
        stmt: string | { sql: string; args?: unknown[] }
      ) =>
        typeof stmt === "string"
          ? executeStatement(stmt)
          : executeStatement(stmt.sql, (stmt.args ?? []) as unknown[]),
      batch,
      transaction: batch,
      close: () => db.close(),
      closed: false,
      protocol: "file",
    } as unknown as Client;
  } catch {
    return null;
  }
}

/**
 * Termux/Android has no native `libsql` binding. Use the pure-JS HTTP client
 * for remote databases and `node:sqlite`/a rejecting stub for local files so
 * callers can fall back to the disk cache instead of crashing at import time.
 * Everywhere else (Linux/macOS/Windows) the normal native client is used.
 */
function createDatabaseClient(databaseUrl: string, token?: string): Client {
  if (process.platform === "android") {
    if (isLocal) {
      const nodeClient = tryCreateNodeSqliteClient(databaseUrl);
      if (nodeClient) return nodeClient;

      const unavailable = async () => {
        throw new Error("libsql native binding is unavailable on Android");
      };
      return {
        execute: unavailable,
        batch: unavailable,
        transaction: unavailable,
        close: () => {},
        closed: false,
        protocol: "file",
      } as unknown as Client;
    }

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { createClient } = require("@libsql/client/http") as typeof import("@libsql/client");
    return createClient({ url: databaseUrl, authToken: token });
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createClient } = require("@libsql/client") as typeof import("@libsql/client");
  return createClient({ url: databaseUrl, authToken: token });
}

const client: Client = createDatabaseClient(url || "file:./dev.db", authToken);

/** True when a real (remote) database is configured. */
export const isConfigured = Boolean(url) && !isLocal;

/** True when the app is running against a local database file. */
export const isLocalDatabase = isLocal;

/**
 * libSQL rejects `null` bind values, so they are converted to an empty
 * string.
 */
function normaliseParams(params: unknown[]): unknown[] {
  return params.map((p) => (p === null || p === undefined ? "" : p));
}

/** Run a SELECT and return all rows. */
export async function query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const result = await client.execute({
    sql,
    args: normaliseParams(params) as never[],
  });
  return (result.rows ?? []) as T[];
}

/** Run a SELECT and return the first row (or null). */
export async function queryOne<T>(sql: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows.length ? rows[0] : null;
}

/** Run an INSERT/UPDATE/DELETE. */
export async function run(sql: string, params: unknown[] = []): Promise<void> {
  await client.execute({ sql, args: normaliseParams(params) as never[] });
}

/** Run several statements atomically (all succeed or all roll back). */
export async function transaction(
  statements: { sql: string; args?: unknown[] }[]
): Promise<void> {
  await client.batch(
    statements.map((s) => ({
      sql: s.sql,
      args: normaliseParams(s.args ?? []) as never[],
    })),
    "write"
  );
}

/**
 * Like {@link query}, but returns an empty result instead of throwing when the
 * database is temporarily unreachable.
 */
export async function safeQuery<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  try {
    return await query<T>(sql, params);
  } catch (err) {
    console.error("[db] query failed:", err instanceof Error ? err.message : err);
    return [];
  }
}

/** Like {@link queryOne}, but returns null instead of throwing. */
export async function safeQueryOne<T>(
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  const rows = await safeQuery<T>(sql, params);
  return rows.length ? rows[0] : null;
}
