import { isSenderAdmin } from "../lib/index.js";
import { print } from "../lib/log.js";

const COLOR_SCHEMES = [
  "Default-Blue@Minimal",
  "Default-Blue@Tonal@Minimal",
  "Emerald@Minimal",
  "Emerald@Tonal@Minimal",
  "Pink@Minimal",
  "Red@Minimal",
  "Royal-Blue@Minimal",
  "Tyrian-Purple@Minimal",
  "WhatsApp-Green@Minimal",
];

const HELP =
  "Usage:\n" + ".gcbubble <1-9>\n\n" + "Bubble colors:\n" + COLOR_SCHEMES.map((id, i) => `${i + 1}. ${id}`).join("\n");

export default {
  name: "gcbubble",
  description: "Set the group chat bubble color scheme",
  category: "Group",
  usage: HELP,
  aliases: ["bubble", "gccolor", "chatbubble"],
  execute: async ({ client, sock, args, ...mellow }) => {
    const wa = client || sock;
    const { chatID, chatIDisGroup, senderID } = mellow;

    if (!chatIDisGroup) {
      return wa.sendMessage(chatID, { text: "This command only works in groups." });
    }

    const isAdmin = await isSenderAdmin(wa, senderID, chatID).catch(() => false);
    if (!isAdmin) {
      return wa.sendMessage(chatID, { text: "Admin only." });
    }

    const choice = Number.parseInt(args[0], 10);
    if (!Number.isInteger(choice) || choice < 1 || choice > COLOR_SCHEMES.length) {
      return wa.sendMessage(chatID, { text: HELP });
    }

    const colorSchemeId = COLOR_SCHEMES[choice - 1];
    const chatTheme = wa.chatTheme || wa.client?.chatTheme;

    try {
      await chatTheme.set(chatID, { colorSchemeId });
      return wa.sendMessage(chatID, { text: `Bubble color set to ${colorSchemeId}.` });
    } catch (error) {
      print("error", "gcbubble error:", error);
      return wa.sendMessage(chatID, {
        text: `Failed to set bubble color: ${error?.message || error}`,
      });
    }
  },
};
