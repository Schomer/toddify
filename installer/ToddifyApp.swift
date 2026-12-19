import AppKit
import Foundation
import SwiftUI

private let githubRepo = "Schomer/toddify"
private let githubRawBase = "https://raw.githubusercontent.com/\(githubRepo)/main"
private let spotifyAppURL = URL(fileURLWithPath: "/Applications/Spotify.app")
private let spotifyAppsDir = URL(fileURLWithPath: "/Applications/Spotify.app/Contents/Resources/Apps")
private let spotifySpaURL = spotifyAppsDir.appendingPathComponent("xpui.spa")
private let spotifyUnpackedURL = spotifyAppsDir.appendingPathComponent("xpui")
private let markerName = ".toddify-patched"
private let orderedModules = ["icons.js", "color.js", "spotify.js", "views.js", "main.js"]
private let quickLaunchDefaultsKey = "toddify.quickLaunchSpotify"
private let wasInstalledDefaultsKey = "toddify.wasInstalled"

private var backupDirURL: URL {
    let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
    return appSupport.appendingPathComponent("Toddify", isDirectory: true)
}

private var backupSpaURL: URL {
    backupDirURL.appendingPathComponent("xpui.spa")
}

struct ToddifySourceBundle {
    let version: String
    let modules: [String: String]
    let earlyJs: String
    let stylesCss: String
    let fromGitHub: Bool
}

enum PatcherError: LocalizedError {
    case spotifyNotFound
    case noBackupFound
    case commandFailed(String)
    case runtimeAnchorNotFound
    case missingResource(String)

    var errorDescription: String? {
        switch self {
        case .spotifyNotFound:
            return "Spotify was not found in /Applications/Spotify.app."
        case .noBackupFound:
            return "No backup of original Spotify was found. Reinstall Spotify from spotify.com to restore."
        case .commandFailed(let msg):
            return msg
        case .runtimeAnchorNotFound:
            return "Could not locate Spotify's runtime anchor in xpui-snapshot.js."
        case .missingResource(let name):
            return "Missing bundled file: \(name)"
        }
    }
}

func compareSemver(_ a: String, _ b: String) -> Int {
    let pa = a.split(separator: ".").map { Int($0) ?? 0 }
    let pb = b.split(separator: ".").map { Int($0) ?? 0 }
    let len = max(pa.count, pb.count)
    for i in 0..<len {
        let da = i < pa.count ? pa[i] : 0
        let db = i < pb.count ? pb[i] : 0
        if da != db { return da > db ? 1 : -1 }
    }
    return 0
}

@discardableResult
func runProcess(_ launchPath: String, _ arguments: [String]) throws -> Data {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: launchPath)
    process.arguments = arguments
    let stdout = Pipe()
    let stderr = Pipe()
    process.standardOutput = stdout
    process.standardError = stderr
    try process.run()
    let outData = stdout.fileHandleForReading.readDataToEndOfFile()
    let errData = stderr.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    if process.terminationStatus != 0 {
        let errText = String(data: errData, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        throw PatcherError.commandFailed(errText.isEmpty ? "Command failed (\(launchPath))." : errText)
    }
    return outData
}

func fetchString(from urlString: String) async throws -> String {
    guard let url = URL(string: urlString) else {
        throw PatcherError.commandFailed("Invalid URL: \(urlString)")
    }
    var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
    req.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
    let (data, response) = try await URLSession.shared.data(for: req)
    guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
        throw PatcherError.commandFailed("Failed to download \(url.lastPathComponent)")
    }
    guard let text = String(data: data, encoding: .utf8) else {
        throw PatcherError.commandFailed("Invalid UTF-8 in \(url.lastPathComponent)")
    }
    return text
}

func parseVersion(fromPackageJson text: String) -> String? {
    guard let data = text.data(using: .utf8),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let ver = obj["version"] as? String else {
        return nil
    }
    return ver.trimmingCharacters(in: .whitespacesAndNewlines)
}

