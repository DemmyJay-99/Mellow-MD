import { configDotenv } from "dotenv";
configDotenv({
  quiet: true,
  path: "./config.env",
});
import { print } from "./lib/log.js";
import { handleGroupUpdate, handleMessage } from "./lib/handlers.js";
// import store from "./lib/store.js";
// import { exec } from "child_process";
import { pullLatestUpdates } from "./lib/update.js";
// import { explicitLog } from "./lib/log.js";
import messagem from "./lib/message.js";
// import { groupCache } from "./lib/index.js";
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
// let hasSent = false;
// let isRestarting = false;

// const startBot = async () => {
//   try {
//     await initSession(process.env.SESSION_ID);
//     await validateCreds();
//   } catch (error) {
//     print("error", "Error initializing session: " + error.message);
//     exec("npm stop");
//     process.exit(0);
//   }
//   const { state, saveCreds } = await useMultiFileAuthState("session");
//   const logger = pino({ level: "fatal" });
//   sock = makeWASocket({
//     auth: state,
//     creds: state.creds,
//     keys: makeCacheableSignalKeyStore(state.keys, logger.child({ level: "fatal" })),
//     logger: logger.child({ level: "fatal" }),
//     generateHighQualityLinkPreview: true,
//     syncFullHistory: false,
//     getMessage: async (key) => {
//       const msgId = key.id;
//       explicitLog("Getting message from DB");
//       const message = await store.getMessage(msgId);
//       return message || "";
//     },
//     printQRInTerminal: false,
//     cachedGroupMetadata: async (jid) => groupCache.get(jid),
//     browser: Browsers.android("Mellow"),
//     markOnlineOnConnect: process.env.ALWAYS_ONLINE === "true" || false,
//   });
//   sock.ev.on("creds.update", saveCreds);
//   sock.ev.on("connection.update", async ({ connection, lastDisconnect }) => {
//     if (connection === "open") {
//       const user = sock.user.id.split(":")[0] + "@s.whatsapp.net";
//       if (!hasSent) {
//         const text = await messagem();
//         await sock.sendMessage(user, { text: text });
//         hasSent = true;
//       }
//       print("connection", "Connected to whatsapp");
//     } else if (connection === "close") {
//       const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
//       if (shouldReconnect && !isRestarting) {
//         isRestarting = true;
//         print("connection", "Reconnecting...");
//         setTimeout(() => {
//           isRestarting = false;
//           startBot();
//         }, 5000);
//       }
//     }
//   });

//   sock.ev.on("messages.upsert", async (message) => {
//     try {
//       await handleMessage(sock, message);
//     } catch (error) {
//       console.error("Error in message handler:", error);
//     }
//   });

//   sock.ev.on("group-participants.update", async (update) => {
//     try {
//       await handleGroupUpdate(sock, update);
//     } catch (error) {
//       print("error", "Error in group participants update handler: " + error.message);
//     }
//   });

//   sock.ev.on("contacts.update", async (update) => {
//     try {
//       for (const contact of update) {
//         store.saveContact(contact);
//       }
//     } catch (error) {
//       print("error", "Error in contacts update handler: " + error.message);
//     }
//   });
//   sock.ev.on("contacts.upsert", async (update) => {
//     try {
//       for (const contact of update) {
//         store.saveContact(contact);
//       }
//     } catch (error) {
//       print("error", "Error in contacts upsert handler: " + error.message);
//     }
//   });

//   sock.ev.on("messaging-history.set", async (update) => {
//     const { messages, contacts } = update;
//     try {
//       if (!messages || !contacts) {
//         print("error", "Received messaging history set without messages or contacts");
//         return;
//       }
//       explicitLog(`Received messaging history set with ${messages.length} messages and ${contacts.length} contacts`);
//       for (const message of messages) {
//         await store.saveMessage(message);
//       }
//       for (const contact of contacts) {
//         store.saveContact(contact);
//       }
//     } catch (error) {
//       print("error", "Error in messaging history set handler: " + error.message);
//     }
//   });

//   return sock;
// };

// startBot();
import whatsappClient from "./lib/adapters.js";
import { createStore, WaClient, createPinoLogger } from "zapo-js";
import { createSqliteStore } from "@zapo-js/store-sqlite";
import fs from "fs";
import { startPairingServer } from "./express/pair.js";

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
    print("info", "Connected");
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

  await client
    .connect()
    .then(async () => {
      const text = await messagem();
      const { connected } = client.getState();
      if (connected) {
        const user = client.getCredentials().meLid;
        await whatsapp.sendMessage(user, { text });
      }
    })
    .catch((error) => {
      print("error", "Failed to connect:" + error.message);
    });
};

startBot().catch((error) => {
  print("error", "Failed to start bot:" + error.message);
  process.exit(1);
});
