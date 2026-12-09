import { unwrapMessage } from "zapo-js";
import { extractVideoFrame } from "../lib/ffmpeg.js";
import { getVideoMediaKey } from "../lib/media.js";
import { print } from "../lib/log.js";

export default {
  name: "frame",
  description: "Extract a still image from a video",
  usage: "Reply to a video with .frame [seconds]",
  category: "Media",
  execute: async ({ sock, msg, chatID, quotedMessage, args = [] }) => {
    const quoted = unwrapMessage(quotedMessage ?? {});
    const mediaKey = getVideoMediaKey(quoted);
    if (!mediaKey) {
      return sock.sendMessage(chatID, { text: "Reply to a video with .frame or .frame 3." });
    }

    const [time = "0"] = args;
    if (args.length > 1 || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(time)) {
      return sock.sendMessage(chatID, { text: "Give a nonnegative time in seconds, for example .frame 0.5." });
    }

    try {
      const video = await sock.downloadBuffer({ [mediaKey]: quoted[mediaKey] });
      const seconds = time.replace(/^\./, "0.");
      const image = await extractVideoFrame(video, seconds);
      await sock.sendMessage(chatID, { image, mimetype: "image/png" }, { quoted: msg });
    } catch (error) {
      print("error", "Frame extraction failed", error);
      await sock.sendMessage(chatID, { text: "Could not extract a frame. Try a time within the video." });
    }
  },
};
