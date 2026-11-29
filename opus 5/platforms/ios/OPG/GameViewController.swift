//
//  GameViewController.swift
//  OPG — iOS shell
//
//  A full-bleed WKWebView that runs the Vite build copied into the app bundle
//  as a *folder reference* at `www/` (see tools/sync-native.mjs). The folder is
//  served over the private `opg://game/` scheme by BundleSchemeHandler, which
//  gives the page a real origin — see that file for why file:// will not do.
//

import UIKit
import WebKit

final class GameViewController: UIViewController {

    private var webView: WKWebView!

    /// Serves the bundled `www/` folder; nil only if the bundle has no www.
    private var bundleServer: BundleSchemeHandler?

    // MARK: - Chrome

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }
    override var preferredStatusBarUpdateAnimation: UIStatusBarAnimation { .none }

    // MARK: - Lifecycle

    override func loadView() {
        view = UIView(frame: UIScreen.main.bounds)
        view.backgroundColor = .opgNight

        webView = makeWebView()
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)

        // Pinned to the view's own edges, *not* the safe area: the game is
        // meant to run under the notch and the home indicator, and index.html
        // already uses `viewport-fit=cover`.
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        loadGame()
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        // Rotating between landscape-left and landscape-right moves the notch;
        // nudge the page so CSS env(safe-area-inset-*) is re-evaluated.
        webView.setNeedsLayout()
    }

    // MARK: - Web view

    private func makeWebView() -> WKWebView {
        let config = WKWebViewConfiguration()

        // Audio and the WebAudio context must be able to start without the
        // user first tapping a <video>-style play control.
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.suppressesIncrementalRendering = false
        config.allowsAirPlayForMediaPlayback = false

        let prefs = WKPreferences()
        prefs.javaScriptCanOpenWindowsAutomatically = false
        config.preferences = prefs
        if #available(iOS 14.0, *) {
            config.defaultWebpagePreferences.allowsContentJavaScript = true
        }

        // The native bridge src/core/Platform.ts looks for. There is no `quit`
        // on iOS — apps do not exit themselves — and the game correctly hides
        // its Quit button when the key is absent. Fullscreen is a no-op that
        // reports true, because the web view is already the whole screen.
        let bridge = """
        (function () {
          window.OPG_NATIVE = {
            ios: true,
            setFullscreen: function () {},
            isFullscreen: function () { return true; }
          };
        })();
        """
        config.userContentController.addUserScript(
            WKUserScript(source: bridge, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )

        #if DEBUG
        // Mirror the page's console and uncaught errors into the device log, so
        // `xcrun simctl spawn booted log stream` is enough to debug the shell
        // without attaching Safari's Web Inspector.
        config.userContentController.add(self, name: "opglog")
        let logger = """
        (function () {
          var post = function (kind, args) {
            try {
              window.webkit.messageHandlers.opglog.postMessage(
                kind + ': ' + Array.prototype.map.call(args, function (a) {
                  try { return typeof a === 'object' ? JSON.stringify(a) : String(a); }
                  catch (e) { return String(a); }
                }).join(' ')
              );
            } catch (e) {}
          };
          ['log', 'warn', 'error'].forEach(function (k) {
            var orig = console[k];
            console[k] = function () { post(k, arguments); orig.apply(console, arguments); };
          });
          // Capture phase, so failed <script>/<img> resource loads are seen too.
          window.addEventListener('error', function (e) {
            if (e.target && e.target !== window && e.target.tagName) {
              post('resource-error', [e.target.tagName, e.target.src || e.target.href]);
            } else {
              post('uncaught', [e.message, e.filename + ':' + e.lineno]);
            }
          }, true);
          // One-shot shell report: everything the native shell is responsible
          // for getting right, in a single log line.
          setTimeout(function () {
            var ls = 'n/a';
            try { localStorage.setItem('opg.probe', '1'); ls = localStorage.getItem('opg.probe'); }
            catch (e) { ls = 'blocked:' + e.name; }
            var g = window.OPG_GAME;
            post('shell', [
              'origin=' + location.origin,
              'localStorage=' + ls,
              'native=' + JSON.stringify(Object.keys(window.OPG_NATIVE || {})),
              'renderer=' + (g ? (g.renderer.gl ? 'webgl' : 'canvas') : 'none'),
              'canvas=' + (g ? g.scale.width + 'x' + g.scale.height : 'none'),
              'audio=' + (g && g.sound.context ? g.sound.context.state : 'n/a'),
              'touchPoints=' + navigator.maxTouchPoints,
              'viewport=' + window.innerWidth + 'x' + window.innerHeight,
              'dpr=' + window.devicePixelRatio
            ]);
          }, 5000);
          window.addEventListener('unhandledrejection', function (e) {
            post('rejection', [e.reason && (e.reason.stack || e.reason.message || e.reason)]);
          });
        })();
        """
        config.userContentController.addUserScript(
            WKUserScript(source: logger, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
        #endif

        // Install the local server for `opg://game/...`. This has to happen
        // before the web view is created — WKWebViewConfiguration is copied.
        if let root = Bundle.main.url(forResource: "www", withExtension: nil) {
            let server = BundleSchemeHandler(root: root)
            bundleServer = server
            config.setURLSchemeHandler(server, forURLScheme: BundleSchemeHandler.scheme)
        }

        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self

        // Game surface, not a document: no scrolling, no bounce, no zoom, no
        // swipe-back, no long-press link preview, no inset juggling.
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.scrollView.alwaysBounceVertical = false
        web.scrollView.alwaysBounceHorizontal = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.showsVerticalScrollIndicator = false
        web.scrollView.showsHorizontalScrollIndicator = false
        web.scrollView.minimumZoomScale = 1.0
        web.scrollView.maximumZoomScale = 1.0
        web.scrollView.pinchGestureRecognizer?.isEnabled = false
        web.scrollView.backgroundColor = .opgNight
        web.allowsBackForwardNavigationGestures = false
        web.allowsLinkPreview = false
        web.isOpaque = false
        web.backgroundColor = .opgNight

        #if DEBUG
        if #available(iOS 16.4, *) { web.isInspectable = true }
        #endif

        return web
    }

    private func loadGame() {
        guard let root = Bundle.main.url(forResource: "www", withExtension: nil),
              bundleServer != nil else {
            showFailure("The web build is missing from the app bundle.")
            return
        }
        guard FileManager.default.fileExists(
            atPath: root.appendingPathComponent("index.html").path
        ) else {
            showFailure("www/index.html is missing from the app bundle.")
            return
        }
        webView.load(URLRequest(url: BundleSchemeHandler.entryURL))
    }

    /// Only reachable if the app was built without running `npm run ios:sync`.
    private func showFailure(_ message: String) {
        let label = UILabel()
        label.translatesAutoresizingMaskIntoConstraints = false
        label.numberOfLines = 0
        label.textAlignment = .center
        label.textColor = UIColor(red: 1.0, green: 0.69, blue: 0.23, alpha: 1.0)
        label.font = .monospacedSystemFont(ofSize: 15, weight: .medium)
        label.text = "OPG\n\n\(message)\n\nRun: npm run ios:sync"
        view.addSubview(label)
        NSLayoutConstraint.activate([
            label.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            label.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            label.widthAnchor.constraint(equalTo: view.widthAnchor, multiplier: 0.8),
        ])
    }
}

#if DEBUG
// MARK: - WKScriptMessageHandler (debug console mirror)

extension GameViewController: WKScriptMessageHandler {
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        NSLog("OPG[web] %@", String(describing: message.body))
    }
}
#endif

// MARK: - WKNavigationDelegate

extension GameViewController: WKNavigationDelegate {

    /// The game is a local bundle. Allow file:// and about:blank; hand any real
    /// link to Safari rather than replacing the game with a web page.
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        if url.scheme == BundleSchemeHandler.scheme || url.isFileURL
            || url.absoluteString == "about:blank" {
            decisionHandler(.allow)
            return
        }
        if url.scheme == "http" || url.scheme == "https" {
            UIApplication.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        setNeedsStatusBarAppearanceUpdate()
        setNeedsUpdateOfHomeIndicatorAutoHidden()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        NSLog("OPG: navigation failed — %@", error.localizedDescription)
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        NSLog("OPG: provisional navigation failed — %@", error.localizedDescription)
    }

    /// A crashed web content process would otherwise leave a blank screen.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        NSLog("OPG: web content process terminated — reloading")
        loadGame()
    }
}
