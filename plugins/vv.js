import { explicitLog, print } from "../lib/log.js";
import { getMedia, getMessage } from "../lib/store.js";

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
      const viewOnceText = quotedMessage.message?.extendedTextMessage?.text;
      if (viewOnceText) {
        return sock.sendMessage(chatID, {
          text: viewOnceText,
        });
      }
      let actualMessage = quotedMessage;

      if (quotedMessage?.viewOnceMessage?.message) {
        actualMessage = quotedMessage.viewOnceMessage.message;
      } else if (quotedMessage?.viewOnceMessageV2?.message) {
        actualMessage = quotedMessage.viewOnceMessageV2.message;
      } else if (quotedMessage?.viewOnceMessageV2Extension?.message) {
        actualMessage = quotedMessage.viewOnceMessageV2Extension.message;
      }

      const mediaType = Object.keys(actualMessage)[0];
      const media = actualMessage[mediaType];

      if (!media?.viewOnce) {
        return sock.sendMessage(chatID, {
          text: "Quoted message is not a view-once message.",
        });
      }

      const quotedId = ctxInfo?.stanzaId;
      const stored = quotedId ? await getMessage(sock.sessionId || "default", quotedId) : null;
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
      explicitLog(quotedMessage)
      sock.sendMessage(chatID, {
        text: "❌ Failed to reveal view-once.",
      });
    }
  },
};
