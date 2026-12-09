import fs from "fs";
import { writeFile, readFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { fileTypeFromBuffer } from "file-type";
import { Litterbox } from "node-catbox";
import axios from "axios";
import NodeCache from "node-cache";
import { settingsForClient } from "./settings.js";
import { print } from "./log.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const litterbox = new Litterbox();
const DEFAULT_GROUP_CONFIG = { enabled: false, action: "delete" };
const DEFAULT_STATUS_CONFIG = { enabled: false, view: false, like: false, dl: false };

// group settings
async function getGroupConfig(sock, jid) {
  return settingsForClient(sock).get("antilink", jid, { ...DEFAULT_GROUP_CONFIG });
}

async function setGroupConfig(sock, jid, config) {
  return settingsForClient(sock).set("antilink", jid, config);
}

async function getAntigStatus(sock, jid) {
  return settingsForClient(sock).get("antigstatus", jid, { ...DEFAULT_GROUP_CONFIG });
}

async function setAntigStatus(sock, jid, config) {
  return settingsForClient(sock).set("antigstatus", jid, config);
}

async function getWarns(sock, jid, sender) {
  return settingsForClient(sock).get("warns", `${jid}:${sender}`, 0);
}

async function setWarns(sock, jid, sender, count) {
  return settingsForClient(sock).set("warns", `${jid}:${sender}`, count);
}

async function isWelcomeOn(sock, jid) {
  return settingsForClient(sock).get("welcome", jid, false);
}

async function setWelcome(sock, jid, config) {
  return settingsForClient(sock).set("welcome", jid, config);
}

async function isGoodbyeOn(sock, jid) {
  return settingsForClient(sock).get("goodbye", jid, false);
}

async function setGoodbye(sock, jid, config) {
  return settingsForClient(sock).set("goodbye", jid, config);
}

async function loadStatusConfig(sock) {
  return settingsForClient(sock).get("status", "config", { ...DEFAULT_STATUS_CONFIG });
}

async function setStatusConfig(sock, config) {
  return settingsForClient(sock).set("status", "config", config);
}

async function getAntidelete(sock) {
  return settingsForClient(sock).get("antidelete", "config", "off");
}

async function setAntidelete(sock, action) {
  return settingsForClient(sock).set("antidelete", "config", action);
}

async function getGclabel(sock, jid) {
  return settingsForClient(sock).get("gclabel", jid, { label: "", badge: false });
}

async function setGclabel(sock, jid, config) {
  return settingsForClient(sock).set("gclabel", jid, config);
}

async function setvar(variable, value) {
  variable = variable.toUpperCase();
  process.env[variable] = value;
  const envFilePath = path.resolve(__dirname, "../config.env");
  const envContent = await readFile(envFilePath, "utf8");
  const lines = envContent.split("\n");
  const varIndex = lines.findIndex((line) => new RegExp(`^\\s*${variable}\\s*=`).test(line));
  if (varIndex !== -1) {
    lines[varIndex] = `${variable}='${value}'`;
  } else {
    lines.push(`${variable}='${value}'`);
  }
  await writeFile(envFilePath, lines.join("\n"));
}

async function getvar(variable) {
  variable = variable.toUpperCase();
  return process.env[variable];
}

async function delvar(variable) {
  variable = variable.toUpperCase();
  delete process.env[variable];
  const envFilePath = path.resolve(__dirname, "../config.env");
  const envContent = await readFile(envFilePath, "utf8");
  const lines = envContent.split("\n");
  const varIndex = lines.findIndex((line) => new RegExp(`^\\s*${variable}\\s*=`).test(line));
  if (varIndex !== -1) {
    lines.splice(varIndex, 1);
  }
  await writeFile(envFilePath, lines.join("\n"));
}

async function allvars() {
  const envFilePath = path.resolve(__dirname, "../config.env");
  const envContent = await readFile(envFilePath, "utf8");
  const lines = envContent.split("\n");
  const vars = {};
  for (const line of lines) {
    const [key, value] = line.split("=");
    if (key && value) {
      vars[key] = value;
    }
  }
  return vars;
}

// other utils

async function isGroup(jid) {
  return jid.endsWith("@g.us");
}

const groupCache = new NodeCache({ stdTTL: 300, useClones: false });

function groupCacheKey(sock, groupId) {
  return `${sock?.sessionId || "default"}:${groupId}`;
}

async function fetchGroupMetadata(sock, groupId) {
  const key = groupCacheKey(sock, groupId);
  const cached = groupCache.get(key);
  if (cached) {
    return cached;
  }
  const metadata = await sock.groupMetadata(groupId);
  groupCache.set(key, metadata);
  return metadata;
}

function invalidateGroupCache(sock, groupId) {
  groupCache.del(groupCacheKey(sock, groupId));
}

async function getGroupAdmins(sock, groupId) {
  const metadata = await fetchGroupMetadata(sock, groupId);
  return new Set(
    metadata.participants.filter((p) => p.admin === "admin" || p.admin === "superadmin").map((p) => p.jid),
  );
}

async function isSenderAdmin(sock, senderId, groupId) {
  const admins = await getGroupAdmins(sock, groupId);
  return admins.has(senderId);
}

async function isPrivate(jid) {
  return jid.endsWith("@s.whatsapp.net");
}

async function isJid(jid) {
  const re = /^(\d+@s\.whatsapp\.net|\d+(?:-\d+)?@g\.us)$/;
  return re.test(jid);
}

async function uploadToCatbox(buffer, name) {
  const { ext } = await fileTypeFromBuffer(buffer);

  const tempDir = path.join(__dirname, "../temp");
  const fileName = `${name}.${ext}`;
  const filePath = path.join(tempDir, fileName);

  fs.mkdirSync(tempDir, { recursive: true });

  await writeFile(filePath, buffer);

  const url = await litterbox.uploadFile({
    path: filePath,
  });

  fs.unlinkSync(filePath);

  return url;
}

const restartProcess = () => {
  process.exit(0);
};

const reactToMessage = async (client, msg, emoji) => {
  try {
    await client.sendMessage(msg.key.remoteJid, {
      react: {
        text: emoji,
        key: msg.key,
      },
    });
  } catch (error) {
    print("error", "Error reacting to message:", error);
  }
};

const clearReact = async (client, msg) => {
  try {
    await client.sendMessage(msg.key.remoteJid, {
      react: {
        text: "",
        key: msg.key,
      },
    });
  } catch (error) {
    print("error", "Error clearing reaction:", error);
  }
};

/**
 *
 * @param {string} url
 * @param {object} options
 * @returns {Promise<Buffer>}
 */

const fetchBuffer = async (url, options) => {
  try {
    options ? options : {};
    const res = await axios({
      method: "GET",
      url,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/78.0.3904.70 Safari/537.36",
        DNT: 1,
        "Upgrade-Insecure-Request": 1,
      },
      ...options,
      responseType: "arraybuffer",
    });
    return res.data;
  } catch (err) {
    return err;
  }
};

export {
  getGroupConfig,
  setGroupConfig,
  getAntigStatus,
  setAntigStatus,
  getWarns,
  setWarns,
  isWelcomeOn,
  setWelcome,
  isGoodbyeOn,
  setGoodbye,
  getAntidelete,
  setAntidelete,
  getGclabel,
  setGclabel,
  setvar,
  isGroup,
  groupCache,
  fetchGroupMetadata,
  invalidateGroupCache,
  getGroupAdmins,
  isSenderAdmin,
  isJid,
  isPrivate,
  getvar,
  delvar,
  allvars,
  uploadToCatbox,
  restartProcess,
  reactToMessage,
  clearReact,
  loadStatusConfig,
  setStatusConfig,
  fetchBuffer,
};
