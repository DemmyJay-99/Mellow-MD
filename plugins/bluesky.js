import { galleryDL } from "../lib/gallery-dl.js";
import { findUrl, isSupportedHost, sendMediaDirectory } from "../lib/downloader.js";
import { print } from "../lib/log.js";

const USAGE = "bluesky <Bluesky post URL> (or reply to a message with the URL)";
const HOSTS = ["bsky.app"];

export default {
  name: "bluesky",
  description: "Download images and videos from Bluesky posts",
  category: "Downloaders",
  usage: USAGE,
  aliases: ["bsky", "bskydl", "blueskydl"],
  execute: async ({ sock, args, ...mellow }) => {
    const { chatID, quotedMessage, quotedLink, quotedMessageText } = mellow;
    const quotedSource = quotedMessage ? quotedLink || quotedMessageText : null;
    const url = findUrl(args[0], quotedSource);

    if (!url) {
      await sock.sendMessage(chatID, { text: `Usage: ${USAGE}` });
      return;
    }

    if (!isSupportedHost(url, HOSTS)) {
      await sock.sendMessage(chatID, { text: "Please provide a valid Bluesky URL." });
      return;
    }

    try {
      const dir = await galleryDL(url);
      const stats = await sendMediaDirectory(sock, chatID, dir, { label: "file" });
      if (stats.total === 0) {
        await sock.sendMessage(chatID, { text: "No media found for this URL." });
      }
    } catch (error) {
      print("error", `Bluesky error: ${error.message}`);
      const text = error.message.includes("No results found")
        ? "No results found for this URL."
        : "Failed to download Bluesky content.";
      await sock.sendMessage(chatID, { text });
    }
  },
};
