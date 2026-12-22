import Database from "better-sqlite3";
import mongoose from "mongoose";
import path from "path";
import { fileURLToPath } from "url";
import { mkdirSync } from "fs";
import { mkdir, readFile, readdir, stat, unlink } from "fs/promises";
import { randomBytes } from "crypto";
import { print } from "./log.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let config = null;

function readConfig() {
  const mongoUrl = process.env.MONGO_URL || "";
  return {
    storage: mongoUrl ? "mongo" : "sqlite",
    mongoUrl,
    sqlitePath: path.resolve(process.env.MSG_STORE_DB || path.join(__dirname, "../data/store.sqlite")),
    mediaRoot: path.resolve(process.env.MSG_STORE_MEDIA_DIR || path.join(__dirname, "../tmp/store")),
    maxAgeMs: Number(process.env.MSG_MAX_AGE) || 48 * 60 * 60 * 1000,
    maxMediaBytes: Number(process.env.MSG_MAX_MEDIA_BYTES) || 200 * 1024 * 1024,
    cleanupIntervalMs: Number(process.env.MSG_CLEANUP_INTERVAL) || 60 * 60 * 1000,
  };
}

const MEDIA_TYPES = [
  ["imageMessage", "image", "jpg"],
  ["videoMessage", "video", "mp4"],
  ["audioMessage", "audio", "ogg"],
  ["stickerMessage", "sticker", "webp"],
  ["documentMessage", "document", "bin"],
];

const CONTENT_KEYS = [
  "conversation",
  "extendedTextMessage",
  "imageMessage",
  "videoMessage",
  "audioMessage",
  "stickerMessage",
  "documentMessage",
  "documentWithCaptionMessage",
  "ptvMessage",
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "groupStatusMessageV2",
  "associatedChildMessage",
  "deviceSentMessage",
];

const SKIP_KEYS = [
  "protocolMessage",
  "reactionMessage",
  "pollCreationMessage",
  "pollCreationMessageV2",
  "pollCreationMessageV3",
  "pollCreationMessageV5",
  "pollCreationMessageV6",
  "pollUpdateMessage",
  "albumMessage",
  "contactMessage",
  "contactsArrayMessage",
  "encCommentMessage",
  "groupStatusMentionMessage",
  "senderKeyDistributionMessage",
];

let db = null;
let MessageModel = null;
let initialized = false;
let cleanupTimer = null;
const statements = {};

