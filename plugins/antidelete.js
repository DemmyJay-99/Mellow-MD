import fs from "fs";
import path from "path";
import { randomBytes } from "crypto";
import { getAntidelete, isJid, setAntidelete } from "../lib/index.js";
import { explicitLog, print } from "../lib/log.js";
import {
  getAntideleteMediaDir,
  getAntideleteMessage,
  saveAntideleteMessage,
} from "../lib/antidelete-store.js";

const MAX_MEDIA_BYTES = Number(process.env.ANTIDELETE_MAX_MEDIA_BYTES || 50 * 1024 * 1024);

const SUPPORTED_MEDIA = [
  ["imageMessage", "image"],
  ["videoMessage", "video"],
  ["audioMessage", "audio"],
  ["stickerMessage", "sticker"],
  ["documentMessage", "document"],
];

function getMessageContent(message) {
  return message?.message || message || {};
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

function detectMedia(content) {
  for (const [key, type] of SUPPORTED_MEDIA) {
    if (content?.[key]) return { key, type, media: content[key] };
  }
  return null;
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

function mediaTooLarge(media) {
  const size = Number(media?.fileLength || 0);
  return size > 0 && size > MAX_MEDIA_BYTES;
}

export const maybeCacheAntideleteMessage = async (sock, message) => {
  try {
    const action = await getAntidelete(sock);
    if (!action || action === "off") return;

    const msgId = message?.key?.id;
    if (!msgId || message?.key?.fromMe) return;

    const content = getMessageContent(message);
    if (!content || message?.protocolMessage) return;

    const text = extractText(content);
    const mediaInfo = detectMedia(content);

    let mediaPath = null;
    let mimetype = null;
    let fileName = null;
    let ptt = 0;
    let type = "text";

    if (mediaInfo) {
      type = mediaInfo.type;
      mimetype = mediaInfo.media?.mimetype || null;
      fileName = mediaInfo.media?.fileName || null;
      ptt = mediaInfo.media?.ptt ? 1 : 0;

      if (mediaTooLarge(mediaInfo.media)) return; // skip oversized

      const ext = extFor(type, mimetype, fileName);
      const dir = getAntideleteMediaDir(sock.sessionId || "default");
      mediaPath = path.join(dir, `${Date.now()}-${randomBytes(4).toString("hex")}.${ext}`);
      await sock.downloadToFile({ [mediaInfo.key]: mediaInfo.media }, mediaPath, { maxBytes: MAX_MEDIA_BYTES });
    } else if (!text) {
      return;
    }

    saveAntideleteMessage({
      sessionId: sock.sessionId || "default",
      id: msgId,
      chatJid: message?.key?.remoteJid || null,
      senderJid: message?.key?.participant || message?.key?.remoteJid || null,
      fromMe: message?.key?.fromMe ? 1 : 0,
      type,
      text: text || null,
      mimetype,
      fileName,
      ptt,
      mediaPath,
      timestamp: Date.now(),
      rawMessage: JSON.stringify(content),
    });
  } catch (error) {
    // download/save failed: do nothing (as requested)
    explicitLog(`Antidelete cache skipped: ${error?.message || error}`);
  }
};

function buildQuoted(original) {
  let message = null;
  try {
    message = original.raw_message ? JSON.parse(original.raw_message) : null;
  } catch {}
  if (!message) {
    // minimal fallback
    if (original.text) message = { conversation: original.text };
    else return undefined;
  }
  return {
    key: {
      remoteJid: original.chat_jid,
      fromMe: Boolean(original.from_me),
      id: original.id,
      participant: original.sender_jid || undefined,
    },
    message,
  };
}

export const handleMessageRevocation = async (sock, message) => {
  try {
    const action = await getAntidelete(sock);
    if (!action || action === "off") {
      return;
    }
    const msgID = message.message?.protocolMessage?.key?.id || message.protocolMessage?.key?.id;
    if (!msgID) return;
    explicitLog(`Message with ID ${msgID} has been revoked.`);

    const original = getAntideleteMessage(sock.sessionId || "default", msgID);
    if (!original) {
      explicitLog(`Original message with ID ${msgID} not found in antidelete store.`);
      return;
    }

    let jid;
    if (action === "me") {
      jid = sock.user.id.split(":")[0] + "@s.whatsapp.net";
    } else if (isJid(action)) {
      jid = action;
    } else {
      return;
    }

    const quoted = buildQuoted(original);
    const caption = original.text || "";

    await new Promise((r) => setTimeout(r, 1500));

    if (original.media_path && fs.existsSync(original.media_path)) {
      const media = fs.readFileSync(original.media_path);
      if (original.type === "image") {
        await sock.sendMessage(jid, { image: media, caption }, { quoted });
      } else if (original.type === "video") {
        await sock.sendMessage(jid, { video: media, caption }, { quoted });
      } else if (original.type === "sticker") {
        await sock.sendMessage(jid, { sticker: media }, { quoted });
      } else if (original.type === "document") {
        await sock.sendMessage(jid, {
          document: media,
          caption,
          fileName: original.file_name || "file",
          mimetype: original.mimetype || undefined,
        }, { quoted });
      } else if (original.type === "audio") {
        await sock.sendMessage(jid, {
          audio: media,
          mimetype: original.mimetype || "audio/ogg; codecs=opus",
          ptt: Boolean(original.ptt),
        }, { quoted });
      } else {
        await sock.sendMessage(jid, { text: caption || "Deleted message" }, { quoted });
      }
    } else {
      await sock.sendMessage(jid, { text: caption || "Deleted message" }, { quoted });
    }
  } catch (error) {
    print("error", "Error handling message revocation:", error);
  }
};

export default {
  name: "antidelete",
  description: "Prevents message deletion and notifies the user.",
  category: "utility",
  usage: "antidelete <me|jid|off>",
  aliases: ["antidel", "adel"],
  ownerOnly: true,
  execute: async ({ sock, args, ...mellow }) => {
    const { chatID } = mellow;
    const rawAction = args[0];
    const action = rawAction?.toLowerCase();
    const current = await getAntidelete(sock);
    if (!action) {
      return sock.sendMessage(chatID, {
        text: `Antidelete\nStatus: ${current || "off"}\n\nUsage: antidelete <me|jid|off>`,
      });
    }
    if (action === "me") {
      await setAntidelete(sock, action);
      return sock.sendMessage(chatID, {
        text: "Deleted messages will be sent to you.",
      });
    } else if (action === "off") {
      await setAntidelete(sock, action);
      return sock.sendMessage(chatID, {
        text: "Antidelete feature has been turned off.",
      });
    } else if (isJid(rawAction)) {
      await setAntidelete(sock, rawAction);
      return sock.sendMessage(chatID, {
        text: "Deleted messages will be sent to the specified JID.",
      });
    } else {
      return sock.sendMessage(chatID, {
        text: "Invalid action. Please use: me, jid, or off.",
      });
    }
  },
};
