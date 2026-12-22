import day from "dayjs";
import config from "../config.js";
import p from "../package.json" with { type: "json" };
import { checkForUpdates } from "./update.js";
import utc from "dayjs/plugin/utc.js";
import timezone from "dayjs/plugin/timezone.js";
import { commandHandler } from "./command.js";
import smallCaps from "./small-caps.js";

day.extend(utc);
day.extend(timezone);

const message = async (client) => {
  const date = day().format("DD/MM/YYYY");
  const time = day()
    .tz(process.env.TIMEZONE || "UTC")
    .format("HH:mm:ss");
  const updateInfo = (await checkForUpdates().catch(() => null))?.available;
  const prefix = process.env.PREFIX ? process.env.PREFIX.split(",") : config.prefix;
  const autoUpdate = process.env.AUTO_UPDATE_BOT === "true" ? "ON" : "OFF";
  const alwaysOnline = process.env.ALWAYS_ONLINE === "true" ? "ON" : "OFF";
  const user = client.user.name;
  const plugins = await commandHandler.getPlugins(client);
  const version = p.version;
  const rule = "╰━━━━━━━━━━━━━━──⊷";

  const header = [
    `╭────${smallCaps("Mellow MD")}`,
    "│  /\\_/\\",
    `│ ( o.o )  ${smallCaps(`v${version}`)}`,
    "│  > ^ <",
    ...(updateInfo ? [`│ ${smallCaps("Update available")}`] : []),
    rule,
  ].join("\n");

  const configBlock = [
    `╭────${smallCaps("config")}`,
    `│ ${smallCaps("Prefix")}: ${prefix.join(" | ")}`,
    `│ ${smallCaps("Auto Update")}: ${smallCaps(autoUpdate)}`,
    `│ ${smallCaps("Always online")}: ${smallCaps(alwaysOnline)}`,
    `│ ${smallCaps("User")}: ${user}`,
    `│ ${smallCaps("Plugins")}: ${plugins.length}`,
    `│ ${smallCaps("Date")}: ${date}`,
    `│ ${smallCaps("Time")}: ${time}`,
    rule,
  ].join("\n");

  return `${header}\n\n${configBlock}\n\n*Mellow MD is now online*`;
};

export default message;