func fetchRemoteVersion() async -> String? {
    let ts = Int(Date().timeIntervalSince1970)
    guard let pkg = try? await fetchString(from: "\(githubRawBase)/package.json?t=\(ts)") else {
        return nil
    }
    return parseVersion(fromPackageJson: pkg)
}

func loadBundledSource() throws -> ToddifySourceBundle {
    guard let resURL = Bundle.main.resourceURL?.appendingPathComponent("toddify-src", isDirectory: true) else {
        throw PatcherError.missingResource("toddify-src")
    }
    let pkgText = try String(contentsOf: resURL.appendingPathComponent("package.json"), encoding: .utf8)
    let version = parseVersion(fromPackageJson: pkgText) ?? "0.1.0"
    let srcDir = resURL.appendingPathComponent("src", isDirectory: true)
    var modules: [String: String] = [:]
    for name in orderedModules {
        modules[name] = try String(contentsOf: srcDir.appendingPathComponent(name), encoding: .utf8)
    }
    let earlyJs = try String(contentsOf: srcDir.appendingPathComponent("early-hook.js"), encoding: .utf8)
    let stylesCss = try String(contentsOf: srcDir.appendingPathComponent("styles.css"), encoding: .utf8)
    return ToddifySourceBundle(version: version, modules: modules, earlyJs: earlyJs, stylesCss: stylesCss, fromGitHub: false)
}

func loadLatestSource() async throws -> ToddifySourceBundle {
    let ts = Int(Date().timeIntervalSince1970)
    do {
        let pkgText = try await fetchString(from: "\(githubRawBase)/package.json?t=\(ts)")
        guard let version = parseVersion(fromPackageJson: pkgText) else {
            return try loadBundledSource()
        }
        var modules: [String: String] = [:]
        for name in orderedModules {
            modules[name] = try await fetchString(from: "\(githubRawBase)/src/\(name)?t=\(ts)")
        }
        let earlyJs = try await fetchString(from: "\(githubRawBase)/src/early-hook.js?t=\(ts)")
        let stylesCss = try await fetchString(from: "\(githubRawBase)/src/styles.css?t=\(ts)")
        return ToddifySourceBundle(version: version, modules: modules, earlyJs: earlyJs, stylesCss: stylesCss, fromGitHub: true)
    } catch {
        return try loadBundledSource()
    }
}

func stripModuleSyntax(_ raw: String) -> String {
    var result = raw
    if let importRe = try? NSRegularExpression(
        pattern: #"^import[\s\S]*?from\s+["']\.\/[^"']+["'];\s*\n?"#,
        options: [.anchorsMatchLines]
    ) {
        let range = NSRange(result.startIndex..., in: result)
        result = importRe.stringByReplacingMatches(in: result, options: [], range: range, withTemplate: "")
    }
    if let exportRe = try? NSRegularExpression(
        pattern: #"^export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)"#,
        options: [.anchorsMatchLines]
    ) {
        let range = NSRange(result.startIndex..., in: result)
        result = exportRe.stringByReplacingMatches(in: result, options: [], range: range, withTemplate: "")
    }
    return result
}

func extractGraphQLOps(fromDirectory dir: URL) -> [String: [String: String]] {
    var ops: [String: [String: String]] = [:]
    guard let regex = try? NSRegularExpression(
        pattern: #"new [A-Za-z0-9_$.]+\("([A-Za-z0-9_]+)","(query|mutation)","([a-f0-9]{64})""#,
        options: []
    ) else {
        return ops
    }
    guard let enumerator = FileManager.default.enumerator(at: dir, includingPropertiesForKeys: nil) else {
        return ops
    }
    for case let fileURL as URL in enumerator {
        guard fileURL.pathExtension == "js" else { continue }
        let name = fileURL.lastPathComponent
        if name == "toddify.js" || name == "toddify-early.js" { continue }
        guard let data = try? Data(contentsOf: fileURL),
              let text = String(data: data, encoding: .utf8) ?? String(data: data, encoding: .isoLatin1) else {
            continue
        }
        let nsText = text as NSString
        let matches = regex.matches(in: text, options: [], range: NSRange(location: 0, length: nsText.length))
        for m in matches {
            let opName = nsText.substring(with: m.range(at: 1))
            let opType = nsText.substring(with: m.range(at: 2))
            let sha = nsText.substring(with: m.range(at: 3))
            ops[opName] = ["operation": opType, "sha256Hash": sha]
        }
    }
    return ops
}

