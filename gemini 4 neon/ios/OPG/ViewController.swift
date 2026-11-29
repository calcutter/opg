import UIKit
import WebKit

private final class OPGSchemeHandler: NSObject, WKURLSchemeHandler {
    private let wwwRootURL: URL

    override init() {
        self.wwwRootURL = Bundle.main.resourceURL!
            .appendingPathComponent("www", isDirectory: true)
            .standardizedFileURL
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let requestURL = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }

        var relativePath = requestURL.path
        if relativePath.isEmpty || relativePath == "/" {
            relativePath = "index.html"
        } else if relativePath.hasPrefix("/") {
            relativePath.removeFirst()
        }

        var fileURL = wwwRootURL.appendingPathComponent(relativePath).standardizedFileURL
        guard fileURL.path.hasPrefix(wwwRootURL.path) else {
            print("[OPGScheme] 404 outside root: \(requestURL.absoluteString)")
            respondNotFound(url: requestURL, task: urlSchemeTask)
            return
        }

        var isDir: ObjCBool = false
        if FileManager.default.fileExists(atPath: fileURL.path, isDirectory: &isDir), isDir.boolValue {
            fileURL = fileURL.appendingPathComponent("index.html")
        }

        guard let data = try? Data(contentsOf: fileURL) else {
            print("[OPGScheme] 404 missing: \(fileURL.path)")
            respondNotFound(url: requestURL, task: urlSchemeTask)
            return
        }

        let mimeType = Self.mimeType(for: fileURL.pathExtension.lowercased())
        let headers: [String: String] = [
            "Content-Type": mimeType,
            "Content-Length": "\(data.count)",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache"
        ]

        guard let response = HTTPURLResponse(
            url: requestURL,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) else {
            urlSchemeTask.didFailWithError(URLError(.cannotDecodeRawData))
            return
        }

        print("[OPGScheme] 200 \(relativePath) (\(mimeType), \(data.count) bytes)")
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        // Local bundle reads complete synchronously.
    }

    private func respondNotFound(url: URL, task: WKURLSchemeTask) {
        let body = Data("Not Found".utf8)
        if let response = HTTPURLResponse(
            url: url,
            statusCode: 404,
            httpVersion: "HTTP/1.1",
            headerFields: [
                "Content-Type": "text/plain; charset=utf-8",
                "Content-Length": "\(body.count)"
            ]
        ) {
            task.didReceive(response)
            task.didReceive(body)
            task.didFinish()
        } else {
            task.didFailWithError(URLError(.fileDoesNotExist))
        }
    }

    private static func mimeType(for ext: String) -> String {
        switch ext {
        case "html", "htm": return "text/html; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "gif": return "image/gif"
        case "svg": return "image/svg+xml"
        case "webp": return "image/webp"
        case "ico": return "image/x-icon"
        case "mp3": return "audio/mpeg"
        case "ogg": return "audio/ogg"
        case "wav": return "audio/wav"
        case "m4a": return "audio/mp4"
        case "mp4": return "video/mp4"
        case "webm": return "video/webm"
        case "woff": return "font/woff"
        case "woff2": return "font/woff2"
        case "ttf": return "font/ttf"
        case "otf": return "font/otf"
        case "wasm": return "application/wasm"
        case "xml": return "application/xml"
        case "txt": return "text/plain; charset=utf-8"
        default: return "application/octet-stream"
        }
    }
}

final class ViewController: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {
    private var webView: WKWebView!
    private let schemeHandler = OPGSchemeHandler()

    override func viewDidLoad() {
        super.viewDidLoad()

        let bgColor = UIColor(red: 6.0 / 255.0, green: 8.0 / 255.0, blue: 14.0 / 255.0, alpha: 1.0)
        view.backgroundColor = bgColor

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(schemeHandler, forURLScheme: "opg")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.preferences.javaScriptEnabled = true

        let logBridge = """
        (function() {
          function send(level, args) {
            try {
              window.webkit.messageHandlers.opgLog.postMessage(
                '[' + level + '] ' + Array.from(args).map(function(a) {
                  if (a instanceof Error) return a.message + '\\n' + a.stack;
                  return typeof a === 'object' ? JSON.stringify(a) : String(a);
                }).join(' ')
              );
            } catch (_) {}
          }
          var origError = console.error;
          console.error = function() { send('ERROR', arguments); origError.apply(console, arguments); };
          var origWarn = console.warn;
          console.warn = function() { send('WARN', arguments); origWarn.apply(console, arguments); };
          window.addEventListener('error', function(e) {
            send('WINDOW_ERROR', [e.message, e.filename, e.lineno, e.colno]);
          });
          window.addEventListener('unhandledrejection', function(e) {
            send('UNHANDLED_REJECTION', [e.reason]);
          });
        })();
        """
        let userContent = WKUserContentController()
        userContent.add(self, name: "opgLog")
        userContent.addUserScript(WKUserScript(source: logBridge, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        config.userContentController = userContent

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.navigationDelegate = self
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.isOpaque = false
        webView.backgroundColor = bgColor
        webView.allowsBackForwardNavigationGestures = false

        let scrollView = webView.scrollView
        scrollView.backgroundColor = bgColor
        scrollView.isScrollEnabled = false
        scrollView.bounces = false
        scrollView.contentInsetAdjustmentBehavior = .never
        scrollView.minimumZoomScale = 1.0
        scrollView.maximumZoomScale = 1.0
        scrollView.showsHorizontalScrollIndicator = false
        scrollView.showsVerticalScrollIndicator = false

        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])

        if let url = URL(string: "opg://localhost/index.html") {
            webView.load(URLRequest(url: url))
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        print("[OPGWeb] \(message.body)")
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        print("[OPGNav] didFinish: \(webView.url?.absoluteString ?? "nil")")
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        print("[OPGNav] didFail: \(error)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        print("[OPGNav] didFailProvisional: \(error)")
    }

    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        return .landscape
    }

    override var preferredInterfaceOrientationForPresentation: UIInterfaceOrientation {
        return .landscapeRight
    }

    override var shouldAutorotate: Bool {
        return true
    }

    override var prefersStatusBarHidden: Bool {
        return true
    }

    override var prefersHomeIndicatorAutoHidden: Bool {
        return true
    }
}
