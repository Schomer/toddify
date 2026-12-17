import { icons } from "./icons.js";
import { formatDuration, formatReleaseDate } from "./spotify.js";

export function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const FALLBACK_GENRE_TINTS = [
  "#263142",
  "#2f273c",
  "#1f3532",
  "#3b272c",
  "#363022",
  "#24343f",
  "#332838",
  "#253429",
];

function resolveGenreTint(color, title) {
  if (color && /^#[0-9a-f]{3,8}$/i.test(String(color).trim())) {
    return String(color).trim();
  }
  const str = String(title || "");
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_GENRE_TINTS[hash % FALLBACK_GENRE_TINTS.length];
}

let curvedSliderSeq = 0;

function cubicAt(p0, p1, p2, p3, t) {
  const mt = 1 - t;
  return mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3;
}

function solveCubicT(x0, x1, x2, x3, targetX) {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) * 0.5;
    if (cubicAt(x0, x1, x2, x3, mid) < targetX) lo = mid;
    else hi = mid;
  }
  return (lo + hi) * 0.5;
}

function splitCubic(x0, y0, x1, y1, x2, y2, x3, y3, t) {
  const lerp = (a, b) => a + (b - a) * t;
  const ax = lerp(x0, x1), ay = lerp(y0, y1);
  const bx = lerp(x1, x2), by = lerp(y1, y2);
  const cx = lerp(x2, x3), cy = lerp(y2, y3);
  const dx = lerp(ax, bx), dy = lerp(ay, by);
  const ex = lerp(bx, cx), ey = lerp(by, cy);
  const fx = lerp(dx, ex), fy = lerp(dy, ey);
  return {
    first: [x0, y0, ax, ay, dx, dy, fx, fy],
    second: [fx, fy, ex, ey, cx, cy, x3, y3],
  };
}

export function buildCurvedSliderGeometry(
  ratio,
  width = 260,
  height = 26,
  { edgeToEdge = false } = {}
) {
  const w = Math.max(72, Math.round(Number(width) || 260));
  const h = height;
  const pad = edgeToEdge ? 0 : 6;
  const minX = pad;
  const maxX = w - pad;
  const baseY = 19;
  const peakY = 8;
  const clamped = Math.min(1, Math.max(0, Number(ratio) || 0));
  const cx = minX + (maxX - minX) * clamped;
  const dotX = edgeToEdge ? Math.min(w - 5, Math.max(5, cx)) : cx;
  const halfW = Math.min(20, Math.max(12, (maxX - minX) * 0.14));
  const leftFull = cx - halfW;
  const rightFull = cx + halfW;

  const lx1 = leftFull + halfW * 0.52;
  const lx2 = cx - halfW * 0.48;
  const rx1 = cx + halfW * 0.48;
  const rx2 = rightFull - halfW * 0.52;

  let d = "";
  if (cx <= minX + 0.05) {
    d = `M ${cx.toFixed(2)} ${peakY}`;
  } else if (leftFull < minX) {
    const t = solveCubicT(leftFull, lx1, lx2, cx, minX);
    const [sx0, sy0, sx1, sy1, sx2, sy2, sx3, sy3] = splitCubic(
      leftFull, baseY, lx1, baseY, lx2, peakY, cx, peakY, t
    ).second;
    d = `M ${sx0.toFixed(2)} ${sy0.toFixed(2)} C ${sx1.toFixed(2)} ${sy1.toFixed(2)}, ${sx2.toFixed(2)} ${sy2.toFixed(2)}, ${sx3.toFixed(2)} ${sy3.toFixed(2)}`;
  } else {
    d = `M ${minX} ${baseY}`;
    if (leftFull > minX + 0.25) {
      d += ` L ${leftFull.toFixed(2)} ${baseY}`;
    }
    d += ` C ${lx1.toFixed(2)} ${baseY}, ${lx2.toFixed(2)} ${peakY}, ${cx.toFixed(2)} ${peakY}`;
  }

  if (cx < maxX - 0.05) {
    if (rightFull > maxX) {
      const t = solveCubicT(cx, rx1, rx2, rightFull, maxX);
      const [, , fx1, fy1, fx2, fy2, fx3, fy3] = splitCubic(
        cx, peakY, rx1, peakY, rx2, baseY, rightFull, baseY, t
      ).first;
      d += ` C ${fx1.toFixed(2)} ${fy1.toFixed(2)}, ${fx2.toFixed(2)} ${fy2.toFixed(2)}, ${fx3.toFixed(2)} ${fy3.toFixed(2)}`;
    } else {
      d += ` C ${rx1.toFixed(2)} ${peakY}, ${rx2.toFixed(2)} ${baseY}, ${rightFull.toFixed(2)} ${baseY}`;
      if (maxX > rightFull + 0.25) {
        d += ` L ${maxX} ${baseY}`;
      }
    }
  }

  return { w, h, cx: Number(cx.toFixed(2)), dotX: Number(dotX.toFixed(2)), baseY, d };
}

function renderCurvedSlider({
  min = 0,
  max = 100,
  value = 0,
  action = "",
  ariaLabel = "",
  edgeToEdge = false,
}) {
  const clipId = `td-cs-${++curvedSliderSeq}`;
  const ratio = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  const g = buildCurvedSliderGeometry(ratio, 260, 26, { edgeToEdge });
  return `<div class="td-curved-slider${edgeToEdge ? " is-edge-to-edge" : ""}">
    <svg class="td-curved-svg" viewBox="0 0 ${g.w} ${g.h}" aria-hidden="true">
      <defs>
        <clipPath id="${clipId}">
          <rect class="td-curved-clip-rect" x="0" y="0" width="${g.cx}" height="${g.h}" />
        </clipPath>
      </defs>
      <path class="td-curved-track" d="${g.d}" />
      <path class="td-curved-fill" d="${g.d}" clip-path="url(#${clipId})" />
      <circle class="td-curved-dot" cx="${g.dotX}" cy="${g.baseY}" r="4" />
    </svg>
    <input
      class="td-range"
      type="range"
      min="${min}"
      max="${max}"
      value="${value}"
      data-action="${esc(action)}"
      aria-label="${esc(ariaLabel)}"
    />
  </div>`;
}

function renderThumb(url, { round = false, alt = "", cls = "td-thumb", iconSize = 16 } = {}) {
  const roundCls = round ? " is-round" : "";
  if (url) {
    return `<img class="${cls}${roundCls}" src="${esc(url)}" alt="${esc(alt)}" loading="lazy" />`;
  }
  const placeholderCls = cls === "td-track-thumb" ? "td-track-thumb-placeholder" : "td-thumb-placeholder";
  return `<div class="${placeholderCls}${roundCls}">${icons.music(iconSize)}</div>`;
}

function matchesQuery(q, ...fields) {
  if (!q) return true;
  const needle = q.toLowerCase();
  return fields.some((f) => String(f || "").toLowerCase().includes(needle));
}

function renderScopeBanner(scopeLabel, query) {
  if (!query || !query.trim()) return "";
  return `<div class="td-scope-banner">
    <span>Showing results for <strong>${esc(query)}</strong> in ${esc(scopeLabel)}</span>
    <button class="td-subtle-btn" type="button" data-clear-search>Clear search</button>
  </div>`;
}

function resolvePlayingSidebarMeta(playerState, inspectedUri) {
  const hasSource = Boolean(
    playerState && (playerState.contextUri || playerState.albumUri || playerState.artistUri)
  );
  let targetUri = "";
  if (playerState) {
    const ctx = playerState.contextUri || "";
    const isInspectableCtx =
      ctx.includes(":playlist:") ||
      ctx.includes(":album:") ||
      ctx.includes(":artist:") ||
      ctx.includes(":station:") ||
      ctx.includes(":show:") ||
      ctx.includes(":audiobook:") ||
      ctx.includes(":collection");
    targetUri = isInspectableCtx ? ctx : playerState.albumUri || playerState.artistUri || "";
  }
  const isActive = Boolean(
    inspectedUri &&
      targetUri &&
      (inspectedUri === targetUri ||
        (inspectedUri.includes(":collection") && targetUri.includes(":collection")))
  );
  const title = isActive
    ? "Hide Playing List Sidebar"
    : playerState?.contextName
      ? `Show in Sidebar — ${playerState.contextName}`
      : playerState?.albumName
        ? `Show in Sidebar — ${playerState.albumName}`
        : "Show Playing Track in Sidebar";
  return { hasSource, isActive, title };
}

export function formatPlaybackSpeed(speed) {
  const n = Number(speed);
  if (!Number.isFinite(n) || n <= 0) return "1x";
  const rounded = Math.round(n * 100) / 100;
  return `${Number(rounded.toFixed(2))}x`;
}

export function renderPlayingSidebarButton(playerState = null, inspectedUri = null, sidebarSide = "right") {
  const { hasSource, isActive, title } = resolvePlayingSidebarMeta(playerState, inspectedUri);
  const sideIcon = sidebarSide === "left" ? icons.sidebar(15) : icons.sidebarRight(15);
  return `<button class="td-playing-sidebar-btn${isActive ? " is-active" : ""}" type="button" data-action="toggle-playing-sidebar" aria-pressed="${isActive}" title="${esc(title)}" aria-label="${esc(title)}"${hasSource ? "" : " disabled"}>${sideIcon}</button>`;
}

export function renderViewToggle(
  viewMode,
  { playerState = null, inspectedUri = null, showSidebarBtn = true, sidebarSide = "right" } = {}
) {
  const mode = viewMode === "list" ? "list" : "cards";
  const toggleHtml = `<div class="td-view-toggle" role="group" aria-label="View layout">
    <button class="td-toggle-btn" type="button" data-view-mode="cards" aria-pressed="${mode === "cards"}" title="Cards view" aria-label="Cards view">${icons.grid(14)}</button>
    <button class="td-toggle-btn" type="button" data-view-mode="list" aria-pressed="${mode === "list"}" title="List view" aria-label="List view">${icons.list(14)}</button>
  </div>`;
  if (!showSidebarBtn) return toggleHtml;
  return `${toggleHtml}${renderPlayingSidebarButton(playerState, inspectedUri, sidebarSide)}`;
}

function previewAttrs({ title, subtitle, image, kind }) {
  return `data-preview-title="${esc(title || "")}" data-preview-sub="${esc(subtitle || "")}" data-preview-image="${esc(image || "")}" data-preview-kind="${esc(kind || "")}"`;
}

function renderArtistLinks(
  item,
  { cls = "td-detail-link", navAttr = "data-inspect-uri", fallbackUri = "", fallbackKind = "" } = {}
) {
  if (!item) return "";
  const makeBtn = (uri, label, kind = "") => {
    const k =
      kind ||
      (uri.includes(":show:") ? "podcast" : uri.includes(":audiobook:") ? "audiobook" : "artist");
    if (navAttr === "data-player-navigate-uri") {
      return `<button class="${cls}" type="button" data-player-navigate-uri="${esc(uri)}">${esc(label)}</button>`;
    }
    if (navAttr === "data-open-uri") {
      return `<button class="${cls}" type="button" data-open-uri="${esc(uri)}">${esc(label)}</button>`;
    }
    return `<button class="${cls}" type="button" data-inspect-uri="${esc(uri)}" data-preview-title="${esc(label)}" data-preview-kind="${esc(k)}">${esc(label)}</button>`;
  };

  if (Array.isArray(item.artists) && item.artists.length && item.artists.some((a) => a?.uri)) {
    return item.artists
      .map((a) => (a?.name ? (a.uri ? makeBtn(a.uri, a.name, "artist") : esc(a.name)) : ""))
      .filter(Boolean)
      .join(", ");
  }

  const label = item.artist || item.artistText || item.subtitle || "";
  if (!label) return "";
  const spokenFallback =
    item.showUri ||
    (item.albumUri && (item.albumUri.includes(":show:") || item.albumUri.includes(":audiobook:"))
      ? item.albumUri
      : "") ||
    (item.contextUri && (item.contextUri.includes(":show:") || item.contextUri.includes(":audiobook:"))
      ? item.contextUri
      : "");
  const uri = item.artistUri || spokenFallback || fallbackUri || "";
  if (uri) {
    const kind =
      fallbackKind ||
      (uri.includes(":show:") ? "podcast" : uri.includes(":audiobook:") ? "audiobook" : "artist");
    return makeBtn(uri, label, kind);
  }
  return esc(label);
}

function renderSkeletonGrid(count = 8, viewMode = "cards") {
  if (viewMode === "list") {
    return `<div class="td-list td-skeleton-list" aria-busy="true" aria-label="Loading">${Array.from({ length: count })
      .map(
        () => `<div class="td-skeleton-row">
          <div class="td-skeleton-thumb"></div>
          <div class="td-skeleton-lines">
            <div class="td-skeleton-line is-title"></div>
            <div class="td-skeleton-line is-sub"></div>
          </div>
        </div>`
      )
      .join("")}</div>`;
  }
  return `<div class="td-card-grid td-skeleton-grid" aria-busy="true" aria-label="Loading">${Array.from({ length: count })
    .map(
      () => `<div class="td-skeleton-card">
        <div class="td-skeleton-art"></div>
        <div class="td-skeleton-line is-title"></div>
        <div class="td-skeleton-line is-sub"></div>
      </div>`
    )
    .join("")}</div>`;
}

function renderSkeletonTracks(count = 8) {
  return `<div class="td-list td-skeleton-list" aria-busy="true" aria-label="Loading tracks">${Array.from({ length: count })
    .map(
      () => `<div class="td-skeleton-row is-track">
        <div class="td-skeleton-num"></div>
        <div class="td-skeleton-thumb"></div>
        <div class="td-skeleton-lines">
          <div class="td-skeleton-line is-title"></div>
          <div class="td-skeleton-line is-sub"></div>
        </div>
        <div class="td-skeleton-dur"></div>
      </div>`
    )
    .join("")}</div>`;
}

function renderEmptyState({ icon = null, title = "", subtitle = "", actionLabel = "", actionAttr = "" } = {}) {
  const iconHtml = icon || icons.music(22);
  return `<div class="td-empty-state">
    <div class="td-empty-icon">${iconHtml}</div>
    ${title ? `<div class="td-empty-title">${esc(title)}</div>` : ""}
    ${subtitle ? `<div class="td-empty-sub">${esc(subtitle)}</div>` : ""}
    ${actionLabel && actionAttr ? `<button class="td-subtle-btn td-empty-action" type="button" ${actionAttr}>${esc(actionLabel)}</button>` : ""}
  </div>`;
}

