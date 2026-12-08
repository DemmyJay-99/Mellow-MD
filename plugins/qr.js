import generateQR from "../lib/qr.js";
import { print } from "../lib/log.js";

export default {
  name: "qr",
  description: "Generate QR code",
  category: "Tools",
  usage: "qr <text>",
  execute: async ({ sock, args, ...mellow }) => {
    const { quotedMessageText, chatID } = mellow;
    try {
      let text;
      if (args[0]) {
        text = args.join(" ");
      } else if (quotedMessageText) {
        text = quotedMessageText;
      }
      if (!text) {
        await sock.sendMessage(chatID, {
          text: "Please provide text to generate QR code",
        });
        return;
      }
      const qr = await generateQR(text);
      await sock.sendMessage(chatID, {
        image: qr,
        caption: "Here is your QR code",
      });
    } catch (error) {
      print("error", "Error generating QR code:", error);
      await sock.sendMessage(chatID, {
        text: "Error generating QR code: " + error.message,
      });
    }
  },
};
