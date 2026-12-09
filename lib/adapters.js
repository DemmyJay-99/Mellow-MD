const GROUP_ACTIONS = {
  add: "addParticipants",
  remove: "removeParticipants",
  promote: "promoteParticipants",
  demote: "demoteParticipants",
};

const GROUP_SETTINGS = {
  announcement: ["announce", true],
  not_announcement: ["announce", false],
  locked: ["restrict", true],
  unlocked: ["restrict", false],
};

const MEDIA_TYPE_KEYS = {
  image: "imageMessage",
  video: "videoMessage",
  audio: "audioMessage",
  ptt: "audioMessage",
  sticker: "stickerMessage",
  document: "documentMessage",
  ptv: "videoMessage",
  gif: "videoMessage",
};

const MEDIA_ENVELOPE_KEYS = [
  "imageMessage",
  "videoMessage",
  "audioMessage",
  "stickerMessage",
  "documentMessage",
  "ptvMessage",
  "documentWithCaptionMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "ephemeralMessage",
];

export default class WhatsAppClient {
  constructor(client, { store, sessionId = "default", storeSessionId = "default" } = {}) {
    this.client = client;
    this.sessionId = sessionId;
    this.storeSessionId = storeSessionId;
    const sessionStore = store?.session(storeSessionId);
    this.contacts = sessionStore?.contacts;
    this.messages = sessionStore?.messages;
    this.user = {};
    this.refreshUser();

    client.on("auth_paired", () => this.refreshUser());
  }

  refreshUser() {
    const c = this.client.getCredentials?.();
    if (!c?.meJid) return;

    this.user = {
      id: c.meJid,
      jid: c.meJid,
      lid: c.meLid || "" || c.meJid.split("@")[0],
      name: c.meDisplayName || c.pushName || "",
    };
  }

  normalizeMessage(event) {
    return {
      ...event,
      ...event.message,
      key: event.key,
      message: event.message,
      rawNode: event.rawNode,
      pushName: event.pushName,
    };
  }

  async sendMessage(to, content, options = {}) {
    const sendOptions = this.mapOptions(options);

    if (typeof content === "string") {
      return this.client.message.send(to, content, sendOptions);
    }

    if (content?.react) {
      return this.client.message.send(
        to,
        {
          type: "reaction",
          emoji: content.react.text ?? "",
          target: content.react.key,
        },
        sendOptions,
      );
    }

    if (content?.delete) {
      return this.client.message.send(to, { type: "revoke", target: content.delete }, sendOptions);
    }

    if (content?.text !== undefined) {
      return this.client.message.send(to, { type: "text", text: content.text }, sendOptions);
    }

    for (const kind of ["image", "video", "audio", "sticker", "document"]) {
      if (content?.[kind] === undefined) continue;

      const src = content[kind];
      const media = src && typeof src === "object" && !ArrayBuffer.isView(src) ? (src.url ?? src) : src;

      return this.client.message.send(
        to,
        {
          type: kind,
          media,
          caption: content.caption,
          mimetype: content.mimetype || src?.mimetype,
          fileName: content.fileName,
          ptt: kind === "audio" ? content.ptt : undefined,
          ...(kind === "video" && content.gifPlayback !== undefined ? { gifPlayback: content.gifPlayback } : {}),
        },
        sendOptions,
      );
    }
    return this.client.message.send(to, content, sendOptions);
  }

  mapOptions({ quoted, mentions, messageId, ephemeralExpiration, ...rest } = {}) {
    return {
      ...rest,
      id: messageId,
      quote: quoted,
      mentions,
      expirationSeconds: ephemeralExpiration,
    };
  }

  async groupMetadata(jid) {
    const m = await this.client.group.queryGroupMetadata(jid);

    return {
      ...m,
      id: m.jid,
      participants: m.participants.map((p) => ({
        ...p,
        id: p.phoneNumber || p.jid,
        jid: p.jid,
        lid: p.lid,
        admin: p.isSuperAdmin ? "superadmin" : p.isAdmin ? "admin" : null,
      })),
    };
  }

