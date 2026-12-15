import { buildArtThemeTokens, extractArtworkPalette } from "./color.js";
import { icons } from "./icons.js";
import { formatDuration, spotify, uriType } from "./spotify.js";
import {
  buildCurvedSliderGeometry,
  buildInspectorParts,
  renderBrowseHubView,
  renderBrowseView,
  renderContextMenu,
  renderDetailView,
  renderEqualizerDialogContent,
  renderHomeView,
  renderInlineSearchResults,
  renderInspector,
  renderLovedView,
  renderMiniPlayer,
  renderPipMiniPlayer,
  renderPlayerDialogContent,
  renderPlaylistPickerDialog,
  renderRecentsView,
} from "./views.js";

const VIEW_MODE_KEY = "toddify.viewMode";
const PLAYER_SIDEBAR_KEY = "toddify.playerSidebar";
const INSPECTOR_WIDTH_KEY = "toddify.inspectorWidth";
const INSPECTOR_DEFAULT_WIDTH = 360;
const INSPECTOR_MIN_WIDTH = 280;
const INSPECTOR_MAX_WIDTH = 720;
const THEME_KEY = "toddify.theme";
const ART_COLOR_KEY = "toddify.artColor";
const VALID_ART_COLOR_MODES = new Set(["off", "subtle", "vivid"]);
const PINS_KEY = "toddify.pins";
const SORT_KEY = "toddify.sort";
const PLAYER_SIDEBAR_BREAKPOINT = 920;

const VALID_SORT_BY = new Set(["added", "title", "artist", "album", "duration"]);

function loadSavedPins() {
  try {
    const raw = localStorage.getItem(PINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p) => p && typeof p.uri === "string" && p.uri.length > 0);
  } catch {
    return [];
  }
}

function savePins() {
  try {
    localStorage.setItem(PINS_KEY, JSON.stringify(appState.pinnedItems));
  } catch {
    // ignore storage errors
  }
}

function loadSavedSort() {
  const defaults = {
    loved: { by: "added", dir: "asc" },
    detail: { by: "added", dir: "asc" },
  };
  try {
    const raw = localStorage.getItem(SORT_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const norm = (s) => ({
      by: VALID_SORT_BY.has(s?.by) ? s.by : "added",
      dir: s?.dir === "desc" ? "desc" : "asc",
    });
    return {
      loved: norm(parsed?.loved),
      detail: norm(parsed?.detail),
    };
  } catch {
    return defaults;
  }
}

function saveSort() {
  try {
    localStorage.setItem(SORT_KEY, JSON.stringify(appState.sort));
  } catch {
    // ignore storage errors
  }
}

function loadSavedTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function loadSavedArtColorMode() {
  try {
    const saved = localStorage.getItem(ART_COLOR_KEY);
    return VALID_ART_COLOR_MODES.has(saved) ? saved : "subtle";
  } catch {
    return "subtle";
  }
}

function loadSavedViewMode() {
  try {
    const saved = localStorage.getItem(VIEW_MODE_KEY);
    return saved === "list" ? "list" : "cards";
  } catch {
    return "cards";
  }
}

function loadSavedPlayerSidebarPref() {
  try {
    const saved = localStorage.getItem(PLAYER_SIDEBAR_KEY);
    return saved === "closed" ? false : true;
  } catch {
    return true;
  }
}

function loadSavedInspectorWidth() {
  try {
    const raw = Number(localStorage.getItem(INSPECTOR_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= INSPECTOR_MIN_WIDTH && raw <= INSPECTOR_MAX_WIDTH) {
      return Math.round(raw);
    }
  } catch {
    // ignore storage errors
  }
  return INSPECTOR_DEFAULT_WIDTH;
}

function clampInspectorWidth(width) {
  const maxForViewport =
    window.innerWidth >= PLAYER_SIDEBAR_BREAKPOINT
      ? window.innerWidth - 320
      : Math.floor(window.innerWidth * 0.92);
  const upper = Math.min(INSPECTOR_MAX_WIDTH, Math.max(INSPECTOR_MIN_WIDTH, maxForViewport));
  return Math.round(Math.min(upper, Math.max(INSPECTOR_MIN_WIDTH, width)));
}

function applyInspectorWidth(width, { persist = false } = {}) {
  const clamped = clampInspectorWidth(width);
  appState.inspectorWidth = clamped;
  if (rootEl) {
    rootEl.style.setProperty("--td-inspector-w", `${clamped}px`);
  }
  const resizer = inspectorEl?.querySelector("[data-inspector-resizer]");
  if (resizer) {
    resizer.setAttribute("aria-valuenow", String(clamped));
  }
  if (persist) {
    try {
      localStorage.setItem(INSPECTOR_WIDTH_KEY, String(clamped));
    } catch {
      // ignore storage errors
    }
  }
  return clamped;
}

function computeEffectivePlayerSidebar(pref) {
  return Boolean(pref) && window.innerWidth >= PLAYER_SIDEBAR_BREAKPOINT;
}

const appState = {
  stockMode: false,
  theme: loadSavedTheme(),
  artColorMode: loadSavedArtColorMode(),
  artColorImage: "",
  artColorPalette: null,
  artAccentRgb: null,
  viewMode: loadSavedViewMode(),
  inspectorWidth: loadSavedInspectorWidth(),
  history: [{ route: "home" }],
  historyIndex: 0,
  playerState: null,

  // Active search/filter text for the current view (resets when switching views)
  scopeQuery: "",

  home: { loading: true, error: null, data: null },
  recents: { loading: false, error: null, items: [], filter: "all" },
  loved: {
    loading: false,
    error: null,
    data: null,
    source: "liked",
    customDetail: null,
    customLoading: false,
    customError: null,
  },
  genres: { loading: false, error: null, items: [] },
  browseHub: {
    tab: "genres",
    playlists: [],
    playlistsLoading: false,
    playlistsError: null,
    radio: [],
    radioLoading: false,
    radioError: null,
  },
  search: { loading: false, error: null, results: null, queryKey: "" },
  browse: {
    uri: null,
    loading: false,
    error: null,
    page: null,
    scopedResults: null,
    scopedLoading: false,
  },
  detail: { uri: null, loading: false, error: null, data: null },
  inspector: {
    open: false,
    expanded: false,
    autoHiddenByResize: false,
    uri: null,
    loading: false,
    error: null,
    preview: null,
    data: null,
  },
  playerUI: {
    sidebarPref: loadSavedPlayerSidebarPref(),
    sidebarOpen: computeEffectivePlayerSidebar(loadSavedPlayerSidebarPref()),
    sidebarManualNarrow: false,
    isPipOpen: false,
    lovedUri: null,
    isLoved: false,
    lovedBusy: false,
    tracklistKey: null,
    tracklistLoading: false,
    tracklistTitle: "",
    tracklistKind: "queue",
    tracklistContextUri: "",
    tracklistTracks: [],
    contextUri: "",
    contextKind: "",
    contextTitle: "",
    contextSubtitle: "",
    contextImage: "",
    fromInspectorUri: null,
  },
  equalizer: null,
  pinnedItems: loadSavedPins(),
  lovedTracks: new Set(),
  savedItems: new Map(),
  sort: loadSavedSort(),
  playlistPicker: {
    trackUri: null,
    trackTitle: "",
    trackArtist: "",
    playlists: [],
    loading: false,
    error: null,
    busy: false,
  },
  contextMenu: {
    open: false,
    uri: "",
    kind: "",
    title: "",
    subtitle: "",
    image: "",
    artistUri: "",
    albumUri: "",
    isLoved: false,
    isSaved: false,
    isPinned: false,
    x: 0,
    y: 0,
  },
};

let rootEl = null;
let workspaceEl = null;
let mainEl = null;
let inspectorEl = null;
let miniEl = null;
let playerDialog = null;
let eqDialog = null;
let playlistDialog = null;
let contextMenuHostEl = null;
let toastEl = null;
let toastTimer = null;
let searchInputEl = null;
let searchClearEl = null;
let searchDebounce = null;
let searchSeq = 0;
let inspectorSeq = 0;
let playerTracklistSeq = 0;
let playerLovedSeq = 0;
let playlistPickerSeq = 0;
let artColorSeq = 0;
let renderedPlayerTrackUri = null;
let pipWindow = null;
let pipRootEl = null;
let renderedPipKey = null;

function currentEntry() {
  return appState.history[appState.historyIndex] || { route: "home" };
}

function showToast(msg, { isError = false } = {}) {
  if (!toastEl || !msg) return;
  toastEl.textContent = String(msg);
  toastEl.classList.toggle("is-error", Boolean(isError));
  toastEl.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl?.classList.remove("is-visible");
  }, 2200);
}

function renderViewPreservingScroll() {
  const prevScroll = mainEl ? mainEl.scrollTop : 0;
  renderView();
  if (mainEl) mainEl.scrollTop = prevScroll;
}

function isPinned(uri) {
  return Boolean(uri && appState.pinnedItems.some((p) => p.uri === uri));
}

function getPinnedUriSet() {
  return new Set(appState.pinnedItems.map((p) => p.uri));
}

function togglePin({ uri, title = "", subtitle = "", image = "", kind = "" }) {
  if (!uri) return;
  const idx = appState.pinnedItems.findIndex((p) => p.uri === uri);
  if (idx >= 0) {
    appState.pinnedItems.splice(idx, 1);
    savePins();
    showToast("Removed from Pinned");
  } else {
    appState.pinnedItems.push({
      uri,
      title: title || "Pinned Item",
      subtitle: subtitle || "",
      image: image || "",
      kind: kind || uriType(uri),
    });
    savePins();
    showToast("Pinned to Home");
  }
  renderViewPreservingScroll();
  if (appState.inspector.open) renderInspectorUI();
  if (playerDialog?.open) renderPlayerDialogFull();
}

async function hydrateLovedTracks(tracks) {
  if (!Array.isArray(tracks) || !tracks.length) return;
  if (typeof spotify.areTracksLoved !== "function") return;
  const uris = [
    ...new Set(
      tracks
        .map((t) => (typeof t === "string" ? t : t?.uri))
        .filter((u) => typeof u === "string" && u.startsWith("spotify:track:"))
    ),
  ];
  if (!uris.length) return;
  try {
    const map = await spotify.areTracksLoved(uris);
    if (!(map instanceof Map) || !map.size) return;
    let changed = false;
    for (const [uri, loved] of map.entries()) {
      const has = appState.lovedTracks.has(uri);
      if (loved && !has) {
        appState.lovedTracks.add(uri);
        changed = true;
      } else if (!loved && has) {
        appState.lovedTracks.delete(uri);
        changed = true;
      }
      if (appState.playerState?.uri === uri && appState.playerUI.isLoved !== Boolean(loved)) {
        appState.playerUI.isLoved = Boolean(loved);
        renderPlayerUI({ forceFull: Boolean(playerDialog?.open) });
      }
    }
    if (changed) {
      renderViewPreservingScroll();
      if (appState.inspector.open) renderInspectorUI();
    }
  } catch {
    // ignore batch lookup errors
  }
}

async function toggleTrackLovedByUri(uri) {
  if (!uri || !uri.startsWith("spotify:track:")) return;
  const wasLoved = appState.lovedTracks.has(uri);
  const optimistic = !wasLoved;
  if (optimistic) appState.lovedTracks.add(uri);
  else appState.lovedTracks.delete(uri);

  if (appState.playerState?.uri === uri) {
    appState.playerUI.isLoved = optimistic;
    renderPlayerUI({ forceFull: Boolean(playerDialog?.open) });
  }
  renderViewPreservingScroll();
  if (appState.inspector.open) renderInspectorUI();

  try {
    const next = Boolean(await spotify.toggleTrackLoved(uri, wasLoved));
    if (next) appState.lovedTracks.add(uri);
    else appState.lovedTracks.delete(uri);
    if (appState.playerState?.uri === uri) {
      appState.playerUI.isLoved = next;
      renderPlayerUI({ forceFull: Boolean(playerDialog?.open) });
    }
    appState.loved.data = null;
    if (currentEntry().route === "loved" && appState.loved.source === "liked") {
      loadLoved(true);
    } else {
      renderViewPreservingScroll();
    }
    if (appState.inspector.open) renderInspectorUI();
    showToast(next ? "Saved to Loved" : "Removed from Loved");
  } catch {
    if (wasLoved) appState.lovedTracks.add(uri);
    else appState.lovedTracks.delete(uri);
    if (appState.playerState?.uri === uri) {
      appState.playerUI.isLoved = wasLoved;
      renderPlayerUI({ forceFull: Boolean(playerDialog?.open) });
    }
    renderViewPreservingScroll();
    if (appState.inspector.open) renderInspectorUI();
    showToast("Could not update Loved status", { isError: true });
  }
}

async function hydrateSavedItem(uri) {
  if (!uri || typeof spotify.isItemSaved !== "function") return;
  const kind = uriType(uri);
  if (kind === "track" || kind === "browse") return;
  try {
    const saved = Boolean(await spotify.isItemSaved(uri));
    const prev = appState.savedItems.get(uri);
    appState.savedItems.set(uri, saved);
    if (prev !== saved) {
      if (currentEntry().route === "detail" && appState.detail.uri === uri) {
        renderViewPreservingScroll();
      }
      if (appState.inspector.open && appState.inspector.uri === uri) {
        renderInspectorUI();
      }
      if (playerDialog?.open) {
        const playerCtx = appState.playerUI.contextUri || appState.playerUI.tracklistContextUri;
        if (playerCtx === uri) renderPlayerDialogFull();
      }
    }
  } catch {
    // ignore
  }
}

async function toggleItemSavedByUri(uri, kindHint = "") {
  if (!uri || typeof spotify.toggleItemSaved !== "function") return;
  const kind = kindHint || uriType(uri);
  if (kind === "track") {
    await toggleTrackLovedByUri(uri);
    return;
  }
  const wasSaved = Boolean(appState.savedItems.get(uri));
  const optimistic = !wasSaved;
  appState.savedItems.set(uri, optimistic);
  renderViewPreservingScroll();
  if (appState.inspector.open) renderInspectorUI();
  if (playerDialog?.open) renderPlayerDialogFull();

  try {
    const next = Boolean(await spotify.toggleItemSaved(uri, wasSaved));
    appState.savedItems.set(uri, next);
    renderViewPreservingScroll();
    if (appState.inspector.open) renderInspectorUI();
    if (playerDialog?.open) renderPlayerDialogFull();
    if (kind === "artist") {
      showToast(next ? "Following" : "Removed");
    } else {
      showToast(next ? "Saved to Library" : "Removed");
    }
  } catch {
    appState.savedItems.set(uri, wasSaved);
    renderViewPreservingScroll();
    if (appState.inspector.open) renderInspectorUI();
    showToast("Could not update Library", { isError: true });
  }
}

function renderPlaylistPicker() {
  if (!playlistDialog) return;
  playlistDialog.innerHTML = renderPlaylistPickerDialog(appState.playlistPicker);
}

async function openPlaylistPicker({ trackUri, trackTitle = "", trackArtist = "" }) {
  if (!trackUri || !playlistDialog) return;
  const seq = ++playlistPickerSeq;
  appState.playlistPicker = {
    trackUri,
    trackTitle,
    trackArtist,
    playlists: appState.playlistPicker.playlists || [],
    loading: true,
    error: null,
    busy: false,
  };
  renderPlaylistPicker();
  if (!playlistDialog.open) playlistDialog.showModal();

  try {
    const playlists = await spotify.getUserWritablePlaylists();
    if (seq !== playlistPickerSeq) return;
    appState.playlistPicker = {
      ...appState.playlistPicker,
      playlists: Array.isArray(playlists) ? playlists : [],
      loading: false,
      error: null,
    };
  } catch (err) {
    if (seq !== playlistPickerSeq) return;
    appState.playlistPicker = {
      ...appState.playlistPicker,
      loading: false,
      error: err?.message || "Could not load your playlists.",
    };
  }
  renderPlaylistPicker();
}

function closePlaylistPicker() {
  if (!playlistDialog || !playlistDialog.open) return;
  playlistDialog.close();
}

