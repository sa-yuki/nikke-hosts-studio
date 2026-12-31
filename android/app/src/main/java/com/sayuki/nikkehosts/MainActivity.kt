package com.sayuki.nikkehosts

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.AssetManager
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.WindowInsetsController
import android.webkit.ConsoleMessage
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import com.sayuki.nikkehosts.mobile.Engine
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 最小 WebView 壳：把 frontend/ 以本地虚拟 https 源加载起来，注入 NikkeNative 桥，
 * 引擎方法交给 mobile.Engine，移动端本地方法交给 MobileLocalApi（VPN 由 AccelVpnController 驱动）。
 *
 * 页面入口是 frontend/mobile.html（Android 专用移动端界面），桌面端 index.html 不在手机上加载。
 */
class MainActivity : Activity(), VpnConsentHandler {

    private lateinit var webView: WebView
    private lateinit var bridge: EngineBridge
    private lateinit var dnsLog: DnsLog
    private var engine: Engine? = null
    private var pendingConsent: ((Boolean) -> Unit)? = null
    // 用 Any? 保存避免 API 26–32 设备类校验阶段加载 API 33 的 OnBackInvokedCallback
    private var backCallback: Any? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val eng = Engine(filesDir.absolutePath)
        engine = eng

        // 与 AccelVpnService 里的 DnsProxy 共用同一份拦截日志
        dnsLog = sharedDnsLog
        val localApi = MobileLocalApi(
            context = applicationContext,
            store = RuleStore(filesDir),
            dnsLog = dnsLog,
            vpn = AccelVpnController(this, consentHandler = this),
            filesDir = filesDir,
        )

        val initialDark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
        webView = WebView(this)
        setContentView(webView)
        applySystemBars(initialDark)

