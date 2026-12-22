import { commandHandler } from "./command.js";
import { settingsForClient } from "./settings.js";

const NAMESPACE = "perm";
const RESULT_TEXT = {
  enabled: "is now enabled for group members.",
  disabled: "is now disabled for group members.",
  already_enabled: "is already enabled for group members.",
  already_disabled: "is already disabled for group members.",
  owner_only: "is owner-only.",
  unknown: "is an unknown command.",
};

function commandNames(value) {
  return Array.isArray(value) ? value.filter((name) => typeof name === "string") : [];
}

function getEnabled(client, groupId) {
  return commandNames(settingsForClient(client).get(NAMESPACE, groupId, []));
}

function isEnabled(client, groupId, entry) {
  const key =
    typeof entry === "string"
      ? (commandHandler.getCommand(entry, client)?.permissionKey ?? entry.toLowerCase())
      : entry.permissionKey;
  return getEnabled(client, groupId).includes(key);
}

function changePermissions(client, groupId, names, enable) {
  const targets = new Map();
  for (const input of names) {
    const requested = input.toLowerCase();
    const entry = commandHandler.getCommand(requested, client);
    const name = entry?.command.name.toLowerCase() ?? requested;
    targets.set(entry?.permissionKey ?? name, { command: entry?.command, name });
  }

  const results = [];
  const change = enable ? "enabled" : "disabled";
  settingsForClient(client).update(
    NAMESPACE,
    groupId,
    (stored) => {
      const current = new Set(commandNames(stored));
      let changed = false;
      for (const [key, { name, command }] of targets) {
        const alreadyEnabled = current.has(key);
        let status;
        if (!command && (enable || !alreadyEnabled)) {
          status = "unknown";
        } else if (enable && command?.ownerOnly) {
          status = "owner_only";
        } else if (enable === alreadyEnabled) {
          status = `already_${change}`;
        } else {
          if (enable) current.add(key);
          else current.delete(key);
          changed = true;
          status = change;
        }
        results.push({ name, status });
      }
      return changed ? [...current] : undefined;
    },
    [],
  );
  return results;
}

function enableAllCommands(client, groupId) {
  const entries = commandHandler.getCommandEntries(client);
  const commands = entries.filter(({ command }) => !command?.ownerOnly);
  const ownerOnly = entries.filter(({ command }) => command?.ownerOnly);
  const keys = [...new Set(commands.map(({ permissionKey }) => permissionKey))];
  settingsForClient(client).set(NAMESPACE, groupId, keys);
  return { total: keys.length, ownerOnly: ownerOnly.length };
}

function disableAllCommands(client, groupId) {
  const total = getEnabled(client, groupId).length;
  settingsForClient(client).set(NAMESPACE, groupId, undefined);
  return { total };
}

function handleGroupPermissionCommand({ sock, args = [], chatID, chatIDisGroup }, enable) {
  if (!chatIDisGroup) {
    return sock.sendMessage(chatID, { text: "This command can only be used in groups." });
  }

  if (!args.length) {
    const granted = new Set(getEnabled(sock, chatID));
    const commands = commandHandler
      .getCommandEntries(sock)
      .filter(({ command, permissionKey }) => !command.ownerOnly && granted.has(permissionKey))
      .map(({ command }) => command.name.toLowerCase())
      .sort();
    const display = commands.length ? commands.join("\n") : "None.";
    return sock.sendMessage(chatID, { text: `*Commands enabled for group members (${commands.length})*\n${display}` });
  }

  if (enable && args.length === 1 && args[0].toLowerCase() === "all") {
    const { total, ownerOnly } = enableAllCommands(sock, chatID);
    const lines = [
      "*All regular commands enabled for group members*",
      `Commands enabled: ${total}`,
      `Owner-only skipped: ${ownerOnly}`,
    ];
    return sock.sendMessage(chatID, { text: lines.join("\n") });
  }

  if (!enable && args.length === 1 && args[0].toLowerCase() === "all") {
    const { total } = disableAllCommands(sock, chatID);
    const lines = ["*All regular commands disabled for group members*", `Commands disabled: ${total}`];
    return sock.sendMessage(chatID, { text: lines.join("\n") });
  }

  const results = changePermissions(sock, chatID, args, enable);
  const text = results.map(({ name, status }) => `*${name}* ${RESULT_TEXT[status]}`).join("\n");
  return sock.sendMessage(chatID, { text });
}

export { disableAllCommands, enableAllCommands, getEnabled, handleGroupPermissionCommand, isEnabled };
