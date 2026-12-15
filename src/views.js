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

export function buildCurvedSliderGeometry(ratio, width = 260, height = 26) {
  const w = Math.max(72, Math.round(Number(width) || 260));
  const h = height;
  const pad = 6;
  const baseY = 19;
  const peakY = 8;
  const clamped = Math.min(1, Math.max(0, Number(ratio) || 0));
  const cx = pad + (w - pad * 2) * clamped;
  const halfW = Math.min(20, Math.max(12, (w - pad * 2) * 0.14));
  const leftX = Math.max(pad, cx - halfW);
  const rightX = Math.min(w - pad, cx + halfW);

  const lSpan = cx - leftX;
  const rSpan = rightX - cx;

  let d = `M ${pad} ${baseY}`;
  if (leftX > pad + 0.25) {
    d += ` L ${leftX.toFixed(2)} ${baseY}`;
  }
  if (lSpan > 0.25) {
    const c1x = (leftX + lSpan * 0.52).toFixed(2);
    const c2x = (cx - lSpan * 0.48).toFixed(2);
    d += ` C ${c1x} ${baseY}, ${c2x} ${peakY}, ${cx.toFixed(2)} ${peakY}`;
  } else {
    d += ` M ${cx.toFixed(2)} ${peakY}`;
  }
  if (rSpan > 0.25) {
    const c3x = (cx + rSpan * 0.48).toFixed(2);
    const c4x = (rightX - rSpan * 0.52).toFixed(2);
    d += ` C ${c3x} ${peakY}, ${c4x} ${baseY}, ${rightX.toFixed(2)} ${baseY}`;
  }
  if (w - pad > rightX + 0.25) {
    d += ` L ${w - pad} ${baseY}`;
  }
  return { w, h, cx: Number(cx.toFixed(2)), baseY, d };
}

