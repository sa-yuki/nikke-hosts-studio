package com.sayuki.nikkehosts

import android.app.PendingIntent
import android.content.Intent
import android.net.VpnService
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/**
 * Android 下拉控制中心快捷开关（Quick Settings Tile）：
 *   - 运行中点击直接停止本地 DNS 加速；
 *   - 已授权且本地有规则时点击直接启动加速；
 *   - 尚未授权或暂无规则时拉起主界面引导完成配置。
 */
class AccelTileService : TileService() {

    override fun onStartListening() {
        super.onStartListening()
        syncTile()
    }

    override fun onClick() {
        super.onClick()
        val running = AccelVpnService.state.running
        if (running) {
            try {
                startService(Intent(this, AccelVpnService::class.java).setAction(AccelVpnService.ACTION_STOP))
            } catch (_: Exception) {
                openApp()
            }
            syncTile(expectedRunning = false)
            return
        }

        val hasConsent = VpnService.prepare(applicationContext) == null
        val hasRules = RuleStore(filesDir).load() != null
        if (!hasConsent || !hasRules) {
            openApp()
            return
        }

        val ctrl = AccelVpnController(applicationContext)
        val fullDevice = AccelVpnService.isFullDevicePreferred(applicationContext)
        val intent = Intent(applicationContext, AccelVpnService::class.java).apply {
            action = AccelVpnService.ACTION_START
            putExtra(AccelVpnService.EXTRA_PER_APP, !fullDevice)
        }
        try {
            startForegroundService(intent)
            syncTile(expectedRunning = true)
        } catch (_: Exception) {
            openApp()
            ctrl.state()
        }
    }

    private fun openApp() {
        val intent = Intent(this, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val pi = PendingIntent.getActivity(
                this,
                0,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            startActivityAndCollapse(pi)
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }

    private fun syncTile(expectedRunning: Boolean? = null) {
        val tile = qsTile ?: return
        val running = expectedRunning ?: AccelVpnService.state.running
        tile.state = if (running) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        tile.label = "NIKKE 加速"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            tile.subtitle = if (running) "运行中" else "未开启"
        }
        tile.updateTile()
    }
}