  async groupParticipantsUpdate(jid, participants, action) {
    const fn = GROUP_ACTIONS[action];
    if (!fn) throw new Error(`Unsupported groupParticipantsUpdate action: ${action}`);

    const results = await this.client.group[fn](jid, participants);
    return results.map((r) => ({ ...r, status: r.code }));
  }

  groupSettingUpdate(jid, setting) {
    const entry = GROUP_SETTINGS[setting];
    if (!entry) throw new Error(`Unsupported groupSettingUpdate setting: ${setting}`);
    return this.client.group.setSetting(jid, ...entry);
  }

  groupUpdateSubject(jid, subject) {
    return this.client.group.setSubject(jid, subject);
  }

  groupUpdateDescription(jid, description) {
    return this.client.group.setDescription(jid, description);
  }

  groupLeave(jid) {
    return this.client.group.leaveGroup([jid]);
  }

  groupInviteCode(jid) {
    return this.client.group.queryInviteCode(jid);
  }

  async groupRevokeInvite(jid) {
    const result = await this.client.group.revokeInvite(jid);
    return result.code;
  }

  async profilePictureUrl(jid, type = "image") {
    const result = await this.client.profile.getProfilePicture(jid, type);
    return result?.url ?? null;
  }

  async updateProfilePicture(jid, media) {
    let bytes;

    if (ArrayBuffer.isView(media)) {
      bytes = media;
    } else if (media?.url) {
      const res = await fetch(media.url);
      bytes = new Uint8Array(await res.arrayBuffer());
    } else {
      throw new Error("updateProfilePicture expects image bytes or { url }");
    }

    // Setting a profile picture for the current account takes no target JID.
    const isSelf = jid === this.user.id || jid === this.user.lid;
    return this.client.profile.setProfilePicture(bytes, isSelf ? undefined : jid);
  }

  removeProfilePicture(jid) {
    return this.client.profile.deleteProfilePicture(jid);
  }

  updateBlockStatus(jid, action) {
    return action === "block" ? this.client.privacy.blockUser(jid) : this.client.privacy.unblockUser(jid);
  }

  async readMessages(keys) {
    const byChat = new Map();

    for (const key of keys) {
      if (!key?.remoteJid || !key?.id) continue;
      if (!byChat.has(key.remoteJid)) byChat.set(key.remoteJid, []);
      byChat.get(key.remoteJid).push(key.id);
    }

    for (const [jid, ids] of byChat) {
      await this.client.message.sendReceipt(jid, ids, { type: "read" });
    }
  }

  relayMessage(jid, message, options = {}) {
    return this.client.message.send(jid, message, { id: options.messageId });
  }

  // -- media uploads ----------------------------------------------------

  /**
   * Best-effort detection for a Baileys-style send payload, e.g.
   * `{ audio, mimetype, ptt: true }` or `{ sticker }`.
   */
  detectUploadType(content = {}) {
    if (content.image !== undefined) return "image";
    if (content.video !== undefined) return "video";
    if (content.audio !== undefined) return "audio";
    if (content.sticker !== undefined) return "sticker";
    if (content.document !== undefined) return "document";
    return null;
  }

  /**
   * Baileys-compatible media upload. Accepts a payload like
   * `{ image: buffer }`, `{ audio: buffer, mimetype, ptt: true }` or
   * `{ sticker: buffer }` and returns the matching proto message, e.g.
   * `{ imageMessage: { url, mediaKey, ... } }`.
   */
  async prepareWAMessageMedia(content = {}, options = {}) {
    const overrides = { ...options };
    const kind = overrides.type || this.detectUploadType(content);
    delete overrides.type;
    delete overrides.upload;
    if (!kind) {
      throw new Error("prepareWAMessageMedia: no supported media found in content");
    }

    const key = MEDIA_TYPE_KEYS[kind];
    if (!key) {
      throw new Error(`prepareWAMessageMedia: unsupported media type: ${kind}`);
    }

    let raw = content[kind];
    if (raw === undefined || typeof raw === "boolean") raw = content.audio;

    const media = raw && typeof raw === "object" && !ArrayBuffer.isView(raw) ? (raw.url ?? raw) : raw;
    if (media === undefined || media === null) {
      throw new Error(`prepareWAMessageMedia: content.${kind} is missing`);
    }

    // Voice notes need the `ptt` crypto type, not the generic audio one.
    const uploadType = kind === "audio" && content.ptt ? "ptt" : kind;
    const result = await this.client.message.upload(media, {
      ...overrides,
      type: uploadType,
      mimetype: overrides.mimetype || content.mimetype,
    });

    return { [MEDIA_TYPE_KEYS[uploadType] || key]: result };
  }

