// Runs synchronously before xpui-snapshot.js so Toddify passively observes
// Spotify's own live Pathfinder GraphQL hashes (both GET and POST) and auth headers.
(function () {
  if (window.__toddifyNet) return;
  const state = {
    authHeader: null,
    clientToken: null,
    appVersion: null,
    ops: Object.create(null),
    whatsNewOpName: null,
    lastHomeData: null,
    lastFollowingHomeData: null,
    lastWhatsNewData: null,
    lastRecentsData: null,
    listeners: new Set(),
  };
  window.__toddifyNet = state;

  function notify(type, data) {
    for (const fn of state.listeners) {
      try {
        fn(type, data);
      } catch {
        // Ignore listener errors
      }
    }
  }

  function recordHeaders(headers) {
    if (!headers) return;
    const read = (key) => {
      if (typeof headers.get === "function") return headers.get(key);
      if (Array.isArray(headers)) {
        const hit = headers.find(([k]) => String(k).toLowerCase() === key);
        return hit ? hit[1] : null;
      }
      for (const k of Object.keys(headers)) {
        if (k.toLowerCase() === key) return headers[k];
      }
      return null;
    };
    const auth = read("authorization");
    if (auth && auth.startsWith("Bearer ")) state.authHeader = auth;
    const ct = read("client-token");
    if (ct) state.clientToken = ct;
    const av = read("spotify-app-version");
    if (av) state.appVersion = av;
  }

  function parsePathfinderMeta(url, body) {
    if (!url || !url.includes("pathfinder")) return null;
    // 1. POST JSON body
    if (body && typeof body === "string") {
      try {
        const parsed = JSON.parse(body);
        const opName = parsed?.operationName;
        const hash = parsed?.extensions?.persistedQuery?.sha256Hash;
        const vars = parsed?.variables || {};
        if (opName) {
          if (hash) state.ops[opName] = { sha256Hash: hash, lastVariables: vars };
          if (/whatsnew/i.test(opName) && !/update|mark|seen|mutation/i.test(opName)) {
            state.whatsNewOpName = opName;
          }
          return { opName, variables: vars };
        }
      } catch {
        // fall through
      }
    }
    // 2. GET query params (?operationName=...&extensions=...)
    try {
      const u = new URL(url, window.location.origin);
      const opName = u.searchParams.get("operationName");
      const extRaw = u.searchParams.get("extensions");
      const varsRaw = u.searchParams.get("variables");
      if (opName) {
        let hash = null;
        if (extRaw) {
          const ext = JSON.parse(extRaw);
          hash = ext?.persistedQuery?.sha256Hash || null;
        }
        let vars = {};
        if (varsRaw) {
          try {
            vars = JSON.parse(varsRaw);
          } catch {
            // ignore
          }
        }
        if (hash) state.ops[opName] = { sha256Hash: hash, lastVariables: vars };
        if (/whatsnew/i.test(opName) && !/update|mark|seen|mutation/i.test(opName)) {
          state.whatsNewOpName = opName;
        }
        return { opName, variables: vars };
      }
    } catch {
      // ignore
    }
    return null;
  }

  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function (input, init) {
      let url = "";
      let meta = null;
      try {
        url = typeof input === "string" ? input : input?.url || "";
        if (input && typeof input === "object" && input.headers) recordHeaders(input.headers);
        if (init && init.headers) recordHeaders(init.headers);
        meta = parsePathfinderMeta(url, init?.body);
      } catch {
        // Never interfere with Spotify's own fetch
      }

      const promise = origFetch.apply(this, arguments);
      const opName = meta?.opName || "";
      const isWhatsNew = /whatsnew/i.test(opName);
      if (opName === "home" || isWhatsNew || opName === "recents") {
        promise
          .then((res) => res.clone().json())
          .then((json) => {
            if (opName === "home" && json?.data?.home) {
              if (meta?.variables?.facet === "music-following-chip") {
                state.lastFollowingHomeData = json.data.home;
                notify("whatsNew", json.data.home);
              } else {
                state.lastHomeData = json.data.home;
                notify("home", json.data.home);
              }
            } else if (isWhatsNew && json?.data?.whatsNewFeedItems) {
              state.lastWhatsNewData = json.data.whatsNewFeedItems;
              notify("whatsNew", json.data.whatsNewFeedItems);
            } else if (opName === "recents" && json?.data) {
              state.lastRecentsData = json.data;
              notify("recents", json.data);
            }
          })
          .catch(() => {});
      }
      return promise;
    };
  }
})();
