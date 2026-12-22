import { galleryDL } from "../lib/gallery-dl.js";
import { findUrl, isSupportedHost, sendMediaDirectory } from "../lib/downloader.js";
import { print } from "../lib/log.js";

const USAGE = "pinterest <Pinterest URL> (or reply to a message with the URL)";
const HOSTS = [
  "pinterest.com",
  "pinterest.co.uk",
  "pinterest.ca",
  "pinterest.com.au",
  "pinterest.de",
  "pinterest.fr",
  "pinterest.es",
  "pinterest.it",
  "pin.it",
];

export default {
  name: "pinterest",
  description: "Download Pinterest pins, boards and sections",
  category: "Downloaders",
  usage: USAGE,
  aliases: ["pinterestdl", "pindl"],
  execute: async ({ sock, args, ...mellow }) => {
    const { chatID, quotedMessage, quotedLink, quotedMessageText } = mellow;
    const quotedSource = quotedMessage ? quotedLink || quotedMessageText : null;
    const url = findUrl(args[0], quotedSource);

    if (!url) {
      await sock.sendMessage(chatID, { text: `Usage: ${USAGE}` });
      return;
    }

    if (!isSupportedHost(url, HOSTS)) {
      await sock.sendMessage(chatID, { text: "Please provide a valid Pinterest URL." });
      return;
    }

    try {
      const dir = await galleryDL(url);
      const stats = await sendMediaDirectory(sock, chatID, dir, { label: "file" });
      if (stats.total === 0) {
        await sock.sendMessage(chatID, { text: "No media found for this URL." });
      }
    } catch (error) {
      print("error", `Pinterest error: ${error.message}`);
      const text = error.message.includes("No results found")
        ? "No results found for this URL."
        : "Failed to download Pinterest content.";
      await sock.sendMessage(chatID, { text });
    }
  },
};
