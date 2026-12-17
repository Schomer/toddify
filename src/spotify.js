// Bridge to Spotify Desktop's live internal runtime (Platform, Registry,
// PlayerAPI, RecentsAPI, PlaylistAPI, GraphQL Pathfinder, and first-party auth).
// Uses Spotify's internal client APIs directly (no public Web API fan-outs, no 429s).

const PATHFINDER_URL = "https://api-partner.spotify.com/pathfinder/v2/query";
const WEB_API_BASE = "https://api.spotify.com/v1";
const DETAIL_CACHE_TTL_MS = 5 * 60 * 1000;
const DETAIL_CACHE_MAX = 120;
const CUSTOM_EQ_PRESETS_KEY = "toddify.eq.customPresets";

const GENRE_FALLBACK_PALETTE = [
  "#2d3a5c",
  "#23474d",
  "#4f2c3f",
  "#2c4a38",
  "#543c26",
  "#383359",
  "#1f4559",
  "#4a322d",
  "#34473a",
  "#453052",
  "#2a3d4f",
  "#4f3a27",
  "#294a42",
  "#3e334a",
];

export function resolveImageUrl(input) {
  if (!input) return "";
  if (typeof input === "object") {
    if (Array.isArray(input)) {
      if (!input.length) return "";
      const sorted = [...input].sort(
        (a, b) => (b?.width || b?.maxWidth || 0) - (a?.width || a?.maxWidth || 0)
      );
      const pick =
        sorted.find((s) => {
          const w = s?.width || s?.maxWidth || 0;
          return w <= 640 && w >= 160;
        }) || sorted[0];
      return resolveImageUrl(pick?.url || pick?.uri || "");
    }
    return resolveImageUrl(input.url || input.uri || input.sources || input.images || "");
  }
  const str = String(input).trim();
  if (str.startsWith("https://mosaic.scdn.co/") || str.startsWith("http://mosaic.scdn.co/")) {
    return str.replace(/(\/\d+\/)(.+)$/, (_, prefix, rest) => `${prefix}${rest.replace(/:/g, "")}`);
  }
  if (str.startsWith("https://") || str.startsWith("http://")) return str;
  if (str.startsWith("spotify:image:")) {
    return `https://i.scdn.co/image/${str.slice("spotify:image:".length).trim()}`;
  }
  if (str.startsWith("spotify:mosaic:")) {
    const mosaicHash = str.slice("spotify:mosaic:".length).replace(/:/g, "").trim();
    return mosaicHash ? `https://mosaic.scdn.co/300/${mosaicHash}` : "";
  }
  return str;
}

function resolveFirstImage(...candidates) {
  for (const c of candidates) {
    const url = resolveImageUrl(c);
    if (url) return url;
  }
  return "";
}

function normalizeHexColor(raw) {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.trim();
  const hex = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(hex)) return hex;
  return "";
}

function fallbackGenreColor(seed) {
  const s = String(seed || "genre");
  let hash = 0;
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0;
  }
  return GENRE_FALLBACK_PALETTE[Math.abs(hash) % GENRE_FALLBACK_PALETTE.length];
}

export function uriToId(uri) {
  if (!uri) return "";
  const parts = String(uri).split(":");
  return parts[parts.length - 1] || "";
}

export function uriType(uri) {
  if (!uri) return "unknown";
  const str = String(uri);
  if (str.includes(":playlist:")) return "playlist";
  if (str.includes(":album:")) return "album";
  if (str.includes(":artist:")) return "artist";
  if (str.includes(":track:")) return "track";
  if (str.includes(":station:")) return "radio";
  if (str.includes(":show:") || str.includes(":episode:")) return "podcast";
  if (str.includes(":audiobook:") || str.includes(":chapter:")) return "audiobook";
  if (str.includes(":page:") || str.includes(":section:")) return "browse";
  if (str.includes(":collection")) return "playlist";
  return "unknown";
}

