import fs from "fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { explicitLog } from "./log.js";

const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const DEFAULT_SESSIONS = { sessions: [{ id: "default" }] };

export function normalizeSessionId(value) {
  const id = String(value ?? "").trim();
  if (!SESSION_ID_PATTERN.test(id)) {
    throw new Error(
      `Invalid session id "${id}". Use letters, numbers, dots, underscores, or hyphens, starting with a letter or number.`,
    );
  }
  return id;
}

export function normalizeSessions(entries) {
  const ids = new Set();

  return entries.map((entry, index) => {
    const raw = typeof entry === "string" ? { id: entry } : entry;
    if (!raw || typeof raw !== "object") {
      throw new Error(`Session #${index + 1} must be an object or a string.`);
    }

    const id = normalizeSessionId(raw.id);
    if (ids.has(id)) {
      throw new Error(`Duplicate session id "${id}".`);
    }

    ids.add(id);

    return { id };
  });
}

function readSessionRegistry(file) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`Could not parse ${file}: ${error.message}`, { cause: error });
  }

  const entries = Array.isArray(parsed) ? parsed : parsed?.sessions;
  if (!Array.isArray(entries)) {
    throw new Error(`${file} must contain a "sessions" array.`);
  }

  return { parsed, entries };
}

export function loadSessions(file = process.env.SESSIONS_FILE || "./sessions.json") {
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, `${JSON.stringify(DEFAULT_SESSIONS, null, 2)}\n`);
    explicitLog(`Created ${file} with the default session.`);
    return normalizeSessions(DEFAULT_SESSIONS.sessions);
  }

  return normalizeSessions(readSessionRegistry(file).entries);
}

function writeSessionRegistry(target, parsed, sessions) {
  const updated = Array.isArray(parsed) ? sessions : { ...parsed, sessions };
  const temporaryFile = path.join(path.dirname(target), `.mellow-sessions-${randomUUID()}.tmp`);
  try {
    const mode = fs.statSync(target).mode & 0o777;
    fs.writeFileSync(temporaryFile, `${JSON.stringify(updated, null, 2)}\n`, { flag: "wx", mode });
    fs.renameSync(temporaryFile, target);
  } finally {
    fs.rmSync(temporaryFile, { force: true });
  }
}

export function appendSession(file, value) {
  const id = normalizeSessionId(value);
  const target = fs.realpathSync(file);
  const { parsed, entries } = readSessionRegistry(target);
  if (normalizeSessions(entries).some((session) => session.id.toLowerCase() === id.toLowerCase())) {
    return false;
  }

  writeSessionRegistry(target, parsed, [...entries, { id }]);
  return true;
}

export function removeSession(file, value) {
  const id = normalizeSessionId(value);
  const target = fs.realpathSync(file);
  const { parsed, entries } = readSessionRegistry(target);
  const index = normalizeSessions(entries).findIndex((session) => session.id === id);
  if (index === -1) return false;

  writeSessionRegistry(target, parsed, entries.toSpliced(index, 1));
  return true;
}

export function resolveAuthDb(sessionId) {
  const safeName = sessionId.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `.auth/${safeName}.sqlite`;
}