function contextMenuAttrs({
  uri,
  kind = "",
  title = "",
  subtitle = "",
  image = "",
  artistUri = "",
  albumUri = "",
  playlistUri = "",
  trackUid = "",
}) {
  if (!uri) return "";
  return [
    `data-ctx-uri="${esc(uri)}"`,
    kind ? `data-ctx-kind="${esc(kind)}"` : "",
    title ? `data-ctx-title="${esc(title)}"` : "",
    subtitle ? `data-ctx-sub="${esc(subtitle)}"` : "",
    image ? `data-ctx-image="${esc(image)}"` : "",
    artistUri ? `data-ctx-artist-uri="${esc(artistUri)}"` : "",
    albumUri ? `data-ctx-album-uri="${esc(albumUri)}"` : "",
    playlistUri ? `data-ctx-playlist-uri="${esc(playlistUri)}"` : "",
    trackUid ? `data-ctx-track-uid="${esc(trackUid)}"` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function isContextPlaying(playerState, uri) {
  if (!playerState || playerState.isPaused || !uri) return false;
  return (
    playerState.contextUri === uri ||
    playerState.albumUri === uri ||
    playerState.uri === uri
  );
}

function isContextActive(playerState, uri) {
  if (!playerState || !uri) return false;
  if (playerState.contextUri) return playerState.contextUri === uri;
  return playerState.albumUri === uri || playerState.uri === uri;
}

function renderTrackRadioButton(uri, title = "", size = 14) {
  if (!uri) return `<span></span>`;
  return `<button class="td-icon-btn td-track-radio-btn" type="button" data-radio-seed="${esc(uri)}" title="Start Song Radio" aria-label="Start radio from ${esc(title || "this song")}">${icons.radio(size)}</button>`;
}

function formatKindLabel(val) {
  const s = String(val || "").trim();
  return s.toLowerCase() === "ep" ? "EP" : s;
}

function renderTrackActions(track, { lovedTrackSet = null, size = 14 } = {}) {
  const uri = track?.uri || "";
  if (!uri) return `<span></span>`;
  const isLoved = Boolean(
    lovedTrackSet && typeof lovedTrackSet.has === "function" && lovedTrackSet.has(uri)
  );
  const title = track?.title || "this song";
  const artist = track?.artist || "";
  return `<div class="td-track-actions">
    <button class="td-icon-btn td-track-heart-btn${isLoved ? " is-loved" : ""}" type="button" data-toggle-track-love="${esc(uri)}" aria-pressed="${isLoved}" title="${isLoved ? "Remove from Loved" : "Save to Loved"}" aria-label="${isLoved ? `Remove ${esc(title)} from Loved` : `Save ${esc(title)} to Loved`}">${isLoved ? icons.heartFilled(size) : icons.heart(size)}</button>
    <button class="td-icon-btn td-track-add-btn" type="button" data-add-to-playlist="${esc(uri)}" data-track-title="${esc(track?.title || "")}" data-track-artist="${esc(artist)}" title="Add to Playlist" aria-label="Add ${esc(title)} to playlist">${icons.plus(size)}</button>
    <button class="td-icon-btn td-track-radio-btn" type="button" data-radio-seed="${esc(uri)}" title="Start Song Radio" aria-label="Start radio from ${esc(title)}">${icons.radio(size)}</button>
  </div>`;
}

function renderSaveButton(uri, kind, isSaved = false, { iconOnly = false } = {}) {
  if (!uri) return "";
  const isArtist = kind === "artist";
  const saved = Boolean(isSaved);
  const icon = isArtist
    ? saved
      ? icons.userCheck(14)
      : icons.userPlus(14)
    : saved
      ? icons.bookmarkFilled(14)
      : icons.bookmark(14);
  const label = isArtist ? (saved ? "Following" : "Follow") : saved ? "Saved" : "Save";
  if (iconOnly) {
    return `<button class="td-subtle-btn td-icon-only td-save-btn${saved ? " is-saved" : ""}" type="button" data-toggle-save-uri="${esc(uri)}" data-save-kind="${esc(kind || "")}" aria-pressed="${saved}" title="${label}" aria-label="${label}">${icon}</button>`;
  }
  return `<button class="td-subtle-btn td-save-btn${saved ? " is-saved" : ""}" type="button" data-toggle-save-uri="${esc(uri)}" data-save-kind="${esc(kind || "")}" aria-pressed="${saved}">${icon}<span>${label}</span></button>`;
}

function renderPinButton({ uri, title = "", subtitle = "", image = "", kind = "", isPinned = false, iconOnly = false }) {
  if (!uri) return "";
  const pinned = Boolean(isPinned);
  const label = pinned ? "Unpin from Home" : "Pin to Home";
  if (iconOnly) {
    return `<button class="td-subtle-btn td-icon-only td-pin-btn${pinned ? " is-pinned" : ""}" type="button" data-toggle-pin="${esc(uri)}" ${previewAttrs({ title, subtitle, image, kind })} aria-pressed="${pinned}" title="${label}" aria-label="${label}">${pinned ? icons.pinFilled(14) : icons.pin(14)}</button>`;
  }
  return `<button class="td-subtle-btn td-pin-btn${pinned ? " is-pinned" : ""}" type="button" data-toggle-pin="${esc(uri)}" ${previewAttrs({ title, subtitle, image, kind })} aria-pressed="${pinned}" title="${label}">${pinned ? icons.pinFilled(14) : icons.pin(14)}<span>${pinned ? "Pinned" : "Pin"}</span></button>`;
}

function sortTracks(tracks, sortBy = "added", sortDir = "asc") {
  if (!Array.isArray(tracks) || tracks.length <= 1) return tracks || [];
  const dir = sortDir === "desc" ? -1 : 1;
  if (sortBy === "added") {
    return dir === -1 ? [...tracks].reverse() : [...tracks];
  }
  const cmpStr = (a, b) =>
    String(a || "").localeCompare(String(b || ""), undefined, { sensitivity: "base" });
  return [...tracks].sort((a, b) => {
    let diff = 0;
    if (sortBy === "title") {
      diff = cmpStr(a.title, b.title);
    } else if (sortBy === "artist") {
      diff = cmpStr(a.artist, b.artist) || cmpStr(a.title, b.title);
    } else if (sortBy === "album") {
      diff = cmpStr(a.albumName, b.albumName) || cmpStr(a.title, b.title);
    } else if (sortBy === "duration") {
      diff = (Number(a.duration) || 0) - (Number(b.duration) || 0);
    }
    return diff * dir;
  });
}

function renderSortBar(sortBy = "added", sortDir = "asc") {
  const by = sortBy || "added";
  const isDesc = sortDir === "desc";
  return `<div class="td-sort-bar" role="group" aria-label="Sort tracks">
    <select class="td-sort-select" data-sort-by aria-label="Sort tracks by">
      <option value="added"${by === "added" ? " selected" : ""}>Date Added</option>
      <option value="title"${by === "title" ? " selected" : ""}>Title</option>
      <option value="artist"${by === "artist" ? " selected" : ""}>Artist</option>
      <option value="album"${by === "album" ? " selected" : ""}>Album</option>
      <option value="duration"${by === "duration" ? " selected" : ""}>Duration</option>
    </select>
    <button class="td-icon-btn td-sort-dir-btn" type="button" data-sort-dir="${isDesc ? "desc" : "asc"}" title="${isDesc ? "Descending" : "Ascending"}" aria-label="${isDesc ? "Sort descending (switch to ascending)" : "Sort ascending (switch to descending)"}">${isDesc ? icons.sortDesc(14) : icons.sortAsc(14)}</button>
  </div>`;
}

function formatFilteredSubtitle(subtitle, type, showType) {
  const sub = String(subtitle || "").trim();
  if (showType) return sub || type || "";
  if (!sub || sub.toLowerCase() === String(type || "").toLowerCase()) return "";
  return sub;
}

function renderMediaCard({
  uri,
  title,
  subtitle = "",
  subtitleHtml = null,
  meta = "",
  image = "",
  kind = "",
  round = false,
  active = false,
  isPlaying = false,
  selected = false,
  showRadio = false,
  radioSeedUri = null,
  playAttrs = null,
  clickPlay = false,
  contextUri = null,
  contextKind = null,
  artistUri = "",
  albumUri = "",
}) {
  const cls = ["td-card", active ? "is-playing" : "", selected ? "is-selected" : ""]
    .filter(Boolean)
    .join(" ");
  const roundCls = round ? " is-round" : "";
  const artHtml = image
    ? `<img class="td-card-art${roundCls}" src="${esc(image)}" alt="${esc(title)}" loading="lazy" />`
    : `<div class="td-card-art-placeholder${roundCls}">${icons.music(28)}</div>`;
  const clickAttr = clickPlay && playAttrs ? playAttrs : uri ? `data-inspect-uri="${esc(uri)}"` : "";
  const playAction = isPlaying ? `data-action="toggle-play"` : playAttrs || `data-play-uri="${esc(uri)}"`;
  const playLabel = isPlaying ? `Pause ${title}` : `Play ${title}`;
  const playIcon = isPlaying ? icons.pause(16) : icons.play(16);
  const seedUri = radioSeedUri || uri;
  const ctxAttrs = contextMenuAttrs({
    uri: contextUri || uri,
    kind: contextKind || kind,
    title,
    subtitle,
    image,
    artistUri,
    albumUri,
  });

  return `<article class="${cls}" ${clickAttr} ${previewAttrs({ title, subtitle, image, kind })} ${ctxAttrs}>
    <div class="td-card-art-wrap${roundCls}">
      ${artHtml}
      ${
        showRadio && seedUri
          ? `<button class="td-card-radio" type="button" data-radio-seed="${esc(seedUri)}" title="Start Radio" aria-label="Start radio for ${esc(title)}">${icons.radio(14)}</button>`
          : ""
      }
      <button class="td-card-play" type="button" ${playAction} aria-label="${esc(playLabel)}">${playIcon}</button>
    </div>
    <div class="td-card-body">
      <div class="td-card-title" title="${esc(title)}">${esc(title)}</div>
      ${subtitleHtml != null || subtitle ? `<div class="td-card-sub" title="${esc(subtitle)}">${subtitleHtml ?? esc(subtitle)}</div>` : ""}
      ${meta ? `<div class="td-card-meta">${esc(meta)}</div>` : ""}
    </div>
  </article>`;
}

function renderMediaRow({
  uri,
  title,
  subtitle = "",
  subtitleHtml = null,
  meta = "",
  badge = "",
  image = "",
  kind = "",
  round = false,
  active = false,
  isPlaying = false,
  selected = false,
  showRadio = false,
  compact = false,
  playAttrs = null,
  clickPlay = false,
  artistUri = "",
  albumUri = "",
}) {
  const cls = [
    "td-row",
    compact ? "is-compact" : "",
    active ? "is-playing" : "",
    selected ? "is-selected" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const clickAttr = clickPlay && playAttrs ? playAttrs : `data-inspect-uri="${esc(uri)}"`;
  const playAction = isPlaying ? `data-action="toggle-play"` : playAttrs || `data-play-uri="${esc(uri)}"`;
  const playLabel = isPlaying ? `Pause ${title}` : `Play ${title}`;
  const playIcon = isPlaying ? icons.pause(15) : icons.play(15);
  const ctxAttrs = contextMenuAttrs({ uri, kind, title, subtitle, image, artistUri, albumUri });

  return `<div class="${cls}" ${clickAttr} ${previewAttrs({ title, subtitle, image, kind })} ${ctxAttrs}>
    ${renderThumb(image, { round, alt: title })}
    <div class="td-row-primary">
      <div class="td-row-title">${esc(title)}</div>
      ${subtitleHtml != null || subtitle ? `<div class="td-row-sub">${subtitleHtml ?? esc(subtitle)}</div>` : ""}
    </div>
    ${compact ? "" : `<div class="td-row-meta">${esc(meta)}</div>`}
    ${compact ? "" : badge ? `<span class="td-badge">${esc(formatKindLabel(badge))}</span>` : "<span></span>"}
    <div class="td-row-actions">
      ${
        showRadio
          ? `<button class="td-icon-btn td-row-play" type="button" data-radio-seed="${esc(uri)}" title="Start Radio" aria-label="Start radio for ${esc(title)}">${icons.radio(14)}</button>`
          : ""
      }
      <button class="td-icon-btn td-row-play" type="button" ${playAction} aria-label="${esc(playLabel)}">${playIcon}</button>
    </div>
  </div>`;
}

function renderGenreItems(genres, viewMode, { compactIfNoArt = false } = {}) {
  const hasAnyArt = genres.some((g) => Boolean(g.image));
  if (compactIfNoArt && !hasAnyArt) {
    return `<div class="td-subgenre-pills">
      ${genres
        .map((g) => {
          const tint = resolveGenreTint(g.color, g.title);
          return `<button class="td-subgenre-pill" type="button" data-open-browse="${esc(g.uri)}" data-browse-title="${esc(g.title)}" style="--td-genre-tint:${esc(tint)}">
            <span class="td-subgenre-dot" aria-hidden="true"></span>
            <span class="td-subgenre-label">${esc(g.title)}</span>
            <span class="td-genre-chevron">${icons.forward(13)}</span>
          </button>`;
        })
        .join("")}
    </div>`;
  }

  if (viewMode === "list") {
    return `<div class="td-genre-list">
      ${genres
        .map((g) => {
          const tint = resolveGenreTint(g.color, g.title);
          const thumbEl = g.image
            ? `<span class="td-genre-thumb"><img src="${esc(g.image)}" alt="" loading="lazy" /></span>`
            : `<span class="td-genre-thumb-placeholder">${icons.music(15)}</span>`;
          return `<button class="td-genre-row" type="button" data-open-browse="${esc(g.uri)}" data-browse-title="${esc(g.title)}" style="--td-genre-tint:${esc(tint)}">
            ${thumbEl}
            <span class="td-genre-label">${esc(g.title)}</span>
            <span class="td-genre-chevron">${icons.forward(14)}</span>
          </button>`;
        })
        .join("")}
    </div>`;
  }

  return `<div class="td-genre-grid">
    ${genres
      .map((g) => {
        const tint = resolveGenreTint(g.color, g.title);
        return `<button class="td-genre-card" type="button" data-open-browse="${esc(g.uri)}" data-browse-title="${esc(g.title)}" style="--td-genre-tint:${esc(tint)}">
          ${g.image ? `<img class="td-genre-card-art" src="${esc(g.image)}" alt="" loading="lazy" />` : ""}
          <div class="td-genre-card-scrim"></div>
          <span class="td-genre-card-title">${esc(g.title)}</span>
          <span class="td-genre-card-chevron">${icons.forward(14)}</span>
        </button>`;
      })
      .join("")}
  </div>`;
}

// ---------- Home View ----------

export function renderHomeView({
  loading,
  error,
  data,
  filter = "all",
  expandedSection = null,
  pinnedItems = [],
  filterQuery,
  viewMode = "cards",
  inspectedUri = null,
  playerState,
}) {
  const q = (filterQuery || "").trim();
  const isExpanded = Boolean(expandedSection);
  const HOME_LIST_CAP = 5;
  const cardContainerCls = isExpanded ? "td-card-grid" : "td-card-row";
  const pinnedContainerCls = isExpanded ? "td-pinned-grid" : "td-pinned-row";
  const sliceForList = (arr) => (!isExpanded && !q ? arr.slice(0, HOME_LIST_CAP) : arr);
  const renderShelfHeader = (title, count, sectionId, { cardMin = 4 } = {}) => {
    const canShowMore =
      !isExpanded &&
      Boolean(sectionId) &&
      (viewMode === "list" ? count > HOME_LIST_CAP : count > cardMin);
    const showMoreBtn = canShowMore
      ? `<button class="td-show-more-btn" type="button" data-open-home-section="${esc(sectionId)}"><span>Show More</span>${icons.forward(13)}</button>`
      : "";
    return `<div class="td-section-header">
      <div class="td-page-actions">
        <h2 class="td-section-title">${title}</h2>
        <span class="td-section-count">${count}</span>
      </div>
      ${showMoreBtn}
    </div>`;
  };
  const homeFilters = [
    { id: "all", label: "All" },
    { id: "music", label: "Music" },
    { id: "podcast", label: "Podcasts" },
    { id: "audiobook", label: "Audiobooks" },
  ];
  const activeFilter = homeFilters.some((f) => f.id === filter) ? filter : "all";
  const chipsHtml = `<div class="td-filters" role="group" aria-label="Home category">${homeFilters
    .map(
      (f) =>
        `<button class="td-chip" type="button" data-home-filter="${f.id}" aria-pressed="${activeFilter === f.id}">${f.label}</button>`
    )
    .join("")}</div>`;

  const headerHtml = `<div class="td-page-header">
    <div>
      <h1 class="td-page-title">Home</h1>
      <p class="td-page-subtitle">New releases, episodes, and relevant picks across your tastes</p>
    </div>
    <div class="td-page-actions">${renderViewToggle(viewMode, { playerState, inspectedUri })}</div>
  </div>`;

  const playingCtx = playerState?.contextUri || "";
  const playingAlbum = playerState?.albumUri || "";
  const playingUri = playerState?.uri || "";
  const pinCategory = (it) => {
    const k = String(it?.kind || "").toLowerCase();
    const u = String(it?.uri || "");
    if (k === "audiobook" || u.includes(":audiobook:")) return "audiobook";
    if (k === "podcast" || k === "show" || k === "episode" || u.includes(":show:") || u.includes(":episode:")) return "podcast";
    return "music";
  };
  const pinnedList = (Array.isArray(pinnedItems) ? pinnedItems : []).filter(
    (it) => activeFilter === "all" || pinCategory(it) === activeFilter
  );
  const filteredPinned = q
    ? pinnedList.filter((it) => matchesQuery(q, it.title, it.subtitle, it.kind))
    : pinnedList;

  const renderPinnedItems = (list) => {
    if (!list.length) {
      return `<div class="td-state-msg">${
        q ? `No pinned items matching "${esc(q)}".` : "No pinned items yet."
      }</div>`;
    }
    if (viewMode === "list") {
      return `<div class="td-list">${sliceForList(list)
        .map((item) => {
          const active = Boolean(
            item.uri && (item.uri === playingCtx || item.uri === playingAlbum || item.uri === playingUri)
          );
          const selected = Boolean(inspectedUri && item.uri === inspectedUri);
          return renderMediaRow({
            uri: item.uri,
            title: item.title,
            subtitle: item.subtitle || item.kind || "",
            badge: item.kind || "",
            image: item.image,
            kind: item.kind || "",
            round: item.kind === "artist",
            active,
            isPlaying: active && !playerState?.isPaused,
            selected,
            showRadio: item.kind === "artist",
          });
        })
        .join("")}</div>`;
    }
    return `<div class="${pinnedContainerCls}">${list
      .map((item) => {
        const active = Boolean(
          item.uri && (item.uri === playingCtx || item.uri === playingAlbum || item.uri === playerState?.uri)
        );
        const isPlaying = active && !playerState?.isPaused;
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        const isArtist = item.kind === "artist";
        const playAction = isPlaying ? `data-action="toggle-play"` : `data-play-uri="${esc(item.uri)}"`;
        const preview = previewAttrs({
          title: item.title,
          subtitle: item.subtitle,
          image: item.image,
          kind: item.kind,
        });
        const ctx = contextMenuAttrs({
          uri: item.uri,
          kind: item.kind,
          title: item.title,
          subtitle: item.subtitle,
          image: item.image,
        });
        const artEl = item.image
          ? `<img class="td-pinned-art${isArtist ? " is-round" : ""}" src="${esc(item.image)}" alt="${esc(item.title)}" loading="lazy" />`
          : `<div class="td-pinned-art-placeholder${isArtist ? " is-round" : ""}">${icons.music(16)}</div>`;
        return `<div class="td-pinned-card${active ? " is-playing" : ""}${selected ? " is-selected" : ""}" data-inspect-uri="${esc(item.uri)}" ${preview} ${ctx}>
          ${artEl}
          <div class="td-pinned-info">
            <div class="td-pinned-title">${esc(item.title)}</div>
            ${item.subtitle ? `<div class="td-pinned-sub">${esc(item.subtitle)}</div>` : ""}
          </div>
          <div class="td-pinned-actions">
            <button class="td-icon-btn td-row-play" type="button" ${playAction} aria-label="${esc(isPlaying ? `Pause ${item.title}` : `Play ${item.title}`)}">${isPlaying ? icons.pause(14) : icons.play(14)}</button>
            <button class="td-icon-btn td-pinned-unpin" type="button" data-toggle-pin="${esc(item.uri)}" ${preview} title="Unpin from Home" aria-label="Unpin ${esc(item.title)}">${icons.pinFilled(13)}</button>
          </div>
        </div>`;
      })
      .join("")}</div>`;
  };

  const pinnedHtml = filteredPinned.length
    ? `<section class="td-section">
        ${renderShelfHeader("Pinned", filteredPinned.length, "pinned", { cardMin: 3 })}
        ${renderPinnedItems(filteredPinned)}
      </section>`
    : "";

  if ((loading || !error) && !data) {
    return `<div class="td-container">
      ${headerHtml}
      ${chipsHtml}
      ${pinnedHtml}
      ${renderSkeletonGrid(8, viewMode)}
    </div>`;
  }

  if (error && !data) {
    return `<div class="td-container">
      ${headerHtml}
      ${chipsHtml}
      ${pinnedHtml}
      <div class="td-state-msg is-error">${esc(error)}</div>
    </div>`;
  }

  const allFollowed = data?.followedReleases || [];
  const allEpisodes = data?.newEpisodes || [];
  const allPicks = data?.freshPicks || data?.genreReleases || [];

  const followed = q
    ? allFollowed.filter((it) => matchesQuery(q, it.title, it.artist, it.type))
    : allFollowed;
  const episodes = q
    ? allEpisodes.filter((it) => matchesQuery(q, it.title, it.subtitle, it.type))
    : allEpisodes;
  const picksByCat =
    activeFilter === "all"
      ? allPicks
      : allPicks.filter((it) => (it.category || "music") === activeFilter);
  const picks = q
    ? picksByCat.filter((it) => matchesQuery(q, it.title, it.subtitle, it.reason, it.kind))
    : picksByCat;

  const showMusicSection = activeFilter === "all" || activeFilter === "music";
  const showEpisodesSection = activeFilter === "podcast" || (activeFilter === "all" && episodes.length > 0);

  let followedBody;
  if (!followed.length) {
    followedBody = `<div class="td-state-msg">${
      q
        ? `No new music matching "${esc(q)}".`
        : "No recent releases found from followed artists yet. Click Refresh if Spotify just finished starting."
    }</div>`;
  } else if (viewMode === "cards") {
    followedBody = `<div class="${cardContainerCls}">${followed
      .map((item) => {
        const active = Boolean(item.uri && (item.uri === playingCtx || item.uri === playingAlbum));
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        const dateLabel = formatReleaseDate(item.date);
        const typeLabel = item.type || "release";
        const meta = [dateLabel, typeLabel].filter(Boolean).join(" · ");
        const artistHtml = item.artistUri
          ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(item.artistUri)}" data-preview-title="${esc(item.artist)}" data-preview-kind="artist">${esc(item.artist)}</button>`
          : esc(item.artist);
        return renderMediaCard({
          uri: item.uri,
          title: item.title,
          subtitle: item.artist,
          subtitleHtml: artistHtml,
          meta,
          image: item.image,
          kind: typeLabel,
          active,
          isPlaying: active && !playerState?.isPaused,
          selected,
          artistUri: item.artistUri || "",
        });
      })
      .join("")}</div>`;
  } else {
    followedBody = `<div class="td-list">${sliceForList(followed)
      .map((item) => {
        const active = Boolean(item.uri && (item.uri === playingCtx || item.uri === playingAlbum));
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        const artistHtml = item.artistUri
          ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(item.artistUri)}" data-preview-title="${esc(item.artist)}" data-preview-kind="artist">${esc(item.artist)}</button>`
          : esc(item.artist);
        return renderMediaRow({
          uri: item.uri,
          title: item.title,
          subtitle: item.artist,
          subtitleHtml: artistHtml,
          meta: formatReleaseDate(item.date),
          badge: item.type || "release",
          image: item.image,
          kind: item.type || "album",
          active,
          isPlaying: active && !playerState?.isPaused,
          selected,
          artistUri: item.artistUri || "",
        });
      })
      .join("")}</div>`;
  }

  let episodesBody = "";
  if (showEpisodesSection || expandedSection === "episodes") {
    if (!episodes.length) {
      episodesBody = `<div class="td-state-msg">${
        q
          ? `No new episodes matching "${esc(q)}".`
          : "No new podcast episodes found yet. Follow shows to see new episodes here."
      }</div>`;
    } else if (viewMode === "cards") {
      episodesBody = `<div class="${cardContainerCls}">${episodes
        .map((item) => {
          const active = Boolean(item.uri && (item.uri === playingUri || item.uri === playingCtx));
          const selected = Boolean(inspectedUri && (item.uri === inspectedUri || item.showUri === inspectedUri));
          const dateLabel = formatReleaseDate(item.date);
          const durLabel = item.durationMs ? formatDuration(item.durationMs) : "";
          const meta = [dateLabel, durLabel].filter(Boolean).join(" · ") || "episode";
          const showHtml = item.showUri
            ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(item.showUri)}" data-preview-title="${esc(item.subtitle)}" data-preview-kind="podcast">${esc(item.subtitle)}</button>`
            : esc(item.subtitle);
          const epPlayAttrs =
            item.showUri && item.uri && item.uri.includes(":episode:")
              ? `data-play-context-track="${esc(item.uri)}" data-context-uri="${esc(item.showUri)}"`
              : `data-play-uri="${esc(item.uri)}"`;
          return renderMediaCard({
            uri: item.showUri || item.uri,
            title: item.title,
            subtitle: item.subtitle,
            subtitleHtml: showHtml,
            meta,
            image: item.image,
            kind: "podcast",
            active,
            isPlaying: active && !playerState?.isPaused,
            selected,
            playAttrs: epPlayAttrs,
            clickPlay: true,
          });
        })
        .join("")}</div>`;
    } else {
      episodesBody = `<div class="td-list">${sliceForList(episodes)
        .map((item) => {
          const active = Boolean(item.uri && (item.uri === playingUri || item.uri === playingCtx));
          const selected = Boolean(inspectedUri && (item.uri === inspectedUri || item.showUri === inspectedUri));
          const showHtml = item.showUri
            ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(item.showUri)}" data-preview-title="${esc(item.subtitle)}" data-preview-kind="podcast">${esc(item.subtitle)}</button>`
            : esc(item.subtitle);
          const epPlayAttrs =
            item.showUri && item.uri && item.uri.includes(":episode:")
              ? `data-play-context-track="${esc(item.uri)}" data-context-uri="${esc(item.showUri)}"`
              : `data-play-uri="${esc(item.uri)}"`;
          return renderMediaRow({
            uri: item.showUri || item.uri,
            title: item.title,
            subtitle: item.subtitle,
            subtitleHtml: showHtml,
            meta: formatReleaseDate(item.date),
            badge: "episode",
            image: item.image,
            kind: "podcast",
            active,
            isPlaying: active && !playerState?.isPaused,
            selected,
            playAttrs: epPlayAttrs,
            clickPlay: true,
          });
        })
        .join("")}</div>`;
    }
  }

  const picksTitle =
    activeFilter === "audiobook"
      ? "New & Recommended Audiobooks"
      : activeFilter === "podcast"
        ? "Recommended Shows & Podcasts"
        : activeFilter === "music"
          ? "Fresh Music Picks"
          : "New & Relevant Picks";

  let picksBody;
  if (!picks.length) {
    picksBody = `<div class="td-state-msg">${
      q
        ? `No picks matching "${esc(q)}".`
        : activeFilter === "audiobook"
          ? "No new audiobooks in your Home feed yet."
          : activeFilter === "podcast"
            ? "No podcast picks in your Home feed yet."
            : "No picks loaded yet. Click Refresh once Spotify finishes syncing."
    }</div>`;
  } else if (viewMode === "cards") {
    picksBody = `<div class="${cardContainerCls}">${picks
      .map((item) => {
        const active = Boolean(item.uri && (item.uri === playingCtx || item.uri === playingAlbum || item.uri === playingUri));
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        const dateLabel = item.date ? formatReleaseDate(item.date) : "";
        const meta = [dateLabel, item.reason || item.kind].filter(Boolean).join(" · ");
        return renderMediaCard({
          uri: item.showUri && item.kind === "episode" ? item.showUri : item.uri,
          title: item.title,
          subtitle: item.subtitle,
          meta,
          image: item.image,
          kind: item.kind || "music",
          round: item.kind === "artist",
          active,
          isPlaying: active && !playerState?.isPaused,
          selected,
          showRadio: item.kind === "artist",
        });
      })
      .join("")}</div>`;
  } else {
    picksBody = `<div class="td-list">${sliceForList(picks)
      .map((item) => {
        const active = Boolean(item.uri && (item.uri === playingCtx || item.uri === playingAlbum || item.uri === playingUri));
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        return renderMediaRow({
          uri: item.showUri && item.kind === "episode" ? item.showUri : item.uri,
          title: item.title,
          subtitle: item.subtitle,
          meta: item.date ? formatReleaseDate(item.date) : item.reason || "",
          badge: item.kind || "music",
          image: item.image,
          kind: item.kind || "music",
          round: item.kind === "artist",
          active,
          isPlaying: active && !playerState?.isPaused,
          selected,
          showRadio: item.kind === "artist",
        });
      })
      .join("")}</div>`;
  }

  if (isExpanded) {
    const sectionMap = {
      pinned: { title: "Pinned", count: filteredPinned.length, body: renderPinnedItems(filteredPinned) },
      followed: { title: "New Music", count: followed.length, body: followedBody },
      episodes: { title: "New Episodes", count: episodes.length, body: episodesBody },
      picks: { title: picksTitle, count: picks.length, body: picksBody },
    };
    const sec = sectionMap[expandedSection] || sectionMap.picks;
    const crumbs = `<div class="td-breadcrumbs">
      <button class="td-crumb-btn" type="button" data-nav="home">Home</button>
      <span>/</span>
      <span class="td-crumb-current">${esc(sec.title)}</span>
    </div>`;
    return `<div class="td-container">
      ${crumbs}
      <div class="td-page-header">
        <div class="td-page-actions">
          <h1 class="td-page-title">${esc(sec.title)}</h1>
          <span class="td-section-count">${sec.count}</span>
        </div>
        <div class="td-page-actions">${renderViewToggle(viewMode, { playerState, inspectedUri })}</div>
      </div>
      ${renderScopeBanner(sec.title, q)}
      <section class="td-section">${sec.body}</section>
    </div>`;
  }

  const musicSectionHtml = showMusicSection
    ? `<section class="td-section">
        ${renderShelfHeader("New Music", followed.length, "followed")}
        ${followedBody}
      </section>`
    : "";

  const episodesSectionHtml = showEpisodesSection
    ? `<section class="td-section">
        ${renderShelfHeader("New Episodes", episodes.length, "episodes")}
        ${episodesBody}
      </section>`
    : "";

  return `<div class="td-container">
    ${headerHtml}
    ${chipsHtml}
    ${renderScopeBanner("Home", q)}
    ${pinnedHtml}
    ${musicSectionHtml}
    ${episodesSectionHtml}

    <section class="td-section">
      ${renderShelfHeader(picksTitle, picks.length, "picks")}
      ${picksBody}
    </section>
  </div>`;
}

// ---------- Recents View ----------

export function renderRecentsView({
  loading,
  error,
  items,
  filter,
  filterQuery,
  viewMode = "cards",
  inspectedUri = null,
  playerState,
}) {
  const q = (filterQuery || "").trim();
  const filters = [
    { id: "all", label: "All" },
    { id: "playlist", label: "Playlists" },
    { id: "radio", label: "Radio" },
    { id: "album", label: "Albums" },
    { id: "artist", label: "Artists" },
  ];

  const chips = filters
    .map(
      (f) =>
        `<button class="td-chip" type="button" data-recents-filter="${f.id}" aria-pressed="${filter === f.id}">${f.label}</button>`
    )
    .join("");

  const headerHtml = `<div class="td-page-header">
    <div>
      <h1 class="td-page-title">Recents</h1>
      <p class="td-page-subtitle">Recent playlists, radio stations, albums, and artists</p>
    </div>
    <div class="td-page-actions">${renderViewToggle(viewMode, { playerState, inspectedUri })}</div>
  </div>`;

  if (loading && !items.length) {
    return `<div class="td-container">
      ${headerHtml}
      <div class="td-filters">${chips}</div>
      ${renderSkeletonGrid(10, viewMode)}
    </div>`;
  }

  if (error && !items.length) {
    return `<div class="td-container">
      ${headerHtml}
      <div class="td-state-msg is-error">${esc(error)}</div>
    </div>`;
  }

  let filtered = filter === "all" ? items : items.filter((it) => it.type === filter);
  if (q) {
    filtered = filtered.filter((it) => matchesQuery(q, it.title, it.subtitle, it.type));
  }
  const playingCtx = playerState?.contextUri || "";
  const showType = filter === "all";

  let listBody;
  if (!filtered.length) {
    listBody = renderEmptyState({
      icon: q ? icons.search(22) : icons.clock(22),
      title: q ? `No recent items matching "${q}"` : `No recent ${filter === "all" ? "items" : filter} yet`,
      subtitle: q ? "Try a different filter term or clear the filter." : "Items you play will appear here.",
      actionLabel: q ? "Clear search" : "Explore Browse",
      actionAttr: q ? "data-clear-search" : 'data-nav="browse-hub"',
    });
  } else if (viewMode === "cards") {
    listBody = `<div class="td-card-grid">${filtered
      .map((item) => {
        const active = Boolean(item.uri && item.uri === playingCtx);
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        const subText = formatFilteredSubtitle(item.subtitle, item.type, showType);
        const hasArtistLink =
          item.type !== "artist" &&
          Boolean(subText) &&
          Boolean(item.artistUri || (Array.isArray(item.artists) && item.artists.some((a) => a?.uri)));
        return renderMediaCard({
          uri: item.uri,
          title: item.title,
          subtitle: subText,
          subtitleHtml: hasArtistLink ? renderArtistLinks({ ...item, subtitle: subText }) : null,
          meta: showType ? item.type : "",
          image: item.image,
          kind: item.type,
          round: item.type === "artist",
          active,
          isPlaying: active && !playerState?.isPaused,
          selected,
          showRadio: item.type === "artist",
          artistUri: item.artistUri || "",
        });
      })
      .join("")}</div>`;
  } else {
    listBody = `<div class="td-list">${filtered
      .map((item) => {
        const active = Boolean(item.uri && item.uri === playingCtx);
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        const subText = formatFilteredSubtitle(item.subtitle, item.type, showType);
        const hasArtistLink =
          item.type !== "artist" &&
          Boolean(subText) &&
          Boolean(item.artistUri || (Array.isArray(item.artists) && item.artists.some((a) => a?.uri)));
        return renderMediaRow({
          uri: item.uri,
          title: item.title,
          subtitle: subText,
          subtitleHtml: hasArtistLink ? renderArtistLinks({ ...item, subtitle: subText }) : null,
          badge: showType ? item.type : "",
          image: item.image,
          kind: item.type,
          round: item.type === "artist",
          active,
          isPlaying: active && !playerState?.isPaused,
          selected,
          showRadio: item.type === "artist",
          artistUri: item.artistUri || "",
        });
      })
      .join("")}</div>`;
  }

  return `<div class="td-container">
    ${headerHtml}
    <div class="td-filters" role="group" aria-label="Filter recents">${chips}</div>
    ${renderScopeBanner("Recents", q)}
    <section class="td-section">
      <div class="td-section-header">
        <h2 class="td-section-title">Listening History</h2>
        <span class="td-section-count">${filtered.length}</span>
      </div>
      ${listBody}
    </section>
  </div>`;
}

// ---------- Library View ----------

export function renderLibraryView({
  loading,
  error,
  items,
  filter = "all",
  activeFolderUri = null,
  sortBy = "added",
  sortDir = "asc",
  filterQuery,
  viewMode = "cards",
  inspectedUri = null,
  playerState,
}) {
  const q = (filterQuery || "").trim();
  const activeFolder = activeFolderUri
    ? items.find((it) => it.type === "folder" && it.uri === activeFolderUri) || null
    : null;
  const filters = [
    { id: "all", label: "All" },
    { id: "album", label: "Albums" },
    { id: "playlist", label: "Playlists" },
    { id: "artist", label: "Artists" },
  ];

  const chips = filters
    .map(
      (f) =>
        `<button class="td-chip" type="button" data-library-filter="${f.id}" aria-pressed="${filter === f.id}">${f.label}</button>`
    )
    .join("");

  const headerHtml = activeFolder
    ? `<div class="td-page-header">
        <div>
          <div class="td-folder-crumb">
            <button class="td-detail-link" type="button" data-close-folder>${icons.back(13)}<span>Library</span></button>
          </div>
          <h1 class="td-page-title">${esc(activeFolder.title)}</h1>
          <p class="td-page-subtitle">${esc(activeFolder.subtitle || "Playlist folder")}</p>
        </div>
        <div class="td-page-actions">
          <button class="td-subtle-btn" type="button" data-action="create-playlist">${icons.plus(14)}<span>New Playlist</span></button>
          ${renderViewToggle(viewMode, { playerState, inspectedUri })}
        </div>
      </div>`
    : `<div class="td-page-header">
        <div>
          <h1 class="td-page-title">Library</h1>
          <p class="td-page-subtitle">Your saved albums, playlists, and followed artists</p>
        </div>
        <div class="td-page-actions">
          <button class="td-subtle-btn" type="button" data-action="create-playlist">${icons.plus(14)}<span>New Playlist</span></button>
          ${renderViewToggle(viewMode, { playerState, inspectedUri })}
        </div>
      </div>`;

  if (loading && !items.length) {
    return `<div class="td-container">
      ${headerHtml}
      ${activeFolder ? "" : `<div class="td-filters" role="group" aria-label="Filter library">${chips}</div>`}
      ${renderSkeletonGrid(10, viewMode)}
    </div>`;
  }

  if (error && !items.length) {
    return `<div class="td-container">
      ${headerHtml}
      <div class="td-state-msg is-error">${esc(error)}</div>
    </div>`;
  }

  let filtered;
  if (activeFolder) {
    filtered = items.filter((it) => it.folderUri === activeFolder.uri);
  } else if (q) {
    // When searching, search across all items (including playlists inside folders)
    filtered =
      filter === "all"
        ? items.filter((it) => it.type !== "folder")
        : items.filter((it) => it.type === filter);
  } else if (filter === "all") {
    filtered = items.filter((it) => !it.folderUri);
  } else if (filter === "playlist") {
    filtered = items.filter((it) => (it.type === "playlist" && !it.folderUri) || it.type === "folder");
  } else {
    filtered = items.filter((it) => it.type === filter);
  }
  if (q) {
    filtered = filtered.filter((it) => matchesQuery(q, it.title, it.subtitle, it.type, it.folderName));
  }
  const by = sortBy === "title" || sortBy === "artist" ? sortBy : "added";
  const isDesc = sortDir === "desc";
  if (by === "added") {
    if (isDesc) filtered = [...filtered].reverse();
  } else {
    const dir = isDesc ? -1 : 1;
    const cmpStr = (a, b) =>
      String(a || "").localeCompare(String(b || ""), undefined, { sensitivity: "base" });
    filtered = [...filtered].sort((a, b) => {
      const diff =
        by === "artist"
          ? cmpStr(a.subtitle, b.subtitle) || cmpStr(a.title, b.title)
          : cmpStr(a.title, b.title);
      return diff * dir;
    });
  }
  const librarySortBar = `<div class="td-sort-bar" role="group" aria-label="Sort library">
    <select class="td-sort-select" data-sort-by aria-label="Sort library by">
      <option value="added"${by === "added" ? " selected" : ""}>Recently Added</option>
      <option value="title"${by === "title" ? " selected" : ""}>Title</option>
      <option value="artist"${by === "artist" ? " selected" : ""}>Creator</option>
    </select>
    <button class="td-icon-btn td-sort-dir-btn" type="button" data-sort-dir="${isDesc ? "desc" : "asc"}" title="${isDesc ? "Descending" : "Ascending"}" aria-label="${isDesc ? "Sort descending (switch to ascending)" : "Sort ascending (switch to descending)"}">${isDesc ? icons.sortDesc(14) : icons.sortAsc(14)}</button>
  </div>`;
  const playingCtx = playerState?.contextUri || "";
  const playingAlbum = playerState?.albumUri || "";
  const showType = filter === "all" && !activeFolder;

  const renderFolderCard = (folder) => `<article class="td-card td-folder-card" data-open-folder="${esc(folder.uri)}">
      <div class="td-card-art-wrap td-folder-art-wrap">
        <div class="td-card-art-placeholder td-folder-art">${icons.folder(34)}</div>
      </div>
      <div class="td-card-title" title="${esc(folder.title)}">${esc(folder.title)}</div>
      <div class="td-card-sub">${esc(folder.subtitle || "Folder")}</div>
    </article>`;

  const renderFolderRow = (folder) => `<div class="td-row td-folder-row" data-open-folder="${esc(folder.uri)}">
      <div class="td-thumb-placeholder">${icons.folder(16)}</div>
      <div class="td-row-primary">
        <div class="td-row-title">${esc(folder.title)}</div>
        <div class="td-row-sub">${esc(folder.subtitle || "Folder")}</div>
      </div>
      <span class="td-row-meta">Folder</span>
    </div>`;

  let listBody;
  if (!filtered.length) {
    listBody = renderEmptyState({
      icon: q ? icons.search(22) : icons.library(22),
      title: q
        ? `No library items matching "${q}"`
        : activeFolder
          ? "This folder is empty"
          : `No saved ${filter === "all" ? "items" : `${filter}s`} yet`,
      subtitle: q
        ? "Try another term or clear the filter."
        : "Save albums, playlists, or artists from Browse to build your library.",
      actionLabel: q ? "Clear search" : activeFolder ? "Back to Library" : "Explore Browse",
      actionAttr: q ? "data-clear-search" : activeFolder ? "data-close-folder" : 'data-nav="browse-hub"',
    });
  } else if (viewMode === "cards") {
    listBody = `<div class="td-card-grid">${filtered
      .map((item) => {
        if (item.type === "folder") return renderFolderCard(item);
        const active = Boolean(item.uri && (item.uri === playingCtx || item.uri === playingAlbum));
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        return renderMediaCard({
          uri: item.uri,
          title: item.title,
          subtitle: formatFilteredSubtitle(item.subtitle, item.type, showType),
          meta: showType ? item.type : "",
          image: item.image,
          kind: item.type,
          round: item.type === "artist",
          active,
          isPlaying: active && !playerState?.isPaused,
          selected,
          showRadio: item.type === "artist",
        });
      })
      .join("")}</div>`;
  } else {
    listBody = `<div class="td-list">${filtered
      .map((item) => {
        if (item.type === "folder") return renderFolderRow(item);
        const active = Boolean(item.uri && (item.uri === playingCtx || item.uri === playingAlbum));
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        return renderMediaRow({
          uri: item.uri,
          title: item.title,
          subtitle: formatFilteredSubtitle(item.subtitle, item.type, showType),
          badge: showType ? item.type : "",
          image: item.image,
          kind: item.type,
          round: item.type === "artist",
          active,
          isPlaying: active && !playerState?.isPaused,
          selected,
          showRadio: item.type === "artist",
        });
      })
      .join("")}</div>`;
  }

  const sectionLabel =
    filter === "album"
      ? "Saved Albums"
      : filter === "playlist"
        ? "Saved Playlists"
        : filter === "artist"
          ? "Followed Artists"
          : "Saved Items";

  return `<div class="td-container">
    ${headerHtml}
    <div class="td-filters" role="group" aria-label="Filter library">${chips}</div>
    ${renderScopeBanner("Library", q)}
    <section class="td-section">
      <div class="td-section-header">
        <div class="td-page-actions">
          <h2 class="td-section-title">${sectionLabel}</h2>
          <span class="td-section-count">${filtered.length}</span>
        </div>
        ${items.length ? librarySortBar : ""}
      </div>
      ${listBody}
    </section>
  </div>`;
}

// ---------- Podcasts & Books View ----------

export function renderSpokenView({
  loading,
  error,
  items = [],
  recents = [],
  browse = null,
  tab = "recents",
  filter = "all",
  sortBy = "added",
  sortDir = "asc",
  filterQuery,
  viewMode = "cards",
  inspectedUri = null,
  playerState,
}) {
  const q = (filterQuery || "").trim();
  const activeTab = tab === "library" || tab === "browse" ? tab : "recents";

  const tabs = [
    { id: "recents", label: "Recents" },
    { id: "library", label: "Library" },
    { id: "browse", label: "Browse" },
  ];
  const tabChips = tabs
    .map(
      (t) =>
        `<button class="td-chip" type="button" data-spoken-tab="${t.id}" aria-pressed="${activeTab === t.id}">${t.label}</button>`
    )
    .join("");

  const filters = [
    { id: "all", label: "All" },
    { id: "podcast", label: "Podcasts" },
    { id: "audiobook", label: "Books" },
  ];
  const filterChips = filters
    .map(
      (f) =>
        `<button class="td-chip" type="button" data-spoken-filter="${f.id}" aria-pressed="${filter === f.id}">${f.label}</button>`
    )
    .join("");

  const toolbarHtml = `<div class="td-spoken-toolbar">
    <div class="td-filters" role="group" aria-label="Podcasts and Books sections">${tabChips}</div>
    <div class="td-filters td-spoken-type-filters" role="group" aria-label="Filter by Podcasts or Books">${filterChips}</div>
  </div>`;

  const subtitle =
    activeTab === "recents"
      ? "Recently played podcasts and audiobooks"
      : activeTab === "library"
        ? "Your followed podcasts and saved audiobooks"
        : "Explore podcast and audiobook categories, charts, and featured picks";

  const headerHtml = `<div class="td-page-header">
    <div>
      <h1 class="td-page-title">Podcasts &amp; Books</h1>
      <p class="td-page-subtitle">${subtitle}</p>
    </div>
    <div class="td-page-actions">
      ${renderViewToggle(viewMode, { playerState, inspectedUri })}
    </div>
  </div>`;

  const browseCategoriesAll = browse?.categories || [];
  const browseShelvesAll = browse?.shelves || [];
  const browseLoading = Boolean(browse?.loading);
  const browseError = browse?.error || null;

  const playingCtx = playerState?.contextUri || "";
  const playingUri = playerState?.uri || "";
  const showType = filter === "all";

  const renderSpokenCollection = (list) => {
    if (viewMode === "cards") {
      return `<div class="td-card-grid">${list
        .map((item) => {
          const active = Boolean(item.uri && (item.uri === playingCtx || item.uri === playingUri));
          const selected = Boolean(inspectedUri && item.uri === inspectedUri);
          const kindLabel = item.type === "audiobook" ? "book" : "podcast";
          return renderMediaCard({
            uri: item.uri,
            title: item.title,
            subtitle: formatFilteredSubtitle(item.subtitle, item.type, showType),
            meta: showType ? kindLabel : "",
            image: item.image,
            kind: item.type,
            active,
            isPlaying: active && !playerState?.isPaused,
            selected,
          });
        })
        .join("")}</div>`;
    }
    return `<div class="td-list">${list
      .map((item) => {
        const active = Boolean(item.uri && (item.uri === playingCtx || item.uri === playingUri));
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        const kindLabel = item.type === "audiobook" ? "book" : "podcast";
        return renderMediaRow({
          uri: item.uri,
          title: item.title,
          subtitle: formatFilteredSubtitle(item.subtitle, item.type, showType),
          badge: showType ? kindLabel : "",
          image: item.image,
          kind: item.type,
          active,
          isPlaying: active && !playerState?.isPaused,
          selected,
        });
      })
      .join("")}</div>`;
  };

  let bodyHtml = "";

  if (activeTab === "recents") {
    if (loading && !recents.length) {
      bodyHtml = renderSkeletonGrid(8, viewMode);
    } else if (error && !recents.length) {
      bodyHtml = `<div class="td-state-msg is-error">${esc(error)}</div>`;
    } else {
      let filteredRecents = filter === "all" ? recents : recents.filter((it) => it.type === filter);
      if (q) {
        filteredRecents = filteredRecents.filter((it) => matchesQuery(q, it.title, it.subtitle, it.type));
      }
      const sectionLabel =
        filter === "podcast"
          ? "Recent Podcasts"
          : filter === "audiobook"
            ? "Recent Books"
            : "Recently Played";
      const listBody = filteredRecents.length
        ? renderSpokenCollection(filteredRecents)
        : renderEmptyState({
            icon: q ? icons.search(22) : icons.podcast(22),
            title: q
              ? `No recent podcasts or books matching "${q}"`
              : filter === "podcast"
                ? "No recently played podcasts yet"
                : filter === "audiobook"
                  ? "No recently played books yet"
                  : "No recently played podcasts or books yet",
            subtitle: q ? "Try another search term or clear the filter." : "Switch to Browse to discover shows and audiobooks.",
            actionLabel: q ? "Clear search" : "Browse Podcasts & Books",
            actionAttr: q ? "data-clear-search" : 'data-spoken-tab="browse"',
          });
      bodyHtml = `<section class="td-section">
        <div class="td-section-header">
          <div class="td-page-actions">
            <h2 class="td-section-title">${sectionLabel}</h2>
            <span class="td-section-count">${filteredRecents.length}</span>
          </div>
        </div>
        ${listBody}
      </section>`;
    }
  } else if (activeTab === "library") {
    if (loading && !items.length) {
      bodyHtml = renderSkeletonGrid(8, viewMode);
    } else if (error && !items.length) {
      bodyHtml = `<div class="td-state-msg is-error">${esc(error)}</div>`;
    } else {
      let filtered = filter === "all" ? items : items.filter((it) => it.type === filter);
      if (q) {
        filtered = filtered.filter((it) => matchesQuery(q, it.title, it.subtitle, it.type));
      }
      const by = sortBy === "title" || sortBy === "artist" ? sortBy : "added";
      const isDesc = sortDir === "desc";
      if (by === "added") {
        if (isDesc) filtered = [...filtered].reverse();
      } else {
        const dir = isDesc ? -1 : 1;
        const cmpStr = (a, b) =>
          String(a || "").localeCompare(String(b || ""), undefined, { sensitivity: "base" });
        filtered = [...filtered].sort((a, b) => {
          const diff =
            by === "artist"
              ? cmpStr(a.subtitle, b.subtitle) || cmpStr(a.title, b.title)
              : cmpStr(a.title, b.title);
          return diff * dir;
        });
      }
      const spokenSortBar = `<div class="td-sort-bar" role="group" aria-label="Sort podcasts and books">
        <select class="td-sort-select" data-sort-by aria-label="Sort podcasts and books by">
          <option value="added"${by === "added" ? " selected" : ""}>Recently Added</option>
          <option value="title"${by === "title" ? " selected" : ""}>Title</option>
          <option value="artist"${by === "artist" ? " selected" : ""}>Creator</option>
        </select>
        <button class="td-icon-btn td-sort-dir-btn" type="button" data-sort-dir="${isDesc ? "desc" : "asc"}" title="${isDesc ? "Descending" : "Ascending"}" aria-label="${isDesc ? "Sort descending (switch to ascending)" : "Sort ascending (switch to descending)"}">${isDesc ? icons.sortDesc(14) : icons.sortAsc(14)}</button>
      </div>`;
      const sectionLabel =
        filter === "podcast"
          ? "Followed Podcasts"
          : filter === "audiobook"
            ? "Saved Books"
            : "Your Podcasts & Books";
      const savedBody = filtered.length
        ? renderSpokenCollection(filtered)
        : renderEmptyState({
            icon: q ? icons.search(22) : icons.podcast(22),
            title: q
              ? `No saved podcasts or books matching "${q}"`
              : filter === "podcast"
                ? "No followed podcasts yet"
                : filter === "audiobook"
                  ? "No saved books yet"
                  : "No followed podcasts or saved books yet",
            subtitle: q ? "Try another term or clear the filter." : "Browse to find shows and books to follow.",
            actionLabel: q ? "Clear search" : "Browse Podcasts & Books",
            actionAttr: q ? "data-clear-search" : 'data-spoken-tab="browse"',
          });
      bodyHtml = `<section class="td-section">
        <div class="td-section-header">
          <div class="td-page-actions">
            <h2 class="td-section-title">${sectionLabel}</h2>
            <span class="td-section-count">${filtered.length}</span>
          </div>
          ${items.length ? spokenSortBar : ""}
        </div>
        ${savedBody}
      </section>`;
    }
  } else {
    if (browseLoading && !browseCategoriesAll.length && !browseShelvesAll.length) {
      bodyHtml = renderSkeletonGrid(8, viewMode);
    } else if (browseError && !browseCategoriesAll.length && !browseShelvesAll.length) {
      bodyHtml = `<div class="td-state-msg is-error">${esc(browseError)}</div>`;
    } else {
      const filteredCategories = browseCategoriesAll.filter((c) => {
        if (filter !== "all" && c.spokenKind && c.spokenKind !== filter) return false;
        if (q && !matchesQuery(q, c.title, c.spokenKind)) return false;
        return true;
      });
      const categoriesTitle =
        filter === "podcast"
          ? "Podcast Categories"
          : filter === "audiobook"
            ? "Book Categories"
            : "Categories";
      const categoriesHtml = filteredCategories.length
        ? `<section class="td-section">
            <div class="td-section-header">
              <div class="td-page-actions">
                <h2 class="td-section-title">${categoriesTitle}</h2>
                <span class="td-section-count">${filteredCategories.length}</span>
              </div>
            </div>
            ${renderGenreItems(filteredCategories, viewMode, { compactIfNoArt: true })}
          </section>`
        : "";
      const shelvesHtml = browseShelvesAll
        .filter((sec) => filter === "all" || !sec.spokenKind || sec.spokenKind === filter)
        .map((sec) => {
          const shelfItems = (sec.items || [])
            .map((it) => ({ ...it, type: it.kind || sec.spokenKind || "podcast" }))
            .filter((it) => {
              if (filter !== "all" && it.type !== filter) return false;
              if (q && !matchesQuery(q, it.title, it.subtitle, it.type, sec.title)) return false;
              return true;
            });
          if (!shelfItems.length) return "";
          return `<section class="td-section">
            <div class="td-section-header">
              <div class="td-page-actions">
                <h2 class="td-section-title">${esc(sec.title)}</h2>
                <span class="td-section-count">${shelfItems.length}</span>
              </div>
            </div>
            ${renderSpokenCollection(shelfItems)}
          </section>`;
        })
        .filter(Boolean)
        .join("");
      bodyHtml =
        categoriesHtml || shelvesHtml
          ? `${categoriesHtml}${shelvesHtml}`
          : `<div class="td-state-msg">${
              q
                ? `No podcast or book categories matching "${esc(q)}".`
                : "No categories available right now."
            }</div>`;
    }
  }

  return `<div class="td-container">
    ${headerHtml}
    ${toolbarHtml}
    ${renderScopeBanner("Podcasts & Books", q)}
    ${bodyHtml}
  </div>`;
}

// ---------- Loved View (Liked Songs + optional custom "Loved" playlist) ----------

export function renderLovedView({
  loading,
  error,
  data,
  source = "liked",
  customDetail = null,
  customLoading = false,
  customError = null,
  sortBy = "added",
  sortDir = "asc",
  lovedTrackSet = null,
  filterQuery,
  viewMode = "cards",
  inspectedUri = null,
  playerState,
}) {
  const q = (filterQuery || "").trim();
  const playingUri = playerState?.uri || "";
  const customPl = data?.customLovedPlaylist || null;
  const usingCustom = source === "custom" && Boolean(customPl);

  const pageTitle = usingCustom
    ? customDetail?.title || customPl.title || "Loved"
    : data?.title || "Loved";
  const pageSubtitle = usingCustom
    ? [customDetail?.subtitle || customPl.subtitle, customDetail?.meta || customPl.meta]
        .filter(Boolean)
        .join(" · ") || "Your Loved playlist"
    : [data?.subtitle, data?.meta].filter(Boolean).join(" · ") || "Your saved tracks";

  const isLovedPlaying = usingCustom
    ? isContextPlaying(playerState, customPl.uri)
    : Boolean(playerState && !playerState.isPaused && playerState.contextUri?.includes(":collection"));
  const isLovedActive = usingCustom
    ? isContextActive(playerState, customPl.uri)
    : Boolean(playerState && playerState.contextUri?.includes(":collection"));
  const isLovedShuffled = isLovedActive && Boolean(playerState?.isShuffled);
  const playBtnAttrs = isLovedPlaying
    ? `data-action="toggle-play"`
    : usingCustom
      ? `data-play-uri="${esc(customPl.uri)}"`
      : `data-play-loved="play"`;
  const shuffleBtnAttrs = isLovedActive
    ? `data-action="toggle-shuffle"`
    : usingCustom
      ? `data-shuffle-uri="${esc(customPl.uri)}"`
      : `data-play-loved="shuffle"`;

  const playLabel = isLovedPlaying ? "Pause" : "Play";
  const headerHtml = `<div class="td-page-header">
    <div>
      <div class="td-page-title-row">
        <h1 class="td-page-title">${esc(pageTitle)}</h1>
        <div class="td-page-title-actions">
          <button class="td-primary-btn td-icon-only" type="button" ${playBtnAttrs} title="${playLabel}" aria-label="${playLabel}">${isLovedPlaying ? icons.pause(14) : icons.play(14)}</button>
          <button class="td-subtle-btn td-icon-only${isLovedShuffled ? " is-active" : ""}" type="button" ${shuffleBtnAttrs} aria-pressed="${isLovedShuffled}" title="Shuffle" aria-label="Shuffle">${icons.shuffle(14)}</button>
        </div>
      </div>
      <p class="td-page-subtitle">${esc(pageSubtitle)}</p>
    </div>
    <div class="td-page-actions">
      ${renderSortBar(sortBy, sortDir)}
      ${renderViewToggle(viewMode, { playerState, inspectedUri })}
    </div>
  </div>`;

  const sourceSwitcher = customPl
    ? `<div class="td-filters" role="group" aria-label="Loved source">
        <button class="td-chip" type="button" data-loved-source="liked" aria-pressed="${!usingCustom}">Liked Songs</button>
        <button class="td-chip" type="button" data-loved-source="custom" aria-pressed="${usingCustom}">${esc(customPl.title || "Loved")} Playlist</button>
      </div>`
    : "";

  if ((loading && !data) || (usingCustom && customLoading && !customDetail)) {
    return `<div class="td-container">
      ${headerHtml}
      ${sourceSwitcher}
      ${viewMode === "cards" ? renderSkeletonGrid(10, "cards") : renderSkeletonTracks(10)}
    </div>`;
  }

  const activeError = usingCustom ? customError : error;
  if (activeError && !(usingCustom ? customDetail : data)) {
    return `<div class="td-container">
      ${headerHtml}
      ${sourceSwitcher}
      <div class="td-state-msg is-error">${esc(activeError)}</div>
    </div>`;
  }

  const rawTracks = usingCustom ? customDetail?.tracks || [] : data?.tracks || [];
  const filteredTracks = q
    ? rawTracks.filter((t) => matchesQuery(q, t.title, t.artist, t.albumName))
    : rawTracks;
  const tracks = sortTracks(filteredTracks, sortBy, sortDir);
  const effectiveLovedSet =
    lovedTrackSet || (!usingCustom ? new Set(rawTracks.map((t) => t.uri).filter(Boolean)) : null);

  let body;
  if (!tracks.length) {
    body = renderEmptyState({
      icon: q ? icons.search(22) : icons.heart(22),
      title: q ? `No tracks matching "${q}"` : `No tracks in ${pageTitle} yet`,
      subtitle: q ? "Try another filter term or clear the search." : "Click the heart icon on any song to save it here.",
      actionLabel: q ? "Clear search" : "Explore Browse",
      actionAttr: q ? "data-clear-search" : 'data-nav="browse-hub"',
    });
  } else if (viewMode === "cards") {
    body = `<div class="td-card-grid">${tracks
      .map((t) => {
        const active = Boolean(t.uri && t.uri === playingUri);
        const inspectTarget = t.albumUri || t.artistUri || "";
        const selected = Boolean(inspectedUri && inspectTarget && inspectTarget === inspectedUri);
        const playAttrs = usingCustom
          ? `data-play-context-track="${esc(t.uri)}" data-context-uri="${esc(customPl.uri)}"`
          : `data-play-loved-track="${esc(t.uri)}"`;
        const artistHtml = renderArtistLinks(t);
        const meta = [t.albumName, formatDuration(t.duration)].filter(Boolean).join(" · ");
        return renderMediaCard({
          uri: inspectTarget,
          title: t.title,
          subtitle: t.artist,
          subtitleHtml: artistHtml,
          meta,
          image: t.image,
          kind: t.albumUri ? "album" : "artist",
          active,
          isPlaying: active && !playerState?.isPaused,
          selected,
          showRadio: Boolean(t.uri),
          radioSeedUri: t.uri,
          playAttrs,
          clickPlay: true,
          contextUri: t.uri || inspectTarget,
          contextKind: t.uri ? "track" : t.albumUri ? "album" : "artist",
          artistUri: t.artistUri || "",
          albumUri: t.albumUri || "",
        });
      })
      .join("")}</div>`;
  } else {
    body = `<div class="td-list">${tracks
      .map((t, idx) => {
        const active = Boolean(t.uri && t.uri === playingUri);
        const rowPlayAttrs = usingCustom
          ? `data-play-context-track="${esc(t.uri)}" data-context-uri="${esc(customPl.uri)}"`
          : `data-play-loved-track="${esc(t.uri)}"`;
        const artistHtml = renderArtistLinks(t);
        const albumHtml = t.albumUri
          ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(t.albumUri)}" data-preview-title="${esc(t.albumName)}" data-preview-sub="${esc(t.artist)}" data-preview-image="${esc(t.image || "")}" data-preview-kind="album">${esc(t.albumName || "")}</button>`
          : esc(t.albumName || "");
        const ctxAttrs = contextMenuAttrs({
          uri: t.uri,
          kind: "track",
          title: t.title,
          subtitle: t.artist,
          image: t.image,
          artistUri: t.artistUri,
          albumUri: t.albumUri,
        });
        return `<div class="td-track-row has-thumb${active ? " is-playing" : ""}" ${rowPlayAttrs} ${ctxAttrs}>
          <span class="td-track-num">${idx + 1}</span>
          ${renderThumb(t.image, { alt: t.albumName || t.title, cls: "td-track-thumb", iconSize: 14 })}
          <div class="td-row-primary">
            <div class="td-track-title">${esc(t.title)}</div>
            <div class="td-track-sub">${artistHtml}</div>
          </div>
          <div class="td-track-sub">${albumHtml}</div>
          ${renderTrackActions(t, { lovedTrackSet: effectiveLovedSet })}
          <span class="td-track-dur">${formatDuration(t.duration)}</span>
        </div>`;
      })
      .join("")}</div>`;
  }

  const canLoadMore = !usingCustom && Boolean(data?.hasMore);
  const loadMoreHtml = canLoadMore
    ? `<div class="td-load-more-wrap">
        <button class="td-subtle-btn" type="button" data-action="load-more-loved"${loading ? " disabled" : ""}>${
          loading ? "Loading more..." : `Load more songs (${rawTracks.length} of ${data?.totalCount || rawTracks.length})`
        }</button>
      </div>`
    : "";

  return `<div class="td-container">
    ${headerHtml}
    ${sourceSwitcher}
    ${renderScopeBanner("Loved", q)}
    <section class="td-section">
      <div class="td-section-header">
        <div class="td-page-actions">
          <h2 class="td-section-title">Tracks</h2>
          <span class="td-section-count">${tracks.length}</span>
        </div>
      </div>
      ${body}
      ${loadMoreHtml}
    </section>
  </div>`;
}

// ---------- Search View + Browse Genres ----------

function renderSearchGroup(
  title,
  items,
  { viewMode = "cards", inspectedUri = null, playingCtx = "", isPaused = true, showRadioAction = false } = {}
) {
  if (!items || !items.length) return "";

  if (viewMode === "cards") {
    const cards = items
      .map((item) => {
        const active = Boolean(item.uri && item.uri === playingCtx);
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        return renderMediaCard({
          uri: item.uri,
          title: item.title,
          subtitle: item.subtitle || "",
          meta: item.type === "radio" ? "Radio" : "",
          image: item.image,
          kind: item.type || "",
          round: item.type === "artist",
          active,
          isPlaying: active && !isPaused,
          selected,
          showRadio: showRadioAction,
        });
      })
      .join("");
    return `<section class="td-section">
      <div class="td-section-header">
        <h2 class="td-section-title">${esc(title)}</h2>
        <span class="td-section-count">${items.length}</span>
      </div>
      <div class="td-card-grid">${cards}</div>
    </section>`;
  }

  const rows = items
    .map((item) => {
      const active = Boolean(item.uri && item.uri === playingCtx);
      const selected = Boolean(inspectedUri && item.uri === inspectedUri);
      return renderMediaRow({
        uri: item.uri,
        title: item.title,
        subtitle: item.subtitle || "",
        image: item.image,
        kind: item.type || "",
        round: item.type === "artist",
        active,
        isPlaying: active && !isPaused,
        selected,
        showRadio: showRadioAction,
        compact: true,
      });
    })
    .join("");

  return `<section class="td-section">
    <div class="td-section-header">
      <h2 class="td-section-title">${esc(title)}</h2>
      <span class="td-section-count">${items.length}</span>
    </div>
    <div class="td-list">${rows}</div>
  </section>`;
}

export function renderSearchResultsBlock(
  results,
  playingUri,
  viewMode = "cards",
  inspectedUri = null,
  playingCtx = "",
  isPaused = true,
  lovedTrackSet = null
) {
  const hasAny =
    results.artists.length ||
    results.albums.length ||
    results.playlists.length ||
    results.radio.length ||
    results.tracks.length;

  if (!hasAny) return "";

  const tracksSection = results.tracks.length
    ? `<section class="td-section">
        <div class="td-section-header">
          <h2 class="td-section-title">Songs</h2>
          <span class="td-section-count">${results.tracks.length}</span>
        </div>
        <div class="td-list">
          ${results.tracks
            .map((t, i) => {
              const artistHtml = renderArtistLinks(t);
              const albumHtml = t.albumUri
                ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(t.albumUri)}" data-preview-title="${esc(t.albumName)}" data-preview-sub="${esc(t.artist)}" data-preview-image="${esc(t.image || "")}" data-preview-kind="album">${esc(t.albumName || "")}</button>`
                : esc(t.albumName || "");
              const ctxAttrs = contextMenuAttrs({
                uri: t.uri,
                kind: "track",
                title: t.title,
                subtitle: t.artist,
                image: t.image,
                artistUri: t.artistUri,
                albumUri: t.albumUri,
              });
              return `<div class="td-track-row has-thumb${t.uri === playingUri ? " is-playing" : ""}" data-play-track-uri="${esc(t.uri)}" data-track-context="${esc(t.albumUri || "")}" ${ctxAttrs}>
                <span class="td-track-num">${i + 1}</span>
                ${renderThumb(t.image, { alt: t.albumName || t.title, cls: "td-track-thumb", iconSize: 14 })}
                <div class="td-row-primary">
                  <div class="td-track-title">${esc(t.title)}</div>
                  <div class="td-track-sub">${artistHtml}</div>
                </div>
                <div class="td-track-sub">${albumHtml}</div>
                ${renderTrackActions(t, { lovedTrackSet })}
                <span class="td-track-dur">${formatDuration(t.duration)}</span>
              </div>`;
            })
            .join("")}
        </div>
      </section>`
    : "";

  const groupOpts = { viewMode, inspectedUri, playingCtx, isPaused };
  const groupsHtml = [
    renderSearchGroup("Bands & Artists", results.artists, { ...groupOpts, showRadioAction: true }),
    renderSearchGroup("Albums", results.albums, groupOpts),
    renderSearchGroup("Playlists", results.playlists, groupOpts),
    renderSearchGroup("Radio", results.radio, groupOpts),
  ].join("");

  if (viewMode === "list") {
    return `<div class="td-search-grid">${groupsHtml}</div>${tracksSection}`;
  }
  return `${groupsHtml}${tracksSection}`;
}

export function renderInlineSearchResults({
  query,
  scopeLabel = "Spotify",
  loading = false,
  error = null,
  results = null,
  genres = [],
  focusKind = null,
  viewMode = "cards",
  inspectedUri = null,
  playerState,
  lovedTrackSet = null,
}) {
  const q = (query || "").trim();
  if (!q) return "";
  const playingUri = playerState?.uri || "";
  const playingCtx = playerState?.contextUri || "";

  let inner = "";
  if (loading && !results) {
    inner = `<div class="td-state-msg">Searching ${esc(scopeLabel)}...</div>`;
  } else if (error && !results) {
    inner = `<div class="td-state-msg is-error">${esc(error)}</div>`;
  } else if (results) {
    const matchingGenres =
      focusKind === "genres"
        ? (genres || []).filter((g) => matchesQuery(q, g.title))
        : [];
    const genreMatchesHtml = matchingGenres.length
      ? `<section class="td-section">
          <div class="td-section-header">
            <h2 class="td-section-title">Matching Genres</h2>
            <span class="td-section-count">${matchingGenres.length}</span>
          </div>
          ${renderGenreItems(matchingGenres, viewMode)}
        </section>`
      : "";

    let filteredResults = results;
    if (focusKind === "playlists") {
      filteredResults = {
        artists: [],
        albums: [],
        playlists: results.playlists || [],
        radio: [],
        tracks: [],
      };
    } else if (focusKind === "radio") {
      filteredResults = {
        artists: [],
        albums: [],
        playlists: [],
        radio: [...(results.radio || []), ...(results.playlists || []).filter((p) => /\bradio\b/i.test(p.title))],
        tracks: [],
      };
    }

    const resultsHtml = renderSearchResultsBlock(
      filteredResults,
      playingUri,
      viewMode,
      inspectedUri,
      playingCtx,
      Boolean(playerState?.isPaused ?? true),
      lovedTrackSet
    );
    inner =
      genreMatchesHtml || resultsHtml
        ? `${genreMatchesHtml}${resultsHtml}`
        : `<div class="td-state-msg">No Spotify matches for "${esc(q)}".</div>`;
  }

  return `<div class="td-container td-inline-search-results">
    <div class="td-section-header td-inline-search-divider">
      <h2 class="td-section-title">Spotify Search · ${esc(scopeLabel)}</h2>
    </div>
    ${inner}
  </div>`;
}

export function renderSpokenSearchResults({
  query,
  loading = false,
  error = null,
  results = null,
  filter = "all",
  viewMode = "cards",
  inspectedUri = null,
  playerState,
}) {
  const q = (query || "").trim();
  if (!q) return "";
  const playingUri = playerState?.uri || "";
  const playingCtx = playerState?.contextUri || "";
  const isPaused = Boolean(playerState?.isPaused ?? true);

  let inner = "";
  if (loading && !results) {
    inner = `<div class="td-state-msg">Searching Podcasts &amp; Books...</div>`;
  } else if (error && !results) {
    inner = `<div class="td-state-msg is-error">${esc(error)}</div>`;
  } else if (results) {
    const blocks = [];
    const showPodcasts = filter === "all" || filter === "podcast";
    const showBooks = filter === "all" || filter === "audiobook";

    const renderGroup = (title, items, kindLabel) => {
      if (!items.length) return "";
      const body =
        viewMode === "cards"
          ? `<div class="td-card-grid">${items
              .map((item) => {
                const active = Boolean(item.uri && item.uri === playingCtx);
                const selected = Boolean(inspectedUri && item.uri === inspectedUri);
                return renderMediaCard({
                  uri: item.uri,
                  title: item.title,
                  subtitle: item.subtitle,
                  meta: kindLabel,
                  image: item.image,
                  kind: item.type,
                  active,
                  isPlaying: active && !isPaused,
                  selected,
                });
              })
              .join("")}</div>`
          : `<div class="td-list">${items
              .map((item) => {
                const active = Boolean(item.uri && item.uri === playingCtx);
                const selected = Boolean(inspectedUri && item.uri === inspectedUri);
                return renderMediaRow({
                  uri: item.uri,
                  title: item.title,
                  subtitle: item.subtitle,
                  badge: kindLabel,
                  image: item.image,
                  kind: item.type,
                  active,
                  isPlaying: active && !isPaused,
                  selected,
                });
              })
              .join("")}</div>`;
      return `<section class="td-section">
        <div class="td-section-header">
          <h2 class="td-section-title">${title}</h2>
          <span class="td-section-count">${items.length}</span>
        </div>
        ${body}
      </section>`;
    };

    if (showPodcasts) {
      blocks.push(renderGroup("Podcasts", results.podcasts || [], "podcast"));
    }
    if (showBooks) {
      blocks.push(renderGroup("Books", results.audiobooks || [], "book"));
    }
    if (showPodcasts && (results.episodes || []).length) {
      const epRows = results.episodes
        .map((ep, idx) => {
          const showUri = ep.showUri || ep.albumUri || "";
          const showLinkHtml =
            ep.artist && showUri
              ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(showUri)}" data-preview-title="${esc(ep.artist)}" data-preview-kind="${showUri.includes(":audiobook:") ? "audiobook" : "podcast"}">${esc(ep.artist)}</button>`
              : esc(ep.artist || "");
          const subHtml = [showLinkHtml, ep.releaseDate ? esc(ep.releaseDate) : ""].filter(Boolean).join(" · ");
          return `<div class="td-track-row td-spoken-row has-thumb${ep.uri === playingUri ? " is-playing" : ""}" data-play-uri="${esc(ep.uri)}">
            <span class="td-track-num">${idx + 1}</span>
            ${renderThumb(ep.image, { alt: ep.title, cls: "td-track-thumb", iconSize: 14 })}
            <div class="td-row-primary">
              <div class="td-track-title">${esc(ep.title)}</div>
              <div class="td-track-sub">${subHtml}</div>
            </div>
            <div class="td-track-sub"></div>
            <span class="td-track-dur">${formatDuration(ep.duration)}</span>
          </div>`;
        })
        .join("");
      blocks.push(`<section class="td-section">
        <div class="td-section-header">
          <h2 class="td-section-title">Episodes</h2>
          <span class="td-section-count">${results.episodes.length}</span>
        </div>
        <div class="td-list">${epRows}</div>
      </section>`);
    }

    const joined = blocks.filter(Boolean).join("");
    inner = joined || `<div class="td-state-msg">No podcast or audiobook matches for "${esc(q)}".</div>`;
  }

  return `<div class="td-container td-inline-search-results">
    <div class="td-section-header td-inline-search-divider">
      <h2 class="td-section-title">Spotify Search · Podcasts &amp; Books</h2>
    </div>
    ${inner}
  </div>`;
}