func isPatchedSpa(_ spaURL: URL) -> Bool {
    guard let out = try? runProcess("/usr/bin/unzip", ["-Z1", spaURL.path]),
          let list = String(data: out, encoding: .utf8) else {
        return false
    }
    return list.split(separator: "\n").contains(Substring(markerName))
}

func cleanExistingToddifyTags(in html: String) -> String {
    var out = html
    let patterns = [
        #"<link href="/toddify\.css[^"]*" rel="stylesheet">"#,
        #"<script src="/toddify-early\.js[^"]*"></script>"#,
        #"<script defer="defer" src="/toddify\.js[^"]*"></script>"#,
    ]
    for pat in patterns {
        if let re = try? NSRegularExpression(pattern: pat, options: []) {
            let range = NSRange(out.startIndex..., in: out)
            out = re.stringByReplacingMatches(in: out, options: [], range: range, withTemplate: "")
        }
    }
    return out
}

func applyToddifyPatch(source: ToddifySourceBundle) throws -> (needsRestart: Bool, opsCount: Int) {
    let fm = FileManager.default
    guard fm.fileExists(atPath: spotifyAppURL.path) else {
        throw PatcherError.spotifyNotFound
    }
    try fm.createDirectory(at: backupDirURL, withIntermediateDirectories: true)

    let hasSpa = fm.fileExists(atPath: spotifySpaURL.path)
    let hasUnpackedMarker = fm.fileExists(atPath: spotifyUnpackedURL.appendingPathComponent(markerName).path)
    var needsUnpack = false

    if hasSpa {
        if !isPatchedSpa(spotifySpaURL) {
            if fm.fileExists(atPath: backupSpaURL.path) {
                try fm.removeItem(at: backupSpaURL)
            }
            try fm.copyItem(at: spotifySpaURL, to: backupSpaURL)
        }
        needsUnpack = true
    } else if !hasUnpackedMarker {
        if fm.fileExists(atPath: backupSpaURL.path) {
            needsUnpack = true
        } else {
            throw PatcherError.spotifyNotFound
        }
    }

    if needsUnpack {
        guard fm.fileExists(atPath: backupSpaURL.path) else {
            throw PatcherError.noBackupFound
        }
        let stagingDir = spotifyAppsDir.appendingPathComponent("xpui.toddify-tmp", isDirectory: true)
        if fm.fileExists(atPath: stagingDir.path) {
            try fm.removeItem(at: stagingDir)
        }
        try fm.createDirectory(at: stagingDir, withIntermediateDirectories: true)
        do {
            try runProcess("/usr/bin/unzip", ["-q", "-o", backupSpaURL.path, "-d", stagingDir.path])

            let snapshotURL = stagingDir.appendingPathComponent("xpui-snapshot.js")
            var snapshotJs = try String(contentsOf: snapshotURL, encoding: .utf8)
            if !snapshotJs.contains("window.__toddifyRuntime") {
                let anchor = "var d=n(55922);d=n.O(d)"
                if let range = snapshotJs.range(of: anchor) {
                    snapshotJs.replaceSubrange(
                        range,
                        with: "window.__toddifyRuntime={require:n,cache:p,modules:n.m};" + anchor
                    )
                } else if let range = snapshotJs.range(of: "function n(e){") {
                    snapshotJs.insert(contentsOf: "window.__toddifyRuntime={require:n,cache:p};", at: range.lowerBound)
                } else {
                    throw PatcherError.runtimeAnchorNotFound
                }
            }
            try snapshotJs.write(to: snapshotURL, atomically: true, encoding: .utf8)
            try "toddify-unpacked-v1\n".write(
                to: stagingDir.appendingPathComponent(markerName),
                atomically: true,
                encoding: .utf8
            )

            if fm.fileExists(atPath: spotifyUnpackedURL.path) {
                try fm.removeItem(at: spotifyUnpackedURL)
            }
            try fm.moveItem(at: stagingDir, to: spotifyUnpackedURL)
            if fm.fileExists(atPath: spotifySpaURL.path) {
                try fm.removeItem(at: spotifySpaURL)
            }
        } catch {
            try? fm.removeItem(at: stagingDir)
            throw error
        }
    }

    let gqlOps = extractGraphQLOps(fromDirectory: spotifyUnpackedURL)
    let gqlData = try JSONSerialization.data(withJSONObject: gqlOps, options: [.sortedKeys])
    let gqlJson = String(data: gqlData, encoding: .utf8) ?? "{}"

    let buildStamp = String(Int(Date().timeIntervalSince1970 * 1000), radix: 36)
    let buildId = "\(source.version)+\(buildStamp)"

    let versionLiteral = String(data: try JSONEncoder().encode(source.version), encoding: .utf8) ?? "\"0.1.0\""
    let repoLiteral = String(data: try JSONEncoder().encode(githubRepo), encoding: .utf8) ?? "\"schomer/toddify\""
    let buildIdLiteral = String(data: try JSONEncoder().encode(buildId), encoding: .utf8) ?? "\"0.1.0\""

    var parts: [String] = []
    for name in orderedModules {
        guard let raw = source.modules[name] else {
            throw PatcherError.missingResource(name)
        }
        parts.append("// --- \(name) ---\n" + stripModuleSyntax(raw))
    }

    let bundleJs = """
    (() => {
    "use strict";
    const TODDIFY_VERSION = \(versionLiteral);
    const TODDIFY_GITHUB_REPO = \(repoLiteral);
    const TODDIFY_BUILD_ID = \(buildIdLiteral);
    const EXTRACTED_GQL_OPS = \(gqlJson);
    \(parts.joined(separator: "\n\n"))
    })();
    """

    let indexURL = spotifyUnpackedURL.appendingPathComponent("index.html")
    var indexHtml: String
    if fm.fileExists(atPath: backupSpaURL.path),
       let htmlData = try? runProcess("/usr/bin/unzip", ["-p", backupSpaURL.path, "index.html"]),
       let cleanHtml = String(data: htmlData, encoding: .utf8) {
        indexHtml = cleanHtml
    } else {
        indexHtml = cleanExistingToddifyTags(in: try String(contentsOf: indexURL, encoding: .utf8))
    }

    let cssTag = "<link href=\"/toddify.css?v=\(buildId)\" rel=\"stylesheet\">"
    let earlyTag = "<script src=\"/toddify-early.js?v=\(buildId)\"></script>"
    let jsTag = "<script defer=\"defer\" src=\"/toddify.js?v=\(buildId)\"></script>"

    if let headRange = indexHtml.range(of: "</head>") {
        indexHtml.replaceSubrange(headRange, with: cssTag + earlyTag + "</head>")
    }
    if let bodyRange = indexHtml.range(of: "</body>") {
        indexHtml.replaceSubrange(bodyRange, with: jsTag + "</body>")
    }

    try source.stylesCss.write(
        to: spotifyUnpackedURL.appendingPathComponent("toddify.css"),
        atomically: true,
        encoding: .utf8
    )
    try source.earlyJs.write(
        to: spotifyUnpackedURL.appendingPathComponent("toddify-early.js"),
        atomically: true,
        encoding: .utf8
    )
    try bundleJs.write(
        to: spotifyUnpackedURL.appendingPathComponent("toddify.js"),
        atomically: true,
        encoding: .utf8
    )
    try indexHtml.write(to: indexURL, atomically: true, encoding: .utf8)
    try buildId.write(
        to: spotifyUnpackedURL.appendingPathComponent("toddify-version.txt"),
        atomically: true,
        encoding: .utf8
    )

    return (needsRestart: needsUnpack, opsCount: gqlOps.count)
}

