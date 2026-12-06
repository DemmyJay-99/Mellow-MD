import { configDotenv } from "dotenv";
configDotenv({
  quiet: true,
  path: "./config.env",
});
import { explicitLog, print } from "./lib/log.js";
import { handleGroupUpdate, handleMessage } from "./lib/handlers.js";
import { pullLatestUpdates } from "./lib/update.js";
import messagem from "./lib/message.js";
import whatsappClient from "./lib/adapters.js";
import { createStore, WaClient, createPinoLogger } from "zapo-js";
import { createSqliteStore } from "@zapo-js/store-sqlite";
import fs from "fs";
import { startPairingServer } from "./express/pair.js";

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

const startBot = async () => {
  const logger = await createPinoLogger({ level: "error", pretty: true });
  if (!fs.existsSync(".auth")) {
    fs.mkdirSync(".auth", { recursive: true });
  }
  const sqlite = createSqliteStore({ path: ".auth/state.sqlite", driver: "auto" });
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
      sessionId: "default",
      connectTimeoutMs: 15_000,
      nodeQueryTimeoutMs: 30_000,
      history: { enabled: true, requireFullSync: true },
    },
    logger,
  );

  await client.auth.loadOrCreateCredentials();
  const { registered } = client.getState();

  if (registered) {
    explicitLog("Registered session found");
  } else {
    print("error", "No registered session found. Starting the pairing server...");
    await startPairingServer(client, {
      port: Number(process.env.PAIR_PORT || process.env.PORT) || 3000,
    });
  }
  const whatsapp = new whatsappClient(client, { store });

  client.on("message", async (event) => {
    const message = whatsapp.normalizeMessage(event);
    await handleMessage(whatsapp, { message });
  });

  client.on("group", async (update) => {
    try {
      await handleGroupUpdate(whatsapp, update);
    } catch (error) {
      print("error", "Error in group participants update handler: " + error.message);
    }
  });

  let hasConnected = false;
  let reconnectTimer = null;

  const scheduleReconnect = () => {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(async () => {
      reconnectTimer = null;
      print("connection", "Reconnecting...");
      try {
        await client.connect();
      } catch (error) {
        print("error", "Reconnect failed: " + error.message);
        scheduleReconnect();
      }
    }, 5000);
  };

  client.on("connection", async ({ status, reason, isLogout }) => {
    if (status === "open") {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (hasConnected) {
        print("connection", "Reconnected to whatsapp");
        return;
      }
      hasConnected = true;
      print("connection", "Connected to whatsapp");
      try {
        const text = await messagem();
        const { connected } = client.getState();
        if (connected) {
          const credentials = client.getCredentials();
          const user = credentials?.meLid || credentials?.meJid;
          if (user) {
            await whatsapp.sendMessage(user, { text, linkPreview: true });
          }
        }
      } catch (error) {
        print("error", "Failed to send startup message: " + error.message);
      }
      return;
    }

    if (status === "close") {
      print("error", `Connection closed: ${reason}${isLogout ? " (logged out)" : ""}`);
      if (isLogout) {
        print("error", "Device was unlinked. Re-pair the bot to continue.");
        return;
      }
      scheduleReconnect();
    }
  });

  await client.connect().catch((error) => {
    print("error", "Failed to connect:" + error.message);
    scheduleReconnect();
  });
};

startBot().catch((error) => {
  print("error", "Failed to start bot:" + error.message);
  process.exit(1);
});
