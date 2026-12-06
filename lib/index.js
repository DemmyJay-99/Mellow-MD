import fs from "fs";
import { writeFile, readFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { fileTypeFromBuffer } from "file-type";
import { Litterbox } from "node-catbox";
import axios from "axios";
import NodeCache from "node-cache";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const litterbox = new Litterbox();
const GROUP_DATA_FILE = "./data/group.json";
const STATUS_DATA_FILE = "./data/status.json";

// file related functions
async function readData(FILE) {
  if (!fs.existsSync("./data")) {
    fs.mkdirSync("./data", { recursive: true });
  }
  if (!fs.existsSync(FILE)) {
    fs.writeFileSync(FILE, JSON.stringify({}));
  }
  return JSON.parse(fs.readFileSync(FILE, "utf8") || "{}");
}

async function writeData(data, FILE) {
  try {
    const dir = path.dirname(FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
    return true;
  } catch (error) {
    console.error(`Error writing to ${FILE}:`, error);
    return false;
  }
}

async function loadUserGroupData() {
  try {
    if (!fs.existsSync(GROUP_DATA_FILE)) {
      const defaultData = {
        antilink: {},
        antigmention: {},
        welcome: {},
        goodbye: {},
        warnings: {},
      };
      fs.writeFileSync(GROUP_DATA_FILE, JSON.stringify(defaultData, null, 2));
      return defaultData;
    }
    const data = JSON.parse(fs.readFileSync(GROUP_DATA_FILE, "utf8") || "{}");
    return data;
  } catch (error) {
    console.error("Error loading user group data:", error);
    return {
      antilink: {},
      antigmention: {},
      welcome: {},
      goodbye: {},
      warnings: {},
    };
  }
}

async function getGroupConfig(jid) {
  const data = await loadUserGroupData();
  return data?.antilink?.[jid] || { enabled: false, action: "delete" };
}

async function setGroupConfig(jid, config) {
  const data = await loadUserGroupData();
  if (!data?.antilink) data.antilink = {};
  data.antilink[jid] = config;
  await writeData(data, GROUP_DATA_FILE);
}

async function getAntigStatus(jid) {
  const data = await loadUserGroupData();
  return data?.antigmention?.[jid] || { enabled: false, action: "delete" };
}

async function setAntigStatus(jid, config) {
  const data = await loadUserGroupData();
  if (!data?.antigmention) data.antigmention = {};
  data.antigmention[jid] = config;
  await writeData(data, GROUP_DATA_FILE);
}

async function getWarns(jid, sender) {
  const data = await loadUserGroupData();
  return data?.warnings?.[jid]?.[sender] || 0;
}

async function setWarns(jid, sender, count) {
  const data = await loadUserGroupData();
  if (!data?.warnings) data.warnings = {};
  if (!data.warnings[jid]) data.warnings[jid] = {};
  data.warnings[jid][sender] = count;
  await writeData(data, GROUP_DATA_FILE);
}

async function isWelcomeOn(jid) {
  const data = await loadUserGroupData();
  return data.welcome[jid] || false;
}

async function setWelcome(jid, config) {
  const data = await loadUserGroupData();
  data.welcome[jid] = config;
  await writeData(data, GROUP_DATA_FILE);
}

async function isGoodbyeOn(jid) {
  const data = await loadUserGroupData();
  return data.goodbye[jid] || false;
}

async function setGoodbye(jid, config) {
  const data = await loadUserGroupData();
  data.goodbye[jid] = config;
  await writeData(data, GROUP_DATA_FILE);
}

async function loadStatusConfig() {
  try {
    if (!fs.existsSync(STATUS_DATA_FILE)) {
      const defaultStatus = {
        enabled: false,
        view: false,
        like: false,
        dl: false,
      };
      fs.writeFileSync(STATUS_DATA_FILE, JSON.stringify(defaultStatus, null, 2));
      return defaultStatus;
    }
    const statusData = JSON.parse(fs.readFileSync(STATUS_DATA_FILE, "utf8") || "{}");
    return statusData;
  } catch (error) {
    console.error("Error loading status config:", error);
    return {
      enabled: false,
      view: false,
      like: false,
      dl: false,
    };
  }
}

async function setStatusConfig(config) {
  try {
    await writeData(config, STATUS_DATA_FILE);
  } catch (error) {
    console.error("Error saving status config:", error);
  }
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
async function fetchGroupMetadata(sock, groupId) {
  const cached = groupCache.get(groupId);
  if (cached) {
    return cached;
  }
  const metadata = await sock.groupMetadata(groupId);
  groupCache.set(groupId, metadata);
  return metadata;
}

async function getGroupAdmins(sock, groupId) {
  const metadata = await fetchGroupMetadata(sock, groupId);
  return new Set(metadata.participants.filter((p) => p.admin === "admin" || p.admin === "superadmin").map((p) => p.id));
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
    console.error("Error reacting to message:", error);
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
    console.error("Error clearing reaction:", error);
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
  readData,
  writeData,
  setvar,
  isGroup,
  groupCache,
  fetchGroupMetadata,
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