func restoreStockSpotify() throws {
    let fm = FileManager.default
    guard fm.fileExists(atPath: backupSpaURL.path) else {
        throw PatcherError.noBackupFound
    }
    if fm.fileExists(atPath: spotifyUnpackedURL.path) {
        try fm.removeItem(at: spotifyUnpackedURL)
    }
    if fm.fileExists(atPath: spotifySpaURL.path) {
        try fm.removeItem(at: spotifySpaURL)
    }
    try fm.copyItem(at: backupSpaURL, to: spotifySpaURL)
}

func launchOrRestartSpotify(completion: (() -> Void)? = nil) {
    let openSpotify = {
        let config = NSWorkspace.OpenConfiguration()
        config.activates = true
        NSWorkspace.shared.openApplication(at: spotifyAppURL, configuration: config) { _, _ in
            DispatchQueue.main.async {
                completion?()
            }
        }
    }

    let running = NSRunningApplication.runningApplications(withBundleIdentifier: "com.spotify.client")
    if running.isEmpty {
        openSpotify()
        return
    }
    for app in running {
        app.terminate()
    }

    func waitUntilTerminated(remainingAttempts: Int) {
        if running.allSatisfy({ $0.isTerminated }) || remainingAttempts <= 0 {
            openSpotify()
        } else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
                waitUntilTerminated(remainingAttempts: remainingAttempts - 1)
            }
        }
    }

    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
        waitUntilTerminated(remainingAttempts: 12)
    }
}

