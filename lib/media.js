import sharp from "sharp";
import { toVideo } from "./ffmpeg.js";

export function getVideoMediaKey(message) {
  const key = ["videoMessage", "ptvMessage"].find((key) => message[key]);
  return key ?? (message.documentMessage?.mimetype?.toLowerCase().startsWith("video/") ? "documentMessage" : null);
}

export async function animatedStickerToVideo(buffer) {
  const sticker = sharp(buffer, { animated: true });
  const { pages = 1 } = await sticker.metadata();
  if (pages < 2) return null;

  // Sharp reads animated WebP on builds where FFmpeg cannot decode it.
  const gif = await sticker.flatten({ background: "#ffffff" }).gif({ keepDuplicateFrames: true }).toBuffer();
  return toVideo(gif, "gif");
}
