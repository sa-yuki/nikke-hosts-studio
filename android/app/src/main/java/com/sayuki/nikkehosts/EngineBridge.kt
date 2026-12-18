package com.sayuki.nikkehosts

import com.sayuki.nikkehosts.mobile.Engine
import com.sayuki.nikkehosts.mobile.EventSink
import org.json.JSONObject
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.os.Handler
import android.os.Looper
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * WebView ↔ mobile.Engine 的 JSON 桥，与 frontend/api.js 的协议一一对应：
 *
 *   JS  → Native：window.NikkeNative.invoke(requestId, method, reqJSON)
 *   Native → JS：window.__nikkeMobile.resolve(requestId, payloadJSON, errorMessage)
 *   Native → JS：window.__nikkeMobile.event(event, dataJSON)
 *
 * 方法分发规则：
 *   - 移动端本地方法（GetMobileState / StartAccel / StopAccel / ApplyRules / GetRuleHistory
 *     / RollbackRules / GetDnsLog / OpenVpnSettings）由 MobileLocalApi 用 Kotlin 实现；
 *   - 其余方法（GetState / Scan / Cancel / SaveMode …）转给 mobile.Engine.Call；
 *   - setSystemBars(dark) 由前端主题切换调用，用来同步状态栏 / 导航栏图标深浅与 WebView 底色。
 *
 * JavaBridge 线程不能阻塞，所有调用都丢到线程池执行，结果再切回主线程
 * evaluateJavascript。线程池用 cached 而不是单线程：Scan 阻塞期间 Cancel 必须能
 * 从另一个线程立即返回。
 */
class EngineBridge(
    private val engine: Engine,
    private val webView: WebView,
    private val local: MobileLocalApi,
    private val onSystemBars: (Boolean) -> Unit = {},
) : EventSink {

    private val main = Handler(Looper.getMainLooper())
    private val workers: ExecutorService = Executors.newCachedThreadPool()

    @JavascriptInterface
    fun invoke(requestId: Int, method: String, reqJson: String) {
        workers.execute {
            var payload = ""
            var error = ""
            try {
                payload = if (local.handles(method)) {
                    local.call(method, reqJson)
                } else {
                    engine.call(method, reqJson) ?: ""
                }
            } catch (e: Exception) {
                error = e.message ?: e.toString()
            }
            // JSONObject.quote 负责把回包安全转义成 JS 字符串字面量。
            val js = "window.__nikkeMobile && window.__nikkeMobile.resolve(" +
                "$requestId, ${JSONObject.quote(payload)}, ${JSONObject.quote(error)})"
            eval(js)
        }
    }

    /** 前端切换浅色 / 深色主题时调用：同步系统栏图标深浅与 WebView 底色。 */
    @JavascriptInterface
    fun setSystemBars(dark: Boolean) {
        main.post { onSystemBars(dark) }
    }

    /** Go 引擎推送的事件（engine:log / engine:progress 等），来自 Go 协程。 */
    override fun onEvent(event: String?, dataJSON: String?) {
        val js = "window.__nikkeMobile && window.__nikkeMobile.event(" +
            "${JSONObject.quote(event ?: "")}, ${JSONObject.quote(dataJSON ?: "")})"
        eval(js)
    }

    private fun eval(js: String) {
        main.post { webView.evaluateJavascript(js, null) }
    }

    fun shutdown() {
        workers.shutdownNow()
    }
}
