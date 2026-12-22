import { galleryDL } from "../lib/gallery-dl.js";
import { ytVideo } from "../lib/yt.js";
import { findUrl, isSupportedHost, sendMediaDirectory, sendMediaFiles } from "../lib/downloader.js";
import { print } from "../lib/log.js";

const USAGE = "reddit <Reddit URL> (or reply to a message with the URL)";
const HOSTS = ["reddit.com", "redd.it"];

export default {
  name: "reddit",
  description: "Download Reddit images, galleries and videos",
  category: "Downloaders",
  usage: USAGE,
  aliases: ["rd", "redditdl"],
  execute: async ({ sock, args, ...mellow }) => {
    const { chatID, quotedMessage, quotedLink, quotedMessageText } = mellow;
    const quotedSource = quotedMessage ? quotedLink || quotedMessageText : null;
    const url = findUrl(args[0], quotedSource);

    if (!url) {
      await sock.sendMessage(chatID, { text: `Usage: ${USAGE}` });
      return;
    }

    if (!isSupportedHost(url, HOSTS)) {
      await sock.sendMessage(chatID, { text: "Please provide a valid Reddit URL." });
      return;
    }

    try {
      const dir = await galleryDL(url);
      const stats = await sendMediaDirectory(sock, chatID, dir, { label: "file" });
      if (stats.total > 0) return;
    } catch (error) {
      print("warning", `Reddit gallery-dl failed: ${error.message}`);
    }

    try {
      const filepath = await ytVideo(url);
      await sendMediaFiles(sock, chatID, [filepath], { label: "file" });
    } catch (error) {
      print("error", `Reddit error: ${error.message}`);
      const text = error.message.includes("No results found")
        ? "No results found for this URL."
        : "Failed to download Reddit content.";
      await sock.sendMessage(chatID, { text });
    }
  },
};
