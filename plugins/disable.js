import { handleGroupPermissionCommand } from "../lib/perm.js";

export default {
  name: "disable",
  description: "Disable commands for group members",
  category: "Group",
  usage: "disable [command ...]\ndisable all - disable every regular command",
  ownerOnly: true,
  execute: async (context) => handleGroupPermissionCommand(context, false),
};
