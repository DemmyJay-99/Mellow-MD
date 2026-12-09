import { unwrapMessage } from "zapo-js";
import { toVideo } from "../lib/ffmpeg.js";
import { animatedStickerToVideo } from "../lib/media.js";
import { print } from "../lib/log.js";

export default {
  name: "mp4",
  description: "Convert a video or animated sticker to MP4",
  usage: "Reply to a video, document, or animated sticker with .mp4",
  category: "Media",
  execute: async ({ sock, msg, chatID, quotedMessage }) => {
    const quoted = unwrapMessage(quotedMessage ?? {});
    const mediaKey = ["videoMessage", "documentMessage", "stickerMessage"].find((key) => quoted[key]);
    if (!mediaKey) {
      return sock.sendMessage(chatID, { text: "Reply to a video, document, or animated sticker with .mp4." });
    }

    try {
      const source = await sock.downloadBuffer({ [mediaKey]: quoted[mediaKey] });
      const video =
        mediaKey === "stickerMessage" ? await animatedStickerToVideo(source) : await toVideo(source, "video");
      if (!video) {
        return sock.sendMessage(chatID, { text: "Reply to an animated sticker to convert it to MP4." });
      }
      await sock.sendMessage(chatID, { video, mimetype: "video/mp4" }, { quoted: msg });
    } catch (error) {
      print("error", "MP4 conversion failed", error);
      await sock.sendMessage(chatID, { text: "Conversion to MP4 failed." });
    }
  },
};
