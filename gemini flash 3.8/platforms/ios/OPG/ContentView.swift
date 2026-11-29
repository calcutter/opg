import SwiftUI
import WebKit

struct ContentView: View {
    var body: some View {
        GameWebView()
            .edgesIgnoringSafeArea(.all)
            .background(Color.black)
    }
}

struct GameWebView: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never

        // Try local server first (dev/preview), fallback to bundled dist
        if let devURL = URL(string: "http://localhost:3000") {
            let request = URLRequest(url: devURL, timeoutInterval: 3.0)
            webView.load(request)
        } else if let bundleIndex = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "dist") {
            webView.loadFileURL(bundleIndex, allowingReadAccessTo: bundleIndex.deletingLastPathComponent())
        }

        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
