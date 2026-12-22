import { commandHandler } from "./command.js";
import { isSudo } from "../lib/sudo.js";
import config from "../config.js";
import { clearReact, reactToMessage } from "./index.js";
import { isEnabled } from "./perm.js";
import menu from "../plugins/menu.js";
import { saveMessage } from "./store.js";
import { handleMessageRevocation } from "../plugins/antidelete.js";
import { handleWelcomeEvent } from "../plugins/welcome.js";
import { handleGoodbyeEvent } from "../plugins/goodbye.js";
import { invalidateGroupCache } from "./index.js";
import isEmoji from "is-emoji";
import p from "../package.json" with { type: "json" };
import { handleLinkDetection } from "../plugins/antilink.js";
import { handleGroupStatusMentionMessage } from "../plugins/antigstatus.js";
import { handleStatusUpdates } from "../plugins/autostatus.js";
import { explicitLog } from "./log.js";
import { consumeFallbackToken, getFallbackTokenForSession } from "./command-fallback.js";

const emojiValue = process.env.REACT_EMOJI || config.reactEmoji || "";
let reactEmoji = Array.from(emojiValue)[0] || null;
if (!reactEmoji || !isEmoji(reactEmoji)) {
  reactEmoji = "✅";
}

const getButtonReplyId = (message) => {
  if (message.templateButtonReplyMessage?.selectedId) {
    return message.templateButtonReplyMessage.selectedId;
  }
  if (message.buttonsResponseMessage?.selectedButtonId) {
    return message.buttonsResponseMessage.selectedButtonId;
  }
  if (message.listResponseMessage?.singleSelectReply?.selectedRowId) {
    return message.listResponseMessage.singleSelectReply.selectedRowId;
  }

  const paramsJson = message.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
  if (!paramsJson) return null;

  try {
    const params = JSON.parse(paramsJson);
    return typeof params?.id === "string" ? params.id : null;
  } catch {
    return null;
  }
};

const executeCommand = async (
  client,
  message,
  mellow,
  plugin,
  args,
  { argumentText = args.join(" "), isFallback = false } = {},
) => {
  const { command } = plugin;
  const { chatID, chatIDisGroup, senderID, fromMe, botID } = mellow;
  const isOwner = fromMe || isSudo(client, senderID);
  if (!isOwner && (command.ownerOnly || !chatIDisGroup || !isEnabled(client, chatID, plugin))) return;

  await reactToMessage(client, message, reactEmoji);
  try {
    const ctx = { client, sock: client, msg: message, args, argumentText, ...mellow, isFallback };
    await command.execute(ctx);
  } catch (error) {
    console.log("Error handling message:", error);
    const botVersion = p.version;
    const errorMsg =
      `--- ERROR! ---` +
      `\n*Bot Version:* ${botVersion}` +
      `\n*Chat ID:* ${chatID}` +
      `\n*Error:* ${error.message}` +
      `\n*Report issues to:* https://t.me/mellowmdgc/2`;
    await client.sendMessage(
      botID,
      {
        text: errorMsg,
      },
      { quoted: message },
    );
    if (chatID !== botID) {
      await client.sendMessage(chatID, {
        text: "An error occurred while processing your command.",
      });
    }
  } finally {
    await clearReact(client, message);
  }
};

