import fs from "node:fs";
import path from "node:path";
import { fileTypeFromBuffer } from "file-type";
import { toGifPlaybackVideo } from "./ffmpeg.js";
import { print } from "./log.js";

const BATCH_SIZE = 5;
const BATCH_DELAY_MS = 1000;

const EXTENSION_MIME = {
  avif: "image/avif",
  gif: "image/gif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  m4a: "audio/mp4",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  wav: "audio/wav",
  flac: "audio/flac",
  mov: "video/quicktime",
  mp4: "video/mp4",
  webm: "video/webm",
};

const PROTOCOL_URL = /https?:\/\/[^\s<>"'`]+/i;
const BARE_URL = /(?:^|\s)((?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?)/i;

function trimUrl(url) {
  return url.replace(/[),.;!?]+$/, "");
}

export function extractUrl(value) {
  if (!value) return null;

  const text = String(value).trim();
  const protocolMatch = text.match(PROTOCOL_URL);
  if (protocolMatch) return trimUrl(protocolMatch[0]);

  const bareMatch = text.match(BARE_URL);
  if (bareMatch) return trimUrl(`https://${bareMatch[1]}`);

  return null;
}

export function findUrl(...values) {
  for (const value of values) {
    const url = extractUrl(value);
    if (url) return url;
  }
  return null;
}

export function isSupportedHost(url, hosts) {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return hosts.some((host) => hostname === host || hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const pluralize = (label, count) => `${label}${count === 1 ? "" : "s"}`;

function mimeFromFile(filepath, detected) {
  if (detected?.mime) return detected.mime;
  const extension = path.extname(filepath).slice(1).toLowerCase();
  return EXTENSION_MIME[extension] ?? null;
}

async function sendMediaFile(sock, chatID, filepath, { audioAsVoice = false } = {}) {
  const buffer = await fs.promises.readFile(filepath);
  if (buffer.length === 0) throw new Error("Empty file");

  const detected = await fileTypeFromBuffer(buffer).catch(() => undefined);
  const mimetype = mimeFromFile(filepath, detected);
  if (!mimetype) throw new Error(`Unsupported file type: ${path.basename(filepath)}`);

  if (mimetype === "image/gif") {
    const video = await toGifPlaybackVideo(buffer);
    await sock.sendMessage(chatID, { video, gifPlayback: true });
    return;
  }

  if (mimetype.startsWith("image/")) {
    await sock.sendMessage(chatID, { image: buffer, mimetype });
    return;
  }

  if (mimetype.startsWith("video/")) {
    await sock.sendMessage(chatID, { video: buffer, mimetype });
    return;
  }

  if (mimetype.startsWith("audio/")) {
    await sock.sendMessage(chatID, {
      audio: buffer,
      mimetype,
      ...(audioAsVoice ? { ptt: true } : {}),
    });
    return;
  }

  throw new Error(`Unsupported file type: ${mimetype}`);
}

export async function sendMediaFiles(sock, chatID, files, options = {}) {
  const {
    batchSize = BATCH_SIZE,
    batchDelayMs = BATCH_DELAY_MS,
    audioAsVoice = false,
    label = "file",
    cleanup = true,
  } = options;

  const total = files.length;
  if (total === 0) return { total: 0, sent: 0, failed: 0 };

  let status = null;
  if (total > 1) {
    status = await sock.sendMessage(chatID, { text: `Sending ${total} ${pluralize(label, total)}...` });
  }

  let sent = 0;
  let failed = 0;

  for (let index = 0; index < files.length; index++) {
    const filepath = files[index];

    try {
      await sendMediaFile(sock, chatID, filepath, { audioAsVoice });
      sent++;
    } catch (error) {
      failed++;
      print("error", `Failed to send ${path.basename(filepath)}: ${error.message}`);
    } finally {
      if (cleanup) await fs.promises.rm(filepath, { force: true }).catch(() => {});
    }

    if (sent > 0 && sent % batchSize === 0 && index < files.length - 1) {
      if (status) {
        await sock.sendMessage(chatID, {
          text: `Sending ${sent}/${total} ${pluralize(label, total)}...`,
          edit: status.key,
        });
      }
      await sleep(batchDelayMs);
    }
  }

  if (sent === 0) {
    if (status) {
      await sock.sendMessage(chatID, {
        text: `Could not send any of the ${total} ${pluralize(label, total)}.`,
        edit: status.key,
      });
    } else {
      await sock.sendMessage(chatID, { text: `Could not send that ${label}.` });
    }
  } else if (failed > 0) {
    const text = `Sent ${sent} of ${total} ${pluralize(label, total)}.`;
    if (status) {
      await sock.sendMessage(chatID, { text, edit: status.key });
    } else {
      await sock.sendMessage(chatID, { text });
    }
  } else if (status) {
    await sock.sendMessage(chatID, {
      text: `Sent ${total} ${pluralize(label, total)}.`,
      edit: status.key,
    });
  }

  return { total, sent, failed };
}

export async function sendMediaDirectory(sock, chatID, directory, options = {}) {
  try {
    const files = fs
      .readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(directory, entry.name))
      .sort((a, b) => path.basename(a).localeCompare(path.basename(b), undefined, { numeric: true }));

    return await sendMediaFiles(sock, chatID, files, options);
  } finally {
    await fs.promises
      .rm(directory, { recursive: true, force: true })
      .catch((error) => print("error", `Failed to clean up ${directory}: ${error.message}`));
  }
}
