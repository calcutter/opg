# The JavaScript bridge is reached by name from the page, never from Kotlin, so
# R8 must not rename or strip it.
-keepclassmembers class com.opg.game.** {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.opg.game.WebViewActivity$NativeBridge { *; }
