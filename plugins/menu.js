import { transform, getFonts } from "convert-unicode-fonts";
import config from "../config.js";
import p from "../package.json" with { type: "json" };
import { formatSeconds } from "../lib/uptime.js";
import { commandHandler } from "../lib/command.js";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc.js";
import timezone from "dayjs/plugin/timezone.js";
import os from "os";
import { readFileSync } from "fs";
import smallCaps from "../lib/small-caps.js";

dayjs.extend(utc);
dayjs.extend(timezone);

export default {
  name: "menu",
  description: "List all available commands",
  category: "General",
  usage: "menu",
  execute: async ({ sock, ...mellow }) => {
    const { chatID, pushname } = mellow;
    const cmds = commandHandler.getCommands(sock);
    if (cmds.length === 0) {
      await sock.sendMessage(chatID, { text: "No commands loaded." });
      return;
    }

    const categoryOrder = [
      "general",
      "utility",
      "downloaders",
      "media",
      "fun",
      "tools",
      "owner",
      "ai",
      "group",
      "bot",
      "sudo",
      "dev",
      "vars",
      "uncategorized",
    ];

    const grouped = {};
    for (const c of cmds) {
      const category = (c.category || "Uncategorized").trim().toLowerCase();
      if (!grouped[category]) grouped[category] = [];
      grouped[category].push(c);
    }

    const sortedCategories = Object.keys(grouped).sort((a, b) => {
      const ia = categoryOrder.indexOf(a);
      const ib = categoryOrder.indexOf(b);
      if (ia === -1 && ib === -1) return a.localeCompare(b);
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });

    const fonts = getFonts();
    const heading = (value) => transform(value, fonts["sansSerifBold"]);
    const prefixes = process.env.PREFIX ? process.env.PREFIX.split(",") : config.prefix;
    const rule = "────────────────────";

    const sections = [];
    for (const category of sortedCategories) {
      const cmdsInCategory = grouped[category];
      cmdsInCategory.sort((a, b) => a.name.localeCompare(b.name));

      const sectionLines = [`╭────${smallCaps(category)}`];
      for (const c of cmdsInCategory) {
        sectionLines.push(`│ ${smallCaps(c.name)}`);
      }
      sectionLines.push("╰━━━━━━━━━━━━━━──⊷");
      sections.push(sectionLines.join("\n"));
    }

    const day = dayjs().format("dddd");
    const time = dayjs()
      .tz(process.env.TIMEZONE || "UTC")
      .format("HH:mm:ss");
    const version = p.version;
    const uptime = process.uptime();
    const formattedSeconds = formatSeconds(uptime);
    const cores = os.cpus().length;
    const cpuModel =
      os
        .cpus()[0]
        ?.model?.replace(/\s*\((?:R|TM)\)/gi, "")
        .trim() || "Unknown";
    const getAvailableMem = () => {
      try {
        const line = readFileSync("/proc/meminfo", "utf8")
          .split("\n")
          .find((l) => l.startsWith("MemAvailable:"));
        return parseInt(line.match(/\d+/)[0], 10) * 1024; // kB -> bytes
      } catch {
        return os.freemem(); // fallback for non-Linux
      }
    };
    const gb = (bytes) => (bytes / 1024 ** 3).toFixed(2);
    const totalMem = gb(os.totalmem());
    const availMem = getAvailableMem();
    const usedMem = gb(os.totalmem() - availMem);
    const botRamUsed = (process.memoryUsage().rss / 1024 / 1024).toFixed(2);

    const header = [
      rule,
      " /\\_/\\",
      `( o.o )  ${heading("MELLOW MD")}`,
      ` > ^ <   ·  v${version}`,
      rule,
      `Prefix      : ${prefixes.join(" | ")}`,
      `User        : ${pushname || "Unknown"}`,
      `Time        : ${time}`,
      `Day         : ${day}`,
      `Plugins     : ${cmds.length}`,
      `Version     : ${version}`,
      `Uptime      : ${formattedSeconds}`,
      `CPU         : ${cpuModel} (${cores} cores)`,
      `System RAM  : ${usedMem} GB / ${totalMem} GB`,
      `Bot RAM     : ${botRamUsed} MB`,
      rule,
    ].join("\n");

    const text = `\`\`\`\n${header}\n\`\`\`\n\n${sections.join("\n\n")}`;

    if (chatID.endsWith("@g.us")) {
      await sock.sendMessage(chatID, {
        listMessage: {
          description: text,
          buttonText: "Options",
          listType: 1,
          sections: [
            {
              title: "Commands",
              rows: [
                {
                  title: "Help",
                  description: "View command help",
                  rowId: "help",
                },
                {
                  title: "Repo",
                  description: "View bot repository",
                  rowId: "repo",
                },
              ],
            },
          ],
          footerText: "Mellow MD",
        },
      });
      return;
    }

    await sock.sendMessage(chatID, {
      interactiveMessage: {
        body: { text },
        nativeFlowMessage: {
          buttons: [
            {
              name: "quick_reply",
              buttonParamsJson: JSON.stringify({
                display_text: "Help",
                id: "help",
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
  },
};
