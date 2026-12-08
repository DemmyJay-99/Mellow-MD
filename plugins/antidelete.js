import { getAntidelete, isJid, setAntidelete } from "../lib/index.js";
import { explicitLog, print } from "../lib/log.js";
import store from "../lib/store.js";

export const handleMessageRevocation = async (sock, message) => {
  try {
    const action = await getAntidelete(sock);
    if (!action || action === "off") {
      return;
    }
    const msgID = message.message.protocolMessage.key.id;
    explicitLog(`Message with ID ${msgID} has been revoked.`);
    const original = await store.getMessage(msgID);
    if (!original) {
      explicitLog(`Original message with ID ${msgID} not found in the database.`);
      return;
    }
    let jid;
    if (action === "me") {
      jid = sock.user.id.split(":")[0] + "@s.whatsapp.net";
    } else if (isJid(action)) {
      jid = action;
    }
    if (original.mediaType === "image") {
      const media = await store.getMedia(original);
      if (!media) {
        print("error", `Media for message ID ${msgID} not found.`);
        return;
      }
      await new Promise((r) => setTimeout(r, 1500));
      await sock.sendMessage(
        jid,
        {
          image: media,
          caption: original.content || "",
        },
        { quoted: original },
      );
    } else if (original.mediaType === "video") {
      const media = await store.getMedia(original);
      if (!media) {
        print("error", `Media for message ID ${msgID} not found.`);
        return;
      }
      await new Promise((r) => setTimeout(r, 1500));
      await sock.sendMessage(
        jid,
        {
          video: media,
          caption: original.content || "",
        },
        { quoted: original },
      );
    } else if (original.mediaType === "sticker") {
      const media = await store.getMedia(original);
      if (!media) {
        print("error", `Media for message ID ${msgID} not found.`);
        return;
      }
      await new Promise((r) => setTimeout(r, 1500));
      await sock.sendMessage(
        jid,
        {
          sticker: media,
        },
        { quoted: original },
      );
    } else if (original.mediaType === "document") {
      const media = await store.getMedia(original);
      if (!media) {
        print("error", `Media for message ID ${msgID} not found.`);
        return;
      }
      await new Promise((r) => setTimeout(r, 1500));
      await sock.sendMessage(
        jid,
        {
          document: media,
          caption: original.content || "",
          fileName: original.fileName,
          mimetype: original.mimeType,
        },
        { quoted: original },
      );
    } else if (original.mediaType === "audio") {
      const media = await store.getMedia(original);
      if (!media) {
        print("error", `Media for message ID ${msgID} not found.`);
        return;
      }
      await new Promise((r) => setTimeout(r, 1500));
      await sock.sendMessage(
        jid,
        {
          audio: media,
          caption: original.content || "",
          ptt: original.audioPtt || false,
        },
        { quoted: original },
      );
    } else {
      await new Promise((r) => setTimeout(r, 1500));
      await sock.sendMessage(
        jid,
        {
          text: original.content || "",
        },
        { quoted: original },
      );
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
