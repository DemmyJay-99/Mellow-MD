import { proto } from "zapo-js";
import { getGclabel, setGclabel, isSenderAdmin } from "../lib/index.js";
import { print } from "../lib/log.js";

const HELP =
  "Usage:\n" +
  ".gclabel <label>  - set your member label (keeps the admin badge)\n" +
  '.gclabel admin    - admins get the admin badge (keeps the label); others get the "admin" label';

async function setMemberLabel(wa, groupJid, { label = "", showAdminBadge = false } = {}) {
  if (!String(groupJid).endsWith("@g.us")) throw new Error("This only works on groups.");

  return wa.relayMessage(
    groupJid,
    {
      protocolMessage: {
        type: proto.Message.ProtocolMessage.Type.GROUP_MEMBER_LABEL_CHANGE,
        memberLabel: {
          label,
          labelTimestamp: Math.floor(Date.now() / 1000),
          ...(showAdminBadge && { showAdminBadge: true }),
        },
      },
    },
    {},
  );
}

export default {
  name: "gclabel",
  description: "Set your member label, or the admin badge if you are an admin",
  category: "Group",
  usage: HELP,
  aliases: ["label", "gcl"],
  ownerOnly: true,
  execute: async ({ sock, args, ...mellow }) => {
    const wa = sock;
    const { chatID, chatIDisGroup, senderID } = mellow;

    if (!chatIDisGroup) {
      return wa.sendMessage(chatID, { text: "This command only works in groups." });
    }

    const label = args.join(" ").trim().slice(0, 60);
    if (!label) {
      return wa.sendMessage(chatID, { text: HELP });
    }

    const state = await getGclabel(wa, chatID);
    let next = { label: state.label || "", badge: Boolean(state.badge) };

    try {
      if (label.toLowerCase() === "admin") {
        const isAdmin = await isSenderAdmin(wa, senderID, chatID).catch(() => false);
        if (isAdmin) {
          next = { ...next, badge: true };
          await setGclabel(wa, chatID, next);
          await setMemberLabel(wa, chatID, { label: next.label, showAdminBadge: true });
          return wa.sendMessage(chatID, { text: "Admin badge enabled." });
        }
        next = { ...next, label: "admin" };
        await setGclabel(wa, chatID, next);
        await setMemberLabel(wa, chatID, { label: next.label, showAdminBadge: next.badge });
        return wa.sendMessage(chatID, { text: 'Member label set to "admin".' });
      }

      next = { ...next, label };
      await setGclabel(wa, chatID, next);
      await setMemberLabel(wa, chatID, { label: next.label, showAdminBadge: next.badge });
      return wa.sendMessage(chatID, { text: `Member label set to ${label}.` });
    } catch (error) {
      print("error", "gclabel error:", error);
      return wa.sendMessage(chatID, {
        text: `Failed to update member label: ${error?.message || error}`,
      });
    }
  },
};
