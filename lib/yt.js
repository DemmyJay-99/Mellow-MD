import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import os from "os";
import { fileURLToPath } from "url";
import { print } from "./log.js";

const BIN_DIR = path.resolve("./bin");
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
function getPlatformBinaryName() {
  const platform = process.platform;
  switch (platform) {
    case "win32":
      return "yt-dlp.exe";
    case "darwin":
      return "yt-dlp_macos";
    case "android":
      return "yt-dlp_linux_aarch64";
    case "linux":
      return process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
    default:
      throw new Error(`Unsupported platform: ${platform}`);
  }
}

const YT_DLP_PATH = path.join(BIN_DIR, getPlatformBinaryName());

/**
 *
 * @param {String} url
 * @param {Object} options
 * @returns {Promise<String>} filepath
 */
async function ytDlp(url, options = {}) {
  if (!fs.existsSync(YT_DLP_PATH)) {
    throw new Error("yt-dlp was not installed. Rerun yarn install again to trigger installation.");
  }
  const { args = [], type = "video" } = options;
  const cookiesPath = path.join(__dirname, "../", "cookies.txt");
  if (!fs.existsSync(cookiesPath)) {
    throw new Error("YT Error: No cookies.txt");
  }
  if (type === "audio") {
    const filename = `${Date.now()}`;
    const filepath = path.join(os.tmpdir(), filename);
    const finalArgs = [
      "-f",
      "bestaudio/best",
      "--cookies",
      cookiesPath,
      "--no-playlist",
      "--no-warnings",
      "--js-runtimes",
      "node",
      "--quiet",
      "-o",
      `${filepath}.%(ext)s`,
      "--playlist-items",
      "1",
      "-x",
      "--audio-format",
      "mp3",
      url,
      ...args,
    ];

    return new Promise((resolve, reject) => {
      const proc = spawn(YT_DLP_PATH, finalArgs, {
        shell: false,
      });
      const timeout = setTimeout(
        () => {
          proc.kill();
          try {
            if (fs.existsSync(filepath)) {
              fs.unlinkSync(filepath);
            }
          } catch (err) {
            print("error", "Failed to delete temp video file:", err);
          }
          reject(new Error("yt-dlp timed out after 5 minutes"));
        },
        5 * 60 * 1000,
      );
      let stderr = "";
      proc.stderr.on("data", (data) => {
        stderr += data.toString();
      });

      proc.on("close", (code) => {
        clearTimeout(timeout);
        if (stderr.includes("Sign in to confirm you’re not a bot")) {
          return reject(
            new Error(
              "Sign in to confirm you’re not a bot\nhttps://github.com/DemmyJay-99/Mellow-MD/wiki/Configuration#youtube-cookies",
            ),
          );
        }
        if (code === 0) {
          const files = fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith(filename));
          const newPath = path.join(os.tmpdir(), files[0]);
          resolve(newPath);
        } else {
          try {
            if (fs.existsSync(filepath)) {
              fs.unlinkSync(filepath);
            }
          } catch (err) {
            print("error", "Failed to delete temp video file:", err);
          }
          reject(new Error(`yt-dlp exited with code ${code}\n${stderr}`));
        }
      });
      proc.on("error", (err) => {
        clearTimeout(timeout);
        try {
          print("error", "Error occurred while downloading audio:");
          if (fs.existsSync(filepath)) {
            fs.unlinkSync(filepath);
          }
        } catch (err) {
          print("error", "Failed to delete temp video file:", err);
        }
        reject(err);
      });
    });
  } else if (type === "video") {
    const filename = `${Date.now()}`;
    const filepath = path.join(os.tmpdir(), filename);
    const finalArgs = [
      "-f",
      "bestvideo[height<=720][vcodec*=h264]+bestaudio[acodec*=aac]/bestvideo[height<=720][vcodec*=h264]+bestaudio[acodec*=mp4a]/bestvideo[height<=720][vcodec*=h264]+bestaudio/bestvideo[height<=720]+bestaudio/bestvideo[vcodec*=h264]+bestaudio[acodec*=aac]/bestvideo[vcodec*=h264]+bestaudio[acodec*=mp4a]/bestvideo[vcodec*=h264]+bestaudio/bestvideo+bestaudio/best",
      "--cookies",
      cookiesPath,
      "--no-playlist",
      "--no-warnings",
      "--add-metadata",
      "--embed-chapters",
      "--js-runtimes",
      "node",
      "--quiet",
      "--merge-output-format",
      "mp4",
      "-o",
      `${filepath}.%(ext)s`,
      "--playlist-items",
      "1",
      url,
      ...args,
    ];
    return new Promise((resolve, reject) => {
      const proc = spawn(YT_DLP_PATH, finalArgs, {
        shell: false,
      });
      const timeout = setTimeout(
        () => {
          proc.kill();
          try {
            if (fs.existsSync(filepath)) {
              fs.unlinkSync(filepath);
            }
          } catch (err) {
            print("error", "Failed to delete temp video file:", err);
          }
          reject(new Error("yt-dlp timed out after 5 minutes"));
        },
        5 * 60 * 1000,
      );
      let stderr = "";
      proc.stderr.on("data", (data) => {
        stderr += data.toString();
      });
      proc.on("close", (code) => {
        clearTimeout(timeout);
        if (stderr.includes("Sign in to confirm you’re not a bot")) {
          return reject(
            new Error(
              "Sign in to confirm you’re not a bot\nhttps://github.com/DemmyJay-99/Mellow-MD/wiki/Configuration#youtube-cookies",
            ),
          );
        }
        if (code === 0) {
          const files = fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith(filename));
          const newPath = path.join(os.tmpdir(), files[0]);
          resolve(newPath);
        } else {
          try {
            if (fs.existsSync(filepath)) {
              fs.unlinkSync(filepath);
            }
          } catch (err) {
            print("error", "Failed to delete temp video file:", err);
          }
          reject(new Error(`yt-dlp exited with code ${code}\n${stderr}`));
        }
      });
      proc.on("error", (err) => {
        clearTimeout(timeout);
        try {
          print("error", "Error occurred while downloading video:");
          if (fs.existsSync(filepath)) {
            fs.unlinkSync(filepath);
          }
        } catch (err) {
          print("error", "Failed to delete temp video file:", err);
        }
        reject(err);
      });
    });
  }
}

