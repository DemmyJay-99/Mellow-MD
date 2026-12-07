import { loadSudoUsers } from "../lib/sudo.js";

export default {
  name: "getsudo",
  description: "Get sudo users",
  category: "Sudo",
  usage: "getsudo",
  execute: async ({ sock, msg }) => {
    const chatID = msg.key.remoteJid;
    const sudo = loadSudoUsers(sock);
    const sudoUsers = sudo.map((user) => `${user}`).join("\n");
    await sock.sendMessage(chatID, { text: `Sudo users are: ${sudoUsers}` });
  },
};