func restartSpotifyApp() {
    launchOrRestartSpotify()
}

@MainActor
final class InstallerModel: ObservableObject {
    @Published var spotifyFound = false
    @Published var isInstalled = false
    @Published var hasBackup = false
    @Published var installedVersion: String?
    @Published var remoteVersion: String?
    @Published var bundledVersion: String = "0.1.0"
    @Published var busy = false
    @Published var statusMessage = ""
    @Published var isError = false
    @Published var showRestartSpotify = false
    @Published var quickLaunchSpotify: Bool = {
        if UserDefaults.standard.object(forKey: quickLaunchDefaultsKey) == nil {
            return true
        }
        return UserDefaults.standard.bool(forKey: quickLaunchDefaultsKey)
    }() {
        didSet {
            UserDefaults.standard.set(quickLaunchSpotify, forKey: quickLaunchDefaultsKey)
        }
    }

    var updateAvailable: Bool {
        guard let installed = installedVersion, let remote = remoteVersion else { return false }
        return compareSemver(remote, installed) > 0
    }

    var targetVersion: String {
        remoteVersion ?? bundledVersion
    }

    var primaryButtonTitle: String {
        if busy { return "Working..." }
        if !isInstalled { return "Install Toddify (v\(targetVersion))" }
        if updateAvailable, let remote = remoteVersion { return "Update to v\(remote)" }
        return "Reinstall Toddify (v\(targetVersion))"
    }

    func refreshStatus() {
        let fm = FileManager.default
        spotifyFound = fm.fileExists(atPath: spotifyAppURL.path)
        hasBackup = fm.fileExists(atPath: backupSpaURL.path)

        let markerExists = fm.fileExists(atPath: spotifyUnpackedURL.appendingPathComponent(markerName).path)
        let spaExists = fm.fileExists(atPath: spotifySpaURL.path)
        isInstalled = markerExists && !spaExists

        if isInstalled,
           let raw = try? String(contentsOf: spotifyUnpackedURL.appendingPathComponent("toddify-version.txt"), encoding: .utf8) {
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            installedVersion = trimmed.split(separator: "+").first.map(String.init)
        } else {
            installedVersion = nil
        }

        if let bundled = try? loadBundledSource() {
            bundledVersion = bundled.version
        }

        Task {
            let latest = await fetchRemoteVersion()
            self.remoteVersion = latest
        }
    }

