package com.sayuki.nikkehosts

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import android.system.OsConstants
import android.util.Log
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicReference

/**
 * 本地 DNS 加速服务：
 *
 *   - 只把虚拟 DNS（10.111.222.2/32）加进 VPN 路由，其它流量不经过 TUN；
 *   - 默认 per-app 模式只放行目标游戏，其余 App 完全不受影响；
 *     用户可在设置里切换「全机 DNS 模式」（addDisallowedApplication 排除自身，避免回环），
 *     找不到目标游戏时也会自动退化为全机 DNS 模式；
 *   - DnsProxy 读取 TUN 中的 DNS 查询，规则内域名返回推荐 IP，其余转发底层网络 DNS；
 *   - 前台服务常驻通知（含「停止」动作），状态写入 companion.state 供 VpnController 读取。
 */
class AccelVpnService : VpnService() {

    private var tun: ParcelFileDescriptor? = null

    @Volatile
    private var proxy: DnsProxy? = null
    private var lastStartId: Int = 0
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private val physicalNetworks = ConcurrentHashMap<Network, LinkProperties>()
    private val cachedUpstreams = AtomicReference<List<String>>(FALLBACK_UPSTREAMS)

    override fun onCreate() {
        super.onCreate()
        instance = this
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        lastStartId = startId
        when (intent?.action) {
            ACTION_STOP -> {
                stopVpn("已停止")
                return START_NOT_STICKY
            }
            ACTION_START, null -> {
                if (state.running) {
                    // Android 8+ 要求每次 startForegroundService 都调用 startForeground
                    startForegroundCompat(buildNotification(state.message.ifBlank { "加速运行中" }))
                    reloadActiveRules()
                    return START_STICKY
                }
                val prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                // intent 为 null（系统重建 / 始终开启 VPN）时沿用上次配置；
                // 用户偏好全机 DNS 模式时按偏好走全机模式。
                val perApp = intent?.getBooleanExtra(EXTRA_PER_APP, true)
                    ?: !isFullDevicePreferred(this)
                val target = intent?.getStringExtra(EXTRA_TARGET_PACKAGE)
                    ?: prefs.getString(PREF_TARGET_PACKAGE, null)
                startForegroundCompat(buildNotification("正在启动加速…"))
                return try {
                    startVpn(perApp, target)
                    START_STICKY
                } catch (e: Exception) {
                    Log.w(TAG, "startVpn failed", e)
                    fail("启动加速失败：${e.message ?: e}")
                    START_NOT_STICKY
                }
            }
            else -> return START_NOT_STICKY
        }
    }

    override fun onRevoke() {
        stopVpn("VPN 已停用或被其他 VPN 取代")
        super.onRevoke()
    }

    override fun onDestroy() {
        stopVpn("已停止")
        if (instance === this) instance = null
        super.onDestroy()
    }

    private fun startVpn(perApp: Boolean, targetPackage: String?) {
        lastError = null
        var usePerApp = perApp && !targetPackage.isNullOrBlank()
        var effectiveTarget = targetPackage

        val builder = Builder()
            .setSession("NIKKE Hosts Studio")
            .setMtu(MTU)
            .addAddress(VPN_ADDRESS, VPN_PREFIX)
            .addDnsServer(DNS_ADDRESS)
            .addRoute(DNS_ADDRESS, 32)
            // 显式放行 IPv6 地址族走底层物理网络（fallthrough）：
            // 否则 Android Vpn.java 会因未配置 IPv6 路由而注入 ::/0 RTN_UNREACHABLE，
            // 导致游戏内 getaddrinfo(AI_ADDRCONFIG) 跳过 AAAA 查询，且所有 IPv6 建连直接 ENETUNREACH。
            .allowFamily(OsConstants.AF_INET6)
            .setBlocking(true)
        if (usePerApp) {
            try {
                builder.addAllowedApplication(effectiveTarget!!)
            } catch (e: PackageManager.NameNotFoundException) {
                // 目标游戏已被卸载（例如系统 START_STICKY 重启）：退化为全机 DNS 并排除自身，避免崩溃
                Log.w(TAG, "target package uninstalled, falling back to full-device DNS: $effectiveTarget", e)
                usePerApp = false
                effectiveTarget = null
                builder.addDisallowedApplication(packageName)
            }
        } else {
            // 全机模式：排除本应用，避免引擎探测与上游 DNS 查询回环
            builder.addDisallowedApplication(packageName)
        }

        val pfd = builder.establish()
            ?: throw IllegalStateException("建立 VPN 接口失败（可能已有其他 VPN 在运行）")
        registerUpstreamMonitor()
        val input = FileInputStream(pfd.fileDescriptor)
        val output = FileOutputStream(pfd.fileDescriptor)
        val dProxy = DnsProxy(
            input = input,
            output = output,
            store = RuleStore(filesDir),
            dnsLog = sharedDnsLog,
            upstreamProvider = { cachedUpstreams.get() },
            protectSocket = { socket -> this@AccelVpnService.protect(socket) },
            protectTcpSocket = { socket -> this@AccelVpnService.protect(socket) },
        )
        tun = pfd
        proxy = dProxy
        dProxy.start()

        val editor = getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit()
        editor.putBoolean(PREF_PER_APP, usePerApp)
        if (usePerApp) editor.putString(PREF_TARGET_PACKAGE, effectiveTarget) else editor.remove(PREF_TARGET_PACKAGE)
        editor.apply()

        state = VpnState(
            running = true,
            available = true,
            targetPackage = if (usePerApp) effectiveTarget else null,
            perApp = usePerApp,
            startedAt = LocalDateTime.now().format(START_TIME_FMT),
            message = if (usePerApp) "已接管 $effectiveTarget 的 DNS 查询" else "全机 DNS 模式（已排除本应用）",
            fullDevice = isFullDevicePreferred(this),
        )
        updateNotification()
    }

