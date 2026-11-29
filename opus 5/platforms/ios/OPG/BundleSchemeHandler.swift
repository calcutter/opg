//
//  BundleSchemeHandler.swift
//  OPG — iOS shell
//
//  Serves the bundled `www/` folder over a private `opg://game/` scheme.
//
//  WHY NOT loadFileURL: WKWebView gives every file:// document the opaque
//  `file://` origin, and ES module scripts are fetched with CORS. The Vite
//  build's entry point is `<script type="module">`, so under file:// it fails
//  to load with no JavaScript error at all — the page just sits on the HTML
//  boot splash forever. (Verified on the iPhone 16 Pro simulator: the module
//  script and its modulepreload link both raise resource errors.)
//
//  A WKURLSchemeHandler is the dependency-free, fully public-API fix: the page
//  gets a real origin, so modules, XHR/fetch, WebAudio decoding and
//  localStorage all behave the way they do in a browser. Range requests are
//  honoured so <audio> elements can seek.
//

import Foundation
import WebKit

final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {

    static let scheme = "opg"
    static let host = "game"

    /// The document to load once the handler is installed.
    static let entryURL = URL(string: "\(scheme)://\(host)/index.html")!

    /// Absolute path of the `www` folder reference inside the app bundle.
    private let root: URL

    /// Tasks WebKit has told us to abandon; never message one of these again.
    private var cancelled = Set<ObjectIdentifier>()
    private let lock = NSLock()

    init(root: URL) {
        self.root = root.standardizedFileURL
        super.init()
    }

    // MARK: - WKURLSchemeHandler

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let id = ObjectIdentifier(task)
        let request = task.request

        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self else { return }
            let reply = self.respond(to: request)
            DispatchQueue.main.async {
                guard self.claim(id) else { return }
                task.didReceive(reply.response)
                if !reply.data.isEmpty { task.didReceive(reply.data) }
                task.didFinish()
            }
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        lock.lock()
        cancelled.insert(ObjectIdentifier(task))
        lock.unlock()
    }

    /// True if the task is still live; also clears it from the cancelled set.
    private func claim(_ id: ObjectIdentifier) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return cancelled.remove(id) == nil
    }

    // MARK: - Serving

    private struct Reply {
        let response: URLResponse
        let data: Data
    }

    private func respond(to request: URLRequest) -> Reply {
        guard let url = request.url, let file = resolve(url) else {
            return failure(for: request.url, status: 404)
        }

        guard let handle = try? FileHandle(forReadingFrom: file),
              let size = (try? FileManager.default.attributesOfItem(atPath: file.path)[.size]) as? Int
        else {
            return failure(for: url, status: 404)
        }
        defer { try? handle.close() }

        let type = Self.mimeType(for: file.pathExtension)
        var headers = [
            "Content-Type": type,
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache",
            "Accept-Ranges": "bytes",
        ]

        // --- Range request (audio seeking). Only the single-range form matters.
        if let raw = request.value(forHTTPHeaderField: "Range"),
           let range = Self.parseRange(raw, size: size) {
            try? handle.seek(toOffset: UInt64(range.lowerBound))
            let data = (try? handle.read(upToCount: range.count)) ?? Data()
            headers["Content-Length"] = String(data.count)
            headers["Content-Range"] = "bytes \(range.lowerBound)-\(range.upperBound)/\(size)"
            let response = HTTPURLResponse(url: url, statusCode: 206, httpVersion: "HTTP/1.1",
                                           headerFields: headers)!
            return Reply(response: response, data: data)
        }

        let data = (try? handle.readToEnd()) ?? Data()
        headers["Content-Length"] = String(data.count)
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
                                       headerFields: headers)!
        return Reply(response: response, data: data)
    }

    private func failure(for url: URL?, status: Int) -> Reply {
        let target = url ?? Self.entryURL
        NSLog("OPG: 404 for %@", target.absoluteString)
        let response = HTTPURLResponse(
            url: target, statusCode: status, httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": "text/plain", "Content-Length": "0"])!
        return Reply(response: response, data: Data())
    }

    /// Map a request URL onto a real file inside `root`, refusing anything that
    /// escapes it (`..`, absolute paths, symlinks out of the bundle).
    private func resolve(_ url: URL) -> URL? {
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        guard let decoded = path.removingPercentEncoding else { return nil }

        let candidate = root.appendingPathComponent(String(decoded.dropFirst())).standardizedFileURL
        let rootPath = root.path.hasSuffix("/") ? root.path : root.path + "/"
        guard candidate.path == root.path || candidate.path.hasPrefix(rootPath) else { return nil }

        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: candidate.path, isDirectory: &isDir) else {
            return nil
        }
        if isDir.boolValue {
            let index = candidate.appendingPathComponent("index.html")
            return FileManager.default.fileExists(atPath: index.path) ? index : nil
        }
        return candidate
    }

    // MARK: - Helpers

    /// `bytes=START-END`, `bytes=START-`, `bytes=-SUFFIX`.
    static func parseRange(_ header: String, size: Int) -> ClosedRange<Int>? {
        guard size > 0, header.lowercased().hasPrefix("bytes=") else { return nil }
        let spec = header.dropFirst("bytes=".count)
        guard !spec.contains(","),
              let dash = spec.firstIndex(of: "-") else { return nil }

        let lhs = String(spec[spec.startIndex..<dash])
        let rhs = String(spec[spec.index(after: dash)...])

        var lower: Int
        var upper: Int
        if lhs.isEmpty {
            guard let suffix = Int(rhs), suffix > 0 else { return nil }
            lower = max(0, size - suffix)
            upper = size - 1
        } else {
            guard let start = Int(lhs), start < size else { return nil }
            lower = start
            upper = rhs.isEmpty ? size - 1 : min(Int(rhs) ?? (size - 1), size - 1)
        }
        guard lower <= upper else { return nil }
        return lower...upper
    }

    private static let mimeTypes: [String: String] = [
        "html": "text/html; charset=utf-8",
        "htm": "text/html; charset=utf-8",
        "js": "text/javascript; charset=utf-8",
        "mjs": "text/javascript; charset=utf-8",
        "css": "text/css; charset=utf-8",
        "json": "application/json; charset=utf-8",
        "map": "application/json; charset=utf-8",
        "txt": "text/plain; charset=utf-8",
        "svg": "image/svg+xml",
        "png": "image/png",
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "gif": "image/gif",
        "webp": "image/webp",
        "ico": "image/x-icon",
        "wav": "audio/wav",
        "mp3": "audio/mpeg",
        "m4a": "audio/mp4",
        "aac": "audio/aac",
        "ogg": "audio/ogg",
        "opus": "audio/ogg",
        "webm": "video/webm",
        "mp4": "video/mp4",
        "woff": "font/woff",
        "woff2": "font/woff2",
        "ttf": "font/ttf",
        "otf": "font/otf",
        "webmanifest": "application/manifest+json",
    ]

    static func mimeType(for ext: String) -> String {
        mimeTypes[ext.lowercased()] ?? "application/octet-stream"
    }
}
