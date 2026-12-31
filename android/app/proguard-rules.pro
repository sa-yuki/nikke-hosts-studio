# Keep WebView @JavascriptInterface bridge methods intact
-keepclassmembers class com.sayuki.nikkehosts.EngineBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes *Annotation*

# Keep gomobile JNI bindings and callbacks intact
-keep class go.** { *; }
-keep class com.sayuki.nikkehosts.mobile.** { *; }
-dontwarn go.**
-dontwarn com.sayuki.nikkehosts.mobile.**
