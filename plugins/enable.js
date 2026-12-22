import { handleGroupPermissionCommand } from "../lib/perm.js";

export default {
  name: "enable",
  description: "Enable commands for group members",
  category: "Group",
  usage: "enable [command ...]\nenable all - enable every non-owner-only command",
  ownerOnly: true,
  execute: async (context) => handleGroupPermissionCommand(context, true),
};
