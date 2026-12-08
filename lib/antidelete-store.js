import Database from "better-sqlite3";
import fs from "fs";
import path from "path";

const DB_PATH = process.env.ANTIDELETE_DB || "./data/antidelete.sqlite";
const MEDIA_DIR = process.env.ANTIDELETE_MEDIA_DIR || "./tmp/antidelete";
const MAX_AGE_MS = 48 * 60 * 60 * 1000;

let db = null;
const statements = {};

function ensureDb() {
  if (db) return db;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS messages (
      session_id TEXT NOT NULL,
      id TEXT NOT NULL,
      chat_jid TEXT,
      sender_jid TEXT,
      from_me INTEGER,
      type TEXT,
      text TEXT,
      mimetype TEXT,
      file_name TEXT,
      ptt INTEGER,
      media_path TEXT,
      raw_message TEXT,
      timestamp INTEGER NOT NULL,
      PRIMARY KEY (session_id, id)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS messages_ts_idx ON messages(timestamp);
  `);
  statements.upsert = db.prepare(`
    INSERT INTO messages (session_id, id, chat_jid, sender_jid, from_me, type, text, mimetype, file_name, ptt, media_path, raw_message, timestamp)
    VALUES (@session_id, @id, @chat_jid, @sender_jid, @from_me, @type, @text, @mimetype, @file_name, @ptt, @media_path, @raw_message, @timestamp)
    ON CONFLICT(session_id, id) DO UPDATE SET
      chat_jid=excluded.chat_jid,
      sender_jid=excluded.sender_jid,
      from_me=excluded.from_me,
      type=excluded.type,
      text=excluded.text,
      mimetype=excluded.mimetype,
      file_name=excluded.file_name,
      ptt=excluded.ptt,
      media_path=excluded.media_path,
      raw_message=excluded.raw_message,
      timestamp=excluded.timestamp
  `);
  statements.get = db.prepare(`SELECT * FROM messages WHERE session_id = ? AND id = ?`);
  statements.delete = db.prepare(`DELETE FROM messages WHERE session_id = ? AND id = ?`);
  statements.old = db.prepare(`SELECT session_id, id, media_path FROM messages WHERE timestamp < ?`);
  statements.deleteOld = db.prepare(`DELETE FROM messages WHERE timestamp < ?`);
  return db;
}

function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
}

export function getAntideleteMediaDir(sessionId = "default") {
  const dir = path.join(MEDIA_DIR, String(sessionId).replace(/[^a-zA-Z0-9_-]/g, "_"));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function cleanupAntidelete() {
  ensureDb();
  const cutoff = Date.now() - MAX_AGE_MS;
  const rows = statements.old.all(cutoff);
  for (const row of rows) {
    safeUnlink(row.media_path);
  }
  statements.deleteOld.run(cutoff);
}

let lastCleanup = 0;
function maybeCleanup() {
  const now = Date.now();
  if (now - lastCleanup < 10 * 60 * 1000) return;
  lastCleanup = now;
  cleanupAntidelete();
}

export function saveAntideleteMessage(record) {
  ensureDb();
  maybeCleanup();
  statements.upsert.run({
    session_id: record.sessionId || "default",
    id: record.id,
    chat_jid: record.chatJid || null,
    sender_jid: record.senderJid || null,
    from_me: record.fromMe ? 1 : 0,
    type: record.type || null,
    text: record.text || null,
    mimetype: record.mimetype || null,
    file_name: record.fileName || null,
    ptt: record.ptt ? 1 : 0,
    media_path: record.mediaPath || null,
    raw_message: record.rawMessage || null,
    timestamp: record.timestamp || Date.now(),
  });
}

export function getAntideleteMessage(sessionId, id) {
  ensureDb();
  maybeCleanup();
  return statements.get.get(sessionId || "default", id) || null;
}

export function deleteAntideleteMessage(sessionId, id) {
  ensureDb();
  const row = statements.get.get(sessionId || "default", id);
  if (row?.media_path) safeUnlink(row.media_path);
  statements.delete.run(sessionId || "default", id);
}
