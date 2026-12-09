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

function isEnabled(client, groupId, command) {
  return getEnabled(client, groupId).includes(command.toLowerCase());
}

function changePermissions(client, groupId, names, enable) {
  const targets = new Map();
  for (const input of names) {
    const requested = input.toLowerCase();
    const command = commandHandler.getCommand(requested)?.command;
    targets.set(command?.name.toLowerCase() ?? requested, command);
  }

  const results = [];
  const change = enable ? "enabled" : "disabled";
  settingsForClient(client).update(
    NAMESPACE,
    groupId,
    (stored) => {
      const current = new Set(commandNames(stored));
      let changed = false;
      for (const [name, command] of targets) {
        const alreadyEnabled = current.has(name);
        let status;
        if (!command && (enable || !alreadyEnabled)) {
          status = "unknown";
        } else if (enable && command?.ownerOnly) {
          status = "owner_only";
        } else if (enable === alreadyEnabled) {
          status = `already_${change}`;
        } else {
          if (enable) current.add(name);
          else current.delete(name);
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

function handleGroupPermissionCommand({ sock, args = [], chatID, chatIDisGroup }, enable) {
  if (!chatIDisGroup) {
    return sock.sendMessage(chatID, { text: "This command can only be used in groups." });
  }

  if (!args.length) {
    const commands = [...new Set(getEnabled(sock, chatID))]
      .filter((name) => {
        const command = commandHandler.getCommand(name)?.command;
        return command?.name.toLowerCase() === name && !command.ownerOnly;
      })
      .sort();
    const display = commands.length ? commands.join("\n") : "None.";
    return sock.sendMessage(chatID, { text: `*Commands enabled for group members (${commands.length})*\n${display}` });
  }

  const results = changePermissions(sock, chatID, args, enable);
  const text = results.map(({ name, status }) => `*${name}* ${RESULT_TEXT[status]}`).join("\n");
  return sock.sendMessage(chatID, { text });
}

export { getEnabled, handleGroupPermissionCommand, isEnabled };
