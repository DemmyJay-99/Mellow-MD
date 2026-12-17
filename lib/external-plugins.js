import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { settingsFor } from "./settings.js";

const directory = fileURLToPath(new URL("../plugins/eplugins/", import.meta.url));
const gistIdPattern = /^[a-f0-9]+$/;
const gistFilePattern = /^gist-[a-f0-9]+\.js$/;
const plugins = new Map();
const loading = new Map();
const installing = new Map();

export const EXTERNAL_PLUGIN_GRANTS = "externalPlugins";
export const externalPluginCatalog = settingsFor("_external-plugins");

function isPluginFile(file) {
  return typeof file === "string" && file.endsWith(".js") && !file.includes(":") && path.win32.basename(file) === file;
}

async function hasFile(file) {
  try {
    return (await stat(path.join(directory, file))).isFile();
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

export async function legacyExternalPluginFiles() {
  try {
    return (await readdir(directory)).filter((file) => isPluginFile(file) && !gistFilePattern.test(file)).sort();
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

export function getExternalPlugin(file) {
  return plugins.get(file);
}

async function importExternalPlugin(file) {
  const url = pathToFileURL(path.join(directory, file));
  url.searchParams.set("load", randomUUID());
  const { default: command } = await import(url.href);
  if (
    typeof command?.name !== "string" ||
    !/^\S+$/.test(command.name) ||
    typeof command.execute !== "function" ||
    (command.aliases !== undefined && !Array.isArray(command.aliases))
  ) {
    throw new Error("A plugin must export a command name and an execute function.");
  }

  const names = [command.name, ...(command.aliases ?? [])].map((name) => String(name).toLowerCase());
  const entry = { file, command, names, external: true, permissionKey: `external:${file}` };
  plugins.set(file, entry);
  return entry;
}

export async function loadExternalPlugin(file) {
  if (!isPluginFile(file)) throw new Error("Invalid external plugin filename.");
  if (plugins.has(file)) return plugins.get(file);
  if (loading.has(file)) return loading.get(file);

  const pending = importExternalPlugin(file).finally(() => loading.delete(file));
  loading.set(file, pending);
  return pending;
}

async function fetchGistPlugin(gistId) {
  const response = await fetch(`https://api.github.com/gists/${gistId}`, {
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2026-03-10",
    },
  });
  if (!response.ok) throw new Error(`GitHub API failed: ${response.status}`);

  const gist = await response.json();
  const source = Object.values(gist.files ?? {}).find((file) => isPluginFile(file?.filename));
  if (!source) throw new Error("No .js plugin found in the Gist.");

  if (!source.truncated && typeof source.content === "string") {
    return { filename: source.filename, body: source.content };
  }

  const rawUrl = new URL(source.raw_url);
  if (rawUrl.origin !== "https://gist.githubusercontent.com") throw new Error("Invalid Gist file URL.");
  const raw = await fetch(rawUrl);
  if (!raw.ok) throw new Error(`Failed to download ${source.filename}: ${raw.status}`);
  return { filename: source.filename, body: await raw.text() };
}

async function cachePlugin(gistId) {
  const recorded = externalPluginCatalog.get("gists", gistId);
  if (isPluginFile(recorded) && (await hasFile(recorded))) return loadExternalPlugin(recorded);

  const file = `gist-${gistId}.js`;
  if (await hasFile(file)) return loadExternalPlugin(file);

  const { filename, body } = await fetchGistPlugin(gistId);
  if (!gistFilePattern.test(filename) && (await hasFile(filename))) {
    const oldBody = await readFile(path.join(directory, filename), "utf8");
    if (oldBody === body) {
      const entry = await loadExternalPlugin(filename);
      externalPluginCatalog.set("gists", gistId, filename);
      return entry;
    }
  }

  await mkdir(directory, { recursive: true });
  const destination = path.join(directory, file);
  const temporary = path.join(directory, `.plugin-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, body, { flag: "wx" });
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }

  plugins.delete(file);
  try {
    return await loadExternalPlugin(file);
  } catch (error) {
    await rm(destination, { force: true });
    throw error;
  }
}

export async function cacheExternalPlugin(gistId) {
  if (!gistIdPattern.test(gistId)) throw new Error("Invalid Gist ID.");
  if (installing.has(gistId)) return installing.get(gistId);

  const pending = cachePlugin(gistId).finally(() => installing.delete(gistId));
  installing.set(gistId, pending);
  return pending;
}
