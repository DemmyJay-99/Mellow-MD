import { unwrapMessage } from "zapo-js";
import { toGifPlaybackVideo } from "../lib/ffmpeg.js";
import { print } from "../lib/log.js";

export default {
  name: "togif",
  description: "Convert a replied video to a WhatsApp GIF",
  usage: "Reply to a video with .togif",
  category: "Media",
  execute: async ({ sock, msg, chatID, quotedMessage }) => {
    const quoted = unwrapMessage(quotedMessage ?? {});
    const mediaKey =
      ["videoMessage", "ptvMessage"].find((key) => quoted[key]) ??
      (quoted.documentMessage?.mimetype?.toLowerCase().startsWith("video/") ? "documentMessage" : null);

    if (!mediaKey) {
      return sock.sendMessage(chatID, { text: "Reply to a video with .togif." });
    }

    try {
      const source = await sock.downloadBuffer({ [mediaKey]: quoted[mediaKey] });
      const video = await toGifPlaybackVideo(source);
      await sock.sendMessage(chatID, { video, mimetype: "video/mp4", gifPlayback: true }, { quoted: msg });
    } catch (error) {
      print("error", "togif conversion failed", error);
      await sock.sendMessage(chatID, { text: "Could not convert that video to a GIF." });
    }
  },
};