async function pickPlaylistForTrack(playlistUri) {
  const trackUri = appState.playlistPicker.trackUri;
  if (!playlistUri || !trackUri || appState.playlistPicker.busy) return;
  const targetPl = appState.playlistPicker.playlists.find((p) => p.uri === playlistUri);
  appState.playlistPicker.busy = true;
  renderPlaylistPicker();
  try {
    const ok = await spotify.addTrackToPlaylist(playlistUri, trackUri);
    if (!ok) throw new Error("Add failed");
    closePlaylistPicker();
    showToast(targetPl?.title ? `Added to ${targetPl.title}` : "Added to playlist");
    if (currentEntry().route === "detail" && appState.detail.uri === playlistUri) {
      loadDetail(playlistUri, true);
    }
    if (appState.inspector.open && appState.inspector.uri === playlistUri) {
      if (typeof spotify.invalidateDetailCache === "function") {
        spotify.invalidateDetailCache(playlistUri);
      }
      openInspector(playlistUri, appState.inspector.preview);
    }
  } catch {
    appState.playlistPicker.busy = false;
    renderPlaylistPicker();
    showToast("Could not add to playlist", { isError: true });
  }
}

async function submitCreatePlaylist() {
  if (!playlistDialog || appState.playlistPicker.busy) return;
  const input = playlistDialog.querySelector("[data-playlist-new-name]");
  const name = (input?.value || "").trim();
  if (!name) {
    input?.focus();
    return;
  }
  appState.playlistPicker.busy = true;
  renderPlaylistPicker();
  try {
    const created = await spotify.createPlaylistWithTrack(name, appState.playlistPicker.trackUri);
    if (!created) throw new Error("Create failed");
    closePlaylistPicker();
    showToast(`Created "${created.title || name}"`);
  } catch {
    appState.playlistPicker.busy = false;
    renderPlaylistPicker();
    showToast("Could not create playlist", { isError: true });
  }
}

function spotifyUriToUrl(uri) {
  if (!uri || typeof uri !== "string") return "";
  if (uri.startsWith("http://") || uri.startsWith("https://")) return uri;
  const parts = uri.split(":");
  if (parts[0] !== "spotify") return uri;
  if (parts.length >= 5 && parts[1] === "user" && parts[3] === "playlist") {
    return `https://open.spotify.com/playlist/${parts[4]}`;
  }
  if (parts.length >= 3) {
    return `https://open.spotify.com/${parts[1]}/${parts[2]}`;
  }
  return uri;
}

async function copyTextToClipboard(text) {
  if (!text) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function renderContextMenuUI() {
  if (!contextMenuHostEl) return;
  if (!appState.contextMenu.open) {
    contextMenuHostEl.innerHTML = "";
    return;
  }
  contextMenuHostEl.innerHTML = renderContextMenu(appState.contextMenu);
  const menuEl = contextMenuHostEl.querySelector(".td-context-menu");
  if (!menuEl) return;
  const rect = menuEl.getBoundingClientRect();
  const margin = 8;
  let x = appState.contextMenu.x;
  let y = appState.contextMenu.y;
  if (x + rect.width > window.innerWidth - margin) {
    x = Math.max(margin, window.innerWidth - rect.width - margin);
  }
  if (y + rect.height > window.innerHeight - margin) {
    y = Math.max(margin, window.innerHeight - rect.height - margin);
  }
  menuEl.style.left = `${Math.round(x)}px`;
  menuEl.style.top = `${Math.round(y)}px`;
}

function closeContextMenu() {
  if (!appState.contextMenu.open) return;
  appState.contextMenu.open = false;
  renderContextMenuUI();
}

function openContextMenuFromEl(el, clientX, clientY) {
  const uri = el.getAttribute("data-ctx-uri") || "";
  if (!uri) return;
  const kind = el.getAttribute("data-ctx-kind") || uriType(uri);
  const title = el.getAttribute("data-ctx-title") || "";
  const subtitle = el.getAttribute("data-ctx-sub") || "";
  const image = el.getAttribute("data-ctx-image") || "";
  const artistUri = el.getAttribute("data-ctx-artist-uri") || "";
  const albumUri = el.getAttribute("data-ctx-album-uri") || "";

  const isTrack = kind === "track" || uri.startsWith("spotify:track:");
  appState.contextMenu = {
    open: true,
    uri,
    kind,
    title,
    subtitle,
    image,
    artistUri,
    albumUri,
    isLoved: isTrack ? appState.lovedTracks.has(uri) : false,
    isSaved: !isTrack ? Boolean(appState.savedItems.get(uri)) : false,
    isPinned: !isTrack ? isPinned(uri) : false,
    x: clientX,
    y: clientY,
  };
  renderContextMenuUI();

  if (isTrack && typeof spotify.isTrackLoved === "function") {
    spotify
      .isTrackLoved(uri)
      .then((loved) => {
        const next = Boolean(loved);
        if (next) appState.lovedTracks.add(uri);
        else appState.lovedTracks.delete(uri);
        if (appState.contextMenu.open && appState.contextMenu.uri === uri && appState.contextMenu.isLoved !== next) {
          appState.contextMenu.isLoved = next;
          renderContextMenuUI();
        }
      })
      .catch(() => {});
  } else if (!isTrack && typeof spotify.isItemSaved === "function") {
    spotify
      .isItemSaved(uri)
      .then((saved) => {
        const next = Boolean(saved);
        appState.savedItems.set(uri, next);
        if (appState.contextMenu.open && appState.contextMenu.uri === uri && appState.contextMenu.isSaved !== next) {
          appState.contextMenu.isSaved = next;
          renderContextMenuUI();
        }
      })
      .catch(() => {});
  }
}

function submitSaveEqPreset() {
  if (!eqDialog || typeof spotify.saveCustomEqPreset !== "function") return;
  const input = eqDialog.querySelector("[data-eq-preset-name]");
  const name = (input?.value || "").trim();
  if (!name) {
    input?.focus();
    return;
  }
  const saved = spotify.saveCustomEqPreset(name);
  if (saved) {
    renderEqualizerDialog();
    showToast(`Saved EQ preset "${saved.displayName}"`);
  } else {
    showToast("Could not save EQ preset", { isError: true });
  }
}

const ART_COLOR_VAR_NAMES = [
  "--td-bg",
  "--td-bg-elevated",
  "--td-surface",
  "--td-surface-hover",
  "--td-surface-active",
  "--td-text-muted",
  "--td-text-faint",
  "--td-border",
  "--td-border-strong",
  "--td-accent",
  "--td-accent-soft",
  "--td-accent-border",
  "--td-accent-ink",
  "--td-player-sidebar-bg",
  "--td-player-ambient-inner",
  "--td-player-ambient-mid",
  "--td-player-ambient-outer",
  "--td-art-glow",
];

function clearArtColorTokens() {
  appState.artAccentRgb = null;
  const targets = [document.documentElement, rootEl].filter(Boolean);
  for (const el of targets) {
    for (const name of ART_COLOR_VAR_NAMES) {
      el.style.removeProperty(name);
    }
    delete el.dataset.artColor;
  }
  syncPipTheme();
}

function applyArtColorTokens() {
  const mode = appState.artColorMode;
  const tokens = buildArtThemeTokens(appState.artColorPalette, {
    theme: appState.theme,
    mode,
  });
  if (!tokens) {
    clearArtColorTokens();
  } else {
    appState.artAccentRgb = tokens.accentRgb;
    const targets = [document.documentElement, rootEl].filter(Boolean);
    for (const el of targets) {
      for (const [name, val] of Object.entries(tokens.vars)) {
        el.style.setProperty(name, val);
      }
      el.dataset.artColor = mode;
    }
    syncPipTheme();
  }
  if (eqDialog?.open && appState.equalizer) {
    const canvas = eqDialog.querySelector("#td-eq-canvas");
    if (canvas) drawEqualizerCurve(canvas, appState.equalizer.filters, appState.equalizer.enabled);
  }
}

function syncArtColorMenuUI() {
  const mode = appState.artColorMode;
  const btns = rootEl?.querySelectorAll("[data-art-color-mode]");
  if (!btns) return;
  for (const btn of btns) {
    const active = btn.getAttribute("data-art-color-mode") === mode;
    btn.setAttribute("aria-pressed", String(active));
  }
}

async function syncArtColorsForImage(imageUrl) {
  const nextUrl = typeof imageUrl === "string" ? imageUrl.trim() : "";
  if (appState.artColorMode === "off") {
    appState.artColorImage = nextUrl;
    clearArtColorTokens();
    return;
  }
  if (!nextUrl) {
    appState.artColorImage = "";
    appState.artColorPalette = null;
    clearArtColorTokens();
    return;
  }
  if (nextUrl === appState.artColorImage && appState.artColorPalette !== null) {
    applyArtColorTokens();
    return;
  }
  appState.artColorImage = nextUrl;
  const seq = ++artColorSeq;
  try {
    const palette = await extractArtworkPalette(nextUrl);
    if (seq !== artColorSeq) return;
    appState.artColorPalette = palette;
    applyArtColorTokens();
  } catch {
    if (seq !== artColorSeq) return;
    appState.artColorPalette = null;
    clearArtColorTokens();
  }
}

function setArtColorMode(mode) {
  const next = VALID_ART_COLOR_MODES.has(mode) ? mode : "subtle";
  appState.artColorMode = next;
  try {
    localStorage.setItem(ART_COLOR_KEY, next);
  } catch {
    // ignore storage errors
  }
  syncArtColorMenuUI();
  if (next === "off") {
    clearArtColorTokens();
  } else {
    syncArtColorsForImage(appState.playerState?.image || "");
  }
}

function applyTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  appState.theme = next;
  document.documentElement.dataset.toddifyTheme = next;
  if (rootEl) rootEl.dataset.theme = next;
  rootEl?.querySelectorAll("[data-theme-mode]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.getAttribute("data-theme-mode") === next));
  });
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // ignore storage errors
  }
  applyArtColorTokens();
  syncPipTheme();
}

function setStockMode(enabled) {
  appState.stockMode = Boolean(enabled);
  document.body.classList.toggle("toddify-stock", appState.stockMode);
  document.body.classList.toggle("toddify-active", !appState.stockMode);
}

function setViewMode(mode) {
  const next = mode === "list" ? "list" : "cards";
  if (appState.viewMode === next) return;
  appState.viewMode = next;
  try {
    localStorage.setItem(VIEW_MODE_KEY, next);
  } catch {
    // ignore storage errors
  }
  const prevScroll = mainEl ? mainEl.scrollTop : 0;
  renderView();
  if (mainEl) mainEl.scrollTop = prevScroll;
}

function getSearchPlaceholder() {
  const entry = currentEntry();
  if (entry.route === "home") return "Search Home or Spotify...";
  if (entry.route === "recents") return "Search Recents or Spotify...";
  if (entry.route === "loved") return "Search Loved or Spotify...";
  if (entry.route === "browse-hub") {
    const label =
      appState.browseHub.tab === "playlists"
        ? "Playlists"
        : appState.browseHub.tab === "radio"
          ? "Radio"
          : "Genres";
    return `Search ${label} or Spotify...`;
  }
  if (entry.route === "browse") {
    const label = appState.browse.page?.title || entry.title || "this genre";
    return `Search in ${label}...`;
  }
  if (entry.route === "detail") {
    const label = appState.detail.data?.title || "this view";
    return `Search in ${label}...`;
  }
  return "Search...";
}

function syncSearchInputUI() {
  if (!searchInputEl) return;
  const desiredVal = appState.scopeQuery;
  if (searchInputEl.value !== desiredVal) {
    searchInputEl.value = desiredVal;
  }
  searchInputEl.placeholder = getSearchPlaceholder();
  if (searchClearEl) {
    searchClearEl.hidden = !desiredVal;
  }
}

async function fetchDetailItem(uri) {
  if (typeof spotify.getInspectorItem === "function") {
    return spotify.getInspectorItem(uri);
  }
  const kind = uriType(uri);
  if (kind === "album") return spotify.getAlbum(uri);
  if (kind === "artist") return spotify.getArtist(uri);
  return spotify.getPlaylist(uri);
}

function navigate(entry, { replace = false, preserveQuery = false } = {}) {
  const cur = currentEntry();
  if (!replace && cur.route === entry.route && cur.uri === entry.uri) {
    renderView();
    return;
  }
  if (!preserveQuery) {
    appState.scopeQuery = "";
    appState.search = { loading: false, error: null, results: null, queryKey: "" };
    appState.browse.scopedResults = null;
    appState.browse.scopedLoading = false;
  }
  if (replace) {
    appState.history[appState.historyIndex] = entry;
  } else {
    appState.history = appState.history.slice(0, appState.historyIndex + 1);
    appState.history.push(entry);
    appState.historyIndex = appState.history.length - 1;
  }
  updateTopbarNav();
  syncSearchInputUI();
  loadForCurrentRoute();
  renderView();
  if (mainEl) mainEl.scrollTop = 0;
}

function goBack() {
  if (appState.historyIndex > 0) {
    appState.historyIndex--;
    appState.scopeQuery = "";
    appState.browse.scopedResults = null;
    appState.browse.scopedLoading = false;
    updateTopbarNav();
    syncSearchInputUI();
    loadForCurrentRoute();
    renderView();
  }
}

function goForward() {
  if (appState.historyIndex < appState.history.length - 1) {
    appState.historyIndex++;
    appState.scopeQuery = "";
    appState.browse.scopedResults = null;
    appState.browse.scopedLoading = false;
    updateTopbarNav();
    syncSearchInputUI();
    loadForCurrentRoute();
    renderView();
  }
}

// ---------- Inspector Sidebar ----------

function syncSelectedCards() {
  if (!mainEl) return;
  const activeUri = appState.inspector.open ? appState.inspector.uri : null;
  for (const el of mainEl.querySelectorAll("[data-inspect-uri]")) {
    const uri = el.getAttribute("data-inspect-uri");
    const isCardOrRow =
      el.classList.contains("td-card") ||
      el.classList.contains("td-row") ||
      el.classList.contains("td-pinned-card");
    if (isCardOrRow) {
      el.classList.toggle("is-selected", Boolean(activeUri && uri === activeUri));
    }
  }
}

function scrollActiveInspectorTrackIntoView(behavior = "smooth", block = "nearest") {
  if (!inspectorEl || !appState.inspector.open) return;
  const activeRow = inspectorEl.querySelector(".td-inspector-track.is-playing");
  if (activeRow && typeof activeRow.scrollIntoView === "function") {
    activeRow.scrollIntoView({ block, behavior });
  }
}

function animateInspectorFlip(elements, mutateDom) {
  const reducedMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const targets = elements.filter(Boolean);
  if (reducedMotion || !targets.length) {
    mutateDom();
    return;
  }

  for (const el of targets) {
    el.style.transition = "";
    el.style.transform = "";
    el.style.transformOrigin = "";
  }

  const firstRects = targets.map((el) => el.getBoundingClientRect());
  mutateDom();
  const lastRects = targets.map((el) => el.getBoundingClientRect());

  const animated = [];
  for (let i = 0; i < targets.length; i++) {
    const el = targets[i];
    const first = firstRects[i];
    const last = lastRects[i];
    if (!first.width || !first.height || !last.width || !last.height) continue;
    const dx = first.left - last.left;
    const dy = first.top - last.top;
    const sx = first.width / last.width;
    const sy = first.height / last.height;
    if (
      Math.abs(dx) < 0.5 &&
      Math.abs(dy) < 0.5 &&
      Math.abs(sx - 1) < 0.01 &&
      Math.abs(sy - 1) < 0.01
    ) {
      continue;
    }
    el.style.transformOrigin = "top left";
    el.style.transition = "none";
    el.style.transform = `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`;
    animated.push(el);
  }

  if (!animated.length) return;
  void animated[0].getBoundingClientRect();

  for (const el of animated) {
    const cleanup = () => {
      el.style.transition = "";
      el.style.transform = "";
      el.style.transformOrigin = "";
    };
    el.style.transition = "transform 340ms cubic-bezier(0.22, 1, 0.36, 1)";
    el.style.transform = "none";
    el.addEventListener("transitionend", cleanup, { once: true });
    setTimeout(cleanup, 420);
  }
}

