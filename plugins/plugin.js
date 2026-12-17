import { commandHandler } from "../lib/command.js";
import { explicitLog, print } from "../lib/log.js";

export default {
  name: "plugin",
  description: "Install an external plugin",
  usage: "plugin <url> or reply to url with plugin",
  category: "Bot",
  aliases: ["install"],
  ownerOnly: true,
  execute: async ({ sock, args = [], chatID, quotedMessageText }) => {
    const text = args[0] || quotedMessageText;
    if (!text) {
      return sock.sendMessage(chatID, { text: "No URL provided" });
    }

    let url;
    try {
      url = new URL(text);
    } catch {
      return sock.sendMessage(chatID, { text: "Invalid URL" });
    }
    if (url.host !== "gist.github.com") {
      return sock.sendMessage(chatID, { text: "URL host not allowed." });
    }

    const gistId = url.pathname.split("/").filter(Boolean).at(-1)?.toLowerCase();
    if (!gistId || !/^[a-f0-9]+$/.test(gistId)) {
      return sock.sendMessage(chatID, { text: "Invalid Gist URL." });
    }

    try {
      const { name, conflict } = await commandHandler.installExternalPlugin(sock, gistId);
      if (conflict) {
        return sock.sendMessage(chatID, { text: `Command or alias "${conflict}" is already in use.` });
      }

      explicitLog(`Enabled ${name} for session ${sock.sessionId}`);
      return await sock.sendMessage(chatID, { text: `Installed ${name}.` });
    } catch (error) {
      print("error", "Error installing plugin:", error);
      return sock.sendMessage(chatID, { text: "Failed to install plugin" });
    }
  },
};
