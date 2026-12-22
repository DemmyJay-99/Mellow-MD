import { ytAudioPlaylist } from "../lib/yt.js";
import { findUrl, isSupportedHost, sendMediaDirectory } from "../lib/downloader.js";
import { print } from "../lib/log.js";

const MAX_TRACKS = 10;
const RANGE_PATTERN = /^(\d+)(?:-(\d+))?$/;
const USAGE = [
  ".sc <SoundCloud URL> [range]",
  "Reply to a SoundCloud link with .sc [range]",
  "",
  "Examples:",
  ".sc <url> 1-5",
  ".sc <url> 11-20",
  "Reply .sc 5 to send track 5",
  "",
  "Default: 1-10",
  "Max 10 tracks per request",
].join("\n");
const HOSTS = ["soundcloud.com", "snd.sc"];

function parseRange(args) {
  let rangeToken;

  for (const arg of args) {
    if (!RANGE_PATTERN.test(arg)) continue;
    if (rangeToken) return { error: "Specify only one track range." };
    rangeToken = arg;
  }

  if (!rangeToken) return { start: 1, end: MAX_TRACKS, explicit: false };

  const [, startText, endText] = rangeToken.match(RANGE_PATTERN);
  const start = Number(startText);
  const end = endText ? Number(endText) : start;

  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start) {
    return { error: "Invalid track range. Use e.g. 1-5 or 11-20." };
  }

  if (end - start + 1 > MAX_TRACKS) {
    return { error: `You can download at most ${MAX_TRACKS} tracks at a time.` };
  }

  return { start, end, explicit: true };
}

export default {
  name: "soundcloud",
  description: "Download SoundCloud tracks and playlists (max 10 tracks per range)",
  category: "Downloaders",
  usage: USAGE,
  aliases: ["sc", "scdl", "soundclouddl"],
  execute: async ({ sock, args, ...mellow }) => {
    const { chatID, quotedMessage, quotedLink, quotedMessageText } = mellow;
    const quotedSource = quotedMessage ? quotedLink || quotedMessageText : null;
    const url = findUrl(...args, quotedSource);

    if (!url) {
      await sock.sendMessage(chatID, { text: `Usage:\n${USAGE}` });
      return;
    }

    if (!isSupportedHost(url, HOSTS)) {
      await sock.sendMessage(chatID, { text: "Please provide a valid SoundCloud URL." });
      return;
    }

    const range = parseRange(args);
    if (range.error) {
      await sock.sendMessage(chatID, { text: range.error });
      return;
    }

    const requested = range.end - range.start + 1;

    try {
      const dir = await ytAudioPlaylist(url, {
        playlistItems: `${range.start}-${range.end}`,
      });
      const stats = await sendMediaDirectory(sock, chatID, dir, { label: "track" });

      if (stats.total === 0) {
        const text = range.explicit
          ? `No tracks found in range ${range.start}-${range.end}.`
          : "No tracks found for this URL.";
        await sock.sendMessage(chatID, { text });
        return;
      }

      if (range.explicit && stats.sent > 0 && stats.sent < requested) {
        await sock.sendMessage(chatID, {
          text: `Only ${stats.sent} track${stats.sent === 1 ? "" : "s"} found in range ${range.start}-${range.end}.`,
        });
      }
    } catch (error) {
      print("error", `SoundCloud error: ${error.message}`);
      const text = /playlist items|not available|does not exist/i.test(error.message)
        ? "No tracks found in that range."
        : "Failed to download SoundCloud content.";
      await sock.sendMessage(chatID, { text });
    }
  },
};
