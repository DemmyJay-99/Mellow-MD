export default {
  name: "repo",
  description: "Get the repository link of the bot",
  category: "Bot",
  usage: "repo",
  execute: async ({ sock, chatID }) => {
    const repoUrl = "https://github.com/DemmyJay-99/Mellow-MD";
    await sock.sendMessage(chatID, {
      interactiveMessage: {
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
