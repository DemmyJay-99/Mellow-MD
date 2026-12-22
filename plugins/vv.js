import { explicitLog, print } from "../lib/log.js";
import { getMedia, getMessage } from "../lib/store.js";

function unwrapMessage(message) {
  let current = message;
  let wrappedViewOnce = false;
  for (let i = 0; current && i < 8; i += 1) {
    if (current.viewOnceMessage || current.viewOnceMessageV2 || current.viewOnceMessageV2Extension) {
      wrappedViewOnce = true;
    }
    const next =
      current.ephemeralMessage?.message ||
      current.viewOnceMessage?.message ||
      current.viewOnceMessageV2?.message ||
      current.viewOnceMessageV2Extension?.message ||
      current.documentWithCaptionMessage?.message ||
      current.associatedChildMessage?.message ||
      current.groupStatusMessageV2?.message ||
      current.deviceSentMessage?.message;
    if (!next) break;
    current = next;
  }
  return { message: current, wrappedViewOnce };
}

function parseRawMessage(rawMessage) {
  if (!rawMessage) return null;
  try {
    return JSON.parse(rawMessage);
  } catch {
    return null;
  }
}

export default {
  name: "vv",
  description: "Reveal a quoted view-once media",
  category: "Media",
  usage: "Reply to a view-once message with .vv || .vv me (to send to yourself)",
  execute: async ({ sock, args, ...mellow }) => {
    const { chatID, quotedMessage, botID, ctxInfo } = mellow;
    try {
      if (!quotedMessage) {
        return sock.sendMessage(chatID, {
          text: "Reply to a view-once message with .vv",
        });
      }

      const quotedId = ctxInfo?.stanzaId;
      const stored = quotedId ? await getMessage(sock.sessionId || "default", quotedId) : null;
      const storedMessage = parseRawMessage(stored?.rawMessage);
      const quoted = unwrapMessage(quotedMessage);
      const saved = unwrapMessage(storedMessage);

      const isViewOnceText = Boolean(
        (quoted.wrappedViewOnce && (quoted.message?.conversation || quoted.message?.extendedTextMessage)) ||
        quoted.message?.extendedTextMessage?.viewOnce ||
        (saved.wrappedViewOnce && (saved.message?.conversation || saved.message?.extendedTextMessage)) ||
        saved.message?.extendedTextMessage?.viewOnce,
      );

      if (isViewOnceText) {
        const text =
          quoted.message?.conversation ||
          quoted.message?.extendedTextMessage?.text ||
          saved.message?.conversation ||
          saved.message?.extendedTextMessage?.text ||
          stored?.content;

        if (text) {
          const target = args[0] === "me" ? botID : chatID;
          return sock.sendMessage(target, {
            text,
          });
        }
      }

      const actualMessage = quoted.message;
      const mediaType = Object.keys(actualMessage || {})[0];
      const media = actualMessage?.[mediaType];

      if (!media?.viewOnce) {
        return sock.sendMessage(chatID, {
          text: "Quoted message is not a view-once message.",
        });
      }

      const storedMedia = stored ? await getMedia(stored) : null;

      let type = mediaType.replace("Message", "").toLowerCase();
      let buffer;
      let caption = media.caption || "";
      let mimetype = media.mimetype || "audio/ogg; codecs=opus";
      let ptt = media.ptt || false;

      if (storedMedia) {
        buffer = storedMedia;
        type = stored.type || type;
        caption = stored.content || caption;
        mimetype = stored.mimetype || mimetype;
        ptt = Boolean(stored.ptt);
      } else {
        const stream = await sock.downloadContentFromMessage(media, type);

        buffer = Buffer.from([]);
        for await (const chunk of stream) {
          buffer = Buffer.concat([buffer, chunk]);
        }
      }

      const sendObject = {};

      if (type === "image") {
        sendObject.image = buffer;
        sendObject.caption = caption;
      } else if (type === "video") {
        sendObject.video = buffer;
        sendObject.caption = caption;
      } else if (type === "audio") {
        sendObject.audio = buffer;
        sendObject.mimetype = mimetype;
        sendObject.ptt = ptt;
      } else {
        sendObject.text = buffer;
        sendObject.fileName = "file";
      }
      if (args[0] === "me") {
        return await sock.sendMessage(botID, sendObject);
      }
      await sock.sendMessage(chatID, sendObject);
    } catch (err) {
      print("error", "vv error:", err);
      explicitLog(quotedMessage);
      sock.sendMessage(chatID, {
        text: "Failed to reveal view-once.",
      });
    }
  },
};