const handleMessage = async (client, event) => {
  const { message } = event;
  if (message.offline) return;
  saveMessage(client, message).catch((error) => explicitLog(`Message store save failed: ${error?.message || error}`));
  const { rawNode } = message;
  const msgID = rawNode.attrs.id;
  const fromMe = message.key.fromMe;
  const chatID = message.key.remoteJid;
  const senderID = message.key.participant || message.key.remoteJid;
  const botID = client.user.lid;
  const pushname = message.pushName || "";
  const ctxInfo = message.message?.extendedTextMessage?.contextInfo;
  const quotedMessage = ctxInfo?.quotedMessage;
  const quotedMessageText =
    quotedMessage?.conversation ||
    quotedMessage?.extendedTextMessage?.text ||
    quotedMessage?.imageMessage?.caption ||
    quotedMessage?.videoMessage?.caption ||
    "";
  const quotedLink = quotedMessage?.extendedTextMessage?.matchedText;
  const chatIDisGroup = chatID.endsWith("@g.us");
  const text =
    message?.conversation ||
    message?.extendedTextMessage?.text ||
    message?.imageMessage?.caption ||
    message?.videoMessage?.caption ||
    "";
  const messageText = text.trim();
  const mellow = {
    fromMe,
    quotedMessage,
    quotedMessageText,
    chatID,
    senderID,
    botID,
    chatIDisGroup,
    ctxInfo,
    pushname,
    quotedLink,
    msgID,
  };
  const buttonReplyId = getButtonReplyId(message);
  if (buttonReplyId === "menu") {
    const sock = client;
    const m = { sock, ...mellow };
    await menu.execute(m);
    return;
  }
  if (buttonReplyId?.startsWith("fallback:")) {
    const token = getFallbackTokenForSession(buttonReplyId, client.sessionId);
    if (!token) return;

    const action = consumeFallbackToken({
      sessionId: client.sessionId,
      chatID,
      requester: senderID,
      token,
    });
    if (!action) {
      await client.sendMessage(chatID, {
        text: "This fallback button has expired, was already used, or is not for you. Run the command again.",
      });
      return;
    }

    const plugin = commandHandler.getCommand(action.command, client);
    if (!plugin) {
      await client.sendMessage(chatID, {
        text: `Command ${action.command} is not available.`,
      });
      return;
    }

    await executeCommand(client, message, mellow, plugin, [action.url], {
      argumentText: action.url,
      isFallback: true,
    });
    return;
  }
  if (buttonReplyId) {
    const plugin = commandHandler.getCommand(buttonReplyId, client);
    if (plugin) {
      await executeCommand(client, message, mellow, plugin, []);
    }
    return;
  }
  if (chatIDisGroup) {
    await handleLinkDetection(client, chatID, senderID, messageText, msgID, botID);
    const groupMentionMessage = message.groupStatusMentionMessage;
    if (groupMentionMessage) {
      await handleGroupStatusMentionMessage(client, chatID, senderID, msgID, botID);
    }
  }

  if (message.protocolMessage?.type === 0) {
    if (fromMe) return;
    await handleMessageRevocation(client, message, botID);
    return;
  }

  if (chatID === "status@broadcast") {
    if (fromMe) return;
    await handleStatusUpdates(client, message);
    return;
  }
  const prefix = process.env.PREFIX ? process.env.PREFIX.split(",") : config.prefix;
  const usedPrefix = prefix.find((p) => messageText.startsWith(p));

  if (!messageText) {
    return;
  }

  if (usedPrefix) {
    const commandText = messageText.slice(usedPrefix.length).trim();
    const args = commandText.split(/\s+/);
    const commandName = args.shift();
    const plugin = commandHandler.getCommand(commandName, client);
    if (!plugin) return;
    await executeCommand(client, message, mellow, plugin, args, {
      argumentText: commandText.slice(commandName.length).trimStart(),
    });
  }
};

const normalizeGroupParticipants = (participants = []) =>
  participants
    .map((participant) => ({
      id: participant.phoneJid || participant.jid || participant.lidJid,
      admin: participant.role === "superadmin" || participant.role === "admin" ? participant.role : null,
    }))
    .filter((participant) => participant.id);

const handleGroupUpdate = async (sock, update) => {
  const chatID = update.groupJid || update.chatJid;
  const { action } = update;
  if (!chatID) return;

  invalidateGroupCache(sock, chatID);

  const participants = normalizeGroupParticipants(update.participants);
  const participantIDs = participants.map((participant) => participant.id);

  switch (action) {
    case "add":
      await handleWelcomeEvent(sock, chatID, participants);
      break;
    case "remove":
      await handleGoodbyeEvent(sock, chatID, participants);
      break;
    case "promote":
      explicitLog(`Participants promoted in group ${chatID}:`, participantIDs);
      break;
    case "demote":
      explicitLog(`Participants demoted in group ${chatID}:`, participantIDs);
      break;
    default:
      explicitLog(`Unhandled group update action: ${action}`);
  }
};

export { handleMessage, handleGroupUpdate };
