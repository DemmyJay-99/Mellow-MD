import { commandHandler } from "./command.js";
import { settingsForClient } from "./settings.js";

const NAMESPACE = "perm";

function enabledCommands(client, groupId) {
  return settingsForClient(client).get(NAMESPACE, groupId, []);
}

async function enableCommand(client, groupId, command) {
  const cmd = command.toLowerCase();

  const plugins = await commandHandler.getPlugins();
  const plugin = plugins.find((p) => p.name.toLowerCase() === cmd);

  if (!plugin) {
    console.warn(`Command "${cmd}" does not exist in plugins.`);
    return { success: false, message: `not_exist.` };
  }
  if (plugin.ownerOnly) {
    console.warn(`Command "${cmd}" is owner-only and cannot be enabled for groups.`);
    return { success: false, message: `owner_only.` };
  }

  const current = enabledCommands(client, groupId);
  if (!current.includes(cmd)) {
    settingsForClient(client).set(NAMESPACE, groupId, [...current, cmd]);
  }
  return { success: true };
}

async function disableCommand(client, groupId, command) {
  const current = enabledCommands(client, groupId);
  if (!current.length) return;
  const cmd = command.toLowerCase();
  const next = current.filter((entry) => entry !== cmd);
  const settings = settingsForClient(client);
  if (next.length) {
    settings.set(NAMESPACE, groupId, next);
  } else {
    settings.delete(NAMESPACE, groupId);
  }
}

function isEnabled(client, groupId, command) {
  return enabledCommands(client, groupId).includes(command.toLowerCase());
}

function getEnabled(client, groupId) {
  return enabledCommands(client, groupId);
}

export { enableCommand, isEnabled, disableCommand, getEnabled };
