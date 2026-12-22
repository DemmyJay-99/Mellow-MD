import { configDotenv } from "dotenv";
configDotenv({
  quiet: true,
  path: "./config.env",
});
import { print, runWithLogContext } from "./lib/log.js";
import { commandHandler } from "./lib/command.js";
import { handleGroupUpdate, handleMessage } from "./lib/handlers.js";
import { pullLatestUpdates } from "./lib/update.js";
import messagem from "./lib/message.js";
import whatsappClient from "./lib/adapters.js";
import { createStore, WaClient, createPinoLogger } from "zapo-js";
import { createSqliteStore } from "@zapo-js/store-sqlite";
import fs from "fs";
import { startPairingHub } from "./express/pair.js";
import { appendSession, loadSessions, removeSession, resolveAuthDb } from "./lib/sessions.js";
import { chatThemePlugin } from "./lib/chat-theme.js";
import { createMediaProcessor } from "@zapo-js/media-utils";
import { closeStore, initStore, startStoreCleanup } from "./lib/store.js";

const STORE_NAMESPACE = "default";

if (process.env.AUTO_UPDATE_BOT !== "true") {
  print("info", "Auto-update is disabled.");
} else {
  await pullLatestUpdates().catch(() => print("error", "Error checking for updates"));
}
setInterval(
  async () => {
    await pullLatestUpdates().catch(() => print("error", "Error checking for updates"));
  },
  1000 * 60 * 60 * 24,
);

async function createSession(session, logger) {
  const { id } = session;

  const authDb = resolveAuthDb(id);
  const sqlite = createSqliteStore({ path: authDb, driver: "auto" });
  const store = createStore({
    backends: {
      sqlite,
    },
    providers: {
      auth: "sqlite",
      signal: "sqlite",
      preKey: "sqlite",
      session: "sqlite",
      identity: "sqlite",
      senderKey: "sqlite",
      appState: "sqlite",
      privacyToken: "sqlite",
      messages: "memory",
      threads: "sqlite",
      contacts: "sqlite",
    },
  });

  const client = new WaClient(
    {
      store,
      sessionId: STORE_NAMESPACE,
      deviceBrowser: "android",
      deviceOsDisplayName: "Android",
      deviceOsVersion: "14",
      connectTimeoutMs: 15_000,
      nodeQueryTimeoutMs: 30_000,
      media: {
        processor: createMediaProcessor(),
        generateStickerThumbnail: true,
        generateThumbnail: true,
        generateProbe: true,
        generateWaveform: true,
        normalizeVoiceNote: true,
      },
      plugins: [chatThemePlugin],
    },
    logger,
  );

  try {
    await client.auth.loadOrCreateCredentials();
    await commandHandler.prepareSession({ sessionId: id });
  } catch (error) {
    await store.destroy().catch((cleanupError) => print("error", `[${id}] ${cleanupError.message}`));
    throw error;
  }

  const whatsapp = new whatsappClient(client, {
    store,
    sessionId: id,
    storeSessionId: STORE_NAMESPACE,
  });

  const ctx = {
    sessionId: id,
    get label() {
      const jid = whatsapp.user?.jid || whatsapp.user?.id;
      return jid ? jid.split("@")[0].split(":")[0] : id;
    },
  };

  const log = (type, message) => runWithLogContext(ctx, () => print(type, message));

  const lifecycle = createSessionLifecycle({ client, store, whatsapp, log, ctx });
  return { id, client, store, log, ctx, ...lifecycle };
}