/**
 * Download audio from a YouTube URL and return it as a Buffer.
 * @param {String} url video url
 * @returns {Promise<String>} filepath
 * @throws {Error} if yt-dlp fails or returns a non-zero exit code
 */

function ytAudio(url) {
  return ytDlp(url, {
    type: "audio",
  });
}

/**
 * Download video from a YouTube URL and return the file path.
 * @param {String} url video url
 * @returns {Promise<String>} file path
 * @throws {Error} if yt-dlp fails or returns a non-zero exit code
 */

function ytVideo(url) {
  return ytDlp(url, {
    type: "video",
  });
}

async function ytAudioPlaylist(url, { playlistItems = "1-10" } = {}) {
  if (!fs.existsSync(YT_DLP_PATH)) {
    throw new Error("yt-dlp was not installed. Rerun yarn install again to trigger installation.");
  }

  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "mellow-audio-"));
  const cookiesPath = path.join(__dirname, "../", "cookies.txt");
  const cookiesArgs = fs.existsSync(cookiesPath) ? ["--cookies", cookiesPath] : [];
  const finalArgs = [
    "-f",
    "bestaudio/best",
    ...cookiesArgs,
    "--yes-playlist",
    "--no-warnings",
    "--js-runtimes",
    "node",
    "--quiet",
    "--no-progress",
    "-o",
    path.join(dir, "%(autonumber)05d.%(ext)s"),
    "--playlist-items",
    playlistItems,
    "-x",
    "--audio-format",
    "mp3",
    url,
  ];

  return new Promise((resolve, reject) => {
    const proc = spawn(YT_DLP_PATH, finalArgs, { shell: false });
    let settled = false;
    let stderr = "";

    const cleanup = async () => {
      await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
    };

    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup().finally(() => reject(error));
    };

    const timeout = setTimeout(
      () => {
        proc.kill();
        fail(new Error("yt-dlp timed out after 10 minutes"));
      },
      10 * 60 * 1000,
    );

    proc.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    proc.on("close", (code) => {
      clearTimeout(timeout);
      if (settled) return;
      if (code === 0) {
        settled = true;
        resolve(dir);
      } else {
        fail(new Error(`yt-dlp exited with code ${code}\n${stderr.slice(-500)}`));
      }
    });

    proc.on("error", (error) => {
      clearTimeout(timeout);
      fail(error);
    });
  });
}

export { ytAudio, ytVideo, ytAudioPlaylist };
