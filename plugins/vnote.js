import { toOpus } from "../lib/ffmpeg.js";
import { print } from "../lib/log.js";
export default {
  name: "vnote",
  description: "Convert audio/video to vnote",
  category: "Media",
  usage: "Reply to a video or document message with .mp3 to convert it to MP3",
  execute: async ({ sock, msg, ...mellow }) => {
    const { quotedMessage, chatID } = mellow;
    try {
      const mediaMessage = quotedMessage?.videoMessage || quotedMessage?.documentMessage || quotedMessage?.audioMessage;
      if (!mediaMessage) {
        return sock.sendMessage(chatID, {
          text: "Reply to a video, audio or document message.",
        });
      }
      let type;
      if (quotedMessage?.videoMessage) type = "video";
      else if (quotedMessage?.documentMessage) type = "document";
      else if (quotedMessage?.audioMessage) type = "audio";
      const stream = await sock.downloadContentFromMessage(mediaMessage, type);
      const chunks = [];
      for await (const chunk of stream) {
        chunks.push(chunk);
      }
      const buffer = Buffer.concat(chunks);

      const audioBuffer = await toOpus(buffer, undefined, mediaMessage.mimetype.split("/")[1]);
      await sock.sendMessage(
        chatID,
        {
          audio: audioBuffer,
          mimetype: "audio/ogg; codecs=opus",
          ptt: true,
        },
        { quoted: msg },
      );
    } catch (e) {
      print("error", "vnote error:", e);
      await sock.sendMessage(chatID, {
        text: "Conversion to vnote failed.",
      });
    }
  },
};
