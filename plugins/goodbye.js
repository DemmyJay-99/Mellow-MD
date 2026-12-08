import { isGoodbyeOn, setGoodbye, isSenderAdmin } from "../lib/index.js";
import { print } from "../lib/log.js";

export const handleGoodbyeEvent = async (sock, chatID, participants) => {
  const isGoodByeEnabled = await isGoodbyeOn(sock, chatID);
  if (!isGoodByeEnabled) return;
  const metadata = await sock.groupMetadata(chatID);
  const groupName = metadata.subject || "this group";
  for (const participant of participants) {
    const goodbyeMessage = `@${participant.id.split("@")[0]} left ${groupName}!\n`;
    let profilePictureUrl;
    try {
      const profilePicture = await sock.profilePictureUrl(participant.id);
      profilePictureUrl = profilePicture || "assets/default_profile.png";
    } catch (error) {
      print("error", `Could not fetch profile picture for ${participant.id}:`, error);
      profilePictureUrl = "assets/default_profile.png";
    }
    await sock.sendMessage(chatID, {
      image: { url: profilePictureUrl },
      caption: goodbyeMessage,
      mentions: [participant.id],
    });
  }
};

export default {
  name: "goodbye",
  description: "Toggle goodbye messages for leaving group members",
  category: "Group",
  usage: "goodbye <on|off>",
  execute: async ({ sock, args, ...mellow }) => {
    const { chatID, chatIDisGroup, senderID } = mellow;
    if (!chatIDisGroup) {
      return sock.sendMessage(chatID, {
        text: "This command only works in groups.",
      });
    }
    const isAdmin = await isSenderAdmin(sock, senderID, chatID);
    if (!isAdmin) {
      return sock.sendMessage(chatID, {
        text: "You are not an admin.",
      });
    }
    const action = args[0]?.toLowerCase();
    const enabledStatus = await isGoodbyeOn(sock, chatID);
    if (!action || !["on", "off"].includes(action)) {
      return sock.sendMessage(chatID, {
        text: `Goodbye messages: ${enabledStatus ? "on" : "off"}\n\nUsage: goodbye <on|off>`,
      });
    }
    const enabled = action === "on";
    await setGoodbye(sock, chatID, enabled);
    await sock.sendMessage(chatID, {
      text: `Goodbye messages have been ${enabled ? "enabled" : "disabled"}.`,
    });
  },
};