function setInspectorExpanded(nextExpanded) {
  const expanded = Boolean(nextExpanded);
  if (!appState.inspector.open || !inspectorEl) {
    appState.inspector.expanded = false;
    rootEl?.classList.remove("has-expanded-inspector");
    return;
  }
  if (appState.inspector.expanded === expanded) return;

  const flipTargets = [
    inspectorEl,
    inspectorEl.querySelector(".td-inspector-context-bar"),
    inspectorEl.querySelector(".td-inspector-now-art-wrap") ||
      inspectorEl.querySelector(".td-inspector-art-box"),
    inspectorEl.querySelector(".td-inspector-scroll"),
  ];

  animateInspectorFlip(flipTargets, () => {
    appState.inspector.expanded = expanded;
    inspectorEl.classList.toggle("is-expanded", expanded);
    rootEl?.classList.toggle("has-expanded-inspector", expanded);
    const toggleBtn = inspectorEl.querySelector("[data-inspector-toggle-expand]");
    if (toggleBtn) {
      const label = expanded ? "Return to Sidebar" : "Expand to Full Screen";
      toggleBtn.innerHTML = expanded ? icons.sidebar(15) : icons.expand(15);
      toggleBtn.title = label;
      toggleBtn.setAttribute("aria-label", label);
      toggleBtn.setAttribute("aria-pressed", String(expanded));
    }
    const controlsEl = inspectorEl.querySelector(".td-inspector-expanded-controls");
    if (controlsEl) controlsEl.setAttribute("aria-hidden", String(!expanded));
  });

  // Sync full-screen track art if a different track is playing while expanded
  renderInspectorUI({ scrollBehavior: expanded ? "instant" : null });
  if (expanded && appState.playerState?.uri) {
    syncPlayerLovedState(appState.playerState.uri);
  }
}

function syncRangeFill(inputEl) {
  if (!inputEl) return;
  const min = Number(inputEl.min) || 0;
  const max = Number(inputEl.max) || 100;
  const val = Number(inputEl.value) || 0;
  const ratio = max > min ? Math.min(1, Math.max(0, (val - min) / (max - min))) : 0;
  inputEl.style.setProperty("--td-range-pct", `${(ratio * 100).toFixed(2)}%`);

  const wrap = inputEl.closest(".td-curved-slider");
  if (!wrap) return;
  const svg = wrap.querySelector(".td-curved-svg");
  if (!svg) return;
  const w = wrap.clientWidth || 260;
  const g = buildCurvedSliderGeometry(ratio, w, 26);
  svg.setAttribute("viewBox", `0 0 ${g.w} ${g.h}`);
  const track = svg.querySelector(".td-curved-track");
  const fill = svg.querySelector(".td-curved-fill");
  const clipRect = svg.querySelector(".td-curved-clip-rect");
  const dot = svg.querySelector(".td-curved-dot");
  if (track) track.setAttribute("d", g.d);
  if (fill) fill.setAttribute("d", g.d);
  if (clipRect) clipRect.setAttribute("width", String(g.cx));
  if (dot) dot.setAttribute("cx", String(g.cx));
}

function syncAllCurvedSliders(container) {
  if (!container) return;
  for (const input of container.querySelectorAll(".td-curved-slider .td-range")) {
    syncRangeFill(input);
  }
}

function updateInspectorExpandedControlsInPlace() {
  if (!inspectorEl || !appState.inspector.open) return false;
  const st = appState.playerState;
  const controls = inspectorEl.querySelector(".td-inspector-expanded-controls");
  if (!controls) return false;

  const elapsedEl = controls.querySelector("[data-player-elapsed]");
  if (elapsedEl) elapsedEl.textContent = formatDuration(st?.position || 0);
  const durEl = controls.querySelector("[data-player-duration]");
  if (durEl) durEl.textContent = formatDuration(st?.duration || 0);

  const seekEl = controls.querySelector('[data-action="player-seek"]');
  if (seekEl && document.activeElement !== seekEl) {
    seekEl.max = String(st?.duration || 1000);
    seekEl.value = String(Math.round(st?.position || 0));
    syncRangeFill(seekEl);
  }

  const volEl = controls.querySelector('[data-action="player-volume"]');
  if (volEl && document.activeElement !== volEl) {
    volEl.value = String(Math.round((st?.volume ?? 1) * 100));
    syncRangeFill(volEl);
  }

  const playBtn = controls.querySelector('.td-player-transport [data-action="toggle-play"]');
  if (playBtn) {
    const wantPaused = Boolean(st?.isPaused);
    const label = wantPaused ? "Play" : "Pause";
    if (playBtn.getAttribute("aria-label") !== label) {
      playBtn.setAttribute("aria-label", label);
      playBtn.title = label;
      playBtn.innerHTML = wantPaused ? icons.play(18) : icons.pause(18);
    }
  }

  const heartBtn = controls.querySelector('[data-action="toggle-player-love"]');
  if (heartBtn) {
    const playingUri = st?.uri || "";
    const loved = Boolean(
      appState.playerUI.isLoved || (playingUri && appState.lovedTracks.has(playingUri))
    );
    heartBtn.classList.toggle("is-loved", loved);
    heartBtn.setAttribute("aria-pressed", String(loved));
    heartBtn.disabled = !playingUri || Boolean(appState.playerUI.lovedBusy);
    const hLabel = loved ? "Remove from Loved" : "Save to Loved";
    heartBtn.setAttribute("aria-label", hLabel);
    heartBtn.title = `${hLabel} (L)`;
    const nextHeartIcon = loved ? icons.heartFilled(15) : icons.heart(15);
    if (heartBtn.innerHTML !== nextHeartIcon) heartBtn.innerHTML = nextHeartIcon;
  }

  const shufBtn = controls.querySelector('[data-action="toggle-shuffle"]');
  if (shufBtn) shufBtn.classList.toggle("is-active", Boolean(st?.isShuffled));
  const repBtn = controls.querySelector('[data-action="cycle-repeat"]');
  if (repBtn) {
    const rep = st?.repeat || 0;
    repBtn.classList.toggle("is-active", rep > 0);
    const nextIcon = rep === 2 ? icons.repeatOne(15) : icons.repeat(15);
    if (repBtn.innerHTML !== nextIcon) repBtn.innerHTML = nextIcon;
  }
  return true;
}

function renderInspectorUI({ scrollBehavior = null } = {}) {
  if (!inspectorEl || !workspaceEl) return;
  const open = appState.inspector.open && Boolean(appState.inspector.uri);
  const expanded = open && Boolean(appState.inspector.expanded);
  const prevScrollEl = inspectorEl.querySelector(".td-inspector-scroll");
  const prevScrollTop = prevScrollEl ? prevScrollEl.scrollTop : null;

  workspaceEl.classList.toggle("has-inspector", open);
  inspectorEl.classList.toggle("is-open", open);
  inspectorEl.classList.toggle("is-expanded", expanded);
  rootEl?.classList.toggle("has-expanded-inspector", expanded);
  inspectorEl.hidden = !open;
  if (!open) {
    inspectorEl.innerHTML = "";
    delete inspectorEl.dataset.uri;
    rootEl?.classList.remove("has-sidebar-player");
    syncSelectedCards();
  requestAnimationFrame(() => syncAllCurvedSliders(inspectorEl));
    return;
  }

  const params = {
    ...appState.inspector,
    expanded,
    inspectorWidth: appState.inspectorWidth,
    playerState: appState.playerState,
    lovedTrackSet: appState.lovedTracks,
    playerLoved: appState.playerUI.isLoved,
    playerLovedBusy: appState.playerUI.lovedBusy,
    isPipOpen: appState.playerUI.isPipOpen,
    isSaved: Boolean(appState.savedItems.get(appState.inspector.uri)),
    isPinned: isPinned(appState.inspector.uri),
    pinnedUris: getPinnedUriSet(),
  };

  const existingTop = inspectorEl.querySelector(".td-inspector-top");
  const canUpdateInPlace =
    Boolean(existingTop) && inspectorEl.dataset.uri === appState.inspector.uri;

  if (!canUpdateInPlace) {
    inspectorEl.innerHTML = renderInspector(params);
    inspectorEl.dataset.uri = appState.inspector.uri;
    const mountedTop = inspectorEl.querySelector(".td-inspector-top");
    rootEl?.classList.toggle(
      "has-sidebar-player",
      Boolean(expanded || mountedTop?.classList.contains("has-now-playing"))
    );
  } else {
    const parts = buildInspectorParts(params);
    if (parts) {
      rootEl?.classList.toggle("has-sidebar-player", Boolean(expanded || parts.hasNowPlaying));
      const kindEl = inspectorEl.querySelector(".td-inspector-kind");
      if (kindEl && kindEl.textContent !== parts.kind) kindEl.textContent = parts.kind;

      const pipBtn = inspectorEl.querySelector('.td-inspector-head-actions [data-action="toggle-pip"]');
      if (pipBtn) {
        pipBtn.classList.toggle("is-active", Boolean(parts.isPipOpen));
        pipBtn.setAttribute("aria-pressed", String(Boolean(parts.isPipOpen)));
      }

      const toggleBtn = inspectorEl.querySelector("[data-inspector-toggle-expand]");
      if (toggleBtn) {
        const label = expanded ? "Return to Sidebar" : "Expand to Full Screen";
        toggleBtn.innerHTML = expanded ? icons.sidebar(15) : icons.expand(15);
        toggleBtn.title = label;
        toggleBtn.setAttribute("aria-label", label);
        toggleBtn.setAttribute("aria-pressed", String(expanded));
      }

      const artBoxEl = existingTop.querySelector(".td-inspector-art-box");
      const infoEl = existingTop.querySelector(".td-inspector-info");
      const actionsEl = existingTop.querySelector(".td-inspector-actions");
      const nowWrapEl = existingTop.querySelector(".td-inspector-now-playing");
      const nowInnerEl = existingTop.querySelector(".td-inspector-now-playing-inner");
      const controlsEl = existingTop.querySelector(".td-inspector-expanded-controls");
      const scrollEl = inspectorEl.querySelector(".td-inspector-scroll");

      if (artBoxEl) {
        artBoxEl.classList.toggle("is-round", parts.isArtist);
        if (artBoxEl.getAttribute("data-art-src") !== parts.image) {
          artBoxEl.setAttribute("data-art-src", parts.image);
          artBoxEl.innerHTML = parts.artHtml;
        }
      }
      if (infoEl) infoEl.innerHTML = parts.infoHtml;
      if (actionsEl) actionsEl.innerHTML = parts.actionsHtml;
      if (controlsEl) {
        controlsEl.setAttribute("aria-hidden", String(!(expanded || parts.hasNowPlaying)));
        if (!updateInspectorExpandedControlsInPlace()) {
          controlsEl.innerHTML = parts.expandedControlsHtml;
        }
      }

      const wasNowPlaying = existingTop.classList.contains("has-now-playing");
      const prevNowTrackUri = nowInnerEl?.getAttribute("data-now-track-uri") || "";
      const prevNowArtSrc = nowInnerEl?.getAttribute("data-now-art-src") || "";

      const applyNowPlayingState = () => {
        existingTop.classList.toggle("has-now-playing", parts.hasNowPlaying);
        if (nowWrapEl) nowWrapEl.setAttribute("aria-hidden", String(!parts.hasNowPlaying));
        if (nowInnerEl) {
          if (parts.hasNowPlaying) {
            const heartBtn = nowInnerEl.querySelector(".td-heart-btn");
            const heartChanged =
              Boolean(heartBtn) &&
              heartBtn.getAttribute("aria-pressed") !== String(Boolean(appState.playerUI.isLoved));
            if (
              prevNowTrackUri !== parts.nowTrackUri ||
              prevNowArtSrc !== parts.nowTrackImage ||
              !wasNowPlaying ||
              heartChanged
            ) {
              nowInnerEl.setAttribute("data-now-track-uri", parts.nowTrackUri);
              nowInnerEl.setAttribute("data-now-art-src", parts.nowTrackImage);
              nowInnerEl.innerHTML = parts.nowPlayingInnerHtml;
              if (wasNowPlaying && prevNowArtSrc !== parts.nowTrackImage) {
                const artImg = nowInnerEl.querySelector(".td-inspector-now-art");
                if (artImg) artImg.classList.add("is-entering");
              }
            }
          } else {
            nowInnerEl.setAttribute("data-now-track-uri", "");
            nowInnerEl.setAttribute("data-now-art-src", "");
            nowInnerEl.innerHTML = "";
          }
        }
      };

      if (wasNowPlaying !== parts.hasNowPlaying) {
        animateInspectorFlip([artBoxEl, infoEl], applyNowPlayingState);
      } else {
        applyNowPlayingState();
      }

      if (scrollEl) scrollEl.innerHTML = parts.bodyHtml;
    }
  }

  syncSelectedCards();
  requestAnimationFrame(() => syncAllCurvedSliders(inspectorEl));

  if (scrollBehavior) {
    requestAnimationFrame(() =>
      scrollActiveInspectorTrackIntoView(scrollBehavior, scrollBehavior === "instant" ? "center" : "nearest")
    );
  } else if (prevScrollTop !== null) {
    const nextScrollEl = inspectorEl.querySelector(".td-inspector-scroll");
    if (nextScrollEl) nextScrollEl.scrollTop = prevScrollTop;
  }
}

async function openInspector(uri, preview = null) {
  if (!uri) return;
  const kind = uriType(uri);
  if (kind === "track") {
    spotify.playTrackList([uri], 0).catch(() => {});
    return;
  }
  if (kind === "browse") {
    navigate({
      route: "browse",
      uri,
      title: preview?.title || "Browse",
      trail: [{ uri, title: preview?.title || "Browse" }],
    });
    return;
  }

  const seq = ++inspectorSeq;
  const existingData =
    appState.inspector.uri === uri && appState.inspector.data
      ? appState.inspector.data
      : appState.detail.uri === uri && appState.detail.data
        ? appState.detail.data
        : null;

  appState.inspector = {
    open: true,
    expanded: Boolean(appState.inspector.expanded),
    autoHiddenByResize: false,
    uri,
    loading: !existingData,
    error: null,
    preview: preview || (existingData ? null : { title: "", subtitle: "", image: "", kind }),
    data: existingData,
  };
  renderInspectorUI({ scrollBehavior: existingData ? "instant" : null });
  renderPlayerUI();
  hydrateSavedItem(uri);

  if (existingData) {
    hydrateLovedTracks(existingData.tracks || existingData.topTracks);
    return;
  }

  try {
    const data = await fetchDetailItem(uri);
    if (seq !== inspectorSeq || !appState.inspector.open || appState.inspector.uri !== uri) return;
    appState.inspector = {
      ...appState.inspector,
      loading: false,
      error: null,
      data,
    };
    hydrateLovedTracks(data?.tracks || data?.topTracks);
  } catch (err) {
    if (seq !== inspectorSeq || !appState.inspector.open || appState.inspector.uri !== uri) return;
    appState.inspector = {
      ...appState.inspector,
      loading: false,
      error: err?.message || "Could not load details.",
      data: null,
    };
  }
  renderInspectorUI({ scrollBehavior: "instant" });
  renderPlayerUI();
}

function getPlayingSidebarTarget(st = appState.playerState) {
  if (!st) return null;
  const ctxUri = st.contextUri || "";
  const ctxKind = uriType(ctxUri);
  if (ctxUri && (ctxKind === "playlist" || ctxKind === "album" || ctxKind === "artist" || ctxKind === "radio")) {
    return {
      uri: ctxUri,
      preview: {
        title: st.contextName || (ctxUri.includes(":collection") ? "Liked Songs" : ""),
        subtitle: ctxKind === "album" ? st.artistText || "" : "",
        image: st.contextImage || st.image || "",
        kind: ctxKind,
      },
    };
  }
  if (st.albumUri) {
    return {
      uri: st.albumUri,
      preview: {
        title: st.albumName || "",
        subtitle: st.artistText || "",
        image: st.image || "",
        kind: "album",
      },
    };
  }
  if (st.artistUri) {
    return {
      uri: st.artistUri,
      preview: {
        title: st.artistText || "",
        subtitle: "",
        image: st.image || "",
        kind: "artist",
      },
    };
  }
  return null;
}

function isSidebarShowingPlayingContext() {
  if (!appState.inspector.open || !appState.inspector.uri) return false;
  const target = getPlayingSidebarTarget();
  if (!target) return false;
  if (appState.inspector.uri === target.uri) return true;
  if (target.uri.includes(":collection") && appState.inspector.uri.includes(":collection")) return true;
  return false;
}

