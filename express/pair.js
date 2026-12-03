import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PAIR_HTML = path.join(__dirname, "pair.html");
const PHONE_NUMBER_PATTERN = /^[0-9]{7,15}$/;

export function createPairingGate(client, { timeoutMs = 60_000 } = {}) {
  let ready = false;
  let resolveReady;
  const readyPromise = new Promise((resolve) => {
    resolveReady = resolve;
  });

  const markReady = () => {
    ready = true;
    resolveReady();
  };

  client.on("auth_qr", markReady);
  client.on("auth_pairing_required", markReady);

  const isReady = () => ready || client.getState().connected;

  return {
    isReady,
    async wait() {
      if (isReady()) return;

      let timeout;
      try {
        await Promise.race([
          readyPromise,
          new Promise((_, reject) => {
            timeout = setTimeout(
              () => reject(new Error("Timed out waiting for the WhatsApp connection. Please try again.")),
              timeoutMs,
            );
          }),
        ]);
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}

export function createPairRouter({ client, gate }) {
  const router = express.Router();
  let pairingInFlight = false;

  router.post("/pair", async (req, res) => {
    const phoneNumber = String(req.body?.phoneNumber ?? "").replace(/\D/g, "");

    if (!PHONE_NUMBER_PATTERN.test(phoneNumber)) {
      return res.status(400).json({
        error: "Enter a valid phone number with the country code (7-15 digits).",
      });
    }

    if (pairingInFlight) {
      return res.status(409).json({
        error: "A pairing code is already being requested. Please wait.",
      });
    }

    pairingInFlight = true;
    try {
      await gate.wait();
      const code = await client.auth.requestPairingCode(phoneNumber);

      return res.json({
        code,
        formattedCode: code.match(/.{1,4}/g)?.join("-") ?? code,
        message: "Enter this code in WhatsApp on your phone.",
      });
    } catch (error) {
      return res.status(500).json({
        error: error?.message || "Could not request a pairing code.",
      });
    } finally {
      pairingInFlight = false;
    }
  });

  return router;
}

export async function startPairingServer(client, { port } = {}) {
  const listenPort = port ?? (Number(process.env.PAIR_PORT || process.env.PORT) || 3000);
  const gate = createPairingGate(client);
  const app = express();

  app.use(express.json());
  app.get("/", (_req, res) => res.sendFile(PAIR_HTML));
  app.get("/pair.html", (_req, res) => res.sendFile(PAIR_HTML));
  app.use("/api", createPairRouter({ client, gate }));

  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(listenPort, () => resolve(instance));
    instance.on("error", reject);
  });

  server.on("close", () => {
    console.log("Pairing server closed.");
  });

  client.once("auth_paired", () => {
    server.close();
  });

  const address = server.address();
  const shownPort = typeof address === "object" && address ? address.port : listenPort;
  const pairingUrl = `http://localhost:${shownPort}`;

  console.log("");
  console.log("This device is not registered yet.");
  console.log(`Open ${pairingUrl} in your browser and enter your phone number to pair.`);
  console.log("");

  return server;
}
