import { settingsForClient } from "./settings.js";

const NAMESPACE = "sudo";

export function loadSudoUsers(client) {
  return settingsForClient(client).keys(NAMESPACE);
}

export function addSudoUser(client, userId) {
  settingsForClient(client).set(NAMESPACE, userId, true);
}

export function removeSudoUser(client, userId) {
  settingsForClient(client).delete(NAMESPACE, userId);
}

export function isSudo(client, userId) {
  return settingsForClient(client).has(NAMESPACE, userId);
}