function syncPlayingSidebarButtons() {
  if (!mainEl) return;
  const btns = mainEl.querySelectorAll('[data-action="toggle-playing-sidebar"]');
  if (!btns.length) return;
  const st = appState.playerState;
  const hasSource = Boolean(getPlayingSidebarTarget(st));
  const isActive = isSidebarShowingPlayingContext();
  const title = isActive
    ? "Hide Playing List Sidebar"
    : st?.contextName
      ? `Show in Sidebar — ${st.contextName}`
      : st?.albumName
        ? `Show in Sidebar — ${st.albumName}`
        : "Show Playing Track in Sidebar";
  for (const btn of btns) {
    btn.classList.toggle("is-active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
    btn.disabled = !hasSource;
    btn.title = title;
    btn.setAttribute("aria-label", title);
  }
}

function togglePlayingSidebar() {
  const target = getPlayingSidebarTarget();
  if (!target) return;
  if (isSidebarShowingPlayingContext()) {
    closeInspector();
    return;
  }
  openInspector(target.uri, target.preview);
}

function closeInspector() {
  if (!appState.inspector.open && !appState.inspector.autoHiddenByResize) return;
  inspectorSeq++;
  appState.inspector = {
    open: false,
    expanded: false,
    autoHiddenByResize: false,
    uri: null,
    loading: false,
    error: null,
    preview: null,
    data: null,
  };
  renderInspectorUI();
  renderPlayerUI();
}

function readPreviewFromEl(el) {
  if (!el) return null;
  const title = el.getAttribute("data-preview-title") || "";
  const subtitle = el.getAttribute("data-preview-sub") || "";
  const image = el.getAttribute("data-preview-image") || "";
  const kind = el.getAttribute("data-preview-kind") || "";
  if (!title && !subtitle && !image && !kind) return null;
  return { title, subtitle, image, kind };
}

// ---------- Data Loaders ----------

async function loadHome(force = false) {
  if (!force && appState.home.data) return;
  appState.home.loading = true;
  appState.home.error = null;
  renderView();
  try {
    appState.home.data = await spotify.getHomeData();
  } catch (err) {
    appState.home.error = err?.message || "Failed to load Home feed.";
  } finally {
    appState.home.loading = false;
    renderView();
  }
}

async function loadRecents(force = false) {
  if (!force && appState.recents.items.length) return;
  appState.recents.loading = true;
  appState.recents.error = null;
  renderView();
  try {
    appState.recents.items = await spotify.getRecents();
  } catch (err) {
    appState.recents.error = err?.message || "Failed to load Recents.";
  } finally {
    appState.recents.loading = false;
    renderView();
  }
}

async function loadLoved(force = false) {
  if (!force && appState.loved.data) return;
  appState.loved.loading = true;
  appState.loved.error = null;
  renderView();
  try {
    appState.loved.data = await spotify.getLoved();
    for (const t of appState.loved.data?.tracks || []) {
      if (t?.uri) appState.lovedTracks.add(t.uri);
    }
    if (!appState.loved.data?.customLovedPlaylist && appState.loved.source === "custom") {
      appState.loved.source = "liked";
    }
    if (force && appState.loved.source === "custom" && appState.loved.data?.customLovedPlaylist?.uri) {
      loadCustomLovedPlaylist(true);
    }
  } catch (err) {
    appState.loved.error = err?.message || "Failed to load Loved songs.";
  } finally {
    appState.loved.loading = false;
    renderView();
  }
}

async function loadCustomLovedPlaylist(force = false) {
  const pl = appState.loved.data?.customLovedPlaylist;
  if (!pl?.uri) return;
  if (!force && appState.loved.customDetail?.uri === pl.uri) return;
  appState.loved.customLoading = true;
  appState.loved.customError = null;
  renderView();
  try {
    appState.loved.customDetail = await fetchDetailItem(pl.uri);
    hydrateLovedTracks(appState.loved.customDetail?.tracks);
  } catch (err) {
    appState.loved.customError = err?.message || "Failed to load Loved playlist.";
  } finally {
    appState.loved.customLoading = false;
    renderView();
  }
}

async function loadBrowseHub(force = false) {
  const tab = appState.browseHub.tab;
  if (tab === "playlists") {
    if (!force && appState.browseHub.playlists.length) return;
    appState.browseHub.playlistsLoading = true;
    appState.browseHub.playlistsError = null;
    renderView();
    try {
      appState.browseHub.playlists = await spotify.getBrowsePlaylists();
    } catch (err) {
      appState.browseHub.playlistsError = err?.message || "Failed to load playlists.";
    } finally {
      appState.browseHub.playlistsLoading = false;
      renderView();
    }
    return;
  }
  if (tab === "radio") {
    if (!force && appState.browseHub.radio.length) return;
    appState.browseHub.radioLoading = true;
    appState.browseHub.radioError = null;
    renderView();
    try {
      appState.browseHub.radio = await spotify.getBrowseRadio();
    } catch (err) {
      appState.browseHub.radioError = err?.message || "Failed to load radio stations.";
    } finally {
      appState.browseHub.radioLoading = false;
      renderView();
    }
    return;
  }
  await loadGenres(force);
}

async function loadGenres(force = false) {
  if (!force && appState.genres.items.length) return;
  appState.genres.loading = true;
  appState.genres.error = null;
  renderView();
  try {
    appState.genres.items = await spotify.getBrowseGenres();
  } catch (err) {
    appState.genres.error = err?.message || "Failed to load genres.";
  } finally {
    appState.genres.loading = false;
    renderView();
  }
}

async function loadBrowse(uri, force = false) {
  if (!force && appState.browse.uri === uri && appState.browse.page) {
    syncSearchInputUI();
    return;
  }
  appState.browse = {
    uri,
    loading: true,
    error: null,
    page: null,
    scopedResults: null,
    scopedLoading: false,
  };
  renderView();
  try {
    const page = await spotify.getBrowsePage(uri);
    if (currentEntry().uri === uri) {
      appState.browse = {
        uri,
        loading: false,
        error: null,
        page,
        scopedResults: null,
        scopedLoading: false,
      };
      const cur = currentEntry();
      if (page?.title && cur.trail?.length) {
        cur.title = page.title;
        cur.trail[cur.trail.length - 1].title = page.title;
      }
      syncSearchInputUI();
    }
  } catch (err) {
    if (currentEntry().uri === uri) {
      appState.browse = {
        uri,
        loading: false,
        error: err?.message || "Could not load genre.",
        page: null,
        scopedResults: null,
        scopedLoading: false,
      };
    }
  }
  renderView();
}

async function loadDetail(uri, force = false) {
  hydrateSavedItem(uri);
  if (!force && appState.detail.uri === uri && appState.detail.data) {
    hydrateLovedTracks(appState.detail.data?.tracks || appState.detail.data?.topTracks);
    syncSearchInputUI();
    return;
  }
  if (force && typeof spotify.invalidateDetailCache === "function") {
    spotify.invalidateDetailCache(uri);
  }
  // Instant handoff if already loaded in Inspector Sidebar
  if (!force && appState.inspector.uri === uri && appState.inspector.data) {
    appState.detail = { uri, loading: false, error: null, data: appState.inspector.data };
    hydrateLovedTracks(appState.detail.data?.tracks || appState.detail.data?.topTracks);
    syncSearchInputUI();
    renderView();
    return;
  }
  appState.detail = { uri, loading: true, error: null, data: null };
  renderView();
  try {
    const data = await fetchDetailItem(uri);
    if (currentEntry().uri === uri) {
      appState.detail = { uri, loading: false, error: null, data };
      hydrateLovedTracks(data?.tracks || data?.topTracks);
      syncSearchInputUI();
    }
  } catch (err) {
    if (currentEntry().uri === uri) {
      appState.detail = {
        uri,
        loading: false,
        error: err?.message || "Could not load item.",
        data: null,
      };
    }
  }
  renderView();
}

async function runInlineSearch(query) {
  const q = String(query || "").trim();
  const seq = ++searchSeq;
  if (!q) {
    appState.search = { loading: false, error: null, results: null, queryKey: "" };
    renderView();
    return;
  }
  const entry = currentEntry();
  let effectiveTerm = q;
  if (entry.route === "browse-hub" && appState.browseHub.tab === "radio" && !/\bradio\b/i.test(q)) {
    effectiveTerm = `${q} radio`;
  }
  appState.search = { ...appState.search, loading: true, error: null, queryKey: effectiveTerm };
  renderView();
  try {
    const results = await spotify.search(effectiveTerm);
    if (seq !== searchSeq) return;
    appState.search = { loading: false, error: null, results, queryKey: effectiveTerm };
    hydrateLovedTracks(results?.tracks);
  } catch (err) {
    if (seq !== searchSeq) return;
    appState.search = {
      loading: false,
      error: err?.message || "Search failed.",
      results: null,
      queryKey: effectiveTerm,
    };
  }
  renderView();
}

async function runScopedGenreSearch(query, genreTitle) {
  const seq = ++searchSeq;
  if (!query.trim()) {
    appState.browse.scopedResults = null;
    appState.browse.scopedLoading = false;
    renderView();
    return;
  }
  appState.browse.scopedLoading = true;
  renderView();
  try {
    const scopedTerm = genreTitle ? `${query.trim()} ${genreTitle}` : query.trim();
    const results = await spotify.search(scopedTerm);
    if (seq !== searchSeq) return;
    appState.browse.scopedResults = results;
    hydrateLovedTracks(results?.tracks);
  } catch {
    if (seq !== searchSeq) return;
    appState.browse.scopedResults = null;
  } finally {
    if (seq === searchSeq) {
      appState.browse.scopedLoading = false;
      renderView();
    }
  }
}

function handleSearchInput(val) {
  const entry = currentEntry();
  clearTimeout(searchDebounce);

  appState.scopeQuery = val;
  syncSearchInputUI();

  if (!val.trim()) {
    appState.search = { loading: false, error: null, results: null, queryKey: "" };
    appState.browse.scopedResults = null;
    appState.browse.scopedLoading = false;
    renderView();
    return;
  }

  renderView();

  if (entry.route === "browse") {
    const genreTitle = appState.browse.page?.title || entry.title || "";
    searchDebounce = setTimeout(() => runScopedGenreSearch(val, genreTitle), 280);
  } else {
    searchDebounce = setTimeout(() => runInlineSearch(val), 260);
  }
}

function compareSemver(a, b) {
  const pa = String(a || "0").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "0").split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

async function checkForGitHubUpdate() {
  if (typeof TODDIFY_VERSION !== "string" || typeof TODDIFY_GITHUB_REPO !== "string") return;
  try {
    const url = `https://raw.githubusercontent.com/${TODDIFY_GITHUB_REPO}/main/package.json?t=${Date.now()}`;
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return;
    const pkg = await res.json();
    const latest = typeof pkg?.version === "string" ? pkg.version.trim() : "";
    const btn = rootEl?.querySelector("#td-update-btn");
    if (!btn) return;
    if (latest && compareSemver(latest, TODDIFY_VERSION) > 0) {
      btn.hidden = false;
      btn.dataset.updateVersion = latest;
      btn.title = `Update Toddify from v${TODDIFY_VERSION} to v${latest}`;
      const label = btn.querySelector("span");
      if (label) label.textContent = `Update v${latest}`;
    } else {
      btn.hidden = true;
    }
  } catch {
    // Ignore offline / unpublished repo errors
  }
}

function triggerAppUpdate() {
  showToast("Opening Toddify installer to apply update...");
  const a = document.createElement("a");
  a.href = "toddify://update";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function reloadApp() {
  window.location.reload();
}

async function handleRefreshAction() {
  try {
    if (typeof TODDIFY_BUILD_ID === "string") {
      const res = await fetch(`/toddify-version.txt?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const latest = (await res.text()).trim();
        if (latest && latest !== TODDIFY_BUILD_ID) {
          reloadApp();
          return;
        }
      }
    }
  } catch {
    // Fall back to refreshing the current view
  }
  checkForGitHubUpdate();
  loadForCurrentRoute(true);
}

function loadForCurrentRoute(force = false) {
  const entry = currentEntry();
  if (entry.route === "home") loadHome(force);
  else if (entry.route === "recents") loadRecents(force);
  else if (entry.route === "loved") loadLoved(force);
  else if (entry.route === "browse-hub") loadBrowseHub(force);
  else if (entry.route === "browse" && entry.uri) loadBrowse(entry.uri, force);
  else if (entry.route === "detail" && entry.uri) loadDetail(entry.uri, force);
}

function updateTopbarNav() {
  if (!rootEl) return;
  const entry = currentEntry();
  const activeTab = entry.route === "browse" ? "browse-hub" : entry.route;
  for (const btn of rootEl.querySelectorAll("[data-nav]")) {
    const target = btn.getAttribute("data-nav");
    if (activeTab === target) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  }
  const backBtn = rootEl.querySelector('[data-action="back"]');
  const fwdBtn = rootEl.querySelector('[data-action="forward"]');
  if (backBtn) backBtn.disabled = appState.historyIndex <= 0;
  if (fwdBtn) fwdBtn.disabled = appState.historyIndex >= appState.history.length - 1;
}

function renderView() {
  if (!mainEl) return;
  const entry = currentEntry();
  const inspectedUri = appState.inspector.open ? appState.inspector.uri : null;
  const common = {
    viewMode: appState.viewMode,
    inspectedUri,
    playerState: appState.playerState,
    lovedTrackSet: appState.lovedTracks,
  };
  const q = appState.scopeQuery.trim();
  let viewHtml = "";
  let inlineScopeLabel = "All Spotify";
  let inlineFocusKind = null;

  if (entry.route === "home") {
    viewHtml = renderHomeView({
      ...appState.home,
      pinnedItems: appState.pinnedItems,
      filterQuery: appState.scopeQuery,
      ...common,
    });
  } else if (entry.route === "recents") {
    viewHtml = renderRecentsView({
      ...appState.recents,
      filterQuery: appState.scopeQuery,
      ...common,
    });
  } else if (entry.route === "loved") {
    viewHtml = renderLovedView({
      ...appState.loved,
      sortBy: appState.sort.loved.by,
      sortDir: appState.sort.loved.dir,
      filterQuery: appState.scopeQuery,
      ...common,
    });
  } else if (entry.route === "browse-hub") {
    viewHtml = renderBrowseHubView({
      tab: appState.browseHub.tab,
      genres: appState.genres.items,
      genresLoading: appState.genres.loading,
      genresError: appState.genres.error,
      playlists: appState.browseHub.playlists,
      playlistsLoading: appState.browseHub.playlistsLoading,
      playlistsError: appState.browseHub.playlistsError,
      radio: appState.browseHub.radio,
      radioLoading: appState.browseHub.radioLoading,
      radioError: appState.browseHub.radioError,
      filterQuery: appState.scopeQuery,
      ...common,
    });
    inlineFocusKind = appState.browseHub.tab;
    inlineScopeLabel =
      appState.browseHub.tab === "playlists"
        ? "Playlists"
        : appState.browseHub.tab === "radio"
          ? "Radio"
          : "All Spotify";
  } else if (entry.route === "browse") {
    viewHtml = renderBrowseView({
      loading: appState.browse.loading,
      error: appState.browse.error,
      page: appState.browse.page,
      trail: entry.trail || [{ uri: entry.uri, title: entry.title || "Genre" }],
      filterQuery: appState.scopeQuery,
      scopedResults: appState.browse.scopedResults,
      scopedLoading: appState.browse.scopedLoading,
      ...common,
    });
  } else if (entry.route === "detail") {
    viewHtml = renderDetailView({
      loading: appState.detail.loading,
      error: appState.detail.error,
      detail: appState.detail.data,
      filterQuery: appState.scopeQuery,
      isSaved: Boolean(appState.savedItems.get(appState.detail.uri)),
      isPinned: isPinned(appState.detail.uri),
      pinnedUris: getPinnedUriSet(),
      sortBy: appState.sort.detail.by,
      sortDir: appState.sort.detail.dir,
      ...common,
    });
  }

  // Show live Spotify search results right inside the current view whenever user types in the search field
  if (q && entry.route !== "browse") {
    viewHtml += renderInlineSearchResults({
      query: q,
      scopeLabel: inlineScopeLabel,
      loading: appState.search.loading,
      error: appState.search.error,
      results: appState.search.results,
      genres: appState.genres.items,
      focusKind: inlineFocusKind,
      ...common,
    });
  }

  mainEl.innerHTML = viewHtml;
}

function scrollActivePlayerTrackIntoView(behavior = "smooth") {
  if (!playerDialog || !playerDialog.open || !appState.playerUI.sidebarOpen) return;
  const activeRow = playerDialog.querySelector(".td-player-sidebar-track.is-playing");
  if (activeRow && typeof activeRow.scrollIntoView === "function") {
    activeRow.scrollIntoView({ block: "nearest", behavior });
  }
}

function updatePlayerProgressInPlace() {
  if (!playerDialog || !playerDialog.open) return false;
  const st = appState.playerState;

  const elapsedEl = playerDialog.querySelector("[data-player-elapsed]");
  if (elapsedEl) elapsedEl.textContent = formatDuration(st?.position || 0);
  const durEl = playerDialog.querySelector("[data-player-duration]");
  if (durEl) durEl.textContent = formatDuration(st?.duration || 0);

  const seekEl = playerDialog.querySelector('[data-action="player-seek"]');
  if (!seekEl) return false;

  const activeEl = document.activeElement;
  if (activeEl !== seekEl) {
    seekEl.max = String(st?.duration || 1000);
    seekEl.value = String(Math.round(st?.position || 0));
  }

  const playBtn = playerDialog.querySelector('.td-player-transport [data-action="toggle-play"]');
  if (playBtn) {
    const label = st?.isPaused ? "Play" : "Pause";
    if (playBtn.getAttribute("aria-label") !== label) {
      playBtn.setAttribute("aria-label", label);
      playBtn.innerHTML = st?.isPaused ? icons.play(22) : icons.pause(22);
    }
  }
  const shufBtn = playerDialog.querySelector('[data-action="toggle-shuffle"]');
  if (shufBtn) shufBtn.classList.toggle("is-active", Boolean(st?.isShuffled));
  const repBtn = playerDialog.querySelector('[data-action="cycle-repeat"]');
  if (repBtn) {
    const rep = st?.repeat || 0;
    repBtn.classList.toggle("is-active", rep > 0);
    repBtn.innerHTML = rep === 2 ? icons.repeatOne(16) : icons.repeat(16);
  }
  return true;
}

function renderPlayerDialogFull({ scrollBehavior = null } = {}) {
  if (!playerDialog) return;
  const prevScrollEl = playerDialog.querySelector(".td-player-sidebar-scroll");
  const prevScrollTop = prevScrollEl ? prevScrollEl.scrollTop : null;

  renderedPlayerTrackUri = appState.playerState?.uri || null;
  const ctxUri = appState.playerUI.contextUri || appState.playerUI.tracklistContextUri || "";
  playerDialog.innerHTML = renderPlayerDialogContent(appState.playerState, {
    ...appState.playerUI,
    isSaved: Boolean(ctxUri && appState.savedItems.get(ctxUri)),
    isPinned: isPinned(ctxUri),
  });

  if (scrollBehavior) {
    requestAnimationFrame(() => scrollActivePlayerTrackIntoView(scrollBehavior));
  } else if (prevScrollTop !== null) {
    const nextScrollEl = playerDialog.querySelector(".td-player-sidebar-scroll");
    if (nextScrollEl) nextScrollEl.scrollTop = prevScrollTop;
  }
}

function drawEqualizerCurve(canvas, filters, enabled) {
  if (!canvas || !Array.isArray(filters) || filters.length < 2) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const rgba = (rgb, alpha) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(240, rect.width || 440);
  const h = Math.max(96, rect.height || 130);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const isLight = document.documentElement.dataset.toddifyTheme === "light";
  const gridColor = isLight ? "rgba(16, 22, 34, 0.09)" : "rgba(255, 255, 255, 0.08)";
  const zeroColor = isLight ? "rgba(16, 22, 34, 0.18)" : "rgba(255, 255, 255, 0.16)";
  const accent = enabled
    ? Array.isArray(appState.artAccentRgb)
      ? appState.artAccentRgb
      : isLight
        ? [20, 150, 68]
        : [29, 185, 84]
    : isLight
      ? [125, 134, 148]
      : [152, 160, 171];

  const padX = w / (filters.length * 2);
  const padY = 14;
  const usableH = h - padY * 2;
  const gainToY = (g) => padY + ((12 - g) / 24) * usableH;

  for (const db of [12, 6, 0, -6, -12]) {
    const y = Math.round(gainToY(db)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.strokeStyle = db === 0 ? zeroColor : gridColor;
    ctx.lineWidth = db === 0 ? 1.2 : 1;
    ctx.stroke();
  }

  const pts = filters.map((f, idx) => ({
    x: padX + (idx * (w - padX * 2)) / (filters.length - 1),
    y: gainToY(Number(f.gain) || 0),
  }));

  const curve = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s <= 16; s++) {
      const t = s / 16;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      curve.push([x, Math.max(4, Math.min(h - 4, y))]);
    }
  }

  const zeroY = gainToY(0);
  const grad = ctx.createLinearGradient(0, padY, 0, h - padY);
  grad.addColorStop(0, rgba(accent, 0.34));
  grad.addColorStop(0.5, rgba(accent, 0.14));
  grad.addColorStop(1, rgba(accent, 0.04));
  ctx.beginPath();
  ctx.moveTo(curve[0][0], zeroY);
  for (const [x, y] of curve) ctx.lineTo(x, y);
  ctx.lineTo(curve[curve.length - 1][0], zeroY);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(curve[0][0], curve[0][1]);
  for (let i = 1; i < curve.length; i++) ctx.lineTo(curve[i][0], curve[i][1]);
  ctx.strokeStyle = rgba(accent, 0.95);
  ctx.lineWidth = 2.5;
  ctx.stroke();

  for (const pt of pts) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = isLight ? "#ffffff" : "#0e1014";
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = rgba(accent, 1);
    ctx.stroke();
  }

  ctx.restore();
}

function renderEqualizerDialog() {
  if (!eqDialog) return;
  appState.equalizer = spotify.getEqualizerState();
  const audioSettings =
    typeof spotify.getAudioSettings === "function" ? spotify.getAudioSettings() : null;
  eqDialog.innerHTML = renderEqualizerDialogContent(appState.equalizer, audioSettings);
  requestAnimationFrame(() => {
    const canvas = eqDialog.querySelector("#td-eq-canvas");
    if (canvas && appState.equalizer) {
      drawEqualizerCurve(canvas, appState.equalizer.filters, appState.equalizer.enabled);
    }
  });
}

function openEqualizerDialog() {
  if (!eqDialog || eqDialog.open) return;
  renderEqualizerDialog();
  eqDialog.showModal();
}

function closeEqualizerDialog() {
  if (!eqDialog || !eqDialog.open) return;
  eqDialog.close();
}

function syncPipTheme() {
  if (!pipWindow || pipWindow.closed) return;
  const pipHtml = pipWindow.document?.documentElement;
  if (!pipHtml) return;
  pipHtml.dataset.toddifyTheme = appState.theme;
  const artColor = document.documentElement.dataset.artColor;
  if (artColor) pipHtml.dataset.artColor = artColor;
  else delete pipHtml.dataset.artColor;

  const mainStyle = document.documentElement.style;
  const activeProps = new Set();
  for (let i = 0; i < mainStyle.length; i++) {
    const prop = mainStyle[i];
    if (prop && prop.startsWith("--td-")) {
      activeProps.add(prop);
      pipHtml.style.setProperty(prop, mainStyle.getPropertyValue(prop));
    }
  }
  const toRemove = [];
  for (let i = 0; i < pipHtml.style.length; i++) {
    const prop = pipHtml.style[i];
    if (prop && prop.startsWith("--td-") && !activeProps.has(prop)) {
      toRemove.push(prop);
    }
  }
  for (const prop of toRemove) {
    pipHtml.style.removeProperty(prop);
  }
}

function pipRenderKey(st) {
  return [
    st?.uri || "",
    st?.image || "",
    st?.isPaused ? "1" : "0",
    st?.isShuffled ? "1" : "0",
    st?.repeat || 0,
    appState.playerUI.isLoved ? "1" : "0",
    appState.playerUI.lovedBusy ? "1" : "0",
  ].join("|");
}

function updatePipProgressInPlace() {
  if (!pipWindow || pipWindow.closed || !pipRootEl) return false;
  const st = appState.playerState;
  const seek = pipRootEl.querySelector('[data-action="player-seek"]');
  if (!seek) return false;
  const dur = st?.duration || 1000;
  const pos = Math.round(st?.position || 0);
  if (pipWindow.document.activeElement !== seek) {
    seek.max = String(dur);
    seek.value = String(pos);
    syncRangeFill(seek);
  }
  const elEl = pipRootEl.querySelector("[data-player-elapsed]");
  const durEl = pipRootEl.querySelector("[data-player-duration]");
  if (elEl) elEl.textContent = formatDuration(pos);
  if (durEl) durEl.textContent = formatDuration(st?.duration || 0);

  const volSlider = pipRootEl.querySelector('[data-action="player-volume"]');
  if (volSlider && pipWindow.document.activeElement !== volSlider) {
    volSlider.value = String(Math.round((st?.volume ?? 1) * 100));
    syncRangeFill(volSlider);
  }
  return true;
}

function renderPipUI({ forceFull = false } = {}) {
  if (!pipWindow || pipWindow.closed || !pipRootEl) return;
  const nextKey = pipRenderKey(appState.playerState);
  if (forceFull || nextKey !== renderedPipKey) {
    renderedPipKey = nextKey;
    pipRootEl.innerHTML = renderPipMiniPlayer(appState.playerState, {
      isLoved: appState.playerUI.isLoved,
      lovedBusy: appState.playerUI.lovedBusy,
    });
    if (appState.playerState?.name) {
      pipWindow.document.title = `${appState.playerState.name} — Toddify`;
    } else {
      pipWindow.document.title = "Toddify Miniplayer";
    }
    syncPipTheme();
    (pipWindow.requestAnimationFrame || requestAnimationFrame)(() => syncAllCurvedSliders(pipRootEl));
    return;
  }
  if (!updatePipProgressInPlace()) {
    renderedPipKey = nextKey;
    pipRootEl.innerHTML = renderPipMiniPlayer(appState.playerState, {
      isLoved: appState.playerUI.isLoved,
      lovedBusy: appState.playerUI.lovedBusy,
    });
  }
}

function closePipMiniPlayer() {
  const win = pipWindow;
  pipWindow = null;
  pipRootEl = null;
  renderedPipKey = null;
  appState.playerUI.isPipOpen = false;
  if (win && !win.closed) {
    try {
      win.close();
    } catch {
      // ignore
    }
  }
  renderPlayerUI({ forceFull: Boolean(playerDialog?.open) });
}

async function openPipMiniPlayer() {
  if (pipWindow && !pipWindow.closed) {
    try {
      pipWindow.focus();
    } catch {
      // ignore
    }
    return;
  }

  let win = null;
  if (window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === "function") {
    try {
      win = await window.documentPictureInPicture.requestWindow({ width: 320, height: 380 });
    } catch {
      win = null;
    }
  }
  if (!win) {
    win = window.open("", "toddify-miniplayer", "popup,width=320,height=380,resizable=yes");
  }
  if (!win) {
    showToast("Could not open floating miniplayer window", { isError: true });
    return;
  }

  pipWindow = win;
  appState.playerUI.isPipOpen = true;
  renderedPipKey = null;

  const doc = win.document;
  doc.title = appState.playerState?.name ? `${appState.playerState.name} — Toddify` : "Toddify Miniplayer";
  doc.documentElement.className = "td-pip-html";
  doc.body.className = "td-pip-page";
  doc.head.innerHTML = "";
  doc.body.innerHTML = "";

  const cssLink = document.querySelector('link[rel="stylesheet"][href*="toddify.css"]');
  const linkEl = doc.createElement("link");
  linkEl.rel = "stylesheet";
  linkEl.href = cssLink ? cssLink.href : "/toddify.css";
  doc.head.appendChild(linkEl);

  pipRootEl = doc.createElement("div");
  pipRootEl.className = "td-pip-root";
  doc.body.appendChild(pipRootEl);

  syncPipTheme();
  renderPipUI({ forceFull: true });

  doc.addEventListener("click", (ev) => {
    const rawTarget = ev.target;
    const target = rawTarget && rawTarget.nodeType === 1 ? rawTarget : rawTarget?.parentElement;
    if (!target || typeof target.closest !== "function") return;
    const actionEl = target.closest("[data-action]");
    if (!actionEl) return;
    const action = actionEl.getAttribute("data-action");
    switch (action) {
      case "toggle-play":
        spotify.togglePlay().catch(() => {});
        break;
      case "prev":
        spotify.prev().catch(() => {});
        break;
      case "next":
        spotify.next().catch(() => {});
        break;
      case "toggle-shuffle":
        spotify.setShuffle(!appState.playerState?.isShuffled).catch(() => {});
        break;
      case "cycle-repeat":
        spotify.cycleRepeat().catch(() => {});
        break;
      case "toggle-player-love":
        toggleCurrentTrackLoved();
        break;
      case "close-pip":
        closePipMiniPlayer();
        break;
      case "focus-main-window":
        try {
          spotify.focusMainWindow();
          win.opener?.focus?.();
          const a = doc.createElement("a");
          a.href = "spotify:";
          a.style.display = "none";
          doc.body.appendChild(a);
          a.click();
          a.remove();
        } catch {
          // ignore
        }
        setTimeout(() => closePipMiniPlayer(), 120);
        break;
      default:
        break;
    }
  });

  doc.addEventListener("input", (ev) => {
    const target = ev.target;
    if (!(target instanceof win.HTMLInputElement)) return;
    const action = target.getAttribute("data-action");
    if (action === "player-seek") {
      syncRangeFill(target);
      const ms = Number(target.value);
      const elEl = pipRootEl?.querySelector("[data-player-elapsed]");
      if (elEl) elEl.textContent = formatDuration(ms);
      spotify.seek(ms).catch(() => {});
    } else if (action === "player-volume") {
      syncRangeFill(target);
      spotify.setVolume(Number(target.value) / 100).catch(() => {});
    }
  });

  doc.addEventListener("keydown", (ev) => {
    if (ev.target instanceof win.HTMLInputElement && ev.target.type === "range") {
      if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") return;
    }
    if (ev.code === "Space") {
      ev.preventDefault();
      spotify.togglePlay().catch(() => {});
    } else if (ev.key === "l" || ev.key === "L") {
      ev.preventDefault();
      toggleCurrentTrackLoved();
    } else if (ev.key === "Escape") {
      closePipMiniPlayer();
    }
  });

  win.addEventListener("resize", () => {
    syncAllCurvedSliders(pipRootEl);
  });

  win.addEventListener(
    "pagehide",
    () => {
      if (pipWindow === win) {
        pipWindow = null;
        pipRootEl = null;
        renderedPipKey = null;
        appState.playerUI.isPipOpen = false;
        renderPlayerUI({ forceFull: Boolean(playerDialog?.open) });
      }
    },
    { once: true }
  );

  renderPlayerUI({ forceFull: Boolean(playerDialog?.open) });
}

function togglePipMiniPlayer() {
  if (pipWindow && !pipWindow.closed) {
    closePipMiniPlayer();
  } else {
    openPipMiniPlayer();
  }
}

function renderPlayerUI({ forceFull = false, scrollBehavior = null } = {}) {
  if (miniEl) {
    miniEl.innerHTML = renderMiniPlayer(appState.playerState, {
      isLoved: appState.playerUI.isLoved,
      lovedBusy: appState.playerUI.lovedBusy,
      isPipOpen: appState.playerUI.isPipOpen,
    });
  }
  syncPlayingSidebarButtons();
  renderPipUI({ forceFull });
  const pipOpen = Boolean(appState.playerUI.isPipOpen);
  const pipLabel = pipOpen ? "Close Floating Miniplayer" : "Pop Out Miniplayer";
  const topbarPipBtn = rootEl?.querySelector('.td-topbar-right [data-action="toggle-pip"]');
  if (topbarPipBtn) {
    topbarPipBtn.classList.toggle("is-active", pipOpen);
    topbarPipBtn.setAttribute("aria-pressed", String(pipOpen));
    topbarPipBtn.title = pipLabel;
    topbarPipBtn.setAttribute("aria-label", pipLabel);
  }
  if (appState.inspector.open) {
    updateInspectorExpandedControlsInPlace();
    const pipBtn = inspectorEl?.querySelector('.td-inspector-head-actions [data-action="toggle-pip"]');
    if (pipBtn) {
      pipBtn.classList.toggle("is-active", pipOpen);
      pipBtn.setAttribute("aria-pressed", String(pipOpen));
      pipBtn.title = pipLabel;
      pipBtn.setAttribute("aria-label", pipLabel);
    }
  }
  if (!playerDialog || !playerDialog.open) return;

  const curUri = appState.playerState?.uri || null;
  if (forceFull || curUri !== renderedPlayerTrackUri) {
    renderPlayerDialogFull({
      scrollBehavior: scrollBehavior || (curUri !== renderedPlayerTrackUri ? "smooth" : null),
    });
    return;
  }
  if (!updatePlayerProgressInPlace()) {
    renderPlayerDialogFull();
  }
}

async function syncPlayerLovedState(trackUri) {
  if (!trackUri) {
    appState.playerUI.lovedUri = null;
    appState.playerUI.isLoved = false;
    renderPlayerUI();
    return;
  }
  if (appState.playerUI.lovedUri === trackUri) return;
  const seq = ++playerLovedSeq;
  appState.playerUI.lovedUri = trackUri;
  appState.playerUI.isLoved = appState.lovedTracks.has(trackUri);
  renderPlayerUI();
  try {
    const loved = await spotify.isTrackLoved(trackUri);
    if (seq !== playerLovedSeq) return;
    const isLoved = Boolean(loved);
    appState.playerUI.isLoved = isLoved;
    if (isLoved) appState.lovedTracks.add(trackUri);
    else appState.lovedTracks.delete(trackUri);
    renderPlayerUI({ forceFull: Boolean(playerDialog?.open) });
  } catch {
    // ignore
  }
}

async function syncPlayerTracklist(st, force = false) {
  if (!st) return;
  if (!force && appState.playerUI.fromInspectorUri) return;
  const key = `${st.contextUri || ""}|${st.albumUri || ""}|${st.contextUri ? "" : st.uri || ""}`;
  if (!force && appState.playerUI.tracklistKey === key && appState.playerUI.tracklistTracks.length) {
    return;
  }
  const seq = ++playerTracklistSeq;
  appState.playerUI.tracklistKey = key;
  appState.playerUI.tracklistLoading = true;
  if (playerDialog?.open) renderPlayerDialogFull();
  try {
    const res = await spotify.getPlayerContextTracks(st);
    if (seq !== playerTracklistSeq) return;
    appState.playerUI.tracklistTitle = res?.title || st.contextName || st.albumName || "Tracklist";
    appState.playerUI.tracklistKind = res?.kind || "queue";
    appState.playerUI.tracklistContextUri = res?.uri || st.contextUri || st.albumUri || "";
    appState.playerUI.tracklistTracks = res?.tracks || [];
    appState.playerUI.contextUri = appState.playerUI.tracklistContextUri;
    appState.playerUI.contextKind = appState.playerUI.tracklistKind;
    appState.playerUI.contextTitle = appState.playerUI.tracklistTitle;
    appState.playerUI.contextSubtitle = res?.subtitle || "";
    appState.playerUI.contextImage = res?.image || st.contextImage || "";
    if (appState.playerUI.contextUri) hydrateSavedItem(appState.playerUI.contextUri);
  } catch {
    if (seq !== playerTracklistSeq) return;
    appState.playerUI.tracklistTracks = [];
  } finally {
    if (seq === playerTracklistSeq) {
      appState.playerUI.tracklistLoading = false;
      if (playerDialog?.open) {
        renderPlayerDialogFull({ scrollBehavior: "instant" });
      }
    }
  }
}

function syncSidebarsForViewport() {
  const isNarrow = window.innerWidth < PLAYER_SIDEBAR_BREAKPOINT;

  // 1. Player Mode left tracklist sidebar
  let desiredPlayer;
  if (isNarrow) {
    desiredPlayer = appState.playerUI.sidebarManualNarrow;
  } else {
    appState.playerUI.sidebarManualNarrow = false;
    desiredPlayer = appState.playerUI.sidebarPref;
  }
  if (desiredPlayer !== appState.playerUI.sidebarOpen) {
    appState.playerUI.sidebarOpen = desiredPlayer;
    if (playerDialog?.open) {
      renderPlayerDialogFull({ scrollBehavior: desiredPlayer ? "instant" : null });
      if (desiredPlayer && !appState.playerUI.tracklistTracks.length) {
        syncPlayerTracklist(appState.playerState, true);
      }
    }
  }

  // 2. Main workspace Right Inspector Sidebar: auto-hide when shrinking narrow, restore when widened
  if (isNarrow && appState.inspector.open) {
    appState.inspector.open = false;
    appState.inspector.autoHiddenByResize = true;
    renderInspectorUI();
    renderView();
  } else if (!isNarrow && appState.inspector.autoHiddenByResize && appState.inspector.uri) {
    appState.inspector.autoHiddenByResize = false;
    appState.inspector.open = true;
    renderInspectorUI();
    renderView();
  }
}

function togglePlayerSidebar() {
  const isNarrow = window.innerWidth < PLAYER_SIDEBAR_BREAKPOINT;
  const next = !appState.playerUI.sidebarOpen;
  appState.playerUI.sidebarOpen = next;
  if (isNarrow) {
    appState.playerUI.sidebarManualNarrow = next;
  } else {
    appState.playerUI.sidebarPref = next;
    try {
      localStorage.setItem(PLAYER_SIDEBAR_KEY, next ? "open" : "closed");
    } catch {
      // ignore
    }
  }
  if (playerDialog?.open) {
    renderPlayerDialogFull({ scrollBehavior: next ? "instant" : null });
    if (next && !appState.playerUI.tracklistTracks.length) {
      syncPlayerTracklist(appState.playerState, true);
    }
  }
}

async function toggleCurrentTrackLoved() {
  const uri = appState.playerState?.uri;
  if (!uri || appState.playerUI.lovedBusy) return;
  const prev = appState.playerUI.isLoved;
  const optimistic = !prev;
  appState.playerUI.isLoved = optimistic;
  appState.playerUI.lovedBusy = true;
  if (optimistic) appState.lovedTracks.add(uri);
  else appState.lovedTracks.delete(uri);
  renderPlayerUI({ forceFull: Boolean(playerDialog?.open) });
  renderViewPreservingScroll();
  if (appState.inspector.open) renderInspectorUI();
  try {
    const next = Boolean(await spotify.toggleTrackLoved(uri, prev));
    appState.playerUI.isLoved = next;
    if (next) appState.lovedTracks.add(uri);
    else appState.lovedTracks.delete(uri);
    // Invalidate Loved view data so switching to Loved reflects the change
    appState.loved.data = null;
    if (currentEntry().route === "loved") loadLoved(true);
    else renderViewPreservingScroll();
    if (appState.inspector.open) renderInspectorUI();
    showToast(next ? "Saved to Loved" : "Removed from Loved");
  } catch {
    appState.playerUI.isLoved = prev;
    if (prev) appState.lovedTracks.add(uri);
    else appState.lovedTracks.delete(uri);
    renderViewPreservingScroll();
    if (appState.inspector.open) renderInspectorUI();
    showToast("Could not update Loved status", { isError: true });
  } finally {
    appState.playerUI.lovedBusy = false;
    renderPlayerUI({ forceFull: Boolean(playerDialog?.open) });
  }
}

async function openPlayerMode() {
  if (appState.inspector.open && appState.inspector.uri) {
    setInspectorExpanded(true);
    return;
  }
  const st = appState.playerState;
  const ctxUri = st?.contextUri || st?.albumUri || st?.artistUri || "";
  if (ctxUri) {
    await openInspector(ctxUri, {
      title: st?.contextName || st?.albumName || st?.name || "",
      subtitle: st?.artistText || "",
      image: st?.contextImage || st?.image || "",
      kind: uriType(ctxUri),
    });
    setInspectorExpanded(true);
  }
}

function closePlayerMode() {
  if (appState.inspector.open && appState.inspector.expanded) {
    setInspectorExpanded(false);
  }
  appState.playerUI.fromInspectorUri = null;
  if (playerDialog && playerDialog.open) {
    playerDialog.close();
  }
}

function playLovedTracks({ trackUri = null, shuffle = false } = {}) {
  if (typeof spotify.playLoved === "function") {
    return spotify.playLoved({ trackUri, shuffle });
  }
  const uris = (appState.loved.data?.tracks || []).map((t) => t.uri).filter(Boolean);
  if (!uris.length) return Promise.resolve();
  const idx = trackUri ? Math.max(0, uris.indexOf(trackUri)) : 0;
  return spotify.playTrackList(uris, idx);
}

function buildShell() {
  if (document.getElementById("toddify-root")) return;

  const returnPill = document.createElement("button");
  returnPill.id = "toddify-return-pill";
  returnPill.type = "button";
  returnPill.innerHTML = `${icons.layers(14)}<span>Return to Toddify</span>`;
  returnPill.addEventListener("click", () => setStockMode(false));
  document.body.appendChild(returnPill);

  rootEl = document.createElement("div");
  rootEl.id = "toddify-root";
  rootEl.innerHTML = `
    <header class="td-topbar">
      <div class="td-topbar-left">
        <button class="td-icon-btn" type="button" data-action="back" aria-label="Back" disabled>${icons.back(16)}</button>
        <button class="td-icon-btn" type="button" data-action="forward" aria-label="Forward" disabled>${icons.forward(16)}</button>
      </div>
      <nav class="td-topbar-nav" aria-label="Primary">
        <button class="td-nav-btn" type="button" data-nav="home" aria-current="page">${icons.home(15)}<span>Home</span></button>
        <button class="td-nav-btn" type="button" data-nav="recents">${icons.clock(15)}<span>Recents</span></button>
        <button class="td-nav-btn" type="button" data-nav="loved">${icons.heart(15)}<span>Loved</span></button>
        <button class="td-nav-btn" type="button" data-nav="browse-hub">${icons.compass(15)}<span>Browse</span></button>
      </nav>
      <div class="td-topbar-search">
        <span class="td-search-icon">${icons.search(14)}</span>
        <input
          id="td-topbar-search"
          class="td-topbar-search-input"
          type="search"
          placeholder="Search in Home..."
          autocomplete="off"
          spellcheck="false"
          aria-label="Search current view"
        />
        <button class="td-icon-btn td-topbar-search-clear" id="td-topbar-search-clear" type="button" data-clear-search aria-label="Clear search" hidden>${icons.close(13)}</button>
      </div>
      <div class="td-topbar-right">
        <button class="td-update-btn" id="td-update-btn" type="button" data-action="trigger-update" hidden>${icons.refresh(13)}<span>Update</span></button>
        <button class="td-icon-btn" type="button" data-action="toggle-pip" aria-pressed="false" title="Pop Out Miniplayer" aria-label="Pop Out Miniplayer">${icons.pip(15)}</button>
        <button class="td-icon-btn td-topbar-kebab-btn" type="button" popovertarget="td-topbar-menu" title="More options" aria-label="More options">${icons.kebab(15)}</button>
        <div id="td-topbar-menu" popover="auto" class="td-topbar-menu">
          <div class="td-topbar-menu-section" role="group" aria-label="Theme">
            <div class="td-topbar-menu-label">${icons.sun(13)}<span>Theme</span></div>
            <div class="td-art-color-seg td-theme-seg">
              <button class="td-art-color-opt" type="button" data-theme-mode="dark" aria-pressed="false">${icons.moon(12)}<span>Dark</span></button>
              <button class="td-art-color-opt" type="button" data-theme-mode="light" aria-pressed="false">${icons.sun(12)}<span>Light</span></button>
            </div>
          </div>
          <div class="td-topbar-menu-section" role="group" aria-label="Album art colors">
            <div class="td-topbar-menu-label">${icons.palette(13)}<span>Album Colors</span></div>
            <div class="td-art-color-seg">
              <button class="td-art-color-opt" type="button" data-art-color-mode="off" aria-pressed="false">Off</button>
              <button class="td-art-color-opt" type="button" data-art-color-mode="subtle" aria-pressed="false">Subtle</button>
              <button class="td-art-color-opt" type="button" data-art-color-mode="vivid" aria-pressed="false">Vivid</button>
            </div>
          </div>
          <div class="td-context-sep"></div>
          <button class="td-context-item" type="button" data-action="open-eq" title="Equalizer">${icons.sliders(14)}<span>Equalizer</span></button>
          <div class="td-context-sep"></div>
          <button class="td-context-item" type="button" data-action="refresh" title="Refresh current view (also loads updates)">${icons.refresh(14)}<span>Refresh</span></button>
          <button class="td-context-item" type="button" data-action="reload-app" title="Reload Toddify">${icons.refresh(14)}<span>Reload Toddify</span></button>
          <button class="td-context-item" type="button" data-action="stock-ui" title="Switch to stock Spotify UI (Cmd+Shift+T)">${icons.layers(14)}<span>Stock UI</span></button>
        </div>
      </div>
    </header>
    <div class="td-workspace" id="toddify-workspace">
      <main class="td-main" id="toddify-main"></main>
      <aside class="td-inspector" id="toddify-inspector" aria-label="Item inspector" hidden></aside>
    </div>
    <footer class="td-mini-player" id="toddify-mini"></footer>
    <dialog class="td-player-dialog" id="toddify-player-dialog" aria-label="Player Mode"></dialog>
    <dialog class="td-eq-dialog" id="toddify-eq-dialog" aria-label="Equalizer"></dialog>
    <dialog class="td-playlist-dialog" id="toddify-playlist-dialog" aria-label="Add to Playlist"></dialog>
    <div id="toddify-context-menu-host"></div>
    <div class="td-toast" id="toddify-toast" role="status" aria-live="polite"></div>
  `;
  document.body.appendChild(rootEl);

  workspaceEl = rootEl.querySelector("#toddify-workspace");
  mainEl = rootEl.querySelector("#toddify-main");
  inspectorEl = rootEl.querySelector("#toddify-inspector");
  miniEl = rootEl.querySelector("#toddify-mini");
  playerDialog = rootEl.querySelector("#toddify-player-dialog");
  eqDialog = rootEl.querySelector("#toddify-eq-dialog");
  playlistDialog = rootEl.querySelector("#toddify-playlist-dialog");
  contextMenuHostEl = rootEl.querySelector("#toddify-context-menu-host");
  toastEl = rootEl.querySelector("#toddify-toast");
  searchInputEl = rootEl.querySelector("#td-topbar-search");
  searchClearEl = rootEl.querySelector("#td-topbar-search-clear");

  eqDialog.addEventListener("click", (ev) => {
    if (ev.target === eqDialog) closeEqualizerDialog();
  });
  playlistDialog.addEventListener("click", (ev) => {
    if (ev.target === playlistDialog) closePlaylistPicker();
  });

  applyTheme(appState.theme);
  syncArtColorMenuUI();
  applyInspectorWidth(appState.inspectorWidth);
  setStockMode(false);
  bindEvents();
  syncSearchInputUI();
  renderPlayerUI();
}

function bindEvents() {
  rootEl.addEventListener("contextmenu", (ev) => {
    if (appState.stockMode) return;
    const target = ev.target;
    if (!(target instanceof Element)) return;
    const ctxEl = target.closest("[data-ctx-uri]");
    if (!ctxEl) {
      closeContextMenu();
      return;
    }
    ev.preventDefault();
    openContextMenuFromEl(ctxEl, ev.clientX, ev.clientY);
  });

  document.addEventListener("click", (ev) => {
    if (!appState.contextMenu.open) return;
    const target = ev.target;
    if (target instanceof Element && target.closest(".td-context-menu")) return;
    closeContextMenu();
  });

  mainEl?.addEventListener("scroll", closeContextMenu, { passive: true });
  inspectorEl?.addEventListener("scroll", closeContextMenu, { passive: true });
  window.addEventListener("blur", closeContextMenu);

  // Inspector sidebar resize (drag, double-click to reset, keyboard arrows)
  inspectorEl?.addEventListener("pointerdown", (ev) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;
    const resizer = target.closest("[data-inspector-resizer]");
    if (!resizer || ev.button !== 0) return;

    ev.preventDefault();
    const pointerId = ev.pointerId;
    const startX = ev.clientX;
    const startWidth = inspectorEl.getBoundingClientRect().width || appState.inspectorWidth;

    resizer.classList.add("is-resizing");
    rootEl.classList.add("is-resizing-inspector");
    try {
      resizer.setPointerCapture(pointerId);
    } catch {
      // ignore capture errors
    }

    const onMove = (moveEv) => {
      if (moveEv.pointerId !== pointerId) return;
      applyInspectorWidth(startWidth + (startX - moveEv.clientX));
    };

    const onEnd = (endEv) => {
      if (endEv.pointerId !== pointerId) return;
      resizer.classList.remove("is-resizing");
      rootEl.classList.remove("is-resizing-inspector");
      resizer.removeEventListener("pointermove", onMove);
      resizer.removeEventListener("pointerup", onEnd);
      resizer.removeEventListener("pointercancel", onEnd);
      try {
        if (resizer.hasPointerCapture(pointerId)) {
          resizer.releasePointerCapture(pointerId);
        }
      } catch {
        // ignore capture errors
      }
      applyInspectorWidth(appState.inspectorWidth, { persist: true });
    };

    resizer.addEventListener("pointermove", onMove);
    resizer.addEventListener("pointerup", onEnd);
    resizer.addEventListener("pointercancel", onEnd);
  });

  inspectorEl?.addEventListener("dblclick", (ev) => {
    const target = ev.target;
    if (!(target instanceof Element) || !target.closest("[data-inspector-resizer]")) return;
    applyInspectorWidth(INSPECTOR_DEFAULT_WIDTH, { persist: true });
  });

  inspectorEl?.addEventListener("keydown", (ev) => {
    const target = ev.target;
    if (!(target instanceof Element) || !target.closest("[data-inspector-resizer]")) return;
    const step = ev.shiftKey ? 48 : 16;
    if (ev.key === "ArrowLeft") {
      ev.preventDefault();
      applyInspectorWidth(appState.inspectorWidth + step, { persist: true });
    } else if (ev.key === "ArrowRight") {
      ev.preventDefault();
      applyInspectorWidth(appState.inspectorWidth - step, { persist: true });
    } else if (ev.key === "Home" || ev.key === "0") {
      ev.preventDefault();
      applyInspectorWidth(INSPECTOR_DEFAULT_WIDTH, { persist: true });
    }
  });

  rootEl.addEventListener("click", async (ev) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;

    // 0. Context menu actions
    const ctxActionBtn = target.closest("[data-ctx-action]");
    if (ctxActionBtn) {
      ev.stopPropagation();
      const menu = { ...appState.contextMenu };
      const action = ctxActionBtn.getAttribute("data-ctx-action");
      const targetUri = ctxActionBtn.getAttribute("data-target-uri") || "";
      closeContextMenu();
      const isTrack = menu.kind === "track" || menu.uri.startsWith("spotify:track:");
      switch (action) {
        case "play":
          if (isTrack) {
            spotify.playTrackList([menu.uri], 0).catch(() => {});
          } else if (menu.uri) {
            spotify.playContext(menu.uri, { shuffle: false }).catch(() => {});
          }
          break;
        case "add-to-playlist":
          if (menu.uri) {
            openPlaylistPicker({
              trackUri: menu.uri,
              trackTitle: menu.title,
              trackArtist: menu.subtitle,
            });
          }
          break;
        case "toggle-love":
          if (menu.uri) toggleTrackLovedByUri(menu.uri);
          break;
        case "toggle-save":
          if (menu.uri) toggleItemSavedByUri(menu.uri, menu.kind);
          break;
        case "toggle-pin":
          if (menu.uri) {
            togglePin({
              uri: menu.uri,
              title: menu.title,
              subtitle: menu.subtitle,
              image: menu.image,
              kind: menu.kind,
            });
          }
          break;
        case "start-radio":
          if (menu.uri) startRadioFromSeed(menu.uri).catch(() => {});
          break;
        case "go-artist":
        case "go-album":
          if (targetUri) {
            if (playerDialog?.open) {
              closePlayerMode();
              closeInspector();
              navigate({ route: "detail", uri: targetUri });
            } else {
              openInspector(targetUri);
            }
          }
          break;
        case "copy-link": {
          const url = spotifyUriToUrl(menu.uri);
          const ok = await copyTextToClipboard(url);
          showToast(ok ? "Copied Spotify link" : "Could not copy link", { isError: !ok });
          break;
        }
      }
      return;
    }

    // 0b. Player Mode artist/album navigation links
    const playerNavLink = target.closest("[data-player-navigate-uri]");
    if (playerNavLink) {
      ev.stopPropagation();
      const uri = playerNavLink.getAttribute("data-player-navigate-uri");
      if (uri) {
        closePlayerMode();
        closeInspector();
        navigate({ route: "detail", uri });
      }
      return;
    }

    // 0c. Quick Library Actions, Pin, Add-to-Playlist, Playlist Picker, Sort Dir
    const togglePinBtn = target.closest("[data-toggle-pin]");
    if (togglePinBtn) {
      ev.stopPropagation();
      const uri = togglePinBtn.getAttribute("data-toggle-pin");
      if (uri) {
        const preview = readPreviewFromEl(togglePinBtn) || {};
        togglePin({
          uri,
          title: preview.title || "",
          subtitle: preview.subtitle || "",
          image: preview.image || "",
          kind: preview.kind || uriType(uri),
        });
      }
      return;
    }

    const toggleTrackLoveBtn = target.closest("[data-toggle-track-love]");
    if (toggleTrackLoveBtn) {
      ev.stopPropagation();
      const uri = toggleTrackLoveBtn.getAttribute("data-toggle-track-love");
      if (uri) toggleTrackLovedByUri(uri);
      return;
    }

    const toggleSaveBtn = target.closest("[data-toggle-save-uri]");
    if (toggleSaveBtn) {
      ev.stopPropagation();
      const uri = toggleSaveBtn.getAttribute("data-toggle-save-uri");
      const kind = toggleSaveBtn.getAttribute("data-save-kind") || "";
      if (uri) toggleItemSavedByUri(uri, kind);
      return;
    }

    const addToPlaylistBtn = target.closest("[data-add-to-playlist]");
    if (addToPlaylistBtn) {
      ev.stopPropagation();
      const trackUri = addToPlaylistBtn.getAttribute("data-add-to-playlist");
      if (trackUri) {
        openPlaylistPicker({
          trackUri,
          trackTitle: addToPlaylistBtn.getAttribute("data-track-title") || "",
          trackArtist: addToPlaylistBtn.getAttribute("data-track-artist") || "",
        });
      }
      return;
    }

    const pickPlaylistBtn = target.closest("[data-pick-playlist]");
    if (pickPlaylistBtn) {
      ev.stopPropagation();
      const playlistUri = pickPlaylistBtn.getAttribute("data-pick-playlist");
      if (playlistUri) pickPlaylistForTrack(playlistUri);
      return;
    }

    const sortDirBtn = target.closest("[data-sort-dir]");
    if (sortDirBtn) {
      ev.stopPropagation();
      const route = currentEntry().route;
      const bucket = route === "loved" ? "loved" : "detail";
      appState.sort[bucket].dir = appState.sort[bucket].dir === "desc" ? "asc" : "desc";
      saveSort();
      renderViewPreservingScroll();
      return;
    }

    // 1. Primary nav tabs
    const navBtn = target.closest("[data-nav]");
    if (navBtn) {
      const route = navBtn.getAttribute("data-nav");
      navigate({ route });
      return;
    }

    // 2. Browse Hub category tabs (Genres / Playlists / Radio)
    const browseTabNav = target.closest("[data-browse-tab-nav]");
    if (browseTabNav) {
      appState.browseHub.tab = browseTabNav.getAttribute("data-browse-tab-nav") || "genres";
      navigate({ route: "browse-hub" });
      return;
    }
    const browseTabBtn = target.closest("[data-browse-tab]");
    if (browseTabBtn) {
      const nextTab = browseTabBtn.getAttribute("data-browse-tab") || "genres";
      appState.browseHub.tab = nextTab;
      syncSearchInputUI();
      loadBrowseHub(false);
      if (appState.scopeQuery.trim()) {
        runInlineSearch(appState.scopeQuery);
      } else {
        renderView();
      }
      return;
    }

    // 3. Open a Browse Genre / Sub-Genre page (maintaining breadcrumb trail)
    const browseBtn = target.closest("[data-open-browse]");
    if (browseBtn) {
      const uri = browseBtn.getAttribute("data-open-browse");
      const title = browseBtn.getAttribute("data-browse-title") || "Genre";
      const crumbIdxRaw = browseBtn.getAttribute("data-crumb-index");
      const cur = currentEntry();
      let nextTrail;
      if (crumbIdxRaw !== null && cur.trail) {
        nextTrail = cur.trail.slice(0, Number(crumbIdxRaw) + 1);
      } else if (cur.route === "browse" && cur.trail) {
        nextTrail = [...cur.trail, { uri, title }];
      } else {
        nextTrail = [{ uri, title }];
      }
      navigate({ route: "browse", uri, title, trail: nextTrail });
      return;
    }

    // 4. Cards / List view toggle
    const viewModeBtn = target.closest("[data-view-mode]");
    if (viewModeBtn) {
      setViewMode(viewModeBtn.getAttribute("data-view-mode"));
      return;
    }

    // 5. Recents filter chips
    const filterBtn = target.closest("[data-recents-filter]");
    if (filterBtn) {
      appState.recents.filter = filterBtn.getAttribute("data-recents-filter") || "all";
      renderView();
      return;
    }

    // 6. Loved source switcher (Liked Songs vs custom "Loved" playlist)
    const lovedSourceBtn = target.closest("[data-loved-source]");
    if (lovedSourceBtn) {
      const src = lovedSourceBtn.getAttribute("data-loved-source") === "custom" ? "custom" : "liked";
      appState.loved.source = src;
      if (src === "custom") {
        loadCustomLovedPlaylist(false);
      }
      renderView();
      return;
    }

    // 7. Clear active search/filter
    if (target.closest("[data-clear-search]")) {
      handleSearchInput("");
      searchInputEl?.focus();
      return;
    }

    // 8. Inspector sidebar controls (Close & Open Full View)
    if (target.closest("[data-inspector-close]")) {
      closeInspector();
      return;
    }
    if (target.closest("[data-inspector-toggle-expand]")) {
      setInspectorExpanded(!appState.inspector.expanded);
      return;
    }
    const expandBtn = target.closest("[data-inspector-expand]");
    if (expandBtn) {
      const uri = expandBtn.getAttribute("data-inspector-expand");
      if (uri) {
        const cachedData = appState.inspector.uri === uri ? appState.inspector.data : null;
        if (cachedData) {
          appState.detail = { uri, loading: false, error: null, data: cachedData };
        }
        closeInspector();
        navigate({ route: "detail", uri });
      }
      return;
    }
    const toSidebarBtn = target.closest("[data-detail-to-sidebar]");
    if (toSidebarBtn) {
      const uri = toSidebarBtn.getAttribute("data-detail-to-sidebar");
      if (uri) {
        openInspector(uri);
        if (appState.historyIndex > 0) {
          goBack();
        } else {
          navigate({ route: "home" }, { replace: true });
        }
      }
      return;
    }

    // 9. Explicit playback buttons (never trigger card inspect or auto-open Player Mode)
    const radioBtn = target.closest("[data-radio-seed]");
    if (radioBtn) {
      ev.stopPropagation();
      const seedUri = radioBtn.getAttribute("data-radio-seed");
      if (seedUri) {
        startRadioFromSeed(seedUri, radioBtn).catch(() => {});
      }
      return;
    }

    const playLovedBtn = target.closest("[data-play-loved]");
    if (playLovedBtn) {
      ev.stopPropagation();
      const mode = playLovedBtn.getAttribute("data-play-loved");
      playLovedTracks({ shuffle: mode === "shuffle" }).catch(() => {});
      return;
    }

    const shuffleBtn = target.closest("[data-shuffle-uri]");
    if (shuffleBtn) {
      ev.stopPropagation();
      const uri = shuffleBtn.getAttribute("data-shuffle-uri");
      if (uri) spotify.playContext(uri, { shuffle: true }).catch(() => {});
      return;
    }

    const playBtn = target.closest("[data-play-uri]");
    if (playBtn) {
      ev.stopPropagation();
      const uri = playBtn.getAttribute("data-play-uri");
      if (uri) spotify.playContext(uri, { shuffle: false }).catch(() => {});
      return;
    }

    // Card floating play/pause button
    const cardPlayBtn = target.closest(".td-card-play");
    if (cardPlayBtn) {
      ev.stopPropagation();
      if (cardPlayBtn.getAttribute("data-action") === "toggle-play") {
        spotify.togglePlay().catch(() => {});
        return;
      }
      const lovedTrackUri = cardPlayBtn.getAttribute("data-play-loved-track");
      if (lovedTrackUri) {
        playLovedTracks({ trackUri: lovedTrackUri }).catch(() => {});
        return;
      }
      const ctxTrackUri = cardPlayBtn.getAttribute("data-play-context-track");
      const ctxUri = cardPlayBtn.getAttribute("data-context-uri");
      if (ctxTrackUri && ctxUri) {
        spotify.playContext(ctxUri, { trackUri: ctxTrackUri }).catch(() => {});
        return;
      }
    }

    // Row play/pause button
    const rowPlayBtn = target.closest(".td-row-play");
    if (rowPlayBtn && rowPlayBtn.getAttribute("data-action") === "toggle-play") {
      ev.stopPropagation();
      spotify.togglePlay().catch(() => {});
      return;
    }

    // 10. Inline artist/album links inside cards & track rows
    const inlineInspectLink = target.closest("button.td-detail-link[data-inspect-uri]");
    if (inlineInspectLink) {
      ev.stopPropagation();
      const uri = inlineInspectLink.getAttribute("data-inspect-uri");
      if (uri) openInspector(uri, readPreviewFromEl(inlineInspectLink));
      return;
    }

    const inlineOpenLink = target.closest("button.td-detail-link[data-open-uri]");
    if (inlineOpenLink) {
      ev.stopPropagation();
      const uri = inlineOpenLink.getAttribute("data-open-uri");
      if (uri) navigate({ route: "detail", uri });
      return;
    }

    // 11. Track rows (click plays immediately)
    const playerSidebarTrack = target.closest("[data-player-sidebar-track]");
    if (playerSidebarTrack) {
      const trackUri = playerSidebarTrack.getAttribute("data-player-sidebar-track");
      const ctxUri = playerSidebarTrack.getAttribute("data-player-sidebar-context");
      const kind = playerSidebarTrack.getAttribute("data-player-sidebar-kind");
      if (!trackUri) return;
      if (kind === "loved") {
        playLovedTracks({ trackUri }).catch(() => {});
      } else if (kind === "artist" || kind === "queue") {
        const allUris = (appState.playerUI.tracklistTracks || []).map((t) => t.uri).filter(Boolean);
        const idx = Math.max(0, allUris.indexOf(trackUri));
        if (allUris.length) spotify.playTrackList(allUris, idx).catch(() => {});
      } else if (ctxUri) {
        spotify.playContext(ctxUri, { trackUri }).catch(() => {});
      } else {
        spotify.playTrackList([trackUri], 0).catch(() => {});
      }
      return;
    }

    const lovedTrackRow = target.closest("[data-play-loved-track]");
    if (lovedTrackRow) {
      const trackUri = lovedTrackRow.getAttribute("data-play-loved-track");
      if (trackUri) playLovedTracks({ trackUri }).catch(() => {});
      return;
    }

    const inspectorArtistTrack = target.closest("[data-play-inspector-artist-track]");
    if (inspectorArtistTrack) {
      const trackUri = inspectorArtistTrack.getAttribute("data-play-inspector-artist-track");
      const allUris = (appState.inspector.data?.topTracks || []).map((t) => t.uri);
      const idx = Math.max(0, allUris.indexOf(trackUri));
      if (allUris.length) spotify.playTrackList(allUris, idx).catch(() => {});
      return;
    }

    const ctxTrack = target.closest("[data-play-context-track]");
    if (ctxTrack) {
      const trackUri = ctxTrack.getAttribute("data-play-context-track");
      const ctxUri = ctxTrack.getAttribute("data-context-uri");
      if (trackUri && ctxUri) {
        spotify.playContext(ctxUri, { trackUri }).catch(() => {});
      }
      return;
    }

    const artistTrack = target.closest("[data-play-artist-track]");
    if (artistTrack) {
      const trackUri = artistTrack.getAttribute("data-play-artist-track");
      const allUris = (appState.detail.data?.topTracks || []).map((t) => t.uri);
      const idx = Math.max(0, allUris.indexOf(trackUri));
      if (allUris.length) spotify.playTrackList(allUris, idx).catch(() => {});
      return;
    }

    const searchTrack = target.closest("[data-play-track-uri]");
    if (searchTrack) {
      const trackUri = searchTrack.getAttribute("data-play-track-uri");
      const albumUri = searchTrack.getAttribute("data-track-context");
      if (albumUri) {
        spotify.playContext(albumUri, { trackUri }).catch(() => {});
      } else if (trackUri) {
        spotify.playTrackList([trackUri], 0).catch(() => {});
      }
      return;
    }

    // 12. Clickable cards / rows -> open Right-Hand Detail Inspector Sidebar (preserves scroll!)
    const inspectEl = target.closest("[data-inspect-uri]");
    if (inspectEl) {
      const uri = inspectEl.getAttribute("data-inspect-uri");
      if (uri) openInspector(uri, readPreviewFromEl(inspectEl));
      return;
    }

    // 13. Direct full-view open
    const openEl = target.closest("[data-open-uri]");
    if (openEl) {
      const uri = openEl.getAttribute("data-open-uri");
      if (!uri) return;
      const kind = uriType(uri);
      if (kind === "track") {
        spotify.playTrackList([uri], 0).catch(() => {});
      } else if (kind === "browse") {
        navigate({ route: "browse", uri, title: "Browse", trail: [{ uri, title: "Browse" }] });
      } else {
        closeInspector();
        navigate({ route: "detail", uri });
      }
      return;
    }

    // 13b. Theme & album art color mode selectors inside kebab menu (keep menu open for live comparison)
    const themeModeBtn = target.closest("[data-theme-mode]");
    if (themeModeBtn) {
      ev.stopPropagation();
      applyTheme(themeModeBtn.getAttribute("data-theme-mode"));
      return;
    }

    const artColorBtn = target.closest("[data-art-color-mode]");
    if (artColorBtn) {
      ev.stopPropagation();
      setArtColorMode(artColorBtn.getAttribute("data-art-color-mode"));
      return;
    }

    // 14. Shell & Player actions
    const actionEl = target.closest("[data-action]");
    if (actionEl) {
      const action = actionEl.getAttribute("data-action");
      switch (action) {
        case "back":
          goBack();
          break;
        case "forward":
          goForward();
          break;
        case "refresh":
          rootEl?.querySelector("#td-topbar-menu")?.hidePopover?.();
          handleRefreshAction();
          break;
        case "trigger-update":
          triggerAppUpdate();
          break;
        case "reload-app":
          rootEl?.querySelector("#td-topbar-menu")?.hidePopover?.();
          reloadApp();
          break;
        case "toggle-theme":
          applyTheme(appState.theme === "dark" ? "light" : "dark");
          break;
        case "stock-ui":
          rootEl?.querySelector("#td-topbar-menu")?.hidePopover?.();
          closePlayerMode();
          setStockMode(true);
          break;
        case "open-player":
          openPlayerMode();
          break;
        case "close-player":
          closePlayerMode();
          break;
        case "toggle-player-sidebar":
          togglePlayerSidebar();
          break;
        case "toggle-pip":
          togglePipMiniPlayer();
          break;
        case "toggle-playing-sidebar":
          togglePlayingSidebar();
          break;
        case "toggle-player-love":
          toggleCurrentTrackLoved();
          break;
        case "open-eq":
          rootEl?.querySelector("#td-topbar-menu")?.hidePopover?.();
          openEqualizerDialog();
          break;
        case "close-eq":
          closeEqualizerDialog();
          break;
        case "eq-reset":
          spotify.resetEqualizer();
          renderEqualizerDialog();
          break;
        case "eq-save-preset":
          submitSaveEqPreset();
          break;
        case "eq-delete-preset": {
          const key = actionEl.getAttribute("data-preset-key");
          if (key && typeof spotify.deleteCustomEqPreset === "function") {
            const ok = spotify.deleteCustomEqPreset(key);
            if (ok) {
              renderEqualizerDialog();
              showToast("Deleted EQ preset");
            }
          }
          break;
        }
        case "close-playlist-picker":
          closePlaylistPicker();
          break;
        case "create-playlist-submit":
          submitCreatePlaylist();
          break;
        case "toggle-play":
          spotify.togglePlay().catch(() => {});
          break;
        case "next":
          spotify.next().catch(() => {});
          break;
        case "prev":
          spotify.prev().catch(() => {});
          break;
        case "toggle-shuffle":
          spotify.setShuffle(!appState.playerState?.isShuffled).catch(() => {});
          break;
        case "cycle-repeat":
          spotify.cycleRepeat().catch(() => {});
          break;
        case "mini-seek": {
          const rect = actionEl.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
          const dur = appState.playerState?.duration || 0;
          if (dur > 0) spotify.seek(dur * ratio).catch(() => {});
          break;
        }
      }
    }
  });

  // Double-click any inspectable card/row/link to navigate straight to Full Custom Detail View
  rootEl.addEventListener("dblclick", (ev) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;
    if (
      target.closest(
        "[data-play-uri], [data-shuffle-uri], [data-radio-seed], [data-toggle-pin], [data-toggle-save-uri], [data-toggle-track-love], [data-add-to-playlist], [data-sort-dir], .td-card-play, [data-action]"
      )
    ) {
      return;
    }
    const inspectEl = target.closest("[data-inspect-uri]");
    if (!inspectEl) return;
    const uri = inspectEl.getAttribute("data-inspect-uri");
    if (!uri) return;
    const kind = uriType(uri);
    if (kind === "track" || kind === "browse") return;
    closeInspector();
    navigate({ route: "detail", uri });
  });

  rootEl.addEventListener("input", (ev) => {
    const target = ev.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target.id === "td-topbar-search") {
      handleSearchInput(target.value);
      return;
    }
    if (target.getAttribute("data-action") === "player-volume") {
      syncRangeFill(target);
      spotify.setVolume(Number(target.value) / 100).catch(() => {});
      return;
    }
    if (target.getAttribute("data-action") === "audio-opt-crossfade-sec") {
      const row = target.closest(".td-eq-opt-row");
      const lbl = row?.querySelector(".td-eq-opt-label");
      if (lbl) lbl.textContent = `Crossfade (${Number(target.value) || 0}s)`;
      return;
    }
    if (target.getAttribute("data-action") === "eq-band") {
      const key = target.getAttribute("data-eq-key");
      const val = Number(target.value);
      spotify.setEqualizerBand(key, val);
      const dbEl = eqDialog?.querySelector(`[data-eq-db="${CSS.escape(key)}"]`);
      if (dbEl) dbEl.textContent = `${val > 0 ? "+" : ""}${val.toFixed(1)} dB`;
      const eq = spotify.getEqualizerState();
      const canvas = eqDialog?.querySelector("#td-eq-canvas");
      if (canvas) drawEqualizerCurve(canvas, eq.filters, eq.enabled);
      const chk = eqDialog?.querySelector('[data-action="eq-toggle"]');
      if (chk && !chk.checked) {
        chk.checked = true;
        const lbl = chk.parentElement?.querySelector(".td-switch-label");
        if (lbl) lbl.textContent = "On";
      }
    }
  });

  rootEl.addEventListener("change", (ev) => {
    const target = ev.target;
    if (target instanceof HTMLSelectElement && target.hasAttribute("data-sort-by")) {
      const route = currentEntry().route;
      const bucket = route === "loved" ? "loved" : "detail";
      const val = target.value;
      appState.sort[bucket].by = VALID_SORT_BY.has(val) ? val : "added";
      saveSort();
      renderViewPreservingScroll();
      return;
    }
    if (target instanceof HTMLSelectElement && target.getAttribute("data-action") === "eq-preset") {
      spotify.setEqualizerPreset(target.value);
      renderEqualizerDialog();
      return;
    }
    if (!(target instanceof HTMLInputElement)) return;
    if (target.getAttribute("data-action") === "eq-toggle") {
      spotify.setEqualizerEnabled(target.checked);
      renderEqualizerDialog();
      return;
    }
    if (target.getAttribute("data-action") === "audio-opt-normalize") {
      if (typeof spotify.setAudioSetting === "function") {
        spotify
          .setAudioSetting("normalizeVolume", target.checked)
          .then(() => renderEqualizerDialog())
          .catch(() => {});
      }
      return;
    }
    if (target.getAttribute("data-action") === "audio-opt-crossfade") {
      if (typeof spotify.setAudioSetting === "function") {
        spotify
          .setAudioSetting("crossfadeEnabled", target.checked)
          .then(() => renderEqualizerDialog())
          .catch(() => {});
      }
      return;
    }
    if (target.getAttribute("data-action") === "audio-opt-crossfade-sec") {
      if (typeof spotify.setAudioSetting === "function") {
        spotify
          .setAudioSetting("crossfadeSeconds", Number(target.value))
          .then(() => renderEqualizerDialog())
          .catch(() => {});
      }
      return;
    }
    if (target.getAttribute("data-action") === "player-seek") {
      syncRangeFill(target);
      const elapsedEl = target.closest(".td-player-scrubber")?.querySelector("[data-player-elapsed]");
      if (elapsedEl) elapsedEl.textContent = formatDuration(Number(target.value));
      spotify.seek(Number(target.value)).catch(() => {});
    }
  });

  rootEl.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter") return;
    const target = ev.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target.hasAttribute("data-playlist-new-name")) {
      ev.preventDefault();
      submitCreatePlaylist();
    } else if (target.hasAttribute("data-eq-preset-name")) {
      ev.preventDefault();
      submitSaveEqPreset();
    }
  });

  // Gracefully replace any broken remote cover images (404 / expired mosaic) with a clean monochrome placeholder
  rootEl.addEventListener(
    "error",
    (ev) => {
      const img = ev.target;
      if (!(img instanceof HTMLImageElement)) return;
      if (img.dataset.tdFallbackDone) return;
      img.dataset.tdFallbackDone = "1";
      const cls = img.className || "";
      const isRound = cls.includes("is-round") ? " is-round" : "";
      const ph = document.createElement("div");
      if (cls.includes("td-card-art")) {
        ph.className = `td-card-art-placeholder${isRound}`;
        ph.innerHTML = icons.music(28);
      } else if (cls.includes("td-pinned-art")) {
        ph.className = `td-pinned-art-placeholder${isRound}`;
        ph.innerHTML = icons.music(16);
      } else if (cls.includes("td-inspector-art")) {
        ph.className = `td-inspector-art-placeholder${isRound}`;
        ph.innerHTML = icons.music(34);
      } else if (cls.includes("td-player-art")) {
        ph.className = "td-player-art-placeholder";
        ph.innerHTML = icons.music(42);
      } else if (cls.includes("td-genre-card-art")) {
        img.remove();
        return;
      } else if (cls.includes("td-genre-thumb")) {
        ph.className = "td-genre-thumb-placeholder";
        ph.innerHTML = icons.music(15);
      } else if (cls.includes("td-track-thumb")) {
        ph.className = `td-track-thumb-placeholder${isRound}`;
        ph.innerHTML = icons.music(14);
      } else if (cls.includes("td-detail-thumb")) {
        ph.className = `td-thumb-placeholder td-detail-thumb${isRound}`;
        ph.innerHTML = icons.music(24);
      } else {
        ph.className = `td-thumb-placeholder${isRound}`;
        ph.innerHTML = icons.music(16);
      }
      img.replaceWith(ph);
    },
    true
  );

  window.addEventListener("resize", () => {
    closeContextMenu();
    syncSidebarsForViewport();
    syncAllCurvedSliders(inspectorEl);
  });

  window.addEventListener("keydown", (ev) => {
    if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === "r") {
      ev.preventDefault();
      reloadApp();
      return;
    }
    if ((ev.metaKey || ev.ctrlKey) && ev.shiftKey && ev.key.toLowerCase() === "t") {
      ev.preventDefault();
      closeContextMenu();
      if (playerDialog?.open) closePlayerMode();
      setStockMode(!appState.stockMode);
      return;
    }
    if (appState.stockMode) return;

    const inInput =
      document.activeElement &&
      ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName);

    if (ev.key === "/" && !inInput && !ev.metaKey && !ev.ctrlKey) {
      ev.preventDefault();
      if (playerDialog?.open) closePlayerMode();
      searchInputEl?.focus();
      searchInputEl?.select();
      return;
    }
    if (ev.key === "Escape") {
      if (appState.contextMenu.open) {
        ev.preventDefault();
        closeContextMenu();
        return;
      }
      if (playerDialog?.open || playlistDialog?.open || eqDialog?.open) {
        // Native <dialog> handles Escape cleanly
        return;
      }
      if (inInput && document.activeElement === searchInputEl) {
        if (searchInputEl.value) {
          handleSearchInput("");
        } else {
          searchInputEl.blur();
        }
        return;
      }
      if (appState.inspector.open) {
        ev.preventDefault();
        if (appState.inspector.expanded) {
          setInspectorExpanded(false);
        } else {
          closeInspector();
        }
        return;
      }
      if (appState.scopeQuery) {
        ev.preventDefault();
        handleSearchInput("");
        return;
      }
      return;
    }
    if (
      ev.key.toLowerCase() === "p" &&
      !inInput &&
      !ev.metaKey &&
      !ev.ctrlKey &&
      !ev.altKey &&
      !playlistDialog?.open &&
      !eqDialog?.open
    ) {
      ev.preventDefault();
      if (playerDialog?.open) closePlayerMode();
      else openPlayerMode();
      return;
    }
    if (playerDialog?.open && !inInput && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
      if (ev.key.toLowerCase() === "l") {
        ev.preventDefault();
        toggleCurrentTrackLoved();
        return;
      }
      if (ev.key.toLowerCase() === "r") {
        const curUri = appState.playerState?.uri;
        if (curUri) {
          ev.preventDefault();
          const btn = playerDialog.querySelector(".td-player-radio-btn");
          startRadioFromSeed(curUri, btn).catch(() => {});
        }
        return;
      }
      if (ev.key.toLowerCase() === "q" || ev.key === "[") {
        ev.preventDefault();
        togglePlayerSidebar();
        return;
      }
    }
    if (ev.key === " " && !inInput) {
      ev.preventDefault();
      spotify.togglePlay().catch(() => {});
    }
  });
}

async function startRadioFromSeed(seedUri, triggerEl = null) {
  if (!seedUri) return;
  if (triggerEl instanceof HTMLElement) {
    if (triggerEl.dataset.radioBusy === "1") return;
    triggerEl.dataset.radioBusy = "1";
    triggerEl.classList.add("is-busy");
    if ("disabled" in triggerEl) triggerEl.disabled = true;
  }
  try {
    const radioUri = await spotify.getRadioUriForSeed(seedUri);
    if (!radioUri) return;
    const inPlayer = Boolean(playerDialog?.open);
    await spotify.playContext(radioUri, { shuffle: false }).catch(() => {});
    if (!inPlayer && radioUri.includes(":playlist:")) {
      closeInspector();
      navigate({ route: "detail", uri: radioUri });
    }
  } finally {
    if (triggerEl instanceof HTMLElement) {
      delete triggerEl.dataset.radioBusy;
      triggerEl.classList.remove("is-busy");
      if ("disabled" in triggerEl) triggerEl.disabled = false;
    }
  }
}

async function boot() {
  buildShell();
  renderView();

  // Auto-refresh Home / Recents if Spotify delivers its initial Home or What's New payloads after boot
  window.__toddifyNet?.listeners?.add((type) => {
    const route = currentEntry().route;
    if ((type === "home" || type === "whatsNew") && route === "home") {
      loadHome(true);
    } else if ((type === "home" || type === "recents") && route === "recents" && !appState.recents.items.length) {
      loadRecents(true);
    }
  });

  await spotify.init();

  spotify.subscribePlayer((st) => {
    const prevUri = appState.playerState?.uri;
    const prevCtx = appState.playerState?.contextUri;
    const prevPaused = appState.playerState?.isPaused;
    const prevShuffled = appState.playerState?.isShuffled;
    const prevImage = appState.playerState?.image;
    appState.playerState = st;
    if (prevImage !== st?.image) {
      syncArtColorsForImage(st?.image || "");
    }
    if (prevUri !== st?.uri) {
      syncPlayerLovedState(st?.uri || null);
    }
    if (playerDialog?.open && (prevCtx !== st?.contextUri || (!st?.contextUri && prevUri !== st?.uri))) {
      syncPlayerTracklist(st, false);
    }
    renderPlayerUI();
    if (
      prevUri !== st?.uri ||
      prevCtx !== st?.contextUri ||
      prevPaused !== st?.isPaused ||
      prevShuffled !== st?.isShuffled
    ) {
      const prevScroll = mainEl ? mainEl.scrollTop : 0;
      renderView();
      if (mainEl) mainEl.scrollTop = prevScroll;
      if (
        currentEntry().route === "detail" &&
        st?.contextUri &&
        appState.detail.uri === st.contextUri &&
        !appState.detail.loading &&
        !(appState.detail.data?.tracks?.length || appState.detail.data?.topTracks?.length)
      ) {
        spotify.invalidateDetailCache(st.contextUri);
        loadDetail(st.contextUri);
      }
      if (appState.inspector.open) {
        const trackChanged = prevUri !== st?.uri;
        // If inspector is showing the playing playlist but had empty tracks earlier, re-fetch now that PlayerAPI has it
        if (
          st?.contextUri &&
          appState.inspector.uri === st.contextUri &&
          !appState.inspector.loading &&
          !(appState.inspector.data?.tracks?.length || appState.inspector.data?.topTracks?.length)
        ) {
          spotify.invalidateDetailCache(st.contextUri);
          openInspector(st.contextUri, appState.inspector.preview);
        } else {
          renderInspectorUI({ scrollBehavior: trackChanged ? "smooth" : null });
        }
      }
    }
  });

  window.addEventListener("beforeunload", () => {
    if (pipWindow && !pipWindow.closed) {
      try {
        pipWindow.close();
      } catch {
        // ignore
      }
    }
  });

  loadHome(true);
  checkForGitHubUpdate();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}
