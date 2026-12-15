import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const BACKUP_SPA = path.join(ROOT, ".backup", "xpui.spa");
const SPOTIFY_APPS_DIR = "/Applications/Spotify.app/Contents/Resources/Apps";
const SPOTIFY_SPA = path.join(SPOTIFY_APPS_DIR, "xpui.spa");
const SPOTIFY_UNPACKED = path.join(SPOTIFY_APPS_DIR, "xpui");

if (!fs.existsSync(BACKUP_SPA)) {
  console.error(`No backup found at: ${BACKUP_SPA}`);
  process.exit(1);
}

if (fs.existsSync(SPOTIFY_UNPACKED)) {
  fs.rmSync(SPOTIFY_UNPACKED, { recursive: true, force: true });
}
fs.copyFileSync(BACKUP_SPA, SPOTIFY_SPA);
console.log(`Restored stock Spotify xpui.spa from ${BACKUP_SPA}`);
console.log("Quit and reopen Spotify (Cmd+Q, then open Spotify) to load stock Spotify.");