    func installOrUpdate(fromURL: Bool = false) {
        guard !busy else { return }
        busy = true
        isError = false
        showRestartSpotify = false
        statusMessage = "Downloading latest Toddify..."

        Task {
            do {
                let source = try await loadLatestSource()
                statusMessage = source.fromGitHub
                    ? "Applying v\(source.version) from GitHub..."
                    : "Applying bundled v\(source.version)..."
                let result = try await Task.detached(priority: .userInitiated) {
                    try applyToddifyPatch(source: source)
                }.value

                UserDefaults.standard.set(true, forKey: wasInstalledDefaultsKey)
                refreshStatus()
                showRestartSpotify = true
                if result.needsRestart {
                    statusMessage = "Installed v\(source.version). Click Restart Spotify to load Toddify."
                } else {
                    statusMessage = "Updated to v\(source.version). Reloading Spotify..."
                    if fromURL {
                        let config = NSWorkspace.OpenConfiguration()
                        config.activates = true
                        NSWorkspace.shared.openApplication(at: spotifyAppURL, configuration: config) { _, _ in
                            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                                NSApp.terminate(nil)
                            }
                        }
                    } else {
                        statusMessage = "Updated to v\(source.version). Press Cmd+R in Spotify (or click Restart Spotify)."
                    }
                }
            } catch {
                isError = true
                statusMessage = error.localizedDescription
            }
            busy = false
        }
    }

    func restore() {
        guard !busy else { return }
        busy = true
        isError = false
        showRestartSpotify = false
        statusMessage = "Restoring original Spotify..."

        Task {
            do {
                try await Task.detached(priority: .userInitiated) {
                    try restoreStockSpotify()
                }.value
                UserDefaults.standard.set(false, forKey: wasInstalledDefaultsKey)
                refreshStatus()
                showRestartSpotify = true
                statusMessage = "Restored original Spotify. Click Restart Spotify to finish."
            } catch {
                isError = true
                statusMessage = error.localizedDescription
            }
            busy = false
        }
    }

    func autoReapplyAndLaunchSpotify() {
        guard !busy else { return }
        busy = true
        isError = false
        showRestartSpotify = false
        statusMessage = "Spotify updated — re-applying Toddify..."

        Task {
            do {
                let source = try await loadLatestSource()
                let _ = try await Task.detached(priority: .userInitiated) {
                    try applyToddifyPatch(source: source)
                }.value

                UserDefaults.standard.set(true, forKey: wasInstalledDefaultsKey)
                refreshStatus()
                statusMessage = "Re-applied v\(source.version). Launching Spotify..."
                launchOrRestartSpotify {
                    NSApp.terminate(nil)
                }
            } catch {
                isError = true
                statusMessage = error.localizedDescription
                busy = false
            }
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    var model: InstallerModel?
    private var launchedViaURL = false

    func application(_ application: NSApplication, open urls: [URL]) {
        guard let url = urls.first, url.scheme == "toddify" else { return }
        launchedViaURL = true
        NSApp.activate(ignoringOtherApps: true)
        if url.host == "update" || url.path.contains("update") {
            Task { @MainActor in
                self.model?.installOrUpdate(fromURL: true)
            }
        }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Give macOS a brief tick to deliver any toddify:// URL launch event first.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { [weak self] in
            guard let self else { return }
            if self.launchedViaURL { return }
            if NSEvent.modifierFlags.contains(.option) { return }
            let quickLaunchEnabled =
                UserDefaults.standard.object(forKey: quickLaunchDefaultsKey) == nil
                ? true
                : UserDefaults.standard.bool(forKey: quickLaunchDefaultsKey)
            guard quickLaunchEnabled else { return }

            let fm = FileManager.default
            let spotifyExists = fm.fileExists(atPath: spotifyAppURL.path)
            guard spotifyExists else { return }

            let markerExists = fm.fileExists(atPath: spotifyUnpackedURL.appendingPathComponent(markerName).path)
            let spaExists = fm.fileExists(atPath: spotifySpaURL.path)
            let isInstalled = markerExists && !spaExists

            if isInstalled {
                UserDefaults.standard.set(true, forKey: wasInstalledDefaultsKey)
                let config = NSWorkspace.OpenConfiguration()
                config.activates = true
                NSWorkspace.shared.openApplication(at: spotifyAppURL, configuration: config) { _, _ in
                    DispatchQueue.main.async {
                        NSApp.terminate(nil)
                    }
                }
                return
            }

            let wasInstalled: Bool = {
                if UserDefaults.standard.object(forKey: wasInstalledDefaultsKey) != nil {
                    return UserDefaults.standard.bool(forKey: wasInstalledDefaultsKey)
                }
                return fm.fileExists(atPath: backupSpaURL.path)
            }()

            guard wasInstalled else { return }

            Task { @MainActor in
                self.model?.autoReapplyAndLaunchSpotify()
            }
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }
}

struct ContentView: View {
    @ObservedObject var model: InstallerModel

    var statusBadgeText: String {
        if !model.spotifyFound { return "Spotify Not Found" }
        if !model.isInstalled { return "Not Installed" }
        if model.updateAvailable, let installed = model.installedVersion, let remote = model.remoteVersion {
            return "Update Available (v\(installed) -> v\(remote))"
        }
        if let installed = model.installedVersion {
            return "Installed (v\(installed))"
        }
        return "Installed"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(spacing: 12) {
                if let appIcon = NSApp.applicationIconImage {
                    Image(nsImage: appIcon)
                        .resizable()
                        .interpolation(.high)
                        .frame(width: 48, height: 48)
                } else {
                    Image(systemName: "waveform")
                        .font(.system(size: 24, weight: .semibold))
                        .foregroundStyle(.primary)
                        .frame(width: 44, height: 44)
                        .background(Color.primary.opacity(0.08), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                }

                VStack(alignment: .leading, spacing: 3) {
                    Text("Toddify")
                        .font(.title2.weight(.semibold))
                    Text(statusBadgeText)
                        .font(.subheadline)
                        .foregroundStyle(model.updateAvailable ? Color.accentColor : .secondary)
                }
                Spacer()
                Button {
                    model.refreshStatus()
                } label: {
                    Image(systemName: "arrow.clockwise")
                        .font(.system(size: 13, weight: .medium))
                }
                .buttonStyle(.borderless)
                .help("Check for updates")
                .disabled(model.busy)
            }

            Text("Minimal interface for Spotify Desktop on macOS. Updates are pulled from github.com/\(githubRepo).")
                .font(.callout)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)

            VStack(spacing: 10) {
                Button {
                    model.installOrUpdate()
                } label: {
                    HStack {
                        if model.busy {
                            ProgressView()
                                .controlSize(.small)
                        }
                        Text(model.primaryButtonTitle)
                            .frame(maxWidth: .infinity)
                    }
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(!model.spotifyFound || model.busy)

                HStack(spacing: 10) {
                    Button("Open Spotify") {
                        let config = NSWorkspace.OpenConfiguration()
                        config.activates = true
                        NSWorkspace.shared.openApplication(at: spotifyAppURL, configuration: config)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.regular)
                    .frame(maxWidth: .infinity)
                    .disabled(!model.spotifyFound || model.busy)

                    Button("Restore Original Spotify") {
                        model.restore()
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.regular)
                    .frame(maxWidth: .infinity)
                    .disabled(!model.hasBackup || model.busy)

                    if model.showRestartSpotify {
                        Button("Restart Spotify") {
                            restartSpotifyApp()
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.regular)
                    }
                }

                Toggle("Launch Spotify automatically when opening Toddify", isOn: $model.quickLaunchSpotify)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .help("Hold Option while opening Toddify to show this window instead.")
            }

            if !model.statusMessage.isEmpty {
                Text(model.statusMessage)
                    .font(.footnote)
                    .foregroundStyle(model.isError ? Color.red : .secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(24)
        .frame(width: 400)
        .onAppear {
            model.refreshStatus()
        }
    }
}

@main
struct ToddifyInstallerApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) var appDelegate
    @StateObject private var model = InstallerModel()

    var body: some Scene {
        WindowGroup {
            ContentView(model: model)
                .onAppear {
                    appDelegate.model = model
                }
        }
        .windowResizability(.contentSize)
    }
}