export function isRadioEntity(uri, name = "", subtitle = "") {
  const u = String(uri || "");
  const id = uriToId(u);
  if (u.includes(":station:")) return true;
  if (id.startsWith("37i9dQZF1E4") || id.startsWith("37i9dQZF1E8")) return true;
  if (/\bradio\b/i.test(String(name || "")) && uriType(u) === "playlist") return true;
  if (/\bradio\b/i.test(String(subtitle || "")) && uriType(u) === "playlist") return true;
  return false;
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "0:00";
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

export function formatReleaseDate(raw) {
  if (!raw) return "";
  if (typeof raw === "object") {
    if (raw.isoString) raw = raw.isoString;
    else if (raw.year) {
      const m = raw.month ? String(raw.month).padStart(2, "0") : null;
      const d = raw.day ? String(raw.day).padStart(2, "0") : null;
      raw = m && d ? `${raw.year}-${m}-${d}` : m ? `${raw.year}-${m}` : `${raw.year}`;
    }
  }
  const str = String(raw);
  const ts = Date.parse(str);
  if (Number.isNaN(ts)) return str.slice(0, 10);
  const diffDays = Math.floor((Date.now() - ts) / 86400000);
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays > 1 && diffDays < 14) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function safeRequire(id) {
  try {
    return window.__toddifyRuntime?.require?.(id) || null;
  } catch {
    return null;
  }
}

class SpotifyBridge {
  constructor() {
    this.ready = false;
    this.platform = null;
    this.registry = null;
    this.playerAPI = null;
    this.playbackAPI = null;
    this.playlistAPI = null;
    this.showAPI = null;
    this.recentsAPI = null;
    this.recentlyPlayedAPI = null;
    this.libraryAPI = null;
    this.rootlistAPI = null;
    this.followAPI = null;
    this.preferencesAPI = null;
    this.userAPI = null;
    this.likedSongsUri = null;
    this.authAPI = null;
    this.cosmos = null;
    this.videoAPI = null;
    this.videoContainerService = null;
    this._activeContainerRefFn = null;
    this._attachedVideo = null;
    this._forceVideoVisible = false;
    this._origSetIsVideoVisible = null;
    this.equalizerAPI = null;
    this.equalizerListeners = new Set();
    this._eqEnabled = false;
    this._eqActivePreset = null;
    this._eqCustomPresetKey = null;
    this._eqSubscribed = false;
    this._audioSettings = {
      supported: false,
      crossfadeEnabled: false,
      crossfadeSeconds: 0,
      normalizeVolume: true,
      _source: null,
    };
    this._audioSettingsProbed = false;
    this.gqlRequest = null;
    this.gqlLoader = null;
    this.ops = Object.create(null);
    this._whatsNewDoc = null;
    this._genreVisualCache = new Map();
    this._detailCache = new Map();
    this._detailInFlight = new Map();
    this._lovedTrackCache = new Map();
    this._episodeVideoCache = new Map();
    this._episodeVideoInFlight = new Set();
    this._recentTracksCache = null;
    this.playerListeners = new Set();
    this._playerPollTimer = null;
    this._currentState = null;
    this._volume = 1;
    this._cachedToken = null;
  }

  async init() {
    await this._loadExtractedOps();
    await this._discoverServices();
    this._scanRuntimeForOps();
    this._wirePlayerEvents();
    this._probeAudioSettings().catch(() => {});
    this.ready = true;
    window.__toddifyDebug = () => this.getDiagnostics();
    window.__toddifyVideoDebug = () => this.getVideoDiagnostics();
    return this;
  }

  focusMainWindow() {
    if (!this.focusMainWindowAPI) {
      this.focusMainWindowAPI =
        this._resolveRegistrySymbol("FocusMainWindowAPI") ||
        (typeof this.platform?.getFocusMainWindowAPI === "function"
          ? this.platform.getFocusMainWindowAPI()
          : null);
    }
    let handled = false;
    if (this.focusMainWindowAPI && typeof this.focusMainWindowAPI.focusMainWindow === "function") {
      try {
        this.focusMainWindowAPI.focusMainWindow();
        handled = true;
      } catch {
        // fall through to window.focus()
      }
    }
    try {
      window.focus();
    } catch {
      // ignore
    }
    return handled;
  }

  getDiagnostics() {
    const wnDoc = this._findWhatsNewDoc();
    return {
      hasPlatform: Boolean(this.platform),
      hasRegistry: Boolean(this.registry),
      hasPlayerAPI: Boolean(this.playerAPI),
      hasPlaybackAPI: Boolean(this.playbackAPI),
      hasPlaylistAPI: Boolean(this.playlistAPI),
      hasRecentsAPI: Boolean(this.recentsAPI),
      hasLibraryAPI: Boolean(this.libraryAPI),
      hasRootlistAPI: Boolean(this.rootlistAPI),
      hasLikedSongsUri: Boolean(this._resolveLikedSongsUri(false)),
      hasFocusMainWindowAPI: Boolean(this.focusMainWindowAPI),
      hasVideoAPI: Boolean(this.getVideoAPI()),
      hasAuthAPI: Boolean(this.authAPI),
      hasCosmos: Boolean(this.cosmos),
      hasGqlRequest: Boolean(this.gqlRequest),
      hasGqlLoader: Boolean(this.gqlLoader),
      hasCapturedAuth: Boolean(window.__toddifyNet?.authHeader),
      hasCapturedHome: Boolean(window.__toddifyNet?.lastHomeData),
      hasCapturedWhatsNew: Boolean(window.__toddifyNet?.lastWhatsNewData),
      whatsNewOpName: wnDoc?.name || window.__toddifyNet?.whatsNewOpName || null,
      detailCacheSize: this._detailCache.size,
      opsCount: Object.keys(this.ops).length,
      knownKeyOps: ["whatsNewFeedItems", "home", "browseAll", "browsePage", "searchDesktop", "queryArtistOverview", "getAlbum", "getAlbumNameAndTracks", "fetchPlaylist"].filter(
        (k) => Boolean(this.ops[k] || window.__toddifyNet?.ops?.[k])
      ),
    };
  }

  async _loadExtractedOps() {
    if (typeof EXTRACTED_GQL_OPS !== "undefined" && EXTRACTED_GQL_OPS) {
      for (const [name, info] of Object.entries(EXTRACTED_GQL_OPS)) {
        this.ops[name] = info;
      }
      return;
    }
    try {
      const res = await fetch("/toddify/graphql-ops.json");
      if (res.ok) {
        const json = await res.json();
        for (const [name, info] of Object.entries(json)) {
          this.ops[name] = info;
        }
      }
    } catch {
      // Non-fatal
    }
  }

  _registerOpFromValue(val) {
    if (!val || typeof val !== "object") return;
    const name = val.name;
    const hash = val.sha256Hash;
    if (typeof name === "string" && typeof hash === "string" && hash.length === 64) {
      const opType = val.operation || "query";
      this.ops[name] = { operation: opType, sha256Hash: hash, doc: val };
      if (
        !this._whatsNewDoc &&
        opType !== "mutation" &&
        /whatsnew/i.test(name) &&
        !/update|mark|seen/i.test(name)
      ) {
        this._whatsNewDoc = val;
      }
    }
  }

  _scanRuntimeForOps() {
    // 1. Check Spotify's snapshot module 8164 (imported by dwp-whats-new-feed.js as f.lo)
    const wnMod = safeRequire(8164);
    if (wnMod && typeof wnMod === "object") {
      if (wnMod.lo && typeof wnMod.lo.sha256Hash === "string" && wnMod.lo.sha256Hash.length === 64) {
        this._whatsNewDoc = wnMod.lo;
      }
      for (const k of Object.keys(wnMod)) {
        try {
          const v = wnMod[k];
          this._registerOpFromValue(v);
          if (
            !this._whatsNewDoc &&
            v &&
            typeof v === "object" &&
            v.operation !== "mutation" &&
            typeof v.sha256Hash === "string" &&
            v.sha256Hash.length === 64
          ) {
            this._whatsNewDoc = v;
          }
        } catch {
          // ignore
        }
      }
    }

    // 2. Scan all loaded webpack cache exports for GraphQL document objects
    const cache = window.__toddifyRuntime?.cache;
    if (!cache) return;
    for (const id of Object.keys(cache)) {
      const exp = cache[id]?.exports;
      if (!exp || (typeof exp !== "object" && typeof exp !== "function")) continue;
      this._registerOpFromValue(exp);
      let keys;
      try {
        keys = Object.keys(exp);
      } catch {
        continue;
      }
      for (const k of keys) {
        try {
          this._registerOpFromValue(exp[k]);
        } catch {
          // ignore
        }
      }
    }
  }

  _findWhatsNewDoc() {
    if (this._whatsNewDoc?.sha256Hash) return this._whatsNewDoc;
    this._scanRuntimeForOps();
    if (this._whatsNewDoc?.sha256Hash) return this._whatsNewDoc;

    // Check any registered op matching whatsNew (query)
    for (const [name, info] of Object.entries(this.ops)) {
      if (
        info?.sha256Hash &&
        info.operation !== "mutation" &&
        /whatsnew/i.test(name) &&
        !/update|mark|seen/i.test(name)
      ) {
        const doc = this._buildGqlDoc(name, info);
        this._whatsNewDoc = doc;
        return doc;
      }
    }

    // Check passively captured Pathfinder ops from early-hook.js
    const netOps = window.__toddifyNet?.ops || {};
    const preferred = window.__toddifyNet?.whatsNewOpName;
    if (preferred && netOps[preferred]?.sha256Hash) {
      const doc = this._buildGqlDoc(preferred, {
        operation: "query",
        sha256Hash: netOps[preferred].sha256Hash,
      });
      this._whatsNewDoc = doc;
      return doc;
    }
    for (const [name, info] of Object.entries(netOps)) {
      if (info?.sha256Hash && /whatsnew/i.test(name) && !/update|mark|seen/i.test(name)) {
        const doc = this._buildGqlDoc(name, { operation: "query", sha256Hash: info.sha256Hash });
        this._whatsNewDoc = doc;
        return doc;
      }
    }
    return null;
  }

  _inspectObject(obj, seen, depth = 0) {
    if (!obj || typeof obj !== "object" || seen.has(obj) || depth > 3) return;
    seen.add(obj);

    // Platform
    if (!this.platform && typeof obj.getPlayerAPI === "function") {
      this.platform = obj;
    }
    // Service Registry (DI container used across Spotify 1.3.x — probe resolve() directly so private fields don't hide it)
    if (!this.registry && typeof obj.resolve === "function") {
      let isDiRegistry =
        typeof obj.resolveAll === "function" ||
        Boolean(obj._map || obj._services || obj.services || obj._registry);
      if (!isDiRegistry) {
        try {
          const probe =
            obj.resolve(Symbol.for("PlaylistAPI")) ||
            obj.resolve(Symbol.for("PlayerAPI")) ||
            obj.resolve(Symbol.for("LibraryAPI"));
          if (probe && typeof probe === "object") {
            isDiRegistry = true;
          }
        } catch {
          // not Spotify's DI registry
        }
      }
      if (isDiRegistry) {
        this.registry = obj;
      }
    }

    // VideoContainerService (unique fingerprint: createContainerRef)
    if (!this.videoContainerService && typeof obj.createContainerRef === "function") {
      this.videoContainerService = obj;
    }
    // VideoAPI (unique fingerprint: setIsVideoVisible + setWindow)
    if (
      !this.videoAPI &&
      typeof obj.setIsVideoVisible === "function" &&
      typeof obj.setWindow === "function"
    ) {
      this.videoAPI = obj;
    }
    // PlayerAPI
    if (
      !this.playerAPI &&
      typeof obj.getState === "function" &&
      typeof obj.skipToNext === "function" &&
      typeof obj.pause === "function"
    ) {
      this.playerAPI = obj;
    }
    // PlaybackAPI (volume)
    if (!this.playbackAPI && typeof obj.setVolume === "function" && typeof obj.getVolume === "function") {
      this.playbackAPI = obj;
    }
    // PlaylistAPI (handles all playlists including Spotify Radio & editorial mixes; exclude ShowAPI/RootlistAPI)
    if (
      !this.playlistAPI &&
      typeof obj.getMetadata === "function" &&
      typeof obj.getContents === "function" &&
      (typeof obj.getPlaylist === "function" || typeof obj.resync === "function") &&
      typeof obj.createFolder !== "function" &&
      typeof obj.getEpisodeOrChapter !== "function"
    ) {
      this.playlistAPI = obj;
    }
    // ShowAPI (podcasts & audiobooks metadata, episodes, chapters)
    if (
      !this.showAPI &&
      typeof obj.getMetadata === "function" &&
      typeof obj.getContents === "function" &&
      typeof obj.getEpisodeOrChapter === "function"
    ) {
      this.showAPI = obj;
    }
    // RecentsAPI
    if (
      !this.recentsAPI &&
      typeof obj.getContents === "function" &&
      typeof obj.getCapabilities === "function" &&
      typeof obj.getMetadata !== "function" &&
      typeof obj.getTracks !== "function"
    ) {
      this.recentsAPI = obj;
    }
    // LibraryAPI
    if (!this.libraryAPI && typeof obj.getTracks === "function" && typeof obj.add === "function") {
      this.libraryAPI = obj;
    }
    // RootlistAPI
    if (
      !this.rootlistAPI &&
      typeof obj.getContents === "function" &&
      (typeof obj.createPlaylist === "function" || typeof obj.createFolder === "function")
    ) {
      this.rootlistAPI = obj;
    }
    // AuthorizationAPI (Spotify 1.3 uses getToken({ preferCached: true }) AND/OR getState().token.accessToken)
    if (
      !this.authAPI &&
      (typeof obj.getToken === "function" ||
        typeof obj.getAccessToken === "function" ||
        (typeof obj.getState === "function" &&
          (() => {
            try {
              const s = obj.getState();
              return Boolean(s?.token?.accessToken || s?.accessToken);
            } catch {
              return false;
            }
          })()))
    ) {
      this.authAPI = obj;
    }
    // EqualizerAPI (Spotify 1.3 desktop native equalizer)
    if (
      !this.equalizerAPI &&
      typeof obj.setFilterGain === "function" &&
      typeof obj.setEnabledState === "function" &&
      typeof obj.getActivePreset === "function"
    ) {
      this.equalizerAPI = obj;
    }

    // CosmosAsync
    if (
      !this.cosmos &&
      typeof obj.get === "function" &&
      typeof obj.post === "function" &&
      typeof obj.sub === "function"
    ) {
      this.cosmos = obj;
    }
    // PreferencesAPI (Spotify desktop audio/app preferences)
    if (
      !this.preferencesAPI &&
      typeof obj.get === "function" &&
      typeof obj.set === "function" &&
      typeof obj.post !== "function" &&
      (typeof obj.sub === "function" || typeof obj.getEntries === "function")
    ) {
      this.preferencesAPI = obj;
    }
    // GraphQL request runner (React Context { request })
    if (!this.gqlRequest && typeof obj.request === "function" && !obj.getState && !obj.play) {
      this.gqlRequest = obj.request.bind(obj);
    }
    if (!this.gqlLoader && typeof obj.query === "function" && typeof obj.mutate === "function") {
      this.gqlLoader = obj;
    }

    // If this object is a Map/Set (e.g. inside Registry), inspect its values!
    if (obj instanceof Map) {
      let i = 0;
      for (const v of obj.values()) {
        if (i++ > 200) break;
        if (v && typeof v === "object") {
          this._inspectObject(v, seen, depth + 1);
          if (v.instance && typeof v.instance === "object") {
            this._inspectObject(v.instance, seen, depth + 1);
          }
        }
      }
      return;
    }

    // Shallowly inspect internal maps / properties on Platform or Registry
    if (depth < 2 && (obj === this.registry || obj === this.platform)) {
      for (const k of Object.keys(obj)) {
        try {
          const sub = obj[k];
          if (sub && typeof sub === "object") this._inspectObject(sub, seen, depth + 1);
        } catch {
          // ignore
        }
      }
    }
  }

  _walkReactTree(rootEl, seenObj) {
    if (!rootEl) return;
    const fiberKey = Object.keys(rootEl).find(
      (k) => k.startsWith("__reactContainer$") || k.startsWith("__reactFiber$")
    );
    if (!fiberKey) return;

    const stack = [rootEl[fiberKey]];
    let visited = 0;

    while (stack.length && visited < 6000) {
      const node = stack.pop();
      if (!node) continue;
      visited++;

      const val = node.memoizedProps?.value;
      if (val && typeof val === "object") {
        this._inspectObject(val, seenObj, 0);
        for (const k of Object.keys(val)) {
          try {
            const sub = val[k];
            if (sub && typeof sub === "object") this._inspectObject(sub, seenObj, 1);
          } catch {
            // ignore
          }
        }
      }

      if (node.child) stack.push(node.child);
      if (node.sibling) stack.push(node.sibling);
    }
  }

  _resolveRegistrySymbol(name) {
    if (!this.registry || typeof this.registry.resolve !== "function") return null;
    try {
      return this.registry.resolve(Symbol.for(name)) || null;
    } catch {
      return null;
    }
  }

  _hydrateFromRegistryAndPlatform() {
    const p = this.platform;
    const tryCall = (fnName) => {
      if (!p) return null;
      try {
        return typeof p[fnName] === "function" ? p[fnName]() : p[fnName] || null;
      } catch {
        return null;
      }
    };

    // 0. Grab Registry from Platform or React Context cache FIRST before resolving DI symbols
    if (!this.registry && p) {
      this.registry = tryCall("getRegistry") || p.Registry || null;
    }
    if (!this.registry && window.__toddifyRuntime?.cache) {
      const cache = window.__toddifyRuntime.cache;
      const seenCtx = new Set();
      for (const id of Object.keys(cache)) {
        const exp = cache[id]?.exports;
        if (!exp || typeof exp !== "object") continue;
        const candidates = [exp];
        try {
          for (const k of Object.keys(exp)) candidates.push(exp[k]);
        } catch {
          // ignore
        }
        for (const c of candidates) {
          if (!c || typeof c !== "object") continue;
          const cur = c._currentValue ?? c._currentValue2;
          if (cur && typeof cur === "object") {
            this._inspectObject(cur, seenCtx, 0);
          }
          if (this.registry && this.playlistAPI) break;
        }
        if (this.registry && this.playlistAPI) break;
      }
    }

    // 1. Hydrate from Registry using Spotify 1.3's Symbol.for(...) DI tokens
    if (this.registry && typeof this.registry.resolve === "function") {
      if (!this.playerAPI) this.playerAPI = this._resolveRegistrySymbol("PlayerAPI");
      if (!this.playbackAPI) this.playbackAPI = this._resolveRegistrySymbol("PlaybackAPI");
      if (!this.playlistAPI) this.playlistAPI = this._resolveRegistrySymbol("PlaylistAPI");
      if (!this.showAPI) this.showAPI = this._resolveRegistrySymbol("ShowAPI");
      if (!this.libraryAPI) this.libraryAPI = this._resolveRegistrySymbol("LibraryAPI");
      if (!this.rootlistAPI) this.rootlistAPI = this._resolveRegistrySymbol("RootlistAPI");
      if (!this.followAPI) this.followAPI = this._resolveRegistrySymbol("FollowAPI");
      if (!this.preferencesAPI) this.preferencesAPI = this._resolveRegistrySymbol("PreferencesAPI");
      if (!this.userAPI) this.userAPI = this._resolveRegistrySymbol("UserAPI");
      if (!this.authAPI) this.authAPI = this._resolveRegistrySymbol("AuthorizationAPI");
      if (!this.likedSongsUri) this.likedSongsUri = this._resolveRegistrySymbol("LibraryLikedSongsUri");
      if (!this.recentsAPI) this.recentsAPI = this._resolveRegistrySymbol("RecentsAPI");
      if (!this.recentlyPlayedAPI) this.recentlyPlayedAPI = this._resolveRegistrySymbol("RecentlyPlayedAPI");
      if (!this.focusMainWindowAPI) this.focusMainWindowAPI = this._resolveRegistrySymbol("FocusMainWindowAPI");
      if (!this.videoAPI) this.videoAPI = this._resolveRegistrySymbol("VideoAPI");

      // Module 56326 exports RecentlyPlayedAPI symbol (X6) in xpui-routes-recently-played.js
      if (!this.recentlyPlayedAPI) {
        const rpSym = safeRequire(56326);
        if (rpSym) {
          for (const k of Object.keys(rpSym)) {
            try {
              const svc = this.registry.resolve(rpSym[k]);
              if (svc && typeof svc.getContexts === "function") {
                this.recentlyPlayedAPI = svc;
                break;
              }
            } catch {
              // ignore
            }
          }
        }
      }

      // Module 90303 exports RecentsAPI symbol (ts.y) in xpui-routes-recents.js
      if (!this.recentsAPI) {
        const recSym = safeRequire(90303);
        if (recSym) {
          for (const k of Object.keys(recSym)) {
            try {
              const svc = this.registry.resolve(recSym[k]);
              if (svc && typeof svc.getContents === "function") {
                this.recentsAPI = svc;
                break;
              }
            } catch {
              // ignore
            }
          }
        }
      }

      // Module 53908 & 87833 export PlaylistAPI symbols in xpui-routes-playlist.js / 4443.js
      if (!this.playlistAPI) {
        for (const modId of [53908, 87833, 3360]) {
          const mod = safeRequire(modId);
          if (!mod) continue;
          for (const k of Object.keys(mod)) {
            try {
              const val = mod[k];
              if (typeof val === "symbol") {
                const svc = this.registry.resolve(val);
                if (svc && typeof svc.getMetadata === "function" && typeof svc.getContents === "function") {
                  this.playlistAPI = svc;
                  break;
                }
              }
            } catch {
              // ignore
            }
          }
          if (this.playlistAPI) break;
        }
      }

      // Inspect every Map property on registry (values AND Symbol keys!) so unique Symbol(...) DI tokens resolve too
      const seen = new Set();
      const targetKeyRe = /playlist|show|recents|recently|library|rootlist|player|playback|auth|cosmos/i;
      for (const k of Object.keys(this.registry)) {
        try {
          const sub = this.registry[k];
          if (sub && typeof sub === "object") {
            this._inspectObject(sub, seen, 1);
            if (sub instanceof Map) {
              for (const mapKey of sub.keys()) {
                if (typeof mapKey === "symbol" && targetKeyRe.test(mapKey.description || "")) {
                  try {
                    const resolved = this.registry.resolve(mapKey);
                    if (resolved && typeof resolved === "object") {
                      this._inspectObject(resolved, seen, 1);
                    }
                  } catch {
                    // ignore unresolvable/lazy symbols
                  }
                }
              }
            }
          }
        } catch {
          // ignore
        }
      }

      // Last-pass scan of loaded webpack cache for unique Symbol("...Playlist...") tokens
      if (!this.playlistAPI && window.__toddifyRuntime?.cache) {
        const cache = window.__toddifyRuntime.cache;
        for (const id of Object.keys(cache)) {
          const exp = cache[id]?.exports;
          if (!exp || typeof exp !== "object") continue;
          for (const k of Object.keys(exp)) {
            try {
              const v = exp[k];
              if (typeof v === "symbol" && /playlist/i.test(v.description || "")) {
                const svc = this.registry.resolve(v);
                if (svc && typeof svc.getMetadata === "function" && typeof svc.getContents === "function") {
                  this.playlistAPI = svc;
                  break;
                }
              }
            } catch {
              // ignore
            }
          }
          if (this.playlistAPI) break;
        }
      }
    }

    // 2. Hydrate from Platform getters
    if (!p) return;
    this.playerAPI = this.playerAPI || tryCall("getPlayerAPI") || p.PlayerAPI || null;
    this.playbackAPI = this.playbackAPI || tryCall("getPlaybackAPI") || p.PlaybackAPI || null;
    this.playlistAPI = this.playlistAPI || tryCall("getPlaylistAPI") || p.PlaylistAPI || null;
    this.showAPI = this.showAPI || tryCall("getShowAPI") || p.ShowAPI || null;
    this.libraryAPI = this.libraryAPI || tryCall("getLibraryAPI") || p.LibraryAPI || null;
    this.rootlistAPI = this.rootlistAPI || tryCall("getRootlistAPI") || p.RootlistAPI || null;
    this.followAPI = this.followAPI || tryCall("getFollowAPI") || p.FollowAPI || null;
    this.preferencesAPI = this.preferencesAPI || tryCall("getPreferencesAPI") || p.PreferencesAPI || null;
    this.userAPI = this.userAPI || tryCall("getUserAPI") || p.UserAPI || null;
    this.recentsAPI = this.recentsAPI || tryCall("getRecentsAPI") || p.RecentsAPI || null;
    this.recentlyPlayedAPI =
      this.recentlyPlayedAPI || tryCall("getRecentlyPlayedAPI") || p.RecentlyPlayedAPI || null;
    this.authAPI = this.authAPI || tryCall("getAuthorizationAPI") || p.AuthorizationAPI || null;
    this.cosmos = this.cosmos || tryCall("getCosmosAsync") || p.CosmosAsync || null;
    if (!this.gqlLoader) {
      const loader = tryCall("getGraphQLLoader");
      if (loader) {
        if (typeof loader === "function") this.gqlRequest = this.gqlRequest || loader;
        else if (typeof loader.query === "function") this.gqlLoader = loader;
      }
    }
    if (!this.registry) {
      this.registry = tryCall("getRegistry") || p.Registry || null;
    }

    // EqualizerAPI (module 92206 -> G() in xpui-routes-desktop-settings.js)
    if (!this.equalizerAPI) {
      const eqMod = safeRequire(92206);
      if (eqMod) {
        for (const k of Object.keys(eqMod)) {
          try {
            const fn = eqMod[k];
            if (typeof fn === "function") {
              const cand = fn();
              if (
                cand &&
                typeof cand.setFilterGain === "function" &&
                typeof cand.setEnabledState === "function"
              ) {
                this.equalizerAPI = cand;
                break;
              }
            }
          } catch {
            // ignore
          }
        }
      }
    }
    this._wireEqualizerEvents();
  }

  _wireEqualizerEvents() {
    if (!this.equalizerAPI || this._eqSubscribed) return;
    this._eqSubscribed = true;
    try {
      this._eqActivePreset = this.equalizerAPI.getActivePreset?.() || null;
    } catch {
      // ignore
    }
    try {
      this.equalizerAPI.subscribeToEnabledState?.((enabled) => {
        this._eqEnabled = Boolean(enabled);
        this._emitEqualizer();
      });
    } catch {
      // ignore
    }
    try {
      this.equalizerAPI.subscribeToPresetChange?.((preset) => {
        this._eqActivePreset = preset;
        if (preset?.key && preset.key !== "custom" && !String(preset.key).startsWith("custom:")) {
          this._eqCustomPresetKey = null;
        }
        this._emitEqualizer();
      });
    } catch {
      // ignore
    }
  }

  _emitEqualizer() {
    const st = this.getEqualizerState();
    for (const fn of this.equalizerListeners) {
      try {
        fn(st);
      } catch {
        // ignore
      }
    }
  }

  _getBuiltinEqPresets() {
    const mod = safeRequire(72609);
    if (mod?.f && typeof mod.f === "object") {
      return Object.entries(mod.f).map(([key, val]) => ({
        key,
        displayName: val?.displayName || key,
        filters: val?.filters || null,
      }));
    }
    return [
      { key: "flat", displayName: "Flat", gains: [0, 0, 0, 0, 0, 0] },
      { key: "acoustic", displayName: "Acoustic", gains: [4.5, 3.5, 1, 1.5, 3, 2] },
      { key: "bass-booster", displayName: "Bass Booster", gains: [6, 4.5, 1.5, 0, 0, 0] },
      { key: "classical", displayName: "Classical", gains: [4, 2.5, -1, 1, 2.5, 4] },
      { key: "dance", displayName: "Dance", gains: [4.5, 5.5, 2, 0.5, 3.5, 4] },
      { key: "deep", displayName: "Deep", gains: [4.5, 3, 1.5, -1, -2.5, -3] },
      { key: "electronic", displayName: "Electronic", gains: [4.5, 3.5, 0.5, 1.5, 4, 4.5] },
      { key: "hip-hop", displayName: "Hip-Hop", gains: [5.5, 4, 0.5, 1.5, 2.5, 3] },
      { key: "jazz", displayName: "Jazz", gains: [3.5, 2, -1.5, 1.5, 3, 3.5] },
      { key: "lounge", displayName: "Lounge", gains: [-2, 1.5, 3, 2, 0.5, -1] },
      { key: "piano", displayName: "Piano", gains: [2.5, 1.5, 0, 2.5, 3, 2.5] },
      { key: "pop", displayName: "Pop", gains: [-1.5, 2.5, 4, 3, 0.5, -1] },
      { key: "r-and-b", displayName: "R&B", gains: [4.5, 5.5, 1.5, -1, 1.5, 2.5] },
      { key: "rock", displayName: "Rock", gains: [4.5, 3, -1, 1, 3.5, 4.5] },
      { key: "treble-booster", displayName: "Treble Booster", gains: [0, 0, 0, 2, 4.5, 6] },
      { key: "vocal-booster", displayName: "Vocal Booster", gains: [-2, -1, 3.5, 4.5, 2.5, 0] },
    ];
  }

  _loadCustomEqPresets() {
    try {
      const raw = localStorage.getItem(CUSTOM_EQ_PRESETS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((p) => p && typeof p.key === "string" && p.key.startsWith("custom:") && typeof p.displayName === "string")
        .map((p) => ({
          key: p.key,
          displayName: p.displayName,
          filters: p.filters && typeof p.filters === "object" ? p.filters : {},
          isCustom: true,
        }));
    } catch {
      return [];
    }
  }

  _saveCustomEqPresets(list) {
    try {
      localStorage.setItem(CUSTOM_EQ_PRESETS_KEY, JSON.stringify(list));
    } catch {
      // ignore storage quota errors
    }
  }

  saveCustomEqPreset(name) {
    const cleanName = String(name || "").trim();
    if (!cleanName) return null;
    const state = this.getEqualizerState();
    const filtersMap = {};
    for (const f of state.filters) {
      filtersMap[String(f.key)] = Number.isFinite(Number(f.gain)) ? Number(f.gain) : 0;
    }
    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "preset";
    const preset = {
      key: `custom:${slug}-${Date.now().toString(36)}`,
      displayName: cleanName,
      filters: filtersMap,
      isCustom: true,
    };
    const list = this._loadCustomEqPresets();
    list.push(preset);
    this._saveCustomEqPresets(list);
    this._eqCustomPresetKey = preset.key;
    this._eqActivePreset = {
      key: preset.key,
      displayName: preset.displayName,
      filters: state.filters,
    };
    this._emitEqualizer();
    return preset;
  }

  deleteCustomEqPreset(key) {
    if (!key || !String(key).startsWith("custom:")) return false;
    const list = this._loadCustomEqPresets();
    const next = list.filter((p) => p.key !== key);
    if (next.length === list.length) return false;
    this._saveCustomEqPresets(next);
    if (this._eqCustomPresetKey === key) {
      this._eqCustomPresetKey = null;
      const cur = this.getEqualizerState();
      this._eqActivePreset = {
        key: "custom",
        displayName: "Custom",
        filters: cur.filters,
      };
    }
    this._emitEqualizer();
    return true;
  }

  getEqualizerState() {
    if (!this.equalizerAPI) this._hydrateFromRegistryAndPlatform();
    const defaultFilters = [
      { key: "60", frequency: 60, gain: 0 },
      { key: "150", frequency: 150, gain: 0 },
      { key: "400", frequency: 400, gain: 0 },
      { key: "1000", frequency: 1000, gain: 0 },
      { key: "2400", frequency: 2400, gain: 0 },
      { key: "15000", frequency: 15000, gain: 0 },
    ];

    let active = this._eqActivePreset;
    if (this.equalizerAPI && typeof this.equalizerAPI.getActivePreset === "function") {
      try {
        active = this.equalizerAPI.getActivePreset() || active;
        this._eqActivePreset = active;
      } catch {
        // ignore
      }
    }

    const filters =
      Array.isArray(active?.filters) && active.filters.length
        ? active.filters.map((f, idx) => ({
            key: f.key ?? String(f.frequency ?? idx),
            frequency: Number(f.frequency) || defaultFilters[idx]?.frequency || 0,
            gain: Number.isFinite(Number(f.gain)) ? Number(f.gain) : 0,
          }))
        : defaultFilters;

    const customPresets = this._loadCustomEqPresets();
    const activeCustom = this._eqCustomPresetKey
      ? customPresets.find((p) => p.key === this._eqCustomPresetKey) || null
      : null;

    return {
      supported: Boolean(this.equalizerAPI),
      enabled: Boolean(this._eqEnabled),
      activePresetKey: activeCustom ? activeCustom.key : active?.key || "flat",
      activePresetName: activeCustom ? activeCustom.displayName : active?.displayName || active?.key || "Flat",
      activePresetIsCustom: Boolean(activeCustom),
      filters,
      presets: [...this._getBuiltinEqPresets(), ...customPresets],
    };
  }

  subscribeEqualizer(fn) {
    this.equalizerListeners.add(fn);
    fn(this.getEqualizerState());
    return () => this.equalizerListeners.delete(fn);
  }

  setEqualizerEnabled(enabled) {
    if (!this.equalizerAPI) this._hydrateFromRegistryAndPlatform();
    this._eqEnabled = Boolean(enabled);
    if (this.equalizerAPI && typeof this.equalizerAPI.setEnabledState === "function") {
      try {
        this.equalizerAPI.setEnabledState(this._eqEnabled);
      } catch {
        // ignore
      }
    }
    this._emitEqualizer();
  }

  setEqualizerBand(key, gain) {
    if (!this.equalizerAPI) this._hydrateFromRegistryAndPlatform();
    const clamped = Math.max(-12, Math.min(12, Math.round(Number(gain) * 10) / 10));
    if (!this._eqEnabled) this.setEqualizerEnabled(true);
    if (this.equalizerAPI && typeof this.equalizerAPI.setFilterGain === "function") {
      try {
        this.equalizerAPI.setFilterGain(key, clamped);
      } catch {
        // ignore
      }
    }
    const cur = this.getEqualizerState();
    const nextFilters = cur.filters.map((f) => (String(f.key) === String(key) ? { ...f, gain: clamped } : f));
    const mod = safeRequire(72609);
    if (this.equalizerAPI && typeof this.equalizerAPI.setActivePreset === "function") {
      try {
        const customObj =
          typeof mod?.z === "function"
            ? mod.z(nextFilters.map((f) => f.gain))
            : { key: "custom", displayName: "Custom", filters: nextFilters };
        this.equalizerAPI.setActivePreset(customObj);
      } catch {
        // ignore
      }
    }
    this._eqCustomPresetKey = null;
    this._eqActivePreset = { key: "custom", displayName: "Custom", filters: nextFilters };
    this._emitEqualizer();
  }

  setEqualizerPreset(presetKey) {
    if (!this.equalizerAPI) this._hydrateFromRegistryAndPlatform();
    if (!this._eqEnabled && presetKey !== "flat") this.setEqualizerEnabled(true);
    const mod = safeRequire(72609);

    if (String(presetKey || "").startsWith("custom:")) {
      const customHit = this._loadCustomEqPresets().find((p) => p.key === presetKey);
      if (customHit) {
        const cur = this.getEqualizerState();
        const nextFilters = cur.filters.map((f) => {
          const rawGain =
            customHit.filters[String(f.key)] ??
            customHit.filters[String(f.frequency)] ??
            0;
          const clamped = Math.max(-12, Math.min(12, Math.round(Number(rawGain) * 10) / 10));
          return { ...f, gain: Number.isFinite(clamped) ? clamped : 0 };
        });
        if (this.equalizerAPI && typeof this.equalizerAPI.setFilterGain === "function") {
          for (const f of nextFilters) {
            try {
              this.equalizerAPI.setFilterGain(f.key, f.gain);
            } catch {
              // ignore
            }
          }
        }
        if (this.equalizerAPI && typeof this.equalizerAPI.setActivePreset === "function") {
          try {
            const customObj =
              typeof mod?.z === "function"
                ? mod.z(nextFilters.map((f) => f.gain))
                : { key: "custom", displayName: "Custom", filters: nextFilters };
            this.equalizerAPI.setActivePreset(customObj);
          } catch {
            // ignore
          }
        }
        this._eqCustomPresetKey = customHit.key;
        this._eqActivePreset = {
          key: customHit.key,
          displayName: customHit.displayName,
          filters: nextFilters,
        };
        this._emitEqualizer();
        return;
      }
    }

    this._eqCustomPresetKey = null;
    if (this.equalizerAPI && typeof this.equalizerAPI.setActivePreset === "function") {
      try {
        if (mod?.f && presetKey in mod.f) {
          this.equalizerAPI.setActivePreset(presetKey);
          this._eqActivePreset = this.equalizerAPI.getActivePreset?.() || mod.f[presetKey];
          this._emitEqualizer();
          return;
        }
      } catch {
        // fall through to manual band setting
      }
    }
    const presets = this._getBuiltinEqPresets();
    const hit = presets.find((p) => p.key === presetKey);
    const cur = this.getEqualizerState();
    const nextFilters = cur.filters.map((f, idx) => ({
      ...f,
      gain: hit?.gains?.[idx] ?? hit?.filters?.[idx]?.gain ?? 0,
    }));
    if (this.equalizerAPI && typeof this.equalizerAPI.setFilterGain === "function") {
      for (const f of nextFilters) {
        try {
          this.equalizerAPI.setFilterGain(f.key, f.gain);
        } catch {
          // ignore
        }
      }
    }
    this._eqActivePreset = {
      key: hit?.key || presetKey,
      displayName: hit?.displayName || presetKey,
      filters: nextFilters,
    };
    this._emitEqualizer();
  }

  resetEqualizer() {
    this.setEqualizerPreset("flat");
  }

  _extractPrefValue(entry) {
    if (entry === null || entry === undefined) return undefined;
    if (typeof entry === "boolean" || typeof entry === "number" || typeof entry === "string") {
      return entry;
    }
    if (typeof entry === "object") {
      if (typeof entry.value !== "undefined") return entry.value;
      if (typeof entry.bool === "boolean") return entry.bool;
      if (typeof entry.number === "number") return entry.number;
      if (typeof entry.string === "string") return entry.string;
    }
    return undefined;
  }

  async _probeAudioSettings() {
    this._audioSettingsProbed = true;
    if (!this.preferencesAPI || !this.cosmos) {
      this._hydrateFromRegistryAndPlatform();
    }

    // 1. Try PreferencesAPI if exposed in Spotify's DI registry / Platform
    if (this.preferencesAPI && typeof this.preferencesAPI.get === "function") {
      try {
        const [cfRaw, cfTimeRaw, normRaw] = await Promise.all([
          Promise.resolve(this.preferencesAPI.get("audio.crossfade_v2")).catch(() => undefined),
          Promise.resolve(this.preferencesAPI.get("audio.crossfade.time_v2")).catch(() => undefined),
          Promise.resolve(this.preferencesAPI.get("audio.normalize_v2")).catch(() => undefined),
        ]);
        const cfVal = this._extractPrefValue(cfRaw);
        const cfTimeVal = this._extractPrefValue(cfTimeRaw);
        const normVal = this._extractPrefValue(normRaw);
        if (cfVal !== undefined || cfTimeVal !== undefined || normVal !== undefined) {
          this._audioSettings = {
            supported: true,
            crossfadeEnabled: Boolean(cfVal),
            crossfadeSeconds:
              typeof cfTimeVal === "number"
                ? Math.max(0, Math.min(12, Math.round(cfTimeVal > 100 ? cfTimeVal / 1000 : cfTimeVal)))
                : 0,
            normalizeVolume: normVal !== undefined ? Boolean(normVal) : true,
            _source: "preferences",
          };
          this._emitEqualizer();
          return this.getAudioSettings();
        }
      } catch {
        // fall through to Cosmos
      }
    }

    // 2. Try Spotify's internal Cosmos prefs endpoint (sp://prefs/v1)
    if (this.cosmos && typeof this.cosmos.get === "function") {
      try {
        const res = await this.cosmos.get("sp://prefs/v1");
        let body = res?.body ?? res;
        if (typeof body === "string") {
          try {
            body = JSON.parse(body);
          } catch {
            body = null;
          }
        }
        const entries = body?.entries || body;
        if (entries && typeof entries === "object") {
          const cfVal = this._extractPrefValue(entries["audio.crossfade_v2"]);
          const cfTimeVal = this._extractPrefValue(entries["audio.crossfade.time_v2"]);
          const normVal = this._extractPrefValue(entries["audio.normalize_v2"]);
          if (cfVal !== undefined || cfTimeVal !== undefined || normVal !== undefined) {
            this._audioSettings = {
              supported: true,
              crossfadeEnabled: Boolean(cfVal),
              crossfadeSeconds:
                typeof cfTimeVal === "number"
                  ? Math.max(0, Math.min(12, Math.round(cfTimeVal > 100 ? cfTimeVal / 1000 : cfTimeVal)))
                  : 0,
              normalizeVolume: normVal !== undefined ? Boolean(normVal) : true,
              _source: "cosmos",
            };
            this._emitEqualizer();
            return this.getAudioSettings();
          }
        }
      } catch {
        // unavailable
      }
    }

    return this.getAudioSettings();
  }

  getAudioSettings() {
    if (!this._audioSettingsProbed) {
      this._probeAudioSettings().catch(() => {});
    }
    return {
      supported: Boolean(this._audioSettings.supported),
      crossfadeEnabled: Boolean(this._audioSettings.crossfadeEnabled),
      crossfadeSeconds: Number(this._audioSettings.crossfadeSeconds) || 0,
      normalizeVolume: Boolean(this._audioSettings.normalizeVolume),
    };
  }

  async setAudioSetting(key, value) {
    if (!this._audioSettingsProbed) {
      await this._probeAudioSettings().catch(() => {});
    }
    if (!this._audioSettings.supported) return;

    let prefKey = "";
    let prefVal;
    let cosmosPayload;

    if (key === "crossfadeEnabled") {
      prefKey = "audio.crossfade_v2";
      prefVal = Boolean(value);
      cosmosPayload = { [prefKey]: { bool: prefVal } };
      this._audioSettings.crossfadeEnabled = prefVal;
    } else if (key === "crossfadeSeconds") {
      const clamped = Math.max(0, Math.min(12, Math.round(Number(value) || 0)));
      prefKey = "audio.crossfade.time_v2";
      prefVal = clamped * 1000;
      cosmosPayload = { [prefKey]: { number: prefVal } };
      this._audioSettings.crossfadeSeconds = clamped;
    } else if (key === "normalizeVolume") {
      prefKey = "audio.normalize_v2";
      prefVal = Boolean(value);
      cosmosPayload = { [prefKey]: { bool: prefVal } };
      this._audioSettings.normalizeVolume = prefVal;
    } else {
      return;
    }

    if (this._audioSettings._source === "preferences" && typeof this.preferencesAPI?.set === "function") {
      try {
        await this.preferencesAPI.set(prefKey, prefVal);
      } catch {
        try {
          await this.preferencesAPI.set({ [prefKey]: prefVal });
        } catch {
          // ignore
        }
      }
    } else if (this._audioSettings._source === "cosmos" && this.cosmos) {
      try {
        if (typeof this.cosmos.post === "function") {
          await this.cosmos.post("sp://prefs/v1", cosmosPayload);
        } else if (typeof this.cosmos.put === "function") {
          await this.cosmos.put("sp://prefs/v1", cosmosPayload);
        }
      } catch {
        // ignore
      }
    }

    this._emitEqualizer();
  }

  async _discoverServices() {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const seenObj = new Set();
      // Walk all candidate React roots (#main, #root, body children)
      const roots = [
        document.getElementById("main"),
        document.getElementById("root"),
        ...Array.from(document.body.children).filter((el) => el.id !== "toddify-root"),
      ].filter(Boolean);

      for (const el of roots) {
        this._walkReactTree(el, seenObj);
      }
      this._hydrateFromRegistryAndPlatform();

      // Also scan webpack module cache
      const cache = window.__toddifyRuntime?.cache;
      if (cache && (!this.playerAPI || !this.platform || !this.playlistAPI || !this.recentsAPI)) {
        for (const id of Object.keys(cache)) {
          const exp = cache[id]?.exports;
          if (!exp || typeof exp !== "object") continue;
          this._inspectObject(exp, seenObj, 0);
          for (const k of Object.keys(exp)) {
            try {
              const sub = exp[k];
              if (sub && typeof sub === "object") this._inspectObject(sub, seenObj, 1);
            } catch {
              // ignore
            }
          }
        }
        this._hydrateFromRegistryAndPlatform();
      }

      if (this.playerAPI && (this.gqlRequest || this.gqlLoader || this.authAPI || window.__toddifyNet?.authHeader)) {
        if (this.recentsAPI || this.playlistAPI || Date.now() > deadline - 6500) break;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  async getAccessToken() {
    if (this.authAPI) {
      try {
        if (typeof this.authAPI.getToken === "function") {
          const res = await this.authAPI.getToken({ preferCached: true });
          const t = typeof res === "string" ? res : res?.accessToken || res?.token?.accessToken;
          if (t) {
            this._cachedToken = t;
            return t;
          }
        }
        if (typeof this.authAPI.getState === "function") {
          const st = this.authAPI.getState();
          const t = st?.token?.accessToken || st?.accessToken;
          if (t) {
            this._cachedToken = t;
            return t;
          }
        }
        if (typeof this.authAPI.getAccessToken === "function") {
          const res = await this.authAPI.getAccessToken();
          const t = typeof res === "string" ? res : res?.accessToken || res?.token?.accessToken;
          if (t) {
            this._cachedToken = t;
            return t;
          }
        }
      } catch {
        // fall through
      }
    }
    const header = window.__toddifyNet?.authHeader;
    if (header && header.startsWith("Bearer ")) {
      this._cachedToken = header.slice("Bearer ".length);
      return this._cachedToken;
    }
    return this._cachedToken;
  }

  async webApi(path, options = {}) {
    const token = await this.getAccessToken();
    if (!token) throw new Error("Spotify session token not ready yet");
    const url = path.startsWith("http") ? path : `${WEB_API_BASE}${path}`;
    const res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
    if (res.status === 204) return null;
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Spotify API ${res.status}: ${txt.slice(0, 140)}`);
    }
    return res.json();
  }

  _buildGqlDoc(operationName, opInfo) {
    if (opInfo.doc) return opInfo.doc;
    // Construct compatible doc object using Spotify's GraphQL doc class (module 29990) when available
    const docMod = safeRequire(29990);
    const DocCtor = docMod?.l || docMod?.default;
    if (typeof DocCtor === "function") {
      try {
        return new DocCtor(operationName, opInfo.operation || "query", opInfo.sha256Hash, null);
      } catch {
        // fall through
      }
    }
    return {
      name: operationName,
      operation: opInfo.operation || "query",
      sha256Hash: opInfo.sha256Hash,
      value: null,
    };
  }

  async _execPathfinderDoc(doc, variables = {}) {
    if (!doc?.sha256Hash || !doc?.name) {
      throw new Error("Invalid GraphQL document");
    }

    const net = window.__toddifyNet;
    if (net) net.internalFetchDepth = (net.internalFetchDepth || 0) + 1;
    try {
      // 1. Prefer Spotify's native internal GraphQL runner (uses CEF/Cosmos transport, zero Web API limits!)
      if (this.gqlRequest) {
        try {
          const res = await this.gqlRequest(doc, variables);
          if (res?.data) return res.data;
        } catch {
          // try gqlLoader / direct Pathfinder fetch below
        }
      }
      if (this.gqlLoader && typeof this.gqlLoader.query === "function") {
        try {
          const res = await this.gqlLoader.query(doc, variables);
          if (res?.data) return res.data;
        } catch {
          // fall through
        }
      }

      // 2. Direct Pathfinder fetch using Spotify's live desktop Bearer + client-token headers
      const token = await this.getAccessToken();
      if (!token) throw new Error("Spotify session token not ready yet");
      const headers = {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "app-platform": "WebPlayer",
      };
      if (window.__toddifyNet?.clientToken) {
        headers["client-token"] = window.__toddifyNet.clientToken;
      }
      if (window.__toddifyNet?.appVersion) {
        headers["spotify-app-version"] = window.__toddifyNet.appVersion;
      }

      const res = await fetch(PATHFINDER_URL, {
        method: "POST",
        headers,
        body: JSON.stringify({
          operationName: doc.name,
          variables,
          extensions: {
            persistedQuery: {
              version: 1,
              sha256Hash: doc.sha256Hash,
            },
          },
        }),
      });
      if (!res.ok) {
        throw new Error(`Pathfinder ${doc.name} failed (${res.status})`);
      }
      const json = await res.json();
      if (json?.errors?.length && !json?.data) {
        throw new Error(json.errors[0]?.message || `Pathfinder ${doc.name} error`);
      }
      return json?.data || null;
    } finally {
      if (net) net.internalFetchDepth = Math.max(0, (net.internalFetchDepth || 1) - 1);
    }
  }

  async pathfinder(operationName, variables = {}) {
    this._scanRuntimeForOps();
    const netOp = window.__toddifyNet?.ops?.[operationName];
    const op = this.ops[operationName] || (netOp ? { sha256Hash: netOp.sha256Hash, operation: "query" } : null);
    if (!op?.sha256Hash) {
      throw new Error(`GraphQL operation "${operationName}" not found`);
    }
    const doc = this._buildGqlDoc(operationName, op);
    return this._execPathfinderDoc(doc, variables);
  }

  _getBrowseIntegration() {
    try {
      const mod = safeRequire(74149);
      if (typeof mod?.fd === "function") return mod.fd();
    } catch {
      // ignore
    }
    return "DESKTOP";
  }

  // ---------- Player State & Controls ----------

  _normalizePlayerState(raw) {
    if (!raw) return null;
    const item = raw.item || raw.track;
    if (!item) return null;
    const meta = item.metadata || {};
    const images = item.images || item.album?.images || [];
    const artists = (item.artists || []).map((a) => ({
      name: a?.name || a?.profile?.name || "",
      uri: a?.uri || a?.link || "",
    }));
    if (!artists.length && (meta.artist_name || meta.artist_uri)) {
      artists.push({
        name: meta.artist_name || "",
        uri: meta.artist_uri || "",
      });
    } else if (artists[0] && !artists[0].uri && meta.artist_uri) {
      artists[0].uri = meta.artist_uri;
    }
    const artistUri = artists[0]?.uri || meta.artist_uri || "";
    const albumName = item.album?.name || meta.album_title || "";
    const albumUri = item.album?.uri || item.album?.link || meta.album_uri || "";
    const contextUri = raw.context?.uri || "";
    const contextName =
      raw.context?.metadata?.context_description ||
      raw.context?.metadata?.title ||
      raw.context?.name ||
      "";
    const duration = item.duration?.milliseconds ?? item.duration_ms ?? raw.duration ?? 0;
    const position = raw.positionAsOfTimestamp ?? raw.position ?? 0;
    const timestamp = raw.timestamp || Date.now();
    const isPaused =
      typeof raw.isPaused === "boolean"
        ? raw.isPaused
        : typeof raw.isPlaying === "boolean"
          ? !raw.isPlaying
          : Boolean(raw.is_paused);
    const rawSpeed = Number(
      raw.speed ?? raw.playbackSpeed ?? raw.playback_speed ?? raw.options?.playback_speed ?? this._playbackSpeed ?? 1
    );
    const speed = Number.isFinite(rawSpeed) && rawSpeed > 0 ? Math.round(rawSpeed * 100) / 100 : 1;
    const livePosition = isPaused
      ? position
      : Math.min(duration, position + Math.max(0, Date.now() - timestamp) * speed);

    let hasVideo = false;
    try {
      const videoHelper = safeRequire(351);
      if (typeof videoHelper?.A3 === "function" && videoHelper.A3(raw)) {
        hasVideo = true;
      }
    } catch {
      // ignore
    }
    if (!hasVideo) {
      const itemMediaType = String(item.mediaType || "").toLowerCase();
      const metaMediaType = String(meta["media.type"] || meta.media_type || "").toLowerCase();
      const metaHasVideoKey = Object.entries(meta).some(([k, v]) => {
        if (!/video|manifest/i.test(k)) return false;
        if (v === true) return true;
        const sv = String(v ?? "").trim().toLowerCase();
        return Boolean(sv && sv !== "false" && sv !== "0" && sv !== "none" && sv !== "audio");
      });
      hasVideo = Boolean(
        itemMediaType === "video" ||
          metaMediaType === "video" ||
          item.hasVideo === true ||
          item.isVideo === true ||
          metaHasVideoKey ||
          item.videoManifestId ||
          (Array.isArray(item.mediaTypes) && item.mediaTypes.some((t) => /video/i.test(String(t))))
      );
    }

    const isEpisode = Boolean(
      String(item.uri || "").includes(":episode:") ||
        String(item.type || "").toLowerCase() === "episode"
    );
    const isSpoken = Boolean(
      isEpisode ||
        String(item.uri || "").includes(":chapter:") ||
        String(item.type || "").toLowerCase() === "chapter" ||
        String(meta.is_audiobook || "").toLowerCase() === "true" ||
        contextUri.includes(":show:") ||
        contextUri.includes(":audiobook:")
    );
    const showUri =
      [item.show?.uri, item.show?.link, albumUri, contextUri].find(
        (u) => typeof u === "string" && (u.includes(":show:") || u.includes(":audiobook:"))
      ) || "";

    if (!hasVideo && item.uri) {
      const cached = this._episodeVideoCache.get(item.uri);
      if (cached === true) {
        hasVideo = true;
      } else if (cached === undefined && isEpisode) {
        this._probeEpisodeVideo(item.uri);
      }
    }

    return {
      uri: item.uri || "",
      name: item.name || "",
      artists,
      artistUri,
      artistText: artists.map((a) => a.name).filter(Boolean).join(", "),
      albumName,
      albumUri,
      showUri,
      image: resolveImageUrl(images),
      contextUri,
      contextName,
      contextImage: resolveImageUrl(raw.context?.metadata?.image_url || ""),
      isPaused,
      isShuffled: Boolean(raw.shuffle ?? raw.options?.shuffling_context),
      repeat: raw.repeat || 0,
      duration,
      position: livePosition,
      positionAsOfTimestamp: position,
      timestamp,
      volume: this._volume,
      speed,
      hasVideo,
      isEpisode,
      isSpoken,
      mediaType: hasVideo ? "video" : String(item.mediaType || "audio").toLowerCase(),
    };
  }

  // ---------- Video Playback Surface & Picture-in-Picture ----------

  _probeEpisodeVideo(uri) {
    if (!uri || this._episodeVideoCache.has(uri) || this._episodeVideoInFlight.has(uri)) return;
    if (!this.showAPI) this._hydrateFromRegistryAndPlatform();
    if (!this.showAPI || typeof this.showAPI.getEpisodeOrChapter !== "function") return;
    this._episodeVideoInFlight.add(uri);
    Promise.resolve(this.showAPI.getEpisodeOrChapter(uri))
      .then((rawEp) => {
        const ep = rawEp?.data || rawEp?.episode || rawEp;
        const mediaTypes = Array.isArray(ep?.mediaTypes) ? ep.mediaTypes : [];
        const hasVideoMediaType = mediaTypes.some((t) => {
          if (typeof t === "number") return t === 2;
          return /video/i.test(String(t || ""));
        });
        const isVideo = Boolean(
          hasVideoMediaType ||
            /video/i.test(String(ep?.mediaType || "")) ||
            ep?.hasVideo === true ||
            ep?.isVideo === true ||
            Boolean(ep?.video) ||
            (Array.isArray(ep?.formats) && ep.formats.some((f) => /video/i.test(String(f)))) ||
            (Array.isArray(ep?.sixteenByNineCoverImages) && ep.sixteenByNineCoverImages.length > 0)
        );
        this._episodeVideoCache.set(uri, isVideo);
        if (isVideo && this._currentState?.uri === uri) {
          this._emitPlayerState();
        }
      })
      .catch(() => {
        this._episodeVideoCache.set(uri, false);
      })
      .finally(() => {
        this._episodeVideoInFlight.delete(uri);
      });
  }

  getVideoAPI() {
    if (!this.videoAPI) {
      this.videoAPI =
        this._resolveRegistrySymbol("VideoAPI") ||
        (typeof this.platform?.getVideoAPI === "function" ? this.platform.getVideoAPI() : null);
    }
    if (!this.videoAPI && this.registry && window.__toddifyRuntime?.cache) {
      const cache = window.__toddifyRuntime.cache;
      for (const id of Object.keys(cache)) {
        const exp = cache[id]?.exports;
        if (!exp || typeof exp !== "object") continue;
        for (const k of Object.keys(exp)) {
          try {
            const val = exp[k];
            if (typeof val === "symbol" && val.description === "VideoAPI") {
              const svc = this.registry.resolve(val);
              if (svc && typeof svc === "object") {
                this.videoAPI = svc;
                return this.videoAPI;
              }
            } else if (
              val &&
              typeof val === "object" &&
              typeof val.setIsVideoVisible === "function" &&
              typeof val.setWindow === "function"
            ) {
              this.videoAPI = val;
              return this.videoAPI;
            }
          } catch {
            // ignore
          }
        }
      }
    }
    return this.videoAPI;
  }

  getVideoContainerService() {
    if (this.videoContainerService) return this.videoContainerService;
    // Try common registry symbol names first
    for (const symName of [
      "VideoContainerAPI",
      "VideoSurfaceAPI",
      "VideoPlayerAPI",
      "VideoPlayerContainerAPI",
      "VideoElementAPI",
    ]) {
      const svc = this._resolveRegistrySymbol(symName);
      if (svc && typeof svc.createContainerRef === "function") {
        this.videoContainerService = svc;
        return svc;
      }
    }
    // Scan loaded webpack modules for any Symbol token that resolves to a service with createContainerRef()
    if (this.registry && typeof this.registry.resolve === "function" && window.__toddifyRuntime?.cache) {
      const cache = window.__toddifyRuntime.cache;
      const triedSymbols = new Set();
      for (const id of Object.keys(cache)) {
        const exp = cache[id]?.exports;
        if (!exp || typeof exp !== "object") continue;
        for (const k of Object.keys(exp)) {
          let val;
          try {
            val = exp[k];
          } catch {
            continue;
          }
          if (typeof val === "symbol" && !triedSymbols.has(val)) {
            triedSymbols.add(val);
            try {
              const svc = this.registry.resolve(val);
              if (svc && typeof svc === "object" && typeof svc.createContainerRef === "function") {
                this.videoContainerService = svc;
                return svc;
              }
            } catch {
              // ignore
            }
          } else if (val && typeof val === "object" && typeof val.createContainerRef === "function") {
            this.videoContainerService = val;
            return val;
          }
        }
      }
    }
    return this.videoContainerService;
  }

  _installVideoVisibilityGuard(api) {
    if (!api || typeof api.setIsVideoVisible !== "function") return;
    if (api.__toddifyGuarded) return;
    const orig = api.setIsVideoVisible.bind(api);
    this._origSetIsVideoVisible = orig;
    api.setIsVideoVisible = (visible) => {
      if (this._forceVideoVisible && !visible) {
        return orig(true);
      }
      return orig(visible);
    };
    api.__toddifyGuarded = true;
  }

  _resolveVideoAttachMethods(api) {
    if (!api) return [];
    const skip = new Set([
      "setWindow",
      "setIsVideoVisible",
      "reportVideoMode",
      "setPip",
      "setQuality",
      "getEvents",
      "getCapabilities",
      "detach",
      "detachElement",
      "unmount",
      "removeElement",
    ]);
    const found = [];

    // 1. Inspect Spotify's own useVideoContainerRef hook (module 83619) for the exact method name
    try {
      const mod = safeRequire(83619);
      const hookFn = mod?.y || (typeof mod === "function" ? mod : null);
      if (typeof hookFn === "function") {
        const src = Function.prototype.toString.call(hookFn);
        const re = /\.([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(/g;
        let m;
        while ((m = re.exec(src)) !== null) {
          const name = m[1];
          if (!skip.has(name) && typeof api[name] === "function" && !found.includes(name)) {
            found.push(name);
          }
        }
      }
    } catch {
      // ignore
    }

    // 2. Known candidate names
    const candidates = [
      "setContainerElement",
      "attachVideoElement",
      "attachElement",
      "setContainer",
      "mountContainer",
      "registerContainer",
      "attachContainer",
      "setElement",
      "mount",
      "attach",
      "setVideoContainer",
      "setTargetElement",
    ];
    for (const name of candidates) {
      if (!skip.has(name) && typeof api[name] === "function" && !found.includes(name)) {
        found.push(name);
      }
    }

    // 3. Any prototype/own method matching container/element/mount/attach
    try {
      const allMethods = new Set([
        ...Object.getOwnPropertyNames(Object.getPrototypeOf(api) || {}),
        ...Object.keys(api),
      ]);
      for (const name of allMethods) {
        if (
          !skip.has(name) &&
          !found.includes(name) &&
          typeof api[name] === "function" &&
          /^(?:attach|mount|bind|register|set)(?:Video)?(?:Container|Element|Target|Node|Host)/i.test(name)
        ) {
          found.push(name);
        }
      }
    } catch {
      // ignore
    }

    return found;
  }

  _extractVideoFromObject(obj, depth = 0, seen = new Set()) {
    if (!obj || typeof obj !== "object" || seen.has(obj) || depth > 2) return null;
    seen.add(obj);
    if (obj.tagName === "VIDEO" && typeof obj.play === "function") return obj;
    const directKeys = ["videoElement", "_videoElement", "element", "_element", "video", "_video"];
    for (const key of directKeys) {
      try {
        const v = obj[key];
        if (v && typeof v === "object" && v.tagName === "VIDEO") return v;
      } catch {
        // ignore getter errors
      }
    }
    if (typeof obj.getVideoElement === "function") {
      try {
        const v = obj.getVideoElement();
        if (v && v.tagName === "VIDEO") return v;
      } catch {
        // ignore
      }
    }
    if (depth < 2) {
      const subKeys = ["_player", "player", "_betamaxPlayer", "betamaxPlayer", "_videoPlayer", "videoPlayer", "_session", "_playbackSession", "playbackSession"];
      for (const key of subKeys) {
        try {
          const sub = obj[key];
          if (sub && typeof sub === "object") {
            const hit = this._extractVideoFromObject(sub, depth + 1, seen);
            if (hit) return hit;
          }
        } catch {
          // ignore
        }
      }
    }
    return null;
  }

  _findVideoElement(extraDoc = null) {
    const api = this.getVideoAPI();
    const fromApi = this._extractVideoFromObject(api);
    if (fromApi) return fromApi;

    const docs = [extraDoc, document].filter(Boolean);
    const candidates = [];
    for (const d of docs) {
      try {
        const list = d.querySelectorAll('.VideoPlayer__container video, [data-video-container] video, #main video, video');
        for (const el of list) {
          if (el && el.tagName === "VIDEO" && !candidates.includes(el)) {
            candidates.push(el);
          }
        }
      } catch {
        // ignore
      }
    }
    if (!candidates.length) return null;
    const active =
      candidates.find((v) => v.readyState > 0 || v.currentSrc || v.src || v.srcObject) ||
      candidates[0];
    return active || null;
  }

  getVideoDiagnostics() {
    const api = this.getVideoAPI();
    const videoEl = this._findVideoElement();
    const apiMethods = api
      ? Object.getOwnPropertyNames(Object.getPrototypeOf(api) || {})
          .concat(Object.keys(api))
          .filter((k) => typeof api[k] === "function")
      : [];
    return {
      hasVideoAPI: Boolean(api),
      hasContainerSvc: Boolean(this.getVideoContainerService()),
      apiMethods: [...new Set(apiMethods)].sort(),
      hasVideoInState: Boolean(this._currentState?.hasVideo),
      mediaType: this._currentState?.mediaType || null,
      foundVideoElement: Boolean(videoEl),
      videoReadyState: videoEl?.readyState ?? null,
      videoWidth: videoEl?.videoWidth ?? null,
      videoHeight: videoEl?.videoHeight ?? null,
      attached: Boolean(this._attachedVideo?.videoEl || this._activeContainerRefFn),
    };
  }

  async attachVideoToContainer(containerEl, targetWin = window) {
    if (!containerEl) return { ok: false, videoEl: null };
    const api = this.getVideoAPI();
    const targetDoc = containerEl.ownerDocument || targetWin?.document || document;

    this._forceVideoVisible = true;
    this._installVideoVisibilityGuard(api);

    try {
      containerEl.classList.add("VideoPlayer__container");
      containerEl.setAttribute("data-video-container", "true");
      containerEl.setAttribute("data-testid", "video-player-document-pip");
    } catch {
      // ignore
    }

    try {
      if (api && typeof api.setWindow === "function" && targetWin) {
        api.setWindow(targetWin);
      }
    } catch {
      // ignore
    }
    try {
      if (api && typeof api.setIsVideoVisible === "function") {
        api.setIsVideoVisible(true);
      }
    } catch {
      // ignore
    }
    try {
      if (api && typeof api.reportVideoMode === "function") {
        api.reportVideoMode(targetWin && targetWin !== window ? "documentPip" : "npv");
      }
    } catch {
      // ignore
    }
    try {
      if (api && typeof api.setVideoSurface === "function") {
        api.setVideoSurface(targetWin && targetWin !== window ? "documentPip" : "npv");
      }
    } catch {
      // ignore
    }

    // Mount via Spotify's native createContainerRef() service (the exact hook used by Spotify's own PiP)
    const containerSvc = this.getVideoContainerService();
    if (containerSvc && typeof containerSvc.createContainerRef === "function") {
      try {
        if (typeof this._activeContainerRefFn === "function") {
          try {
            this._activeContainerRefFn(null);
          } catch {
            // ignore
          }
        }
        const refFn = containerSvc.createContainerRef();
        if (typeof refFn === "function") {
          refFn(containerEl);
          this._activeContainerRefFn = refFn;
        }
      } catch {
        // fall through to direct DOM lookup
      }
    }

    // Wait briefly for Spotify's <video> element to appear if it is initializing
    let videoEl = containerEl.querySelector("video") || this._findVideoElement(targetDoc);
    if (!videoEl) {
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 125));
        videoEl = containerEl.querySelector("video") || this._findVideoElement(targetDoc);
        if (videoEl) break;
      }
    }

    if (!videoEl) {
      return { ok: false, videoEl: null };
    }

    if (!containerEl.contains(videoEl)) {
      const prevHome =
        this._attachedVideo?.videoEl === videoEl
          ? {
              originalParent: this._attachedVideo.originalParent,
              originalNextSibling: this._attachedVideo.originalNextSibling,
              originalStyle: this._attachedVideo.originalStyle,
            }
          : {
              originalParent: videoEl.parentNode || null,
              originalNextSibling: videoEl.nextSibling || null,
              originalStyle: videoEl.getAttribute("style"),
            };

      try {
        if (targetDoc && videoEl.ownerDocument !== targetDoc && typeof targetDoc.adoptNode === "function") {
          targetDoc.adoptNode(videoEl);
        }
        containerEl.appendChild(videoEl);
      } catch {
        return { ok: false, videoEl };
      }

      this._attachedVideo = {
        ...prevHome,
        videoEl,
        containerEl,
        targetWin,
        movedByToddify: true,
      };
    } else if (!this._attachedVideo || this._attachedVideo.videoEl !== videoEl) {
      this._attachedVideo = {
        ...(this._attachedVideo || {}),
        videoEl,
        containerEl,
        targetWin,
        movedByToddify: false,
      };
    }

    // Ensure the video element is visible and playing if Spotify is not paused
    try {
      videoEl.style.visibility = "visible";
      videoEl.style.opacity = "1";
      videoEl.style.display = "block";
      videoEl.style.width = "100%";
      videoEl.style.height = "100%";
      videoEl.style.objectFit = "contain";
      if (!this._currentState?.isPaused && videoEl.paused && typeof videoEl.play === "function") {
        videoEl.play().catch(() => {});
      }
    } catch {
      // ignore
    }

    return { ok: true, videoEl };
  }

  detachVideo() {
    this._forceVideoVisible = false;
    const info = this._attachedVideo;
    this._attachedVideo = null;

    if (typeof this._activeContainerRefFn === "function") {
      try {
        this._activeContainerRefFn(null);
      } catch {
        // ignore
      }
      this._activeContainerRefFn = null;
    }

    // Rescue any <video> element still sitting inside the pop-out container before win.close() destroys its document
    const containerEl = info?.containerEl || null;
    const leftoverVideo =
      (containerEl && containerEl.querySelector("video")) ||
      (info?.videoEl && info.videoEl.ownerDocument !== document ? info.videoEl : null);

    if (leftoverVideo) {
      try {
        if (info?.movedByToddify && info.originalParent && info.originalParent.isConnected) {
          if (info.originalStyle === null || info.originalStyle === undefined) {
            leftoverVideo.removeAttribute("style");
          } else {
            leftoverVideo.setAttribute("style", info.originalStyle);
          }
          if (info.originalNextSibling && info.originalNextSibling.parentNode === info.originalParent) {
            info.originalParent.insertBefore(leftoverVideo, info.originalNextSibling);
          } else {
            info.originalParent.appendChild(leftoverVideo);
          }
        } else if (leftoverVideo.ownerDocument !== document) {
          // Move back into main document's hidden #main so closing the PiP window never destroys Spotify's <video>
          let dock = document.getElementById("toddify-video-dock");
          if (!dock) {
            dock = document.createElement("div");
            dock.id = "toddify-video-dock";
            dock.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden;";
            (document.getElementById("main") || document.body).appendChild(dock);
          }
          dock.appendChild(leftoverVideo);
        }
      } catch {
        // ignore
      }
    }

    const api = this.getVideoAPI();
    if (api) {
      try {
        if (typeof api.detach === "function") api.detach();
        else if (typeof api.detachElement === "function") api.detachElement();
      } catch {
        // ignore
      }
      try {
        if (typeof api.setWindow === "function") api.setWindow(window);
      } catch {
        // ignore
      }
      try {
        if (typeof this._origSetIsVideoVisible === "function") {
          this._origSetIsVideoVisible(false);
        } else if (typeof api.setIsVideoVisible === "function") {
          api.setIsVideoVisible(false);
        }
      } catch {
        // ignore
      }
      try {
        if (typeof api.reportVideoMode === "function") api.reportVideoMode("none");
      } catch {
        // ignore
      }
    }
  }

  async enterNativePictureInPicture() {
    const api = this.getVideoAPI();
    try {
      if (api && typeof api.setIsVideoVisible === "function") api.setIsVideoVisible(true);
      if (api && typeof api.reportVideoMode === "function") api.reportVideoMode("pip");
    } catch {
      // ignore
    }

    if (api && typeof api.setPip === "function") {
      try {
        await api.setPip(true);
        if (document.pictureInPictureElement) return true;
      } catch {
        // fall through to direct video.requestPictureInPicture()
      }
    }

    const videoEl = this._findVideoElement();
    if (videoEl && typeof videoEl.requestPictureInPicture === "function") {
      try {
        await videoEl.requestPictureInPicture();
        return Boolean(document.pictureInPictureElement);
      } catch {
        return false;
      }
    }
    return false;
  }

  async exitNativePictureInPicture() {
    const api = this.getVideoAPI();
    if (api && typeof api.setPip === "function") {
      try {
        await api.setPip(false);
        return true;
      } catch {
        // fall through
      }
    }
    if (document.pictureInPictureElement && typeof document.exitPictureInPicture === "function") {
      try {
        await document.exitPictureInPicture();
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  getPlayerState() {
    if (this.playerAPI && typeof this.playerAPI.getState === "function") {
      try {
        const raw = this.playerAPI.getState();
        const norm = this._normalizePlayerState(raw);
        if (norm) this._currentState = norm;
      } catch {
        // ignore
      }
    }
    return this._currentState;
  }

  _emitPlayerState() {
    const state = this.getPlayerState();
    for (const fn of this.playerListeners) {
      try {
        fn(state);
      } catch {
        // ignore
      }
    }
  }

  _wirePlayerEvents() {
    if (this.playbackAPI && typeof this.playbackAPI.getVolume === "function") {
      Promise.resolve(this.playbackAPI.getVolume())
        .then((v) => {
          if (typeof v === "number") this._volume = v;
          else if (typeof v?.volume === "number") this._volume = v.volume;
          if (this._volume > 0.005) this._lastNonZeroVolume = this._volume;
        })
        .catch(() => {});
    }

    if (this.playerAPI && typeof this.playerAPI.getEvents === "function") {
      try {
        const events = this.playerAPI.getEvents();
        if (events && typeof events.addListener === "function") {
          events.addListener("update", (ev) => {
            if (ev?.data) {
              this._currentState = this._normalizePlayerState(ev.data);
            }
            this._emitPlayerState();
          });
        }
      } catch {
        // poll below handles updates
      }
    }

    if (!this._playerPollTimer) {
      this._playerPollTimer = setInterval(() => {
        if (this.playerAPI) this._emitPlayerState();
      }, 1000);
    }
  }

  subscribePlayer(fn) {
    this.playerListeners.add(fn);
    fn(this.getPlayerState());
    return () => this.playerListeners.delete(fn);
  }

  async playContext(contextUri, { trackUri = null, shuffle = null } = {}) {
    if (this.playerAPI && typeof this.playerAPI.play === "function") {
      const options = {};
      if (trackUri) options.skipTo = { uri: trackUri };
      if (typeof shuffle === "boolean") options.playerOptionsOverride = { shufflingContext: shuffle };
      try {
        await this.playerAPI.play({ uri: contextUri }, {}, options);
        return;
      } catch {
        try {
          await this.playerAPI.play({ uri: contextUri }, {});
          return;
        } catch {
          // fall through
        }
      }
    }
    const body =
      contextUri.includes(":track:") ||
      contextUri.includes(":episode:") ||
      contextUri.includes(":chapter:")
        ? { uris: [contextUri] }
        : { context_uri: contextUri, ...(trackUri ? { offset: { uri: trackUri } } : {}) };
    if (typeof shuffle === "boolean") await this.setShuffle(shuffle).catch(() => {});
    await this.webApi("/me/player/play", { method: "PUT", body: JSON.stringify(body) });
  }

  async playTrackList(uris, startIndex = 0) {
    if (!uris.length) return;
    const safeIdx = Math.min(Math.max(0, Number(startIndex) || 0), uris.length - 1);
    const targetUri = uris[safeIdx];
    if (this.playerAPI && typeof this.playerAPI.play === "function") {
      try {
        await this.playerAPI.play(
          { pages: [{ items: uris.map((uri) => ({ uri })) }] },
          {},
          { skipTo: { index: safeIdx } }
        );
        return;
      } catch {
        // fall through to direct single-track play via native PlayerAPI
      }
      if (targetUri) {
        try {
          await this.playerAPI.play({ uri: targetUri }, {});
          return;
        } catch {
          // fall through to Web API
        }
      }
    }
    await this.webApi("/me/player/play", {
      method: "PUT",
      body: JSON.stringify({ uris, offset: { position: safeIdx } }),
    });
  }

  async playArtistTrack(artistUri, uris, startIndex = 0) {
    const safeIdx = Math.min(Math.max(0, Number(startIndex) || 0), Math.max(0, uris.length - 1));
    const targetUri = uris[safeIdx];
    if (
      artistUri &&
      targetUri &&
      this.playerAPI &&
      typeof this.playerAPI.play === "function"
    ) {
      try {
        await this.playerAPI.play({ uri: artistUri }, {}, { skipTo: { uri: targetUri } });
        return;
      } catch {
        // fall through to track list playback
      }
    }
    return this.playTrackList(uris, safeIdx);
  }

  async pause() {
    let res;
    if (this.playerAPI && typeof this.playerAPI.pause === "function") {
      res = await this.playerAPI.pause();
    } else {
      res = await this.webApi("/me/player/pause", { method: "PUT" });
    }
    this._emitPlayerState();
    setTimeout(() => this._emitPlayerState(), 150);
    return res;
  }

  async togglePlay() {
    const st = this.getPlayerState();
    const isPaused = !st || Boolean(st.isPaused);
    let res;
    let handled = false;
    if (this.playerAPI) {
      try {
        if (isPaused && typeof this.playerAPI.resume === "function") {
          res = await this.playerAPI.resume();
          handled = true;
        } else if (!isPaused && typeof this.playerAPI.pause === "function") {
          res = await this.playerAPI.pause();
          handled = true;
        }
      } catch {
        handled = false;
      }
    }
    if (!handled) {
      res = await this.webApi(isPaused ? "/me/player/play" : "/me/player/pause", { method: "PUT" });
    }
    this._emitPlayerState();
    setTimeout(() => this._emitPlayerState(), 150);
    return res;
  }

  async next() {
    if (this.playerAPI?.skipToNext) return this.playerAPI.skipToNext();
    await this.webApi("/me/player/next", { method: "POST" });
  }

  async prev() {
    if (this.playerAPI?.skipToPrevious) return this.playerAPI.skipToPrevious();
    await this.webApi("/me/player/previous", { method: "POST" });
  }

  async seek(ms) {
    const clamped = Math.max(0, Math.round(ms));
    if (this.playerAPI?.seekTo) return this.playerAPI.seekTo(clamped);
    await this.webApi(`/me/player/seek?position_ms=${clamped}`, { method: "PUT" });
  }

  async skipBy(deltaMs) {
    const st = this.getPlayerState();
    const cur = st?.position || 0;
    const dur = st?.duration || 0;
    const target = dur > 0 ? Math.max(0, Math.min(dur, cur + deltaMs)) : Math.max(0, cur + deltaMs);
    return this.seek(target);
  }

  async setPlaybackSpeed(speed) {
    const clamped = Math.max(0.5, Math.min(3.0, Math.round(Number(speed) * 100) / 100));
    if (!Number.isFinite(clamped)) return;
    this._playbackSpeed = clamped;
    let applied = false;
    try {
      if (typeof this.playerAPI?.setSpeed === "function") {
        await this.playerAPI.setSpeed(clamped);
        applied = true;
      } else if (typeof this.playerAPI?.setPlaybackSpeed === "function") {
        await this.playerAPI.setPlaybackSpeed(clamped);
        applied = true;
      } else if (typeof this.playbackAPI?.setSpeed === "function") {
        await this.playbackAPI.setSpeed(clamped);
        applied = true;
      } else if (typeof this.playbackAPI?.setPlaybackSpeed === "function") {
        await this.playbackAPI.setPlaybackSpeed(clamped);
        applied = true;
      }
    } catch {
      // fall back to media element playbackRate below
    }
    if (!applied) {
      try {
        document.querySelectorAll("audio, video").forEach((el) => {
          if (typeof el.playbackRate === "number") el.playbackRate = clamped;
        });
      } catch {
        // ignore
      }
    }
    this._emitPlayerState();
  }

  async setShuffle(enabled) {
    const next = Boolean(enabled);
    if (this.playerAPI?.setShuffle) {
      await this.playerAPI.setShuffle(next);
      this._emitPlayerState();
      return;
    }
    await this.webApi(`/me/player/shuffle?state=${next}`, { method: "PUT" });
  }

  async cycleRepeat() {
    const cur = this.getPlayerState()?.repeat || 0;
    const nextMode = (cur + 1) % 3;
    if (this.playerAPI?.setRepeat) return this.playerAPI.setRepeat(nextMode);
    const map = ["off", "context", "track"];
    await this.webApi(`/me/player/repeat?state=${map[nextMode]}`, { method: "PUT" });
  }

  async setVolume(val) {
    const v = Math.max(0, Math.min(1, Number(val)));
    this._volume = v;
    if (v > 0.005) this._lastNonZeroVolume = v;
    if (this.playbackAPI?.setVolume) {
      await this.playbackAPI.setVolume(v);
      this._emitPlayerState();
      return;
    }
    await this.webApi(`/me/player/volume?volume_percent=${Math.round(v * 100)}`, { method: "PUT" });
    this._emitPlayerState();
  }

  async toggleMute() {
    const cur = this._volume ?? 1;
    if (cur > 0.005) {
      this._lastNonZeroVolume = cur;
      return this.setVolume(0);
    }
    const restore = this._lastNonZeroVolume && this._lastNonZeroVolume > 0.05 ? this._lastNonZeroVolume : 0.7;
    return this.setVolume(restore);
  }

  async adjustVolume(delta) {
    const cur = this._volume ?? 1;
    return this.setVolume(cur + delta);
  }

  // ---------- Home: Relevant New Releases, Episodes, and Cross-Category Picks ----------

  async getHomeData() {
    const [followedReleases, newEpisodes, freshPicks] = await Promise.all([
      this._fetchFollowedReleases().catch(() => []),
      this._fetchNewEpisodes().catch(() => []),
      this._fetchFreshPicks().catch(() => []),
    ]);
    return { followedReleases, newEpisodes, freshPicks, genreReleases: freshPicks };
  }

  _parseWhatsNewEpisodes(wn) {
    const items = wn?.items || wn?.whatsNewFeedItems?.items || [];
    const out = [];
    const seen = new Set();
    for (const it of items) {
      const content = it?.content;
      const d = content?.data || content;
      if (!d) continue;
      const typeName = d.__typename || "";
      const uri = d.uri || it.uri || "";
      const isEp =
        content?.__typename === "EpisodeOrChapterResponseWrapper" ||
        typeName === "Episode" ||
        typeName === "PodcastEpisode" ||
        uri.includes(":episode:");
      if (!isEp || !uri || seen.has(uri)) continue;
      seen.add(uri);
      const showObj = d.podcastV2?.data || d.podcast || d.show || {};
      const showName = showObj.name || d.publisher?.name || "";
      const showUri = showObj.uri || "";
      const dateRaw =
        d.releaseDate?.isoString ||
        d.date?.isoString ||
        it.date?.isoString ||
        it.timestamp?.isoString ||
        "";
      out.push({
        uri,
        showUri,
        title: d.name || "",
        subtitle: showName,
        type: "episode",
        category: "podcast",
        date: dateRaw,
        durationMs: d.duration?.totalMilliseconds || d.durationMs || 0,
        image: resolveFirstImage(
          d.coverArt?.sources,
          showObj.coverArt?.sources,
          d.images?.items?.[0]?.sources,
          d.images
        ),
      });
    }
    return out;
  }

  async _fetchNewEpisodes() {
    // 1. Live captured What's New feed
    const cached = window.__toddifyNet?.lastWhatsNewEpisodesData || window.__toddifyNet?.lastWhatsNewData;
    if (cached?.items?.length) {
      const parsed = this._parseWhatsNewEpisodes(cached);
      if (parsed.length) return parsed.slice(0, 18);
    }

    // 2. Spotify's internal What's New GraphQL doc for episodes
    const wnDoc = this._findWhatsNewDoc();
    if (wnDoc) {
      try {
        const data = await this._execPathfinderDoc(wnDoc, {
          offset: 0,
          limit: 30,
          onlyUnPlayedItems: false,
          includedContentTypes: ["EPISODE"],
          includeEpisodeContentRatingsV2: false,
        });
        const parsed = this._parseWhatsNewEpisodes(data?.whatsNewFeedItems || data);
        if (parsed.length) {
          if (window.__toddifyNet && data?.whatsNewFeedItems) {
            window.__toddifyNet.lastWhatsNewEpisodesData = data.whatsNewFeedItems;
          }
          return parsed.slice(0, 18);
        }
      } catch {
        // fall through to unfiltered home shelves
      }
    }

    // 3. Fallback: extract episodes from unfiltered Home feed shelves
    const home = await this._getRawHome({ facet: "" });
    const sections = home?.sectionContainer?.sections?.items || [];
    const out = [];
    const seen = new Set();
    for (const sec of sections) {
      const secTitle = String(sec?.data?.title?.text || sec?.data?.title?.transformedLabel || "");
      for (const entry of sec?.sectionItems?.items || []) {
        const d = entry?.content?.data || entry?.content;
        if (!d) continue;
        const typeName = d.__typename || "";
        const uri = d.uri || entry?.uri || "";
        if (!uri || seen.has(uri)) continue;
        if (typeName !== "Episode" && typeName !== "PodcastEpisode" && !uri.includes(":episode:")) continue;
        seen.add(uri);
        const showObj = d.podcastV2?.data || d.podcast || d.show || {};
        out.push({
          uri,
          showUri: showObj.uri || "",
          title: d.name || "",
          subtitle: showObj.name || secTitle || "Podcast",
          type: "episode",
          category: "podcast",
          date: d.releaseDate?.isoString || "",
          durationMs: d.duration?.totalMilliseconds || 0,
          image: resolveFirstImage(d.coverArt?.sources, showObj.coverArt?.sources, d.images),
        });
        if (out.length >= 18) return out;
      }
    }
    return out;
  }

  _parseWhatsNew(wn) {
    const items = wn?.items || wn?.whatsNewFeedItems?.items || [];
    const out = [];
    const seen = new Set();
    for (const it of items) {
      const content = it?.content;
      if (!content || content.__typename === "EpisodeOrChapterResponseWrapper") continue;
      const d = content.data || content;
      if (
        !d ||
        d.__typename === "Episode" ||
        d.__typename === "PodcastEpisode" ||
        d.__typename === "Chapter" ||
        d.__typename === "Podcast"
      ) {
        continue;
      }
      const uri = d.uri || it.uri || "";
      if (!uri || seen.has(uri) || (!uri.includes(":album:") && !uri.includes(":track:"))) continue;
      seen.add(uri);
      const artists = (d.artists?.items || d.artists || [])
        .map((a) => a?.profile?.name || a?.name)
        .filter(Boolean);
      const releaseType = String(d.albumType || d.type || "release").toLowerCase();
      const dateRaw =
        d.date?.isoString ||
        d.releaseDate?.isoString ||
        it.date?.isoString ||
        it.timestamp?.isoString ||
        (d.date?.year ? d.date : "");
      out.push({
        uri,
        title: d.name || "",
        artist: artists.join(", "),
        artistUri: d.artists?.items?.[0]?.uri || d.artists?.[0]?.uri || "",
        type: releaseType,
        date: dateRaw,
        image: resolveFirstImage(
          d.coverArt?.sources,
          d.images?.items?.[0]?.sources,
          d.images,
          d.albumOfTrack?.coverArt?.sources
        ),
      });
    }
    return out;
  }

  _extractReleasesFromHomeSections(home, { followingFeed = false } = {}) {
    const sections = home?.sectionContainer?.sections?.items || [];
    const releases = [];
    const seen = new Set();
    for (const sec of sections) {
      const secTitle = String(sec?.data?.title?.text || sec?.data?.title?.transformedLabel || "");
      const lower = secTitle.toLowerCase();
      if (/podcast|episode|audiobook|show|merch|concert|live event/.test(lower)) continue;
      if (
        !followingFeed &&
        !/new release|release radar|fresh|latest|just dropped|new music|from artists|following/.test(lower)
      ) {
        continue;
      }
      for (const entry of sec?.sectionItems?.items || []) {
        const d = entry?.content?.data || entry?.content;
        if (!d) continue;
        const typeName = d.__typename || "";
        const uri = d.uri || entry?.uri || "";
        if (!uri || seen.has(uri)) continue;
        if (typeName === "Episode" || typeName === "Podcast" || typeName === "Audiobook" || typeName === "Chapter") {
          continue;
        }
        const isMusicRelease =
          typeName === "Album" ||
          typeName === "Track" ||
          uri.includes(":album:") ||
          (!followingFeed && typeName === "Playlist");
        if (!isMusicRelease) continue;
        seen.add(uri);
        const artists = (d.artists?.items || d.artists || [])
          .map((a) => a?.profile?.name || a?.name)
          .filter(Boolean);
        releases.push({
          uri,
          title: d.name || "",
          artist: artists.join(", ") || secTitle || "",
          artistUri: d.artists?.items?.[0]?.uri || d.artists?.[0]?.uri || "",
          type:
            typeName === "Album" || uri.includes(":album:")
              ? String(d.albumType || d.type || "release").toLowerCase()
              : typeName === "Track"
                ? "single"
                : "playlist",
          date:
            d.date?.isoString ||
            d.releaseDate?.isoString ||
            (d.date?.year ? d.date : ""),
          image: resolveFirstImage(
            d.coverArt?.sources,
            d.images?.items?.[0]?.sources,
            d.albumOfTrack?.coverArt?.sources,
            d.images
          ),
        });
      }
    }
    return releases;
  }

  async _fetchFollowedArtistsFromLibrary(limit = 20) {
    if (!this.libraryAPI) this._hydrateFromRegistryAndPlatform();
    if (!this.libraryAPI) return [];
    const artists = [];
    const seen = new Set();
    const pushArtist = (item) => {
      if (!item || typeof item !== "object") return;
      const uri = item.uri || "";
      if (!uri || !uri.includes(":artist:") || seen.has(uri)) return;
      seen.add(uri);
      artists.push({ uri, name: item.name || item.profile?.name || "" });
    };

    try {
      if (typeof this.libraryAPI.getContents === "function") {
        let filterId = null;
        if (typeof this.libraryAPI.getContentsPrimaryFilterId === "function") {
          filterId = this.libraryAPI.getContentsPrimaryFilterId("artist") || null;
        }
        const res = await this.libraryAPI.getContents({
          offset: 0,
          limit,
          ...(filterId ? { filters: [filterId] } : {}),
        });
        for (const it of res?.items || []) pushArtist(it);
      }
    } catch {
      // fall through
    }

    if (!artists.length && typeof this.libraryAPI.getArtists === "function") {
      try {
        const res = await this.libraryAPI.getArtists({ offset: 0, limit });
        for (const it of res?.items || []) pushArtist(it);
      } catch {
        // ignore
      }
    }

    return artists;
  }

  _releaseSortTimestamp(dateVal) {
    if (!dateVal) return 0;
    if (typeof dateVal === "object") {
      if (dateVal.isoString) {
        const ts = Date.parse(dateVal.isoString);
        if (!Number.isNaN(ts)) return ts;
      }
      if (dateVal.year) {
        return Date.UTC(
          Number(dateVal.year) || 0,
          Math.max(0, (Number(dateVal.month) || 1) - 1),
          Number(dateVal.day) || 1
        );
      }
      return 0;
    }
    const str = String(dateVal);
    if (/^\d{4}$/.test(str)) return Date.UTC(Number(str), 0, 1);
    const ts = Date.parse(str);
    return Number.isNaN(ts) ? 0 : ts;
  }

  async _fetchFollowedReleasesFromLibrary() {
    const followedArtists = await this._fetchFollowedArtistsFromLibrary(16);
    if (!followedArtists.length) return [];

    // Bounded Pathfinder-only queries (zero api.spotify.com calls, zero 429s)
    const sample = followedArtists.slice(0, 8);
    const collected = [];
    const seen = new Set();

    const addRelease = (r, artistName, artistUri, defaultType) => {
      if (!r?.uri || !r?.name || seen.has(r.uri)) return;
      seen.add(r.uri);
      const dateRaw =
        r.date?.isoString ||
        (r.date?.year ? r.date : "");
      collected.push({
        uri: r.uri,
        title: r.name,
        artist: artistName || "",
        artistUri: artistUri || "",
        type: String(r.type || r.albumType || defaultType || "release").toLowerCase(),
        date: dateRaw,
        image: resolveFirstImage(r.coverArt?.sources, r.images),
        _ts: this._releaseSortTimestamp(dateRaw),
      });
    };

    const batchSize = 4;
    for (let i = 0; i < sample.length; i += batchSize) {
      const batch = sample.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map((art) =>
          this.pathfinder("queryArtistOverview", { uri: art.uri, locale: "" })
            .then((data) => ({ art, data }))
            .catch(() => ({ art, data: null }))
        )
      );
      for (const { art, data } of results) {
        const union = data?.artistUnion;
        if (!union) continue;
        const artistName = union.profile?.name || art.name;
        const disc = union.discography;
        if (disc?.latest) {
          addRelease(disc.latest, artistName, art.uri, disc.latest.type || "release");
        }
        for (const [group, label] of [
          [disc?.albums, "album"],
          [disc?.singles, "single"],
        ]) {
          for (const g of (group?.items || []).slice(0, 3)) {
            const list = g?.releases?.items || [g];
            for (const r of list) addRelease(r, artistName, art.uri, label);
          }
        }
      }
    }

    return collected
      .sort((a, b) => b._ts - a._ts)
      .slice(0, 24)
      .map(({ _ts, ...rest }) => rest);
  }

  async _fetchFollowedReleases() {
    // 1. Live captured What's New feed from early-hook.js
    const cached = window.__toddifyNet?.lastWhatsNewAlbumsData || window.__toddifyNet?.lastWhatsNewData;
    if (cached?.items?.length) {
      const parsed = this._parseWhatsNew(cached);
      if (parsed.length) return parsed.slice(0, 30);
    }

    // 2. Spotify's exact internal What's New GraphQL doc (snapshot module 8164 -> f.lo; zero 429!)
    const wnDoc = this._findWhatsNewDoc();
    if (wnDoc) {
      for (const contentTypes of [["ALBUM"], []]) {
        try {
          const data = await this._execPathfinderDoc(wnDoc, {
            offset: 0,
            limit: 50,
            onlyUnPlayedItems: false,
            includedContentTypes: contentTypes,
            includeEpisodeContentRatingsV2: false,
          });
          const parsed = this._parseWhatsNew(data?.whatsNewFeedItems || data);
          if (parsed.length) {
            if (window.__toddifyNet && data?.whatsNewFeedItems) {
              if (contentTypes.length === 1 && contentTypes[0] === "ALBUM") {
                window.__toddifyNet.lastWhatsNewAlbumsData = data.whatsNewFeedItems;
              } else {
                window.__toddifyNet.lastWhatsNewData = data.whatsNewFeedItems;
              }
            }
            return parsed.slice(0, 30);
          }
        } catch {
          // try unfiltered or next tier
        }
      }
    }

    // 3. Spotify's first-class Home "Following" music subfeed (facet: "music-following-chip", 1 Pathfinder call)
    try {
      let followingHome = window.__toddifyNet?.lastFollowingHomeData || null;
      if (!followingHome) {
        const data = await this.pathfinder("home", {
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Los_Angeles",
          sp_t: "",
          facet: "music-following-chip",
          sectionItemsLimit: 20,
        });
        followingHome = data?.home || null;
        if (followingHome && window.__toddifyNet) {
          window.__toddifyNet.lastFollowingHomeData = followingHome;
        }
      }
      if (followingHome) {
        const fromFollowing = this._extractReleasesFromHomeSections(followingHome, { followingFeed: true });
        if (fromFollowing.length) return fromFollowing.slice(0, 30);
      }
    } catch {
      // fall through
    }

    // 4. Followed artists from local LibraryAPI -> Pathfinder artist discography (zero api.spotify.com 429s)
    try {
      const fromLibrary = await this._fetchFollowedReleasesFromLibrary();
      if (fromLibrary.length) return fromLibrary;
    } catch {
      // fall through
    }

    // 5. Fallback from Spotify's regular Home feed ("New releases for you" / Release Radar shelves)
    const home = await this._getRawHome();
    return this._extractReleasesFromHomeSections(home, { followingFeed: false }).slice(0, 24);
  }

  async _getRawHome({ facet = "" } = {}) {
    const cacheKey = facet === "music-chip" ? "lastHomeMusicData" : "lastHomeData";
    if (window.__toddifyNet?.[cacheKey]) return window.__toddifyNet[cacheKey];
    try {
      const data = await this.pathfinder("home", {
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Los_Angeles",
        sp_t: "",
        facet,
        sectionItemsLimit: 12,
      });
      if (data?.home) {
        if (window.__toddifyNet) window.__toddifyNet[cacheKey] = data.home;
        return data.home;
      }
    } catch {
      // ignore
    }
    return window.__toddifyNet?.lastHomeData || null;
  }

  async _fetchFreshPicks() {
    const [allHome, musicHome] = await Promise.all([
      this._getRawHome({ facet: "" }),
      this._getRawHome({ facet: "music-chip" }),
    ]);

    const shelfPriority = (title) => {
      const t = String(title || "").toLowerCase();
      if (/merch|concert|live event|recently played|jump back/.test(t)) return -1;
      if (/new release|fresh|just dropped|release radar|out now|new episode|new audiobook|latest|discover weekly/.test(t)) return 3;
      if (/recommended|for you|daily mix|discover|mix|more like|because you|based on|made for|episodes|podcasts|audiobooks/.test(t)) return 2;
      return 1;
    };

    const rawSections = [
      ...(allHome?.sectionContainer?.sections?.items || []),
      ...(musicHome?.sectionContainer?.sections?.items || []),
    ];

    const rankedSections = rawSections
      .map((sec) => ({
        title: sec?.data?.title?.text || sec?.data?.title?.transformedLabel || "",
        score: shelfPriority(sec?.data?.title?.text || sec?.data?.title?.transformedLabel || ""),
        items: sec?.sectionItems?.items || [],
      }))
      .filter((s) => s.score > 0 && s.items.length > 0)
      .sort((a, b) => b.score - a.score);

    const byCategory = { music: [], podcast: [], audiobook: [] };
    const seen = new Set();

    for (const sec of rankedSections) {
      for (const entry of sec.items) {
        const d = entry?.content?.data;
        if (!d) continue;
        const typeName = d.__typename || "";
        const uri = d.uri || entry.uri || "";
        if (!uri || seen.has(uri)) continue;
        const uType = uriType(uri);

        let category = null;
        let kind = "";
        if (uType === "audiobook" || typeName === "Audiobook" || typeName === "Chapter") {
          category = "audiobook";
          kind = "audiobook";
        } else if (
          uType === "podcast" ||
          typeName === "Podcast" ||
          typeName === "Show" ||
          typeName === "Episode" ||
          typeName === "PodcastEpisode"
        ) {
          category = "podcast";
          kind = typeName === "Episode" || typeName === "PodcastEpisode" || uri.includes(":episode:") ? "episode" : "podcast";
        } else if (["Album", "Playlist", "Artist"].includes(typeName)) {
          category = "music";
          kind = isRadioEntity(uri, d.name || d.profile?.name || "") ? "radio" : typeName.toLowerCase();
        } else {
          continue;
        }

        const cap = category === "music" ? 18 : 10;
        if (byCategory[category].length >= cap) continue;
        seen.add(uri);

        const title = d.name || d.profile?.name || "";
        const showObj = d.podcastV2?.data || d.podcast || d.show || {};
        const subtitle =
          (d.artists?.items || []).map((a) => a?.profile?.name || a?.name).filter(Boolean).join(", ") ||
          (d.authors || []).map((a) => a?.name).filter(Boolean).join(", ") ||
          showObj.name ||
          d.publisher?.name ||
          d.description ||
          sec.title;

        byCategory[category].push({
          uri,
          showUri: showObj.uri || "",
          title,
          subtitle: String(subtitle || "").replace(/<[^>]+>/g, "").slice(0, 90),
          reason: sec.title,
          kind,
          category,
          date: d.releaseDate?.isoString || d.date?.isoString || "",
          image: resolveFirstImage(
            d.coverArt?.sources,
            showObj.coverArt?.sources,
            d.images?.items?.[0]?.sources,
            d.visuals?.avatarImage?.sources
          ),
        });
      }
    }

    // Interleave slightly so podcasts and audiobooks appear alongside music in the "All" view
    const merged = [];
    const buckets = [byCategory.music, byCategory.podcast, byCategory.audiobook];
    const maxLen = Math.max(...buckets.map((b) => b.length));
    for (let i = 0; i < maxLen; i++) {
      for (const b of buckets) {
        if (b[i]) merged.push(b[i]);
      }
    }
    return merged.slice(0, 32);
  }

  // ---------- Recents (Playlists, Radio, Albums, Artists) ----------

  async getRecents({ hidePodcasts = true, hideAudiobooks = true } = {}) {
    if (!this.recentsAPI || !this.recentlyPlayedAPI || !this.libraryAPI || !this.cosmos) {
      this._hydrateFromRegistryAndPlatform();
    }
    const includeSpoken = !hidePodcasts || !hideAudiobooks;
    const items = [];
    const seen = new Set();

    const normalizeArtists = (raw) => {
      const arr = Array.isArray(raw?.items) ? raw.items : Array.isArray(raw) ? raw : [];
      return arr
        .map((a) => ({
          name: a?.profile?.name || a?.name || "",
          uri: a?.uri || a?.link || "",
        }))
        .filter((a) => a.name);
    };

    const pushItem = ({ uri, title, subtitle, image, timestamp, type, artistUri = "", artists = null }) => {
      if (!uri || uri.includes(":collection")) return;
      if (seen.has(uri)) {
        if (artistUri || (Array.isArray(artists) && artists.some((a) => a?.uri))) {
          const existing = items.find((it) => it.uri === uri);
          if (existing && !existing.artistUri && !(Array.isArray(existing.artists) && existing.artists.some((a) => a?.uri))) {
            if (artistUri) existing.artistUri = artistUri;
            if (Array.isArray(artists) && artists.length) existing.artists = artists;
          }
        }
        return;
      }
      const baseType = type || uriType(uri);
      if (baseType === "podcast" && hidePodcasts) return;
      if (baseType === "audiobook" && hideAudiobooks) return;
      if (
        hidePodcasts &&
        baseType !== "audiobook" &&
        (uri.includes(":episode:") || uri.includes(":show:"))
      ) {
        return;
      }
      if (hideAudiobooks && (uri.includes(":audiobook:") || uri.includes(":chapter:"))) {
        return;
      }
      if (baseType === "unknown" || baseType === "browse" || baseType === "track") return;
      seen.add(uri);
      const finalType = isRadioEntity(uri, title, subtitle) ? "radio" : baseType;
      const item = {
        uri,
        title: title || uriToId(uri),
        subtitle: subtitle || "",
        image: resolveImageUrl(image),
        timestamp: timestamp || 0,
        type: finalType,
      };
      if (artistUri) item.artistUri = artistUri;
      if (Array.isArray(artists) && artists.length) item.artists = artists;
      items.push(item);
    };

    const extractTrackEntities = (track, timestamp = 0) => {
      if (!track || typeof track !== "object") return;
      const alb = track.album || track.albumOfTrack;
      const artists = normalizeArtists(track.artists || alb?.artists);
      const artistNames = artists.map((a) => a.name).join(", ");
      const artistUri = artists.find((a) => a.uri)?.uri || "";
      const albImg = resolveFirstImage(alb?.images, alb?.coverArt?.sources, track.images);
      if (alb?.uri && alb.uri.includes(":album:")) {
        pushItem({
          uri: alb.uri,
          title: alb.name || "",
          subtitle: artistNames,
          image: albImg,
          timestamp,
          type: "album",
          artistUri,
          artists,
        });
      }
    };

    const extractEntry = (entry) => {
      if (!entry || typeof entry !== "object") return false;
      const ent = entry.item || entry.entity || entry.content?.data || entry;
      const rawUri = ent?.uri || entry?.uri || "";
      const ts = entry?.timestamp || entry?.addedAt?.timestamp || entry?.addedAt || entry?.lastPlayedTime || 0;
      if (rawUri && rawUri.includes(":track:")) {
        extractTrackEntities(ent, ts);
        return false;
      }
      if (!rawUri) return false;
      let targetEnt = ent;
      let uri = rawUri;
      if (includeSpoken && (rawUri.includes(":episode:") || rawUri.includes(":chapter:"))) {
        const parent =
          ent?.show ||
          ent?.audiobook ||
          ent?.podcastV2?.data ||
          entry?.show ||
          entry?.audiobook ||
          null;
        if (parent?.uri) {
          targetEnt = parent;
          uri = parent.uri;
        }
      }
      const isAudiobook =
        uri.includes(":audiobook:") ||
        uri.includes(":chapter:") ||
        targetEnt?.type === "audiobook" ||
        targetEnt?.__typename === "Audiobook" ||
        targetEnt?.mediaType === "audiobook" ||
        Boolean(targetEnt?.authors?.length);
      const explicitType = isAudiobook
        ? "audiobook"
        : uri.includes(":show:") || uri.includes(":episode:") || targetEnt?.__typename === "Podcast"
          ? "podcast"
          : "";
      const title = targetEnt?.name || targetEnt?.title || targetEnt?.profile?.name || entry?.name || "";
      const authorsText = Array.isArray(targetEnt?.authors)
        ? targetEnt.authors.map((a) => a?.name || a).filter(Boolean).join(", ")
        : "";
      const publisherText =
        targetEnt?.publisher?.name ||
        (typeof targetEnt?.publisher === "string" ? targetEnt.publisher : "") ||
        entry?.publisher?.name ||
        (typeof entry?.publisher === "string" ? entry.publisher : "") ||
        "";
      const artists = normalizeArtists(targetEnt?.artists || entry?.artists);
      const artistUri =
        artists.find((a) => a.uri)?.uri ||
        targetEnt?.artistUri ||
        targetEnt?.artist?.uri ||
        "";
      const subtitle =
        authorsText ||
        publisherText ||
        targetEnt?.owner?.displayName ||
        targetEnt?.owner?.name ||
        targetEnt?.ownerV2?.data?.name ||
        artists.map((a) => a.name).join(", ") ||
        targetEnt?.subtitle ||
        "";
      const image = resolveFirstImage(
        targetEnt?.images?.items?.[0]?.sources,
        targetEnt?.images,
        targetEnt?.coverArt?.sources,
        targetEnt?.visuals?.avatarImage?.sources,
        targetEnt?.imageUri,
        ent?.coverArt?.sources,
        ent?.images,
        entry?.images
      );
      pushItem({ uri, title, subtitle, image, timestamp: ts, type: explicitType, artistUri, artists });
      return !uri.includes(":collection");
    };

    // 1. Spotify's native RecentlyPlayedAPI (exact contexts: Playlists, Radio, Albums, Artists!)
    if (this.recentlyPlayedAPI && typeof this.recentlyPlayedAPI.getContexts === "function") {
      try {
        const contexts = await Promise.resolve(this.recentlyPlayedAPI.getContexts());
        const list = Array.isArray(contexts) ? contexts : contexts?.items || [];
        for (const ctx of list) extractEntry(ctx);
      } catch {
        // fall through
      }
    }

    // 2. Spotify's native RecentsAPI (listening & saved history; keep context groups intact without exploding child tracks)
    if (this.recentsAPI && typeof this.recentsAPI.getContents === "function") {
      try {
        const res = await this.recentsAPI.getContents(0, 100, [], true);
        const list = res?.items?.items || res?.items || res?.groups || [];
        for (const entry of list) {
          const entryIsContext = extractEntry(entry);
          if (Array.isArray(entry?.groups)) {
            for (const g of entry.groups) {
              const groupIsContext = extractEntry(g);
              if (!groupIsContext && Array.isArray(g?.children)) {
                for (const ch of g.children) extractEntry(ch);
              }
            }
          }
          if (!entryIsContext && Array.isArray(entry?.children)) {
            for (const ch of entry.children) extractEntry(ch);
          }
        }
      } catch {
        // fall through
      }
    }

    // 3. Spotify's internal Cosmos recently-played contexts
    if (this.cosmos && typeof this.cosmos.get === "function") {
      try {
        const res = await this.cosmos.get("sp://core-recently-played/unstable/items?limit=60");
        const list = res?.items || res?.body?.items || [];
        for (const it of list) extractEntry(it);
      } catch {
        // fall through
      }
    }

    // 4. Local LibraryAPI sorted by Recents (zero network calls; surfaces recent Playlists, Radio, Albums, Artists)
    if (this.libraryAPI && typeof this.libraryAPI.getContents === "function") {
      try {
        const res = await this.libraryAPI.getContents({ offset: 0, limit: 60 });
        for (const it of res?.items || []) extractEntry(it);
      } catch {
        // fall through
      }
    }

    // 5. Extract Recently Played / Jump Back In / Shortcuts / Mixes from live Home feed
    const home = await this._getRawHome();
    if (home?.sectionContainer?.sections?.items) {
      for (const sec of home.sectionContainer.sections.items) {
        const secTitle = String(sec?.data?.title?.text || "").toLowerCase();
        const isShortcuts = sec?.data?.__typename === "HomeShortsSectionData";
        const isRecentShelf =
          isShortcuts ||
          /recent|jump back|listen again|your top mixes|your mixes|favorite artists|your artists|radio/.test(secTitle) ||
          (includeSpoken && /your shows|continue listening|your episodes/.test(secTitle)) ||
          sec.uri === "spotify:section:0JQ5DAqbMKFHOzuVTgTizF";
        if (!isRecentShelf) continue;
        for (const entry of sec?.sectionItems?.items || []) {
          extractEntry(entry);
        }
      }
    }

    // 6. Single lightweight Web API call ONLY if recents or albums are still sparse (1 call max, no fan-out!)
    const albumCount = items.filter((i) => i.type === "album").length;
    if (hidePodcasts && hideAudiobooks && (items.length < 10 || albumCount < 3)) {
      try {
        const recent = await this.webApi("/me/player/recently-played?limit=50");
        for (const entry of recent?.items || []) {
          const ts = Date.parse(entry.played_at || "") || 0;
          extractTrackEntities(entry?.track, ts);
        }
      } catch {
        // silent
      }
    }

    return items;
  }

  async getLibrary() {
    if (!this.libraryAPI || !this.rootlistAPI) {
      this._hydrateFromRegistryAndPlatform();
    }
    const items = [];
    const seen = new Set();

    const pushItem = ({ uri, title, subtitle, image, timestamp, type, folderUri = "", folderName = "", itemCount = 0, folderItems = null }) => {
      if (!uri || seen.has(uri)) return;
      if (
        uri.includes(":collection") ||
        uri.includes(":episode:") ||
        uri.includes(":show:") ||
        uri.includes(":audiobook:") ||
        uri.includes(":chapter:") ||
        uri.includes(":track:")
      ) {
        return;
      }
      const baseType = type || uriType(uri);
      if (baseType !== "album" && baseType !== "playlist" && baseType !== "artist" && baseType !== "folder") return;
      seen.add(uri);
      const obj = {
        uri,
        title: title || uriToId(uri),
        subtitle: subtitle || (baseType === "artist" ? "Artist" : ""),
        image: resolveImageUrl(image),
        timestamp: timestamp || 0,
        type: baseType,
      };
      if (folderUri) obj.folderUri = folderUri;
      if (folderName) obj.folderName = folderName;
      if (baseType === "folder") {
        obj.itemCount = itemCount;
        obj.folderItems = Array.isArray(folderItems) ? folderItems : [];
      }
      items.push(obj);
    };

    const extractEntry = (entry, fallbackType = "", folderCtx = null) => {
      if (!entry || typeof entry !== "object") return;
      if (entry.type === "folder" && Array.isArray(entry.items)) {
        const fUri = entry.uri || `spotify:folder:${entry.name || items.length}`;
        const fName = entry.name || entry.title || "Folder";
        const fTs =
          entry?.addedAt?.timestamp ||
          (typeof entry?.addedAt === "number" ? entry.addedAt : Date.parse(entry?.addedAt || entry?.added_at || "")) ||
          entry?.timestamp ||
          0;
        const startIdx = items.length;
        for (const child of entry.items) {
          extractEntry(child, fallbackType || "playlist", { uri: fUri, name: fName });
        }
        const childUris = items.slice(startIdx).map((it) => it.uri);
        const firstImg = items.slice(startIdx).find((it) => it.image)?.image || "";
        pushItem({
          uri: fUri,
          title: fName,
          subtitle: `${childUris.length} ${childUris.length === 1 ? "playlist" : "playlists"}`,
          image: firstImg,
          timestamp: Number.isFinite(fTs) ? fTs : 0,
          type: "folder",
          itemCount: childUris.length,
          folderItems: childUris,
        });
        return;
      }
      const ent =
        entry.album ||
        entry.playlist ||
        entry.artist ||
        entry.item ||
        entry.entity ||
        entry.content?.data ||
        entry;
      const uri = ent?.uri || entry?.uri || entry?.link || "";
      if (!uri || uri.includes(":collection")) return;
      const kind = fallbackType || uriType(uri);
      if (kind !== "album" && kind !== "playlist" && kind !== "artist") return;
      const ts =
        entry?.addedAt?.timestamp ||
        (typeof entry?.addedAt === "number" ? entry.addedAt : Date.parse(entry?.addedAt || entry?.added_at || "")) ||
        entry?.timestamp ||
        0;
      const title = ent?.name || ent?.title || ent?.profile?.name || entry?.name || "";
      let subtitle = "";
      if (kind === "album") {
        subtitle =
          (ent?.artists?.items || ent?.artists || [])
            .map((a) => a?.profile?.name || a?.name)
            .filter(Boolean)
            .join(", ") ||
          ent?.subtitle ||
          "";
      } else if (kind === "playlist") {
        subtitle =
          ent?.owner?.displayName ||
          ent?.owner?.name ||
          ent?.owner?.display_name ||
          ent?.ownerV2?.data?.name ||
          entry?.owner?.displayName ||
          entry?.owner?.name ||
          "";
      }
      const image = resolveFirstImage(
        ent?.images?.items?.[0]?.sources,
        ent?.images,
        ent?.coverArt?.sources,
        ent?.visuals?.avatarImage?.sources,
        ent?.imageUri,
        ent?.picture,
        entry?.images
      );
      pushItem({
        uri,
        title,
        subtitle,
        image,
        timestamp: Number.isFinite(ts) ? ts : 0,
        type: kind,
        folderUri: folderCtx?.uri || "",
        folderName: folderCtx?.name || "",
      });
    };

    if (this.libraryAPI && typeof this.libraryAPI.getContents === "function") {
      try {
        for (let offset = 0; offset < 10000; offset += 200) {
          const res = await this.libraryAPI.getContents({ offset, limit: 200 });
          const batch = res?.items || [];
          for (const it of batch) extractEntry(it);
          const total = Number(res?.totalLength ?? res?.unfilteredTotalLength ?? 0);
          if (batch.length < 200 || (total > 0 && offset + batch.length >= total)) break;
        }
      } catch {
        // fall through
      }

      if (typeof this.libraryAPI.getContentsPrimaryFilterId === "function") {
        for (const kind of ["album", "playlist", "artist"]) {
          if (items.some((i) => i.type === kind)) continue;
          try {
            const filterId = this.libraryAPI.getContentsPrimaryFilterId(kind);
            if (!filterId) continue;
            const res = await this.libraryAPI.getContents({
              offset: 0,
              limit: 200,
              filters: [filterId],
            });
            for (const it of res?.items || []) extractEntry(it, kind);
          } catch {
            // fall through
          }
        }
      }
    }

    const hasAlbums = () => items.some((i) => i.type === "album");
    const hasPlaylists = () => items.some((i) => i.type === "playlist");
    const hasArtists = () => items.some((i) => i.type === "artist");

    if (!hasPlaylists() && this.rootlistAPI && typeof this.rootlistAPI.getContents === "function") {
      try {
        const res = await this.rootlistAPI.getContents({ limit: 5000 });
        for (const it of res?.items || []) extractEntry(it, "playlist");
      } catch {
        // ignore
      }
    }

    if (!hasAlbums() && this.libraryAPI && typeof this.libraryAPI.getAlbums === "function") {
      try {
        const res = await this.libraryAPI.getAlbums({ offset: 0, limit: 200 });
        for (const it of res?.items || []) extractEntry(it, "album");
      } catch {
        // ignore
      }
    }

    if (!hasArtists() && this.libraryAPI && typeof this.libraryAPI.getArtists === "function") {
      try {
        const res = await this.libraryAPI.getArtists({ offset: 0, limit: 200 });
        for (const it of res?.items || []) extractEntry(it, "artist");
      } catch {
        // ignore
      }
    }

    if (!hasAlbums()) {
      try {
        const res = await this.webApi("/me/albums?limit=50");
        for (const it of res?.items || []) extractEntry(it, "album");
      } catch {
        // silent
      }
    }

    if (!hasPlaylists()) {
      try {
        const res = await this.webApi("/me/playlists?limit=50");
        for (const it of res?.items || []) extractEntry(it, "playlist");
      } catch {
        // silent
      }
    }

    if (!hasArtists()) {
      try {
        const res = await this.webApi("/me/following?type=artist&limit=50");
        for (const it of res?.artists?.items || []) extractEntry(it, "artist");
      } catch {
        // silent
      }
    }

    return items;
  }

  async getSpokenLibrary() {
    if (!this.libraryAPI) {
      this._hydrateFromRegistryAndPlatform();
    }
    const items = [];
    const seen = new Set();

    const pushItem = ({ uri, title, subtitle, image, timestamp, type }) => {
      if (!uri || seen.has(uri)) return;
      const baseType = type || uriType(uri);
      if (baseType !== "podcast" && baseType !== "audiobook") return;
      if (uri.includes(":episode:") || uri.includes(":chapter:")) return;
      seen.add(uri);
      items.push({
        uri,
        title: title || uriToId(uri),
        subtitle: subtitle || (baseType === "audiobook" ? "Audiobook" : "Podcast"),
        image: resolveImageUrl(image),
        timestamp: timestamp || 0,
        type: baseType,
      });
    };

    const extractEntry = (entry, fallbackType = "") => {
      if (!entry || typeof entry !== "object") return;
      if (entry.type === "folder" && Array.isArray(entry.items)) {
        for (const child of entry.items) extractEntry(child, fallbackType);
        return;
      }
      const ent = entry.show || entry.audiobook || entry.item || entry.entity || entry.content?.data || entry;
      const uri = ent?.uri || entry?.uri || "";
      if (!uri) return;
      const isAudiobook =
        uri.includes(":audiobook:") ||
        fallbackType === "audiobook" ||
        ent?.type === "audiobook" ||
        ent?.__typename === "Audiobook" ||
        ent?.mediaType === "audiobook" ||
        Boolean(ent?.authors?.length);
      const isPodcast =
        !isAudiobook &&
        (uri.includes(":show:") ||
          fallbackType === "podcast" ||
          ent?.type === "show" ||
          ent?.__typename === "Podcast");
      if (!isAudiobook && !isPodcast) return;
      const ts =
        entry?.addedAt?.timestamp ||
        (typeof entry?.addedAt === "number" ? entry.addedAt : Date.parse(entry?.addedAt || entry?.added_at || "")) ||
        entry?.timestamp ||
        0;
      const title = ent?.name || ent?.title || entry?.name || "";
      const authorsText = Array.isArray(ent?.authors)
        ? ent.authors.map((a) => a?.name || a).filter(Boolean).join(", ")
        : "";
      const subtitle =
        authorsText ||
        ent?.publisher?.name ||
        (typeof ent?.publisher === "string" ? ent.publisher : "") ||
        entry?.publisher?.name ||
        (typeof entry?.publisher === "string" ? entry.publisher : "") ||
        "";
      const image = resolveFirstImage(
        ent?.images,
        ent?.coverArt?.sources,
        ent?.coverArt,
        entry?.images
      );
      pushItem({
        uri,
        title,
        subtitle,
        image,
        timestamp: Number.isFinite(ts) ? ts : 0,
        type: isAudiobook ? "audiobook" : "podcast",
      });
    };

    if (this.libraryAPI && typeof this.libraryAPI.getContents === "function") {
      try {
        const res = await this.libraryAPI.getContents({ offset: 0, limit: 200 });
        for (const it of res?.items || []) extractEntry(it);
      } catch {
        // fall through
      }

      if (typeof this.libraryAPI.getContentsPrimaryFilterId === "function") {
        for (const [filterKey, kind] of [
          ["show", "podcast"],
          ["podcast", "podcast"],
          ["audiobook", "audiobook"],
          ["book", "audiobook"],
        ]) {
          try {
            const filterId = this.libraryAPI.getContentsPrimaryFilterId(filterKey);
            if (!filterId) continue;
            const res = await this.libraryAPI.getContents({
              offset: 0,
              limit: 200,
              filters: [filterId],
            });
            for (const it of res?.items || []) extractEntry(it, kind);
          } catch {
            // fall through
          }
        }
      }
    }

    const hasPodcasts = () => items.some((i) => i.type === "podcast");
    const hasAudiobooks = () => items.some((i) => i.type === "audiobook");

    if (!hasPodcasts() && this.libraryAPI && typeof this.libraryAPI.getShows === "function") {
      try {
        const res = await this.libraryAPI.getShows({ offset: 0, limit: 100 });
        for (const it of res?.items || []) extractEntry(it, "podcast");
      } catch {
        // ignore
      }
    }

    if (!hasAudiobooks() && this.libraryAPI && typeof this.libraryAPI.getAudiobooks === "function") {
      try {
        const res = await this.libraryAPI.getAudiobooks({ offset: 0, limit: 100 });
        for (const it of res?.items || []) extractEntry(it, "audiobook");
      } catch {
        // ignore
      }
    }

    if (!hasPodcasts()) {
      try {
        const res = await this.webApi("/me/shows?limit=50");
        for (const it of res?.items || []) extractEntry(it, "podcast");
      } catch {
        // silent
      }
    }
    if (!hasAudiobooks()) {
      try {
        const res = await this.webApi("/me/audiobooks?limit=50");
        for (const it of res?.items || []) extractEntry(it, "audiobook");
      } catch {
        // silent
      }
    }

    let recents = [];
    try {
      const allRecents = await this.getRecents({ hidePodcasts: false, hideAudiobooks: false });
      recents = (allRecents || []).filter(
        (it) => it && (it.type === "podcast" || it.type === "audiobook")
      );
    } catch {
      recents = [];
    }

    // Ensure the currently active or just-paused podcast/audiobook appears immediately
    try {
      const st = this.getPlayerState();
      if (st) {
        const spokenUri = [st.contextUri, st.albumUri, st.uri].find(
          (u) =>
            u &&
            (u.includes(":show:") ||
              u.includes(":audiobook:") ||
              u.includes(":episode:") ||
              u.includes(":chapter:"))
        );
        if (spokenUri && !recents.some((r) => r.uri === spokenUri)) {
          const libMatch = items.find((it) => it.uri === spokenUri);
          const kind =
            libMatch?.type ||
            (spokenUri.includes(":audiobook:") || spokenUri.includes(":chapter:")
              ? "audiobook"
              : "podcast");
          recents.unshift({
            uri: spokenUri,
            title: libMatch?.title || st.contextName || st.albumName || st.title || uriToId(spokenUri),
            subtitle: libMatch?.subtitle || st.artist || (kind === "audiobook" ? "Audiobook" : "Podcast"),
            image: libMatch?.image || st.image || "",
            timestamp: Date.now(),
            type: kind,
          });
        }
      }
    } catch {
      // ignore
    }

    return { items, recents };
  }

  // ---------- Heart / Love Track Toggle (Player Mode & Tracks) ----------

  async isTrackLoved(uri) {
    if (!uri || !uri.includes(":track:")) return false;
    if (this._lovedTrackCache.has(uri)) return this._lovedTrackCache.get(uri);
    if (!this.libraryAPI) this._hydrateFromRegistryAndPlatform();

    if (this.libraryAPI && typeof this.libraryAPI.contains === "function") {
      for (const arg of [uri, [uri]]) {
        try {
          const res = await this.libraryAPI.contains(arg);
          const val = Array.isArray(res) ? Boolean(res[0]) : Boolean(res);
          this._lovedTrackCache.set(uri, val);
          return val;
        } catch {
          // try alternate arg shape
        }
      }
    }

    try {
      const id = uriToId(uri);
      const res = await this.webApi(`/me/tracks/contains?ids=${encodeURIComponent(id)}`);
      const val = Array.isArray(res) ? Boolean(res[0]) : false;
      this._lovedTrackCache.set(uri, val);
      return val;
    } catch {
      return false;
    }
  }

  async toggleTrackLoved(uri, currentlyLoved) {
    if (!uri || !uri.includes(":track:")) return false;
    const nextLoved = !currentlyLoved;
    if (!this.libraryAPI) this._hydrateFromRegistryAndPlatform();

    let done = false;
    if (this.libraryAPI) {
      try {
        if (nextLoved && typeof this.libraryAPI.add === "function") {
          await this.libraryAPI.add({ uris: [uri] });
          done = true;
        } else if (!nextLoved && typeof this.libraryAPI.remove === "function") {
          await this.libraryAPI.remove({ uris: [uri] });
          done = true;
        }
      } catch {
        done = false;
      }
    }

    if (!done) {
      const id = uriToId(uri);
      await this.webApi(`/me/tracks?ids=${encodeURIComponent(id)}`, {
        method: nextLoved ? "PUT" : "DELETE",
      });
    }

    this._lovedTrackCache.set(uri, nextLoved);
    return nextLoved;
  }

  async areTracksLoved(uris) {
    const result = new Map();
    if (!uris) return result;
    const unique = [];
    const seen = new Set();
    for (const raw of uris) {
      if (typeof raw !== "string" || !raw.includes(":track:") || seen.has(raw)) continue;
      seen.add(raw);
      if (this._lovedTrackCache.has(raw)) {
        result.set(raw, Boolean(this._lovedTrackCache.get(raw)));
      } else {
        unique.push(raw);
      }
    }
    if (!unique.length) return result;

    if (!this.libraryAPI) this._hydrateFromRegistryAndPlatform();

    const chunkSize = 50;
    for (let i = 0; i < unique.length; i += chunkSize) {
      const chunk = unique.slice(i, i + chunkSize);
      let resolved = null;

      if (this.libraryAPI && typeof this.libraryAPI.contains === "function") {
        const attempts = [
          () => this.libraryAPI.contains(...chunk),
          () => this.libraryAPI.contains(chunk),
        ];
        for (const fn of attempts) {
          try {
            const res = await fn();
            if (Array.isArray(res) && res.length === chunk.length) {
              resolved = res.map(Boolean);
              break;
            }
            if (chunk.length === 1 && typeof res === "boolean") {
              resolved = [res];
              break;
            }
          } catch {
            // try alternate arg shape
          }
        }
      }

      if (!resolved) {
        try {
          const ids = chunk.map((u) => uriToId(u)).filter(Boolean);
          if (ids.length === chunk.length) {
            const res = await this.webApi(`/me/tracks/contains?ids=${encodeURIComponent(ids.join(","))}`);
            if (Array.isArray(res) && res.length === chunk.length) {
              resolved = res.map(Boolean);
            }
          }
        } catch {
          // fall through
        }
      }

      for (let j = 0; j < chunk.length; j++) {
        const u = chunk[j];
        if (resolved) {
          this._lovedTrackCache.set(u, resolved[j]);
          result.set(u, resolved[j]);
        } else {
          result.set(u, false);
        }
      }
    }

    return result;
  }

  async _libraryContainsSingle(uri) {
    if (!this.libraryAPI || typeof this.libraryAPI.contains !== "function") return null;
    for (const arg of [uri, [uri]]) {
      try {
        const res = await this.libraryAPI.contains(arg);
        if (Array.isArray(res) && res.length > 0) return Boolean(res[0]);
        if (typeof res === "boolean") return res;
      } catch {
        // try alternate shape
      }
    }
    return null;
  }

  async _isPlaylistInRootlist(uri) {
    if (!this.rootlistAPI || typeof this.rootlistAPI.getContents !== "function") return null;
    try {
      const root = await this.rootlistAPI.getContents({ limit: 500 });
      const search = (node) => {
        if (!node || typeof node !== "object") return false;
        const list = Array.isArray(node) ? node : Array.isArray(node.items) ? node.items : [];
        for (const entry of list) {
          if (!entry || typeof entry !== "object") continue;
          const entryUri = entry.uri || entry.link || "";
          if (entryUri === uri) return true;
          if (entry.type === "folder" || Array.isArray(entry.items)) {
            if (search(entry.items)) return true;
          }
        }
        return false;
      };
      return search(root);
    } catch {
      return null;
    }
  }

  async isItemSaved(uri) {
    if (!uri) return false;
    const kind = uriType(uri);
    if (kind === "track") return this.isTrackLoved(uri);
    if (!this.libraryAPI || !this.rootlistAPI || !this.followAPI) {
      this._hydrateFromRegistryAndPlatform();
    }

    const id = uriToId(uri);

    if (kind === "album") {
      const libHit = await this._libraryContainsSingle(uri);
      if (libHit !== null) return libHit;
      try {
        const res = await this.webApi(`/me/albums/contains?ids=${encodeURIComponent(id)}`);
        return Array.isArray(res) ? Boolean(res[0]) : false;
      } catch {
        return false;
      }
    }

    if (kind === "artist") {
      if (this.followAPI) {
        for (const fnName of ["isFollowing", "contains"]) {
          if (typeof this.followAPI[fnName] === "function") {
            for (const arg of [[uri], uri]) {
              try {
                const res = await this.followAPI[fnName](arg);
                if (Array.isArray(res) && res.length > 0) return Boolean(res[0]);
                if (typeof res === "boolean") return res;
              } catch {
                // try next
              }
            }
          }
        }
      }
      const libHit = await this._libraryContainsSingle(uri);
      if (libHit !== null) return libHit;
      try {
        const res = await this.webApi(`/me/following/contains?type=artist&ids=${encodeURIComponent(id)}`);
        return Array.isArray(res) ? Boolean(res[0]) : false;
      } catch {
        return false;
      }
    }

    if (kind === "playlist" || kind === "radio") {
      const libHit = await this._libraryContainsSingle(uri);
      if (libHit === true) return true;
      const rootHit = await this._isPlaylistInRootlist(uri);
      if (rootHit !== null) return rootHit;
      if (libHit !== null) return libHit;
      try {
        const username = this._getCurrentUsername();
        if (username && id) {
          const res = await this.webApi(
            `/playlists/${encodeURIComponent(id)}/followers/contains?ids=${encodeURIComponent(username)}`
          );
          return Array.isArray(res) ? Boolean(res[0]) : false;
        }
      } catch {
        // ignore
      }
      return false;
    }

    if (kind === "podcast" || kind === "audiobook") {
      const libHit = await this._libraryContainsSingle(uri);
      if (libHit !== null) return libHit;
      try {
        const endpoint =
          kind === "audiobook"
            ? `/me/audiobooks/contains?ids=${encodeURIComponent(id)}`
            : `/me/shows/contains?ids=${encodeURIComponent(id)}`;
        const res = await this.webApi(endpoint);
        return Array.isArray(res) ? Boolean(res[0]) : false;
      } catch {
        return false;
      }
    }

    return false;
  }

  async toggleItemSaved(uri, currentlySaved) {
    if (!uri) return false;
    const kind = uriType(uri);
    const current = typeof currentlySaved === "boolean" ? currentlySaved : await this.isItemSaved(uri);
    if (kind === "track") return this.toggleTrackLoved(uri, current);

    const nextSaved = !current;
    if (!this.libraryAPI || !this.rootlistAPI || !this.followAPI) {
      this._hydrateFromRegistryAndPlatform();
    }

    let done = false;
    if (this.libraryAPI) {
      try {
        if (nextSaved && typeof this.libraryAPI.add === "function") {
          await this.libraryAPI.add({ uris: [uri] });
          done = true;
        } else if (!nextSaved && typeof this.libraryAPI.remove === "function") {
          await this.libraryAPI.remove({ uris: [uri] });
          done = true;
        }
      } catch {
        done = false;
      }
    }

    if (!done && kind === "artist" && this.followAPI) {
      try {
        if (nextSaved && typeof this.followAPI.follow === "function") {
          await this.followAPI.follow([uri]);
          done = true;
        } else if (!nextSaved && typeof this.followAPI.unfollow === "function") {
          await this.followAPI.unfollow([uri]);
          done = true;
        }
      } catch {
        done = false;
      }
    }

    if (!done && (kind === "playlist" || kind === "radio") && this.rootlistAPI) {
      try {
        if (nextSaved && typeof this.rootlistAPI.add === "function") {
          await this.rootlistAPI.add([uri], { before: "start" });
          done = true;
        } else if (!nextSaved && typeof this.rootlistAPI.remove === "function") {
          await this.rootlistAPI.remove([{ uri }]);
          done = true;
        }
      } catch {
        done = false;
      }
    }

    if (!done) {
      const id = uriToId(uri);
      if (kind === "album") {
        await this.webApi(`/me/albums?ids=${encodeURIComponent(id)}`, {
          method: nextSaved ? "PUT" : "DELETE",
        });
      } else if (kind === "artist") {
        await this.webApi(`/me/following?type=artist&ids=${encodeURIComponent(id)}`, {
          method: nextSaved ? "PUT" : "DELETE",
        });
      } else if (kind === "podcast") {
        await this.webApi(`/me/shows?ids=${encodeURIComponent(id)}`, {
          method: nextSaved ? "PUT" : "DELETE",
        });
      } else if (kind === "audiobook") {
        await this.webApi(`/me/audiobooks?ids=${encodeURIComponent(id)}`, {
          method: nextSaved ? "PUT" : "DELETE",
        });
      } else if (kind === "playlist" || kind === "radio") {
        await this.webApi(`/playlists/${encodeURIComponent(id)}/followers`, {
          method: nextSaved ? "PUT" : "DELETE",
        });
      }
    }

    return nextSaved;
  }

  // ---------- Add to Playlist & Writable User Playlists ----------

  _getCurrentUsername() {
    return (
      this.platform?.getSession?.()?.username ||
      this.platform?.Session?.username ||
      this.userAPI?.getUser?.()?.username ||
      this.userAPI?.getState?.()?.username ||
      ""
    );
  }

  async getUserWritablePlaylists() {
    if (!this.rootlistAPI || !this.libraryAPI || !this.userAPI) {
      this._hydrateFromRegistryAndPlatform();
    }
    const currentUser = String(this._getCurrentUsername() || "").toLowerCase();
    const currentUserUri = currentUser ? `spotify:user:${currentUser}` : "";
    const results = [];
    const seen = new Set();

    const isWritable = (entry, uri) => {
      const isCollaborative = Boolean(entry.isCollaborative || entry.collaborative);
      if (isCollaborative) return true;
      if (entry.isOwnedBySelf === true || entry.canAdd === true || entry.capabilities?.canEditItems === true) {
        return true;
      }
      const ownerUsername = String(entry.owner?.username || entry.owner?.id || "").toLowerCase();
      const ownerUri = String(entry.owner?.uri || "").toLowerCase();
      if (currentUser) {
        if (ownerUsername === currentUser || ownerUri === currentUserUri || ownerUri.endsWith(`:user:${currentUser}`)) {
          return true;
        }
        return false;
      }
      if (entry.isOwnedBySelf === false) return false;
      if (ownerUsername === "spotify" || uriToId(uri).startsWith("37i9dQZF")) return false;
      return !isRadioEntity(uri, entry.name || entry.title || "");
    };

    const collect = (node) => {
      if (!node || typeof node !== "object") return;
      const list = Array.isArray(node) ? node : Array.isArray(node.items) ? node.items : [];
      for (const entry of list) {
        if (!entry || typeof entry !== "object") continue;
        if (entry.type === "folder" || Array.isArray(entry.items)) {
          collect(entry.items);
          continue;
        }
        const uri = entry.uri || entry.link || "";
        if (!uri || !uri.includes(":playlist:") || seen.has(uri)) continue;
        if (!isWritable(entry, uri)) continue;
        seen.add(uri);
        results.push({
          uri,
          title: entry.name || entry.title || uriToId(uri),
          image: resolveFirstImage(
            entry.images?.items?.[0]?.sources,
            entry.images,
            entry.picture,
            entry.coverArt?.sources
          ),
          trackCount: Number(entry.totalLength ?? entry.tracks?.total ?? entry.numTracks ?? 0) || 0,
          isCollaborative: Boolean(entry.isCollaborative || entry.collaborative),
        });
      }
    };

    // 1. Spotify's native RootlistAPI
    if (this.rootlistAPI && typeof this.rootlistAPI.getContents === "function") {
      try {
        const res = await this.rootlistAPI.getContents({ limit: 500 });
        collect(res);
      } catch {
        // fall through
      }
    }

    // 2. Fallback to LibraryAPI filtered to playlists
    if (!results.length && this.libraryAPI && typeof this.libraryAPI.getContents === "function") {
      try {
        const filterId =
          typeof this.libraryAPI.getContentsPrimaryFilterId === "function"
            ? this.libraryAPI.getContentsPrimaryFilterId("playlist")
            : null;
        const res = await this.libraryAPI.getContents({
          offset: 0,
          limit: 200,
          ...(filterId ? { filters: [filterId] } : {}),
        });
        collect(res);
      } catch {
        // fall through
      }
    }

    // 3. Last-resort Web API fallback
    if (!results.length) {
      try {
        const res = await this.webApi("/me/playlists?limit=50");
        collect(res);
      } catch {
        // silent
      }
    }

    return results;
  }

  async addTracksToPlaylist(playlistUri, trackUris) {
    const uris = (Array.isArray(trackUris) ? trackUris : [trackUris]).filter(Boolean);
    if (!playlistUri || !uris.length) return false;
    if (!this.playlistAPI) this._hydrateFromRegistryAndPlatform();

    if (this.playlistAPI && typeof this.playlistAPI.add === "function") {
      const attempts = [
        () => this.playlistAPI.add(playlistUri, uris, { after: "end" }),
        () => this.playlistAPI.add(playlistUri, uris, { after: { uri: "end" } }),
        () => this.playlistAPI.add(playlistUri, uris),
      ];
      for (const fn of attempts) {
        try {
          await fn();
          this.invalidateDetailCache(playlistUri);
          return true;
        } catch {
          // try next signature
        }
      }
    }

    try {
      const id = uriToId(playlistUri);
      for (let i = 0; i < uris.length; i += 100) {
        await this.webApi(`/playlists/${encodeURIComponent(id)}/tracks`, {
          method: "POST",
          body: JSON.stringify({ uris: uris.slice(i, i + 100) }),
        });
      }
      this.invalidateDetailCache(playlistUri);
      return true;
    } catch {
      return false;
    }
  }

  async addTrackToPlaylist(playlistUri, trackUri) {
    return this.addTracksToPlaylist(playlistUri, [trackUri]);
  }

  async removeTracksFromPlaylist(playlistUri, trackItems) {
    const rawList = Array.isArray(trackItems) ? trackItems : [trackItems];
    const items = rawList
      .map((it) => (typeof it === "string" ? { uri: it, uid: "" } : { uri: it?.uri || "", uid: it?.uid || "" }))
      .filter((it) => it.uri);
    if (!playlistUri || !items.length) return false;
    if (!this.playlistAPI) this._hydrateFromRegistryAndPlatform();

    if (this.playlistAPI && typeof this.playlistAPI.remove === "function") {
      const withUids = items.map((it) => (it.uid ? { uri: it.uri, uid: it.uid } : { uri: it.uri }));
      const uidOnly = items.filter((it) => it.uid).map((it) => ({ uid: it.uid }));
      const uriOnly = items.map((it) => ({ uri: it.uri }));
      const attempts = [
        () => this.playlistAPI.remove(playlistUri, withUids),
        ...(uidOnly.length === items.length ? [() => this.playlistAPI.remove(playlistUri, uidOnly)] : []),
        () => this.playlistAPI.remove(playlistUri, uriOnly),
      ];
      for (const fn of attempts) {
        try {
          await fn();
          this.invalidateDetailCache(playlistUri);
          return true;
        } catch {
          // try next signature
        }
      }
    }

    try {
      const id = uriToId(playlistUri);
      for (let i = 0; i < items.length; i += 100) {
        await this.webApi(`/playlists/${encodeURIComponent(id)}/tracks`, {
          method: "DELETE",
          body: JSON.stringify({ tracks: items.slice(i, i + 100).map((it) => ({ uri: it.uri })) }),
        });
      }
      this.invalidateDetailCache(playlistUri);
      return true;
    } catch {
      return false;
    }
  }

  async updatePlaylistDetails(playlistUri, { name, description } = {}) {
    if (!playlistUri) return false;
    const cleanName = typeof name === "string" ? name.trim() : undefined;
    const cleanDesc = typeof description === "string" ? description.trim() : undefined;
    if (!cleanName && cleanDesc === undefined) return false;
    if (!this.playlistAPI) this._hydrateFromRegistryAndPlatform();

    if (this.playlistAPI) {
      const payload = {};
      if (cleanName) payload.name = cleanName;
      if (cleanDesc !== undefined) payload.description = cleanDesc;
      const attempts = [];
      if (typeof this.playlistAPI.updateDetails === "function") {
        attempts.push(() => this.playlistAPI.updateDetails(playlistUri, payload));
      }
      if (typeof this.playlistAPI.updateMetadata === "function") {
        attempts.push(() => this.playlistAPI.updateMetadata(playlistUri, payload));
      }
      if (cleanName && typeof this.playlistAPI.setName === "function") {
        attempts.push(() => this.playlistAPI.setName(playlistUri, cleanName));
      }
      for (const fn of attempts) {
        try {
          await fn();
          this.invalidateDetailCache(playlistUri);
          return true;
        } catch {
          // try next
        }
      }
    }

    try {
      const id = uriToId(playlistUri);
      const body = {};
      if (cleanName) body.name = cleanName;
      if (cleanDesc !== undefined) body.description = cleanDesc;
      await this.webApi(`/playlists/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      this.invalidateDetailCache(playlistUri);
      return true;
    } catch {
      return false;
    }
  }

  async updatePlaylistCover(playlistUri, base64Jpeg) {
    if (!playlistUri || !base64Jpeg) return false;
    try {
      const id = uriToId(playlistUri);
      const token = await this.getAccessToken();
      if (!token) return false;
      const res = await fetch(`${WEB_API_BASE}/playlists/${encodeURIComponent(id)}/images`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "image/jpeg",
        },
        body: base64Jpeg,
      });
      if (!res.ok) return false;
      this.invalidateDetailCache(playlistUri);
      return true;
    } catch {
      return false;
    }
  }

  async reorderPlaylistTrack(playlistUri, { fromIndex, toIndex, fromUid = "", targetUid = "", afterTarget = false } = {}) {
    if (!playlistUri || fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return false;
    if (!this.playlistAPI) this._hydrateFromRegistryAndPlatform();

    if (this.playlistAPI && typeof this.playlistAPI.move === "function" && fromUid && targetUid) {
      const pos = afterTarget ? { after: targetUid } : { before: targetUid };
      const posObj = afterTarget ? { after: { uid: targetUid } } : { before: { uid: targetUid } };
      const attempts = [
        () => this.playlistAPI.move(playlistUri, [{ uid: fromUid }], posObj),
        () => this.playlistAPI.move(playlistUri, [fromUid], pos),
      ];
      for (const fn of attempts) {
        try {
          await fn();
          this.invalidateDetailCache(playlistUri);
          return true;
        } catch {
          // try next
        }
      }
    }

    try {
      const id = uriToId(playlistUri);
      const insertBefore = toIndex > fromIndex ? toIndex + 1 : toIndex;
      await this.webApi(`/playlists/${encodeURIComponent(id)}/tracks`, {
        method: "PUT",
        body: JSON.stringify({ range_start: fromIndex, insert_before: insertBefore, range_length: 1 }),
      });
      this.invalidateDetailCache(playlistUri);
      return true;
    } catch {
      return false;
    }
  }

  async getQueue() {
    if (!this.playerAPI) this._hydrateFromRegistryAndPlatform();
    const normalizeQueueItem = (raw, idx, isQueued = false) => {
      if (!raw) return null;
      const item = raw.track || raw.item || raw;
      const uri = item?.uri || raw?.uri || "";
      if (!uri || uri.startsWith("spotify:delimiter")) return null;
      const meta = item.metadata || raw.metadata || {};
      const title = item.name || item.title || meta.title || "";
      if (!title) return null;
      const artistObjs = (item.artists || [])
        .map((a) => ({
          name: a?.name || a?.profile?.name || "",
          uri: a?.uri || a?.link || "",
        }))
        .filter((a) => a.name);
      if (!artistObjs.length && (meta.artist_name || meta.artist_uri)) {
        artistObjs.push({
          name: meta.artist_name || "",
          uri: meta.artist_uri || "",
        });
      } else if (artistObjs[0] && !artistObjs[0].uri && meta.artist_uri) {
        artistObjs[0].uri = meta.artist_uri;
      }
      const artist = artistObjs.map((a) => a.name).filter(Boolean).join(", ");
      const artistUri = artistObjs[0]?.uri || meta.artist_uri || "";
      const albumName = item.album?.name || meta.album_title || "";
      const albumUri = item.album?.uri || item.album?.link || meta.album_uri || "";
      const showUri =
        [item.show?.uri, item.show?.link, albumUri].find(
          (u) => typeof u === "string" && (u.includes(":show:") || u.includes(":audiobook:"))
        ) || "";
      const image = resolveFirstImage(item.images, item.album?.images, meta.image_url, raw.images);
      const duration = item.duration?.milliseconds ?? item.duration_ms ?? Number(meta.duration || 0) ?? 0;
      return {
        index: idx,
        uri,
        uid: raw.uid || item.uid || "",
        title,
        artist,
        artists: artistObjs,
        artistUri,
        albumName,
        albumUri,
        showUri,
        image,
        duration,
        isQueued: Boolean(isQueued || raw.provider === "queue" || meta.provider === "queue"),
      };
    };

    try {
      let qRes = null;
      if (typeof this.playerAPI?.getQueue === "function") {
        qRes = await this.playerAPI.getQueue().catch(() => null);
      }
      const rawState = this.playerAPI?._state || null;
      const queuedRaw = qRes?.queued || qRes?.nextUp?.filter?.((x) => x?.provider === "queue") || [];
      const nextRaw = qRes?.nextUp || qRes?.nextTracks || rawState?.nextUpTracks || rawState?.nextTracks || rawState?.future || [];

      const queued = [];
      const nextUp = [];
      const seenUids = new Set();

      for (const r of queuedRaw) {
        const norm = normalizeQueueItem(r, queued.length + 1, true);
        if (!norm) continue;
        const k = norm.uid || `${norm.uri}:${queued.length}`;
        if (seenUids.has(k)) continue;
        seenUids.add(k);
        queued.push(norm);
      }
      for (const r of nextRaw) {
        const isQ = Boolean(r?.provider === "queue" || r?.metadata?.provider === "queue");
        const norm = normalizeQueueItem(r, (isQ ? queued.length : nextUp.length) + 1, isQ);
        if (!norm) continue;
        const k = norm.uid || `${norm.uri}:${isQ ? "q" : "n"}:${nextUp.length}`;
        if (seenUids.has(k)) continue;
        seenUids.add(k);
        if (isQ) queued.push(norm);
        else nextUp.push(norm);
      }

      if (queued.length || nextUp.length) {
        return { queued, nextUp };
      }
    } catch {
      // fall through to Web API
    }

    try {
      const res = await this.webApi("/me/player/queue");
      const list = Array.isArray(res?.queue) ? res.queue : [];
      const nextUp = list
        .map((it, i) => normalizeQueueItem(it, i + 1, false))
        .filter(Boolean);
      return { queued: [], nextUp };
    } catch {
      return { queued: [], nextUp: [] };
    }
  }

  async createPlaylistWithTrack(name, trackUri = null) {
    const cleanName = String(name || "").trim();
    if (!cleanName) return null;
    if (!this.rootlistAPI || !this.playlistAPI) this._hydrateFromRegistryAndPlatform();

    let createdUri = "";

    if (this.rootlistAPI && typeof this.rootlistAPI.createPlaylist === "function") {
      const attempts = [
        () => this.rootlistAPI.createPlaylist(cleanName, { before: "start" }),
        () => this.rootlistAPI.createPlaylist(cleanName),
      ];
      for (const fn of attempts) {
        try {
          const res = await fn();
          const uri = typeof res === "string" ? res : res?.uri || "";
          if (uri) {
            createdUri = uri;
            break;
          }
        } catch {
          // try next signature
        }
      }
    }

    if (!createdUri) {
      try {
        const username = this._getCurrentUsername();
        const endpoint = username
          ? `/users/${encodeURIComponent(username)}/playlists`
          : "/me/playlists";
        const res = await this.webApi(endpoint, {
          method: "POST",
          body: JSON.stringify({ name: cleanName, public: false }),
        });
        createdUri = res?.uri || "";
      } catch {
        return null;
      }
    }

    if (!createdUri) return null;

    if (trackUri) {
      await this.addTrackToPlaylist(createdUri, trackUri).catch(() => false);
    }

    return { uri: createdUri, title: cleanName };
  }

  // ---------- Player Mode Left Tracklist Loader ----------

  async getPlayerContextTracks(playerState) {
    if (!playerState) {
      return { title: "Tracklist", uri: "", kind: "queue", tracks: [] };
    }
    const ctxUri = playerState.contextUri || "";
    const curTrackUri = playerState.uri || "";

    // 1. Liked Songs context
    if (ctxUri.includes(":collection")) {
      try {
        const loved = await this.getLoved();
        if (loved?.tracks?.length) {
          return {
            title: loved.title || "Loved",
            uri: ctxUri,
            kind: "loved",
            tracks: loved.tracks,
          };
        }
      } catch {
        // fall through
      }
    }

    // 2. Album, Playlist, Radio, or Artist context (instant when in detail cache!)
    if (ctxUri && ["album", "playlist", "radio", "artist"].includes(uriType(ctxUri))) {
      try {
        const detail = await this.getInspectorItem(ctxUri);
        const tracks = detail?.kind === "artist" ? detail.topTracks || [] : detail?.tracks || [];
        if (tracks.length) {
          const fallbackImg = detail.image || "";
          const withArt = fallbackImg
            ? tracks.map((t) => (t.image ? t : { ...t, image: fallbackImg }))
            : tracks;
          return {
            title: detail.title || playerState.contextName || "Up Next",
            subtitle: detail.subtitle || "",
            image: detail.image || playerState.contextImage || "",
            uri: ctxUri,
            kind: detail.kind || uriType(ctxUri),
            tracks: withArt,
          };
        }
      } catch {
        // fall through
      }
    }

    // 3. Fallback: inspect PlayerAPI raw state for previousTracks + current + nextTracks
    if (this.playerAPI && typeof this.playerAPI.getState === "function") {
      try {
        const raw = this.playerAPI.getState();
        const combined = [
          ...(Array.isArray(raw?.previousTracks) ? raw.previousTracks.slice(-10) : []),
          ...(raw?.item ? [raw.item] : []),
          ...(Array.isArray(raw?.nextTracks) ? raw.nextTracks.slice(0, 40) : []),
        ]
          .map((t, i) => this._normalizeLovedTrack(t, i + 1))
          .filter(Boolean);
        if (combined.length > 1) {
          return {
            title: playerState.contextName || "Playing Queue",
            uri: ctxUri,
            kind: "queue",
            tracks: combined,
          };
        }
      } catch {
        // fall through
      }
    }

    // 4. Fallback to the current track's Album
    if (playerState.albumUri) {
      try {
        const alb = await this.getInspectorItem(playerState.albumUri);
        if (alb?.tracks?.length) {
          const fallbackImg = alb.image || playerState.image || "";
          const withArt = fallbackImg
            ? alb.tracks.map((t) => (t.image ? t : { ...t, image: fallbackImg }))
            : alb.tracks;
          return {
            title: alb.title || playerState.albumName || "Album",
            subtitle: alb.subtitle || playerState.artistText || "",
            image: alb.image || playerState.image || "",
            uri: playerState.albumUri,
            kind: "album",
            tracks: withArt,
          };
        }
      } catch {
        // fall through
      }
    }

    // 5. Minimal single-track fallback
    if (curTrackUri) {
      return {
        title: playerState.contextName || playerState.albumName || "Now Playing",
        uri: ctxUri || playerState.albumUri || "",
        kind: "queue",
        tracks: [
          {
            index: 1,
            uri: curTrackUri,
            title: playerState.name || "",
            artist: playerState.artistText || "",
            image: playerState.image || "",
            duration: playerState.duration || 0,
          },
        ],
      };
    }

    return { title: "Tracklist", uri: "", kind: "queue", tracks: [] };
  }

  // ---------- Loved / Liked Songs + Optional "Loved" Playlist ----------

  _resolveLikedSongsUri(allowGenericFallback = true) {
    // 1. Direct DI token from Symbol.for("LibraryLikedSongsUri")
    const raw = this.likedSongsUri;
    if (raw) {
      if (typeof raw === "string" && raw.includes(":collection")) return raw;
      if (typeof raw?.uri === "string" && raw.uri.includes(":collection")) return raw.uri;
      if (typeof raw?.toURI === "function") {
        try {
          const u = raw.toURI();
          if (typeof u === "string" && u.includes(":collection")) return u;
        } catch {
          // ignore
        }
      }
      if (typeof raw?.getUri === "function") {
        try {
          const u = raw.getUri();
          if (typeof u === "string" && u.includes(":collection")) return u;
        } catch {
          // ignore
        }
      }
    }

    // 2. Construct spotify:user:<username>:collection from Platform session or UserAPI
    const username = this._getCurrentUsername();
    if (username) {
      return `spotify:user:${encodeURIComponent(username)}:collection`;
    }

    // 3. Fallback to generic collection URI
    return allowGenericFallback ? "spotify:collection:tracks" : "";
  }

  _normalizeAddedAt(raw) {
    if (raw === null || raw === undefined || raw === "") return "";
    if (raw instanceof Date) {
      return Number.isNaN(raw.getTime()) ? "" : raw.toISOString();
    }
    if (typeof raw === "number") {
      if (!Number.isFinite(raw) || raw <= 0) return "";
      const ms = raw < 1e12 ? raw * 1000 : raw;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? "" : d.toISOString();
    }
    if (typeof raw === "object") {
      if (raw.isoString) return String(raw.isoString);
      if (raw.timestamp !== undefined) return this._normalizeAddedAt(raw.timestamp);
      if (raw.seconds !== undefined) return this._normalizeAddedAt(Number(raw.seconds) * 1000);
      return "";
    }
    const str = String(raw).trim();
    return str || "";
  }

  _normalizeLovedTrack(raw, index, extra = null) {
    const t = raw?.track || raw?.item || raw;
    if (!t) return null;
    const uri = t.uri || t.link || "";
    if (!uri || !uri.includes(":track:")) return null;
    const artistList = t.artists?.items || t.artists || [];
    const artistNames = artistList
      .map((a) => a?.profile?.name || a?.name)
      .filter(Boolean);
    const album = t.album || t.albumOfTrack || {};
    const addedAt = this._normalizeAddedAt(
      raw?.addedAt ??
        raw?.added_at ??
        raw?.addTime ??
        extra?.addedAt ??
        extra?.added_at ??
        extra?.addTime ??
        t.addedAt ??
        t.added_at
    );
    const artistObjs = artistList
      .map((a) => ({
        name: a?.profile?.name || a?.name || "",
        uri: a?.uri || a?.link || "",
      }))
      .filter((a) => a.name);
    const artistUris = artistObjs.map((a) => a.uri).filter(Boolean);
    return {
      index,
      uri,
      title: t.name || "",
      artist: artistNames.join(", "),
      artists: artistObjs,
      artistUri: artistUris[0] || "",
      artistUris,
      albumName: album.name || "",
      albumUri: album.uri || album.link || "",
      addedAt,
      duration:
        t.duration?.milliseconds ??
        t.duration?.totalMilliseconds ??
        t.trackDuration?.totalMilliseconds ??
        t.duration_ms ??
        (typeof t.length === "number" ? t.length * 1000 : 0),
      image: resolveFirstImage(
        album.images,
        album.coverArt?.sources,
        album.covers?.default,
        t.images
      ),
    };
  }

  async _findCustomLovedPlaylist() {
    if (!this.rootlistAPI || !this.libraryAPI) {
      this._hydrateFromRegistryAndPlatform();
    }

    const matchLoved = (entry) => {
      if (!entry || typeof entry !== "object") return null;
      const uri = entry.uri || entry.link || "";
      const name = String(entry.name || entry.title || "").trim();
      if (uri.includes(":playlist:") && name.toLowerCase() === "loved") {
        const count = entry.totalLength ?? entry.tracks?.total ?? entry.numTracks ?? null;
        return {
          uri,
          title: name,
          subtitle: entry.owner?.name || entry.owner?.display_name || "Playlist",
          image: resolveFirstImage(
            entry.images?.items?.[0]?.sources,
            entry.images,
            entry.picture,
            entry.coverArt?.sources
          ),
          meta: count != null ? `${count} songs` : "Playlist",
        };
      }
      // Recurse into playlist folders
      if (Array.isArray(entry.items)) {
        for (const child of entry.items) {
          const hit = matchLoved(child);
          if (hit) return hit;
        }
      }
      return null;
    };

    // 1. Spotify's native RootlistAPI (instant local cache of all user playlists & folders)
    if (this.rootlistAPI && typeof this.rootlistAPI.getContents === "function") {
      try {
        const root = await this.rootlistAPI.getContents({ limit: 500 });
        const hit = matchLoved(root);
        if (hit) return hit;
      } catch {
        // fall through
      }
    }

    // 2. Spotify's native LibraryAPI filtered to playlists
    if (this.libraryAPI && typeof this.libraryAPI.getContents === "function") {
      try {
        const playlistFilterId =
          typeof this.libraryAPI.getContentsPrimaryFilterId === "function"
            ? this.libraryAPI.getContentsPrimaryFilterId("playlist")
            : null;
        const queries = [
          {
            offset: 0,
            limit: 50,
            textFilter: "Loved",
            ...(playlistFilterId ? { filters: [playlistFilterId] } : {}),
          },
          {
            offset: 0,
            limit: 200,
            ...(playlistFilterId ? { filters: [playlistFilterId] } : {}),
          },
        ];
        for (const q of queries) {
          const res = await this.libraryAPI.getContents(q);
          const hit = matchLoved(res);
          if (hit) return hit;
        }
      } catch {
        // fall through
      }
    }

    // 3. Cosmos rootlist fallback
    if (this.cosmos && typeof this.cosmos.get === "function") {
      try {
        const res = await this.cosmos.get("sp://core-playlist/v1/rootlist");
        const body = res?.body || res;
        const hit = matchLoved(body);
        if (hit) return hit;
      } catch {
        // ignore
      }
    }

    return null;
  }

  async getLovedPage(offset = 0, limit = 250) {
    if (!this.libraryAPI || !this.playlistAPI || !this.rootlistAPI) {
      this._hydrateFromRegistryAndPlatform();
    }
    const likedUri = this._resolveLikedSongsUri(true);
    let rawItems = [];
    let totalCount = 0;

    if (this.libraryAPI && typeof this.libraryAPI.getTracks === "function") {
      try {
        const res = await this.libraryAPI.getTracks({ offset, limit });
        if (Array.isArray(res?.items) && res.items.length) {
          rawItems = res.items;
          totalCount = res.totalLength ?? res.unfilteredTotalLength ?? offset + rawItems.length;
        } else if (typeof res?.totalLength === "number" && res.totalLength === 0) {
          rawItems = [];
          totalCount = 0;
        }
      } catch {
        // fall through
      }
    }

    if (!rawItems.length && this.playlistAPI && typeof this.playlistAPI.getContents === "function") {
      try {
        const res = await this.playlistAPI.getContents(likedUri, { offset, limit });
        if (Array.isArray(res?.items) && res.items.length) {
          rawItems = res.items;
          totalCount = res.totalLength ?? res.unfilteredTotalLength ?? offset + rawItems.length;
        }
      } catch {
        // fall through
      }
    }

    if (!rawItems.length && offset === 0 && this.cosmos && typeof this.cosmos.get === "function") {
      try {
        const res = await this.cosmos.get(`sp://core-collection/unstable/@/list/tracks/all?limit=${limit}`);
        const list = res?.items || res?.body?.items || [];
        if (list.length) {
          rawItems = list;
          totalCount = res?.totalLength ?? res?.unfilteredLength ?? list.length;
        }
      } catch {
        // fall through
      }
    }

    if (!rawItems.length && !this.libraryAPI) {
      try {
        const res = await this.webApi(`/me/tracks?offset=${offset}&limit=${Math.min(50, limit)}`);
        if (Array.isArray(res?.items)) {
          rawItems = res.items;
          totalCount = res.total ?? offset + rawItems.length;
        }
      } catch {
        // silent
      }
    }

    const tracks = [];
    for (const raw of rawItems) {
      const norm = this._normalizeLovedTrack(raw, offset + tracks.length + 1);
      if (norm) tracks.push(norm);
    }

    return {
      uri: likedUri,
      totalCount: totalCount || offset + tracks.length,
      tracks,
      hasMore: totalCount > offset + tracks.length && tracks.length > 0,
    };
  }

  async getLoved() {
    if (!this.libraryAPI || !this.playlistAPI || !this.rootlistAPI) {
      this._hydrateFromRegistryAndPlatform();
    }

    const customLovedPromise = this._findCustomLovedPlaylist().catch(() => null);

    const [{ uri, totalCount, tracks, hasMore }, customLovedPlaylist] = await Promise.all([
      this.getLovedPage(0, 250),
      customLovedPromise,
    ]);

    return {
      title: "Loved",
      subtitle: "Your Loved Songs",
      meta: `${totalCount} ${totalCount === 1 ? "song" : "songs"}`,
      uri,
      image: tracks[0]?.image || "",
      tracks,
      totalCount,
      hasMore,
      customLovedPlaylist: customLovedPlaylist || null,
    };
  }

  async playLoved({ trackUri = null, shuffle = null } = {}) {
    if (!this.playerAPI) this._hydrateFromRegistryAndPlatform();
    const likedUri = this._resolveLikedSongsUri(false);

    // 1. Native context playback when we have the concrete user collection URI
    if (likedUri && this.playerAPI && typeof this.playerAPI.play === "function") {
      const options = {};
      if (trackUri) options.skipTo = { uri: trackUri };
      if (typeof shuffle === "boolean") {
        options.playerOptionsOverride = { shufflingContext: shuffle };
      }
      try {
        await this.playerAPI.play({ uri: likedUri }, {}, options);
        return;
      } catch {
        // fall through to track-list playback
      }
    }

    // 2. Fallback: play loaded Liked Songs track list directly
    const loved = await this.getLoved();
    const uris = (loved?.tracks || []).map((t) => t.uri).filter(Boolean);
    if (!uris.length) return;
    if (typeof shuffle === "boolean") {
      await this.setShuffle(shuffle).catch(() => {});
    }
    const startIndex = trackUri ? Math.max(0, uris.indexOf(trackUri)) : 0;
    await this.playTrackList(uris, startIndex);
  }

  // ---------- Browse Playlists & Radio (for Browse Hub) ----------

  async getBrowsePlaylists() {
    if (!this.rootlistAPI || !this.libraryAPI) {
      this._hydrateFromRegistryAndPlatform();
    }
    const items = [];
    const seen = new Set();

    const pushPlaylist = ({ uri, title, subtitle, image }) => {
      if (!uri || !uri.includes(":playlist:") || seen.has(uri)) return;
      if (isRadioEntity(uri, title, subtitle)) return;
      seen.add(uri);
      items.push({
        uri,
        title: title || uriToId(uri),
        subtitle: subtitle || "Playlist",
        image: resolveImageUrl(image),
        kind: "playlist",
      });
    };

    const walkRootlist = (list) => {
      if (!Array.isArray(list)) return;
      for (const entry of list) {
        if (!entry || typeof entry !== "object") continue;
        if (entry.type === "folder" || Array.isArray(entry.items)) {
          walkRootlist(entry.items);
          continue;
        }
        const uri = entry.uri || entry.link || "";
        if (uri.includes(":playlist:")) {
          pushPlaylist({
            uri,
            title: entry.name || entry.title || "",
            subtitle: entry.owner?.name || entry.owner?.displayName || "Playlist",
            image: resolveFirstImage(entry.images?.items?.[0]?.sources, entry.images, entry.coverArt?.sources),
          });
        }
      }
    };

    // 1. User's playlists from RootlistAPI (zero network calls)
    if (this.rootlistAPI && typeof this.rootlistAPI.getContents === "function") {
      try {
        const res = await this.rootlistAPI.getContents({ limit: 80 });
        walkRootlist(res?.items || res);
      } catch {
        // fall through
      }
    }

    // 2. Saved playlists from LibraryAPI
    if (this.libraryAPI && typeof this.libraryAPI.getContents === "function") {
      try {
        let filterId = null;
        if (typeof this.libraryAPI.getContentsPrimaryFilterId === "function") {
          filterId = this.libraryAPI.getContentsPrimaryFilterId("playlist") || null;
        }
        const res = await this.libraryAPI.getContents({
          offset: 0,
          limit: 60,
          ...(filterId ? { filters: [filterId] } : {}),
        });
        walkRootlist(res?.items || []);
      } catch {
        // fall through
      }
    }

    // 3. Curated & personalized playlists from live Home feed
    const home = await this._getRawHome();
    for (const sec of home?.sectionContainer?.sections?.items || []) {
      const secTitle = String(sec?.data?.title?.text || "");
      if (/podcast|episode|audiobook|show/i.test(secTitle)) continue;
      for (const entry of sec?.sectionItems?.items || []) {
        const d = entry?.content?.data || entry?.content;
        if (!d || d.__typename !== "Playlist") continue;
        pushPlaylist({
          uri: d.uri || entry?.uri || "",
          title: d.name || "",
          subtitle: d.ownerV2?.data?.name || secTitle || "Playlist",
          image: resolveFirstImage(d.images?.items?.[0]?.sources, d.images),
        });
      }
    }

    return items.slice(0, 60);
  }

  async getBrowseRadio() {
    const items = [];
    const seen = new Set();

    const pushRadio = ({ uri, title, subtitle, image }) => {
      if (!uri || seen.has(uri)) return;
      if (!isRadioEntity(uri, title, subtitle)) return;
      seen.add(uri);
      items.push({
        uri,
        title: title || uriToId(uri),
        subtitle: subtitle || "Spotify Radio",
        image: resolveImageUrl(image),
        kind: "radio",
      });
    };

    // 1. Radio items from Recents & Home feed
    try {
      const recents = await this.getRecents();
      for (const it of recents) {
        if (it.type === "radio") pushRadio(it);
      }
    } catch {
      // ignore
    }

    const home = await this._getRawHome();
    for (const sec of home?.sectionContainer?.sections?.items || []) {
      for (const entry of sec?.sectionItems?.items || []) {
        const d = entry?.content?.data || entry?.content;
        if (!d) continue;
        const uri = d.uri || entry?.uri || "";
        const title = d.name || "";
        const subtitle = d.ownerV2?.data?.name || sec?.data?.title?.text || "";
        pushRadio({
          uri,
          title,
          subtitle,
          image: resolveFirstImage(d.images?.items?.[0]?.sources, d.coverArt?.sources, d.images),
        });
      }
    }

    // 2. Discover popular Spotify Radio stations via 1 Pathfinder query so Browse -> Radio is always rich
    if (items.length < 18) {
      try {
        const res = await this.search("Radio");
        for (const r of [...(res.radio || []), ...(res.playlists || [])]) {
          pushRadio({
            uri: r.uri,
            title: r.title,
            subtitle: r.subtitle || "Spotify Radio",
            image: r.image,
          });
        }
      } catch {
        // ignore
      }
    }

    return items.slice(0, 48);
  }

  // ---------- Browse Genres (Search Landing & Drill-Down Navigation) ----------

  _extractBrowseCardVisuals(item, content, card, fallbackSeed, cached = null) {
    const image =
      resolveFirstImage(
        card?.artwork?.sources,
        content?.data?.cardRepresentation?.artwork?.sources,
        content?.cardRepresentation?.artwork?.sources,
        content?.artwork?.sources,
        card?.iconOverlay?.sources,
        content?.iconOverlay?.sources,
        content?.header?.backgroundImage?.sources,
        content?.header?.artwork?.sources,
        content?.data?.header?.backgroundImage?.sources,
        content?.data?.header?.artwork?.sources,
        content?.coverArt?.sources,
        content?.images?.items?.[0]?.sources,
        content?.visuals?.avatarImage?.sources,
        item?.artwork?.sources
      ) ||
      cached?.image ||
      "";

    const color =
      normalizeHexColor(card?.backgroundColor?.hex) ||
      normalizeHexColor(content?.data?.cardRepresentation?.backgroundColor?.hex) ||
      normalizeHexColor(content?.cardRepresentation?.backgroundColor?.hex) ||
      normalizeHexColor(content?.backgroundColor?.hex) ||
      normalizeHexColor(content?.header?.color?.hex) ||
      normalizeHexColor(content?.data?.header?.color?.hex) ||
      normalizeHexColor(card?.color?.hex) ||
      normalizeHexColor(content?.color?.hex) ||
      cached?.color ||
      fallbackGenreColor(fallbackSeed);

    return { image, color };
  }

  async getBrowseGenres() {
    const data = await this.pathfinder("browseAll", {
      pagePagination: { offset: 0, limit: 10 },
      sectionPagination: { offset: 0, limit: 99 },
      browseEndUserIntegration: this._getBrowseIntegration(),
    });
    const sections = data?.browseStart?.sections?.items || [];
    const genres = [];
    const seen = new Set();

    const skipPattern = /^(podcasts?|audiobooks?|live events?|merch|podcasts?\s*charts?|video|made for you)$/i;

    for (const sec of sections) {
      for (const item of sec?.sectionItems?.items || []) {
        const content = item?.content?.data || item?.content;
        const uri = item?.uri || content?.featureUri || content?.uri || "";
        if (!uri || seen.has(uri)) continue;
        const card = content?.data?.cardRepresentation || content?.cardRepresentation || content;
        const title =
          card?.title?.transformedLabel ||
          card?.title?.text ||
          content?.title?.transformedLabel ||
          content?.title?.text ||
          content?.name ||
          "";
        if (!title || skipPattern.test(title.trim())) continue;
        if (!uri.includes(":page:") && !uri.includes(":section:")) continue;
        seen.add(uri);
        const { image, color } = this._extractBrowseCardVisuals(
          item,
          content,
          card,
          `${uri}:${title}`
        );
        this._genreVisualCache.set(uri, { image, color });
        genres.push({ uri, title: title.trim(), image, color });
      }
    }
    return genres;
  }

  async getBrowsePage(uri) {
    const isSection = String(uri).includes(":section:");
    let rawContainer = null;

    if (isSection) {
      const data = await this.pathfinder("browseSection", {
        pagination: { offset: 0, limit: 30 },
        uri,
        browseEndUserIntegration: this._getBrowseIntegration(),
        includeEpisodeContentRatingsV2: false,
      });
      rawContainer = data?.browseSection || null;
    } else {
      const data = await this.pathfinder("browsePage", {
        pagePagination: { offset: 0, limit: 15 },
        sectionPagination: { offset: 0, limit: 20 },
        uri,
        browseEndUserIntegration: this._getBrowseIntegration(),
        includeEpisodeContentRatingsV2: false,
      });
      rawContainer = data?.browse || null;
    }

    if (!rawContainer) throw new Error("Could not load genre view.");

    const pageTitle =
      rawContainer?.header?.title?.transformedLabel ||
      rawContainer?.data?.title?.transformedLabel ||
      rawContainer?.data?.cardRepresentation?.title?.transformedLabel ||
      "Browse";

    const cachedPageVisual = this._genreVisualCache.get(uri) || null;
    const { image: pageImage, color: pageColor } = this._extractBrowseCardVisuals(
      null,
      rawContainer,
      rawContainer?.data?.cardRepresentation || rawContainer?.header,
      `${uri}:${pageTitle}`,
      cachedPageVisual
    );

    const rawSections = isSection
      ? [rawContainer]
      : rawContainer?.sections?.items || [];

    const subgenres = [];
    const subSeen = new Set();
    const sections = [];

    for (const sec of rawSections) {
      const secTitle =
        sec?.data?.title?.transformedLabel ||
        sec?.data?.title?.text ||
        "";
      const items = [];
      const itemSeen = new Set();

      for (const entry of sec?.sectionItems?.items || []) {
        const entryUri = entry?.uri || "";
        const wrapType = entry?.content?.__typename || "";
        const d = entry?.content?.data || entry?.content;
        if (!d) continue;

        // Sub-genre / nested browse category
        if (
          wrapType === "BrowseSectionContainerWrapper" ||
          d.__typename === "BrowseSectionContainer" ||
          d.__typename === "BrowseClientFeature" ||
          entryUri.includes(":page:")
        ) {
          const card = d?.data?.cardRepresentation || d?.cardRepresentation || d;
          const label =
            card?.title?.transformedLabel ||
            card?.title?.text ||
            d?.title?.transformedLabel ||
            d?.name ||
            "";
          const targetUri = entryUri || d?.featureUri || d?.uri || "";
          if (
            label &&
            targetUri &&
            (targetUri.includes(":page:") || targetUri.includes(":section:")) &&
            !subSeen.has(targetUri)
          ) {
            subSeen.add(targetUri);
            const cachedSub = this._genreVisualCache.get(targetUri) || null;
            const { image, color } = this._extractBrowseCardVisuals(
              entry,
              d,
              card,
              `${targetUri}:${label}`,
              cachedSub
            );
            if (image || !cachedSub) {
              this._genreVisualCache.set(targetUri, { image, color });
            }
            subgenres.push({
              uri: targetUri,
              title: label.trim(),
              image,
              color,
            });
          }
          continue;
        }

        const typeName = d.__typename || "";
        const isSpokenType = [
          "Podcast",
          "Show",
          "Episode",
          "PodcastEpisode",
          "Audiobook",
          "Chapter",
        ].includes(typeName);
        if (!["Album", "Playlist", "Artist", "Track"].includes(typeName) && !isSpokenType) continue;
        const itemUri = d.uri || entryUri;
        if (!itemUri || itemSeen.has(itemUri)) continue;
        itemSeen.add(itemUri);

        const title = d.name || d.profile?.name || "";
        const authorsText = Array.isArray(d.authors)
          ? d.authors.map((a) => a?.name || a).filter(Boolean).join(", ")
          : "";
        const subtitle =
          authorsText ||
          d.publisher?.name ||
          (typeof d.publisher === "string" ? d.publisher : "") ||
          d.podcastV2?.data?.name ||
          (d.artists?.items || []).map((a) => a?.profile?.name || a?.name).filter(Boolean).join(", ") ||
          d.ownerV2?.data?.name ||
          (d.description ? d.description.replace(/<[^>]+>/g, "").slice(0, 90) : "") ||
          "";
        let kind;
        if (
          typeName === "Audiobook" ||
          typeName === "Chapter" ||
          itemUri.includes(":audiobook:") ||
          itemUri.includes(":chapter:")
        ) {
          kind = "audiobook";
        } else if (
          isSpokenType ||
          itemUri.includes(":show:") ||
          itemUri.includes(":episode:")
        ) {
          kind = "podcast";
        } else {
          kind = isRadioEntity(itemUri, title, subtitle) ? "radio" : typeName.toLowerCase();
        }
        items.push({
          uri: itemUri,
          title,
          subtitle,
          kind,
          image: resolveFirstImage(
            d.coverArt?.sources,
            d.images?.items?.[0]?.sources,
            d.images,
            d.visuals?.avatarImage?.sources,
            d.albumOfTrack?.coverArt?.sources,
            d.podcastV2?.data?.coverArt?.sources
          ),
        });
      }

      if (items.length) {
        sections.push({
          uri: sec?.uri || "",
          title: secTitle || "Featured",
          items,
        });
      }
    }

    const fallbackPageImage = pageImage || sections[0]?.items?.[0]?.image || "";
    if (fallbackPageImage) {
      this._genreVisualCache.set(uri, { image: fallbackPageImage, color: pageColor });
    }

    return {
      uri,
      title: pageTitle,
      image: fallbackPageImage,
      color: pageColor,
      subgenres,
      sections,
    };
  }

  async getSpokenBrowse() {
    const data = await this.pathfinder("browseAll", {
      pagePagination: { offset: 0, limit: 10 },
      sectionPagination: { offset: 0, limit: 99 },
      browseEndUserIntegration: this._getBrowseIntegration(),
    });
    const sections = data?.browseStart?.sections?.items || [];
    const hubs = [];
    const seen = new Set();

    const podcastRe = /^podcasts?(?:\s*charts?)?$/i;
    const audiobookRe = /^audiobooks?$/i;

    for (const sec of sections) {
      for (const item of sec?.sectionItems?.items || []) {
        const content = item?.content?.data || item?.content;
        const uri = item?.uri || content?.featureUri || content?.uri || "";
        if (!uri || seen.has(uri)) continue;
        if (!uri.includes(":page:") && !uri.includes(":section:")) continue;
        const card = content?.data?.cardRepresentation || content?.cardRepresentation || content;
        const rawTitle =
          card?.title?.transformedLabel ||
          card?.title?.text ||
          content?.title?.transformedLabel ||
          content?.title?.text ||
          content?.name ||
          "";
        const title = rawTitle.trim();
        if (!title) continue;
        let spokenKind = "";
        if (podcastRe.test(title)) spokenKind = "podcast";
        else if (audiobookRe.test(title)) spokenKind = "audiobook";
        else continue;

        seen.add(uri);
        const { image, color } = this._extractBrowseCardVisuals(
          item,
          content,
          card,
          `${uri}:${title}`
        );
        this._genreVisualCache.set(uri, { image, color });
        hubs.push({ uri, title, image, color, spokenKind });
      }
    }

    const categories = [];
    const catSeen = new Set();
    const shelves = [];

    const mainPodcastHub = hubs.find((h) => /^podcasts?$/i.test(h.title)) || hubs.find((h) => h.spokenKind === "podcast");
    const mainBookHub = hubs.find((h) => h.spokenKind === "audiobook");
    const chartHub = hubs.find((h) => /charts?/i.test(h.title));

    if (chartHub) {
      catSeen.add(chartHub.uri);
      categories.push({ ...chartHub });
    }

    const pagesToLoad = [mainPodcastHub, mainBookHub].filter(Boolean);
    const loadedPages = await Promise.all(
      pagesToLoad.map((hub) =>
        this.getBrowsePage(hub.uri)
          .then((page) => ({ hub, page }))
          .catch(() => ({ hub, page: null }))
      )
    );

    for (const { hub, page } of loadedPages) {
      if (!page) {
        if (!catSeen.has(hub.uri)) {
          catSeen.add(hub.uri);
          categories.push({ ...hub });
        }
        continue;
      }
      for (const sub of page.subgenres || []) {
        if (!sub?.uri || catSeen.has(sub.uri)) continue;
        catSeen.add(sub.uri);
        categories.push({ ...sub, spokenKind: hub.spokenKind });
      }
      for (const sec of (page.sections || []).slice(0, 4)) {
        const spokenItems = (sec.items || []).filter(
          (it) => it && (it.kind === "podcast" || it.kind === "audiobook")
        );
        if (spokenItems.length) {
          shelves.push({
            title: sec.title,
            spokenKind: hub.spokenKind,
            items: spokenItems,
          });
        }
      }
    }

    // Ensure top-level hubs are available if no subcategories came back for a kind
    for (const hub of [mainPodcastHub, mainBookHub].filter(Boolean)) {
      const hasAnyForKind = categories.some((c) => c.spokenKind === hub.spokenKind);
      if (!hasAnyForKind && !catSeen.has(hub.uri)) {
        catSeen.add(hub.uri);
        categories.push({ ...hub });
      }
    }

    return { hubs, categories, shelves };
  }

  // ---------- Search (Artists, Albums, Playlists, Radio, Tracks) ----------

  async search(query) {
    const q = String(query || "").trim();
    if (!q) return { artists: [], albums: [], playlists: [], radio: [], tracks: [] };

    const data = await this.pathfinder("searchDesktop", {
      searchTerm: q,
      offset: 0,
      limit: 12,
      numberOfTopResults: 5,
      includeAudiobooks: false,
      includeArtistHasConcertsField: false,
      includePreReleases: true,
      includeAuthors: false,
    });
    const sv2 = data?.searchV2;
    if (!sv2) return { artists: [], albums: [], playlists: [], radio: [], tracks: [] };

    const artists = (sv2.artists?.items || [])
      .map((it) => {
        const d = it.data || it;
        return {
          uri: d.uri,
          title: d.profile?.name || d.name || "",
          subtitle: "Artist",
          image: resolveImageUrl(d.visuals?.avatarImage?.sources),
          type: "artist",
        };
      })
      .filter((x) => x.uri && x.title);

    const albums = (sv2.albumsV2?.items || [])
      .map((it) => {
        const d = it.data || it;
        return {
          uri: d.uri,
          title: d.name || "",
          subtitle: [
            (d.artists?.items || []).map((a) => a?.profile?.name).filter(Boolean).join(", "),
            d.date?.year || "",
          ]
            .filter(Boolean)
            .join(" · "),
          image: resolveImageUrl(d.coverArt?.sources),
          type: "album",
        };
      })
      .filter((x) => x.uri && x.title);

    const allPlaylists = (sv2.playlists?.items || [])
      .map((it) => {
        const d = it.data || it;
        const title = d.name || "";
        const owner = d.ownerV2?.data?.name || "";
        const radio = isRadioEntity(d.uri, title, owner);
        return {
          uri: d.uri,
          title,
          subtitle: owner || (radio ? "Spotify Radio" : "Playlist"),
          image: resolveImageUrl(d.images?.items?.[0]?.sources),
          type: radio ? "radio" : "playlist",
        };
      })
      .filter((x) => x.uri && x.title);

    const radio = allPlaylists.filter((p) => p.type === "radio");
    const playlists = allPlaylists.filter((p) => p.type !== "radio");

    const tracks = (sv2.tracksV2?.items || [])
      .map((it) => {
        const d = it.item?.data || it.data || it;
        const artistObjs = (d.artists?.items || [])
          .map((a) => ({ name: a?.profile?.name || "", uri: a?.uri || "" }))
          .filter((a) => a.name);
        return {
          uri: d.uri,
          title: d.name || "",
          artist: artistObjs.map((a) => a.name).join(", "),
          artists: artistObjs,
          artistUri: artistObjs[0]?.uri || "",
          albumName: d.albumOfTrack?.name || "",
          albumUri: d.albumOfTrack?.uri || "",
          duration: d.duration?.totalMilliseconds || 0,
          image: resolveImageUrl(d.albumOfTrack?.coverArt?.sources),
        };
      })
      .filter((x) => x.uri && x.title);

    return { artists, albums, playlists, radio, tracks };
  }

  async searchSpoken(query) {
    const q = String(query || "").trim();
    if (!q) return { podcasts: [], audiobooks: [], episodes: [] };

    const podcasts = [];
    const audiobooks = [];
    const episodes = [];
    const seenPod = new Set();
    const seenBook = new Set();
    const seenEp = new Set();

    try {
      const data = await this.pathfinder("searchDesktop", {
        searchTerm: q,
        offset: 0,
        limit: 12,
        numberOfTopResults: 5,
        includeAudiobooks: true,
        includeArtistHasConcertsField: false,
        includePreReleases: true,
        includeAuthors: true,
      });
      const sv2 = data?.searchV2;
      if (sv2) {
        for (const it of sv2.podcasts?.items || []) {
          const d = it?.data || it;
          if (!d?.uri || seenPod.has(d.uri)) continue;
          seenPod.add(d.uri);
          podcasts.push({
            uri: d.uri,
            title: d.name || "",
            subtitle: d.publisher?.name || "Podcast",
            image: resolveFirstImage(d.coverArt?.sources, d.images),
            type: "podcast",
          });
        }
        for (const it of sv2.audiobooks?.items || []) {
          const d = it?.data || it;
          if (!d?.uri || seenBook.has(d.uri)) continue;
          seenBook.add(d.uri);
          const authors = (d.authors || []).map((a) => a?.name).filter(Boolean).join(", ");
          audiobooks.push({
            uri: d.uri,
            title: d.name || "",
            subtitle: authors || d.publisher?.name || "Audiobook",
            image: resolveFirstImage(d.coverArt?.sources, d.images),
            type: "audiobook",
          });
        }
        for (const it of sv2.episodes?.items || []) {
          const d = it?.data || it;
          if (!d?.uri || seenEp.has(d.uri)) continue;
          seenEp.add(d.uri);
          const showData = d.podcastV2?.data || d.podcast || {};
          episodes.push({
            uri: d.uri,
            title: d.name || "",
            artist: showData.name || "Podcast Episode",
            albumName: showData.name || "",
            albumUri: showData.uri || "",
            duration: d.duration?.totalMilliseconds || 0,
            releaseDate: formatReleaseDate(d.releaseDate),
            image: resolveFirstImage(d.coverArt?.sources, showData.coverArt?.sources),
            isSpoken: true,
          });
        }
      }
    } catch {
      // fall through to Web API fallback below
    }

    if (!podcasts.length && !audiobooks.length && !episodes.length) {
      try {
        const res = await this.webApi(
          `/search?q=${encodeURIComponent(q)}&type=show,episode,audiobook&limit=10`
        );
        for (const s of res?.shows?.items || []) {
          if (!s?.uri || seenPod.has(s.uri)) continue;
          seenPod.add(s.uri);
          podcasts.push({
            uri: s.uri,
            title: s.name || "",
            subtitle: s.publisher || "Podcast",
            image: resolveImageUrl(s.images),
            type: "podcast",
          });
        }
        for (const b of res?.audiobooks?.items || []) {
          if (!b?.uri || seenBook.has(b.uri)) continue;
          seenBook.add(b.uri);
          const authors = (b.authors || []).map((a) => a?.name).filter(Boolean).join(", ");
          audiobooks.push({
            uri: b.uri,
            title: b.name || "",
            subtitle: authors || b.publisher || "Audiobook",
            image: resolveImageUrl(b.images),
            type: "audiobook",
          });
        }
        for (const ep of res?.episodes?.items || []) {
          if (!ep?.uri || seenEp.has(ep.uri)) continue;
          seenEp.add(ep.uri);
          episodes.push({
            uri: ep.uri,
            title: ep.name || "",
            artist: ep.show?.name || "Podcast Episode",
            albumName: ep.show?.name || "",
            albumUri: ep.show?.uri || "",
            duration: ep.duration_ms || 0,
            releaseDate: formatReleaseDate(ep.release_date),
            image: resolveImageUrl(ep.images),
            isSpoken: true,
          });
        }
      } catch {
        // silent
      }
    }

    return {
      podcasts: podcasts.filter((x) => x.uri && x.title),
      audiobooks: audiobooks.filter((x) => x.uri && x.title),
      episodes: episodes.filter((x) => x.uri && x.title),
    };
  }

  // ---------- Shared Detail Cache & Inspector Item ----------

  invalidateDetailCache(uri = null) {
    if (uri) {
      this._detailCache.delete(uri);
    } else {
      this._detailCache.clear();
    }
  }

  _setCachedDetail(uri, data) {
    if (!uri || !data) return;
    if (this._detailCache.size >= DETAIL_CACHE_MAX && !this._detailCache.has(uri)) {
      const oldestKey = this._detailCache.keys().next().value;
      if (oldestKey !== undefined) this._detailCache.delete(oldestKey);
    }
    this._detailCache.set(uri, { data, expiresAt: Date.now() + DETAIL_CACHE_TTL_MS });
  }

  async _getCachedDetail(uri, fetcher, { force = false } = {}) {
    if (!uri) return null;
    if (!force) {
      const cached = this._detailCache.get(uri);
      if (cached && Date.now() < cached.expiresAt) {
        return cached.data;
      }
      const inFlight = this._detailInFlight.get(uri);
      if (inFlight) return inFlight;
    }

    const promise = Promise.resolve()
      .then(fetcher)
      .then((data) => {
        if (data) {
          // Never cache empty playlist/radio shells that failed to load tracks
          const isEmptyPlaylistShell =
            (data.kind === "playlist" || data.kind === "radio") &&
            Array.isArray(data.tracks) &&
            data.tracks.length === 0 &&
            !data.meta;
          if (!isEmptyPlaylistShell) {
            this._setCachedDetail(uri, data);
          }
        }
        return data;
      })
      .finally(() => {
        if (this._detailInFlight.get(uri) === promise) {
          this._detailInFlight.delete(uri);
        }
      });

    this._detailInFlight.set(uri, promise);
    return promise;
  }

  async getInspectorItem(uri, opts = {}) {
    if (!uri) return null;
    const str = String(uri);
    if (str.includes(":collection")) {
      const loved = await this.getLoved(opts);
      return {
        uri: loved.uri,
        kind: "playlist",
        title: loved.title,
        subtitle: loved.subtitle,
        meta: loved.meta,
        image: loved.image,
        tracks: loved.tracks,
      };
    }
    const kind = uriType(str);
    if (kind === "album") return this.getAlbum(str, opts);
    if (kind === "artist") return this.getArtist(str, opts);
    if (kind === "podcast") return this.getShow(str, opts);
    if (kind === "audiobook") return this.getAudiobook(str, opts);
    return this.getPlaylist(str, opts);
  }

  // ---------- Spoken-Word Detail Views: Podcast Show & Audiobook ----------

  async getShow(uri, opts = {}) {
    return this._getCachedDetail(uri, () => this._fetchSpokenDetail(uri, "podcast"), opts);
  }

  async getAudiobook(uri, opts = {}) {
    return this._getCachedDetail(uri, () => this._fetchSpokenDetail(uri, "audiobook"), opts);
  }

  _normalizeSpokenItem(raw, idx, parentTitle, parentUri, parentImage) {
    if (!raw || typeof raw !== "object") return null;
    const item = raw.episode || raw.chapter || raw.item || raw;
    const uri = item.uri || raw.uri || "";
    if (!uri) return null;
    const duration =
      item.duration?.milliseconds ??
      item.duration?.totalMilliseconds ??
      item.duration_ms ??
      0;
    const resumePos =
      item.playedState?.playPositionMilliseconds ??
      item.resumePoint?.resume_position_ms ??
      item.resume_point?.resume_position_ms ??
      0;
    const played = Boolean(
      item.playedState?.isPlayed ||
        item.playedState?.state === "PLAYED" ||
        item.resumePoint?.fully_played ||
        item.resume_point?.fully_played
    );
    const progressPct =
      played
        ? 100
        : duration > 0 && resumePos > 0
          ? Math.min(99, Math.max(2, Math.round((resumePos / duration) * 100)))
          : 0;
    const releaseDate = formatReleaseDate(
      item.releaseDate || item.release_date || item.publishDate
    );
    const desc = String(item.description || item.htmlDescription || "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return {
      uri,
      title: item.name || item.title || `Episode ${idx + 1}`,
      artist: parentTitle || "",
      albumName: releaseDate || "",
      albumUri: parentUri || "",
      duration,
      image: resolveFirstImage(item.images, item.coverArt?.sources, parentImage),
      index: idx + 1,
      description: desc.length > 180 ? `${desc.slice(0, 177).trimEnd()}...` : desc,
      releaseDate,
      played,
      resumePositionMs: resumePos,
      progressPct,
      isSpoken: true,
    };
  }

  async _fetchSpokenDetail(uri, fallbackKind = "podcast") {
    if (!this.showAPI) this._hydrateFromRegistryAndPlatform();
    let targetUri = String(uri || "");
    let resolvedKind = fallbackKind;

    if (
      (targetUri.includes(":episode:") || targetUri.includes(":chapter:")) &&
      this.showAPI &&
      typeof this.showAPI.getEpisodeOrChapter === "function"
    ) {
      try {
        const ep = await this.showAPI.getEpisodeOrChapter(targetUri);
        const parentUri = ep?.show?.uri || ep?.audiobook?.uri || "";
        if (parentUri) {
          targetUri = parentUri;
          if (parentUri.includes(":audiobook:")) resolvedKind = "audiobook";
        }
      } catch {
        // continue with targetUri
      }
    }

    if (this.showAPI && typeof this.showAPI.getMetadata === "function") {
      try {
        const [meta, contents] = await Promise.all([
          this.showAPI.getMetadata(targetUri),
          typeof this.showAPI.getContents === "function"
            ? this.showAPI.getContents(targetUri, { offset: 0, limit: 100 })
            : Promise.resolve(null),
        ]);
        if (meta && (meta.name || meta.uri)) {
          const isBook =
            resolvedKind === "audiobook" ||
            targetUri.includes(":audiobook:") ||
            meta.type === "audiobook" ||
            meta.mediaType === "audiobook" ||
            Boolean(meta.authors?.length);
          const kind = isBook ? "audiobook" : "podcast";
          const title = meta.name || (isBook ? "Audiobook" : "Podcast");
          const authors = Array.isArray(meta.authors)
            ? meta.authors.map((a) => a?.name || a).filter(Boolean).join(", ")
            : "";
          const publisher =
            authors ||
            meta.publisher?.name ||
            (typeof meta.publisher === "string" ? meta.publisher : "") ||
            (isBook ? "Audiobook" : "Podcast");
          const image = resolveFirstImage(meta.images, meta.coverArt?.sources, meta.coverArt);
          const rawItems = contents?.items || meta.episodes?.items || meta.chapters?.items || [];
          const tracks = rawItems
            .map((it, idx) => this._normalizeSpokenItem(it, idx, title, targetUri, image))
            .filter(Boolean);
          const totalCount = contents?.totalLength || contents?.totalCount || tracks.length;
          const unit = isBook ? "chapter" : "episode";
          const desc = String(meta.description || "")
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .trim();
          return {
            uri: meta.uri || targetUri,
            kind,
            title,
            subtitle: publisher,
            meta: totalCount ? `${totalCount} ${unit}${totalCount === 1 ? "" : "s"}` : "",
            description: desc,
            image,
            tracks,
          };
        }
      } catch {
        // fall through to Web API
      }
    }

    const id = uriToId(targetUri);
    const isBook = resolvedKind === "audiobook" || targetUri.includes(":audiobook:");
    if (isBook) {
      const book = await this.webApi(`/audiobooks/${encodeURIComponent(id)}`);
      const title = book?.name || "Audiobook";
      const authors = (book?.authors || []).map((a) => a?.name).filter(Boolean).join(", ");
      const image = resolveImageUrl(book?.images);
      const rawChapters = book?.chapters?.items || [];
      const tracks = rawChapters
        .map((it, idx) => this._normalizeSpokenItem(it, idx, title, targetUri, image))
        .filter(Boolean);
      const total = book?.total_chapters || tracks.length;
      return {
        uri: book?.uri || targetUri,
        kind: "audiobook",
        title,
        subtitle: authors || book?.publisher || "Audiobook",
        meta: total ? `${total} chapter${total === 1 ? "" : "s"}` : "",
        description: book?.description || "",
        image,
        tracks,
      };
    }

    const show = await this.webApi(`/shows/${encodeURIComponent(id)}`);
    const title = show?.name || "Podcast";
    const image = resolveImageUrl(show?.images);
    const rawEpisodes = show?.episodes?.items || [];
    const tracks = rawEpisodes
      .map((it, idx) => this._normalizeSpokenItem(it, idx, title, targetUri, image))
      .filter(Boolean);
    const total = show?.total_episodes || tracks.length;
    return {
      uri: show?.uri || targetUri,
      kind: "podcast",
      title,
      subtitle: show?.publisher || "Podcast",
      meta: total ? `${total} episode${total === 1 ? "" : "s"}` : "",
      description: show?.description || "",
      image,
      tracks,
    };
  }

  // ---------- Custom Detail Views: Album, Playlist/Radio, Artist ----------

  async getAlbum(uri, opts = {}) {
    return this._getCachedDetail(uri, () => this._fetchAlbum(uri), opts);
  }

  async _fetchAlbum(uri) {
    // 1. Prefer Pathfinder GraphQL (zero Web API rate limits!)
    for (const opName of ["getAlbum", "getAlbumNameAndTracks"]) {
      try {
        const data = await this.pathfinder(opName, {
          uri,
          locale: "",
          offset: 0,
          limit: 100,
        });
        const alb = data?.albumUnion;
        if (alb) {
          const img = resolveImageUrl(alb.coverArt?.sources);
          const rawTracks = alb.tracksV2?.items || alb.tracks?.items || [];
          const artistsList = (alb.artists?.items || [])
            .map((a) => ({ name: a?.profile?.name || a?.name || "", uri: a?.uri || "" }))
            .filter((a) => a.name);
          return {
            uri,
            kind: "album",
            title: alb.name || "",
            subtitle: artistsList.map((a) => a.name).join(", "),
            artists: artistsList,
            artistUri: artistsList[0]?.uri || "",
            meta: [alb.type?.toLowerCase(), alb.date?.year, `${rawTracks.length} songs`]
              .filter(Boolean)
              .join(" · "),
            image: img,
            tracks: rawTracks.map((entry, i) => {
              const t = entry.track || entry;
              const tArtists = (t.artists?.items || [])
                .map((a) => ({ name: a?.profile?.name || a?.name || "", uri: a?.uri || "" }))
                .filter((a) => a.name);
              return {
                index: i + 1,
                uri: t.uri,
                title: t.name,
                artist: tArtists.map((a) => a.name).join(", "),
                artists: tArtists,
                artistUri: tArtists[0]?.uri || "",
                duration: t.duration?.totalMilliseconds || 0,
                image: img,
              };
            }),
          };
        }
      } catch {
        // try next op
      }
    }

    // 2. Single Web API fallback
    const id = uriToId(uri);
    const data = await this.webApi(`/albums/${id}`);
    const img = resolveImageUrl(data.images);
    const albumArtists = (data.artists || [])
      .map((a) => ({ name: a?.name || "", uri: a?.uri || "" }))
      .filter((a) => a.name);
    return {
      uri: data.uri || uri,
      kind: "album",
      title: data.name,
      subtitle: albumArtists.map((a) => a.name).join(", "),
      artists: albumArtists,
      artistUri: albumArtists[0]?.uri || "",
      meta: [data.album_type, (data.release_date || "").slice(0, 4), `${data.total_tracks || 0} songs`]
        .filter(Boolean)
        .join(" · "),
      image: img,
      tracks: (data.tracks?.items || []).map((t, i) => {
        const tArtists = (t.artists || [])
          .map((a) => ({ name: a?.name || "", uri: a?.uri || "" }))
          .filter((a) => a.name);
        return {
          index: i + 1,
          uri: t.uri,
          title: t.name,
          artist: tArtists.map((a) => a.name).join(", "),
          artists: tArtists,
          artistUri: tArtists[0]?.uri || "",
          duration: t.duration_ms || 0,
          image: img,
        };
      }),
    };
  }

  async getPlaylist(uri, opts = {}) {
    return this._getCachedDetail(uri, () => this._fetchPlaylist(uri), opts);
  }

  async _fetchPlaylist(uri) {
    if (!this.playlistAPI || !this.cosmos) {
      this._hydrateFromRegistryAndPlatform();
    }
    if (!this.playlistAPI && !this.registry) {
      const seenObj = new Set();
      this._walkReactTree(document.getElementById("main") || document.body, seenObj);
      this._hydrateFromRegistryAndPlatform();
    }

    const extractPlaylistTracks = (rawItems) => {
      if (!Array.isArray(rawItems)) return [];
      const tracks = [];
      for (const entry of rawItems) {
        const t = this._normalizeLovedTrack(entry?.itemV2?.data || entry, tracks.length + 1, entry);
        if (t) {
          t.uid = entry?.uid || entry?.rowId || entry?.item?.uid || "";
          tracks.push(t);
        }
      }
      return tracks;
    };

    let bestMeta = null;
    const recordMeta = (metaObj, totalHint = 0) => {
      if (!metaObj || typeof metaObj !== "object") return;
      const name = metaObj.name || metaObj.title || "";
      const owner =
        metaObj.owner?.displayName ||
        metaObj.owner?.name ||
        metaObj.ownerV2?.data?.name ||
        "";
      const image = resolveFirstImage(
        metaObj.images?.items?.[0]?.sources,
        metaObj.images,
        metaObj.picture,
        metaObj.coverArt?.sources
      );
      if (name || image || totalHint) {
        bestMeta = {
          title: name || bestMeta?.title || "",
          subtitle: owner || bestMeta?.subtitle || "",
          image: image || bestMeta?.image || "",
          total: totalHint || bestMeta?.total || 0,
        };
      }
    };

    // 1. Prefer Spotify's native PlaylistAPI (exact Spotify 1.3 signatures: 3-arg getPlaylist + simple getContents)
    if (this.playlistAPI) {
      try {
        let meta = null;
        let contents = null;

        // 1a. Try Spotify 1.3's 3-arg getPlaylist(uri, metadataOptions, contentsOptions) first
        if (typeof this.playlistAPI.getPlaylist === "function") {
          for (const args of [
            [uri, {}, { offset: 0, limit: 200 }],
            [uri, { withSync: false }, { offset: 0, limit: 200 }],
            [uri],
          ]) {
            try {
              const full = await this.playlistAPI.getPlaylist(...args);
              if (full?.metadata) meta = full.metadata;
              else if (full?.name && !meta) meta = full;
              const cand = full?.contents || full?.tracks;
              if (cand?.items?.length) {
                contents = cand;
                break;
              }
            } catch {
              // try next signature
            }
          }
        }

        // 1b. Try getMetadata + simple getContents({ offset: 0, limit: 200 })
        if (!contents?.items?.length) {
          const [mRes, cRes] = await Promise.all([
            !meta && typeof this.playlistAPI.getMetadata === "function"
              ? this.playlistAPI.getMetadata(uri).catch(() => null)
              : Promise.resolve(meta),
            typeof this.playlistAPI.getContents === "function"
              ? this.playlistAPI.getContents(uri, { offset: 0, limit: 200 }).catch(() => null)
              : Promise.resolve(null),
          ]);
          if (mRes) meta = mRes;
          if (cRes?.items?.length) contents = cRes;
        }

        // 1c. For uncached personalized mixes (e.g. Electronic Indie Pop Mix), trigger resync once and re-read
        if (!contents?.items?.length && typeof this.playlistAPI.resync === "function") {
          try {
            await this.playlistAPI.resync(uri).catch(() => {});
            const cRes =
              typeof this.playlistAPI.getContents === "function"
                ? await this.playlistAPI.getContents(uri, { offset: 0, limit: 200 }).catch(() => null)
                : null;
            if (cRes?.items?.length) contents = cRes;
            if (!meta?.name && typeof this.playlistAPI.getMetadata === "function") {
              meta = (await this.playlistAPI.getMetadata(uri).catch(() => null)) || meta;
            }
          } catch {
            // ignore
          }
        }

        let rawItems = contents?.items || [];
        const total = contents?.totalLength ?? meta?.totalLength ?? rawItems.length;
        // Paginate beyond the first 200 tracks so large playlists load completely
        if (
          rawItems.length > 0 &&
          total > rawItems.length &&
          typeof this.playlistAPI.getContents === "function"
        ) {
          const maxTracks = Math.min(total, 2000);
          let nextOffset = rawItems.length;
          while (nextOffset < maxTracks) {
            try {
              const page = await this.playlistAPI.getContents(uri, { offset: nextOffset, limit: 200 });
              const batch = page?.items || [];
              if (!batch.length) break;
              rawItems = rawItems.concat(batch);
              nextOffset += batch.length;
              if (batch.length < 200) break;
            } catch {
              break;
            }
          }
        }
        const tracks = extractPlaylistTracks(rawItems);
        recordMeta(meta, total);

        if (tracks.length > 0 || (meta?.name && total === 0 && contents)) {
          const title = meta?.name || bestMeta?.title || "";
          const radio = isRadioEntity(uri, title);
          return {
            uri,
            kind: radio ? "radio" : "playlist",
            title,
            description: meta?.description || "",
            subtitle:
              meta?.owner?.displayName ||
              meta?.owner?.name ||
              bestMeta?.subtitle ||
              (radio ? "Spotify Radio" : ""),
            meta: `${total || tracks.length} songs`,
            image: resolveFirstImage(meta?.images?.items?.[0]?.sources, meta?.images, bestMeta?.image),
            tracks,
          };
        }
      } catch {
        // fall through
      }
    }

    // 2. Try Cosmos core-playlist endpoint (Spotify Desktop returns tracks in body.rows OR body.items)
    if (this.cosmos && typeof this.cosmos.get === "function") {
      const cosmosUrls = [
        `sp://core-playlist/v1/playlist/${uri}?response-format=json`,
        `sp://core-playlist/v1/playlist/${uri}`,
      ];
      for (const url of cosmosUrls) {
        try {
          const res = await this.cosmos.get(url);
          let body = res?.body ?? res;
          if (typeof body === "string") {
            try {
              body = JSON.parse(body);
            } catch {
              body = null;
            }
          }
          if (!body || typeof body !== "object") continue;
          const meta = body.playlist || body.metadata || {};
          const rawItems = body.rows || body.items || body.contents?.items || [];
          const tracks = extractPlaylistTracks(rawItems);
          recordMeta(meta, body.unfilteredLength || rawItems.length);
          if (tracks.length > 0 || (meta.name && rawItems.length === 0 && Array.isArray(body.rows))) {
            const title = meta.name || bestMeta?.title || "";
            const radio = isRadioEntity(uri, title);
            return {
              uri,
              kind: radio ? "radio" : "playlist",
              title,
              subtitle: meta.owner?.name || bestMeta?.subtitle || (radio ? "Spotify Radio" : ""),
              meta: `${tracks.length} songs`,
              image: resolveFirstImage(meta.picture, meta.images, bestMeta?.image),
              tracks,
            };
          }
        } catch {
          // try next URL
        }
      }
    }

    // 3. Try Pathfinder fetchPlaylist if captured in runtime ops
    try {
      const data = await this.pathfinder("fetchPlaylist", {
        uri,
        offset: 0,
        limit: 100,
        enableWatchFeedEntrypoint: false,
      });
      const pl = data?.playlistV2;
      if (pl && pl.__typename === "Playlist") {
        const rawItems = pl.content?.items || [];
        const tracks = extractPlaylistTracks(rawItems);
        recordMeta(pl, pl.content?.totalCount || tracks.length);
        const title = pl.name || bestMeta?.title || "";
        const radio = isRadioEntity(uri, title);
        if (tracks.length > 0 || (pl.content?.totalCount ?? 0) === 0) {
          return {
            uri,
            kind: radio ? "radio" : "playlist",
            title,
            subtitle: pl.ownerV2?.data?.name || bestMeta?.subtitle || (radio ? "Spotify Radio" : ""),
            meta: `${pl.content?.totalCount || tracks.length} songs`,
            image: resolveFirstImage(pl.images?.items?.[0]?.sources, bestMeta?.image),
            tracks,
          };
        }
      }
    } catch {
      // fall through
    }

    // 4. If this playlist is currently playing in Spotify, pull live tracks from PlayerAPI queue before touching Web API!
    if (this.playerAPI && typeof this.playerAPI.getState === "function") {
      try {
        const raw = this.playerAPI.getState();
        if (raw?.context?.uri === uri) {
          const combined = [
            ...(Array.isArray(raw.previousTracks) ? raw.previousTracks.slice(-20) : []),
            ...(raw.item ? [raw.item] : []),
            ...(Array.isArray(raw.nextTracks) ? raw.nextTracks.slice(0, 60) : []),
          ];
          const tracks = extractPlaylistTracks(combined);
          if (tracks.length) {
            const title =
              bestMeta?.title ||
              raw.context?.metadata?.context_description ||
              raw.context?.metadata?.title ||
              "";
            const radio = isRadioEntity(uri, title);
            return {
              uri,
              kind: radio ? "radio" : "playlist",
              title,
              subtitle: bestMeta?.subtitle || (radio ? "Spotify Radio" : "Spotify"),
              meta: `${bestMeta?.total || tracks.length} songs`,
              image: resolveFirstImage(
                bestMeta?.image,
                raw.context?.metadata?.image_url,
                raw.item?.album?.images
              ),
              tracks,
            };
          }
        }
      } catch {
        // fall through
      }
    }

    // 5. Last-resort single Web API call (skip for Spotify-owned 37i9dQZF... playlists which Web API rate-limits/blocks)
    const id = uriToId(uri);
    if (id.startsWith("37i9dQZF")) {
      const title = bestMeta?.title || "";
      const radio = isRadioEntity(uri, title);
      return {
        uri,
        kind: radio ? "radio" : "playlist",
        title,
        subtitle: bestMeta?.subtitle || (radio ? "Spotify Radio" : "Spotify"),
        meta: bestMeta?.total ? `${bestMeta.total} songs` : "",
        image: bestMeta?.image || "",
        tracks: [],
      };
    }

    try {
      const data = await this.webApi(`/playlists/${id}`);
      const title = data.name || bestMeta?.title || "Playlist";
      const radio = isRadioEntity(uri, title);
      const rawItems = data.tracks?.items || data.items?.items || [];
      const tracks = extractPlaylistTracks(rawItems);
      return {
        uri: data.uri || uri,
        kind: radio ? "radio" : "playlist",
        title,
        subtitle: data.owner?.display_name || bestMeta?.subtitle || "",
        meta: `${data.tracks?.total || tracks.length} songs`,
        image: resolveFirstImage(data.images, bestMeta?.image),
        tracks,
      };
    } catch (err) {
      if (bestMeta) {
        const radio = isRadioEntity(uri, bestMeta.title);
        return {
          uri,
          kind: radio ? "radio" : "playlist",
          title: bestMeta.title || "Playlist",
          subtitle: bestMeta.subtitle || "",
          meta: `${bestMeta.total || 0} songs`,
          image: bestMeta.image || "",
          tracks: [],
        };
      }
      throw err;
    }
  }

  async getArtist(uri, opts = {}) {
    return this._getCachedDetail(uri, () => this._fetchArtist(uri), opts);
  }

  _stripHtmlToText(raw) {
    if (!raw) return "";
    return String(raw)
      .replace(/<\s*br\s*\/?>/gi, "\n")
      .replace(/<\/\s*p\s*>/gi, "\n\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&nbsp;/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  _normalizeArtistRelease(r, fallbackType = "album") {
    if (!r?.uri || !r?.name) return null;
    const year = r.date?.year || (r.date?.isoString ? String(r.date.isoString).slice(0, 4) : "");
    const dateKey =
      r.date?.isoString ||
      (r.date?.year
        ? `${r.date.year}-${String(r.date.month || 1).padStart(2, "0")}-${String(r.date.day || 1).padStart(2, "0")}`
        : "");
    return {
      uri: r.uri,
      title: r.name,
      year: year ? String(year) : "",
      date: dateKey,
      type: String(r.type || fallbackType || "album").toLowerCase(),
      trackCount: Number(r.tracks?.totalCount ?? r.totalTracks ?? 0) || 0,
      image: resolveImageUrl(r.coverArt?.sources || r.images),
    };
  }

  _sortReleasesNewest(list) {
    return [...list].sort((x, y) => {
      if (x.date && y.date && x.date !== y.date) return y.date.localeCompare(x.date);
      return (Number(y.year) || 0) - (Number(x.year) || 0);
    });
  }

  _dedupeReleases(list) {
    const seen = new Set();
    const out = [];
    for (const item of list) {
      if (!item?.uri || seen.has(item.uri)) continue;
      seen.add(item.uri);
      out.push(item);
    }
    return out;
  }

  async _fetchArtist(uri) {
    try {
      const data = await this.pathfinder("queryArtistOverview", { uri, locale: "" });
      const a = data?.artistUnion;
      if (a) {
        const topTracks = (a.discography?.topTracks?.items || []).map((entry, i) => {
          const t = entry.track || entry;
          const artistItems = t.artists?.items || [];
          const artistUris = artistItems.map((x) => x?.uri).filter(Boolean);
          return {
            index: i + 1,
            uri: t.uri,
            title: t.name,
            artist:
              artistItems.map((x) => x?.profile?.name).filter(Boolean).join(", ") ||
              a.profile?.name ||
              "",
            artistUri: artistUris[0] || uri,
            artistUris: artistUris.length ? artistUris : [uri],
            albumName: t.albumOfTrack?.name || "",
            albumUri: t.albumOfTrack?.uri || "",
            duration: t.duration?.totalMilliseconds || 0,
            playcount: Number(t.playcount) || 0,
            image: resolveImageUrl(t.albumOfTrack?.coverArt?.sources),
          };
        });

        const extractReleases = (group, label) =>
          (group?.items || []).flatMap((g) =>
            (g?.releases?.items || [g])
              .map((r) => this._normalizeArtistRelease(r, label))
              .filter(Boolean)
          );

        const latestRelease = this._normalizeArtistRelease(a.discography?.latest, "single");
        const albums = this._dedupeReleases(
          this._sortReleasesNewest(extractReleases(a.discography?.albums, "album"))
        );
        const singles = this._dedupeReleases(
          this._sortReleasesNewest(extractReleases(a.discography?.singles, "single"))
        );
        const allReleases = this._dedupeReleases(
          this._sortReleasesNewest([...(latestRelease ? [latestRelease] : []), ...albums, ...singles])
        );
        const recentReleases = allReleases.slice(0, 12);

        const relatedArtists = (a.relatedContent?.relatedArtists?.items || [])
          .map((item) => {
            const rel = item?.data || item;
            const relUri = rel?.uri || "";
            const relTitle = rel?.profile?.name || rel?.name || "";
            if (!relUri || !relTitle) return null;
            return {
              uri: relUri,
              title: relTitle,
              image: resolveFirstImage(rel?.visuals?.avatarImage?.sources, rel?.images),
              kind: "artist",
            };
          })
          .filter(Boolean);

        const monthlyListeners = Number(a.stats?.monthlyListeners) || 0;
        const followers = Number(a.stats?.followers) || 0;
        const worldRank = Number(a.stats?.worldRank) || 0;

        const pickWidestImage = (...candidates) => {
          for (const src of candidates) {
            if (!src) continue;
            if (Array.isArray(src) && src.length) {
              const widest = [...src].sort(
                (x, y) => (y?.width || y?.maxWidth || 0) - (x?.width || x?.maxWidth || 0)
              )[0];
              const url = resolveImageUrl(widest?.url || widest?.uri || "");
              if (url) return url;
            } else {
              const url = resolveImageUrl(src);
              if (url) return url;
            }
          }
          return "";
        };

        const headerImage = pickWidestImage(
          a.headerImage?.data?.sources,
          a.visuals?.headerImage?.sources,
          a.visuals?.gallery?.items?.[0]?.sources
        );

        return {
          uri,
          kind: "artist",
          title: a.profile?.name || "",
          subtitle: monthlyListeners
            ? `${monthlyListeners.toLocaleString()} monthly listeners`
            : followers
              ? `${followers.toLocaleString()} followers`
              : "Artist",
          image: resolveImageUrl(a.visuals?.avatarImage?.sources),
          headerImage,
          verified: Boolean(a.profile?.verified),
          bio: this._stripHtmlToText(a.profile?.biography?.text || ""),
          monthlyListeners,
          followers,
          worldRank,
          latestRelease,
          topTracks,
          albums,
          singles,
          recentReleases,
          allReleases,
          relatedArtists,
        };
      }
    } catch {
      // fall through
    }

    const id = uriToId(uri);
    const [artist, albumsRes, topRes, relatedRes] = await Promise.all([
      this.webApi(`/artists/${id}`),
      this.webApi(`/artists/${id}/albums?include_groups=album,single&limit=30`),
      this.webApi(`/artists/${id}/top-tracks?market=from_token`).catch(() => null),
      this.webApi(`/artists/${id}/related-artists`).catch(() => null),
    ]);
    const mappedReleases = this._dedupeReleases(
      this._sortReleasesNewest(
        (albumsRes.items || []).map((alb) => ({
          uri: alb.uri,
          title: alb.name,
          year: (alb.release_date || "").slice(0, 4),
          date: alb.release_date || "",
          type: (alb.album_group || alb.album_type || "album").toLowerCase(),
          trackCount: Number(alb.total_tracks) || 0,
          image: resolveImageUrl(alb.images),
        }))
      )
    );
    const albums = mappedReleases.filter((r) => r.type === "album");
    const singles = mappedReleases.filter((r) => r.type !== "album");
    const topTracks = (topRes?.tracks || []).map((t, i) => ({
      index: i + 1,
      uri: t.uri,
      title: t.name,
      artist: (t.artists || []).map((x) => x?.name).filter(Boolean).join(", ") || artist.name || "",
      artistUri: t.artists?.[0]?.uri || uri,
      artistUris: (t.artists || []).map((x) => x?.uri).filter(Boolean),
      albumName: t.album?.name || "",
      albumUri: t.album?.uri || "",
      duration: t.duration_ms || 0,
      playcount: 0,
      image: resolveImageUrl(t.album?.images),
    }));
    const relatedArtists = (relatedRes?.artists || [])
      .filter((rel) => rel?.uri && rel?.name)
      .map((rel) => ({
        uri: rel.uri,
        title: rel.name,
        image: resolveImageUrl(rel.images),
        kind: "artist",
      }));
    const followers = Number(artist.followers?.total) || 0;

    return {
      uri,
      kind: "artist",
      title: artist.name,
      subtitle: (artist.genres || []).slice(0, 3).join(", ") || "Artist",
      image: resolveImageUrl(artist.images),
      headerImage: "",
      verified: false,
      bio: "",
      monthlyListeners: 0,
      followers,
      worldRank: 0,
      latestRelease: mappedReleases[0] || null,
      topTracks,
      albums,
      singles,
      recentReleases: mappedReleases.slice(0, 12),
      allReleases: mappedReleases,
      relatedArtists,
    };
  }

  _trackMatchesArtist(track, artistUri, artistNameLower) {
    if (!track) return false;
    if (artistUri) {
      if (track.artistUri === artistUri) return true;
      if (Array.isArray(track.artistUris) && track.artistUris.includes(artistUri)) return true;
    }
    if (artistNameLower && track.artist) {
      const names = String(track.artist)
        .split(",")
        .map((s) => s.trim().toLowerCase());
      if (names.includes(artistNameLower)) return true;
    }
    return false;
  }

  async getArtistLikedTracks(artistUri, artistName = "") {
    if (!artistUri) return [];
    if (!this.libraryAPI || !this.cosmos) {
      this._hydrateFromRegistryAndPlatform();
    }
    const id = uriToId(artistUri);
    const artistNameLower = String(artistName || "").trim().toLowerCase();
    const seen = new Set();
    const results = [];

    const pushNorm = (raw) => {
      const norm = this._normalizeLovedTrack(raw, results.length + 1);
      if (!norm || seen.has(norm.uri)) return;
      seen.add(norm.uri);
      results.push(norm);
    };

    // 1. Native Cosmos per-artist Liked Songs collection (fast, exact, covers full library)
    if (id && this.cosmos && typeof this.cosmos.get === "function") {
      try {
        const res = await this.cosmos.get(
          `sp://core-collection/unstable/@/list/tracks/artist/${id}?limit=100`
        );
        const list = res?.items || res?.body?.items || [];
        for (const item of list) pushNorm(item);
      } catch {
        // fall through
      }
    }

    // 2. Fallback: local LibraryAPI.getTracks scan (zero network calls)
    if (!results.length && this.libraryAPI && typeof this.libraryAPI.getTracks === "function") {
      try {
        const res = await this.libraryAPI.getTracks({ offset: 0, limit: 500 });
        for (const raw of res?.items || []) {
          const norm = this._normalizeLovedTrack(raw, results.length + 1);
          if (norm && !seen.has(norm.uri) && this._trackMatchesArtist(norm, artistUri, artistNameLower)) {
            seen.add(norm.uri);
            results.push(norm);
          }
        }
      } catch {
        // silent
      }
    }

    return results;
  }

  async _getRecentlyPlayedTrackPool(force = false) {
    const now = Date.now();
    if (!force && this._recentTracksCache && now - this._recentTracksCache.ts < 60000) {
      return this._recentTracksCache.tracks;
    }
    if (!this.recentsAPI || !this.cosmos) {
      this._hydrateFromRegistryAndPlatform();
    }

    const seen = new Set();
    const tracks = [];

    const pushTrack = (raw, playedAt = 0) => {
      const norm = this._normalizeLovedTrack(raw, tracks.length + 1);
      if (!norm || seen.has(norm.uri)) return;
      seen.add(norm.uri);
      tracks.push({ ...norm, playedAt });
    };

    const walkRecentEntry = (entry) => {
      if (!entry || typeof entry !== "object") return;
      const ent = entry.item || entry.entity || entry.content?.data || entry;
      const uri = ent?.uri || entry?.uri || "";
      const ts = entry?.timestamp || entry?.lastPlayedTime || entry?.played_at || 0;
      if (uri && uri.includes(":track:")) {
        pushTrack(ent, ts);
      }
      if (Array.isArray(entry.groups)) {
        for (const g of entry.groups) walkRecentEntry(g);
      }
      if (Array.isArray(entry.children)) {
        for (const ch of entry.children) walkRecentEntry(ch);
      }
    };

    if (this.recentsAPI && typeof this.recentsAPI.getContents === "function") {
      try {
        const res = await this.recentsAPI.getContents(0, 100, [], true);
        const list = res?.items?.items || res?.items || res?.groups || [];
        for (const entry of list) walkRecentEntry(entry);
      } catch {
        // fall through
      }
    }

    if (tracks.length < 15) {
      try {
        const recent = await this.webApi("/me/player/recently-played?limit=50");
        for (const entry of recent?.items || []) {
          if (entry?.track) {
            pushTrack(entry.track, entry.played_at || 0);
          }
        }
      } catch {
        // silent
      }
    }

    this._recentTracksCache = { ts: now, tracks };
    return tracks;
  }

  async getArtistRecentTracks(artistUri, artistName = "", opts = {}) {
    if (!artistUri) return [];
    const artistNameLower = String(artistName || "").trim().toLowerCase();
    const pool = await this._getRecentlyPlayedTrackPool(Boolean(opts.force));
    const matched = [];
    for (const t of pool) {
      if (this._trackMatchesArtist(t, artistUri, artistNameLower)) {
        matched.push({ ...t, index: matched.length + 1 });
      }
    }
    return matched;
  }

  async getArtistPersonalData(artistUri, artistName = "", opts = {}) {
    const [likedTracks, recentTracks] = await Promise.all([
      this.getArtistLikedTracks(artistUri, artistName).catch(() => []),
      this.getArtistRecentTracks(artistUri, artistName, opts).catch(() => []),
    ]);
    return { likedTracks, recentTracks };
  }

  async getRadioUriForSeed(seedUri) {
    if (!seedUri) return null;
    const cleanSeed = String(seedUri).trim();

    const extractRadioUri = (payload) => {
      if (!payload) return null;
      let obj = payload;
      if (typeof obj === "string") {
        try {
          obj = JSON.parse(obj);
        } catch {
          return null;
        }
      }
      if (obj?.body) {
        const inner = extractRadioUri(obj.body);
        if (inner) return inner;
      }
      if (typeof obj?.mediaItems?.[0]?.uri === "string" && obj.mediaItems[0].uri) {
        return obj.mediaItems[0].uri;
      }
      if (typeof obj?.uri === "string" && (obj.uri.includes(":playlist:") || obj.uri.includes(":station:"))) {
        return obj.uri;
      }
      return null;
    };

    // 1. Spotify's internal Cosmos transport (native desktop session auth, zero CORS)
    if (this.cosmos && typeof this.cosmos.get === "function") {
      try {
        const res = await this.cosmos.get(
          `hm://inspiredby-mix/v2/seed_to_playlist/${cleanSeed}?response-format=json`
        );
        const uri = extractRadioUri(res);
        if (uri) return uri;
      } catch {
        // try direct spclient below
      }
    }

    // 2. Direct spclient inspiredby-mix endpoint
    try {
      const token = await this.getAccessToken();
      if (token) {
        const res = await fetch(
          `https://spclient.wg.spotify.com/inspiredby-mix/v2/seed_to_playlist/${encodeURIComponent(cleanSeed)}?response-format=json`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              ...(window.__toddifyNet?.clientToken ? { "client-token": window.__toddifyNet.clientToken } : {}),
            },
          }
        );
        if (res.ok) {
          const json = await res.json();
          const uri = extractRadioUri(json);
          if (uri) return uri;
        }
      }
    } catch {
      // fall through
    }

    // 3. Internal Cosmos radio-apollo fallback
    if (this.cosmos && typeof this.cosmos.get === "function") {
      try {
        const res = await this.cosmos.get(
          `sp://radio-apollo/v3/stations/${cleanSeed}?autoplay=true&count=50`
        );
        const uri = extractRadioUri(res);
        if (uri) return uri;
      } catch {
        // fall through
      }
    }

    // 4. Playable station URI fallback for track / artist / album seeds
    const kind = uriType(cleanSeed);
    const id = uriToId(cleanSeed);
    if (id && (kind === "track" || kind === "artist" || kind === "album")) {
      return `spotify:station:${kind}:${id}`;
    }

    return null;
  }
}

export const spotify = new SpotifyBridge();