export function renderBrowseHubView({
  tab = "genres",
  genres = [],
  genresLoading = false,
  genresError = null,
  playlists = [],
  playlistsLoading = false,
  playlistsError = null,
  radio = [],
  radioLoading = false,
  radioError = null,
  filterQuery = "",
  viewMode = "cards",
  inspectedUri = null,
  playerState,
}) {
  const q = (filterQuery || "").trim();
  const playingCtx = playerState?.contextUri || "";
  const playingUri = playerState?.uri || "";

  const tabs = [
    { id: "genres", label: "Genres" },
    { id: "playlists", label: "Playlists" },
    { id: "radio", label: "Radio" },
  ];
  const tabChips = tabs
    .map(
      (t) =>
        `<button class="td-chip" type="button" data-browse-tab="${t.id}" aria-pressed="${tab === t.id}">${t.label}</button>`
    )
    .join("");

  const renderCollection = (items, kindLabel) => {
    if (viewMode === "cards") {
      return `<div class="td-card-grid">${items
        .map((item) => {
          const active = Boolean(item.uri && (item.uri === playingCtx || item.uri === playingUri));
          const selected = Boolean(inspectedUri && item.uri === inspectedUri);
          const itemKind = item.kind || kindLabel;
          return renderMediaCard({
            uri: item.uri,
            title: item.title,
            subtitle: formatFilteredSubtitle(item.subtitle, itemKind, false),
            meta: "",
            image: item.image,
            kind: itemKind,
            active,
            isPlaying: active && !playerState?.isPaused,
            selected,
          });
        })
        .join("")}</div>`;
    }
    return `<div class="td-list">${items
      .map((item) => {
        const active = Boolean(item.uri && (item.uri === playingCtx || item.uri === playingUri));
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        const itemKind = item.kind || kindLabel;
        return renderMediaRow({
          uri: item.uri,
          title: item.title,
          subtitle: formatFilteredSubtitle(item.subtitle, itemKind, false),
          badge: "",
          image: item.image,
          kind: itemKind,
          active,
          isPlaying: active && !playerState?.isPaused,
          selected,
        });
      })
      .join("")}</div>`;
  };

  let sectionTitle = "Genres";
  let sectionCount = 0;
  let sectionBody = "";

  if (tab === "playlists") {
    sectionTitle = "Playlists";
    const filtered = q
      ? playlists.filter((p) => matchesQuery(q, p.title, p.subtitle))
      : playlists;
    sectionCount = filtered.length;
    if (playlistsLoading && !playlists.length) {
      sectionBody = renderSkeletonGrid(10, viewMode);
    } else if (playlistsError && !playlists.length) {
      sectionBody = `<div class="td-state-msg is-error">${esc(playlistsError)}</div>`;
    } else if (!filtered.length) {
      sectionBody = renderEmptyState({
        icon: q ? icons.search(22) : icons.music(22),
        title: q ? `No playlists matching "${q}"` : "No playlists found yet",
        subtitle: q ? "Try another term or clear the filter." : "",
        actionLabel: q ? "Clear search" : "",
        actionAttr: q ? "data-clear-search" : "",
      });
    } else {
      sectionBody = renderCollection(filtered, "playlist");
    }
  } else if (tab === "radio") {
    sectionTitle = "Radio";
    const filtered = q
      ? radio.filter((r) => matchesQuery(q, r.title, r.subtitle))
      : radio;
    sectionCount = filtered.length;
    if (radioLoading && !radio.length) {
      sectionBody = renderSkeletonGrid(10, viewMode);
    } else if (radioError && !radio.length) {
      sectionBody = `<div class="td-state-msg is-error">${esc(radioError)}</div>`;
    } else if (!filtered.length) {
      sectionBody = renderEmptyState({
        icon: q ? icons.search(22) : icons.radio(22),
        title: q ? `No radio stations matching "${q}"` : "No radio stations found yet",
        subtitle: q ? "Try another term or clear the filter." : "",
        actionLabel: q ? "Clear search" : "",
        actionAttr: q ? "data-clear-search" : "",
      });
    } else {
      sectionBody = renderCollection(filtered, "radio");
    }
  } else {
    sectionTitle = "Genres";
    const filtered = q ? genres.filter((g) => matchesQuery(q, g.title)) : genres;
    sectionCount = filtered.length;
    if (genresLoading && !genres.length) {
      sectionBody = renderSkeletonGrid(12, viewMode);
    } else if (genresError && !genres.length) {
      sectionBody = `<div class="td-state-msg is-error">${esc(genresError)}</div>`;
    } else if (!filtered.length) {
      sectionBody = renderEmptyState({
        icon: q ? icons.search(22) : icons.compass(22),
        title: q ? `No genres matching "${q}"` : "No genres loaded yet",
        subtitle: q ? "Try another term or clear the filter." : "Click Refresh to retry loading genres.",
        actionLabel: q ? "Clear search" : "Refresh",
        actionAttr: q ? "data-clear-search" : 'data-action="refresh"',
      });
    } else {
      sectionBody = renderGenreItems(filtered, viewMode);
    }
  }

  return `<div class="td-container">
    <div class="td-page-header">
      <div>
        <h1 class="td-page-title">Browse</h1>
        <p class="td-page-subtitle">Explore Genres, Playlists, and Radio</p>
      </div>
      <div class="td-page-actions">${renderViewToggle(viewMode, { playerState, inspectedUri })}</div>
    </div>
    <div class="td-filters" role="group" aria-label="Browse categories">${tabChips}</div>
    ${renderScopeBanner(`Browse · ${sectionTitle}`, q)}
    <section class="td-section">
      <div class="td-section-header">
        <h2 class="td-section-title">${esc(sectionTitle)}</h2>
        <span class="td-section-count">${sectionCount}</span>
      </div>
      ${sectionBody}
    </section>
  </div>`;
}

