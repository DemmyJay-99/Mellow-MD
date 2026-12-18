import { Sticker, StickerTypes } from "wa-sticker-formatter";
import { proto } from "zapo-js";
import { fetchBuffer } from "../lib/index.js";
import { MAX_STICKER_BYTES } from "../lib/ffmpeg.js";
import id from "../lib/id.js";
import normaliseJidToPN from "../lib/normaliseJidToPN.js";

function unwrapMessage(message) {
  while (message && typeof message === "object") {
    const inner =
      message.ephemeralMessage?.message ||
      message.viewOnceMessage?.message ||
      message.viewOnceMessageV2?.message ||
      message.viewOnceMessageV2Extension?.message ||
      message.documentWithCaptionMessage?.message;
    if (!inner) return message;
    message = inner;
  }
  return null;
}

function extractText(message) {
  const m = unwrapMessage(message);
  if (!m) return "";
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    (m.imageMessage && "Photo") ||
    (m.videoMessage && "Video") ||
    (m.stickerMessage && "Sticker") ||
    (m.audioMessage && "Audio") ||
    ""
  );
}

function getReplyChainFromQuoted(quotedMessage) {
  const message = unwrapMessage(quotedMessage);
  if (!message) return null;
  const innerCtx = Object.values(message).find((v) => v?.contextInfo)?.contextInfo;
  const text = extractText(innerCtx?.quotedMessage);
  if (!text) return null;
  return { jid: innerCtx.participant, text };
}

async function resolveReplyChain(sock, { chatID, ctxInfo, msg, quotedMessage }) {
  const chain = getReplyChainFromQuoted(quotedMessage);
  if (chain?.jid || !ctxInfo?.stanzaId) return chain;

  try {
    const cached = await sock.messages?.getById(ctxInfo.stanzaId);
    if (!cached?.messageBytes?.length) return chain;
    if (cached.threadJid !== chatID && cached.threadJid !== msg?.key?.remoteJidAlt) return chain;

    const reply = proto.Message.decode(cached.messageBytes);
    return getReplyChainFromQuoted(reply) ?? chain;
  } catch {
    return chain;
  }
}

async function resolveContactName(sock, jid) {
  if (!jid) return "User";
  const contact = await sock.contacts?.getByJid(jid);
  return (
    contact?.pushName || contact?.displayName || contact?.username || (await normaliseJidToPN(sock, jid)) || "User"
  );
}

export default {
  name: "sticker",
  description: "Convert an image, text or video to a sticker",
  category: "Media",
  usage: "Reply to an image or video message with .sticker",
  aliases: ["s"],
  execute: async ({ sock, ...mellow }) => {
    const { chatID, quotedMessage, quotedMessageText, ctxInfo } = mellow;
    const mediaKey = ["imageMessage", "videoMessage", "documentMessage"].find((key) => quotedMessage?.[key]);
    let sticker;
    const [stickerNameRaw, stickerAuthorRaw] = (process.env.STICKER_PACKNAME || "").split(",");
    const stickerName = stickerNameRaw || "Mellow MD";
    const stickerAuthor = stickerAuthorRaw || "https://github.com/DemmyJay-99/Mellow-MD";

    if (mediaKey) {
      const buffer = await sock.downloadBuffer({ [mediaKey]: quotedMessage[mediaKey] });

      sticker = await new Sticker(buffer, {
        pack: stickerName,
        author: stickerAuthor,
        type: StickerTypes.CROPPED,
        id,
        quality: 50,
        fps: 12,
        maxSize: MAX_STICKER_BYTES,
        maxDuration: 5,
      }).build();

      if (sticker.length > MAX_STICKER_BYTES) {
        return sock.sendMessage(chatID, {
          text: "Sticker is too large to send.",
        });
      }
    } else if (quotedMessageText) {
      const { chatBubbleSticker } = await import("../lib/sticker.js");
      const senderJid = ctxInfo?.participant;
      const pfpUrl = senderJid ? await sock.profilePictureUrl(senderJid).catch(() => null) : null;
      const pfp = pfpUrl ? await fetchBuffer(pfpUrl) : null;
      const name = await resolveContactName(sock, senderJid);

      const chain = await resolveReplyChain(sock, mellow);
      const quoted = chain ? { name: await resolveContactName(sock, chain.jid), text: chain.text } : null;

      const buffer = await chatBubbleSticker(quotedMessageText, { name, avatar: pfp, bg: null, quoted });
      sticker = await new Sticker(buffer, {
        pack: "Mellow MD",
        author: "https://github.com/DemmyJay-99/Mellow-MD",
        type: StickerTypes.FULL,
        id,
        quality: 50,
        background: "transparent",
      }).build();
    } else {
      return sock.sendMessage(chatID, {
        text: "Please reply to an image, video, or text message to create a sticker.",
      });
    }
    await sock.sendMessage(chatID, { sticker });
  },
};
