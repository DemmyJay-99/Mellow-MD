import { print } from "../lib/log.js";
export default {
  name: "addpp",
  description: "Add profile picture",
  category: "Owner",
  usage: "Reply to an image with .addpp",
  execute: async ({ client, ...mellow }) => {
    const { chatID, quotedMessage, botID } = mellow;
    try {
      const media = quotedMessage?.imageMessage;
      if (!media) {
        await client.sendMessage(chatID, {
          text: "Reply to an image with .addpp",
        });
        return;
      }
      const buffer = await client.downloadBuffer(media);
      await client.updateProfilePicture(botID, buffer);
      await client.sendMessage(chatID, { text: "Profile picture updated" });
    } catch (error) {
      print("error", "Error in addpp command:", error);
      await client.sendMessage(chatID, {
        text: "Failed to update profile picture.",
      });
    }
  },
};