function getMediaDir(sessionId) {
  const safe = String(sessionId || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
  const dir = path.join(config.mediaRoot, safe);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function initSqlite() {
  mkdirSync(path.dirname(config.sqlitePath), { recursive: true });
  mkdirSync(config.mediaRoot, { recursive: true });
  db = new Database(config.sqlitePath);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS messages (
      session_id TEXT NOT NULL,
      id TEXT NOT NULL,
      jid TEXT,
      timestamp INTEGER NOT NULL,
      data TEXT NOT NULL,
      PRIMARY KEY (session_id, id)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS messages_ts_idx ON messages(timestamp);
  `);
  statements.upsert = db.prepare(`
    INSERT INTO messages (session_id, id, jid, timestamp, data)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(session_id, id) DO UPDATE SET
      jid = excluded.jid,
      timestamp = excluded.timestamp,
      data = excluded.data
  `);
  statements.get = db.prepare("SELECT data FROM messages WHERE session_id = ? AND id = ?");
  statements.old = db.prepare("SELECT data FROM messages WHERE timestamp < ?");
  statements.deleteOld = db.prepare("DELETE FROM messages WHERE timestamp < ?");
}

async function initMongo() {
  mkdirSync(config.mediaRoot, { recursive: true });
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(config.mongoUrl);
  }
  if (!MessageModel) {
    const schema = new mongoose.Schema(
      {
        session: { type: String, required: true },
        id: { type: String, required: true },
        jid: String,
        timestamp: { type: Number, required: true },
        data: { type: String, required: true },
      },
      { versionKey: false },
    );
    schema.index({ session: 1, id: 1 }, { unique: true });
    schema.index({ timestamp: 1 });
    MessageModel = mongoose.models.MellowMessage || mongoose.model("MellowMessage", schema);
  }
}

export async function initStore() {
  if (initialized) return;
  config = readConfig();
  if (config.storage === "mongo") await initMongo();
  else initSqlite();
  initialized = true;
}

export async function closeStore() {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
  if (config?.storage === "sqlite") {
    try {
      db?.close();
    } catch {}
    db = null;
    for (const key of Object.keys(statements)) delete statements[key];
  } else if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect().catch(() => {});
  }
  initialized = false;
  config = null;
}

function pickContent(source) {
  const content = {};
  for (const key of CONTENT_KEYS) {
    if (source?.[key] !== undefined) content[key] = source[key];
  }
  return Object.keys(content).length ? content : null;
}

function unwrapMessage(content) {
  let msg = content;
  for (let i = 0; i < 5; i += 1) {
    const next =
      msg?.ephemeralMessage?.message ||
      msg?.viewOnceMessage?.message ||
      msg?.viewOnceMessageV2?.message ||
      msg?.viewOnceMessageV2Extension?.message ||
      msg?.documentWithCaptionMessage?.message ||
      msg?.associatedChildMessage?.message ||
      msg?.groupStatusMessageV2?.message ||
      msg?.deviceSentMessage?.message;
    if (!next) break;
    msg = next;
  }
  return msg || {};
}

function extractText(content) {
  return (
    content?.conversation ||
    content?.extendedTextMessage?.text ||
    content?.imageMessage?.caption ||
    content?.videoMessage?.caption ||
    content?.documentMessage?.caption ||
    ""
  );
}

function extFor(type, mimetype, fileName) {
  const fromName = fileName ? path.extname(fileName).replace(".", "") : "";
  if (fromName) return fromName;
  const m = String(mimetype || "").toLowerCase();
  if (m.includes("jpeg")) return "jpg";
  if (m.includes("png")) return "png";
  if (m.includes("webp")) return "webp";
  if (m.includes("mp4")) return "mp4";
  if (m.includes("gif")) return "gif";
  if (m.includes("ogg")) return "ogg";
  if (m.includes("mpeg")) return "mp3";
  if (m.includes("pdf")) return "pdf";
  if (type === "image") return "jpg";
  if (type === "video") return "mp4";
  if (type === "audio") return "ogg";
  if (type === "sticker") return "webp";
  return "bin";
}

async function saveRecord(sessionId, record) {
  const data = JSON.stringify(record);
  if (config.storage === "sqlite") {
    statements.upsert.run(sessionId, record.id, record.jid, record.timestampMs, data);
    return;
  }
  await MessageModel.updateOne(
    { session: sessionId, id: record.id },
    { $set: { jid: record.jid, timestamp: record.timestampMs, data } },
    { upsert: true },
  );
}

export async function getMessage(sessionId, id) {
  if (!id) return null;
  await initStore();
  const sid = sessionId || "default";
  const row =
    config.storage === "sqlite" ? statements.get.get(sid, id) : await MessageModel.findOne({ session: sid, id }).lean();
  if (!row) return null;
  try {
    return JSON.parse(row.data);
  } catch {
    return null;
  }
}

export async function getMedia(record) {
  if (!record?.mediaPath) return null;
  try {
    return await readFile(record.mediaPath);
  } catch (error) {
    print("error", `[store] failed to read media ${record.mediaPath}: ${error.message}`);
    return null;
  }
}

export async function saveMessage(client, message) {
  try {
    await initStore();

    const key = message?.key;
    if (!key?.id || !key?.remoteJid) return;
    if (String(key.remoteJid).endsWith("@newsletter")) return;

    const raw = message?.message || pickContent(message);
    if (!raw) return;

    const content = unwrapMessage(raw);
    if (!content || SKIP_KEYS.some((skip) => content[skip])) return;

    const sessionId = client?.sessionId || "default";
    const msgId = key.id;

    if (await getMessage(sessionId, msgId)) return;

    const timestampSeconds = Number(message?.timestampSeconds ?? message?.messageTimestamp ?? 0);
    const timestampMs = timestampSeconds
      ? timestampSeconds > 1e12
        ? timestampSeconds
        : timestampSeconds * 1000
      : Date.now();

    const text = extractText(content);
    let mediaInfo = null;
    for (const [mediaKey, type, ext] of MEDIA_TYPES) {
      if (content[mediaKey]) {
        mediaInfo = { mediaKey, type, ext, media: content[mediaKey] };
        break;
      }
    }

    if (!mediaInfo && !text) return;

    let type = mediaInfo?.type || "text";
    let mediaPath = null;
    let mimetype = null;
    let fileName = null;
    let ptt = 0;

    if (mediaInfo) {
      const { media } = mediaInfo;
      mimetype = media?.mimetype || null;
      fileName = media?.fileName || null;
      ptt = media?.ptt ? 1 : 0;

      const size = Number(media?.fileLength || 0);
      if (!size || size <= config.maxMediaBytes) {
        const ext = extFor(type, mimetype, fileName) || mediaInfo.ext;
        const dir = getMediaDir(sessionId);
        const file = path.join(dir, `${timestampMs}-${randomBytes(4).toString("hex")}.${ext}`);
        try {
          await client.downloadToFile({ [mediaInfo.mediaKey]: media }, file, { maxBytes: config.maxMediaBytes });
          mediaPath = file;
        } catch (error) {
          print("error", `[store] media download failed for ${msgId}: ${error.message}`);
        }
      }
    }

    await saveRecord(sessionId, {
      id: msgId,
      jid: key.remoteJid,
      senderJid: key.participant || key.remoteJid || null,
      fromMe: Boolean(key.fromMe),
      pushName: message?.pushName || null,
      timestampMs,
      content: text,
      type,
      mimetype,
      fileName,
      ptt,
      mediaPath,
      rawMessage: JSON.stringify(content),
    });
  } catch (error) {
    print("error", `[store] failed to save message: ${error.message}`);
  }
}

async function sweepMedia(cutoff) {
  let entries = [];
  try {
    entries = await readdir(config.mediaRoot, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(config.mediaRoot, entry.name);
    let files = [];
    try {
      files = await readdir(dir);
    } catch {
      continue;
    }
    for (const name of files) {
      const file = path.join(dir, name);
      try {
        if ((await stat(file)).mtimeMs < cutoff) await unlink(file);
      } catch {}
    }
  }
}

export async function cleanupStore() {
  await initStore();
  const cutoff = Date.now() - config.maxAgeMs;

  const rows =
    config.storage === "sqlite"
      ? statements.old.all(cutoff)
      : await MessageModel.find({ timestamp: { $lt: cutoff } }, { data: 1, _id: 0 }).lean();

  for (const row of rows) {
    let record;
    try {
      record = JSON.parse(row.data);
    } catch {
      continue;
    }
    if (record?.mediaPath) await unlink(record.mediaPath).catch(() => {});
  }

  if (config.storage === "sqlite") statements.deleteOld.run(cutoff);
  else await MessageModel.deleteMany({ timestamp: { $lt: cutoff } });

  await sweepMedia(cutoff);
}

export function startStoreCleanup() {
  if (cleanupTimer) return;
  cleanupStore().catch((error) => print("error", `[store] cleanup failed: ${error.message}`));
  cleanupTimer = setInterval(
    () => {
      cleanupStore().catch((error) => print("error", `[store] cleanup failed: ${error.message}`));
    },
    config?.cleanupIntervalMs || 60 * 60 * 24 * 1000,
  );
  cleanupTimer.unref?.();
}