function renderCurvedSlider({ min = 0, max = 100, value = 0, action = "", ariaLabel = "" }) {
  const clipId = `td-cs-${++curvedSliderSeq}`;
  const ratio = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  const g = buildCurvedSliderGeometry(ratio, 260, 26);
  return `<div class="td-curved-slider">
    <svg class="td-curved-svg" viewBox="0 0 ${g.w} ${g.h}" aria-hidden="true">
      <defs>
        <clipPath id="${clipId}">
          <rect class="td-curved-clip-rect" x="0" y="0" width="${g.cx}" height="${g.h}" />
        </clipPath>
      </defs>
      <path class="td-curved-track" d="${g.d}" />
      <path class="td-curved-fill" d="${g.d}" clip-path="url(#${clipId})" />
      <circle class="td-curved-dot" cx="${g.cx}" cy="${g.baseY}" r="4" />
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

export function renderViewToggle(
  viewMode,
  { playerState = null, inspectedUri = null, showSidebarBtn = true } = {}
) {
  const mode = viewMode === "list" ? "list" : "cards";
  const toggleHtml = `<div class="td-view-toggle" role="group" aria-label="View layout">
    <button class="td-toggle-btn" type="button" data-view-mode="cards" aria-pressed="${mode === "cards"}" title="Cards view" aria-label="Cards view">${icons.grid(14)}</button>
    <button class="td-toggle-btn" type="button" data-view-mode="list" aria-pressed="${mode === "list"}" title="List view" aria-label="List view">${icons.list(14)}</button>
  </div>`;
  if (!showSidebarBtn) return toggleHtml;
  const { hasSource, isActive, title } = resolvePlayingSidebarMeta(playerState, inspectedUri);
  const sidebarBtn = `<button class="td-playing-sidebar-btn${isActive ? " is-active" : ""}" type="button" data-action="toggle-playing-sidebar" aria-pressed="${isActive}" title="${esc(title)}" aria-label="${esc(title)}"${hasSource ? "" : " disabled"}>${icons.sidebarRight(15)}</button>`;
  return `${toggleHtml}${sidebarBtn}`;
}

function previewAttrs({ title, subtitle, image, kind }) {
  return `data-preview-title="${esc(title || "")}" data-preview-sub="${esc(subtitle || "")}" data-preview-image="${esc(image || "")}" data-preview-kind="${esc(kind || "")}"`;
}

function contextMenuAttrs({
  uri,
  kind = "",
  title = "",
  subtitle = "",
  image = "",
  artistUri = "",
  albumUri = "",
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

function renderTrackActions(track, { lovedTrackSet = null, size = 14 } = {}) {
  const uri = track?.uri || "";
  if (!uri) return `<span></span>`;
  const isLoved = Boolean(
    lovedTrackSet && typeof lovedTrackSet.has === "function" && lovedTrackSet.has(uri)
  );
  const title = track?.title || "this song";
  const artist = track?.artist || "";
  return `<div class="td-track-actions">
    <button class="td-icon-btn td-track-heart-btn${isLoved ? " is-loved" : ""}" type="button" data-toggle-track-love="${esc(uri)}" aria-pressed="${isLoved}" title="${isLoved ? "Remove from Loved" : "Save to Loved"}" aria-label="${isLoved ? "Remove" : "Save"} ${esc(title)} to Loved">${isLoved ? icons.heartFilled(size) : icons.heart(size)}</button>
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
    <button class="td-icon-btn td-sort-dir-btn" type="button" data-sort-dir="${isDesc ? "desc" : "asc"}" title="${isDesc ? "Descending" : "Ascending"}" aria-label="Toggle sort direction">${isDesc ? icons.sortDesc(14) : icons.sortAsc(14)}</button>
  </div>`;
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
  const inspectAttr = uri ? `data-inspect-uri="${esc(uri)}"` : "";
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

  return `<article class="${cls}" ${inspectAttr} ${previewAttrs({ title, subtitle, image, kind })} ${ctxAttrs}>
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
      <div class="td-card-sub" title="${esc(subtitle)}">${subtitleHtml ?? esc(subtitle)}</div>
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
  const playAction = isPlaying ? `data-action="toggle-play"` : `data-play-uri="${esc(uri)}"`;
  const playLabel = isPlaying ? `Pause ${title}` : `Play ${title}`;
  const playIcon = isPlaying ? icons.pause(15) : icons.play(15);
  const ctxAttrs = contextMenuAttrs({ uri, kind, title, subtitle, image, artistUri, albumUri });

  return `<div class="${cls}" data-inspect-uri="${esc(uri)}" ${previewAttrs({ title, subtitle, image, kind })} ${ctxAttrs}>
    ${renderThumb(image, { round, alt: title })}
    <div class="td-row-primary">
      <div class="td-row-title">${esc(title)}</div>
      <div class="td-row-sub">${subtitleHtml ?? esc(subtitle)}</div>
    </div>
    ${compact ? "" : `<div class="td-row-meta">${esc(meta)}</div>`}
    ${compact ? "" : badge ? `<span class="td-badge">${esc(badge)}</span>` : "<span></span>"}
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
  pinnedItems = [],
  filterQuery,
  viewMode = "cards",
  inspectedUri = null,
  playerState,
}) {
  const q = (filterQuery || "").trim();
  const headerHtml = `<div class="td-page-header">
    <div>
      <h1 class="td-page-title">Home</h1>
      <p class="td-page-subtitle">Recent releases from bands you follow and picks in your genres</p>
    </div>
    <div class="td-page-actions">${renderViewToggle(viewMode, { playerState, inspectedUri })}</div>
  </div>`;

  const playingCtx = playerState?.contextUri || "";
  const playingAlbum = playerState?.albumUri || "";
  const pinnedList = Array.isArray(pinnedItems) ? pinnedItems : [];
  const filteredPinned = q
    ? pinnedList.filter((it) => matchesQuery(q, it.title, it.subtitle, it.kind))
    : pinnedList;

  const pinnedHtml = filteredPinned.length
    ? `<section class="td-section">
        <div class="td-section-header">
          <h2 class="td-section-title">Pinned</h2>
          <span class="td-section-count">${filteredPinned.length}</span>
        </div>
        <div class="td-pinned-grid">${filteredPinned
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
          .join("")}</div>
      </section>`
    : "";

  if (loading && !data) {
    return `<div class="td-container">
      ${headerHtml}
      ${pinnedHtml}
      <div class="td-state-msg">Loading your releases...</div>
    </div>`;
  }

  if (error && !data) {
    return `<div class="td-container">
      ${headerHtml}
      ${pinnedHtml}
      <div class="td-state-msg is-error">${esc(error)}</div>
    </div>`;
  }

  const allFollowed = data?.followedReleases || [];
  const allGenre = data?.genreReleases || [];
  const followed = q
    ? allFollowed.filter((it) => matchesQuery(q, it.title, it.artist, it.type))
    : allFollowed;
  const genre = q
    ? allGenre.filter((it) => matchesQuery(q, it.title, it.subtitle, it.reason, it.kind))
    : allGenre;

  let followedBody;
  if (!followed.length) {
    followedBody = `<div class="td-state-msg">${
      q
        ? `No followed releases matching "${esc(q)}".`
        : "No recent releases found from followed artists yet. Click Refresh if Spotify just finished starting."
    }</div>`;
  } else if (viewMode === "cards") {
    followedBody = `<div class="td-card-grid">${followed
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
    followedBody = `<div class="td-list">${followed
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

  let genreBody;
  if (!genre.length) {
    genreBody = `<div class="td-state-msg">${
      q
        ? `No genre picks matching "${esc(q)}".`
        : "No genre picks loaded yet. Click Refresh once Spotify finishes syncing."
    }</div>`;
  } else if (viewMode === "cards") {
    genreBody = `<div class="td-card-grid">${genre
      .map((item) => {
        const active = Boolean(item.uri && (item.uri === playingCtx || item.uri === playingAlbum));
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        const meta = item.date ? formatReleaseDate(item.date) : item.reason || item.kind || "";
        return renderMediaCard({
          uri: item.uri,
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
    genreBody = `<div class="td-list">${genre
      .map((item) => {
        const active = Boolean(item.uri && (item.uri === playingCtx || item.uri === playingAlbum));
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        return renderMediaRow({
          uri: item.uri,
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

  return `<div class="td-container">
    ${headerHtml}
    ${renderScopeBanner("Home", q)}
    ${pinnedHtml}

    <section class="td-section">
      <div class="td-section-header">
        <h2 class="td-section-title">From Bands You Follow</h2>
        <span class="td-section-count">${followed.length}</span>
      </div>
      ${followedBody}
    </section>

    <section class="td-section">
      <div class="td-section-header">
        <h2 class="td-section-title">In Your Genres &amp; Picks</h2>
        <span class="td-section-count">${genre.length}</span>
      </div>
      ${genreBody}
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
      <div class="td-state-msg">Loading listening history...</div>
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

  let listBody;
  if (!filtered.length) {
    listBody = `<div class="td-state-msg">${
      q
        ? `No recent items matching "${esc(q)}".`
        : `No recent ${filter === "all" ? "items" : filter} found.`
    }</div>`;
  } else if (viewMode === "cards") {
    listBody = `<div class="td-card-grid">${filtered
      .map((item) => {
        const active = Boolean(item.uri && item.uri === playingCtx);
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        return renderMediaCard({
          uri: item.uri,
          title: item.title,
          subtitle: item.subtitle || item.type,
          meta: item.type,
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
        const active = Boolean(item.uri && item.uri === playingCtx);
        const selected = Boolean(inspectedUri && item.uri === inspectedUri);
        return renderMediaRow({
          uri: item.uri,
          title: item.title,
          subtitle: item.subtitle || item.type,
          badge: item.type,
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
    : data?.title || "Liked Songs";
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

  const headerHtml = `<div class="td-page-header">
    <div>
      <h1 class="td-page-title">${esc(pageTitle)}</h1>
      <p class="td-page-subtitle">${esc(pageSubtitle)}</p>
    </div>
    <div class="td-page-actions">
      <button class="td-primary-btn" type="button" ${playBtnAttrs}>${isLovedPlaying ? icons.pause(14) : icons.play(14)}<span>${isLovedPlaying ? "Pause" : "Play"}</span></button>
      <button class="td-subtle-btn${isLovedShuffled ? " is-active" : ""}" type="button" ${shuffleBtnAttrs} aria-pressed="${isLovedShuffled}">${icons.shuffle(14)}<span>Shuffle</span></button>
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
      <div class="td-state-msg">Loading ${esc(pageTitle)}...</div>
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
    body = `<div class="td-state-msg">${
      q
        ? `No tracks matching "${esc(q)}" in ${esc(pageTitle)}.`
        : `No tracks found in ${esc(pageTitle)}.`
    }</div>`;
  } else if (viewMode === "cards") {
    body = `<div class="td-card-grid">${tracks
      .map((t) => {
        const active = Boolean(t.uri && t.uri === playingUri);
        const inspectTarget = t.albumUri || t.artistUri || "";
        const selected = Boolean(inspectedUri && inspectTarget && inspectTarget === inspectedUri);
        const playAttrs = usingCustom
          ? `data-play-context-track="${esc(t.uri)}" data-context-uri="${esc(customPl.uri)}"`
          : `data-play-loved-track="${esc(t.uri)}"`;
        const artistHtml = t.artistUri
          ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(t.artistUri)}" data-preview-title="${esc(t.artist)}" data-preview-kind="artist">${esc(t.artist)}</button>`
          : esc(t.artist);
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
        const artistHtml = t.artistUri
          ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(t.artistUri)}" data-preview-title="${esc(t.artist)}" data-preview-kind="artist">${esc(t.artist)}</button>`
          : esc(t.artist);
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
        ${renderSortBar(sortBy, sortDir)}
      </div>
      ${body}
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
              const artistHtml = t.artistUri
                ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(t.artistUri)}" data-preview-title="${esc(t.artist)}" data-preview-kind="artist">${esc(t.artist)}</button>`
                : esc(t.artist);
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
          return renderMediaCard({
            uri: item.uri,
            title: item.title,
            subtitle: item.subtitle || kindLabel,
            meta: item.kind || kindLabel,
            image: item.image,
            kind: item.kind || kindLabel,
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
        return renderMediaRow({
          uri: item.uri,
          title: item.title,
          subtitle: item.subtitle || kindLabel,
          badge: item.kind || kindLabel,
          image: item.image,
          kind: item.kind || kindLabel,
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
      sectionBody = `<div class="td-state-msg">Loading playlists...</div>`;
    } else if (playlistsError && !playlists.length) {
      sectionBody = `<div class="td-state-msg is-error">${esc(playlistsError)}</div>`;
    } else if (!filtered.length) {
      sectionBody = `<div class="td-state-msg">${
        q ? `No local playlists matching "${esc(q)}".` : "No playlists found yet."
      }</div>`;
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
      sectionBody = `<div class="td-state-msg">Loading radio stations...</div>`;
    } else if (radioError && !radio.length) {
      sectionBody = `<div class="td-state-msg is-error">${esc(radioError)}</div>`;
    } else if (!filtered.length) {
      sectionBody = `<div class="td-state-msg">${
        q ? `No radio stations matching "${esc(q)}".` : "No radio stations found yet."
      }</div>`;
    } else {
      sectionBody = renderCollection(filtered, "radio");
    }
  } else {
    sectionTitle = "Genres";
    const filtered = q ? genres.filter((g) => matchesQuery(q, g.title)) : genres;
    sectionCount = filtered.length;
    if (genresLoading && !genres.length) {
      sectionBody = `<div class="td-state-msg">Loading genres...</div>`;
    } else if (genresError && !genres.length) {
      sectionBody = `<div class="td-state-msg is-error">${esc(genresError)}</div>`;
    } else if (!filtered.length) {
      sectionBody = `<div class="td-state-msg">${
        q ? `No genres matching "${esc(q)}".` : "No genres loaded yet. Click Refresh."
      }</div>`;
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
  filterQuery,
  scopedResults,
  scopedLoading,
  viewMode = "cards",
  inspectedUri = null,
  playerState,
  lovedTrackSet = null,
}) {
  const q = (filterQuery || "").trim();
  const title = page?.title || trail?.[trail.length - 1]?.title || "Genre";
  const playingCtx = playerState?.contextUri || "";
  const playingUri = playerState?.uri || "";

  const crumbs = [
    `<button class="td-crumb-btn" type="button" data-nav="browse-hub">Browse</button>`,
    `<span>/</span>`,
    `<button class="td-crumb-btn" type="button" data-browse-tab-nav="genres">Genres</button>`,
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
          <h2 class="td-section-title">Sub-Genres</h2>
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
  isPinned = false,
  pinnedUris = null,
  sortBy = "added",
  sortDir = "asc",
}) {
  const q = (filterQuery || "").trim();

  if (loading && !detail) {
    return `<div class="td-container"><div class="td-state-msg">Loading...</div></div>`;
  }
  if (error || !detail) {
    return `<div class="td-container"><div class="td-state-msg is-error">${esc(error || "Unable to load view.")}</div></div>`;
  }

  const playingUri = playerState?.uri || "";
  const playingCtx = playerState?.contextUri || "";
  const playingAlbum = playerState?.albumUri || "";
  const isArtist = detail.kind === "artist";
  const pinned = Boolean(
    isPinned || (pinnedUris && typeof pinnedUris.has === "function" && pinnedUris.has(detail.uri))
  );

  const detailTitle = detail.title || (detail.kind === "radio" ? "Radio" : detail.kind === "album" ? "Album" : "Playlist");
  const thumb = detail.image
    ? `<img class="td-detail-thumb${isArtist ? " is-round" : ""}" src="${esc(detail.image)}" alt="${esc(detailTitle)}" />`
    : `<div class="td-thumb-placeholder td-detail-thumb${isArtist ? " is-round" : ""}">${icons.music(28)}</div>`;

  const subtitleHtml =
    detail.artistUri && !isArtist
      ? `<button class="td-detail-link" type="button" data-open-uri="${esc(detail.artistUri)}">${esc(detail.subtitle)}</button>${detail.meta ? ` · ${esc(detail.meta)}` : ""}`
      : [esc(detail.subtitle), esc(detail.meta)].filter(Boolean).join(" · ");

  const isDetailPlaying = isContextPlaying(playerState, detail.uri);
  const isDetailActive = isContextActive(playerState, detail.uri);
  const isDetailShuffled = isDetailActive && Boolean(playerState?.isShuffled);

  const header = `<div class="td-detail-header">
    ${thumb}
    <div class="td-detail-info">
      <div class="td-detail-kind">${esc(detail.kind)}</div>
      <h1 class="td-detail-title">${esc(detailTitle)}</h1>
      <div class="td-detail-meta">${subtitleHtml}</div>
    </div>
    <div class="td-detail-actions">
      <button class="td-primary-btn" type="button" ${isDetailPlaying ? 'data-action="toggle-play"' : `data-play-uri="${esc(detail.uri)}"`}>${isDetailPlaying ? icons.pause(14) : icons.play(14)}<span>${isDetailPlaying ? "Pause" : "Play"}</span></button>
      <button class="td-subtle-btn${isDetailShuffled ? " is-active" : ""}" type="button" ${isDetailActive ? 'data-action="toggle-shuffle"' : `data-shuffle-uri="${esc(detail.uri)}"`} aria-pressed="${isDetailShuffled}">${icons.shuffle(14)}<span>Shuffle</span></button>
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
      <button class="td-subtle-btn" type="button" data-detail-to-sidebar="${esc(detail.uri)}" title="Open in Sidebar" aria-label="Open in Sidebar">${icons.sidebarRight(14)}<span>Sidebar</span></button>
    </div>
  </div>`;

  if (isArtist) {
    const allTop = detail.topTracks || [];
    const allAlbums = detail.albums || [];
    const allSingles = detail.singles || [];
    const allRelated = detail.relatedArtists || [];
    const topTracks = q ? allTop.filter((t) => matchesQuery(q, t.title, t.albumName)) : allTop;
    const albums = q ? allAlbums.filter((a) => matchesQuery(q, a.title, a.year, a.type)) : allAlbums;
    const singles = q ? allSingles.filter((a) => matchesQuery(q, a.title, a.year, a.type)) : allSingles;
    const relatedArtists = q ? allRelated.filter((a) => matchesQuery(q, a.title)) : allRelated;

    const topHtml = topTracks.length
      ? `<section class="td-section">
          <div class="td-section-header">
            <h2 class="td-section-title">Popular Songs</h2>
            <span class="td-section-count">${topTracks.length}</span>
          </div>
          <div class="td-list">
            ${topTracks
              .map((t) => {
                const albumHtml = t.albumUri
                  ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(t.albumUri)}" data-preview-title="${esc(t.albumName)}" data-preview-sub="${esc(detail.title)}" data-preview-image="${esc(t.image || "")}" data-preview-kind="album">${esc(t.albumName || "")}</button>`
                  : esc(t.albumName || "");
                const ctxAttrs = contextMenuAttrs({
                  uri: t.uri,
                  kind: "track",
                  title: t.title,
                  subtitle: detail.title,
                  image: t.image,
                  artistUri: detail.uri,
                  albumUri: t.albumUri,
                });
                return `<div class="td-track-row has-thumb${t.uri === playingUri ? " is-playing" : ""}" data-play-artist-track="${esc(t.uri)}" ${ctxAttrs}>
                  <span class="td-track-num">${t.index}</span>
                  ${renderThumb(t.image, { alt: t.albumName || t.title, cls: "td-track-thumb", iconSize: 14 })}
                  <div class="td-row-primary">
                    <div class="td-track-title">${esc(t.title)}</div>
                  </div>
                  <div class="td-track-sub">${albumHtml}</div>
                  ${renderTrackActions({ ...t, artist: t.artist || detail.title }, { lovedTrackSet })}
                  <span class="td-track-dur">${formatDuration(t.duration)}</span>
                </div>`;
              })
              .join("")}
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
                meta: alb.type || "album",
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

    const albumsHtml = albums.length
      ? `<section class="td-section">
          <div class="td-section-header">
            <h2 class="td-section-title">Albums</h2>
            <div class="td-page-actions">
              <span class="td-section-count">${albums.length}</span>
              ${renderViewToggle(viewMode, { playerState, inspectedUri })}
            </div>
          </div>
          ${renderReleaseCollection(albums)}
        </section>`
      : "";

    const singlesHtml = singles.length
      ? `<section class="td-section">
          <div class="td-section-header">
            <h2 class="td-section-title">Singles &amp; EPs</h2>
            <div class="td-page-actions">
              <span class="td-section-count">${singles.length}</span>
              ${!albums.length ? renderViewToggle(viewMode, { playerState, inspectedUri }) : ""}
            </div>
          </div>
          ${renderReleaseCollection(singles)}
        </section>`
      : "";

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

    const relatedHtml = relatedArtists.length
      ? `<section class="td-section">
          <div class="td-section-header">
            <h2 class="td-section-title">Fans Also Like</h2>
            <span class="td-section-count">${relatedArtists.length}</span>
          </div>
          ${relatedBody}
        </section>`
      : "";

    const emptyMsg =
      !topHtml && !albumsHtml && !singlesHtml && !relatedHtml && q
        ? `<div class="td-state-msg">No songs or releases matching "${esc(q)}" by ${esc(detail.title)}.</div>`
        : "";

    return `<div class="td-container">${header}${renderScopeBanner(detail.title, q)}${topHtml}${albumsHtml}${singlesHtml}${relatedHtml}${emptyMsg}</div>`;
  }

  const allTracks = detail.tracks || [];
  const filteredTracks = q
    ? allTracks.filter((t) => matchesQuery(q, t.title, t.artist, t.albumName))
    : allTracks;
  const isSortable = detail.kind === "playlist" || detail.kind === "radio";
  const tracks = isSortable ? sortTracks(filteredTracks, sortBy, sortDir) : filteredTracks;

  const showTrackThumbs = detail.kind !== "album";

  const tracksHtml = tracks.length
    ? tracks
        .map((t, idx) => {
          const artistHtml = t.artistUri
            ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(t.artistUri)}" data-preview-title="${esc(t.artist)}" data-preview-kind="artist">${esc(t.artist)}</button>`
            : esc(t.artist);
          const albumHtml = t.albumUri
            ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(t.albumUri)}" data-preview-title="${esc(t.albumName)}" data-preview-sub="${esc(t.artist)}" data-preview-image="${esc(t.image || "")}" data-preview-kind="album">${esc(t.albumName || "")}</button>`
            : esc(t.albumName || "");
          const ctxAttrs = contextMenuAttrs({
            uri: t.uri,
            kind: "track",
            title: t.title,
            subtitle: t.artist,
            image: t.image || detail.image,
            artistUri: t.artistUri || detail.artistUri,
            albumUri: t.albumUri || (detail.kind === "album" ? detail.uri : ""),
          });
          return `<div class="td-track-row${showTrackThumbs ? " has-thumb" : ""}${t.uri === playingUri ? " is-playing" : ""}" data-play-context-track="${esc(t.uri)}" data-context-uri="${esc(detail.uri)}" ${ctxAttrs}>
            <span class="td-track-num">${isSortable ? idx + 1 : t.index || idx + 1}</span>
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
    : `<div class="td-state-msg">${
        q
          ? `No tracks matching "${esc(q)}" in ${esc(detail.title)}.`
          : `No playable tracks found in this ${esc(detail.kind)}.`
      }</div>`;

  const sortHeaderHtml = isSortable
    ? `<div class="td-section-header">
        <div class="td-page-actions">
          <h2 class="td-section-title">Tracks</h2>
          <span class="td-section-count">${tracks.length}</span>
        </div>
        ${renderSortBar(sortBy, sortDir)}
      </div>`
    : "";

  return `<div class="td-container">
    ${header}
    ${renderScopeBanner(detail.title, q)}
    ${sortHeaderHtml}
    <div class="td-list">${tracksHtml}</div>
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
  if (Array.isArray(playerState.artists) && playerState.artists.some((a) => a?.uri === uri)) {
    return true;
  }
  const tracks = data?.tracks || data?.topTracks || [];
  return tracks.some((t) => t?.uri === playerState.uri);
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
  isPinned = false,
  pinnedUris = null,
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
  const hasAnyPlayingTrack = Boolean(playerState?.uri && playerState?.name);
  const hasNowPlaying = hasInspectorPlayingTrack(playerState, uri, data) || (expanded && hasAnyPlayingTrack);

  const artHtml = image
    ? `<img class="td-inspector-art${isArtist ? " is-round" : ""}" src="${esc(image)}" alt="${esc(title)}" />`
    : `<div class="td-inspector-art-placeholder${isArtist ? " is-round" : ""}">${icons.music(24)}</div>`;

  const subtitleHtml =
    data?.artistUri && !isArtist
      ? `<button class="td-detail-link" type="button" data-inspect-uri="${esc(data.artistUri)}" data-preview-title="${esc(subtitle)}" data-preview-kind="artist">${esc(subtitle)}</button>`
      : esc(subtitle);

  const infoHtml = `
    <h2 class="td-inspector-title" title="${esc(title)}">${esc(title)}</h2>
    ${subtitle ? `<div class="td-inspector-sub">${subtitleHtml}</div>` : ""}
    ${meta ? `<div class="td-inspector-meta">${esc(meta)}</div>` : ""}
  `;

  const isInspPlaying = isContextPlaying(playerState, uri);
  const isInspActive = isContextActive(playerState, uri);
  const isInspShuffled = isInspActive && Boolean(playerState?.isShuffled);
  const playLabel = isInspPlaying ? "Pause" : "Play";
  const showBarPlay = !hasNowPlaying || !isInspActive;
  const actionsHtml = `
    ${
      showBarPlay
        ? `<button class="td-primary-btn td-icon-only" type="button" ${isInspPlaying ? 'data-action="toggle-play"' : `data-play-uri="${esc(uri)}"`} title="${playLabel}" aria-label="${playLabel}">${isInspPlaying ? icons.pause(14) : icons.play(14)}</button>`
        : ""
    }
    ${
      !hasNowPlaying
        ? `<button class="td-subtle-btn td-icon-only${isInspShuffled ? " is-active" : ""}" type="button" ${isInspActive ? 'data-action="toggle-shuffle"' : `data-shuffle-uri="${esc(uri)}"`} aria-pressed="${isInspShuffled}" title="Shuffle" aria-label="Shuffle">${icons.shuffle(14)}</button>`
        : ""
    }
    ${renderSaveButton(uri, kind, isSaved, { iconOnly: true })}
    ${renderPinButton({ uri, title, subtitle, image, kind, isPinned: pinned, iconOnly: true })}
    ${
      isArtist || kind === "album"
        ? `<button class="td-subtle-btn td-icon-only" type="button" data-radio-seed="${esc(uri)}" title="Start Radio" aria-label="Start Radio">${icons.radio(14)}</button>`
        : ""
    }
  `;

  const nowTrackImage = hasNowPlaying ? playerState?.image || "" : "";
  const nowTrackTitle = hasNowPlaying ? playerState?.name || "" : "";
  const nowTrackArtist = hasNowPlaying ? playerState?.artistText || "" : "";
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
         <div class="td-inspector-now-title-row">
           <div class="td-inspector-now-title" title="${esc(nowTrackTitle)}">${esc(nowTrackTitle)}</div>
           ${
             playingUri
               ? `<button class="td-icon-btn td-player-radio-btn" type="button" data-radio-seed="${esc(playingUri)}" title="Start Song Radio (R)" aria-label="Start radio from ${esc(nowTrackTitle)}">${icons.radio(15)}</button>`
               : ""
           }
         </div>
         ${nowTrackArtist ? `<div class="td-inspector-now-artist" title="${esc(nowTrackArtist)}">${esc(nowTrackArtist)}</div>` : ""}
       </div>`
    : "";

  const repeatIcon = playerState?.repeat === 2 ? icons.repeatOne(15) : icons.repeat(15);
  const repeatActive = (playerState?.repeat || 0) > 0;
  const vol = Math.round((playerState?.volume ?? 1) * 100);
  const seekMax = playerState?.duration || 1000;
  const seekVal = Math.round(playerState?.position || 0);
  const expandedControlsHtml = `
    <div class="td-player-scrubber">
      ${renderCurvedSlider({ min: 0, max: seekMax, value: seekVal, action: "player-seek", ariaLabel: "Seek position" })}
      <div class="td-player-times">
        <span data-player-elapsed>${formatDuration(playerState?.position || 0)}</span>
        <span data-player-duration>${formatDuration(playerState?.duration || 0)}</span>
      </div>
    </div>
    <div class="td-player-transport">
      <button class="td-icon-btn td-heart-btn${isTrackLoved ? " is-loved" : ""}" type="button" data-action="toggle-player-love" aria-pressed="${isTrackLoved}" title="${isTrackLoved ? "Remove from Loved (L)" : "Save to Loved (L)"}" aria-label="${isTrackLoved ? "Remove from Loved" : "Save to Loved"}"${!playingUri || playerLovedBusy ? " disabled" : ""}>${isTrackLoved ? icons.heartFilled(15) : icons.heart(15)}</button>
      <button class="td-icon-btn${playerState?.isShuffled ? " is-active" : ""}" type="button" data-action="toggle-shuffle" title="Shuffle" aria-label="Shuffle">${icons.shuffle(15)}</button>
      <button class="td-icon-btn td-transport-btn" type="button" data-action="prev" title="Previous" aria-label="Previous">${icons.prev(20)}</button>
      <button class="td-play-circle" type="button" data-action="toggle-play" title="${playerState?.isPaused ? "Play" : "Pause"}" aria-label="${playerState?.isPaused ? "Play" : "Pause"}">${playerState?.isPaused ? icons.play(18) : icons.pause(18)}</button>
      <button class="td-icon-btn td-transport-btn" type="button" data-action="next" title="Next" aria-label="Next">${icons.next(20)}</button>
      <button class="td-icon-btn${repeatActive ? " is-active" : ""}" type="button" data-action="cycle-repeat" title="Repeat" aria-label="Repeat">${repeatIcon}</button>
    </div>
    <div class="td-player-volume td-inspector-expanded-only">
      <span>${vol === 0 ? icons.volumeMute(15) : icons.volume(15)}</span>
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
                    ${t.albumName ? `<div class="td-track-sub">${esc(t.albumName)}</div>` : ""}
                  </div>
                  ${renderTrackActions({ ...t, artist: t.artist || title }, { lovedTrackSet, size: 13 })}
                  <span class="td-track-dur">${formatDuration(t.duration)}</span>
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
        : `<div class="td-state-msg">No tracks or releases available.</div>`;
  } else if (data) {
    const allTracks = data.tracks || [];
    const previewTracks = allTracks.slice(0, 250);
    const moreCount = allTracks.length - previewTracks.length;
    const showTrackThumbs = data.kind !== "album";

    bodyHtml = previewTracks.length
      ? `<div class="td-inspector-section">
          <div class="td-section-header">
            <h3 class="td-section-title">Tracks</h3>
            <span class="td-section-count">${allTracks.length}</span>
          </div>
          <div class="td-inspector-tracks">
            ${previewTracks
              .map((t) => {
                const ctxAttrs = contextMenuAttrs({
                  uri: t.uri,
                  kind: "track",
                  title: t.title,
                  subtitle: t.artist,
                  image: t.image || image,
                  artistUri: t.artistUri || data.artistUri,
                  albumUri: t.albumUri || (data.kind === "album" ? data.uri : ""),
                });
                return `<div class="td-inspector-track${showTrackThumbs ? " has-thumb" : ""}${t.uri === playingUri ? " is-playing" : ""}" data-play-context-track="${esc(t.uri)}" data-context-uri="${esc(data.uri)}" ${ctxAttrs}>
                  <span class="td-inspector-track-num">${t.index}</span>
                  ${showTrackThumbs ? renderThumb(t.image, { alt: t.albumName || t.title, cls: "td-track-thumb", iconSize: 13 }) : ""}
                  <div class="td-row-primary">
                    <div class="td-track-title">${esc(t.title)}</div>
                    ${data.kind !== "album" && t.artist ? `<div class="td-track-sub">${esc(t.artist)}</div>` : ""}
                  </div>
                  ${renderTrackActions(t, { lovedTrackSet, size: 13 })}
                  <span class="td-track-dur">${formatDuration(t.duration)}</span>
                </div>`;
              })
              .join("")}
          </div>
          ${
            moreCount > 0
              ? `<div class="td-inspector-more">
                  <button class="td-subtle-btn" type="button" data-inspector-expand="${esc(uri)}">View all ${allTracks.length} tracks</button>
                </div>`
              : ""
          }
        </div>`
      : `<div class="td-state-msg">No playable tracks loaded yet. Press Play or open Full View to load tracks.</div>`;
  }

  return {
    uri,
    kind,
    isArtist,
    image,
    expanded: Boolean(expanded),
    isPipOpen: Boolean(isPipOpen),
    hasNowPlaying,
    nowTrackUri: hasNowPlaying ? playingUri : "",
    nowTrackImage,
    artHtml,
    infoHtml,
    actionsHtml,
    nowPlayingInnerHtml,
    expandedControlsHtml,
    bodyHtml,
  };
}

export function renderInspector(params) {
  const parts = buildInspectorParts(params);
  if (!parts) return "";
  const widthNow = Math.round(Number(params.inspectorWidth) || 360);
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
      <span class="td-inspector-kind">${esc(parts.kind)}</span>
      <div class="td-inspector-head-actions">
        <button class="td-icon-btn${parts.isPipOpen ? " is-active" : ""}" type="button" data-action="toggle-pip" aria-pressed="${parts.isPipOpen}" title="${parts.isPipOpen ? "Close Floating Miniplayer" : "Pop Out Miniplayer"}" aria-label="${parts.isPipOpen ? "Close Floating Miniplayer" : "Pop Out Miniplayer"}">${icons.pip(15)}</button>
        <button class="td-icon-btn" type="button" data-inspector-toggle-expand title="${expandLabel}" aria-label="${expandLabel}" aria-pressed="${parts.expanded}">${parts.expanded ? icons.sidebar(15) : icons.expand(15)}</button>
      </div>
    </div>
    <div class="td-inspector-body">
      <div class="td-inspector-top${parts.hasNowPlaying ? " has-now-playing" : ""}">
        <div class="td-inspector-stage-inner">
          <div class="td-inspector-context-bar">
            <div class="td-inspector-hero">
              <div class="td-inspector-art-box${parts.isArtist ? " is-round" : ""}" data-art-src="${esc(parts.image)}">${parts.artHtml}</div>
              <div class="td-inspector-info">${parts.infoHtml}</div>
            </div>
            <div class="td-inspector-actions">${parts.actionsHtml}</div>
          </div>
          <div class="td-inspector-now-playing" aria-hidden="${!parts.hasNowPlaying}">
            <div class="td-inspector-now-playing-inner" data-now-track-uri="${esc(parts.nowTrackUri)}" data-now-art-src="${esc(parts.nowTrackImage)}">${parts.nowPlayingInnerHtml}</div>
          </div>
          <div class="td-inspector-expanded-controls" aria-hidden="${!(parts.hasNowPlaying || parts.expanded)}">
            ${parts.expandedControlsHtml}
          </div>
        </div>
      </div>
      <div class="td-inspector-scroll">
        ${parts.bodyHtml}
      </div>
    </div>
  `;
}

// ---------- Mini-Player & Player Mode Dialog ----------

export function renderMiniPlayer(st, { isLoved = false, lovedBusy = false, isPipOpen = false } = {}) {
  const pipBtn = `<button class="td-icon-btn${isPipOpen ? " is-active" : ""}" type="button" data-action="toggle-pip" aria-pressed="${isPipOpen}" title="${isPipOpen ? "Close Floating Miniplayer" : "Pop Out Miniplayer"}" aria-label="${isPipOpen ? "Close Floating Miniplayer" : "Pop Out Miniplayer"}">${icons.pip(15)}</button>`;

  if (!st || !st.name) {
    return `<div class="td-mini-now">
        <div class="td-thumb-placeholder">${icons.music(16)}</div>
        <div class="td-mini-text">
          <div class="td-mini-title" style="color:var(--td-text-muted)">Nothing playing</div>
        </div>
      </div>
      <div class="td-mini-controls">
        <button class="td-icon-btn td-transport-btn" type="button" data-action="prev" aria-label="Previous">${icons.prev(20)}</button>
        <button class="td-play-circle" type="button" data-action="toggle-play" aria-label="Play">${icons.play(18)}</button>
        <button class="td-icon-btn td-transport-btn" type="button" data-action="next" aria-label="Next">${icons.next(20)}</button>
      </div>
      <div class="td-mini-right">
        ${pipBtn}
      </div>`;
  }

  const pct = st.duration > 0 ? Math.min(100, (st.position / st.duration) * 100) : 0;

  let artistHtml = esc(st.artistText || "");
  if (Array.isArray(st.artists) && st.artists.length && st.artists.some((a) => a?.uri)) {
    artistHtml = st.artists
      .map((a) =>
        a?.uri
          ? `<button class="td-mini-link" type="button" data-inspect-uri="${esc(a.uri)}" data-preview-title="${esc(a.name)}" data-preview-kind="artist">${esc(a.name)}</button>`
          : esc(a?.name || "")
      )
      .filter(Boolean)
      .join(", ");
  } else if (st.artistUri && st.artistText) {
    artistHtml = `<button class="td-mini-link" type="button" data-inspect-uri="${esc(st.artistUri)}" data-preview-title="${esc(st.artistText)}" data-preview-kind="artist">${esc(st.artistText)}</button>`;
  }

  const albumHtml = st.albumName
    ? st.albumUri
      ? `<button class="td-mini-link" type="button" data-inspect-uri="${esc(st.albumUri)}" data-preview-title="${esc(st.albumName)}" data-preview-sub="${esc(st.artistText || "")}" data-preview-image="${esc(st.image || "")}" data-preview-kind="album">${esc(st.albumName)}</button>`
      : esc(st.albumName)
    : "";

  const loved = Boolean(isLoved);

  return `<div class="td-mini-progress-rail" data-action="mini-seek" title="Seek">
      <div class="td-mini-progress-fill" style="width:${pct.toFixed(2)}%"></div>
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
        st.uri
          ? `<button class="td-icon-btn td-mini-heart-btn${loved ? " is-loved" : ""}" type="button" data-action="toggle-player-love" aria-pressed="${loved}" title="${loved ? "Remove from Loved (L)" : "Save to Loved (L)"}" aria-label="${loved ? "Remove from Loved" : "Save to Loved"}"${lovedBusy ? " disabled" : ""}>${loved ? icons.heartFilled(15) : icons.heart(15)}</button>
             <button class="td-icon-btn td-mini-radio-btn" type="button" data-radio-seed="${esc(st.uri)}" title="Start Song Radio" aria-label="Start radio from ${esc(st.name)}">${icons.radio(15)}</button>`
          : ""
      }
    </div>
    <div class="td-mini-controls">
      <button class="td-icon-btn td-transport-btn" type="button" data-action="prev" aria-label="Previous">${icons.prev(20)}</button>
      <button class="td-play-circle" type="button" data-action="toggle-play" aria-label="${st.isPaused ? "Play" : "Pause"}">${st.isPaused ? icons.play(18) : icons.pause(18)}</button>
      <button class="td-icon-btn td-transport-btn" type="button" data-action="next" aria-label="Next">${icons.next(20)}</button>
    </div>
    <div class="td-mini-right">
      <span class="td-time-readout">${formatDuration(st.position)} / ${formatDuration(st.duration)}</span>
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
            <input type="checkbox" data-action="audio-opt-normalize"${audioSettings.normalizeVolume ? " checked" : ""} />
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
              <input type="checkbox" data-action="audio-opt-crossfade"${audioSettings.crossfadeEnabled ? " checked" : ""} />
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
          <input type="checkbox" data-action="eq-toggle"${enabled ? " checked" : ""}${supported ? "" : " disabled"} />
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
            ${t.artist ? `<div class="td-track-sub">${esc(t.artist)}</div>` : ""}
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
            <div class="td-player-artist">${(() => {
              if (Array.isArray(st?.artists) && st.artists.length && st.artists.some((a) => a?.uri)) {
                return st.artists
                  .map((a) =>
                    a?.uri
                      ? `<button class="td-player-meta-link" type="button" data-player-navigate-uri="${esc(a.uri)}">${esc(a.name)}</button>`
                      : esc(a?.name || "")
                  )
                  .filter(Boolean)
                  .join(", ");
              }
              if (st?.artistUri && st?.artistText) {
                return `<button class="td-player-meta-link" type="button" data-player-navigate-uri="${esc(st.artistUri)}">${esc(st.artistText)}</button>`;
              }
              return esc(st?.artistText || "");
            })()}</div>
            ${
              st?.albumName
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
            <button class="td-icon-btn${st?.isShuffled ? " is-active" : ""}" type="button" data-action="toggle-shuffle" aria-label="Shuffle">${icons.shuffle(18)}</button>
            <button class="td-icon-btn td-transport-btn" type="button" data-action="prev" aria-label="Previous">${icons.prev(24)}</button>
            <button class="td-play-circle" type="button" data-action="toggle-play" aria-label="${st?.isPaused ? "Play" : "Pause"}">${st?.isPaused ? icons.play(22) : icons.pause(22)}</button>
            <button class="td-icon-btn td-transport-btn" type="button" data-action="next" aria-label="Next">${icons.next(24)}</button>
            <button class="td-icon-btn${repeatActive ? " is-active" : ""}" type="button" data-action="cycle-repeat" aria-label="Repeat">${repeatIcon}</button>
          </div>
          <div class="td-player-volume">
            <span>${vol === 0 ? icons.volumeMute(16) : icons.volume(16)}</span>
            <input
              class="td-range"
              type="range"
              min="0"
              max="100"
              value="${vol}"
              data-action="player-volume"
              aria-label="Volume"
            />
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderPipMiniPlayer(st, { isLoved = false, lovedBusy = false } = {}) {
  const artUrl = st?.image || st?.contextImage || "";
  const repeatIcon = st?.repeat === 2 ? icons.repeatOne(15) : icons.repeat(15);
  const repeatActive = (st?.repeat || 0) > 0;
  const vol = Math.round((st?.volume ?? 1) * 100);
  const playingUri = st?.uri || "";
  const pipSeekMax = st?.duration || 1000;
  const pipSeekVal = Math.round(st?.position || 0);
  const pipSeekPct = pipSeekMax > 0 ? Math.min(100, Math.max(0, (pipSeekVal / pipSeekMax) * 100)).toFixed(2) : "0";

  return `
    ${artUrl ? `<div class="td-player-ambient" style="background-image:url('${esc(artUrl)}')" aria-hidden="true"></div>` : ""}
    <button class="td-icon-btn td-pip-corner-btn td-pip-close-btn" type="button" data-action="close-pip" title="Close Miniplayer (Esc)" aria-label="Close Miniplayer">${icons.close(14)}</button>
    <button class="td-icon-btn td-pip-corner-btn td-pip-focus-btn" type="button" data-action="focus-main-window" title="Open Main Window" aria-label="Open Main Window">${icons.expand(13)}</button>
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
            ${
              playingUri
                ? `<button
                    class="td-icon-btn td-heart-btn${isLoved ? " is-loved" : ""}"
                    type="button"
                    data-action="toggle-player-love"
                    aria-pressed="${Boolean(isLoved)}"
                    aria-label="${isLoved ? "Remove from Loved" : "Save to Loved"}"
                    title="${isLoved ? "Remove from Loved (L)" : "Save to Loved (L)"}"
                    ${lovedBusy ? "disabled" : ""}
                  >${isLoved ? icons.heartFilled(15) : icons.heart(15)}</button>`
                : ""
            }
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
          <button class="td-icon-btn td-pip-secondary-btn${st?.isShuffled ? " is-active" : ""}" type="button" data-action="toggle-shuffle" title="Shuffle" aria-label="Shuffle">${icons.shuffle(15)}</button>
          <button class="td-icon-btn td-transport-btn" type="button" data-action="prev" title="Previous" aria-label="Previous">${icons.prev(20)}</button>
          <button class="td-play-circle" type="button" data-action="toggle-play" title="${st?.isPaused ? "Play" : "Pause"}" aria-label="${st?.isPaused ? "Play" : "Pause"}">${st?.isPaused ? icons.play(18) : icons.pause(18)}</button>
          <button class="td-icon-btn td-transport-btn" type="button" data-action="next" title="Next" aria-label="Next">${icons.next(20)}</button>
          <button class="td-icon-btn td-pip-secondary-btn${repeatActive ? " is-active" : ""}" type="button" data-action="cycle-repeat" title="Repeat" aria-label="Repeat">${repeatIcon}</button>
        </div>
        <div class="td-pip-volume">
          <span>${vol === 0 ? icons.volumeMute(14) : icons.volume(14)}</span>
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
    isLoved = false,
    isSaved = false,
    isPinned = false,
    x = 0,
    y = 0,
  } = menuState;

  const isTrack = kind === "track" || uri.startsWith("spotify:track:");
  const isArtist = kind === "artist" || uri.startsWith("spotify:artist:");
  const isAlbum = kind === "album" || uri.startsWith("spotify:album:");
  const canPin = !isTrack && Boolean(uri);
  const canRadio = isTrack || isArtist || isAlbum;

  const libraryItem = isTrack
    ? `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="toggle-love">${isLoved ? icons.heartFilled(14) : icons.heart(14)}<span>${isLoved ? "Remove from Loved" : "Save to Loved"}</span></button>`
    : isArtist
      ? `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="toggle-save">${isSaved ? icons.userCheck(14) : icons.userPlus(14)}<span>${isSaved ? "Unfollow Artist" : "Follow Artist"}</span></button>`
      : `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="toggle-save">${isSaved ? icons.bookmarkFilled(14) : icons.bookmark(14)}<span>${isSaved ? "Remove from Library" : "Save to Library"}</span></button>`;

  const navItems = [
    canRadio
      ? `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="start-radio">${icons.radio(14)}<span>Start Radio</span></button>`
      : "",
    artistUri && !isArtist
      ? `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="go-artist" data-target-uri="${esc(artistUri)}">${icons.music(14)}<span>Go to Artist</span></button>`
      : "",
    albumUri && !isAlbum
      ? `<button class="td-context-item" type="button" role="menuitem" data-ctx-action="go-album" data-target-uri="${esc(albumUri)}">${icons.layers(14)}<span>Go to Album</span></button>`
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
    trackTitle = "",
    trackArtist = "",
    playlists = [],
    loading = false,
    error = null,
    busy = false,
  } = pickerState;

  const sub = [trackTitle, trackArtist].filter(Boolean).join(" · ");

  let listHtml = "";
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
        return `<button class="td-playlist-picker-item" type="button" data-pick-playlist="${esc(pl.uri)}"${busy ? " disabled" : ""}>
          ${thumb}
          <div class="td-row-primary">
            <div class="td-playlist-picker-name">${esc(pl.title)}</div>
            ${meta ? `<div class="td-playlist-picker-meta">${esc(meta)}</div>` : ""}
          </div>
          ${icons.plus(14)}
        </button>`;
      })
      .join("");
  }

  return `
    <div class="td-playlist-dialog-head">
      <div>
        <div class="td-playlist-dialog-title">Add to Playlist</div>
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
    <div class="td-playlist-picker-list">${listHtml}</div>
  `;
}