// ---------- Browse Genre View (drill-down + scoped search inside genre) ----------

export function renderBrowseView({
  loading,
  error,
  page,
  trail,
  rootRoute = "browse-hub",
  filterQuery,
  scopedResults,
  scopedLoading,
  viewMode = "cards",
  inspectedUri = null,
  playerState,
  lovedTrackSet = null,
}) {
  const q = (filterQuery || "").trim();
  const isSpokenBrowse = rootRoute === "spoken";
  const title = page?.title || trail?.[trail.length - 1]?.title || (isSpokenBrowse ? "Category" : "Genre");
  const playingCtx = playerState?.contextUri || "";
  const playingUri = playerState?.uri || "";

  const rootCrumbs = isSpokenBrowse
    ? [
        `<button class="td-crumb-btn" type="button" data-nav="spoken">Podcasts &amp; Books</button>`,
        `<span>/</span>`,
        `<button class="td-crumb-btn" type="button" data-spoken-tab-nav="browse">Browse</button>`,
      ]
    : [
        `<button class="td-crumb-btn" type="button" data-nav="browse-hub">Browse</button>`,
        `<span>/</span>`,
        `<button class="td-crumb-btn" type="button" data-browse-tab-nav="genres">Genres</button>`,
      ];

  const crumbs = [
    ...rootCrumbs,
    ...(trail || []).map((c, idx) => {
      const isLast = idx === trail.length - 1;
      if (isLast) return `<span>/</span><span class="td-crumb-current">${esc(c.title || title)}</span>`;
      return `<span>/</span><button class="td-crumb-btn" type="button" data-open-browse="${esc(c.uri)}" data-browse-title="${esc(c.title)}" data-crumb-index="${idx}">${esc(c.title)}</button>`;
    }),
  ].join("");

  const headerHtml = `<div class="td-page-header">
    <div>
      <h1 class="td-page-title">${esc(title)}</h1>
    </div>
    <div class="td-page-actions">${renderViewToggle(viewMode, { playerState, inspectedUri })}</div>
  </div>`;

  if (loading && !page) {
    return `<div class="td-container">
      <div class="td-breadcrumbs">${crumbs}</div>
      ${headerHtml}
      <div class="td-state-msg">Loading ${esc(title)}...</div>
    </div>`;
  }

  if (error && !page) {
    return `<div class="td-container">
      <div class="td-breadcrumbs">${crumbs}</div>
      ${headerHtml}
      <div class="td-state-msg is-error">${esc(error)}</div>
    </div>`;
  }

  const allSubgenres = page?.subgenres || [];
  const subgenres = q ? allSubgenres.filter((g) => matchesQuery(q, g.title)) : allSubgenres;

  const subgenresHtml = subgenres.length
    ? `<section class="td-section">
        <div class="td-section-header">
          <h2 class="td-section-title">${isSpokenBrowse ? "Categories" : "Sub-Genres"}</h2>
          <span class="td-section-count">${subgenres.length}</span>
        </div>
        ${renderGenreItems(subgenres, viewMode, { compactIfNoArt: true })}
      </section>`
    : "";

  const rawSections = page?.sections || [];
  const sectionsHtml = rawSections
    .map((sec) => {
      const items = q
        ? sec.items.filter((it) => matchesQuery(q, it.title, it.subtitle, it.kind, sec.title))
        : sec.items;
      if (!items.length) return "";

      const sectionBody =
        viewMode === "cards"
          ? `<div class="td-card-grid">${items
              .map((item) => {
                const active = Boolean(item.uri && (item.uri === playingCtx || item.uri === playingUri));
                const selected = Boolean(inspectedUri && item.uri === inspectedUri);
                return renderMediaCard({
                  uri: item.uri,
                  title: item.title,
                  subtitle: item.subtitle || item.kind,
                  meta: item.kind,
                  image: item.image,
                  kind: item.kind,
                  round: item.kind === "artist",
                  active,
                  isPlaying: active && !playerState?.isPaused,
                  selected,
                  showRadio: item.kind === "artist",
                });
              })
              .join("")}</div>`
          : `<div class="td-list">${items
              .map((item) => {
                const active = Boolean(item.uri && (item.uri === playingCtx || item.uri === playingUri));
                const selected = Boolean(inspectedUri && item.uri === inspectedUri);
                return renderMediaRow({
                  uri: item.uri,
                  title: item.title,
                  subtitle: item.subtitle || item.kind,
                  badge: item.kind,
                  image: item.image,
                  kind: item.kind,
                  round: item.kind === "artist",
                  active,
                  isPlaying: active && !playerState?.isPaused,
                  selected,
                  showRadio: item.kind === "artist",
                });
              })
              .join("")}</div>`;

      return `<section class="td-section">
        <div class="td-section-header">
          <h2 class="td-section-title">${esc(sec.title)}</h2>
          <span class="td-section-count">${items.length}</span>
        </div>
        ${sectionBody}
      </section>`;
    })
    .filter(Boolean)
    .join("");

  let scopedHtml = "";
  if (q) {
    if (scopedLoading && !scopedResults) {
      scopedHtml = `<div class="td-state-msg">Searching in ${esc(title)}...</div>`;
    } else if (scopedResults) {
      const block = renderSearchResultsBlock(
        scopedResults,
        playingUri,
        viewMode,
        inspectedUri,
        playingCtx,
        Boolean(playerState?.isPaused ?? true),
        lovedTrackSet
      );
      if (block) {
        scopedHtml = `<div class="td-section">
          <div class="td-section-header">
            <h2 class="td-section-title">More "${esc(q)}" in ${esc(title)}</h2>
          </div>
        </div>${block}`;
      }
    }
  }

  const emptyMsg =
    !subgenresHtml && !sectionsHtml && !scopedHtml && !scopedLoading
      ? `<div class="td-state-msg">${
          q ? `No matches for "${esc(q)}" in ${esc(title)}.` : `No music items found in ${esc(title)}.`
        }</div>`
      : "";

  return `<div class="td-container">
    <div class="td-breadcrumbs">${crumbs}</div>
    ${headerHtml}
    ${renderScopeBanner(title, q)}
    ${subgenresHtml}
    ${sectionsHtml}
    ${scopedHtml}
    ${emptyMsg}
  </div>`;
}

// ---------- Custom Detail View (Album, Playlist, Radio, Artist) ----------

