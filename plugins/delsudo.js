import { isSudo, removeSudoUser } from "../lib/sudo.js";

export default {
  name: "delsudo",
  description: "Remove a user from sudo",
  category: "Sudo",
  usage: "Reply to a user or mention one.",
  aliases: ["removesudo", "unsudo", "dsudo"],
  ownerOnly: true,
  execute: async ({ sock, ...mellow }) => {
    const { chatID, ctxInfo } = mellow;
    let targetJid;
    if (ctxInfo?.participant) {
      targetJid = ctxInfo.participant;
    } else if (ctxInfo?.mentionedJid?.length) {
      targetJid = ctxInfo.mentionedJid[0];
    } else {
      await sock.sendMessage(chatID, {
        text: "Reply to a user or mention one.",
      });
      return;
    }
    if (!isSudo(sock, targetJid)) {
      await sock.sendMessage(chatID, {
        text: "User is not sudo.",
      });
      return;
    }
    removeSudoUser(sock, targetJid);
    await sock.sendMessage(chatID, { text: `${targetJid} is no longer sudo` });
  },
};