    private fun stopVpn(reason: String) {
        val hadSomething = proxy != null || tun != null || state.running
        unregisterUpstreamMonitor()
        try {
            proxy?.stop()
        } catch (e: Exception) {
            Log.w(TAG, "proxy stop", e)
        }
        proxy = null
        try {
            // 关闭 TUN 解除 DnsProxy 读线程阻塞
            tun?.close()
        } catch (e: Exception) {
            Log.w(TAG, "tun close", e)
        }
        tun = null
        if (hadSomething) {
            state = VpnState(
                running = false,
                available = true,
                targetPackage = null,
                perApp = true,
                startedAt = null,
                message = reason,
                fullDevice = isFullDevicePreferred(this),
            )
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        if (lastStartId > 0) stopSelf(lastStartId) else stopSelf()
    }

    private fun fail(message: String) {
        lastError = message
        stopVpn(message)
        state = VpnState(
            running = false,
            available = true,
            message = message,
            fullDevice = isFullDevicePreferred(this),
        )
    }

    private fun registerUpstreamMonitor() {
        unregisterUpstreamMonitor()
        physicalNetworks.clear()
        refreshCachedUpstreams(null)
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
            .build()
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                cm.getLinkProperties(network)?.let { physicalNetworks[network] = it }
                syncUnderlyingAndUpstreams(network)
            }

            override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
                if (networkCapabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return
                cm.getLinkProperties(network)?.let { physicalNetworks[network] = it }
                syncUnderlyingAndUpstreams(network)
            }

            override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) {
                physicalNetworks[network] = linkProperties
                syncUnderlyingAndUpstreams(network)
            }