        bridge = EngineBridge(eng, webView, localApi) { dark -> applySystemBars(dark) }
        eng.setSink(bridge)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true // 主题偏好存在 localStorage
            allowFileAccess = false
            allowContentAccess = false
            builtInZoomControls = false
            displayZoomControls = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        webView.webViewClient = LocalAssetClient()
        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
                if (consoleMessage.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    Log.e(
                        TAG,
                        "WebView console error (${consoleMessage.sourceId()}:${consoleMessage.lineNumber()}): ${consoleMessage.message()}",
                    )
                }
                return super.onConsoleMessage(consoleMessage)
            }
        }
        // 注入对象名必须与 frontend/src/shared/api/bridge.js 里的 window.NikkeNative 一致。
        webView.addJavascriptInterface(bridge, "NikkeNative")
        webView.loadUrl("https://$ASSET_HOST/mobile.html")

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val cb = OnBackInvokedCallback { handleBackNavigation() }
            backCallback = cb
            onBackInvokedDispatcher.registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                cb,
            )
        }

        requestNotificationPermissionIfNeeded()
    }

    /**
     * 主题同步：状态栏 / 导航栏图标深浅跟随页面主题（Android 15 强制 edge-to-edge，
     * 页面内容会延伸到系统栏下方，深色主题下需要把图标改成浅色），同时同步 WebView 底色避免闪白。
     */
    @Suppress("DEPRECATION")
    private fun applySystemBars(dark: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (dark) 0 else mask, mask)
        } else {
            window.decorView.systemUiVisibility = if (dark) 0 else (
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
                )
        }
        // 与 frontend/src/styles/tokens.css 的 --ui-canvas（#0d0f14 / #f6f7f9）保持一致
        webView.setBackgroundColor(if (dark) Color.rgb(13, 15, 20) else Color.rgb(246, 247, 249))
    }

    private fun handleBackNavigation() {
        val js = "(function(){try{return window.__nikkeBack?!!window.__nikkeBack():false}catch(e){return false}})()"
        webView.evaluateJavascript(js) { result ->
            if (result != "true") {
                finish()
            }
        }
    }

    /**
     * 系统返回键（API 26–32 回退路径；API 33+ 走 OnBackInvokedCallback）：
     * 先交给页面处理（关闭弹层 → 退出子页 → 回到「加速」Tab），页面返回 false 时才退出 Activity。
     */
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        handleBackNavigation()
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) webView.onResume()
    }

    override fun onPause() {
        if (::webView.isInitialized) webView.onPause()
        super.onPause()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (::webView.isInitialized) {
            val isDark = (newConfig.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
            applySystemBars(isDark)
        }
    }

    override fun onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            (backCallback as? OnBackInvokedCallback)?.let {
                onBackInvokedDispatcher.unregisterOnBackInvokedCallback(it)
            }
            backCallback = null
        }
        val prevConsent = pendingConsent
        pendingConsent = null
        prevConsent?.invoke(false)

        bridge.shutdown()
        engine?.close()
        engine = null
        webView.removeJavascriptInterface("NikkeNative")
        webView.destroy()
        super.onDestroy()
    }

    // ---------- VPN 授权（StartAccel 在工作线程里调用，这里阻塞等待用户在系统弹窗选择） ----------

    override fun requestConsent(consentIntent: Intent, timeoutMs: Long): Boolean {
        val latch = CountDownLatch(1)
        val granted = AtomicBoolean(false)
        runOnUiThread {
            if (isFinishing || isDestroyed) {
                latch.countDown()
                return@runOnUiThread
            }
            // 若存在未完成的上一次授权回调，先以 false 释放避免旧工作线程干等 60s
            pendingConsent?.invoke(false)
            pendingConsent = { ok ->
                granted.set(ok)
                latch.countDown()
            }
            try {
                @Suppress("DEPRECATION")
                startActivityForResult(consentIntent, REQ_VPN_CONSENT)
            } catch (e: Exception) {
                pendingConsent = null
                latch.countDown()
            }
        }
        return try {
            if (!latch.await(timeoutMs, TimeUnit.MILLISECONDS)) {
                runOnUiThread { pendingConsent = null }
                false
            } else {
                granted.get()
            }
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt()
            false
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_VPN_CONSENT) {
            val cb = pendingConsent
            pendingConsent = null
            cb?.invoke(resultCode == RESULT_OK)
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_POST_NOTIFICATIONS)
        }
    }

    /**
     * 本地资源通过虚拟 https 源提供：
     *   - 避免 file:// 下 ES Modules 被 CORS 拦截；
     *   - 禁止特权 WebView（暴露 NikkeNative）发起任何非本地源的外链子资源请求；
     *   - APK 内的 assets/frontend/ 由 Gradle syncFrontendAssets 从 frontend/dist-mobile/ 同步。
     */
    private inner class LocalAssetClient : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
            val uri = request.url
            if (uri.scheme != "https" || uri.host != ASSET_HOST) {
                Log.w(TAG, "Blocked non-local WebView request: $uri")
                return forbidden()
            }
            val path = uri.path?.trimStart('/').orEmpty()
            if (path.isEmpty() || path.contains("..") || path.contains("\\")) {
                Log.w(TAG, "Rejected invalid local asset path: $uri")
                return notFound()
            }
            return try {
                val stream = assets.open("frontend/$path", AssetManager.ACCESS_STREAMING)
                WebResourceResponse(mimeOf(path), if (isText(path)) "utf-8" else null, stream)
            } catch (e: IOException) {
                Log.e(TAG, "Missing local frontend asset: frontend/$path", e)
                notFound()
            }
        }

        override fun onReceivedHttpError(
            view: WebView,
            request: WebResourceRequest,
            errorResponse: WebResourceResponse,
        ) {
            Log.e(TAG, "WebView HTTP ${errorResponse.statusCode} for ${request.url}")
        }

        override fun onReceivedError(
            view: WebView,
            request: WebResourceRequest,
            error: WebResourceError,
        ) {
            Log.e(TAG, "WebView load error (${error.errorCode}: ${error.description}) for ${request.url}")
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            if (uri.scheme == "https" && uri.host == ASSET_HOST) return false
            if (request.isForMainFrame && (uri.scheme == "https" || uri.scheme == "http")) {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                } catch (_: Exception) {
                    // 无可用浏览器时安全忽略
                }
            }
            return true
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (!isFinishing && !isDestroyed) {
                recreate()
            }
            return true
        }
    }

    private fun forbidden(): WebResourceResponse {
        return WebResourceResponse(
            "text/plain",
            "utf-8",
            403,
            "Forbidden",
            emptyMap<String, String>(),
            ByteArrayInputStream(ByteArray(0)),
        )
    }

    private fun notFound(): WebResourceResponse {
        return WebResourceResponse(
            "text/plain",
            "utf-8",
            404,
            "Not Found",
            emptyMap<String, String>(),
            ByteArrayInputStream(ByteArray(0)),
        )
    }

    private fun extOf(path: String): String = path.substringAfterLast('.', "").lowercase()

    private fun mimeOf(path: String): String = when (extOf(path)) {
        "html", "htm" -> "text/html"
        "js", "mjs" -> "text/javascript"
        "css" -> "text/css"
        "json" -> "application/json"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        "svg" -> "image/svg+xml"
        "ico" -> "image/x-icon"
        "woff2" -> "font/woff2"
        "ttf" -> "font/ttf"
        "otf" -> "font/otf"
        "wasm" -> "application/wasm"
        "txt" -> "text/plain"
        else -> "application/octet-stream"
    }

    private fun isText(path: String): Boolean {
        return when (extOf(path)) {
            "html", "htm", "js", "mjs", "css", "json", "svg", "txt" -> true
            else -> false
        }
    }

    companion object {
        private const val TAG = "NikkeMainActivity"
        private const val ASSET_HOST = "appassets.androidplatform.net"
        private const val REQ_VPN_CONSENT = 1001
        private const val REQ_POST_NOTIFICATIONS = 1002
    }
}