function createSessionLifecycle({ client, store, whatsapp, log, ctx }) {
  let stopped = false;
  const run = (fn) => {
    if (!stopped) return runWithLogContext(ctx, fn);
  };

  client.on("message", async (event) =>
    run(async () => {
      const message = whatsapp.normalizeMessage(event);
      await handleMessage(whatsapp, { message });
    }),
  );

  client.on("group", async (update) =>
    run(async () => {
      try {
        await handleGroupUpdate(whatsapp, update);
      } catch (error) {
        log("error", "Error in group participants update handler: " + error.message);
      }
    }),
  );
  let hasConnected = false;
  let reconnectTimer = null;

  const scheduleReconnect = () => {
    if (stopped || reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      run(async () => {
        reconnectTimer = null;
        log("connection", "Reconnecting...");
        try {
          await client.connect();
        } catch (error) {
          if (stopped) return;
          log("error", "Reconnect failed: " + error.message);
          scheduleReconnect();
        }
      });
    }, 5000);
  };

  client.on("connection", async ({ status, reason, isLogout }) =>
    run(async () => {
      if (status === "open") {
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        if (hasConnected) {
          log("connection", "Reconnected to whatsapp");
          return;
        }
        hasConnected = true;
        log("connection", "Connected to whatsapp");
        try {
          const text = await messagem(whatsapp);
          const { connected } = client.getState();
          if (!stopped && connected) {
            const credentials = client.getCredentials();
            const user = credentials?.meLid || credentials?.meJid;
            if (user) {
              const imageBuffer = fs.readFileSync("./assets/bocchi.jpg");
              const { imageMessage } = await whatsapp.prepareWAMessageMedia({
                image: imageBuffer,
                mimetype: "image/jpeg",
              });
              await whatsapp.sendMessage(user, {
                interactiveMessage: {
                  header: { hasMediaAttachment: true, imageMessage },
                  body: { text },
                  nativeFlowMessage: {
                    buttons: [
                      {
                        name: "quick_reply",
                        buttonParamsJson: JSON.stringify({
                          display_text: "Menu",
                          id: "menu",
                        }),
                      },
                      {
                        name: "cta_url",
                        buttonParamsJson: JSON.stringify({
                          display_text: "Support",
                          url: "https://t.me/mellowmd",
                        }),
                      },
                    ],
                    messageVersion: 1,
                  },
                },
              });
            }
          }
        } catch (error) {
          log("error", "Failed to send startup message: " + error.message);
        }
        return;
      }

      if (status === "close") {
        log("error", `Connection closed: ${reason}${isLogout ? " (logged out)" : ""}`);
        if (isLogout) {
          log("error", "Device was unlinked. Restart the bot to pair this session again.");
          return;
        }
        scheduleReconnect();
      }
    }),
  );

  return {
    async start() {
      await run(async () => {
        await client.connect().catch((error) => {
          if (stopped) return;
          log("error", "Failed to connect: " + error.message);
          scheduleReconnect();
        });
      });
    },
    async stop() {
      stopped = true;
      clearTimeout(reconnectTimer);
      await client.disconnect();
      await store.destroy().catch((error) => log("error", `Failed to close storage: ${error.message}`));
    },
  };
}

const startBot = async () => {
  const sessionsFile = process.env.SESSIONS_FILE || "./sessions.json";
  const sessions = loadSessions(sessionsFile);
  await initStore();
  startStoreCleanup();
  await commandHandler.init(sessions);

  if (!fs.existsSync(".auth")) {
    fs.mkdirSync(".auth", { recursive: true });
  }

  const logger = await createPinoLogger({ level: "error", pretty: true });
  const created = await Promise.allSettled(sessions.map((session) => createSession(session, logger)));

  const prepared = [];
  created.forEach((result, index) => {
    if (result.status === "fulfilled") {
      prepared.push(result.value);
      return;
    }
    print("error", `[${sessions[index].id}] Failed to start: ${result.reason?.message || result.reason}`);
  });

  if (sessions.length && !prepared.length) {
    process.exit(1);
  }

  const hub = await startPairingHub({
    sessions: prepared,
    prepareSession: async (id) => {
      const entry = await createSession({ id }, logger);
      let saved = false;
      try {
        saved = appendSession(sessionsFile, id);
      } finally {
        if (!saved) {
          await entry.store.destroy().catch((error) => entry.log("error", `Failed to close storage: ${error.message}`));
        }
      }
      return saved ? entry : null;
    },
    removeFromRegistry: (id) => removeSession(sessionsFile, id),
  });

  for (const entry of prepared) {
    runWithLogContext(entry.ctx, () => {
      if (entry.client.getState().registered) {
        entry.log("info", "Registered session found");
      } else {
        entry.log("info", `No registered session found. Open ${hub.url} to pair it.`);
      }
    });
  }

  await Promise.allSettled(prepared.map((entry) => entry.start()));
};

const shutdown = async () => {
  await closeStore().catch(() => {});
  process.exit(0);
};
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

startBot().catch((error) => {
  print("error", "Failed to start bot:" + error.message);
  process.exit(1);
});
