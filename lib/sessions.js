import fs from "fs";
import { explicitLog } from "./log.js";

const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const DEFAULT_SESSIONS = { sessions: [{ id: "default" }] };

export function normalizeSessions(entries) {
  const ids = new Set();

  return entries.map((entry, index) => {
    const raw = typeof entry === "string" ? { id: entry } : entry;
    if (!raw || typeof raw !== "object") {
      throw new Error(`Session #${index + 1} must be an object or a string.`);
    }

    const id = String(raw.id ?? "").trim();
    if (!SESSION_ID_PATTERN.test(id)) {
      throw new Error(
        `Invalid session id "${id}". Use letters, numbers, dots, underscores, or hyphens, starting with a letter or number.`,
      );
    }
    if (ids.has(id)) {
      throw new Error(`Duplicate session id "${id}".`);
    }

    ids.add(id);

    return { id };
  });
}

export function loadSessions() {
  const file = process.env.SESSIONS_FILE || "./sessions.json";

  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, `${JSON.stringify(DEFAULT_SESSIONS, null, 2)}\n`);
    explicitLog(`Created ${file} with the default session.`);
    return normalizeSessions(DEFAULT_SESSIONS.sessions);
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`Could not parse ${file}: ${error.message}`, { cause: error });
  }

  const entries = Array.isArray(parsed) ? parsed : parsed?.sessions;
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error(`${file} must contain a non-empty "sessions" array.`);
  }

  return normalizeSessions(entries);
}

export function resolveAuthDb(sessionId) {
  const safeName = sessionId.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `.auth/${safeName}.sqlite`;
}
