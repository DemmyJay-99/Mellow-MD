import fs from "fs";
import { join } from "path";
import { randomBytes } from "crypto";
import { hasAudio, toOpus, videoToWebp } from "../lib/ffmpeg.js";
import os from "os";
import { addStickerMeta } from "../lib/sticker.js";

const STICKER_SECONDS = 15;

const USAGE =
  "Reply to a video with asticker to turn it into an audio sticker.\n" +
  "Or reply to a voice note / song with asticker to save its audio, then reply to any sticker with asticker to add it.";

const saved = new Map();

const tempName = () => `asticker-${randomBytes(6).toString("hex")}`;
const TEMP_DIR = os.tmpdir();

const uploadVoice = async (sock, buffer, seconds) => {
  const audio = await toOpus(buffer, seconds);
  const { audioMessage } = await sock.prepareWAMessageMedia({
    audio,
    mimetype: "audio/ogg; codecs=opus",
    ptt: true,
  });
  return { ...audioMessage, ptt: true, seconds };
};

const sendAudioSticker = async (sock, chatID, stickerMessage, audioMessage) => {
  return sock.relayMessage(chatID, {
    messageContextInfo: { messageSecret: randomBytes(32) },
    audioStickerMessage: {
      message: {
        stickerMessage: {
          ...stickerMessage,
          isAnimated: true,
          audioMessage,
        },
      },
    },
  });
};

export default {
  name: "asticker",
  description: "audio sticker from a video, or add saved audio to a sticker",
  usage:
    "Reply to a video with asticker to turn it into an audio sticker.\n" +
    "Or reply to a voice note / song with asticker to save its audio, then reply to any sticker with asticker to add it.",
  aliases: ["astick", "astik"],
  category: "Media",
  execute: async (sock, msg, args, mellow) => {
    const { chatID, quotedMessage, msgID, senderID } = mellow;
    const key = `${chatID}:${senderID}`;

    if (quotedMessage?.audioMessage) {
      saved.set(key, quotedMessage.audioMessage);
      return sock.sendMessage(chatID, { text: "Audio saved. Now reply to a sticker with asticker to add it." });
    }

    if (quotedMessage?.videoMessage) {
      const dlPath = join(TEMP_DIR, `${msgID || tempName()}.mp4`);
      await sock.downloadToFile({ videoMessage: quotedMessage.videoMessage }, dlPath);
      try {
        if (!(await hasAudio(dlPath))) {
          return sock.sendMessage(chatID, { text: "That video has no audio." });
        }
        const videoBuffer = await fs.promises.readFile(dlPath);
        const [webp, audioMessage] = await Promise.all([
          addStickerMeta(await videoToWebp(videoBuffer, STICKER_SECONDS)),
          uploadVoice(sock, videoBuffer, STICKER_SECONDS),
        ]);
        const { stickerMessage } = await sock.prepareWAMessageMedia({
          sticker: webp,
          mimetype: "image/webp",
        });
        return sendAudioSticker(sock, chatID, stickerMessage, audioMessage);
      } finally {
        fs.rmSync(dlPath, { force: true });
      }
    }

    if (quotedMessage?.stickerMessage) {
      const audioMessage = saved.get(key);
      if (!audioMessage) {
        return sock.sendMessage(chatID, {
          text: "No saved audio. Reply to a voice note or song with asticker first.",
        });
      }
      return sendAudioSticker(sock, chatID, quotedMessage.stickerMessage, audioMessage);
    }
    return sock.sendMessage(chatID, { text: USAGE });
  },
};
