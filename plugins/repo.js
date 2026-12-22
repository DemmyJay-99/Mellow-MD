import { readFileSync } from "node:fs";

export default {
  name: "repo",
  description: "Get the repository link of the bot",
  category: "Bot",
  usage: "repo",
  execute: async ({ sock, chatID }) => {
    const repoUrl = "https://github.com/DemmyJay-99/Mellow-MD";
    const imageBuffer = readFileSync(new URL("../assets/bocchi.jpg", import.meta.url));
    const { imageMessage } = await sock.prepareWAMessageMedia({
      image: imageBuffer,
      mimetype: "image/jpeg",
    });

    await sock.sendMessage(chatID, {
      interactiveMessage: {
        header: { hasMediaAttachment: true, imageMessage },
        body: {
          text: `Repo link: ${repoUrl}\n\nDon't forget to give a star to the repo`,
        },
        footer: { text: "Mellow MD" },
        nativeFlowMessage: {
          buttons: [
            {
              name: "cta_url",
              buttonParamsJson: JSON.stringify({
                display_text: "GitHub",
                url: repoUrl,
              }),
            },
          ],
          messageVersion: 1,
        },
      },
    });
  },
};