  // -- media downloads --------------------------------------------------

  /**
   * Accepts a full message event, a Proto.IMessage envelope, or a bare media
   * sub-message (imageMessage/videoMessage/...) and normalizes it to the shape
   * zapo's download path expects.
   */
  normalizeDownloadSource(source, type) {
    if (!source) {
      throw new Error("No media source provided to download");
    }

    // A full incoming event, or the shape produced by normalizeMessage().
    if (source.key && source.message) {
      return source;
    }

    // Already a Proto.IMessage envelope (imageMessage, viewOnceMessage, ...).
    if (MEDIA_ENVELOPE_KEYS.some((key) => source[key])) {
      return source;
    }

    // A bare media sub-message: infer its envelope key.
    const key = MEDIA_TYPE_KEYS[String(type ?? "").toLowerCase()] || this.inferMediaKey(source);
    if (!key) {
      throw new Error("Unsupported media source: pass a full message/envelope or include a mimetype");
    }

    return { [key]: source };
  }

  /**
   * Best-effort detection for a bare media sub-message. Kept separate from
   * normalizeDownloadSource() so callers can still override the type.
   */
  inferMediaKey(media) {
    const isSticker =
      media.isAnimated !== undefined ||
      media.isLottie !== undefined ||
      media.isAvatar !== undefined ||
      media.firstFrameLength !== undefined ||
      Array.isArray(media.emojis);
    if (isSticker) return "stickerMessage";

    if (media.fileName || media.pageCount || media.title) {
      return "documentMessage";
    }

    const mimetype = String(media.mimetype || "").toLowerCase();
    if (mimetype.startsWith("image/")) return "imageMessage";
    if (mimetype.startsWith("video/")) return "videoMessage";
    if (mimetype.startsWith("audio/")) return "audioMessage";

    if (media.ptt !== undefined || media.waveform) return "audioMessage";
    if (media.seconds !== undefined || media.gifPlayback !== undefined) {
      return "videoMessage";
    }
    if (media.width !== undefined || media.height !== undefined) return "imageMessage";

    return null;
  }

  /**
   * Baileys-compatible helper: pass the media sub-message
   * (e.g. msg.message.imageMessage) plus its type and get a Readable stream.
   */
  downloadContentFromMessage(mediaMessage, type, options = {}) {
    return this.client.message.download(this.normalizeDownloadSource(mediaMessage, type), options);
  }

  /** Stream incoming media from an event, envelope, or bare media sub-message. */
  downloadMediaMessage(source, options = {}) {
    return this.client.message.download(this.normalizeDownloadSource(source), options);
  }

  /** Stream incoming media directly into a file. */
  downloadToFile(source, filePath, options = {}) {
    return this.client.message.downloadToFile(this.normalizeDownloadSource(source), filePath, options);
  }

  /** Buffer incoming media. Keep `options.maxBytes` set for untrusted media. */
  downloadBytes(source, options = {}) {
    return this.client.message.downloadBytes(this.normalizeDownloadSource(source), options);
  }

  /** Download media into a Node Buffer without needing to know its type. */
  async downloadBuffer(source, options = {}) {
    const bytes = await this.downloadBytes(source, options);
    return Buffer.from(bytes);
  }

  async toPN(jid) {
    if (!jid) return null;
    if (jid.endsWith("@s.whatsapp.net")) return jid.split(":")[0].split("@")[0];
    if (!jid.endsWith("@lid")) return jid.split("@")[0];

    const record = await this.contacts?.getByJid(jid);
    return record?.phoneNumber?.split("@")[0] ?? null;
  }

  get signalRepository() {
    return {
      lidMapping: {
        getPNForLID: (jid) => this.toPN(jid),
      },
    };
  }
}
