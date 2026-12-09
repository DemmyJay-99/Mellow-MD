import { handleGroupPermissionCommand } from "../lib/perm.js";

export default {
  name: "enable",
  description: "Enable commands for group members",
  category: "Group",
  usage: "enable [command ...]",
  ownerOnly: true,
  execute: async (context) => handleGroupPermissionCommand(context, true),
};