export function renderDetailView({
  loading,
  error,
  detail,
  filterQuery,
  viewMode = "cards",
  inspectedUri = null,
  playerState,
  lovedTrackSet = null,
  isSaved = false,
  isOwnedPlaylist = false,
  selectedTrackKeys = null,
  isPinned = false,
  pinnedUris = null,
  sortBy = "added",
  sortDir = "asc",
  artistTab = "overview",
  artistTopExpanded = false,
  artistBioExpanded = false,
  artistLikedTracks = [],
  artistRecentTracks = [],
  artistPersonalLoading = false,
  podcastTab = "all",
  podcastOrder = "newest",
}) {
  const q = (filterQuery || "").trim();

  if (loading && !detail) {
    return `<div class="td-container">${renderSkeletonTracks(10)}</div>`;
  }
  if (error || !detail) {
    return `<div class="td-container"><div class="td-state-msg is-error">${esc(error || "Unable to load view.")}</div></div>`;
  }

  const playingUri = playerState?.uri || "";
  const playingCtx = playerState?.contextUri || "";
  const playingAlbum = playerState?.albumUri || "";
  const isArtist = detail.kind === "artist";
  const isSpoken = detail.kind === "podcast" || detail.kind === "audiobook";
  const pinned = Boolean(
    isPinned || (pinnedUris && typeof pinnedUris.has === "function" && pinnedUris.has(detail.uri))
  );

  const detailTitle =
    detail.title ||
    (detail.kind === "radio"
      ? "Radio"
      : detail.kind === "album"
        ? "Album"
        : detail.kind === "podcast"
          ? "Podcast"
          : detail.kind === "audiobook"
            ? "Audiobook"
            : "Playlist");
  const thumb = detail.image
    ? `<img class="td-detail-thumb${isArtist ? " is-round" : ""}" src="${esc(detail.image)}" alt="${esc(detailTitle)}" />`
    : `<div class="td-thumb-placeholder td-detail-thumb${isArtist ? " is-round" : ""}">${icons.music(28)}</div>`;

  const subtitleHtml =
    (detail.artistUri || (Array.isArray(detail.artists) && detail.artists.some((a) => a?.uri))) && !isArtist
      ? `${renderArtistLinks(detail, { navAttr: "data-open-uri" })}${detail.meta ? ` · ${esc(detail.meta)}` : ""}`
      : [esc(detail.subtitle), esc(detail.meta)].filter(Boolean).join(" · ");

  const isDetailPlaying = isContextPlaying(playerState, detail.uri);
  const isDetailActive = isContextActive(playerState, detail.uri);
  const isDetailShuffled = isDetailActive && Boolean(playerState?.isShuffled);

  const actionButtonsHtml = `<div class="td-detail-actions">
      <button class="td-primary-btn" type="button" ${isDetailPlaying ? 'data-action="toggle-play"' : `data-play-uri="${esc(detail.uri)}"`}>${isDetailPlaying ? icons.pause(14) : icons.play(14)}<span>${isDetailPlaying ? "Pause" : "Play"}</span></button>
      ${
        !isSpoken
          ? `<button class="td-subtle-btn${isDetailShuffled ? " is-active" : ""}" type="button" ${isDetailActive ? 'data-action="toggle-shuffle"' : `data-shuffle-uri="${esc(detail.uri)}"`} aria-pressed="${isDetailShuffled}">${icons.shuffle(14)}<span>Shuffle</span></button>`
          : ""
      }
      ${renderSaveButton(detail.uri, detail.kind, isSaved)}
      ${renderPinButton({
        uri: detail.uri,
        title: detailTitle,
        subtitle: detail.subtitle || detail.kind,
        image: detail.image,
        kind: detail.kind,
        isPinned: pinned,
      })}
      ${
        isArtist || detail.kind === "album"
          ? `<button class="td-subtle-btn" type="button" data-radio-seed="${esc(detail.uri)}">${icons.radio(14)}<span>Radio</span></button>`
          : ""
      }
      ${
        isOwnedPlaylist && detail.kind === "playlist"
          ? `<button class="td-subtle-btn" type="button" data-action="edit-playlist" data-playlist-uri="${esc(detail.uri)}" title="Edit playlist details">${icons.edit(14)}<span>Edit</span></button>`
          : ""
      }
      <button class="td-subtle-btn" type="button" data-detail-to-sidebar="${esc(detail.uri)}" title="Open in Sidebar" aria-label="Open in Sidebar">${icons.sidebarRight(14)}<span>Sidebar</span></button>
    </div>`;

  if (isArtist) {
    const allTop = detail.topTracks || [];
    const allAlbums = detail.albums || [];
    const allSingles = detail.singles || [];
    const allRecentReleases =
      detail.recentReleases && detail.recentReleases.length
        ? detail.recentReleases
        : (detail.allReleases || []).slice(0, 12);
    const allRelated = detail.relatedArtists || [];
    const allLiked = Array.isArray(artistLikedTracks) ? artistLikedTracks : [];
    const allRecentPlayed = Array.isArray(artistRecentTracks) ? artistRecentTracks : [];

    const topTracks = q ? allTop.filter((t) => matchesQuery(q, t.title, t.albumName)) : allTop;
    const albums = q ? allAlbums.filter((a) => matchesQuery(q, a.title, a.year, a.type)) : allAlbums;
    const singles = q ? allSingles.filter((a) => matchesQuery(q, a.title, a.year, a.type)) : allSingles;
    const recentReleases = q
      ? allRecentReleases.filter((a) => matchesQuery(q, a.title, a.year, a.type))
      : allRecentReleases;
    const likedTracks = q ? allLiked.filter((t) => matchesQuery(q, t.title, t.albumName)) : allLiked;
    const recentTracks = q
      ? allRecentPlayed.filter((t) => matchesQuery(q, t.title, t.albumName))
      : allRecentPlayed;
    const relatedArtists = q ? allRelated.filter((a) => matchesQuery(q, a.title)) : allRelated;

    const tabs = [
      { id: "overview", label: "Overview" },
      ...(allTop.length ? [{ id: "top", label: "Top Tracks", count: allTop.length }] : []),
      ...(allRecentReleases.length || allRecentPlayed.length
        ? [{ id: "recent", label: "Recent" }]
        : []),
      ...(allLiked.length ? [{ id: "liked", label: "Liked", count: allLiked.length }] : []),
      ...(allAlbums.length ? [{ id: "albums", label: "Albums", count: allAlbums.length }] : []),
      ...(allSingles.length
        ? [{ id: "singles", label: "Singles & EPs", count: allSingles.length }]
        : []),
      ...(allRelated.length ? [{ id: "related", label: "Related", count: allRelated.length }] : []),
    ];
    const activeTab = q
      ? "overview"
      : tabs.some((t) => t.id === artistTab)
        ? artistTab
        : "overview";

    const statParts = [];
    if (detail.monthlyListeners > 0) {
      statParts.push(`${Number(detail.monthlyListeners).toLocaleString()} monthly listeners`);
    } else if (detail.subtitle && detail.subtitle !== "Artist") {
      statParts.push(detail.subtitle);
    }
    if (detail.followers > 0) {
      statParts.push(`${Number(detail.followers).toLocaleString()} followers`);
    }
    if (detail.worldRank > 0) {
      statParts.push(`#${Number(detail.worldRank).toLocaleString()} in the world`);
    }
    if (allLiked.length > 0) {
      statParts.push(`${allLiked.length} liked ${allLiked.length === 1 ? "song" : "songs"}`);
    }
    const statsHtml = statParts.length
      ? statParts.map((s) => `<span>${esc(s)}</span>`).join('<span class="td-artist-stat-dot" aria-hidden="true">·</span>')
      : "<span>Artist</span>";

    const hasBannerImage = Boolean(detail.headerImage);
    const heroBgSrc = detail.headerImage || detail.image || "";
    const latest = detail.latestRelease || allRecentReleases[0] || null;
    const latestActive = Boolean(latest?.uri && (latest.uri === playingCtx || latest.uri === playingAlbum));
    const latestPlaying = latestActive && !playerState?.isPaused;
    const latestHtml = latest
      ? `<div class="td-artist-latest${latestActive ? " is-playing" : ""}" data-inspect-uri="${esc(latest.uri)}" ${previewAttrs({
          title: latest.title,
          subtitle: [latest.year, formatKindLabel(latest.type || "release")].filter(Boolean).join(" · "),
          image: latest.image,
          kind: latest.type || "album",
        })} ${contextMenuAttrs({
          uri: latest.uri,
          kind: latest.type || "album",
          title: latest.title,
          subtitle: detail.title,
          image: latest.image,
          artistUri: detail.uri,
        })}>
          <div class="td-artist-latest-art-wrap">
            ${
              latest.image
                ? `<img class="td-artist-latest-art" src="${esc(latest.image)}" alt="${esc(latest.title)}" loading="lazy" />`
                : `<div class="td-thumb-placeholder td-artist-latest-art">${icons.music(20)}</div>`
            }
            <button class="td-card-play td-artist-latest-play" type="button" ${latestPlaying ? 'data-action="toggle-play"' : `data-play-uri="${esc(latest.uri)}"`} aria-label="${esc(latestPlaying ? `Pause ${latest.title}` : `Play ${latest.title}`)}">${latestPlaying ? icons.pause(14) : icons.play(14)}</button>
          </div>
          <div class="td-artist-latest-info">
            <div class="td-artist-latest-eyebrow">Latest Release</div>
            <div class="td-artist-latest-title" title="${esc(latest.title)}">${esc(latest.title)}</div>
            <div class="td-artist-latest-meta">${esc([latest.year, formatKindLabel(latest.type || "release"), latest.trackCount ? `${latest.trackCount} ${latest.trackCount === 1 ? "song" : "songs"}` : ""].filter(Boolean).join(" · "))}</div>
          </div>
        </div>`
      : "";

    const artistFollowBtnHtml = `<button class="td-artist-follow-btn${isSaved ? " is-saved" : ""}" type="button" data-toggle-save-uri="${esc(detail.uri)}" data-save-kind="artist" aria-pressed="${isSaved}" title="${isSaved ? "Unfollow artist" : "Follow artist"}">${isSaved ? icons.userCheck(13) : icons.userPlus(13)}<span>${isSaved ? "Following" : "Follow"}</span></button>`;

    const artistIconActionsHtml = `<div class="td-artist-icon-actions">
      <button class="td-artist-play-btn" type="button" ${isDetailPlaying ? 'data-action="toggle-play"' : `data-play-uri="${esc(detail.uri)}"`} title="${isDetailPlaying ? "Pause" : "Play"}" aria-label="${esc(isDetailPlaying ? `Pause ${detailTitle}` : `Play ${detailTitle}`)}">${isDetailPlaying ? icons.pause(17) : icons.play(17)}</button>
      <button class="td-artist-action-icon${isDetailShuffled ? " is-active" : ""}" type="button" ${isDetailActive ? 'data-action="toggle-shuffle"' : `data-shuffle-uri="${esc(detail.uri)}"`} aria-pressed="${isDetailShuffled}" title="Shuffle" aria-label="Shuffle ${esc(detailTitle)}">${icons.shuffle(17)}</button>
      <button class="td-artist-action-icon" type="button" data-radio-seed="${esc(detail.uri)}" title="Artist Radio" aria-label="Start radio for ${esc(detailTitle)}">${icons.radio(17)}</button>
      <button class="td-artist-action-icon${pinned ? " is-active" : ""}" type="button" data-toggle-pin="${esc(detail.uri)}" data-pin-title="${esc(detailTitle)}" data-pin-sub="${esc(detail.subtitle || "Artist")}" data-pin-image="${esc(detail.image || "")}" data-pin-kind="artist" aria-pressed="${pinned}" title="${pinned ? "Unpin from Home" : "Pin to Home"}" aria-label="${pinned ? "Unpin from Home" : "Pin to Home"}">${pinned ? icons.pinFilled(16) : icons.pin(16)}</button>
      <button class="td-artist-action-icon" type="button" data-detail-to-sidebar="${esc(detail.uri)}" title="Open in Sidebar" aria-label="Open in Sidebar">${icons.sidebarRight(17)}</button>
    </div>`;

    const artistHeroHtml = hasBannerImage
      ? `<header class="td-artist-hero has-banner">
      <div class="td-artist-hero-bg" aria-hidden="true"><img src="${esc(heroBgSrc)}" alt="" /></div>
      <div class="td-artist-hero-inner">
        <div class="td-artist-hero-info">
          <div class="td-artist-eyebrow">
            ${detail.verified ? `<span class="td-artist-verified">${icons.check(12)}<span>Verified Artist</span></span>` : "<span>Artist</span>"}
          </div>
          <div class="td-artist-title-row">
            <h1 class="td-artist-title">${esc(detailTitle)}</h1>
          </div>
          <div class="td-artist-stats">${statsHtml}</div>
        </div>
      </div>
    </header>
    <div class="td-artist-subbar">
      <div class="td-artist-subbar-actions">
        ${artistIconActionsHtml}
        ${artistFollowBtnHtml}
      </div>
      ${latestHtml}
    </div>`
      : `<header class="td-artist-hero${heroBgSrc ? " has-ambient" : ""}">
      ${heroBgSrc ? `<div class="td-artist-hero-bg" aria-hidden="true"><img src="${esc(heroBgSrc)}" alt="" /></div>` : ""}
      <div class="td-artist-hero-inner">
        <div class="td-artist-hero-main">
          ${
            detail.image
              ? `<img class="td-artist-avatar" src="${esc(detail.image)}" alt="${esc(detailTitle)}" />`
              : `<div class="td-thumb-placeholder td-artist-avatar">${icons.music(34)}</div>`
          }
          <div class="td-artist-hero-info">
            <div class="td-artist-eyebrow">
              ${detail.verified ? `<span class="td-artist-verified">${icons.check(12)}<span>Verified Artist</span></span>` : "<span>Artist</span>"}
            </div>
            <div class="td-artist-title-row">
              <h1 class="td-artist-title">${esc(detailTitle)}</h1>
              ${artistFollowBtnHtml}
            </div>
            <div class="td-artist-stats">${statsHtml}</div>
            ${artistIconActionsHtml}
          </div>
        </div>
        ${latestHtml}
      </div>
    </header>`;

    const navBarHtml = `<div class="td-artist-nav">
      <div class="td-filters" role="tablist" aria-label="Artist sections">
        ${tabs
          .map(
            (t) =>
              `<button class="td-chip" type="button" role="tab" data-artist-tab="${t.id}" aria-selected="${activeTab === t.id}" aria-pressed="${activeTab === t.id}">${esc(t.label)}${t.count != null ? `<span class="td-chip-count">${t.count}</span>` : ""}</button>`
          )
          .join("")}
      </div>
      <div class="td-page-actions">${renderViewToggle(viewMode, { playerState, inspectedUri })}</div>
    </div>`;

    const renderArtistTrackRow = (t, idx, playAttr) => {
      const albumHtml = t.albumUri
        ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(t.albumUri)}" data-preview-title="${esc(t.albumName)}" data-preview-sub="${esc(detail.title)}" data-preview-image="${esc(t.image || "")}" data-preview-kind="album">${esc(t.albumName || "")}</button>`
        : esc(t.albumName || "");
      const ctxAttrs = contextMenuAttrs({
        uri: t.uri,
        kind: "track",
        title: t.title,
        subtitle: t.artist || detail.title,
        image: t.image,
        artistUri: detail.uri,
        albumUri: t.albumUri,
      });
      return `<div class="td-track-row has-thumb${t.uri === playingUri ? " is-playing" : ""}" ${playAttr}="${esc(t.uri)}" ${ctxAttrs}>
        <span class="td-track-num">${idx + 1}</span>
        ${renderThumb(t.image, { alt: t.albumName || t.title, cls: "td-track-thumb", iconSize: 14 })}
        <div class="td-row-primary">
          <div class="td-track-title">${esc(t.title)}</div>
          ${t.playcount > 0 ? `<div class="td-track-sub td-track-plays">${Number(t.playcount).toLocaleString()} plays</div>` : ""}
        </div>
        <div class="td-track-sub">${albumHtml}</div>
        ${renderTrackActions({ ...t, artist: t.artist || detail.title }, { lovedTrackSet })}
        <span class="td-track-dur">${formatDuration(t.duration)}</span>
      </div>`;
    };

    const showTop = activeTab === "overview" || activeTab === "top";
    const visibleTopTracks =
      activeTab === "overview" && !q && !artistTopExpanded && topTracks.length > 5
        ? topTracks.slice(0, 5)
        : topTracks;
    const topHtml =
      showTop && topTracks.length
        ? `<section class="td-section">
            <div class="td-section-header">
              <div class="td-page-actions">
                <h2 class="td-section-title">Top Tracks</h2>
                <span class="td-section-count">${topTracks.length}</span>
              </div>
              ${
                activeTab === "overview" && !q && topTracks.length > 5
                  ? `<button class="td-subtle-btn td-section-link-btn" type="button" data-artist-toggle-top>${artistTopExpanded ? "Show less" : `Show all ${topTracks.length}`}</button>`
                  : ""
              }
            </div>
            <div class="td-list">
              ${visibleTopTracks.map((t, i) => renderArtistTrackRow(t, i, "data-play-artist-track")).join("")}
            </div>
          </section>`
        : "";

    const showLiked = activeTab === "overview" || activeTab === "liked";
    const visibleLiked =
      activeTab === "overview" && !q && likedTracks.length > 5
        ? likedTracks.slice(0, 5)
        : likedTracks;
    const likedHtml =
      showLiked && (likedTracks.length || (activeTab === "liked" && !artistPersonalLoading))
        ? `<section class="td-section">
            <div class="td-section-header">
              <div class="td-page-actions">
                <h2 class="td-section-title">Loved Songs</h2>
                <span class="td-section-count">${likedTracks.length}</span>
              </div>
              <div class="td-page-actions">
                ${
                  likedTracks.length
                    ? `<button class="td-subtle-btn td-section-link-btn" type="button" data-play-artist-liked>${icons.play(12)}<span>Play Liked</span></button>`
                    : ""
                }
                ${
                  activeTab === "overview" && !q && likedTracks.length > 5
                    ? `<button class="td-subtle-btn td-section-link-btn" type="button" data-artist-tab="liked">See all ${likedTracks.length}</button>`
                    : ""
                }
              </div>
            </div>
            ${
              likedTracks.length
                ? `<div class="td-list">${visibleLiked.map((t, i) => renderArtistTrackRow(t, i, "data-play-artist-liked-track")).join("")}</div>`
                : `<div class="td-state-msg">No liked songs by ${esc(detail.title)} yet.</div>`
            }
          </section>`
        : "";

    const showRecent = activeTab === "overview" || activeTab === "recent";
    const visibleRecentTracks =
      activeTab === "overview" && !q && recentTracks.length > 5
        ? recentTracks.slice(0, 5)
        : recentTracks;
    const recentTracksHtml =
      showRecent && recentTracks.length
        ? `<section class="td-section">
            <div class="td-section-header">
              <div class="td-page-actions">
                <h2 class="td-section-title">Recently Played</h2>
                <span class="td-section-count">${recentTracks.length}</span>
              </div>
              <div class="td-page-actions">
                <button class="td-subtle-btn td-section-link-btn" type="button" data-play-artist-recent>${icons.play(12)}<span>Play Recent</span></button>
                ${
                  activeTab === "overview" && !q && recentTracks.length > 5
                    ? `<button class="td-subtle-btn td-section-link-btn" type="button" data-artist-tab="recent">See all ${recentTracks.length}</button>`
                    : ""
                }
              </div>
            </div>
            <div class="td-list">
              ${visibleRecentTracks.map((t, i) => renderArtistTrackRow(t, i, "data-play-artist-recent-track")).join("")}
            </div>
          </section>`
        : "";

    const renderReleaseCollection = (items) =>
      viewMode === "cards"
        ? `<div class="td-card-grid">${items
            .map((alb) => {
              const active = Boolean(alb.uri && (alb.uri === playingCtx || alb.uri === playingAlbum));
              const selected = Boolean(inspectedUri && alb.uri === inspectedUri);
              return renderMediaCard({
                uri: alb.uri,
                title: alb.title,
                subtitle: String(alb.year || ""),
                meta: formatKindLabel(alb.type || "album"),
                image: alb.image,
                kind: alb.type || "album",
                active,
                isPlaying: active && !playerState?.isPaused,
                selected,
                artistUri: detail.uri,
              });
            })
            .join("")}</div>`
        : `<div class="td-list">${items
            .map((alb) => {
              const active = Boolean(alb.uri && (alb.uri === playingCtx || alb.uri === playingAlbum));
              const selected = Boolean(inspectedUri && alb.uri === inspectedUri);
              return renderMediaRow({
                uri: alb.uri,
                title: alb.title,
                subtitle: String(alb.year || ""),
                badge: alb.type || "album",
                image: alb.image,
                kind: alb.type || "album",
                active,
                isPlaying: active && !playerState?.isPaused,
                selected,
                artistUri: detail.uri,
              });
            })
            .join("")}</div>`;

    const visibleRecentReleases =
      activeTab === "overview" && !q && recentReleases.length > 6
        ? recentReleases.slice(0, 6)
        : recentReleases;
    const recentReleasesHtml =
      showRecent && recentReleases.length
        ? `<section class="td-section">
            <div class="td-section-header">
              <div class="td-page-actions">
                <h2 class="td-section-title">Recent Releases</h2>
                <span class="td-section-count">${recentReleases.length}</span>
              </div>
              ${
                activeTab === "overview" && !q && recentReleases.length > 6
                  ? `<button class="td-subtle-btn td-section-link-btn" type="button" data-artist-tab="recent">See all ${recentReleases.length}</button>`
                  : ""
              }
            </div>
            ${renderReleaseCollection(visibleRecentReleases)}
          </section>`
        : "";

    const showAlbums = activeTab === "overview" || activeTab === "albums";
    const albumsHtml =
      showAlbums && albums.length
        ? `<section class="td-section">
            <div class="td-section-header">
              <div class="td-page-actions">
                <h2 class="td-section-title">Albums</h2>
                <span class="td-section-count">${albums.length}</span>
              </div>
            </div>
            ${renderReleaseCollection(albums)}
          </section>`
        : "";

    const showSingles = activeTab === "overview" || activeTab === "singles";
    const singlesHtml =
      showSingles && singles.length
        ? `<section class="td-section">
            <div class="td-section-header">
              <div class="td-page-actions">
                <h2 class="td-section-title">Singles &amp; EPs</h2>
                <span class="td-section-count">${singles.length}</span>
              </div>
            </div>
            ${renderReleaseCollection(singles)}
          </section>`
        : "";

    const showRelated = activeTab === "overview" || activeTab === "related";
    const relatedBody =
      viewMode === "cards"
        ? `<div class="td-card-grid">${relatedArtists
            .map((art) => {
              const active = Boolean(art.uri && art.uri === playingCtx);
              const selected = Boolean(inspectedUri && art.uri === inspectedUri);
              return renderMediaCard({
                uri: art.uri,
                title: art.title,
                subtitle: "Artist",
                image: art.image,
                kind: "artist",
                round: true,
                active,
                isPlaying: active && !playerState?.isPaused,
                selected,
                showRadio: true,
              });
            })
            .join("")}</div>`
        : `<div class="td-list">${relatedArtists
            .map((art) => {
              const active = Boolean(art.uri && art.uri === playingCtx);
              const selected = Boolean(inspectedUri && art.uri === inspectedUri);
              return renderMediaRow({
                uri: art.uri,
                title: art.title,
                subtitle: "Artist",
                badge: "artist",
                image: art.image,
                kind: "artist",
                round: true,
                active,
                isPlaying: active && !playerState?.isPaused,
                selected,
                showRadio: true,
              });
            })
            .join("")}</div>`;

    const relatedHtml =
      showRelated && relatedArtists.length
        ? `<section class="td-section">
            <div class="td-section-header">
              <div class="td-page-actions">
                <h2 class="td-section-title">Related Artists</h2>
                <span class="td-section-count">${relatedArtists.length}</span>
              </div>
            </div>
            ${relatedBody}
          </section>`
        : "";

    const bioText = detail.bio || "";
    const isLongBio = bioText.length > 340 || bioText.includes("\n\n");
    const aboutHtml =
      activeTab === "overview" && !q && bioText
        ? `<section class="td-section">
            <div class="td-section-header">
              <h2 class="td-section-title">About</h2>
            </div>
            <div class="td-artist-about">
              <div class="td-artist-bio${artistBioExpanded || !isLongBio ? " is-expanded" : ""}">${esc(bioText).replace(/\n/g, "<br />")}</div>
              ${
                isLongBio
                  ? `<button class="td-subtle-btn td-section-link-btn td-artist-bio-toggle" type="button" data-artist-toggle-bio>${artistBioExpanded ? "Show less" : "Read more"}</button>`
                  : ""
              }
            </div>
          </section>`
        : "";

    const bodySections =
      activeTab === "recent"
        ? `${recentTracksHtml}${recentReleasesHtml}`
        : `${topHtml}${likedHtml}${recentTracksHtml}${recentReleasesHtml}${albumsHtml}${singlesHtml}${relatedHtml}${aboutHtml}`;

    const emptyMsg =
      !bodySections && q
        ? `<div class="td-state-msg">No songs or releases matching "${esc(q)}" by ${esc(detail.title)}.</div>`
        : !bodySections
          ? `<div class="td-state-msg">No tracks or releases available for ${esc(detail.title)}.</div>`
          : "";

    return `<div class="td-container td-artist-page">${artistHeroHtml}${navBarHtml}${renderScopeBanner(detail.title, q)}${bodySections}${emptyMsg}</div>`;
  }

  if (detail.kind === "podcast") {
    const allEpisodes = detail.tracks || [];
    const inProgressEpisodes = allEpisodes.filter((ep) => ep.progressPct > 0 && !ep.played);
    const unplayedEpisodes = allEpisodes.filter((ep) => !ep.played);
    const spotlightEp = inProgressEpisodes[0] || allEpisodes[0] || null;
    const isSpotlightResume = Boolean(inProgressEpisodes[0]);
    const spotlightPlaying = Boolean(spotlightEp?.uri && spotlightEp.uri === playingUri && !playerState?.isPaused);

    const tabs = [
      { id: "all", label: "All Episodes", count: allEpisodes.length },
      ...(unplayedEpisodes.length && unplayedEpisodes.length < allEpisodes.length
        ? [{ id: "unplayed", label: "Unplayed", count: unplayedEpisodes.length }]
        : []),
      ...(inProgressEpisodes.length
        ? [{ id: "in-progress", label: "In Progress", count: inProgressEpisodes.length }]
        : []),
      ...(detail.description ? [{ id: "about", label: "About" }] : []),
    ];
    const activeTab = q
      ? "all"
      : tabs.some((t) => t.id === podcastTab)
        ? podcastTab
        : "all";

    const statParts = [];
    if (detail.subtitle && detail.subtitle !== "Podcast") statParts.push(detail.subtitle);
    if (detail.meta) statParts.push(detail.meta);
    else if (allEpisodes.length) {
      statParts.push(`${allEpisodes.length} ${allEpisodes.length === 1 ? "episode" : "episodes"}`);
    }
    if (inProgressEpisodes.length) {
      statParts.push(`${inProgressEpisodes.length} in progress`);
    } else if (unplayedEpisodes.length && unplayedEpisodes.length < allEpisodes.length) {
      statParts.push(`${unplayedEpisodes.length} unplayed`);
    }
    const statsHtml = statParts.length
      ? statParts.map((s) => `<span>${esc(s)}</span>`).join('<span class="td-artist-stat-dot" aria-hidden="true">·</span>')
      : "<span>Podcast</span>";

    const podcastFollowBtnHtml = `<button class="td-artist-follow-btn${isSaved ? " is-saved" : ""}" type="button" data-toggle-save-uri="${esc(detail.uri)}" data-save-kind="podcast" aria-pressed="${isSaved}" title="${isSaved ? "Following show" : "Follow show"}">${isSaved ? icons.bookmarkFilled(13) : icons.bookmark(13)}<span>${isSaved ? "Following" : "Follow"}</span></button>`;

    const primaryPlayAttrs = isDetailPlaying
      ? 'data-action="toggle-play"'
      : spotlightEp?.uri
        ? `data-play-context-track="${esc(spotlightEp.uri)}" data-context-uri="${esc(detail.uri)}"`
        : `data-play-uri="${esc(detail.uri)}"`;

    const podcastIconActionsHtml = `<div class="td-artist-icon-actions">
      <button class="td-artist-play-btn" type="button" ${primaryPlayAttrs} title="${isDetailPlaying ? "Pause" : isSpotlightResume ? "Continue Listening" : "Play Latest"}" aria-label="${esc(isDetailPlaying ? `Pause ${detailTitle}` : `Play ${detailTitle}`)}">${isDetailPlaying ? icons.pause(17) : icons.play(17)}</button>
      <button class="td-artist-action-icon${pinned ? " is-active" : ""}" type="button" data-toggle-pin="${esc(detail.uri)}" data-pin-title="${esc(detailTitle)}" data-pin-sub="${esc(detail.subtitle || "Podcast")}" data-pin-image="${esc(detail.image || "")}" data-pin-kind="podcast" aria-pressed="${pinned}" title="${pinned ? "Unpin from Home" : "Pin to Home"}" aria-label="${pinned ? "Unpin from Home" : "Pin to Home"}">${pinned ? icons.pinFilled(16) : icons.pin(16)}</button>
    </div>`;

    const remainingMs =
      spotlightEp && isSpotlightResume && spotlightEp.duration > spotlightEp.resumePositionMs
        ? spotlightEp.duration - spotlightEp.resumePositionMs
        : 0;
    const spotlightMeta = spotlightEp
      ? [
          spotlightEp.releaseDate,
          remainingMs > 0 ? `${formatDuration(remainingMs)} left` : formatDuration(spotlightEp.duration),
        ]
          .filter(Boolean)
          .join(" · ")
      : "";

    const spotlightHtml = spotlightEp
      ? `<div class="td-artist-latest td-podcast-spotlight${spotlightEp.uri === playingUri ? " is-playing" : ""}" data-play-context-track="${esc(spotlightEp.uri)}" data-context-uri="${esc(detail.uri)}">
          <div class="td-artist-latest-art-wrap">
            ${
              spotlightEp.image || detail.image
                ? `<img class="td-artist-latest-art" src="${esc(spotlightEp.image || detail.image)}" alt="${esc(spotlightEp.title)}" loading="lazy" />`
                : `<div class="td-thumb-placeholder td-artist-latest-art">${icons.podcast(20)}</div>`
            }
            <button class="td-card-play td-artist-latest-play" type="button" ${spotlightPlaying ? 'data-action="toggle-play"' : `data-play-context-track="${esc(spotlightEp.uri)}" data-context-uri="${esc(detail.uri)}"`} aria-label="${esc(spotlightPlaying ? `Pause ${spotlightEp.title}` : `Play ${spotlightEp.title}`)}">${spotlightPlaying ? icons.pause(14) : icons.play(14)}</button>
          </div>
          <div class="td-artist-latest-info">
            <div class="td-artist-latest-eyebrow">${isSpotlightResume ? "Continue Listening" : "Latest Episode"}</div>
            <div class="td-artist-latest-title" title="${esc(spotlightEp.title)}">${esc(spotlightEp.title)}</div>
            <div class="td-artist-latest-meta">${esc(spotlightMeta)}</div>
            ${
              isSpotlightResume && spotlightEp.progressPct > 0
                ? `<div class="td-spoken-progress td-podcast-spotlight-progress" aria-label="${spotlightEp.progressPct}% played"><span style="width:${spotlightEp.progressPct}%"></span></div>`
                : ""
            }
          </div>
        </div>`
      : "";

    const podcastHeroHtml = `<header class="td-artist-hero td-podcast-hero${detail.image ? " has-ambient" : ""}">
      ${detail.image ? `<div class="td-artist-hero-bg" aria-hidden="true"><img src="${esc(detail.image)}" alt="" /></div>` : ""}
      <div class="td-artist-hero-inner">
        <div class="td-artist-hero-main">
          ${
            detail.image
              ? `<img class="td-podcast-cover" src="${esc(detail.image)}" alt="${esc(detailTitle)}" />`
              : `<div class="td-thumb-placeholder td-podcast-cover">${icons.podcast(34)}</div>`
          }
          <div class="td-artist-hero-info">
            <div class="td-artist-eyebrow"><span>Podcast</span></div>
            <div class="td-artist-title-row">
              <h1 class="td-artist-title">${esc(detailTitle)}</h1>
              ${podcastFollowBtnHtml}
            </div>
            <div class="td-artist-stats">${statsHtml}</div>
            ${podcastIconActionsHtml}
          </div>
        </div>
        ${spotlightHtml}
      </div>
    </header>`;

    const orderIcon = podcastOrder === "oldest" ? icons.sortAsc(13) : icons.sortDesc(13);
    const orderLabel = podcastOrder === "oldest" ? "Oldest first" : "Newest first";
    const navBarHtml = `<div class="td-artist-nav">
      <div class="td-filters" role="tablist" aria-label="Podcast sections">
        ${tabs
          .map(
            (t) =>
              `<button class="td-chip" type="button" role="tab" data-podcast-tab="${t.id}" aria-selected="${activeTab === t.id}" aria-pressed="${activeTab === t.id}">${esc(t.label)}${t.count != null ? `<span class="td-chip-count">${t.count}</span>` : ""}</button>`
          )
          .join("")}
      </div>
      <div class="td-page-actions">
        ${
          activeTab !== "about"
            ? `<button class="td-subtle-btn td-section-link-btn" type="button" data-podcast-toggle-order title="Switch episode order">${orderIcon}<span>${orderLabel}</span></button>`
            : ""
        }
        ${renderPlayingSidebarButton(playerState, inspectedUri)}
      </div>
    </div>`;

    let bodyHtml = "";
    if (activeTab === "about") {
      bodyHtml = `<section class="td-section">
        <div class="td-section-header">
          <h2 class="td-section-title">About</h2>
        </div>
        <div class="td-artist-about">
          <div class="td-artist-bio is-expanded">${esc(detail.description || "No show description available.")}</div>
        </div>
      </section>`;
    } else {
      let baseList =
        activeTab === "unplayed"
          ? unplayedEpisodes
          : activeTab === "in-progress"
            ? inProgressEpisodes
            : allEpisodes;
      if (q) {
        baseList = baseList.filter((ep) => matchesQuery(q, ep.title, ep.description, ep.releaseDate));
      }
      const ordered = podcastOrder === "oldest" ? [...baseList].reverse() : baseList;

      bodyHtml = ordered.length
        ? `<section class="td-section">
            <div class="td-podcast-episodes">
              ${ordered
                .map((ep) => {
                  const isEpPlaying = ep.uri === playingUri && !playerState?.isPaused;
                  const isEpActive = ep.uri === playingUri;
                  const epRemMs =
                    ep.progressPct > 0 && !ep.played && ep.duration > ep.resumePositionMs
                      ? ep.duration - ep.resumePositionMs
                      : 0;
                  const metaBits = [
                    ep.releaseDate,
                    epRemMs > 0 ? `${formatDuration(epRemMs)} left` : formatDuration(ep.duration),
                    ep.played ? "Played" : "",
                  ].filter(Boolean);
                  return `<article class="td-podcast-ep${isEpActive ? " is-playing" : ""}${ep.played ? " is-played" : ""}" data-play-context-track="${esc(ep.uri)}" data-context-uri="${esc(detail.uri)}">
                    <div class="td-podcast-ep-art-wrap">
                      ${
                        ep.image || detail.image
                          ? `<img class="td-podcast-ep-art" src="${esc(ep.image || detail.image)}" alt="${esc(ep.title)}" loading="lazy" />`
                          : `<div class="td-thumb-placeholder td-podcast-ep-art">${icons.podcast(18)}</div>`
                      }
                      <button class="td-card-play td-podcast-ep-play" type="button" ${isEpPlaying ? 'data-action="toggle-play"' : `data-play-context-track="${esc(ep.uri)}" data-context-uri="${esc(detail.uri)}"`} aria-label="${esc(isEpPlaying ? `Pause ${ep.title}` : `Play ${ep.title}`)}">${isEpPlaying ? icons.pause(13) : icons.play(13)}</button>
                    </div>
                    <div class="td-podcast-ep-body">
                      <div class="td-podcast-ep-title">${esc(ep.title)}</div>
                      ${ep.description ? `<p class="td-podcast-ep-desc">${esc(ep.description)}</p>` : ""}
                      <div class="td-podcast-ep-footer">
                        <span class="td-podcast-ep-meta">${esc(metaBits.join(" · "))}</span>
                        ${
                          ep.progressPct > 0 && !ep.played
                            ? `<div class="td-spoken-progress td-podcast-ep-progress" aria-label="${ep.progressPct}% played"><span style="width:${ep.progressPct}%"></span></div>`
                            : ""
                        }
                      </div>
                    </div>
                  </article>`;
                })
                .join("")}
            </div>
          </section>`
        : `<div class="td-state-msg">${
            q
              ? `No episodes matching "${esc(q)}" in ${esc(detailTitle)}.`
              : activeTab === "unplayed"
                ? "All loaded episodes have been played."
                : activeTab === "in-progress"
                  ? "No episodes currently in progress."
                  : "No episodes found for this podcast."
          }</div>`;
    }

    return `<div class="td-container td-artist-page td-podcast-page">${podcastHeroHtml}${navBarHtml}${renderScopeBanner(detailTitle, q)}${bodyHtml}</div>`;
  }

  const header = `<div class="td-detail-header">
    ${thumb}
    <div class="td-detail-info">
      <div class="td-detail-kind">${esc(detail.kind)}</div>
      <h1 class="td-detail-title">${esc(detailTitle)}</h1>
      ${detail.description ? `<p class="td-detail-desc">${esc(detail.description)}</p>` : ""}
      <div class="td-detail-meta">${subtitleHtml}</div>
    </div>
    ${actionButtonsHtml}
  </div>`;

  const allTracks = detail.tracks || [];
  const filteredTracks = q
    ? allTracks.filter((t) => matchesQuery(q, t.title, t.artist, t.albumName, t.description))
    : allTracks;
  const isSortable = detail.kind === "playlist" || detail.kind === "radio";
  const tracks = isSortable ? sortTracks(filteredTracks, sortBy, sortDir) : filteredTracks;
  const canReorder = Boolean(
    isOwnedPlaylist && detail.kind === "playlist" && sortBy === "added" && sortDir === "asc" && !q
  );
  const canMultiSelect = Boolean(detail.kind === "playlist" && !isSpoken);
  const selectedSet = selectedTrackKeys instanceof Set ? selectedTrackKeys : new Set();
  const hasSelection = canMultiSelect && selectedSet.size > 0;

  const showTrackThumbs = detail.kind !== "album" && detail.kind !== "audiobook";

  const tracksHtml = tracks.length
    ? tracks
        .map((t, idx) => {
          if (isSpoken) {
            const metaLine = [t.releaseDate, t.played ? "Played" : ""].filter(Boolean).join(" · ");
            const progressHtml =
              t.progressPct > 0 && !t.played
                ? `<div class="td-spoken-progress" aria-label="${t.progressPct}% played"><span style="width:${t.progressPct}%"></span></div>`
                : "";
            return `<div class="td-track-row td-spoken-row${showTrackThumbs ? " has-thumb" : ""}${t.uri === playingUri ? " is-playing" : ""}${t.played ? " is-played" : ""}" data-play-context-track="${esc(t.uri)}" data-context-uri="${esc(detail.uri)}">
              <span class="td-track-num">${t.index || idx + 1}</span>
              ${showTrackThumbs ? renderThumb(t.image, { alt: t.title, cls: "td-track-thumb", iconSize: 14 }) : ""}
              <div class="td-row-primary">
                <div class="td-track-title">${esc(t.title)}</div>
                ${t.description ? `<div class="td-track-sub td-spoken-desc">${esc(t.description)}</div>` : ""}
                ${progressHtml}
              </div>
              <div class="td-track-sub">${esc(metaLine)}</div>
              <span class="td-track-dur">${formatDuration(t.duration)}</span>
            </div>`;
          }
          const artistHtml = renderArtistLinks(t, { fallbackUri: detail.kind === "album" ? detail.artistUri : "" });
          const albumHtml = t.albumUri
            ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(t.albumUri)}" data-preview-title="${esc(t.albumName)}" data-preview-sub="${esc(t.artist)}" data-preview-image="${esc(t.image || "")}" data-preview-kind="album">${esc(t.albumName || "")}</button>`
            : esc(t.albumName || "");
          const trackKey = t.uid ? `${t.uri}|${t.uid}` : `${t.uri}|${idx}`;
          const isRowSelected = canMultiSelect && selectedSet.has(trackKey);
          const ctxAttrs = contextMenuAttrs({
            uri: t.uri,
            kind: "track",
            title: t.title,
            subtitle: t.artist,
            image: t.image || detail.image,
            artistUri: t.artistUri || detail.artistUri,
            albumUri: t.albumUri || (detail.kind === "album" ? detail.uri : ""),
            playlistUri: isOwnedPlaylist && detail.kind === "playlist" ? detail.uri : "",
            trackUid: t.uid || "",
          });
          const dragAttrs = canReorder
            ? `draggable="true" data-drag-track-index="${idx}" data-drag-track-uid="${esc(t.uid || "")}" data-drag-playlist-uri="${esc(detail.uri)}"`
            : "";
          const selectAttrs = canMultiSelect
            ? `data-select-track-key="${esc(trackKey)}" data-select-track-index="${idx}"`
            : "";
          return `<div class="td-track-row${showTrackThumbs ? " has-thumb" : ""}${t.uri === playingUri ? " is-playing" : ""}${isRowSelected ? " is-selected" : ""}${canReorder ? " is-draggable" : ""}" data-play-context-track="${esc(t.uri)}" data-context-uri="${esc(detail.uri)}" ${dragAttrs} ${selectAttrs} ${ctxAttrs}>
            <span class="td-track-num">
              ${
                canMultiSelect
                  ? `<button class="td-track-select-btn" type="button" data-toggle-track-select="${esc(trackKey)}" data-select-index="${idx}" aria-pressed="${isRowSelected}" title="${isRowSelected ? "Deselect track" : "Select track"}" aria-label="${isRowSelected ? "Deselect track" : "Select track"}">${isRowSelected ? icons.checkSquare(14) : icons.square(14)}</button>`
                  : ""
              }
              <span class="td-track-num-val">${canReorder ? `<span class="td-drag-grip" title="Drag to reorder">${icons.grip(12)}</span>` : ""}${isSortable ? idx + 1 : t.index || idx + 1}</span>
            </span>
            ${showTrackThumbs ? renderThumb(t.image, { alt: t.albumName || t.title, cls: "td-track-thumb", iconSize: 14 }) : ""}
            <div class="td-row-primary">
              <div class="td-track-title">${esc(t.title)}</div>
              ${showTrackThumbs ? `<div class="td-track-sub">${artistHtml}</div>` : ""}
            </div>
            <div class="td-track-sub">${detail.kind === "album" ? artistHtml : albumHtml}</div>
            ${renderTrackActions(t, { lovedTrackSet })}
            <span class="td-track-dur">${formatDuration(t.duration)}</span>
          </div>`;
        })
        .join("")
    : renderEmptyState({
        icon: q ? icons.search(22) : icons.music(22),
        title: q
          ? `No ${isSpoken ? (detail.kind === "audiobook" ? "chapters" : "episodes") : "tracks"} matching "${q}"`
          : `No playable ${isSpoken ? (detail.kind === "audiobook" ? "chapters" : "episodes") : "tracks"} yet`,
        subtitle: q ? "Try another term or clear the filter." : "",
        actionLabel: q ? "Clear search" : "",
        actionAttr: q ? "data-clear-search" : "",
      });

  const selectionBarHtml = hasSelection
    ? `<div class="td-selection-bar" role="region" aria-label="Selected tracks actions">
        <span class="td-selection-count">${selectedSet.size} selected</span>
        <div class="td-selection-actions">
          <button class="td-subtle-btn" type="button" data-action="bulk-add-to-playlist">${icons.playlistAdd(14)}<span>Add to Playlist</span></button>
          ${
            isOwnedPlaylist
              ? `<button class="td-danger-btn" type="button" data-action="bulk-remove-from-playlist">${icons.trash(14)}<span>Remove</span></button>`
              : ""
          }
          <button class="td-icon-btn" type="button" data-action="clear-track-selection" title="Clear selection" aria-label="Clear selection">${icons.close(14)}</button>
        </div>
      </div>`
    : "";

  const sortHeaderHtml = isSortable
    ? `<div class="td-section-header">
        <div class="td-page-actions">
          <h2 class="td-section-title">Tracks</h2>
          <span class="td-section-count">${tracks.length}</span>
          ${canReorder ? `<span class="td-section-hint">Drag tracks to reorder</span>` : ""}
        </div>
        ${renderSortBar(sortBy, sortDir)}
      </div>`
    : "";

  return `<div class="td-container${hasSelection ? " has-selection-bar" : ""}">
    ${header}
    ${renderScopeBanner(detail.title, q)}
    ${sortHeaderHtml}
    <div class="td-list${hasSelection ? " is-selecting" : ""}">${tracksHtml}</div>
    ${selectionBarHtml}
  </div>`;
}

