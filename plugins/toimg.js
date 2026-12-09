import sharp from "sharp";
import { unwrapMessage } from "zapo-js";
import { print } from "../lib/log.js";

export default {
  name: "toimg",
  description: "Convert a sticker to PNG",
  usage: "Reply to a sticker with .toimg",
  category: "Media",
  execute: async ({ sock, msg, chatID, quotedMessage }) => {
    const { stickerMessage } = unwrapMessage(quotedMessage ?? {});
    if (!stickerMessage) {
      return sock.sendMessage(chatID, { text: "Reply to a sticker with .toimg." });
    }

    try {
      const sticker = await sock.downloadBuffer({ stickerMessage });
      const image = await sharp(sticker).png().toBuffer();
      await sock.sendMessage(chatID, { image, mimetype: "image/png" }, { quoted: msg });
    } catch (error) {
      print("error", "Sticker to PNG conversion failed", error);
      await sock.sendMessage(chatID, { text: "Could not convert that sticker to PNG." });
    }
  },
};
