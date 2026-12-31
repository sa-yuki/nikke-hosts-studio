package com.sayuki.nikkehosts

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.VpnService

/**
 * Activity 侧 VPN 授权入口：在 UI 线程启动系统授权页并回传结果
 * （VpnService.prepare 返回的 Intent 必须用 startActivityForResult 启动）。
 */
interface VpnConsentHandler {
    /** 阻塞等待用户选择，最多 timeoutMs 毫秒；返回是否授权成功。 */
    fun requestConsent(consentIntent: Intent, timeoutMs: Long): Boolean
}

/**
 * 真实的 VpnController：负责 VPN 授权、目标应用探测、启动 / 停止 AccelVpnService。
 * 与 Service 同进程，状态直接读取 AccelVpnService.state。
 */
class AccelVpnController(
    context: Context,
    private val consentHandler: VpnConsentHandler? = null,
    private val consentTimeoutMs: Long = 60_000,
) : VpnController {

    private val appContext: Context = context.applicationContext
    private val opLock = Any()

    override fun ensureConsent() {
        synchronized(opLock) {
            if (AccelVpnService.state.running) return
            val consent = VpnService.prepare(appContext)
            if (consent != null) {
                val handler = consentHandler ?: throw IllegalStateException("需要先授予 VPN 权限")
                if (!handler.requestConsent(consent, consentTimeoutMs)) {
                    throw IllegalStateException("未授予 VPN 权限，已取消加速")
                }
            }
        }
    }

    override fun start(): VpnState {
        synchronized(opLock) {
            // 已有服务在运行：只热加载规则，不重建 TUN
            if (AccelVpnService.state.running) {
                AccelVpnService.reloadActiveRules()
                return state()
            }
            ensureConsent()
            val target = detectTargetPackage()
            val fullDevice = AccelVpnService.isFullDevicePreferred(appContext)
            val perApp = !fullDevice && target != null
            AccelVpnService.clearLastError()
            val intent = Intent(appContext, AccelVpnService::class.java).apply {
                action = AccelVpnService.ACTION_START
                putExtra(AccelVpnService.EXTRA_PER_APP, perApp)
                putExtra(AccelVpnService.EXTRA_TARGET_PACKAGE, target)
            }
            appContext.startForegroundService(intent)
            return awaitStart()
        }
    }

    override fun stop(): VpnState {
        synchronized(opLock) {
            val current = AccelVpnService.state
            if (!current.running) return current.copy(available = true)
            val intent = Intent(appContext, AccelVpnService::class.java).setAction(AccelVpnService.ACTION_STOP)
            try {
                appContext.startService(intent)
            } catch (_: IllegalStateException) {
                // 后台限制下若服务已由系统销毁，直接读取最新状态
                return AccelVpnService.state.copy(available = true)
            }
            val deadline = System.currentTimeMillis() + STOP_TIMEOUT_MS
            while (System.currentTimeMillis() < deadline) {
                val st = AccelVpnService.state
                if (!st.running) return st.copy(available = true)
                Thread.sleep(POLL_MS)
            }
            return AccelVpnService.state.copy(available = true)
        }
    }

    override fun state(): VpnState = AccelVpnService.state.copy(
        available = true,
        fullDevice = AccelVpnService.isFullDevicePreferred(appContext),
    )

    override fun setFullDevice(fullDevice: Boolean): VpnState {
        synchronized(opLock) {
            AccelVpnService.setFullDevicePreferred(appContext, fullDevice)
            return state()
        }
    }

    override fun reload(): VpnState {
        AccelVpnService.reloadActiveRules()
        return state()
    }

    private fun awaitStart(): VpnState {
        val deadline = System.currentTimeMillis() + START_TIMEOUT_MS
        while (System.currentTimeMillis() < deadline) {
            val st = AccelVpnService.state
            if (st.running) return st.copy(available = true)
            val err = AccelVpnService.lastError
            if (err != null) throw IllegalStateException(err)
            Thread.sleep(POLL_MS)
        }
        throw IllegalStateException("等待 VPN 启动超时，请重试")
    }

    /** 探测已安装的目标游戏包名；找不到返回 null（走全机 DNS 模式）。 */
    private fun detectTargetPackage(): String? {
        val pm = appContext.packageManager
        for (pkg in TARGET_PACKAGES) {
            try {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(pkg, 0)
                return pkg
            } catch (e: PackageManager.NameNotFoundException) {
                // 尝试下一个候选
            }
        }
        return null
    }

    companion object {
        private const val START_TIMEOUT_MS = 5_000L
        private const val STOP_TIMEOUT_MS = 3_000L
        private const val POLL_MS = 40L

        /** 目标游戏包名候选（对应 AndroidManifest 的 <queries>）；国际服主包待真机确认后可增补。 */
        private val TARGET_PACKAGES = listOf(
            "com.proximabeta.nikke",
            "com.proximabeta.nikke.gp",
        )
    }
}