// ---------- Right-Hand Detail Inspector Sidebar ----------

export function hasInspectorPlayingTrack(playerState, uri, data) {
  if (!playerState?.uri || !playerState?.name || !uri) return false;
  if (
    playerState.contextUri === uri ||
    playerState.albumUri === uri ||
    playerState.artistUri === uri
  ) {
    return true;
  }
  if (uri.includes(":collection") && playerState.contextUri?.includes(":collection")) {
    return true;
  }
  if (Array.isArray(playerState.artists) && playerState.artists.some((a) => a?.uri === uri)) {
    return true;
  }
  const tracks = data?.tracks || data?.topTracks || [];
  if (tracks.some((t) => t?.uri === playerState.uri)) {
    return true;
  }
  if (
    data?.kind === "album" &&
    playerState.albumName &&
    data.title &&
    playerState.albumName === data.title &&
    tracks.some((t) => t?.title === playerState.name)
  ) {
    return true;
  }
  return false;
}

export function buildInspectorParts({
  open,
  expanded = false,
  loading,
  error,
  uri,
  preview,
  data,
  playerState,
  lovedTrackSet = null,
  playerLoved = false,
  playerLovedBusy = false,
  isPipOpen = false,
  isSaved = false,
  isOwnedPlaylist = false,
  isPinned = false,
  pinnedUris = null,
  shuffledNextUris = null,
  showAllTracks = false,
  assumeNowPlaying = false,
}) {
  if (!open || !uri) return null;

  const kind = data?.kind || preview?.kind || "details";
  const isArtist = kind === "artist";
  const isGenericTitle = (val) => !val || /^(playlist|album|artist|radio)$/i.test(String(val).trim());
  const title =
    (!isGenericTitle(data?.title) ? data.title : "") ||
    preview?.title ||
    data?.title ||
    "Loading...";
  const subtitle = data?.subtitle || preview?.subtitle || "";
  const image = data?.image || preview?.image || "";
  const meta = data?.meta || "";
  const playingUri = playerState?.uri || "";
  const pinned = Boolean(
    isPinned || (pinnedUris && typeof pinnedUris.has === "function" && pinnedUris.has(uri))
  );
  const hasNowPlaying = Boolean(
    (assumeNowPlaying && playerState?.uri && playerState?.name) ||
      hasInspectorPlayingTrack(playerState, uri, data)
  );
  const canSwitchToNowPlaying = Boolean(!hasNowPlaying && playerState?.uri && playerState?.name);

  const artHtml = image
    ? `<img class="td-inspector-art${isArtist ? " is-round" : ""}" src="${esc(image)}" alt="${esc(title)}" />`
    : `<div class="td-inspector-art-placeholder${isArtist ? " is-round" : ""}">${icons.music(24)}</div>`;

  const subtitleHtml =
    (data?.artistUri || (Array.isArray(data?.artists) && data.artists.some((a) => a?.uri))) && !isArtist
      ? renderArtistLinks({ ...data, subtitle })
      : esc(subtitle);

  const infoHtml = `
    <h2 class="td-inspector-title" title="${esc(title)}">${esc(title)}</h2>
    ${subtitle ? `<div class="td-inspector-sub">${subtitleHtml}</div>` : ""}
    ${meta ? `<div class="td-inspector-meta">${esc(meta)}</div>` : ""}
  `;

  const isEmptyPlaylist = Boolean(
    data &&
      kind === "playlist" &&
      (data.tracks || []).length === 0 &&
      /^0\s+songs?$/i.test(meta || "")
  );

  const hasHeadTitle = Boolean(
    (!isGenericTitle(data?.title) && data?.title) ||
      preview?.title ||
      (data?.title && !loading)
  );
  const headArtHtml = image
    ? `<img class="td-inspector-head-art-img" src="${esc(image)}" alt="${esc(title)}" />`
    : `<div class="td-inspector-head-art-placeholder">${icons.music(12)}</div>`;
  const headContextHtml = hasHeadTitle
    ? `<div class="td-inspector-head-art${isArtist ? " is-round" : ""}">${headArtHtml}</div>
       <span class="td-inspector-head-title" title="${esc(title)}">${esc(title)}</span>`
    : `<span class="td-inspector-kind">${esc(kind)}</span>`;
  const headContextKey = `${hasHeadTitle ? 1 : 0}|${title}|${image}|${isArtist ? 1 : 0}|${kind}`;

  const isInspPlaying = isContextPlaying(playerState, uri);
  const isInspActive = isContextActive(playerState, uri);
  const playLabel = isInspPlaying ? "Pause" : "Play";
  const showBarPlay = hasNowPlaying && !isInspActive;
  const actionsHtml = isEmptyPlaylist
    ? ""
    : [
        showBarPlay
          ? `<button class="td-primary-btn td-icon-only" type="button" ${isInspPlaying ? 'data-action="toggle-play"' : `data-play-uri="${esc(uri)}"`} title="${playLabel}" aria-label="${playLabel}">${isInspPlaying ? icons.pause(14) : icons.play(14)}</button>`
          : "",
        renderSaveButton(uri, kind, isSaved, { iconOnly: true }),
        renderPinButton({ uri, title, subtitle, image, kind, isPinned: pinned, iconOnly: true }),
        hasNowPlaying && (isArtist || kind === "album")
          ? `<button class="td-subtle-btn td-icon-only" type="button" data-radio-seed="${esc(uri)}" title="Start Radio" aria-label="Start Radio">${icons.radio(14)}</button>`
          : "",
      ]
        .filter(Boolean)
        .join("");

  const nowTrackImage = hasNowPlaying ? playerState?.image || "" : "";
  const nowTrackTitle = hasNowPlaying ? playerState?.name || "" : "";
  const nowTrackArtist = hasNowPlaying
    ? playerState?.artistText || (playerState?.isSpoken ? playerState?.albumName || "" : "")
    : "";
  const nowTrackArtistHtml = hasNowPlaying
    ? renderArtistLinks(
        { ...playerState, artistText: nowTrackArtist },
        { cls: "td-detail-link" }
      )
    : "";
  const nowArtHtml = hasNowPlaying
    ? nowTrackImage
      ? `<img class="td-inspector-now-art" src="${esc(nowTrackImage)}" alt="${esc(playerState?.albumName || nowTrackTitle)}" data-inspector-toggle-expand title="${expanded ? "Return to Sidebar" : "Expand to Full Screen"}" />`
      : `<div class="td-inspector-now-art-placeholder" data-inspector-toggle-expand title="${expanded ? "Return to Sidebar" : "Expand to Full Screen"}">${icons.music(34)}</div>`
    : "";
  const isTrackLoved = Boolean(
    playerLoved || (playingUri && lovedTrackSet && typeof lovedTrackSet.has === "function" && lovedTrackSet.has(playingUri))
  );
  const nowPlayingInnerHtml = hasNowPlaying
    ? `<div class="td-inspector-now-art-wrap">${nowArtHtml}</div>
       <div class="td-inspector-now-caption">
         <div class="td-inspector-now-title" title="${esc(nowTrackTitle)}">${esc(nowTrackTitle)}</div>
         ${nowTrackArtistHtml ? `<div class="td-inspector-now-artist" title="${esc(nowTrackArtist)}">${nowTrackArtistHtml}</div>` : ""}
       </div>`
    : "";

  const repeatIcon = playerState?.repeat === 2 ? icons.repeatOne(15) : icons.repeat(15);
  const repeatVal = playerState?.repeat || 0;
  const repeatActive = repeatVal > 0;
  const repeatLabel = repeatVal === 2 ? "Repeat: One" : repeatVal === 1 ? "Repeat: All" : "Repeat: Off";
  const vol = Math.round((playerState?.volume ?? 1) * 100);
  const seekMax = playerState?.duration || 1000;
  const seekVal = Math.round(playerState?.position || 0);
  const isSpoken = Boolean(playerState?.isSpoken);
  const speedLabel = formatPlaybackSpeed(playerState?.speed ?? 1);
  const volumeControlHtml = `<div class="td-player-volume">
      <button class="td-icon-btn td-volume-mute-btn" type="button" data-action="toggle-mute" title="${vol === 0 ? "Unmute (M)" : "Mute (M)"}" aria-label="${vol === 0 ? "Unmute" : "Mute"}">${vol === 0 ? icons.volumeMute(15) : icons.volume(15)}</button>
      <input
        class="td-range"
        type="range"
        min="0"
        max="100"
        value="${vol}"
        style="--td-range-pct:${vol}%"
        data-action="player-volume"
        aria-label="Volume"
      />
    </div>`;
  const expandedControlsHtml = `
    <div class="td-player-scrubber">
      ${renderCurvedSlider({ min: 0, max: seekMax, value: seekVal, action: "player-seek", ariaLabel: "Seek position", edgeToEdge: true })}
      <div class="td-player-times">
        <span data-player-elapsed>${formatDuration(playerState?.position || 0)}</span>
        <span data-player-duration>${formatDuration(playerState?.duration || 0)}</span>
      </div>
    </div>
    <div class="td-player-transport">
      ${
        isSpoken
          ? `<button class="td-icon-btn td-speed-btn" type="button" data-action="cycle-speed" title="Playback speed (${speedLabel})" aria-label="Playback speed ${speedLabel}">${speedLabel}</button>
             <button class="td-icon-btn td-transport-btn" type="button" data-action="skip-back-15" title="Back 15 seconds" aria-label="Back 15 seconds">${icons.skipBack15(18)}</button>
             <button class="td-play-circle" type="button" data-action="toggle-play" title="${playerState?.isPaused ? "Play" : "Pause"}" aria-label="${playerState?.isPaused ? "Play" : "Pause"}">${playerState?.isPaused ? icons.play(18) : icons.pause(18)}</button>
             <button class="td-icon-btn td-transport-btn" type="button" data-action="skip-forward-15" title="Forward 15 seconds" aria-label="Forward 15 seconds">${icons.skipForward15(18)}</button>
             <button class="td-icon-btn td-transport-btn" type="button" data-action="next" title="Next episode" aria-label="Next episode">${icons.next(18)}</button>`
          : `<button class="td-icon-btn td-heart-btn${isTrackLoved ? " is-loved" : ""}" type="button" data-action="toggle-player-love" aria-pressed="${isTrackLoved}" title="${isTrackLoved ? "Remove from Loved (L)" : "Save to Loved (L)"}" aria-label="${isTrackLoved ? "Remove from Loved" : "Save to Loved"}"${!playingUri || playerLovedBusy ? " disabled" : ""}>${isTrackLoved ? icons.heartFilled(15) : icons.heart(15)}</button>
             <button class="td-icon-btn${playerState?.isShuffled ? " is-active" : ""}" type="button" data-action="toggle-shuffle" aria-pressed="${Boolean(playerState?.isShuffled)}" title="Shuffle (S)" aria-label="Shuffle">${icons.shuffle(15)}</button>
             <button class="td-icon-btn td-transport-btn" type="button" data-action="prev" title="Previous (Cmd+Left)" aria-label="Previous">${icons.prev(20)}</button>
             <button class="td-play-circle" type="button" data-action="toggle-play" title="${playerState?.isPaused ? "Play" : "Pause"}" aria-label="${playerState?.isPaused ? "Play" : "Pause"}">${playerState?.isPaused ? icons.play(18) : icons.pause(18)}</button>
             <button class="td-icon-btn td-transport-btn" type="button" data-action="next" title="Next (Cmd+Right)" aria-label="Next">${icons.next(20)}</button>
             <button class="td-icon-btn${repeatActive ? " is-active" : ""}" type="button" data-action="cycle-repeat" aria-pressed="${repeatActive}" title="${repeatLabel} (Shift+R)" aria-label="${repeatLabel}">${repeatIcon}</button>
             <button class="td-icon-btn td-player-radio-btn" type="button" data-radio-seed="${esc(playingUri)}" title="Start Song Radio (R)" aria-label="Start radio from ${esc(nowTrackTitle || "this song")}"${!playingUri ? " disabled" : ""}>${icons.radio(15)}</button>`
      }
    </div>
    ${volumeControlHtml}
  `;

  let bodyHtml = "";
  if (loading && !data) {
    bodyHtml = `<div class="td-state-msg">Loading details...</div>`;
  } else if (error && !data) {
    bodyHtml = `<div class="td-state-msg is-error">${esc(error)}</div>`;
  } else if (data && isArtist) {
    const topTracks = (data.topTracks || []).slice(0, 10);
    const releases = (data.albums || []).slice(0, 10);

    const topSection = topTracks.length
      ? `<div class="td-inspector-section">
          <div class="td-section-header">
            <h3 class="td-section-title">Popular Songs</h3>
            <span class="td-section-count">${topTracks.length}</span>
          </div>
          <div class="td-inspector-tracks">
            ${topTracks
              .map((t) => {
                const ctxAttrs = contextMenuAttrs({
                  uri: t.uri,
                  kind: "track",
                  title: t.title,
                  subtitle: title,
                  image: t.image || image,
                  artistUri: uri,
                  albumUri: t.albumUri,
                });
                return `<div class="td-inspector-track has-thumb${t.uri === playingUri ? " is-playing" : ""}" data-play-inspector-artist-track="${esc(t.uri)}" ${ctxAttrs}>
                  <span class="td-inspector-track-num">${t.index}</span>
                  ${renderThumb(t.image || image, { alt: t.albumName || t.title, cls: "td-track-thumb", iconSize: 13 })}
                  <div class="td-row-primary">
                    <div class="td-track-title">${esc(t.title)}</div>
                    ${
                      t.albumName
                        ? `<div class="td-track-sub">${
                            t.albumUri
                              ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(t.albumUri)}" data-preview-title="${esc(t.albumName)}" data-preview-sub="${esc(title)}" data-preview-image="${esc(t.image || image)}" data-preview-kind="album">${esc(t.albumName)}</button>`
                              : esc(t.albumName)
                          }</div>`
                        : ""
                    }
                  </div>
                  <div class="td-inspector-track-end">
                    <span class="td-track-dur">${formatDuration(t.duration)}</span>
                    <button class="td-icon-btn td-track-kebab-btn" type="button" data-open-track-menu title="More options" aria-label="More options for ${esc(t.title)}">${icons.kebab(14)}</button>
                  </div>
                </div>`;
              })
              .join("")}
          </div>
        </div>`
      : "";

    const releasesSection = releases.length
      ? `<div class="td-inspector-section">
          <div class="td-section-header">
            <h3 class="td-section-title">Recent Releases</h3>
            <span class="td-section-count">${data.albums.length}</span>
          </div>
          <div class="td-list">
            ${releases
              .map((alb) =>
                renderMediaRow({
                  uri: alb.uri,
                  title: alb.title,
                  subtitle: [alb.year, alb.type || "album"].filter(Boolean).join(" · "),
                  image: alb.image,
                  kind: alb.type || "album",
                  compact: true,
                  artistUri: uri,
                })
              )
              .join("")}
          </div>
        </div>`
      : "";

    bodyHtml =
      topSection || releasesSection
        ? `${topSection}${releasesSection}`
        : renderEmptyState({
            icon: icons.music(20),
            title: "No tracks or releases available",
          });
  } else if (data) {
    const rawTracks = data.tracks || [];
    const useShuffleOrder = Boolean(
      hasNowPlaying &&
        playerState?.isShuffled &&
        Array.isArray(shuffledNextUris) &&
        shuffledNextUris.length > 0 &&
        rawTracks.length > 1
    );
    let allTracks = rawTracks;
    if (useShuffleOrder) {
      const buckets = new Map();
      for (const t of rawTracks) {
        const list = buckets.get(t.uri);
        if (list) list.push(t);
        else buckets.set(t.uri, [t]);
      }
      const takeTrack = (trackUri) => {
        const list = buckets.get(trackUri);
        if (!list || !list.length) return null;
        return list.shift();
      };
      const ordered = [];
      if (playingUri) {
        const cur = takeTrack(playingUri);
        if (cur) ordered.push(cur);
      }
      for (const nextUri of shuffledNextUris) {
        const nextTrack = takeTrack(nextUri);
        if (nextTrack) ordered.push(nextTrack);
      }
      for (const t of rawTracks) {
        const list = buckets.get(t.uri);
        if (list && list.length && list[0] === t) {
          ordered.push(list.shift());
        }
      }
      allTracks = ordered;
    }
    const previewTracks = showAllTracks ? allTracks : allTracks.slice(0, 250);
    const moreCount = allTracks.length - previewTracks.length;
    const showTrackThumbs = data.kind !== "album";

    bodyHtml = previewTracks.length
      ? `<div class="td-inspector-section">
          <div class="td-section-header">
            <h3 class="td-section-title">Tracks</h3>
            <span class="td-section-count">${allTracks.length}</span>
            ${useShuffleOrder ? `<span class="td-section-hint">Shuffled</span>` : ""}
          </div>
          <div class="td-inspector-tracks">
            ${previewTracks
              .map((t, idx) => {
                const ctxAttrs = contextMenuAttrs({
                  uri: t.uri,
                  kind: "track",
                  title: t.title,
                  subtitle: t.artist,
                  image: t.image || image,
                  artistUri: t.artistUri || data.artistUri,
                  albumUri: t.albumUri || (data.kind === "album" ? data.uri : ""),
                  playlistUri: isOwnedPlaylist && data.kind === "playlist" ? data.uri : "",
                  trackUid: t.uid || "",
                });
                const trackNum = !useShuffleOrder && data.kind === "album" ? t.index || idx + 1 : idx + 1;
                return `<div class="td-inspector-track${showTrackThumbs ? " has-thumb" : ""}${t.uri === playingUri ? " is-playing" : ""}" data-play-context-track="${esc(t.uri)}" data-context-uri="${esc(data.uri)}" ${ctxAttrs}>
                  <span class="td-inspector-track-num">${trackNum}</span>
                  ${showTrackThumbs ? renderThumb(t.image, { alt: t.albumName || t.title, cls: "td-track-thumb", iconSize: 13 }) : ""}
                  <div class="td-row-primary">
                    <div class="td-track-title">${esc(t.title)}</div>
                    ${data.kind !== "album" && t.artist ? `<div class="td-track-sub">${renderArtistLinks(t)}</div>` : ""}
                  </div>
                  <div class="td-inspector-track-end">
                    <span class="td-track-dur">${formatDuration(t.duration)}</span>
                    <button class="td-icon-btn td-track-kebab-btn" type="button" data-open-track-menu title="More options" aria-label="More options for ${esc(t.title)}">${icons.kebab(14)}</button>
                  </div>
                </div>`;
              })
              .join("")}
          </div>
          ${
            moreCount > 0
              ? `<div class="td-inspector-more">
                  <button class="td-subtle-btn" type="button" data-inspector-show-all>Show all ${allTracks.length} tracks</button>
                </div>`
              : ""
          }
        </div>`
      : isEmptyPlaylist
        ? renderEmptyState({
            icon: icons.music(20),
            title: "This playlist is empty",
            subtitle: "Find songs in Home or your library, then click + or right-click to add them here.",
          })
        : renderEmptyState({
            icon: icons.music(20),
            title: "No playable tracks loaded yet",
            subtitle: "Press Play or open the full view to load tracks.",
          });
  }

  const fullbleedBgHtml =
    hasNowPlaying && nowTrackImage
      ? `<img class="td-inspector-fullbleed-img" src="${esc(nowTrackImage)}" alt="" />`
      : "";

  return {
    uri,
    kind,
    isArtist,
    image,
    expanded: Boolean(expanded),
    isPipOpen: Boolean(isPipOpen),
    hasNowPlaying,
    canSwitchToNowPlaying,
    nowTrackUri: hasNowPlaying ? playingUri : "",
    nowTrackImage,
    headContextHtml,
    headContextKey,
    artHtml,
    infoHtml,
    actionsHtml,
    nowPlayingInnerHtml,
    fullbleedBgHtml,
    expandedControlsHtml,
    footerVolumeHtml: volumeControlHtml,
    bodyHtml,
  };
}

export function renderInspector(params) {
  const parts = buildInspectorParts(params);
  if (!parts) return "";
  const widthNow = Math.round(Number(params.inspectorWidth) || 360);
  const artSizeNow = Math.round(
    params.inspectorArtSize !== undefined ? Number(params.inspectorArtSize) : 148
  );
  const expandLabel = parts.expanded ? "Return to Sidebar" : "Expand to Full Screen";
  return `
    <div
      class="td-inspector-resizer"
      data-inspector-resizer
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin="280"
      aria-valuemax="720"
      aria-valuenow="${widthNow}"
      tabindex="0"
      title="Drag to resize sidebar (double-click to reset)"
    ></div>
    <div class="td-inspector-head">
      <div class="td-inspector-head-context" data-head-key="${esc(parts.headContextKey)}">${parts.headContextHtml}</div>
      <div class="td-inspector-head-actions">
        ${
          parts.canSwitchToNowPlaying
            ? `<button class="td-subtle-btn td-inspector-now-btn" type="button" data-inspector-to-playing title="Switch to Now Playing" aria-label="Switch to Now Playing">${icons.music(13)}<span>Now Playing</span></button>`
            : ""
        }
        <div class="td-inspector-actions">${parts.actionsHtml}</div>
        <button class="td-icon-btn" type="button" data-inspector-toggle-expand title="${expandLabel}" aria-label="${expandLabel}" aria-pressed="${parts.expanded}">${parts.expanded ? icons.sidebar(15) : icons.expand(15)}</button>
        <button class="td-icon-btn" type="button" data-inspector-close title="Close Sidebar (Esc)" aria-label="Close Sidebar">${icons.close(15)}</button>
      </div>
    </div>
    <div class="td-inspector-body">
      <div class="td-inspector-top${parts.hasNowPlaying ? " has-now-playing" : ""}">
        <div class="td-inspector-fullbleed-bg" data-fullbleed-src="${esc(parts.nowTrackImage)}" aria-hidden="true">${parts.fullbleedBgHtml}</div>
        <div class="td-inspector-stage-inner">
          <div class="td-inspector-context-bar">
            <div class="td-inspector-hero">
              <div class="td-inspector-art-box${parts.isArtist ? " is-round" : ""}" data-art-src="${esc(parts.image)}">${parts.artHtml}</div>
              <div class="td-inspector-info">${parts.infoHtml}</div>
            </div>
          </div>
          <div class="td-inspector-now-playing" aria-hidden="${!parts.hasNowPlaying}">
            <div class="td-inspector-now-playing-inner" data-now-track-uri="${esc(parts.nowTrackUri)}" data-now-art-src="${esc(parts.nowTrackImage)}">${parts.nowPlayingInnerHtml}</div>
          </div>
          <div class="td-inspector-expanded-controls" aria-hidden="${!parts.hasNowPlaying}">
            ${parts.expandedControlsHtml}
          </div>
        </div>
      </div>
      <div
        class="td-inspector-v-resizer"
        data-inspector-v-resizer
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize tracklist height"
        aria-valuemin="0"
        aria-valuemax="240"
        aria-valuenow="${artSizeNow}"
        tabindex="0"
        title="Drag to resize tracklist (double-click to reset)"
      ></div>
      <div class="td-inspector-scroll">
        ${parts.bodyHtml}
      </div>
      <div class="td-inspector-footer${parts.hasNowPlaying ? " has-now-playing" : ""}" aria-hidden="${!parts.hasNowPlaying}">
        ${parts.footerVolumeHtml}
      </div>
    </div>
  `;
}

// ---------- Mini-Player & Player Mode Dialog ----------

export function renderMiniPlayer(st, { isLoved = false, lovedBusy = false, isPipOpen = false } = {}) {
  const pipBtn = `<button class="td-icon-btn${isPipOpen ? " is-active" : ""}" type="button" data-action="toggle-pip" aria-pressed="${isPipOpen}" title="${isPipOpen ? "Close Floating Miniplayer" : "Pop Out Miniplayer"}" aria-label="${isPipOpen ? "Close Floating Miniplayer" : "Pop Out Miniplayer"}">${icons.pip(15)}</button>`;
  const vol = Math.round((st?.volume ?? 1) * 100);
  const volumeHtml = `<div class="td-mini-volume">
      <button class="td-icon-btn td-volume-mute-btn" type="button" data-action="toggle-mute" title="${vol === 0 ? "Unmute (M)" : "Mute (M)"}" aria-label="${vol === 0 ? "Unmute" : "Mute"}">${vol === 0 ? icons.volumeMute(15) : icons.volume(15)}</button>
      <input
        class="td-range"
        type="range"
        min="0"
        max="100"
        value="${vol}"
        style="--td-range-pct:${vol}%"
        data-action="player-volume"
        aria-label="Volume"
      />
    </div>`;

  if (!st || !st.name) {
    return `<div class="td-mini-now">
        <div class="td-thumb-placeholder">${icons.music(16)}</div>
        <div class="td-mini-text">
          <div class="td-mini-title" style="color:var(--td-text-muted)">Nothing playing</div>
        </div>
      </div>
      <div class="td-mini-controls">
        <button class="td-icon-btn td-transport-btn" type="button" data-action="prev" title="Previous (Cmd+Left)" aria-label="Previous">${icons.prev(20)}</button>
        <button class="td-play-circle" type="button" data-action="toggle-play" title="Play" aria-label="Play">${icons.play(18)}</button>
        <button class="td-icon-btn td-transport-btn" type="button" data-action="next" title="Next (Cmd+Right)" aria-label="Next">${icons.next(20)}</button>
      </div>
      <div class="td-mini-right">
        ${volumeHtml}
        ${pipBtn}
      </div>`;
  }

  const pct = st.duration > 0 ? Math.min(100, (st.position / st.duration) * 100) : 0;

  const artistDisplayText = st.artistText || (st.isSpoken ? st.albumName || "" : "");
  const artistHtml = renderArtistLinks(
    { ...st, artistText: artistDisplayText },
    { cls: "td-mini-link" }
  );

  const showAlbumInMini = Boolean(st.albumName && !(st.isSpoken && st.albumName === artistDisplayText));
  const albumHtml = showAlbumInMini
    ? st.albumUri
      ? `<button class="td-mini-link" type="button" data-inspect-uri="${esc(st.albumUri)}" data-preview-title="${esc(st.albumName)}" data-preview-sub="${esc(st.artistText || "")}" data-preview-image="${esc(st.image || "")}" data-preview-kind="${st.albumUri.includes(":show:") ? "podcast" : st.albumUri.includes(":audiobook:") ? "audiobook" : "album"}">${esc(st.albumName)}</button>`
      : esc(st.albumName)
    : "";

  const loved = Boolean(isLoved);
  const miniSeekMax = st.duration || 1000;
  const miniSeekVal = Math.round(st.position || 0);
  const isSpoken = Boolean(st.isSpoken);
  const speedLabel = formatPlaybackSpeed(st.speed ?? 1);

  return `<div class="td-mini-scrubber-rail" title="Seek">
      ${renderCurvedSlider({ min: 0, max: miniSeekMax, value: miniSeekVal, action: "player-seek", ariaLabel: "Seek position" })}
    </div>
    <div class="td-mini-now">
      ${
        st.image
          ? `<img class="td-mini-art" src="${esc(st.image)}" alt="${esc(st.albumName || st.name)}" data-action="open-player" />`
          : `<div class="td-thumb-placeholder" data-action="open-player">${icons.music(16)}</div>`
      }
      <div class="td-mini-text">
        <div class="td-mini-title" data-action="open-player">${esc(st.name)}</div>
        <div class="td-mini-artist">${artistHtml}${albumHtml ? ` · ${albumHtml}` : ""}</div>
      </div>
      ${
        st.uri && !isSpoken
          ? `<button class="td-icon-btn td-mini-heart-btn${loved ? " is-loved" : ""}" type="button" data-action="toggle-player-love" aria-pressed="${loved}" title="${loved ? "Remove from Loved (L)" : "Save to Loved (L)"}" aria-label="${loved ? "Remove from Loved" : "Save to Loved"}"${lovedBusy ? " disabled" : ""}>${loved ? icons.heartFilled(15) : icons.heart(15)}</button>
             <button class="td-icon-btn td-mini-radio-btn" type="button" data-radio-seed="${esc(st.uri)}" title="Start Song Radio (R)" aria-label="Start radio from ${esc(st.name)}">${icons.radio(15)}</button>`
          : ""
      }
    </div>
    <div class="td-mini-controls">
      ${
        isSpoken
          ? `<button class="td-icon-btn td-speed-btn" type="button" data-action="cycle-speed" title="Playback speed (${speedLabel})" aria-label="Playback speed ${speedLabel}">${speedLabel}</button>
             <button class="td-icon-btn td-transport-btn" type="button" data-action="skip-back-15" title="Back 15 seconds" aria-label="Back 15 seconds">${icons.skipBack15(18)}</button>
             <button class="td-play-circle" type="button" data-action="toggle-play" title="${st.isPaused ? "Play" : "Pause"}" aria-label="${st.isPaused ? "Play" : "Pause"}">${st.isPaused ? icons.play(18) : icons.pause(18)}</button>
             <button class="td-icon-btn td-transport-btn" type="button" data-action="skip-forward-15" title="Forward 15 seconds" aria-label="Forward 15 seconds">${icons.skipForward15(18)}</button>
             <button class="td-icon-btn td-transport-btn" type="button" data-action="next" title="Next episode" aria-label="Next episode">${icons.next(18)}</button>`
          : `<button class="td-icon-btn td-transport-btn" type="button" data-action="prev" title="Previous (Cmd+Left)" aria-label="Previous">${icons.prev(20)}</button>
             <button class="td-play-circle" type="button" data-action="toggle-play" title="${st.isPaused ? "Play" : "Pause"}" aria-label="${st.isPaused ? "Play" : "Pause"}">${st.isPaused ? icons.play(18) : icons.pause(18)}</button>
             <button class="td-icon-btn td-transport-btn" type="button" data-action="next" title="Next (Cmd+Right)" aria-label="Next">${icons.next(20)}</button>`
      }
    </div>
    <div class="td-mini-right">
      <span class="td-time-readout">${formatDuration(st.position)} / ${formatDuration(st.duration)}</span>
      ${volumeHtml}
      ${pipBtn}
    </div>`;
}

export function renderEqualizerDialogContent(eq, audioSettings = null) {
  const filters = eq?.filters || [];
  const enabled = Boolean(eq?.enabled);
  const supported = eq?.supported !== false;
  const presets = eq?.presets || [];
  const activeKey = eq?.activePresetKey || "flat";
  const isCustom = activeKey === "custom";
  const activePreset = presets.find((p) => p.key === activeKey);
  const isActiveCustomPreset = Boolean(
    eq?.activePresetIsCustom || activePreset?.isCustom || String(activeKey).startsWith("custom:")
  );

  const formatFreq = (hz) => (hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`);
  const formatDb = (val) => {
    const n = Math.round((Number(val) || 0) * 10) / 10;
    return `${n > 0 ? "+" : ""}${n.toFixed(1)} dB`;
  };

  const presetOptions = [
    ...(isCustom ? [`<option value="custom" selected>Custom</option>`] : []),
    ...presets.map(
      (p) =>
        `<option value="${esc(p.key)}"${!isCustom && p.key === activeKey ? " selected" : ""}>${esc(p.displayName)}</option>`
    ),
  ].join("");

  const customPresetRow = supported
    ? `<div class="td-eq-custom-row">
        <input
          class="td-eq-preset-input"
          type="text"
          data-eq-preset-name
          placeholder="Save current curve as preset..."
          aria-label="Custom preset name"
        />
        <button class="td-subtle-btn" type="button" data-action="eq-save-preset">${icons.plus(13)}<span>Save</span></button>
        ${
          isActiveCustomPreset
            ? `<button class="td-subtle-btn" type="button" data-action="eq-delete-preset" data-preset-key="${esc(activeKey)}" title="Delete custom preset" aria-label="Delete custom preset">${icons.trash(13)}<span>Delete</span></button>`
            : ""
        }
      </div>`
    : "";

  const audioOptsHtml = audioSettings?.supported
    ? `<div class="td-eq-audio-opts">
        <div class="td-eq-opt-row">
          <span class="td-eq-opt-label">Audio Normalization</span>
          <label class="td-switch td-eq-opt-control">
            <input type="checkbox" role="switch" data-action="audio-opt-normalize"${audioSettings.normalizeVolume ? " checked" : ""} />
            <span class="td-switch-label">${audioSettings.normalizeVolume ? "On" : "Off"}</span>
          </label>
        </div>
        <div class="td-eq-opt-row">
          <span class="td-eq-opt-label">Crossfade${audioSettings.crossfadeEnabled ? ` (${Number(audioSettings.crossfadeSeconds) || 0}s)` : ""}</span>
          <div class="td-eq-opt-control">
            ${
              audioSettings.crossfadeEnabled
                ? `<input
                    class="td-range"
                    type="range"
                    min="1"
                    max="12"
                    step="1"
                    value="${Math.max(1, Math.min(12, Math.round(Number(audioSettings.crossfadeSeconds) || 5)))}"
                    data-action="audio-opt-crossfade-sec"
                    aria-label="Crossfade duration in seconds"
                  />`
                : ""
            }
            <label class="td-switch">
              <input type="checkbox" role="switch" data-action="audio-opt-crossfade"${audioSettings.crossfadeEnabled ? " checked" : ""} />
              <span class="td-switch-label">${audioSettings.crossfadeEnabled ? "On" : "Off"}</span>
            </label>
          </div>
        </div>
      </div>`
    : "";

  return `
    <div class="td-eq-head">
      <div class="td-eq-head-left">
        <span class="td-eq-title">Equalizer</span>
        <label class="td-switch">
          <input type="checkbox" role="switch" data-action="eq-toggle"${enabled ? " checked" : ""}${supported ? "" : " disabled"} />
          <span class="td-switch-label">${enabled ? "On" : "Off"}</span>
        </label>
      </div>
      <div class="td-eq-head-right">
        <select class="td-eq-select" data-action="eq-preset" aria-label="Equalizer preset"${supported ? "" : " disabled"}>
          ${presetOptions}
        </select>
        <button class="td-subtle-btn" type="button" data-action="eq-reset"${supported ? "" : " disabled"}>Reset</button>
        <button class="td-icon-btn" type="button" data-action="close-eq" aria-label="Close equalizer">${icons.close(16)}</button>
      </div>
    </div>
    ${
      !supported
        ? `<div class="td-state-msg">Spotify's native equalizer is unavailable for the current playback device.</div>`
        : ""
    }
    <div class="td-eq-graph-wrap">
      <canvas class="td-eq-canvas" id="td-eq-canvas" aria-label="Equalizer frequency curve"></canvas>
      <span class="td-eq-axis-top">+12 dB</span>
      <span class="td-eq-axis-mid">0 dB</span>
      <span class="td-eq-axis-bot">-12 dB</span>
    </div>
    <div class="td-eq-bands">
      ${filters
        .map(
          (f) => `<div class="td-eq-band">
            <span class="td-eq-db" data-eq-db="${esc(f.key)}">${formatDb(f.gain)}</span>
            <input
              class="td-eq-slider"
              type="range"
              min="-12"
              max="12"
              step="0.5"
              value="${Number(f.gain) || 0}"
              data-action="eq-band"
              data-eq-key="${esc(f.key)}"
              aria-label="${formatFreq(f.frequency)}"
              ${supported ? "" : "disabled"}
            />
            <span class="td-eq-freq">${formatFreq(f.frequency)}</span>
          </div>`
        )
        .join("")}
    </div>
    ${customPresetRow}
    ${audioOptsHtml}
  `;
}

export function renderPlayerDialogContent(st, playerUI = {}) {
  const artUrl = st?.image || st?.contextImage || "";
  const contextLabel = st?.contextName || st?.albumName || "";
  const repeatIcon = st?.repeat === 2 ? icons.repeatOne(16) : icons.repeat(16);
  const repeatActive = (st?.repeat || 0) > 0;
  const vol = Math.round((st?.volume ?? 1) * 100);
  const playingUri = st?.uri || "";
  const pipSeekMax = st?.duration || 1000;
  const pipSeekVal = Math.round(st?.position || 0);
  const pipSeekPct = pipSeekMax > 0 ? Math.min(100, Math.max(0, (pipSeekVal / pipSeekMax) * 100)).toFixed(2) : "0";

  const isLoved = Boolean(playerUI.isLoved);
  const lovedBusy = Boolean(playerUI.lovedBusy);
  const sidebarOpen = playerUI.sidebarOpen !== false;
  const tracklistLoading = Boolean(playerUI.tracklistLoading);
  const tracklistTitle = playerUI.tracklistTitle || contextLabel || "Tracklist";
  const tracklistTracks = Array.isArray(playerUI.tracklistTracks) ? playerUI.tracklistTracks : [];
  const tracklistContextUri = playerUI.tracklistContextUri || st?.contextUri || st?.albumUri || "";
  const tracklistKind = playerUI.tracklistKind || "queue";

  const ctxUri = playerUI.contextUri || tracklistContextUri || "";
  const ctxKind = playerUI.contextKind || tracklistKind || "";
  const ctxTitle = playerUI.contextTitle || tracklistTitle || "";
  const ctxSubtitle = playerUI.contextSubtitle || "";
  const ctxImage = playerUI.contextImage || st?.contextImage || (ctxKind === "album" ? st?.image : "") || "";
  const isCtxArtist = ctxKind === "artist";
  const isCtxPlaying = isContextPlaying(st, ctxUri);
  const ctxPlayLabel = isCtxPlaying ? "Pause" : "Play";

  const contextBarHtml =
    ctxTitle && ctxTitle !== "Tracklist"
      ? `<div class="td-player-context-bar">
          <div class="td-player-context-info-wrap">
            ${
              ctxImage
                ? `<img class="td-player-context-thumb${isCtxArtist ? " is-round" : ""}" src="${esc(ctxImage)}" alt="${esc(ctxTitle)}" />`
                : `<div class="td-player-context-thumb-placeholder${isCtxArtist ? " is-round" : ""}">${icons.music(16)}</div>`
            }
            <div class="td-player-context-text">
              <div class="td-player-context-title" title="${esc(ctxTitle)}">${esc(ctxTitle)}</div>
              ${ctxSubtitle ? `<div class="td-player-context-sub" title="${esc(ctxSubtitle)}">${esc(ctxSubtitle)}</div>` : ""}
            </div>
          </div>
          ${
            ctxUri
              ? `<div class="td-player-context-actions">
                  <button class="td-primary-btn td-icon-only" type="button" ${isCtxPlaying ? 'data-action="toggle-play"' : `data-play-uri="${esc(ctxUri)}"`} title="${ctxPlayLabel}" aria-label="${ctxPlayLabel}">${isCtxPlaying ? icons.pause(14) : icons.play(14)}</button>
                  <button class="td-subtle-btn td-icon-only" type="button" data-shuffle-uri="${esc(ctxUri)}" title="Shuffle" aria-label="Shuffle">${icons.shuffle(14)}</button>
                  ${renderSaveButton(ctxUri, ctxKind, Boolean(playerUI.isSaved), { iconOnly: true })}
                  ${renderPinButton({ uri: ctxUri, title: ctxTitle, subtitle: ctxSubtitle, image: ctxImage, kind: ctxKind, isPinned: Boolean(playerUI.isPinned), iconOnly: true })}
                  ${
                    isCtxArtist || ctxKind === "album"
                      ? `<button class="td-subtle-btn td-icon-only" type="button" data-radio-seed="${esc(ctxUri)}" title="Start Radio" aria-label="Start Radio">${icons.radio(14)}</button>`
                      : ""
                  }
                </div>`
              : ""
          }
        </div>`
      : "";

  let sidebarBodyHtml = "";
  if (tracklistLoading && !tracklistTracks.length) {
    sidebarBodyHtml = `<div class="td-state-msg">Loading tracklist...</div>`;
  } else if (!tracklistTracks.length) {
    sidebarBodyHtml = `<div class="td-state-msg">Start playing an album, playlist, or radio to see the tracklist here.</div>`;
  } else {
    sidebarBodyHtml = `<div class="td-player-sidebar-list">${tracklistTracks
      .map((t, idx) => {
        const active = Boolean(playingUri && t.uri === playingUri);
        const thumbUrl = t.image || (active ? artUrl : "");
        return `<div
          class="td-player-sidebar-track${active ? " is-playing" : ""}"
          data-player-sidebar-track="${esc(t.uri)}"
          data-player-sidebar-context="${esc(tracklistContextUri)}"
          data-player-sidebar-kind="${esc(tracklistKind)}"
        >
          <span class="td-player-sidebar-num">${t.index || idx + 1}</span>
          ${renderThumb(thumbUrl, { alt: t.albumName || t.title, cls: "td-player-sidebar-thumb", iconSize: 13 })}
          <div class="td-row-primary">
            <div class="td-track-title">${esc(t.title)}</div>
            ${t.artist ? `<div class="td-track-sub">${renderArtistLinks(t, { cls: "td-player-meta-link", navAttr: "data-player-navigate-uri" })}</div>` : ""}
          </div>
          ${renderTrackRadioButton(t.uri, t.title, 13)}
          <span class="td-track-dur">${formatDuration(t.duration)}</span>
        </div>`;
      })
      .join("")}</div>`;
  }

  return `
    ${artUrl ? `<div class="td-player-ambient" style="background-image:url('${esc(artUrl)}')" aria-hidden="true"></div>` : ""}
    <div class="td-player-topbar">
      <div class="td-player-topbar-left">
        <button
          class="td-icon-btn${sidebarOpen ? " is-active" : ""}"
          type="button"
          data-action="toggle-player-sidebar"
          aria-pressed="${sidebarOpen}"
          aria-label="${sidebarOpen ? "Hide tracklist" : "Show tracklist"}"
          title="${sidebarOpen ? "Hide tracklist sidebar" : "Show tracklist sidebar"}"
        >${icons.sidebar(15)}</button>
        <div class="td-player-topbar-label">${contextLabel ? `Playing from ${esc(contextLabel)}` : "Player Mode"}</div>
      </div>
      <div class="td-player-topbar-actions">
        <button class="td-icon-btn${playerUI.isPipOpen ? " is-active" : ""}" type="button" data-action="toggle-pip" aria-pressed="${Boolean(playerUI.isPipOpen)}" title="${playerUI.isPipOpen ? "Close Floating Miniplayer" : "Pop Out Miniplayer"}" aria-label="${playerUI.isPipOpen ? "Close Floating Miniplayer" : "Pop Out Miniplayer"}">${icons.pip(15)}</button>
        <button class="td-icon-btn" type="button" data-action="open-eq" title="Equalizer" aria-label="Equalizer">${icons.sliders(15)}</button>
        <button class="td-subtle-btn" type="button" data-action="close-player" title="Hide Player" aria-label="Hide Player">${icons.minimize(14)}<span>Hide Player</span></button>
      </div>
    </div>
    <div class="td-player-layout${sidebarOpen ? " has-sidebar" : ""}">
      <aside class="td-player-sidebar" aria-label="Playing tracklist"${sidebarOpen ? "" : " hidden"}>
        <div class="td-player-sidebar-head">
          <div class="td-player-sidebar-title">${esc(tracklistTitle)}</div>
          <span class="td-section-count">${tracklistTracks.length}</span>
        </div>
        <div class="td-player-sidebar-scroll">${sidebarBodyHtml}</div>
      </aside>
      <div class="td-player-stage">
        <div class="td-player-body">
          ${contextBarHtml}
          ${
            artUrl
              ? `<img class="td-player-art" src="${esc(artUrl)}" alt="${esc(st?.albumName || st?.name || "")}" />`
              : `<div class="td-player-art-placeholder">${icons.music(42)}</div>`
          }
          <div class="td-player-meta">
            <div class="td-player-title-row">
              <h2 class="td-player-track">${esc(st?.name || "Nothing playing")}</h2>
              ${
                playingUri
                  ? `<button
                      class="td-icon-btn td-heart-btn${isLoved ? " is-loved" : ""}"
                      type="button"
                      data-action="toggle-player-love"
                      aria-pressed="${isLoved}"
                      aria-label="${isLoved ? "Remove from Loved" : "Add to Loved"}"
                      title="${isLoved ? "Remove from Loved (L)" : "Save to Loved (L)"}"
                      ${lovedBusy ? "disabled" : ""}
                    >${isLoved ? icons.heartFilled(18) : icons.heart(18)}</button>
                    <button
                      class="td-icon-btn td-player-radio-btn"
                      type="button"
                      data-radio-seed="${esc(playingUri)}"
                      aria-label="Start radio from ${esc(st?.name || "this song")}"
                      title="Start Song Radio (R)"
                    >${icons.radio(17)}</button>`
                  : ""
              }
            </div>
            <div class="td-player-artist">${renderArtistLinks(
              { ...st, artistText: st?.artistText || (st?.isSpoken ? st?.albumName || "" : "") },
              { cls: "td-player-meta-link", navAttr: "data-player-navigate-uri" }
            )}</div>
            ${
              st?.albumName && !(st?.isSpoken && st.albumName === (st?.artistText || st.albumName))
                ? `<div class="td-player-context">${
                    st?.albumUri
                      ? `<button class="td-player-meta-link" type="button" data-player-navigate-uri="${esc(st.albumUri)}">${esc(st.albumName)}</button>`
                      : esc(st.albumName)
                  }</div>`
                : ""
            }
          </div>
          <div class="td-player-scrubber">
            <input
              class="td-range"
              type="range"
              min="0"
              max="${st?.duration || 1000}"
              value="${Math.round(st?.position || 0)}"
              data-action="player-seek"
              aria-label="Seek position"
            />
            <div class="td-player-times">
              <span data-player-elapsed>${formatDuration(st?.position || 0)}</span>
              <span data-player-duration>${formatDuration(st?.duration || 0)}</span>
            </div>
          </div>
          <div class="td-player-transport">
            ${
              st?.isSpoken
                ? `<button class="td-icon-btn td-speed-btn" type="button" data-action="cycle-speed" title="Playback speed (${formatPlaybackSpeed(st?.speed ?? 1)})" aria-label="Playback speed ${formatPlaybackSpeed(st?.speed ?? 1)}">${formatPlaybackSpeed(st?.speed ?? 1)}</button>
                   <button class="td-icon-btn td-transport-btn" type="button" data-action="skip-back-15" title="Back 15 seconds" aria-label="Back 15 seconds">${icons.skipBack15(22)}</button>
                   <button class="td-play-circle" type="button" data-action="toggle-play" title="${st?.isPaused ? "Play" : "Pause"}" aria-label="${st?.isPaused ? "Play" : "Pause"}">${st?.isPaused ? icons.play(22) : icons.pause(22)}</button>
                   <button class="td-icon-btn td-transport-btn" type="button" data-action="skip-forward-15" title="Forward 15 seconds" aria-label="Forward 15 seconds">${icons.skipForward15(22)}</button>
                   <button class="td-icon-btn td-transport-btn" type="button" data-action="next" title="Next episode" aria-label="Next episode">${icons.next(22)}</button>`
                : `<button class="td-icon-btn${st?.isShuffled ? " is-active" : ""}" type="button" data-action="toggle-shuffle" title="Shuffle (S)" aria-label="Shuffle">${icons.shuffle(18)}</button>
                   <button class="td-icon-btn td-transport-btn" type="button" data-action="prev" title="Previous (Cmd+Left)" aria-label="Previous">${icons.prev(24)}</button>
                   <button class="td-play-circle" type="button" data-action="toggle-play" title="${st?.isPaused ? "Play" : "Pause"}" aria-label="${st?.isPaused ? "Play" : "Pause"}">${st?.isPaused ? icons.play(22) : icons.pause(22)}</button>
                   <button class="td-icon-btn td-transport-btn" type="button" data-action="next" title="Next (Cmd+Right)" aria-label="Next">${icons.next(24)}</button>
                   <button class="td-icon-btn${repeatActive ? " is-active" : ""}" type="button" data-action="cycle-repeat" title="Repeat (Shift+R)" aria-label="Repeat">${repeatIcon}</button>`
            }
          </div>
          <div class="td-player-volume">
            <button class="td-icon-btn td-volume-mute-btn" type="button" data-action="toggle-mute" title="${vol === 0 ? "Unmute (M)" : "Mute (M)"}" aria-label="${vol === 0 ? "Unmute" : "Mute"}">${vol === 0 ? icons.volumeMute(16) : icons.volume(16)}</button>
            <input
              class="td-range"
              type="range"
              min="0"
              max="100"
              value="${vol}"
              style="--td-range-pct:${vol}%"
              data-action="player-volume"
              aria-label="Volume"
            />
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderPipMiniPlayer(st, { isLoved = false, lovedBusy = false, videoMode = false } = {}) {
  const artUrl = st?.image || st?.contextImage || "";
  const repeatIcon = st?.repeat === 2 ? icons.repeatOne(15) : icons.repeat(15);
  const repeatActive = (st?.repeat || 0) > 0;
  const vol = Math.round((st?.volume ?? 1) * 100);
  const playingUri = st?.uri || "";
  const pipSeekMax = st?.duration || 1000;
  const pipSeekVal = Math.round(st?.position || 0);
  const hasVideo = Boolean(st?.hasVideo);
  const isVideoLayout = Boolean(videoMode && hasVideo);

  const loveBtnHtml = playingUri
    ? `<button
        class="td-icon-btn td-heart-btn${isLoved ? " is-loved" : ""}"
        type="button"
        data-action="toggle-player-love"
        aria-pressed="${Boolean(isLoved)}"
        aria-label="${isLoved ? "Remove from Loved" : "Save to Loved"}"
        title="${isLoved ? "Remove from Loved (L)" : "Save to Loved (L)"}"
        ${lovedBusy ? "disabled" : ""}
      >${isLoved ? icons.heartFilled(15) : icons.heart(15)}</button>`
    : "";

  if (isVideoLayout) {
    return `
      <div class="td-pip-video-controls">
        <div class="td-pip-video-meta-row">
          <div class="td-pip-video-meta">
            <h1 class="td-pip-track" title="${esc(st?.name || "Nothing playing")}">${esc(st?.name || "Nothing playing")}</h1>
            ${st?.artistText ? `<div class="td-pip-artist" title="${esc(st.artistText)}">${esc(st.artistText)}</div>` : ""}
          </div>
          <div class="td-pip-video-meta-actions">
            ${loveBtnHtml}
          </div>
        </div>
        <div class="td-pip-scrubber">
          ${renderCurvedSlider({ min: 0, max: pipSeekMax, value: pipSeekVal, action: "player-seek", ariaLabel: "Seek position" })}
          <div class="td-player-times">
            <span data-player-elapsed>${formatDuration(st?.position || 0)}</span>
            <span data-player-duration>${formatDuration(st?.duration || 0)}</span>
          </div>
        </div>
        <div class="td-pip-video-bottom-row">
          <div class="td-pip-transport">
            ${
              st?.isSpoken
                ? `<button class="td-icon-btn td-speed-btn" type="button" data-action="cycle-speed" title="Playback speed (${formatPlaybackSpeed(st?.speed ?? 1)})" aria-label="Playback speed ${formatPlaybackSpeed(st?.speed ?? 1)}">${formatPlaybackSpeed(st?.speed ?? 1)}</button>
                   <button class="td-icon-btn td-transport-btn" type="button" data-action="skip-back-15" title="Back 15 seconds" aria-label="Back 15 seconds">${icons.skipBack15(17)}</button>
                   <button class="td-play-circle" type="button" data-action="toggle-play" title="${st?.isPaused ? "Play" : "Pause"}" aria-label="${st?.isPaused ? "Play" : "Pause"}">${st?.isPaused ? icons.play(16) : icons.pause(16)}</button>
                   <button class="td-icon-btn td-transport-btn" type="button" data-action="skip-forward-15" title="Forward 15 seconds" aria-label="Forward 15 seconds">${icons.skipForward15(17)}</button>
                   <button class="td-icon-btn td-transport-btn" type="button" data-action="next" title="Next episode" aria-label="Next episode">${icons.next(17)}</button>`
                : `<button class="td-icon-btn td-pip-secondary-btn${st?.isShuffled ? " is-active" : ""}" type="button" data-action="toggle-shuffle" title="Shuffle" aria-label="Shuffle">${icons.shuffle(14)}</button>
                   <button class="td-icon-btn td-transport-btn" type="button" data-action="prev" title="Previous" aria-label="Previous">${icons.prev(18)}</button>
                   <button class="td-play-circle" type="button" data-action="toggle-play" title="${st?.isPaused ? "Play" : "Pause"}" aria-label="${st?.isPaused ? "Play" : "Pause"}">${st?.isPaused ? icons.play(16) : icons.pause(16)}</button>
                   <button class="td-icon-btn td-transport-btn" type="button" data-action="next" title="Next" aria-label="Next">${icons.next(18)}</button>
                   <button class="td-icon-btn td-pip-secondary-btn${repeatActive ? " is-active" : ""}" type="button" data-action="cycle-repeat" title="Repeat" aria-label="Repeat">${repeatIcon}</button>`
            }
          </div>
          <div class="td-pip-volume">
            <button class="td-icon-btn td-volume-mute-btn" type="button" data-action="toggle-mute" title="${vol === 0 ? "Unmute (M)" : "Mute (M)"}" aria-label="${vol === 0 ? "Unmute" : "Mute"}">${vol === 0 ? icons.volumeMute(14) : icons.volume(14)}</button>
            <input
              class="td-range"
              type="range"
              min="0"
              max="100"
              value="${vol}"
              style="--td-range-pct:${vol}%"
              data-action="player-volume"
              aria-label="Volume"
            />
          </div>
        </div>
      </div>
    `;
  }

  return `
    ${artUrl ? `<div class="td-player-ambient" style="background-image:url('${esc(artUrl)}')" aria-hidden="true"></div>` : ""}
    <div class="td-pip-body">
      <div class="td-pip-hero">
        ${
          artUrl
            ? `<img class="td-pip-art" src="${esc(artUrl)}" alt="${esc(st?.albumName || st?.name || "")}" />`
            : `<div class="td-pip-art-placeholder">${icons.music(28)}</div>`
        }
        <div class="td-pip-meta">
          <div class="td-pip-title-row">
            <h1 class="td-pip-track" title="${esc(st?.name || "Nothing playing")}">${esc(st?.name || "Nothing playing")}</h1>
            ${loveBtnHtml}
          </div>
          ${st?.artistText ? `<div class="td-pip-artist" title="${esc(st.artistText)}">${esc(st.artistText)}</div>` : ""}
        </div>
      </div>
      <div class="td-pip-controls-stack">
        <div class="td-pip-scrubber">
          ${renderCurvedSlider({ min: 0, max: pipSeekMax, value: pipSeekVal, action: "player-seek", ariaLabel: "Seek position" })}
          <div class="td-player-times">
            <span data-player-elapsed>${formatDuration(st?.position || 0)}</span>
            <span data-player-duration>${formatDuration(st?.duration || 0)}</span>
          </div>
        </div>
        <div class="td-pip-transport">
          ${
            st?.isSpoken
              ? `<button class="td-icon-btn td-speed-btn" type="button" data-action="cycle-speed" title="Playback speed (${formatPlaybackSpeed(st?.speed ?? 1)})" aria-label="Playback speed ${formatPlaybackSpeed(st?.speed ?? 1)}">${formatPlaybackSpeed(st?.speed ?? 1)}</button>
                 <button class="td-icon-btn td-transport-btn" type="button" data-action="skip-back-15" title="Back 15 seconds" aria-label="Back 15 seconds">${icons.skipBack15(18)}</button>
                 <button class="td-play-circle" type="button" data-action="toggle-play" title="${st?.isPaused ? "Play" : "Pause"}" aria-label="${st?.isPaused ? "Play" : "Pause"}">${st?.isPaused ? icons.play(18) : icons.pause(18)}</button>
                 <button class="td-icon-btn td-transport-btn" type="button" data-action="skip-forward-15" title="Forward 15 seconds" aria-label="Forward 15 seconds">${icons.skipForward15(18)}</button>
                 <button class="td-icon-btn td-transport-btn" type="button" data-action="next" title="Next episode" aria-label="Next episode">${icons.next(18)}</button>`
              : `<button class="td-icon-btn td-pip-secondary-btn${st?.isShuffled ? " is-active" : ""}" type="button" data-action="toggle-shuffle" title="Shuffle" aria-label="Shuffle">${icons.shuffle(15)}</button>
                 <button class="td-icon-btn td-transport-btn" type="button" data-action="prev" title="Previous" aria-label="Previous">${icons.prev(20)}</button>
                 <button class="td-play-circle" type="button" data-action="toggle-play" title="${st?.isPaused ? "Play" : "Pause"}" aria-label="${st?.isPaused ? "Play" : "Pause"}">${st?.isPaused ? icons.play(18) : icons.pause(18)}</button>
                 <button class="td-icon-btn td-transport-btn" type="button" data-action="next" title="Next" aria-label="Next">${icons.next(20)}</button>
                 <button class="td-icon-btn td-pip-secondary-btn${repeatActive ? " is-active" : ""}" type="button" data-action="cycle-repeat" title="Repeat" aria-label="Repeat">${repeatIcon}</button>`
          }
        </div>
        <div class="td-pip-volume">
          <button class="td-icon-btn td-volume-mute-btn" type="button" data-action="toggle-mute" title="${vol === 0 ? "Unmute (M)" : "Mute (M)"}" aria-label="${vol === 0 ? "Unmute" : "Mute"}">${vol === 0 ? icons.volumeMute(14) : icons.volume(14)}</button>
          <input
            class="td-range"
            type="range"
            min="0"
            max="100"
            value="${vol}"
            style="--td-range-pct:${vol}%"
            data-action="player-volume"
            aria-label="Volume"
          />
        </div>
      </div>
    </div>
  `;
}

