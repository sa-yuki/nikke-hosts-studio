# Keep WebView @JavascriptInterface bridge class (public) and methods intact under R8 full mode
-keep public class com.sayuki.nikkehosts.EngineBridge {
    @android.webkit.JavascriptInterface <methods>;
    public void onEvent(java.lang.String, java.lang.String);
}
-keepattributes *Annotation*

# Keep gomobile JNI bindings and callbacks intact
-keep class go.** { *; }
-keep class com.sayuki.nikkehosts.mobile.** { *; }
-dontwarn go.**
-dontwarn com.sayuki.nikkehosts.mobile.**
