import { isSenderAdmin } from "../lib/index.js";

const HELP =
  "Usage:\n" +
  ".setwallpaper (reply to image)\n" +
  ".setwallpaper <image url>\n" +
  ".setwallpaper clear\n" +
  ".setwallpaper stock <id> [dim]\n" +
  ".setwallpaper solid <lightArgb> [darkArgb]";

function parseDim(value) {
  if (value === undefined || value === null || value === "") return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) return undefined;
  const rounded = Math.round(n);
  if (rounded < 0 || rounded > 100) return undefined;
  return rounded;
}

async function getQuotedImageBuffer(client, quotedMessage) {
  const msg = quotedMessage?.imageMessage ? quotedMessage : quotedMessage?.message || quotedMessage;
  const image = msg?.imageMessage;
  if (!image) return null;
  return await client.downloadBuffer(image);
}

export default {
  name: "setwallpaper",
  description: "Set a WhatsApp group chat wallpaper/theme",
  category: "Group",
  usage: HELP,
  aliases: ["wallpaper", "chatwallpaper", "settheme"],
  execute: async ({ client, sock, args, ...mellow }) => {
    const wa = client || sock;
    const { chatID, chatIDisGroup, senderID, quotedMessage, fromMe } = mellow;

    if (!chatIDisGroup) {
      return wa.sendMessage(chatID, { text: "This command only works in groups." });
    }

    const isAdmin = fromMe || (await isSenderAdmin(wa, senderID, chatID));
    if (!isAdmin) {
      return wa.sendMessage(chatID, { text: "Admin only." });
    }

    const chatTheme = wa.chatTheme || wa.client?.chatTheme;
    if (!chatTheme || typeof chatTheme.set !== "function") {
      return wa.sendMessage(chatID, {
        text: "Chat theme is unavailable on this session. Make sure the bot is connected with the chat-theme plugin enabled.",
      });
    }

    const sub = (args[0] || "").toLowerCase();

    try {
      if (sub === "clear" || sub === "reset" || sub === "default") {
        await chatTheme.clear(chatID);
        return wa.sendMessage(chatID, { text: "Chat wallpaper cleared." });
      }

      if (sub === "stock") {
        const stockImageId = args[1];
        if (!stockImageId) return wa.sendMessage(chatID, { text: "Usage: .setwallpaper stock <id> [dim]" });
        const dimLevel = parseDim(args[2]);
        await chatTheme.set(chatID, { stockImageId, ...(dimLevel !== undefined ? { dimLevel } : {}) });
        return wa.sendMessage(chatID, { text: "Stock chat wallpaper set." });
      }

      if (sub === "solid") {
        const backgroundLightArgb = args[1];
        if (backgroundLightArgb === undefined) {
          return wa.sendMessage(chatID, { text: "Usage: .setwallpaper solid <lightArgb> [darkArgb]" });
        }
        const backgroundDarkArgb = args[2];
        await chatTheme.set(chatID, {
          solidColor: {
            backgroundLightArgb: Number(backgroundLightArgb),
            ...(backgroundDarkArgb !== undefined ? { backgroundDarkArgb: Number(backgroundDarkArgb) } : {}),
          },
        });
        return wa.sendMessage(chatID, { text: "Solid chat wallpaper set." });
      }

      const quotedBuffer = await getQuotedImageBuffer(wa, quotedMessage);
      const urlArg = args.find((a) => /^https?:\/\//i.test(a));
      const dimLevel = parseDim(args.find((a) => /^-?\d+$/.test(a)));

      if (quotedBuffer) {
        await chatTheme.set(chatID, {
          image: quotedBuffer,
          ...(dimLevel !== undefined ? { dimLevel } : {}),
        });
        return wa.sendMessage(chatID, { text: "Chat wallpaper updated." });
      }

      if (urlArg) {
        await chatTheme.set(chatID, {
          image: urlArg,
          ...(dimLevel !== undefined ? { dimLevel } : {}),
        });
        return wa.sendMessage(chatID, { text: "Chat wallpaper updated." });
      }

      return wa.sendMessage(chatID, { text: HELP });
    } catch (error) {
      console.error("setwallpaper error:", error);
      return wa.sendMessage(chatID, {
        text: `Failed to set chat wallpaper: ${error?.message || error}`,
      });
    }
  },
};
