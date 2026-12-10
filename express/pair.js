import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { print } from "../lib/log.js";
import { normalizeSessionId } from "../lib/sessions.js";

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
    if (ready) return;
    ready = true;
    resolveReady();
  };

  client.on("auth_qr", markReady);
  client.on("auth_pairing_required", markReady);

  const isReady = () => {
    if (ready) return true;
    const state = client.getState?.();
    return Boolean(state?.connected || state?.hasQr || state?.hasPairingCode);
  };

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

export async function startPairingHub({ port, host, sessions = [], prepareSession, removeFromRegistry } = {}) {
  const listenPort = port ?? (Number(process.env.PAIR_PORT || process.env.PORT) || 3000);
  const listenHost = host ?? process.env.PAIR_HOST ?? "127.0.0.1";
  const clients = new Map();
  const pairing = new Set();
  const updating = new Set();

  const add = ({ id, client, stop }) => {
    if (!id || !client) throw new Error("Pairing hub entries require an id and a client.");
    if (clients.has(id)) throw new Error(`Session "${id}" is already registered with the pairing hub.`);
    clients.set(id, { client, gate: createPairingGate(client), stop, removing: false });
  };

  const remove = (id) => {
    clients.delete(id);
    pairing.delete(id);
  };

  for (const session of sessions) add(session);

  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => res.sendFile(PAIR_HTML));
  app.get("/pair.html", (_req, res) => res.sendFile(PAIR_HTML));

  app.get("/api/sessions", (_req, res) => {
    const list = Array.from(clients, ([id, { client, stop, removing }]) => {
      const state = client.getState();
      return {
        id,
        registered: Boolean(state.registered),
        connected: Boolean(state.connected),
        pairing: pairing.has(id),
        removable: Boolean(removeFromRegistry && stop),
        removing,
      };
    });
    res.json({ sessions: list });
  });

  app.post("/api/sessions", async (req, res) => {
    if (!prepareSession) {
      return res.status(405).json({ error: "Session creation is unavailable." });
    }
    if (typeof req.body?.id !== "string" || !req.body.id.trim()) {
      return res.status(400).json({ error: "Enter a session ID." });
    }

    let id;
    try {
      id = normalizeSessionId(req.body.id);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }

    const key = id.toLowerCase();
    const conflict = { error: `Session "${id}" already exists.` };
    if (updating.has(key) || Array.from(clients.keys()).some((existing) => existing.toLowerCase() === key)) {
      return res.status(409).json(conflict);
    }

    updating.add(key);
    try {
      const entry = await prepareSession(id);
      if (!entry) {
        return res.status(409).json(conflict);
      }

      add(entry);
      void Promise.resolve(entry.start()).catch((error) =>
        print("error", `Failed to start session "${id}": ${error.message}`),
      );
      return res.status(201).json({ id });
    } catch (error) {
      print("error", `Failed to add session "${id}": ${error.message}`);
      return res.status(500).json({ error: "Could not add the session. Check the bot logs and try again." });
    } finally {
      updating.delete(key);
    }
  });

  app.delete("/api/sessions/:id", async (req, res) => {
    const id = req.params.id;
    const entry = clients.get(id);
    if (!entry) {
      return res.status(404).json({ error: `Unknown session "${id}".` });
    }
    if (!removeFromRegistry || !entry.stop) {
      return res.status(405).json({ error: "Session removal is unavailable." });
    }

    const key = id.toLowerCase();
    if (updating.has(key)) {
      return res.status(409).json({ error: "This session is already being updated." });
    }
    if (pairing.has(id)) {
      return res.status(409).json({ error: "Wait for the pairing request to finish before removing this session." });
    }

    updating.add(key);
    try {
      if (!entry.removing) {
        await removeFromRegistry(id);
        entry.removing = true;
      }

      await entry.stop();
      remove(id);
      print("success", `Removed session "${id}".`);
      return res.status(204).end();
    } catch (error) {
      print("error", `Failed to remove session "${id}": ${error.message}`);
      const message = entry.removing
        ? "The registry entry was removed. Retry removal to finish disconnecting the session."
        : "Could not update the session registry. Check the bot logs and try again.";
      return res.status(500).json({ error: message });
    } finally {
      updating.delete(key);
    }
  });

  app.post("/api/sessions/:id/pair", async (req, res) => {
    const id = req.params.id;
    const entry = clients.get(id);

    if (!entry) {
      return res.status(404).json({ error: `Unknown session "${id}".` });
    }
    if (entry.removing || updating.has(id.toLowerCase())) {
      return res.status(409).json({ error: "This session is being removed." });
    }

    if (entry.client.getState().registered) {
      return res.status(409).json({ error: "This session is already paired." });
    }

    if (pairing.has(id)) {
      return res.status(409).json({ error: "A pairing code is already being requested for this session." });
    }

    const phoneNumber = String(req.body?.phoneNumber ?? "").replace(/\D/g, "");
    if (!PHONE_NUMBER_PATTERN.test(phoneNumber)) {
      return res.status(400).json({
        error: "Enter a valid phone number with the country code (7-15 digits).",
      });
    }

    pairing.add(id);
    try {
      await entry.gate.wait();
      const code = await entry.client.auth.requestPairingCode(phoneNumber);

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
      pairing.delete(id);
    }
  });

  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(listenPort, listenHost, () => resolve(instance));
    instance.on("error", reject);
  });

  server.on("close", () => {
    print("info", "Pairing dashboard closed.");
  });

  const address = server.address();
  const shownPort = typeof address === "object" && address ? address.port : listenPort;
  const shownHost = listenHost === "0.0.0.0" || listenHost === "::" ? "localhost" : listenHost;
  const url = `http://${shownHost}:${shownPort}`;

  print("info", "Pairing dashboard ready.");
  print("info", `Open ${url} to manage and pair sessions.`);

  return { server, add, remove, url };
}
