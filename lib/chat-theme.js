import { createHash, createCipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { defineWaClientPlugin, proto, writeRandomPadMax16 } from "zapo-js";

const CHAT_WALLPAPER_UPLOAD_PATH = "/mms/chat-wallpaper-image";
const CHAT_WALLPAPER_HKDF_INFO = "WhatsApp Chat Wallpaper Keys";
const MEDIA_CONN_TTL_GRACE_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 30_000;

const mediaConnCacheByCtx = new WeakMap();

function bytesToBase64UrlSafe(bytes) {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function toUint8Array(value, name) {
  if (value instanceof Uint8Array) return value;
  if (Buffer.isBuffer(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  throw new TypeError(`${name} must be bytes`);
}

async function fetchBytes(input, timeoutMs = DEFAULT_TIMEOUT_MS) {
  if (input instanceof Uint8Array || Buffer.isBuffer(input) || ArrayBuffer.isView(input)) {
    return toUint8Array(input, "image");
  }
  if (input instanceof ArrayBuffer) return new Uint8Array(input);

  if (typeof input === "string") {
    if (/^https?:\/\//i.test(input)) {
      const res = await fetch(input, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`Failed to fetch image: ${res.status} ${res.statusText}`);
      return new Uint8Array(await res.arrayBuffer());
    }
    const fs = await import("node:fs/promises");
    return new Uint8Array(await fs.readFile(input));
  }

  if (input && typeof input === "object" && typeof input.url === "string") {
    return fetchBytes(input.url, timeoutMs);
  }

  throw new TypeError("image must be bytes, a file path, or an http(s) URL");
}

function buildMediaConnIq() {
  return {
    tag: "iq",
    attrs: {
      to: "s.whatsapp.net",
      type: "set",
      xmlns: "w:m",
    },
    content: [{ tag: "media_conn", attrs: {} }],
  };
}

function parseOptionalInt(value) {
  if (typeof value !== "string" || !value) return undefined;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : undefined;
}

function findNodeChild(node, tag) {
  const content = node?.content;
  if (!Array.isArray(content)) return undefined;
  return content.find((child) => child && typeof child === "object" && child.tag === tag);
}

function getNodeChildrenByTag(node, tag) {
  const content = node?.content;
  if (!Array.isArray(content)) return [];
  return content.filter((child) => child && typeof child === "object" && child.tag === tag);
}

function parseMediaConnResponse(node, nowMs) {
  if (node?.tag !== "iq" || node?.attrs?.type !== "result") {
    const errorNode = findNodeChild(node, "error");
    const code = errorNode?.attrs?.code ?? node?.attrs?.type ?? "unknown";
    const text = errorNode?.attrs?.text ?? errorNode?.attrs?.type ?? "unknown";
    throw new Error(`media_conn iq failed (${code}: ${text})`);
  }

  const mediaConnNode = findNodeChild(node, "media_conn");
  if (!mediaConnNode) throw new Error("media_conn response is missing media_conn node");

  const auth = mediaConnNode.attrs?.auth;
  if (!auth) throw new Error("media_conn response is missing auth");

  const ttlRaw = parseOptionalInt(mediaConnNode.attrs?.ttl) ?? 0;
  if (ttlRaw <= 0) throw new Error("media_conn response has invalid ttl");

  const expiresAtMs = ttlRaw >= 1_000_000_000 ? ttlRaw * 1000 : nowMs + ttlRaw * 1000;
  const hosts = [];
  for (const host of getNodeChildrenByTag(mediaConnNode, "host")) {
    const hostname = host.attrs?.hostname;
    if (hostname) {
      hosts.push({
        hostname,
        isFallback: host.attrs?.type === "fallback",
      });
    }
  }
  if (!hosts.length) throw new Error("media_conn response contains no hosts");

  return { auth, expiresAtMs, hosts };
}

function selectMediaUploadHost(mediaConn) {
  return mediaConn.hosts.find((host) => !host.isFallback)?.hostname ?? mediaConn.hosts[0].hostname;
}

function buildMediaUploadUrl(host, path, auth, fileSha256, mediaId) {
  const hashToken = bytesToBase64UrlSafe(fileSha256);
  const base = `https://${host}${path}/${hashToken}?auth=${encodeURIComponent(auth)}&token=${encodeURIComponent(hashToken)}`;
  return mediaId ? `${base}&media_id=${encodeURIComponent(mediaId)}` : base;
}

async function getMediaConn(ctx, forceRefresh = false) {
  const now = Date.now();
  const cached = mediaConnCacheByCtx.get(ctx);
  if (!forceRefresh && cached && now + MEDIA_CONN_TTL_GRACE_MS < cached.expiresAtMs) {
    return cached;
  }

  const response = await ctx.queryWithContext(
    "media_conn.fetch",
    buildMediaConnIq(),
    ctx.options?.iqTimeoutMs ?? 30_000,
  );
  const mediaConn = parseMediaConnResponse(response, now);
  mediaConnCacheByCtx.set(ctx, mediaConn);
  return mediaConn;
}

function encryptWallpaperImage(plaintext) {
  const mediaKey = randomBytes(32);
  const expandedRaw = hkdfSync("sha256", mediaKey, Buffer.alloc(0), CHAT_WALLPAPER_HKDF_INFO, 112);
  const expanded = Buffer.from(expandedRaw instanceof ArrayBuffer ? new Uint8Array(expandedRaw) : expandedRaw);
  const iv = Buffer.from(expanded.subarray(0, 16));
  const aesKey = Buffer.from(expanded.subarray(16, 48));
  const macKey = Buffer.from(expanded.subarray(48, 80));

  const cipher = createCipheriv("aes-256-cbc", aesKey, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const mac = createHmac("sha256", macKey)
    .update(Buffer.concat([iv, ciphertext]))
    .digest()
    .subarray(0, 10);
  const encrypted = Buffer.concat([ciphertext, mac]);

  return {
    mediaKey,
    encrypted,
    fileSha256: createHash("sha256").update(plaintext).digest(),
    fileEncSha256: createHash("sha256").update(encrypted).digest(),
  };
}

async function uploadChatWallpaper(ctx, imageInput, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const plaintext = Buffer.from(await fetchBytes(imageInput, timeoutMs));
  const { mediaKey, encrypted, fileSha256, fileEncSha256 } = encryptWallpaperImage(plaintext);

  const upload = async (forceRefresh = false) => {
    const mediaConn = await getMediaConn(ctx, forceRefresh);
    const host = selectMediaUploadHost(mediaConn);
    const url = buildMediaUploadUrl(host, CHAT_WALLPAPER_UPLOAD_PATH, mediaConn.auth, fileEncSha256);
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        Origin: "https://web.whatsapp.com",
        Referer: "https://web.whatsapp.com/",
      },
      body: encrypted,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const bodyText = await res.text().catch(() => "");
    if (!res.ok) {
      throw new Error(`chat wallpaper upload failed (${res.status}): ${bodyText.slice(0, 200)}`);
    }
    let json;
    try {
      json = bodyText ? JSON.parse(bodyText) : {};
    } catch {
      throw new Error(`chat wallpaper upload returned invalid JSON: ${bodyText.slice(0, 200)}`);
    }
    const directPath = json?.direct_path ?? json?.directPath ?? json?.url;
    if (typeof directPath !== "string" || !directPath) {
      throw new Error("chat wallpaper upload response missing direct_path");
    }
    return {
      directPath,
      mediaKey,
      fileEncSha256,
      fileSha256,
      url: typeof json?.url === "string" ? json.url : undefined,
    };
  };

  try {
    return await upload(false);
  } catch (error) {
    // Retry once on potentially stale media_conn/auth.
    if (mediaConnCacheByCtx.has(ctx)) {
      mediaConnCacheByCtx.delete(ctx);
      return await upload(true);
    }
    throw error;
  }
}

function normalizeDimLevel(value) {
  if (value === undefined || value === null || value === "") return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new TypeError("dimLevel must be a number");
  const rounded = Math.round(n);
  if (rounded < 0 || rounded > 100) throw new RangeError("dimLevel must be between 0 and 100");
  return rounded;
}

function resolveGroupAddressingMode(meta) {
  const mode = meta?.addressingMode ?? "pn";
  return mode === "lid" ? "lid" : "pn";
}

function resolveSenderJid(client, addressingMode) {
  const creds = client.getCredentials?.() ?? client.creds ?? {};
  const me = creds.me ?? {};
  if (addressingMode === "lid") {
    const lid = me.lid ?? creds.meLid;
    if (typeof lid === "string" && lid) return lid;
  }
  const jid = me.id ?? me.jid ?? creds.meJid;
  if (typeof jid === "string" && jid) return jid;
  throw new Error("Cannot resolve sender JID for chat theme message");
}

function buildChatThemeSetting(input = {}) {
  const settingTimestampMs = Number(input.settingTimestampMs ?? Date.now());
  const dimLevel = normalizeDimLevel(input.dimLevel);

  if (input.clear === true || input.defaultWallpaper || input.reset) {
    return {
      settingTimestampMs,
      clearTheme: true,
      defaultWallpaper: {},
    };
  }

  if (input.colorSchemeId) {
    return {
      settingTimestampMs,
      colorSchemeId: String(input.colorSchemeId),
    };
  }

  if (input.solidColor) {
    const c = typeof input.solidColor === "object" ? input.solidColor : { backgroundLightArgb: input.solidColor };
    return {
      settingTimestampMs,
      solidColor: {
        ...(c.backgroundLightArgb !== undefined ? { backgroundLightArgb: Number(c.backgroundLightArgb) } : {}),
        ...(c.backgroundDarkArgb !== undefined ? { backgroundDarkArgb: Number(c.backgroundDarkArgb) } : {}),
        ...(c.isDoodleEnabled !== undefined ? { isDoodleEnabled: Boolean(c.isDoodleEnabled) } : {}),
        ...(c.doodleLightArgb !== undefined ? { doodleLightArgb: Number(c.doodleLightArgb) } : {}),
        ...(c.doodleDarkArgb !== undefined ? { doodleDarkArgb: Number(c.doodleDarkArgb) } : {}),
      },
    };
  }

  if (input.stockImageId || input.stockImage) {
    const stock = typeof input.stockImage === "object" ? input.stockImage : { stockImageId: input.stockImageId };
    const stockImageId = stock.stockImageId ?? input.stockImageId;
    if (!stockImageId) throw new Error("stockImageId is required for stock wallpaper");
    return {
      settingTimestampMs,
      stockImage: {
        stockImageId: String(stockImageId),
        ...(dimLevel !== undefined ? { dimLevel } : {}),
      },
    };
  }

  if (input.customImage) {
    const custom = input.customImage;
    if (!custom.directPath || !custom.mediaKey || !custom.fileEncSha256 || !custom.fileSha256) {
      throw new Error("customImage requires directPath, mediaKey, fileEncSha256, and fileSha256");
    }
    return {
      settingTimestampMs,
      customImage: {
        directPath: String(custom.directPath),
        mediaKey: toUint8Array(custom.mediaKey, "customImage.mediaKey"),
        fileEncSha256: toUint8Array(custom.fileEncSha256, "customImage.fileEncSha256"),
        fileSha256: toUint8Array(custom.fileSha256, "customImage.fileSha256"),
        ...(dimLevel !== undefined ? { dimLevel } : {}),
      },
    };
  }

  throw new Error("chat theme input must include image, customImage, stockImageId, solidColor, or clear/reset");
}

async function buildChatThemeMessage(ctx, groupJid, input) {
  let customImage = input.customImage;
  if (!customImage && (input.image || input.wallpaper)) {
    customImage = await uploadChatWallpaper(ctx, input.image ?? input.wallpaper, {
      timeoutMs: input.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    });
  }

  const chatThemeSetting = buildChatThemeSetting({ ...input, customImage });
  return {
    protocolMessage: {
      type: proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING,
      chatThemeSetting,
    },
  };
}

async function sendChatTheme(ctx, groupJid, input = {}) {
  if (typeof groupJid !== "string" || !groupJid.endsWith("@g.us")) {
    throw new TypeError("groupJid must be a group JID ending with @g.us");
  }

  const dispatch = ctx.deps?.messageDispatch ?? ctx.client?.messageDispatch;
  if (!dispatch || typeof dispatch.publishGroupSenderKeyMessage !== "function") {
    throw new Error(
      "Chat theme send is unavailable: zapo messageDispatch.publishGroupSenderKeyMessage is missing. Update zapo-js or use a compatible version.",
    );
  }
  if (typeof dispatch.generateOutgoingMessageId !== "function") {
    throw new Error("Chat theme send is unavailable: zapo messageDispatch.generateOutgoingMessageId is missing.");
  }

  let meta = input.groupMetadata ?? null;
  if (!meta) {
    try {
      meta = await ctx.deps.groupMetadataCache.get(groupJid);
    } catch {
      meta = null;
    }
  }
  // Ensure addressing mode is resolvable and credentials exist before building/sending.
  resolveGroupAddressingMode(meta);
  resolveSenderJid(ctx.client, resolveGroupAddressingMode(meta));

  const message = await buildChatThemeMessage(ctx, groupJid, input);
  const plaintext = await writeRandomPadMax16(proto.Message.encode(message).finish());
  const id = await dispatch.generateOutgoingMessageId();

  return dispatch.publishGroupSenderKeyMessage(groupJid, {
    message,
    plaintext,
    type: "media",
    edit: undefined,
    mediatype: "chat_theme",
    sendOptions: { id },
  });
}

export const chatThemePlugin = defineWaClientPlugin({
  id: "mellow.chat-theme",
  exposeAs: "chatTheme",
  setup(ctx) {
    return {
      async upload(image, options = {}) {
        return uploadChatWallpaper(ctx, image, options);
      },
      async set(groupJid, input = {}) {
        return sendChatTheme(ctx, groupJid, input);
      },
      async clear(groupJid, options = {}) {
        return sendChatTheme(ctx, groupJid, { ...options, clear: true });
      },
    };
  },
});

export default chatThemePlugin;
