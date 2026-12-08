import { Sticker, StickerTypes } from "wa-sticker-formatter";

export default {
  name: "take",
  description: "Change the sticker by updating it's metadata",
  usage: "Reply to a sticker with .take",
  category: "Media",
  execute: async ({ sock, args, ...mellow }) => {
    const { chatID, quotedMessage } = mellow;
    if (!quotedMessage) {
      await sock.sendMessage(chatID, {
        text: "Reply to a sticker with .take",
      });
      return;
    }
    const sticker = quotedMessage.stickerMessage;
    if (!sticker) {
      await sock.sendMessage(chatID, {
        text: "Reply to a sticker with .take",
      });
      return;
    }
    const [stickerNameRaw, stickerAuthorRaw] = (process.env.STICKER_PACKNAME || "").split(",");
    const stickerName = args[0] || stickerNameRaw || "Mellow MD";
    const author = args[1] || stickerAuthorRaw || "Mellow";
    const buffer = await sock.downloadBuffer({ stickerMessage: sticker });
    const newSticker = await new Sticker(buffer, {
      pack: stickerName,
      author,
      type: StickerTypes.FULL,
      quality: 50,
      background: "transparent",
    }).build();
    await sock.sendMessage(chatID, { sticker: newSticker });
  },
};
