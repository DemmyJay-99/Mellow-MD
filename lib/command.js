import { readdir } from "node:fs/promises";
import {
  cacheExternalPlugin,
  EXTERNAL_PLUGIN_GRANTS,
  externalPluginCatalog,
  getExternalPlugin,
  legacyExternalPluginFiles,
  loadExternalPlugin,
} from "./external-plugins.js";
import { print } from "./log.js";
import { settingsForClient } from "./settings.js";

const pluginsDirectory = new URL("../plugins/", import.meta.url);

class CommandHandler {
  constructor() {
    this.commands = new Map();
    this.aliases = new Map();
    this.ready = this.loadCommands();
  }

  getExternalCommands(client) {
    if (!client?.sessionId) return [];

    const occupied = new Set([...this.commands.keys(), ...this.aliases.keys()]);
    const commands = [];
    for (const file of settingsForClient(client).keys(EXTERNAL_PLUGIN_GRANTS)) {
      const entry = getExternalPlugin(file);
      if (!entry || entry.names.some((name) => occupied.has(name))) continue;

      commands.push(entry);
      for (const name of entry.names) occupied.add(name);
    }
    return commands;
  }

  getCommandEntries(client) {
    return [...this.commands.values(), ...this.getExternalCommands(client)];
  }

  getCommands(client) {
    return this.getCommandEntries(client).map(({ command }) => command);
  }

  async getPlugins(client) {
    await this.ready;
    return this.getCommands(client);
  }

  getCommand(text, client) {
    const key = text.toLowerCase();
    return (
      this.commands.get(key) ??
      this.commands.get(this.aliases.get(key)) ??
      this.getExternalCommands(client).find(({ names }) => names.includes(key))
    );
  }

  async installExternalPlugin(client, gistId) {
    await this.ready;
    const entry = await cacheExternalPlugin(gistId);
    const conflict = entry.names.find((name) => {
      const existing = this.getCommand(name, client);
      return existing && existing !== entry;
    });
    if (conflict) return { conflict };

    settingsForClient(client).set(EXTERNAL_PLUGIN_GRANTS, entry.file, true);
    return { name: entry.command.name };
  }

  uninstallExternalPlugin(client, name) {
    const entry = this.getCommand(name, client);
    if (!entry?.external) return null;

    settingsForClient(client).delete(EXTERNAL_PLUGIN_GRANTS, entry.file);
    return entry.command.name;
  }

  async loadCommands() {
    const files = await readdir(pluginsDirectory);
    for (const file of files.filter((name) => name.endsWith(".js"))) {
      try {
        const { default: command } = await import(`../plugins/${file}`);
        this.registerCommand(command, file);
      } catch (error) {
        print("error", `[SKIP] Failed to load plugin ${file}:`, error.message);
      }
    }
  }

  registerCommand(command, file) {
    const { name, execute, aliases = [] } = command;
    if (!name || typeof execute !== "function") {
      print("error", `[SKIP] Plugin at ${name || "unknown"} is missing a valid command name or handler function.`);
      return;
    }
    const nameLower = name.toLowerCase();
    const aliasKeys = aliases.map((alias) => String(alias).toLowerCase());
    if (this.commands.has(nameLower)) {
      console.warn(
        `[REPLACE] Command "${nameLower}" is already registered. Replacing with new version from ${file || "unknown"}.`,
      );
    }
    this.commands.set(nameLower, { command, file, permissionKey: nameLower });
    for (const alias of aliasKeys) {
      if (this.commands.has(alias)) {
        console.warn(`[SKIP] Alias "${alias}" conflicts with an existing command name.`);
        continue;
      }
      this.aliases.set(alias, nameLower);
    }
  }

  async prepareSession(client) {
    const files = settingsForClient(client).keys(EXTERNAL_PLUGIN_GRANTS);
    await Promise.all(
      files.map(async (file) => {
        try {
          await loadExternalPlugin(file);
        } catch (error) {
          print("error", `[SKIP] Failed to load external plugin ${file}:`, error.message);
        }
      }),
    );
  }

  async init(sessions) {
    await this.ready;
    if (sessions && !externalPluginCatalog.has("migrations", "session-grants")) {
      const legacy = await legacyExternalPluginFiles();
      for (const { id } of sessions) {
        const client = { sessionId: id };
        const settings = settingsForClient(client);
        for (const file of legacy) settings.set(EXTERNAL_PLUGIN_GRANTS, file, true);

        if (!legacy.length) continue;
        await this.prepareSession(client);
        const keys = new Map(
          this.getExternalCommands(client).map(({ command, permissionKey }) => [
            command.name.toLowerCase(),
            permissionKey,
          ]),
        );
        for (const [group, commands] of settings.entries("perm")) {
          if (Array.isArray(commands) && commands.some((name) => keys.has(name))) {
            settings.update("perm", group, (current) => current.map((name) => keys.get(name) ?? name), []);
          }
        }
      }
      externalPluginCatalog.set("migrations", "session-grants", true);
    }
    return this;
  }
}

export const commandHandler = new CommandHandler();
