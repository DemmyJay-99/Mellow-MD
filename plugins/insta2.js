import { ytVideo } from "../lib/yt.js";
import { print } from "../lib/log.js";

export default {
  name: "insta2",
  category: "Downloaders",
  aliases: ["ig2", "igdl2", "instadl2"],
  description: "Download Instagram videos with this command if insta command is not working",
  usage: "insta2 <Instagram URL> (or reply to a message with the URL)",
  execute: async ({ sock, args, ...mellow }) => {
    const { quotedMessage, quotedMessageText, chatID, quotedLink } = mellow;
    let url;
    if (args[0]) {
      url = args[0];
    } else if (quotedMessage) {
      url = quotedLink || quotedMessageText;
    }
    if (!url) {
      await sock.sendMessage(chatID, {
        text: "Usage: insta2 <Instagram URL> (or reply to a message with the URL)",
      });
      return;
    }
    function isInstagramUrl(url) {
      const instagramRegex =
        /(?:https?:\/\/)?(?:www\.)?instagram\.com\/(?:p|reel|reels|tv)\/([^/?#&]+)/i;
      return instagramRegex.test(url);
    }
    if (!isInstagramUrl(url)) {
      await sock.sendMessage(chatID, { text: "Invalid url" });
      return;
    }
    try {
      const file = await ytVideo(url);
      await sock.sendMessage(chatID, {
        video: { url: file },
      });
    } catch (error) {
      print("error", error);
      await sock.sendMessage(chatID, { text: "Failed to download video. Try insta instead." });
    }
  },
};
