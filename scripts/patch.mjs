import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SRC_DIR = path.join(ROOT, "src");
const BACKUP_DIR = path.join(ROOT, ".backup");
const BACKUP_SPA = path.join(BACKUP_DIR, "xpui.spa");
const SPOTIFY_APPS_DIR = "/Applications/Spotify.app/Contents/Resources/Apps";
const SPOTIFY_SPA = path.join(SPOTIFY_APPS_DIR, "xpui.spa");
const SPOTIFY_UNPACKED = path.join(SPOTIFY_APPS_DIR, "xpui");
const MARKER_NAME = ".toddify-patched";
const PKG_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const TODDIFY_VERSION = String(PKG_JSON.version || "0.1.0");
const TODDIFY_GITHUB_REPO = "Schomer/toddify";
const BUILD_ID = `${TODDIFY_VERSION}+${Date.now().toString(36)}`;

if (!fs.existsSync(SPOTIFY_SPA) && !fs.existsSync(BACKUP_SPA)) {
  console.error(`Spotify xpui.spa not found at: ${SPOTIFY_SPA}`);
  process.exit(1);
}

fs.mkdirSync(BACKUP_DIR, { recursive: true });

// Step 1: Ensure clean backup, determine whether full unpack is needed, and extract GraphQL ops
const extractPy = `
import json, os, re, shutil, sys, zipfile

spotify_spa, spotify_unpacked, backup_spa, marker = sys.argv[1:5]

def is_patched_spa(spa_path):
    with zipfile.ZipFile(spa_path, 'r') as zf:
        return marker in zf.namelist()

needs_unpack = False
if os.path.exists(spotify_spa):
    if not is_patched_spa(spotify_spa):
        shutil.copy2(spotify_spa, backup_spa)
        print("Backed up stock xpui.spa ->", backup_spa, file=sys.stderr)
    elif not os.path.exists(backup_spa):
        raise RuntimeError("Found patched xpui.spa without a stock backup in .backup/xpui.spa")
    needs_unpack = True
else:
    if not os.path.exists(backup_spa):
        raise RuntimeError("Missing both xpui.spa and .backup/xpui.spa")
    if not os.path.isfile(os.path.join(spotify_unpacked, marker)):
        needs_unpack = True

gql_ops = {}
op_re = re.compile(r'new [A-Za-z0-9_$.]+\\("([A-Za-z0-9_]+)","(query|mutation)","([a-f0-9]{64})"')
with zipfile.ZipFile(backup_spa, 'r') as zf:
    for name in zf.namelist():
        if name.endswith('.js'):
            text = zf.read(name).decode('utf-8', errors='ignore')
            for m in op_re.finditer(text):
                gql_ops[m.group(1)] = {"operation": m.group(2), "sha256Hash": m.group(3)}

print(json.dumps({"needsUnpack": needs_unpack, "gqlOps": gql_ops}, sort_keys=True))
`;

const extractOut = JSON.parse(
  execFileSync(
    "python3",
    ["-c", extractPy, SPOTIFY_SPA, SPOTIFY_UNPACKED, BACKUP_SPA, MARKER_NAME],
    {
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    }
  ).trim()
);
const needsUnpack = Boolean(extractOut.needsUnpack);
const gqlOpsJson = JSON.stringify(extractOut.gqlOps);
const gqlOpsCount = Object.keys(extractOut.gqlOps).length;

// Step 2: Assemble src/*.js into a single classic IIFE (/toddify.js) so CEF loads it
// identically to /xpui-snapshot.js without ES module / CORS quirks.
const orderedModules = ["icons.js", "color.js", "spotify.js", "views.js", "main.js"];
const strippedParts = orderedModules.map((file) => {
  const raw = fs.readFileSync(path.join(SRC_DIR, file), "utf8");
  const stripped = raw
    .replace(/^import[\s\S]*?from\s+["']\.\/[^"']+["'];\s*\n?/gm, "")
    .replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm, "");
  return `// --- ${file} ---\n${stripped}`;
});

const bundleJs = `(() => {\n"use strict";\nconst TODDIFY_VERSION = ${JSON.stringify(TODDIFY_VERSION)};\nconst TODDIFY_GITHUB_REPO = ${JSON.stringify(TODDIFY_GITHUB_REPO)};\nconst TODDIFY_BUILD_ID = ${JSON.stringify(BUILD_ID)};\nconst EXTRACTED_GQL_OPS = ${gqlOpsJson};\n${strippedParts.join("\n\n")}\n})();\n`;
const earlyJs = fs.readFileSync(path.join(SRC_DIR, "early-hook.js"), "utf8");
const stylesCss = fs.readFileSync(path.join(SRC_DIR, "styles.css"), "utf8");

