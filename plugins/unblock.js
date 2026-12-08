import { print } from "../lib/log.js";
export default {
  name: "unblock",
  description: "unblock a user on WhatsApp",
  category: "Owner",
  usage: "Reply to a user, mention them, or use `.unblock <number>`.",
  ownerOnly: true,
  execute: async ({ sock, args, ...mellow }) => {
    const { chatID, ctxInfo } = mellow;
    let targetJid;
    if (ctxInfo?.participant) {
      targetJid = ctxInfo.participant;
    } else if (ctxInfo?.mentionedJid?.length) {
      targetJid = ctxInfo.mentionedJid[0];
    } else if (args[0]) {
      const num = args[0].replace(/\D/g, "");
      if (!num) {
        await sock.sendMessage(chatID, {
          text: "Provide a valid number.",
        });
        return;
      }
      targetJid = num + "@s.whatsapp.net";
    } else {
      await sock.sendMessage(chatID, {
        text: "Reply to a user or mention one, or use `.unblock <number>`.",
      });
      return;
    }

    try {
      await sock.updateBlockStatus(targetJid, "unblock");
      await sock.sendMessage(chatID, {
        text: `Unblocked`,
      });
    } catch (err) {
      print("error", "block error:", err);
      await sock.sendMessage(chatID, {
        text: "Failed to unblock user.",
      });
    }
  },
};