// ---------- Right-Click Context Menu & Add-to-Playlist Dialog ----------

export function renderContextMenu(menuState) {
  if (!menuState || !menuState.open || !menuState.uri) return "";
  const {
    uri,
    kind = "",
    artistUri = "",
    albumUri = "",
    playlistUri = "",
    isLoved = false,
    isSaved = false,
    isOwned = false,
    isPinned = false,
    x = 0,
    y = 0,
  } = menuState;

  const isTrack = kind === "track" || uri.startsWith("spotify:track:");
  const isArtist = kind === "artist" || uri.startsWith("spotify:artist:");
  const isAlbum = kind === "album" || uri.startsWith("spotify:album:");
  const isPlaylist = kind === "playlist" || uri.startsWith("spotify:playlist:");
  const canPin = !isTrack && Boolean(uri);
  const canRadio = isTrack || isArtist || isAlbum;

  const libraryItem = isTrack
    ? `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="toggle-love">${isLoved ? icons.heartFilled(14) : icons.heart(14)}<span>${isLoved ? "Remove from Loved" : "Save to Loved"}</span></button>`
    : isArtist
      ? `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="toggle-save">${isSaved ? icons.userCheck(14) : icons.userPlus(14)}<span>${isSaved ? "Unfollow Artist" : "Follow Artist"}</span></button>`
      : isPlaylist && isSaved && isOwned
        ? `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="edit-playlist">${icons.edit(14)}<span>Edit Playlist</span></button>
           <button class="td-context-item is-danger" type="button" role="menuitem" data-ctx-action="delete-playlist">${icons.trash(14)}<span>Delete Playlist</span></button>`
        : `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="toggle-save">${isSaved ? icons.bookmarkFilled(14) : icons.bookmark(14)}<span>${isSaved ? "Remove from Library" : "Save to Library"}</span></button>`;

  const navItems = [
    canRadio
      ? `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="start-radio">${icons.radio(14)}<span>Start Radio</span></button>`
      : "",
    artistUri && !isArtist
      ? `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="go-artist" data-target-uri="${esc(artistUri)}">${icons.music(14)}<span>Go to Artist</span></button>`
      : "",
    albumUri && !isAlbum
      ? `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="go-album" data-target-uri="${esc(albumUri)}">${albumUri.includes(":show:") ? icons.podcast(14) : icons.layers(14)}<span>${albumUri.includes(":show:") ? "Go to Podcast" : albumUri.includes(":audiobook:") ? "Go to Audiobook" : "Go to Album"}</span></button>`
      : "",
  ]
    .filter(Boolean)
    .join("");

  return `<div class="td-context-menu" role="menu" style="left:${Math.round(x)}px;top:${Math.round(y)}px">
    <button class="td-context-item" type="button" role="menuitem" data-ctx-action="play">${icons.play(14)}<span>Play</span></button>
    ${
      isTrack
        ? `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="add-to-playlist">${icons.playlistAdd(14)}<span>Add to Playlist</span></button>`
        : ""
    }
    ${
      isTrack && playlistUri
        ? `<button class="td-context-item is-danger" type="button" role="menuitem" data-ctx-action="remove-from-playlist">${icons.trash(14)}<span>Remove from this playlist</span></button>`
        : ""
    }
    ${libraryItem}
    ${
      canPin
        ? `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="toggle-pin">${isPinned ? icons.pinFilled(14) : icons.pin(14)}<span>${isPinned ? "Unpin from Home" : "Pin to Home"}</span></button>`
        : ""
    }
    ${navItems ? `<div class="td-context-sep" role="separator"></div>${navItems}` : ""}
    <div class="td-context-sep" role="separator"></div>
    <button class="td-context-item" type="button" role="menuitem" data-ctx-action="copy-link">${icons.link(14)}<span>Copy Spotify Link</span></button>
  </div>`;
}