            override fun onLost(network: Network) {
                physicalNetworks.remove(network)
                syncUnderlyingAndUpstreams(null)
            }
        }
        try {
            cm.registerNetworkCallback(request, cb)
            networkCallback = cb
        } catch (e: Exception) {
            Log.w(TAG, "registerNetworkCallback failed", e)
        }
    }

    private fun unregisterUpstreamMonitor() {
        val cb = networkCallback ?: return
        networkCallback = null
        physicalNetworks.clear()
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        try {
            cm.unregisterNetworkCallback(cb)
        } catch (_: Exception) {
        }
    }

    private fun syncUnderlyingAndUpstreams(preferred: Network?) {
        val nets = ArrayList<Network>(physicalNetworks.size)
        if (preferred != null && physicalNetworks.containsKey(preferred)) {
            nets.add(preferred)
        }
        for (net in physicalNetworks.keys) {
            if (net != preferred) nets.add(net)
        }
        try {
            setUnderlyingNetworks(if (nets.isEmpty()) null else nets.toTypedArray())
        } catch (_: Exception) {
        }
        refreshCachedUpstreams(preferred)
    }

    private fun refreshCachedUpstreams(preferred: Network?) {
        val v4 = LinkedHashSet<String>()
        val v6 = LinkedHashSet<String>()
        if (preferred != null) {
            physicalNetworks[preferred]?.let { collectUpstreams(it, v4, v6) }
        }
        for ((net, lp) in physicalNetworks) {
            if (net == preferred) continue
            collectUpstreams(lp, v4, v6)
        }
        if (v4.isEmpty() && v6.isEmpty()) {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            if (cm != null) {
                val candidates = LinkedHashSet<Network>()
                if (preferred != null) candidates.add(preferred)
                cm.activeNetwork?.let { candidates.add(it) }
                for (net in candidates) {
                    val caps = cm.getNetworkCapabilities(net) ?: continue
                    if (caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue
                    if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) continue
                    val lp = cm.getLinkProperties(net) ?: continue
                    collectUpstreams(lp, v4, v6)
                }
            }
        }
        val merged = ArrayList<String>(v4.size + v6.size)
        merged.addAll(v4)
        merged.addAll(v6)
        if (merged.isEmpty()) merged.addAll(FALLBACK_UPSTREAMS)
        cachedUpstreams.set(merged)
    }

    private fun collectUpstreams(lp: LinkProperties, v4: MutableSet<String>, v6: MutableSet<String>) {
        for (addr in lp.dnsServers) {
            if (!isUsableUpstream(addr)) continue
            val host = addr.hostAddress ?: continue
            if (host.isBlank() || host == DNS_ADDRESS) continue
            if (addr is Inet4Address) v4.add(host) else if (addr is Inet6Address) v6.add(host)
        }
    }

    private fun isUsableUpstream(addr: InetAddress): Boolean {
        if (addr.isAnyLocalAddress || addr.isLoopbackAddress || addr.isMulticastAddress || addr.isLinkLocalAddress) {
            return false
        }
        // 排除已废弃的 IPv6 站点本地 DNS（fec0::/10）
        if (addr is Inet6Address) {
            val b = addr.address
            if (b.size == 16 && (b[0].toInt() and 0xFF) == 0xFE && (b[1].toInt() and 0xC0) == 0xC0) {
                return false
            }
        }
        return true
    }

    // ---------- 通知 ----------

    private fun ensureChannel() {
        val nm = getSystemService(NotificationManager::class.java) ?: return
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(CHANNEL_ID, "加速状态", NotificationManager.IMPORTANCE_LOW)
        channel.description = "NIKKE Hosts Studio 本地 DNS 加速运行状态"
        channel.setShowBadge(false)
        nm.createNotificationChannel(channel)
    }

    private fun buildNotification(text: String): Notification {
        ensureChannel()
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, AccelVpnService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val stopAction = Notification.Action.Builder(
            Icon.createWithResource(this, android.R.drawable.ic_menu_close_clear_cancel),
            "停止",
            stopIntent,
        ).build()
        val builder = Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("NIKKE 加速运行中")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openIntent)
            .addAction(stopAction)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        }
        return builder.build()
    }

    private fun updateNotification() {
        val nm = getSystemService(NotificationManager::class.java) ?: return
        nm.notify(NOTIF_ID, buildNotification(state.message.ifBlank { "加速运行中" }))
    }

    private fun startForegroundCompat(notif: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIF_ID, notif)
        }
    }

    companion object {
        const val ACTION_START = "com.sayuki.nikkehosts.action.START"
        const val ACTION_STOP = "com.sayuki.nikkehosts.action.STOP"
        const val EXTRA_PER_APP = "per_app"
        const val EXTRA_TARGET_PACKAGE = "target_package"

        const val VPN_ADDRESS = "10.111.222.1"
        const val VPN_PREFIX = 24
        const val DNS_ADDRESS = "10.111.222.2"

        private const val TAG = "AccelVpnService"
        private const val CHANNEL_ID = "accel"
        private const val NOTIF_ID = 1001
        private const val PREFS_NAME = "accel_vpn"
        private const val PREF_PER_APP = "per_app"
        private const val PREF_TARGET_PACKAGE = "target_package"
        private const val PREF_FULL_DEVICE = "full_device_dns"
        private const val MTU = 1500

        /** 用户是否选择「全机 DNS 模式」（接管全机 DNS，但排除本应用自身）。 */
        fun isFullDevicePreferred(context: Context): Boolean =
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getBoolean(PREF_FULL_DEVICE, false)

        /** 保存「全机 DNS 模式」偏好；下次启动加速时生效。 */
        fun setFullDevicePreferred(context: Context, enabled: Boolean) {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putBoolean(PREF_FULL_DEVICE, enabled).apply()
        }

        /** 底层网络取不到 DNS 时的兜底上游 */
        private val FALLBACK_UPSTREAMS = listOf("223.5.5.5", "119.29.29.29", "8.8.8.8", "1.1.1.1")
        private val START_TIME_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss", Locale.ROOT)

        @Volatile
        var state: VpnState = VpnState(running = false, available = true, message = "加速未运行")
            private set

        @Volatile
        var lastError: String? = null
            private set

        @Volatile
        private var instance: AccelVpnService? = null

        fun clearLastError() {
            lastError = null
        }

        /** 规则变更后让运行中的 DnsProxy 重新加载 vpn-rules.json，不断开 TUN。 */
        fun reloadActiveRules() {
            instance?.proxy?.reloadRules()
        }
    }
}
