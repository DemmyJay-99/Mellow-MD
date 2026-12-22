import { getAntidelete, isJid, setAntidelete } from "../lib/index.js";
import { explicitLog, print } from "../lib/log.js";
import { getMedia, getMessage } from "../lib/store.js";

function buildQuoted(original) {
  let message = null;
  try {
    message = original.rawMessage ? JSON.parse(original.rawMessage) : null;
  } catch {}
  if (!message) {
    if (original.content) message = { conversation: original.content };
    else return undefined;
  }
  return {
    key: {
      remoteJid: original.jid,
      fromMe: Boolean(original.fromMe),
      id: original.id,
      participant: original.senderJid || undefined,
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

    const original = await getMessage(sock.sessionId || "default", msgID);
    if (!original) {
      explicitLog(`Original message with ID ${msgID} not found in the message store.`);
      return;
    }
    if (original.fromMe) return;

    let jid;
    if (action === "me") {
      jid = sock.user.id.split(":")[0] + "@s.whatsapp.net";
    } else if (isJid(action)) {
      jid = action;
    } else {
      return;
    }

    const quoted = buildQuoted(original);
    const caption = original.content || "";

    await new Promise((r) => setTimeout(r, 1500));

    const media = await getMedia(original);
    if (media) {
      if (original.type === "image") {
        await sock.sendMessage(jid, { image: media, caption }, { quoted });
      } else if (original.type === "video") {
        await sock.sendMessage(jid, { video: media, caption }, { quoted });
      } else if (original.type === "sticker") {
        await sock.sendMessage(jid, { sticker: media }, { quoted });
      } else if (original.type === "document") {
        await sock.sendMessage(
          jid,
          {
            document: media,
            caption,
            fileName: original.fileName || "file",
            mimetype: original.mimetype || undefined,
          },
          { quoted },
        );
      } else if (original.type === "audio") {
        await sock.sendMessage(
          jid,
          {
            audio: media,
            mimetype: original.mimetype || "audio/ogg; codecs=opus",
            ptt: Boolean(original.ptt),
          },
          { quoted },
        );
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
