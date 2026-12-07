import Database from "better-sqlite3";
import fs from "fs";
import path from "path";

const DEFAULT_DB_PATH = "./data/settings.sqlite";

let db = null;
const statements = new Map();
const sessions = new Map();

function getDbPath() {
  return process.env.SETTINGS_DB || DEFAULT_DB_PATH;
}

function getDb() {
  if (db) return db;

  const dbPath = getDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");

  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      session_id TEXT NOT NULL,
      namespace TEXT NOT NULL,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (session_id, namespace, key)
    ) WITHOUT ROWID;

    DROP INDEX IF EXISTS settings_namespace_idx;
  `);

  return db;
}

function prepare(sql) {
  let statement = statements.get(sql);
  if (!statement) {
    statement = getDb().prepare(sql);
    statements.set(sql, statement);
  }
  return statement;
}

function parseValue(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function createSession(sessionId) {
  const get = (namespace, key, fallback) => {
    const row = prepare("SELECT value FROM settings WHERE session_id = ? AND namespace = ? AND key = ?").get(
      sessionId,
      namespace,
      key,
    );
    return row ? parseValue(row.value) : fallback;
  };

  const has = (namespace, key) =>
    Boolean(
      prepare("SELECT 1 FROM settings WHERE session_id = ? AND namespace = ? AND key = ?").get(
        sessionId,
        namespace,
        key,
      ),
    );

  const remove = (namespace, key) =>
    prepare("DELETE FROM settings WHERE session_id = ? AND namespace = ? AND key = ?").run(sessionId, namespace, key)
      .changes > 0;

  const set = (namespace, key, value) => {
    if (value === undefined) {
      remove(namespace, key);
      return value;
    }
    prepare(
      `INSERT INTO settings (session_id, namespace, key, value, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (session_id, namespace, key)
       DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    ).run(sessionId, namespace, key, JSON.stringify(value), Date.now());
    return value;
  };

  const entries = (namespace) =>
    prepare("SELECT key, value FROM settings WHERE session_id = ? AND namespace = ? ORDER BY key")
      .all(sessionId, namespace)
      .map((row) => [row.key, parseValue(row.value)]);

  const keys = (namespace) => entries(namespace).map(([key]) => key);

  const update = (namespace, key, updater, fallback) => {
    const transaction = getDb().transaction(() => {
      const current = get(namespace, key, fallback);
      const next = updater(current);
      if (next === undefined) return current;
      set(namespace, key, next);
      return next;
    });
    return transaction.immediate();
  };

  return { sessionId, get, has, set, delete: remove, entries, keys, update };
}

export function settingsFor(sessionId) {
  const id = String(sessionId || "default");
  let session = sessions.get(id);
  if (!session) {
    session = createSession(id);
    sessions.set(id, session);
  }
  return session;
}

export function settingsForClient(client) {
  if (!client?.sessionId) {
    throw new Error("Settings access requires a session-scoped client.");
  }
  return settingsFor(client.sessionId);
}

export function closeSettings() {
  if (!db) return;
  db.close();
  db = null;
  statements.clear();
  sessions.clear();
}
