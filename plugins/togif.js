import { unwrapMessage } from "zapo-js";
import { toGifPlaybackVideo } from "../lib/ffmpeg.js";
import { animatedStickerToVideo, getVideoMediaKey } from "../lib/media.js";
import { print } from "../lib/log.js";

export default {
  name: "togif",
  description: "Convert a video or animated sticker to a WhatsApp GIF",
  usage: "Reply to a video or animated sticker with .togif",
  category: "Media",
  execute: async ({ sock, msg, chatID, quotedMessage }) => {
    const quoted = unwrapMessage(quotedMessage ?? {});
    const mediaKey = getVideoMediaKey(quoted) ?? (quoted.stickerMessage ? "stickerMessage" : null);

    if (!mediaKey) {
      return sock.sendMessage(chatID, { text: "Reply to a video or animated sticker with .togif." });
    }

    try {
      const source = await sock.downloadBuffer({ [mediaKey]: quoted[mediaKey] });
      const video =
        mediaKey === "stickerMessage" ? await animatedStickerToVideo(source) : await toGifPlaybackVideo(source);
      if (!video) {
        return sock.sendMessage(chatID, { text: "Reply to an animated sticker to convert it to a GIF." });
      }
      await sock.sendMessage(chatID, { video, mimetype: "video/mp4", gifPlayback: true }, { quoted: msg });
    } catch (error) {
      print("error", "togif conversion failed", error);
      await sock.sendMessage(chatID, { text: "Could not convert that reply to a GIF." });
    }
  },
};
