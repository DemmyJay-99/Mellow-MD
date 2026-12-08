import chalk from "chalk";
import { inspect } from "util";
import { AsyncLocalStorage } from "async_hooks";

const logContext = new AsyncLocalStorage();

export const runWithLogContext = (ctx, fn) => logContext.run(ctx, fn);

/**
 * Prints a colored and timestamped message to the console.
 *
 * @param {'info' | 'success' | 'warning' | 'error' | 'connection' | 'store'} type - The log category type.
 * @param {...any} messages - The message(s) to be printed.
 */

export const print = (type = "info", ...messages) => {
  const ctx = logContext.getStore();
  const prefix = ctx?.label ? `[${ctx.label}] ` : "";
  const text = messages
    .map((message) => (typeof message === "string" ? message : inspect(message, { depth: null, colors: false })))
    .join(" ");
  const timestamp = new Date().toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: process.env.TIMEZONE || "Asia/Karachi",
  });
  const colors = {
    info: chalk.blue,
    success: chalk.green,
    warning: chalk.yellow,
    error: chalk.red,
    connection: chalk.cyan,
    store: chalk.magenta,
  };
  const color = colors[type] || chalk.white;
  console.log(chalk.gray(`[${timestamp}]`) + ` ` + color(prefix + text));
};

export const explicitLog = (...args) => {
  if (process.env.EXPLICIT_LOGS === "true") {
    print("info", ...args);
  }
};
