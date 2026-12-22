import { randomBytes } from "node:crypto";

const TOKEN_TTL_MS = 10 * 60 * 1000;
const FALLBACK_COMMANDS = {
  tiktok: "tiktok2",
  tiktok2: "tiktok",
  insta: "insta2",
  insta2: "insta",
};

const pendingFallbacks = new Map();
const sessionTags = new Map();

function getSessionTag(sessionId) {
  const id = sessionId || "default";
  let tag = sessionTags.get(id);
  if (!tag) {
    tag = randomBytes(3).toString("hex");
    sessionTags.set(id, tag);
  }
  return tag;
}

function getFallbackTokenForSession(buttonId, sessionId) {
  if (!buttonId?.startsWith("fallback:")) return null;

  const [tag, token] = buttonId.slice("fallback:".length).split(":");
  if (!tag || !token || tag !== getSessionTag(sessionId)) return null;
  return token;
}

function cleanupExpired(now = Date.now()) {
  for (const [token, action] of pendingFallbacks) {
    if (action.expiresAt <= now) pendingFallbacks.delete(token);
  }
}

function getAlternateCommand(command) {
  return FALLBACK_COMMANDS[String(command || "").toLowerCase()] ?? null;
}

function createFallbackToken({ sessionId, chatID, requester, command, url }) {
  const now = Date.now();
  cleanupExpired(now);

  let token;
  do {
    token = randomBytes(5).toString("hex");
  } while (pendingFallbacks.has(token));

  pendingFallbacks.set(token, {
    sessionId: sessionId || "default",
    chatID,
    requester,
    command,
    url,
    expiresAt: now + TOKEN_TTL_MS,
  });
  return token;
}

function consumeFallbackToken({ sessionId, chatID, requester, token }) {
  if (!token) return null;
  const action = pendingFallbacks.get(token);
  if (!action) return null;

  if (action.expiresAt <= Date.now()) {
    pendingFallbacks.delete(token);
    return null;
  }

  if (action.sessionId !== (sessionId || "default") || action.chatID !== chatID || action.requester !== requester) {
    return null;
  }

  pendingFallbacks.delete(token);
  return action;
}

async function sendCommandFallback(sock, chatID, { command, url, text, requester, isFallback = false }) {
  const alternate = getAlternateCommand(command);
  const target = alternate || command;

  if (!alternate || isFallback) {
    return sock.sendMessage(chatID, { text });
  }

  const sessionId = sock.sessionId || "default";
  const token = createFallbackToken({
    sessionId,
    chatID,
    requester,
    command: alternate,
    url,
  });
  const fallbackId = `fallback:${getSessionTag(sessionId)}:${token}`;

  if (chatID.endsWith("@g.us")) {
    return sock.sendMessage(chatID, {
      listMessage: {
        title: "Download failed",
        description: text,
        buttonText: "Retry",
        listType: 1,
        sections: [
          {
            title: "Try another downloader",
            rows: [
              {
                title: `Try ${target}`,
                description: "Retry with the same URL",
                rowId: fallbackId,
              },
            ],
          },
        ],
        footerText: `If the button does not work, run .${target} with the URL.`,
      },
    });
  }

  return sock.sendMessage(chatID, {
    interactiveMessage: {
      body: { text: `${text} Try ${alternate} instead.` },
      nativeFlowMessage: {
        buttons: [
          {
            name: "quick_reply",
            buttonParamsJson: JSON.stringify({
              display_text: `Try ${target}`,
              id: fallbackId,
            }),
          },
        ],
        messageVersion: 1,
      },
    },
  });
}

export { consumeFallbackToken, getFallbackTokenForSession, sendCommandFallback };
