import { commandHandler } from "../lib/command.js";
import { explicitLog, print } from "../lib/log.js";

export default {
  name: "delplugin",
  description: "Uninstall an external plugin",
  usage: "delplugin <plugin name>",
  category: "Bot",
  ownerOnly: true,
  aliases: ["uninstall"],
  execute: async ({ sock, args = [], chatID }) => {
    const requested = args[0];
    if (!requested) {
      return sock.sendMessage(chatID, { text: "No plugin name provided" });
    }

    try {
      const name = commandHandler.uninstallExternalPlugin(sock, requested);
      if (!name) {
        return sock.sendMessage(chatID, { text: "External plugin not found." });
      }
      explicitLog(`Removed access to ${name} from session ${sock.sessionId}`);
      return await sock.sendMessage(chatID, { text: `Uninstalled ${name}.` });
    } catch (error) {
      print("error", "Failed to revoke external plugin access:", error);
      return sock.sendMessage(chatID, { text: "Failed to uninstall plugin" });
    }
  },
};
