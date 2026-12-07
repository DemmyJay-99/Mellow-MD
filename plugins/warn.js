import { getWarns, setWarns, isSenderAdmin } from "../lib/index.js";
import normaliseJidToPN from "../lib/normaliseJidToPN.js";
const WARN_LIMIT = Number(process.env.WARN_LIMIT) || 3;

export default {
  name: "warn",
  description: "Warn a user",
  category: "Group",
  usage: "warn <@user>",
  execute: async ({ sock, ...mellow }) => {
    const { chatID, chatIDisGroup, senderID, ctxInfo } = mellow;
    if (!chatIDisGroup) {
      return sock.sendMessage(chatID, {
        text: "This command only works in groups.",
      });
    }
    const isAdmin = await isSenderAdmin(sock, senderID, chatID);
    if (!isAdmin) {
      return sock.sendMessage(chatID, { text: "You are not an admin." });
    }
    let targetJid = ctxInfo?.participant || ctxInfo?.mentionedJid?.[0];
    if (!targetJid) {
      return sock.sendMessage(chatID, {
        text: "Please mention a user to warn.",
      });
    }
    targetJid = (await normaliseJidToPN(sock, targetJid)) + "@s.whatsapp.net";
    const warnCount = await getWarns(sock, chatID, targetJid);
    if (warnCount + 1 >= WARN_LIMIT) {
      await sock.groupParticipantsUpdate(chatID, [targetJid], "remove");
      await sock.sendMessage(chatID, {
        text: `@${targetJid.split("@")[0]} has been kicked for too many warnings.`,
        mentions: [targetJid],
      });
      await setWarns(sock, chatID, targetJid, 0);
      return;
    } else {
      const newWarnCount = warnCount + 1;
      await setWarns(sock, chatID, targetJid, newWarnCount);
      await sock.sendMessage(chatID, {
        text: `@${targetJid.split("@")[0]} has been warned. Warn count: ${newWarnCount}`,
        mentions: [targetJid],
      });
    }
  },
};
