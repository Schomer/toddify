<div align="center">
  <img src="assets/toddify-icon.png" alt="Toddify icon" width="84" height="84" />
  <h1>Toddify</h1>
  <p>A minimal, clean interface for Spotify Desktop on macOS.</p>
  <p>
    <a href="https://github.com/Schomer/toddify/releases/latest/download/Toddify.zip"><strong>Download for macOS</strong></a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/Schomer/toddify/releases">All Releases</a>
  </p>
</div>

<br />

<p align="center">
  <img src="assets/screenshot.png" alt="Toddify running inside Spotify Desktop on macOS" width="100%" />
</p>

## Highlights

- **Focused browsing** — Dedicated views for **Home**, **Recents**, **Library**, **Loved**, and **Browse**, with instant in-view search, category filters, and card or list layouts.
- **Resizable Now Playing sidebar** — Full-bleed artwork, transport controls, live tracklist, and pinning right alongside your library, plus a pop-out **Miniplayer**.
- **Adaptive color & themes** — Switch between **Dark** and **Light** themes with optional album-art color tinting (**Off**, **Subtle**, or **Vivid**).
- **Built-in Equalizer** — Adjust audio presets and frequency bands directly from the overflow menu.
- **Instant Stock UI toggle** — Press `Cmd+Shift+T` (or choose **Stock UI** from the menu) to switch between Toddify and the standard Spotify interface without restarting.
- **One-click updates** — When a new release is published, an **Update** button appears in the top bar to refresh automatically.

## Install

1. Download [Toddify.zip](https://github.com/Schomer/toddify/releases/latest/download/Toddify.zip) (or pick a version on the [Releases](https://github.com/Schomer/toddify/releases) page).
2. Unzip it and move **Toddify.app** to your **Applications** folder.
3. Open **Toddify.app** and click **Install Toddify**.
4. Click **Restart Spotify**.

## Updating & Restoring

- **Updates:** Click **Update** in the Toddify top bar whenever a new version is available, or re-run **Install Toddify** from **Toddify.app**.
- **Restore original Spotify:** Open **Toddify.app** at any time and click **Restore Original Spotify**.

## Requirements & Notes

- Requires **macOS 13 or later** and Spotify Desktop installed at `/Applications/Spotify.app`.
- If Spotify updates itself and reverts to the standard interface, open **Toddify.app** — it will automatically re-apply Toddify and relaunch Spotify.

## Local Development

```bash
# Apply local source changes to Spotify Desktop
npm run apply

# Restore original Spotify Desktop
npm run restore

# Build Toddify.app installer
npm run build:app
```
