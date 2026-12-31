package com.sayuki.nikkehosts

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** 本地方法的业务错误：message 会原样回传给前端（__nikkeMobile.resolve 的 errorMessage）。 */
class LocalApiException(message: String) : Exception(message)

/**
 * 移动端本地方法：不经 Go 引擎，由 Kotlin 直接实现，EngineBridge.invoke 按方法名分发。
 *
 *   GetMobileState     VPN 状态、当前规则、历史数量、最近 DNS 拦截日志、apply-log 尾部
 *   StartAccel         写入规则 + 快照 + 启动 VPN（经 VpnController）
 *   StopAccel          停止 VPN
 *   ApplyRules         写入规则 + 快照 + 热加载（不重启 VPN）
 *   GetRuleHistory     历史快照列表
 *   RollbackRules      回滚到指定快照 + 热加载
 *   GetDnsLog          最近 DNS 拦截日志
 *   OpenVpnSettings    打开系统 VPN 设置页
 *   SetDnsMode         切换 DNS 接管范围（仅目标游戏 / 全机 DNS 模式），下次启用加速生效
 */
class MobileLocalApi(
    private val context: Context,
    private val store: RuleStore,
    private val dnsLog: DnsLog,
    private val vpn: VpnController?,
    private val filesDir: File,
) {

    fun handles(method: String): Boolean = method in LOCAL_METHODS

    /** 执行本地方法并返回 JSON 字符串；出错抛异常，由 EngineBridge 捕获后转为 errorMessage。 */
    fun call(method: String, reqJson: String): String = when (method) {
        "GetMobileState" -> stateJson().toString()
        "StartAccel" -> startAccel(reqJson)
        "StopAccel" -> stopAccel()
        "ApplyRules" -> applyRules(reqJson)
        "GetRuleHistory" -> historyJson()
        "RollbackRules" -> rollbackRules(reqJson)
        "GetDnsLog" -> dnsLogJson(reqJson)
        "OpenVpnSettings" -> openVpnSettings()
        "SetDnsMode" -> setDnsMode(reqJson)
        else -> throw LocalApiException("未知的移动端本地方法: $method")
    }

    // ---------- 状态 ----------

    private fun stateJson(): JSONObject {
        val root = JSONObject()
        root.put("vpn", vpnJson())
        root.put("rules", rulesJson())
        root.put("historyCount", store.historyCount())
        root.put("dnsLog", dnsLogArray(STATE_DNS_LOG_LIMIT))
        root.put("applyLogTail", JSONArray(store.tailLog(STATE_APPLY_LOG_LIMIT)))
        root.put("paths", JSONObject().put("base", filesDir.absolutePath))
        return root
    }

    private fun vpnJson(): JSONObject {
        val st = vpn?.state() ?: UNAVAILABLE_VPN
        val (privateDnsActive, privateDnsServer) = detectPrivateDns()
        val ignoringBattery = isIgnoringBatteryOptimizations()
        return JSONObject().apply {
            put("running", st.running)
            put("available", st.available)
            put("targetPackage", st.targetPackage ?: JSONObject.NULL)
            put("perApp", st.perApp)
            put("fullDevice", st.fullDevice)
            put("startedAt", st.startedAt ?: JSONObject.NULL)
            put("message", st.message)
            put("privateDnsActive", privateDnsActive)
            if (!privateDnsServer.isNullOrBlank()) put("privateDnsServer", privateDnsServer)
            put("ignoringBatteryOptimizations", ignoringBattery)
        }
    }

    private fun detectPrivateDns(): Pair<Boolean, String?> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false to null
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return false to null
            val nets = cm.allNetworks
            for (net in nets) {
                val caps = cm.getNetworkCapabilities(net) ?: continue
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue
                if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) continue
                val lp = cm.getLinkProperties(net) ?: continue
                if (lp.isPrivateDnsActive) {
                    return true to lp.privateDnsServerName
                }
            }
            false to null
        } catch (_: Exception) {
            false to null
        }
    }

    private fun isIgnoringBatteryOptimizations(): Boolean {
        return try {
            val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return true
            pm.isIgnoringBatteryOptimizations(context.packageName)
        } catch (_: Exception) {
            true
        }
    }

    private fun rulesJson(): JSONObject {
        val set = store.load()
        if (set == null) {
            return JSONObject().apply {
                put("present", false)
                put("mode", "")
                put("generatedAt", "")
                put("ruleCount", 0)
                put("ipCount", 0)
                put("rules", JSONArray())
            }
        }
        return JSONObject().apply {
            put("present", true)
            put("mode", set.mode)
            put("generatedAt", set.generatedAt)
            put("ruleCount", set.rules.size)
            put("ipCount", set.rules.sumOf { it.ips.size })
            put("rules", rulesArray(set.rules))
        }
    }

    // ---------- 规则写入 / 加速启停 ----------

    private fun applyRules(reqJson: String): String {
        val parsed = store.parsePayload(reqJson)
        val saved = store.save(parsed.rules, parsed.mode)
        val reloadNote = reloadVpn()
        val summary = summaryOf(saved.set)
        store.appendLog(listOf("规则已更新：$summary（快照 ${saved.snapshotId}）", reloadNote))
        return JSONObject().apply {
            put("ok", true)
            put("snapshotId", saved.snapshotId)
            put("message", "已更新 ${saved.set.rules.size} 个域名的规则")
            put("reload", reloadNote)
            put("state", stateJson())
        }.toString()
    }

    private fun startAccel(reqJson: String): String {
        val ctrl = vpn ?: throw LocalApiException("VPN 加速服务尚未接入")
        val parsed = store.parsePayload(reqJson)
        // 先完成系统 VPN 授权再落盘规则和快照，避免用户点取消时产生脏规则与重复历史。
        try {
            ctrl.ensureConsent()
        } catch (e: Exception) {
            throw LocalApiException("启动加速失败：${e.message ?: e}")
        }
        val saved = store.save(parsed.rules, parsed.mode)
        val st = try {
            ctrl.start()
        } catch (e: Exception) {
            store.appendLog(listOf("启动加速失败：${e.message ?: e}（快照 ${saved.snapshotId}）"))
            throw LocalApiException("启动加速失败：${e.message ?: e}")
        }
        val summary = summaryOf(saved.set)
        store.appendLog(listOf(
            "启用加速：$summary（快照 ${saved.snapshotId}）",
            "目标应用：${st.targetPackage ?: "全机 DNS 模式"}；状态：${if (st.running) "运行中" else "未运行"}" +
                (if (st.message.isNotBlank()) "（${st.message}）" else ""),
        ))
        return JSONObject().apply {
            put("ok", st.running)
            put("started", st.running)
            put("snapshotId", saved.snapshotId)
            put("message", if (st.running) "加速已启用" else st.message.ifBlank { "加速未启动" })
            put("state", stateJson())
        }.toString()
    }

    private fun stopAccel(): String {
        val wasRunning = (vpn?.state() ?: UNAVAILABLE_VPN).running
        try {
            vpn?.stop()
        } catch (e: Exception) {
            throw LocalApiException("停止加速失败：${e.message ?: e}")
        }
        if (wasRunning) store.appendLog(listOf("已停止加速"))
        return JSONObject().apply {
            put("ok", true)
            put("message", if (wasRunning) "已停止加速" else "加速未运行")
            put("state", stateJson())
        }.toString()
    }

    // ---------- 历史与回滚 ----------

    private fun historyJson(): String {
        return JSONObject().apply {
            put("history", JSONArray(store.history()))
            put("max", HISTORY_LIMIT)
        }.toString()
    }

    private fun rollbackRules(reqJson: String): String {
        val id = parseId(reqJson)
        val set = try {
            store.rollback(id)
        } catch (e: IllegalArgumentException) {
            throw LocalApiException(e.message ?: "回滚失败")
        }
        val reloadNote = reloadVpn()
        store.appendLog(listOf("规则已回滚到快照 $id（${summaryOf(set)}）", reloadNote))
        return JSONObject().apply {
            put("ok", true)
            put("snapshotId", id)
            put("message", "已回滚到 $id")
            put("reload", reloadNote)
            put("state", stateJson())
        }.toString()
    }

    // ---------- DNS 日志与系统设置 ----------

    private fun dnsLogJson(reqJson: String): String {
        var limit = DEFAULT_DNS_LOG_LIMIT
        if (reqJson.isNotBlank()) {
            try {
                limit = JSONObject(reqJson).optInt("limit", limit).coerceIn(1, MAX_DNS_LOG_LIMIT)
            } catch (e: Exception) {
                // 非法参数忽略，用默认值
            }
        }
        return JSONObject().put("entries", dnsLogArray(limit)).toString()
    }

    private fun openVpnSettings(): String {
        val actions = listOf(Settings.ACTION_VPN_SETTINGS, Settings.ACTION_WIRELESS_SETTINGS)
        for (action in actions) {
            try {
                context.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                return JSONObject().put("ok", true).toString()
            } catch (e: ActivityNotFoundException) {
                // 尝试下一个入口
            } catch (e: SecurityException) {
                // 个别 ROM 限制，尝试下一个入口
            }
        }
        throw LocalApiException("找不到系统 VPN 设置页面")
    }

    /** 切换 DNS 接管范围：{"fullDevice":true} 为全机 DNS 模式，false 为仅目标游戏；下次启用加速生效。 */
    private fun setDnsMode(reqJson: String): String {
        val ctrl = vpn ?: throw LocalApiException("VPN 加速服务尚未接入")
        val enabled = try {
            JSONObject(reqJson).optBoolean("fullDevice", false)
        } catch (e: Exception) {
            throw LocalApiException("参数不是有效 JSON")
        }
        val st = ctrl.setFullDevice(enabled)
        val label = if (enabled) "全机 DNS 模式（已排除本应用）" else "仅目标游戏"
        val runningNote = if (st.running) "；当前加速运行中，需停止后重新启用生效" else ""
        store.appendLog(listOf("DNS 接管范围已切换为：$label$runningNote"))
        return JSONObject().apply {
            put("ok", true)
            put("fullDevice", enabled)
            put("message", "已切换为「$label」" + if (st.running) "，重新启用加速后生效" else "")
            put("state", stateJson())
        }.toString()
    }

    // ---------- 辅助 ----------

    /** 规则变更后通知 VPN 热加载，返回可展示的说明文案；失败不抛错。 */
    private fun reloadVpn(): String {
        val ctrl = vpn ?: return "VPN 加速服务尚未接入；规则已保存"
        return try {
            val st = ctrl.reload()
            if (st.running) "已热加载到运行中的加速服务" else "加速未运行，启用后生效"
        } catch (e: Exception) {
            "规则已保存，但热加载失败：${e.message ?: e}"
        }
    }

    private fun parseId(reqJson: String): String {
        val raw = reqJson.trim()
        if (raw.isEmpty()) throw LocalApiException("缺少快照 id")
        val obj = try {
            JSONObject(raw)
        } catch (e: Exception) {
            throw LocalApiException("参数不是有效 JSON")
        }
        val id = obj.optString("id", "").trim()
        if (id.isEmpty()) throw LocalApiException("缺少快照 id")
        return id
    }

    private fun summaryOf(set: RuleStore.RuleSet): String {
        return "${set.rules.size} 个域名 / ${set.rules.sumOf { it.ips.size }} 条地址（模式 ${set.mode}）"
    }

    private fun rulesArray(rules: List<RuleStore.Rule>): JSONArray {
        val arr = JSONArray()
        for (r in rules) {
            arr.put(JSONObject().apply {
                put("domain", r.domain)
                put("ips", JSONArray(r.ips))
                put("ttl", r.ttl)
            })
        }
        return arr
    }

    private fun dnsLogArray(limit: Int): JSONArray {
        val arr = JSONArray()
        for (e in dnsLog.tail(limit)) {
            arr.put(JSONObject().apply {
                put("at", e.at)
                put("domain", e.domain)
                put("qtype", e.qtype)
                put("hit", e.hit)
                put("ips", JSONArray(e.ips))
                put("source", e.source)
                put("note", e.note)
            })
        }
        return arr
    }

    companion object {
        val LOCAL_METHODS: Set<String> = setOf(
            "GetMobileState",
            "StartAccel",
            "StopAccel",
            "ApplyRules",
            "GetRuleHistory",
            "RollbackRules",
            "GetDnsLog",
            "OpenVpnSettings",
            "SetDnsMode",
        )

        private const val HISTORY_LIMIT = 10
        private const val DEFAULT_DNS_LOG_LIMIT = 50
        private const val MAX_DNS_LOG_LIMIT = 200
        private const val STATE_DNS_LOG_LIMIT = 20
        private const val STATE_APPLY_LOG_LIMIT = 40

        private val UNAVAILABLE_VPN = VpnState(
            running = false,
            available = false,
            targetPackage = null,
            perApp = true,
            startedAt = null,
            message = "VPN 加速服务尚未接入",
        )
    }
}
