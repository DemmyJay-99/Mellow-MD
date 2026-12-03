// import {
//   useMultiFileAuthState,
//   DisconnectReason,
//   makeCacheableSignalKeyStore,
//   makeWASocket,
//   Browsers,
// } from "@whiskeysockets/baileys";
// import { configDotenv } from "dotenv";
// configDotenv({
//   quiet: true,
//   path: "./config.env",
// });
// import pino from "pino";
// import { print } from "./lib/log.js";
// import { initSession, validateCreds } from "./lib/session.js";
// import { handleGroupUpdate, handleMessage } from "./lib/handlers.js";
// import store from "./lib/store.js";
// import { exec } from "child_process";
// import { pullLatestUpdates } from "./lib/update.js";
// import { explicitLog } from "./lib/log.js";
// import messagem from "./lib/message.js";
// import { groupCache } from "./lib/index.js";
// if (process.env.AUTO_UPDATE_BOT !== "true") {
//   print("info", "Auto-update is disabled.");
// } else {
//   await pullLatestUpdates().catch(() => print("error", "Error checking for updates"));
// }
// setInterval(
//   async () => {
//     await pullLatestUpdates().catch(() => print("error", "Error checking for updates"));
//   },
//   1000 * 60 * 60 * 24,
// );
// let hasSent = false;
// let sock;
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

import { createStore, WaClient, createPinoLogger } from "zapo-js";
import { createSqliteStore } from "@zapo-js/store-sqlite";
import * as readline from "readline/promises";
import fs from "fs";

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const getPhoneNumber = async () => {
  try {
    const phoneNumber = await rl.question("Enter your phone number: ");
    console.log(`Hello, ${phoneNumber}!`);
    return phoneNumber;
  } catch (error) {
    console.error("Error:", error);
  }
};

const writePhoneNumber = async (phoneNumber) => {
  const currentConfig = fs.existsSync("config.json") ? JSON.parse(fs.readFileSync("config.json", "utf8")) : {};
  currentConfig.phoneNumber = phoneNumber;
  fs.writeFileSync(".session_id", JSON.stringify(currentConfig, null, 2));
}

const startBot = async () => {
  const phoneNumber = await getPhoneNumber();
  await writePhoneNumber(phoneNumber).then(()=> rl.close());
  const logger = await createPinoLogger({ level: "info", pretty: true });
  if (!fs.existsSync(".auth")) {
    fs.mkdirSync(".auth");
  }
  const store = createStore({
    backends: {
      sqlite: createSqliteStore({ path: ".auth/state.sqlite", driver: "auto" }),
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
      messages: "sqlite",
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

  client.on("auth_pairing_required", async () => {
    const code = await client.auth.requestPairingCode(phoneNumber);
    console.log("Enter on your phone:", code.match(/.{1,4}/g)?.join("-"));
  });

  client.on("auth_paired", ({ credentials }) => {
    console.log("Paired as", credentials.meJid);
  });

  function extractText(message) {
    return message?.conversation ?? message?.extendedTextMessage?.text ?? undefined;
  }

  client.on("message", async (event) => {
    const text = extractText(event.message);
    if (text?.trim().toLowerCase() !== "ping") return;

    await client.message.send(event.key.remoteJid, "pong");
  });
  await client.connect();
};

startBot()