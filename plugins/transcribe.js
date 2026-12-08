import { transcribeAudio } from "../lib/transcribe.js";
import { print } from "../lib/log.js";
export default {
  name: "transcribe",
  description: "Transcribes voice notes",
  usage: "reply to an audio message with transcribe",
  category: "Tools",
  aliases: ["ts"],
  execute: async ({ sock, ...mellow }) => {
    const { chatID, quotedMessage } = mellow;
    const audioMessage = quotedMessage?.audioMessage;
    if (!audioMessage) {
      return await sock.sendMessage(chatID, { text: "Please reply to an audio message to transcribe." });
    }
    if (!process.env.GROQ_API_KEY) {
      return await sock.sendMessage(chatID, {
        text: "API key not configured. Please set GROQ_API_KEY environment variable.",
      });
    }
    try {
      const stream = await sock.downloadContentFromMessage(audioMessage, "audio");
      const transcript = await transcribeAudio(stream);
      await sock.sendMessage(chatID, { text: transcript });
    } catch (error) {
      print("error", "Transcription error:", error);
      await sock.sendMessage(chatID, { text: "Sorry, an error occurred while transcribing the audio." });
    }
  },
};
