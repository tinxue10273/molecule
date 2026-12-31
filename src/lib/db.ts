import { createClient, type Client } from "@libsql/client";
import { mkdirSync } from "node:fs";
import path from "node:path";

type DbGlobal = typeof globalThis & {
  __moleculeDb?: Client;
  __moleculeSchemaReady?: Promise<void>;
};

const globalForDb = globalThis as DbGlobal;
const DB_FILE = "molecule.db";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    visitor_id TEXT NOT NULL,
    title TEXT NOT NULL,
    tagline TEXT NOT NULL DEFAULT '',
    initial_prompt TEXT NOT NULL,
    current_version_id TEXT,
    share_token TEXT UNIQUE,
    published_version_id TEXT,
    published_at INTEGER,
    shared_writes INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS projects_visitor_updated
    ON projects (visitor_id, updated_at)`,
  `CREATE TABLE IF NOT EXISTS versions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    prompt TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    tagline TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    features TEXT NOT NULL DEFAULT '[]',
    html TEXT NOT NULL,
    files TEXT,
    model TEXT,
    created_at INTEGER NOT NULL,
    UNIQUE (project_id, number)
  )`,
  `CREATE TABLE IF NOT EXISTS project_storage (
    project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS usage_counters (
    key TEXT NOT NULL,
    window_start INTEGER NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (key, window_start)
  )`,
  `CREATE TABLE IF NOT EXISTS sandbox_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    version_id TEXT NOT NULL,
    trigger TEXT NOT NULL,
    status TEXT NOT NULL,
    ok INTEGER NOT NULL,
    report TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sandbox_runs_version_created
    ON sandbox_runs (project_id, version_id, created_at)`,
];

function createDb(): Client {
  const remoteUrl = process.env.TURSO_DATABASE_URL?.trim();
  if (remoteUrl) {
    if (remoteUrl.startsWith("file:")) {
      // File URLs are used for local E2E/test databases.
      mkdirSync(path.join(process.cwd(), ".data"), { recursive: true });
    }
    return createClient({
      url: remoteUrl,
      authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined,
    });
  }

  if (process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_DB !== "1") {
    throw new Error(
      "TURSO_DATABASE_URL is required in production. Set TURSO_DATABASE_URL + TURSO_AUTH_TOKEN, or ALLOW_LOCAL_DB=1 for a long-lived server with a local disk.",
    );
  }

  const dir = path.join(process.cwd(), ".data");
  mkdirSync(dir, { recursive: true });
  return createClient({
    url: `file:${path.join(dir, DB_FILE)}`,
    intMode: "number",
  });
}

async function ensureColumn(
  client: Client,
  table: "versions" | "projects",
  column: string,
  definition: string,
): Promise<void> {
  const tableInfo = await client.execute(`PRAGMA table_info(${table})`);
  const exists = tableInfo.rows.some((row) => String(row.name) === column);
  if (!exists) {
    await client.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function init(client: Client): Promise<void> {
  for (const statement of SCHEMA) {
    await client.execute(statement);
  }
  // Existing databases predate multi-file versions and the shared-data
  // switch; add the nullable/defaulted columns once.
  await ensureColumn(client, "versions", "files", "TEXT");
  await ensureColumn(
    client,
    "projects",
    "shared_writes",
    "INTEGER NOT NULL DEFAULT 0",
  );
  try {
    await client.execute("PRAGMA foreign_keys = ON");
  } catch {
    // Remote libSQL endpoints may not expose PRAGMA. Deletes are handled explicitly.
  }
}

/**
 * Single shared client per process. Schema creation is idempotent and memoized
 * so cold starts only pay for it once.
 */
export async function getDb(): Promise<Client> {
  if (!globalForDb.__moleculeDb) {
    globalForDb.__moleculeDb = createDb();
  }
  if (!globalForDb.__moleculeSchemaReady) {
    globalForDb.__moleculeSchemaReady = init(globalForDb.__moleculeDb).catch(
      (error: unknown) => {
        globalForDb.__moleculeSchemaReady = undefined;
        throw error;
      },
    );
  }
  await globalForDb.__moleculeSchemaReady;
  return globalForDb.__moleculeDb;
}