// Syntax-check generated bundle before touching Spotify
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "toddify-build-"));
const tmpBundle = path.join(tmpDir, "toddify.js");
const tmpEarly = path.join(tmpDir, "toddify-early.js");
const tmpCss = path.join(tmpDir, "toddify.css");
fs.writeFileSync(tmpBundle, bundleJs, "utf8");
fs.writeFileSync(tmpEarly, earlyJs, "utf8");
fs.writeFileSync(tmpCss, stylesCss, "utf8");

try {
  execFileSync(process.execPath, ["--check", tmpBundle], { stdio: "inherit" });
  execFileSync(process.execPath, ["--check", tmpEarly], { stdio: "inherit" });

  // Step 3: Unpack stock xpui.spa into Apps/xpui/ (when needed) and write patched
  // index.html, toddify.css, toddify-early.js, toddify.js, and toddify-version.txt.
  const applyPy = `
import os, shutil, sys, zipfile

(
    spotify_spa,
    spotify_unpacked,
    backup_spa,
    marker,
    build_id,
    needs_unpack_arg,
    css_path,
    early_path,
    bundle_path,
) = sys.argv[1:10]
needs_unpack = needs_unpack_arg == "1"

with zipfile.ZipFile(backup_spa, 'r') as src_zip:
    index_html = src_zip.read('index.html').decode('utf-8')
    snapshot_js = src_zip.read('xpui-snapshot.js').decode('utf-8') if needs_unpack else None

css_tag = f'<link href="/toddify.css?v={build_id}" rel="stylesheet">'
early_tag = f'<script src="/toddify-early.js?v={build_id}"></script>'
js_tag = f'<script defer="defer" src="/toddify.js?v={build_id}"></script>'

index_html = index_html.replace("</head>", css_tag + early_tag + "</head>", 1)
index_html = index_html.replace("</body>", js_tag + "</body>", 1)

if needs_unpack:
    if "window.__toddifyRuntime" not in snapshot_js:
        anchor = "var d=n(55922);d=n.O(d)"
        if anchor in snapshot_js:
            snapshot_js = snapshot_js.replace(
                anchor,
                "window.__toddifyRuntime={require:n,cache:p,modules:n.m};" + anchor,
                1
            )
        else:
            idx = snapshot_js.find("function n(e){")
            if idx == -1:
                raise RuntimeError("Could not locate webpack runtime anchor in xpui-snapshot.js")
            snapshot_js = (
                snapshot_js[:idx]
                + "window.__toddifyRuntime={require:n,cache:p};"
                + snapshot_js[idx:]
            )

    staging_dir = spotify_unpacked + ".toddify-tmp"
    if os.path.exists(staging_dir):
        shutil.rmtree(staging_dir)
    os.makedirs(staging_dir, exist_ok=True)
    try:
        with zipfile.ZipFile(backup_spa, 'r') as zin:
            zin.extractall(staging_dir)
        with open(os.path.join(staging_dir, 'xpui-snapshot.js'), 'w', encoding='utf-8') as f:
            f.write(snapshot_js)
        with open(os.path.join(staging_dir, marker), 'w', encoding='utf-8') as f:
            f.write('toddify-unpacked-v1\\n')
        if os.path.exists(spotify_unpacked):
            shutil.rmtree(spotify_unpacked)
        os.rename(staging_dir, spotify_unpacked)
    except Exception:
        if os.path.exists(staging_dir):
            shutil.rmtree(staging_dir)
        raise

    if os.path.exists(spotify_spa):
        os.remove(spotify_spa)

shutil.copy2(css_path, os.path.join(spotify_unpacked, 'toddify.css'))
shutil.copy2(early_path, os.path.join(spotify_unpacked, 'toddify-early.js'))
shutil.copy2(bundle_path, os.path.join(spotify_unpacked, 'toddify.js'))
with open(os.path.join(spotify_unpacked, 'index.html'), 'w', encoding='utf-8') as f:
    f.write(index_html)
with open(os.path.join(spotify_unpacked, 'toddify-version.txt'), 'w', encoding='utf-8') as f:
    f.write(build_id)
`;

  execFileSync(
    "python3",
    [
      "-c",
      applyPy,
      SPOTIFY_SPA,
      SPOTIFY_UNPACKED,
      BACKUP_SPA,
      MARKER_NAME,
      BUILD_ID,
      needsUnpack ? "1" : "0",
      tmpCss,
      tmpEarly,
      tmpBundle,
    ],
    { stdio: "inherit" }
  );
  console.log(
    `Applied Toddify to ${SPOTIFY_UNPACKED} (${Math.round(bundleJs.length / 1024)} KB, ${gqlOpsCount} extracted GraphQL ops, build ${BUILD_ID}).`
  );
  if (needsUnpack) {
    console.log(
      "Quit and reopen Spotify once (Cmd+Q, then open Spotify) to enable live reload. After that, click Refresh or press Cmd+R to load updates."
    );
  } else {
    console.log("Click Refresh or press Cmd+R in Spotify to load the updated Toddify.");
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
