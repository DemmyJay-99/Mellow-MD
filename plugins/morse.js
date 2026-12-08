import { encode } from "morsee";
import { print } from "../lib/log.js";

export default {
  name: "morse",
  description: "Convert text to morse code",
  category: "Fun",
  usage: "morse <text>",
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
          text: "Please provide text to convert to morse code",
        });
        return;
      }
      const morse = encode(text);
      await sock.sendMessage(chatID, {
        text: morse,
      });
    } catch (error) {
      print("error", "Error converting text to morse code:", error);
      await sock.sendMessage(chatID, {
        text: "Error converting text to morse code: " + error.message,
      });
    }
  },
};
