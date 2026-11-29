package com.opg.game

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

/**
 * OPG — Android shell.
 *
 * A single full-screen [WebView] running the Vite build that
 * `node tools/sync-native.mjs android` copies into `assets/www`.
 *
 * The bundle is served through [WebViewAssetLoader] over
 * `https://appassets.androidplatform.net/www/` rather than
 * `file:///android_asset/`, because a `file://` document gets an opaque origin
 * and the build's `<script type="module">` entry point is fetched with CORS —
 * under `file://` it silently never loads. The https origin also gives the page
 * working `localStorage`, XHR/fetch and ranged media requests.
 */
class WebViewActivity : ComponentActivity() {

    private lateinit var webView: WebView

    private val main = Handler(Looper.getMainLooper())

    private val assetLoader: WebViewAssetLoader by lazy {
        WebViewAssetLoader.Builder()
            .setDomain(ASSET_DOMAIN)
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
    }

    // ---------------------------------------------------------------- lifecycle

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Draw behind the system bars and under a display cutout; the game is
        // meant to fill the glass.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.setBackgroundDrawableResource(R.color.opg_night)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }

        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)

        webView = buildWebView()
        setContentView(
            webView,
            ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )

        installBridge()
        goImmersive()

        if (savedInstanceState == null) {
            webView.loadUrl("https://$ASSET_DOMAIN/www/index.html")
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        // The bars come back after a swipe or a dialog; put them away again.
        if (hasFocus) goImmersive()
    }

    override fun onPause() {
        super.onPause()
        webView.onPause()
        webView.pauseTimers()
    }

    override fun onResume() {
        super.onResume()
        webView.resumeTimers()
        webView.onResume()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }

    // ------------------------------------------------------------------ chrome

    private fun goImmersive() {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.hide(WindowInsetsCompat.Type.systemBars())
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    }

    // ---------------------------------------------------------------- web view

    @SuppressLint("SetJavaScriptEnabled")
    private fun buildWebView(): WebView {
        val web = WebView(this)

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            // WebAudio and any <audio> element must be able to start without a
            // separate tap; the game unlocks audio on its own first input.
            mediaPlaybackRequiresUserGesture = false
            // Everything is served from assets through the loader, so the
            // WebView itself needs no direct file or content access.
            allowFileAccess = false
            allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = false
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = false
            textZoom = 100
            cacheMode = WebSettings.LOAD_NO_CACHE
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }

        web.setBackgroundColor(Color.parseColor("#05070d"))
        web.overScrollMode = View.OVER_SCROLL_NEVER
        web.isVerticalScrollBarEnabled = false
        web.isHorizontalScrollBarEnabled = false
        web.isScrollbarFadingEnabled = false
        web.isHapticFeedbackEnabled = false

        // No text selection / context menu on a game surface.
        web.isLongClickable = false
        web.setOnLongClickListener { true }

        web.webViewClient = object : WebViewClientCompat() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val url = request.url
                if (url.host == ASSET_DOMAIN) return false
                // Anything else is a real link: hand it to the browser.
                if (url.scheme == "http" || url.scheme == "https") {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, url)) }
                }
                return true
            }

            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                // Fallback for WebViews without DOCUMENT_START_SCRIPT: the Java
                // bridge object already exists, this only adds the flag.
                view.evaluateJavascript(BRIDGE_FLAG_JS, null)
            }
        }

        return web
    }

    // ------------------------------------------------------------------ bridge

    /**
     * Exposed to the page as `window.OPG_NATIVE`, which is exactly the shape
     * `src/core/Platform.ts` expects. Android apps may exit, so unlike iOS this
     * shell does provide `quit`, and the in-game menu shows its Quit button.
     *
     * Note: @JavascriptInterface methods arrive on the WebView's JavaBridge
     * thread, so anything touching the window or the activity is posted to the
     * main thread.
     */
    inner class NativeBridge {

        /** The window is always full-screen immersive; just re-assert it. */
        @JavascriptInterface
        fun setFullscreen(on: Boolean) {
            main.post { goImmersive() }
        }

        @JavascriptInterface
        fun isFullscreen(): Boolean = true

        @JavascriptInterface
        fun quit() {
            main.post { finishAndRemoveTask() }
        }
    }

    private fun installBridge() {
        webView.addJavascriptInterface(NativeBridge(), "OPG_NATIVE")

        // Injecting at document start is only needed for the `android: true`
        // flag; the methods above are bound by the WebView itself before any
        // page script runs.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            runCatching {
                WebViewCompat.addDocumentStartJavaScript(
                    webView,
                    BRIDGE_FLAG_JS,
                    setOf("https://$ASSET_DOMAIN")
                )
            }
        }
    }

    private companion object {
        const val ASSET_DOMAIN = "appassets.androidplatform.net"

        /** Marks the bridge as the Android shell. Safe to run more than once. */
        const val BRIDGE_FLAG_JS = "try { window.OPG_NATIVE.android = true; } catch (e) {}"
    }
}