export function renderPlaylistPickerDialog(pickerState = {}) {
  const {
    trackUri = null,
    trackTitle = "",
    trackArtist = "",
    playlists = [],
    containedPlaylistUris = null,
    loading = false,
    error = null,
    busy = false,
  } = pickerState;

  const createOnly = !trackUri;
  const sub = createOnly
    ? "Create a playlist in your Library"
    : [trackTitle, trackArtist].filter(Boolean).join(" · ");

  let listHtml = "";
  if (!createOnly) {
    if (loading && !playlists.length) {
      listHtml = `<div class="td-state-msg">Loading your playlists...</div>`;
    } else if (error && !playlists.length) {
      listHtml = `<div class="td-state-msg is-error">${esc(error)}</div>`;
    } else if (!playlists.length) {
      listHtml = `<div class="td-state-msg">No writable playlists found. Create a new one above.</div>`;
    } else {
      listHtml = playlists
        .map((pl) => {
          const thumb = pl.image
            ? `<img class="td-playlist-picker-thumb" src="${esc(pl.image)}" alt="${esc(pl.title)}" loading="lazy" />`
            : `<div class="td-track-thumb-placeholder td-playlist-picker-thumb">${icons.music(14)}</div>`;
          const meta =
            pl.trackCount != null
              ? `${pl.trackCount} ${pl.trackCount === 1 ? "song" : "songs"}${pl.isCollaborative ? " · Collaborative" : ""}`
              : pl.isCollaborative
                ? "Collaborative"
                : "";
          const isInPlaylist =
            containedPlaylistUris instanceof Set
              ? containedPlaylistUris.has(pl.uri)
              : Array.isArray(containedPlaylistUris) && containedPlaylistUris.includes(pl.uri);
          return `<button class="td-playlist-picker-item${isInPlaylist ? " is-in-playlist" : ""}" type="button" data-pick-playlist="${esc(pl.uri)}" title="${isInPlaylist ? "Click to remove from this playlist" : "Click to add to this playlist"}"${busy ? " disabled" : ""}>
            ${thumb}
            <div class="td-row-primary">
              <div class="td-playlist-picker-name">${esc(pl.title)}</div>
              ${meta ? `<div class="td-playlist-picker-meta">${esc(meta)}</div>` : ""}
            </div>
            ${isInPlaylist ? `<span class="td-playlist-picker-badge">IN PLAYLIST</span>` : ""}
          </button>`;
        })
        .join("");
    }
  }

  return `
    <div class="td-playlist-dialog-head">
      <div>
        <div class="td-playlist-dialog-title">${createOnly ? "New Playlist" : "Add to Playlist"}</div>
        ${sub ? `<div class="td-playlist-dialog-sub">${esc(sub)}</div>` : ""}
      </div>
      <button class="td-icon-btn" type="button" data-action="close-playlist-picker" aria-label="Close">${icons.close(16)}</button>
    </div>
    <div class="td-playlist-create-row">
      <input
        class="td-playlist-create-input"
        type="text"
        data-playlist-new-name
        placeholder="New playlist name..."
        aria-label="New playlist name"
        ${busy ? "disabled" : ""}
      />
      <button class="td-primary-btn" type="button" data-action="create-playlist-submit"${busy ? " disabled" : ""}>${icons.plus(14)}<span>Create</span></button>
    </div>
    ${createOnly ? "" : `<div class="td-playlist-picker-list">${listHtml}</div>`}
  `;
}

export function renderEditPlaylistDialog(state = {}) {
  const { name = "", description = "", image = "", previewImage = "", busy = false } = state;
  const imgSrc = previewImage || image;
  return `
    <div class="td-playlist-dialog-head">
      <div>
        <div class="td-playlist-dialog-title">Edit Playlist</div>
        <div class="td-playlist-dialog-sub">Update name, description, or cover image</div>
      </div>
      <button class="td-icon-btn" type="button" data-action="close-edit-playlist" aria-label="Close"${busy ? " disabled" : ""}>${icons.close(16)}</button>
    </div>
    <div class="td-edit-playlist-body">
      <div class="td-edit-cover-col">
        ${
          imgSrc
            ? `<img class="td-edit-cover-preview" src="${esc(imgSrc)}" alt="Playlist cover" />`
            : `<div class="td-thumb-placeholder td-edit-cover-preview">${icons.music(28)}</div>`
        }
        <label class="td-subtle-btn td-edit-cover-btn">
          <span>Choose Cover</span>
          <input type="file" accept="image/jpeg,image/png,image/webp" data-edit-playlist-cover hidden${busy ? " disabled" : ""} />
        </label>
      </div>
      <div class="td-edit-fields-col">
        <label class="td-edit-field">
          <span class="td-edit-label">Name</span>
          <input class="td-playlist-create-input" type="text" data-edit-playlist-name value="${esc(name)}" placeholder="Playlist name"${busy ? " disabled" : ""} />
        </label>
        <label class="td-edit-field">
          <span class="td-edit-label">Description</span>
          <textarea class="td-edit-textarea" rows="3" data-edit-playlist-desc placeholder="Add an optional description..."${busy ? " disabled" : ""}>${esc(description)}</textarea>
        </label>
      </div>
    </div>
    <div class="td-confirm-actions">
      <button class="td-subtle-btn" type="button" data-action="close-edit-playlist"${busy ? " disabled" : ""}>Cancel</button>
      <button class="td-primary-btn" type="button" data-action="save-edit-playlist"${busy ? " disabled" : ""}>${busy ? "Saving..." : "Save Changes"}</button>
    </div>
  `;
}

export function renderDeletePlaylistDialog(state = {}) {
  const { title = "", busy = false } = state;
  const label = title ? `"${title}"` : "this playlist";
  return `
    <div class="td-playlist-dialog-head">
      <div>
        <div class="td-playlist-dialog-title">Delete Playlist</div>
      </div>
      <button class="td-icon-btn" type="button" data-action="close-delete-dialog" aria-label="Close"${busy ? " disabled" : ""}>${icons.close(16)}</button>
    </div>
    <p class="td-confirm-body">Delete ${esc(label)} from your library?</p>
    <div class="td-confirm-actions">
      <button class="td-subtle-btn" type="button" data-action="close-delete-dialog"${busy ? " disabled" : ""}>Cancel</button>
      <button class="td-danger-btn" type="button" data-action="confirm-delete-playlist"${busy ? " disabled" : ""}>${icons.trash(14)}<span>${busy ? "Deleting..." : "Delete"}</span></button>
    </div>
  `;
}
