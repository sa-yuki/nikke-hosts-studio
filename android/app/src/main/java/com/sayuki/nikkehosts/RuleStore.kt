package com.sayuki.nikkehosts

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 规则与历史的本地存储（App 私有目录 filesDir）：
 *
 *   vpn-rules.json           当前规则（待生效 / 生效中）
 *   rule-history/<id>.json   每次写入时的规则快照，保留最近 10 份
 *   apply-log.txt            启用 / 更新 / 回滚 / 停止记录
 *
 * 与 frontend/api.js 约定的规则 JSON：
 *   {"version":1,"generatedAt":"2026-12-16 10:20:00","mode":"auto",
 *    "rules":[{"domain":"nikke-jp.com","ips":["43.132.85.192"],"ttl":60}]}
 */
class RuleStore(private val filesDir: File) {

    data class Rule(val domain: String, val ips: List<String>, val ttl: Int = 60)

    data class RuleSet(
        val version: Int = 1,
        val generatedAt: String,
        val mode: String,
        val rules: List<Rule>,
    )

    data class ParsedRules(val rules: List<Rule>, val mode: String?)

    data class Saved(val set: RuleSet, val snapshotId: String)

    private val rulesFile: File get() = File(filesDir, RULES_FILE)
    private val historyDir: File get() = File(filesDir, HISTORY_DIR)
    private val applyLogFile: File get() = File(filesDir, APPLY_LOG)

    /** 读取当前规则；文件不存在或损坏返回 null。 */
    @Synchronized
    fun load(): RuleSet? {
        if (!rulesFile.isFile) return null
        return try {
            val set = parseRuleSet(JSONObject(rulesFile.readText(Charsets.UTF_8)))
            if (set.rules.isEmpty()) null else set
        } catch (e: Exception) {
            null
        }
    }

    /**
     * 解析前端传入的规则载荷，兼容三种写法：
     *   {"entries":[{"domain":"...","ip":"...","family":4}], "mode":"auto"}   —— 引擎 Entry 列表
     *   {"rules":[{"domain":"...","ips":["..."],"ttl":60}], "mode":"auto"}
     *   [{"domain":"...","ip":"..."}]                                         —— 裸 Entry 数组
     * 无效条目会被跳过，全部无效时抛 IllegalArgumentException。
     */
    fun parsePayload(reqJson: String): ParsedRules {
        val raw = reqJson.trim()
        if (raw.isEmpty()) throw IllegalArgumentException("缺少规则数据")
        val rules: List<Rule>
        val mode: String?
        if (raw.startsWith("[")) {
            mode = null
            rules = parseEntries(JSONArray(raw))
        } else {
            val obj = try {
                JSONObject(raw)
            } catch (e: Exception) {
                throw IllegalArgumentException("规则 JSON 无效")
            }
            mode = obj.optString("mode", "").trim().takeIf { it.isNotEmpty() }?.let { normalizeMode(it) }
            val rulesArr = obj.optJSONArray("rules")
            val entriesArr = obj.optJSONArray("entries")
            rules = when {
                rulesArr != null -> parseRulesArray(rulesArr)
                entriesArr != null -> parseEntries(entriesArr)
                else -> throw IllegalArgumentException("缺少 entries 或 rules")
            }
        }
        if (rules.isEmpty()) throw IllegalArgumentException("没有可用的规则条目")
        return ParsedRules(rules, mode)
    }

    /** 写入 vpn-rules.json 并生成一份历史快照；mode 为空时沿用当前（或 auto）。 */
    @Synchronized
    fun save(rules: List<Rule>, mode: String?): Saved {
        if (rules.isEmpty()) throw IllegalArgumentException("没有可用的规则条目")
        val effectiveMode = normalizeMode(mode ?: load()?.mode ?: "auto")
        val set = RuleSet(generatedAt = now(), mode = effectiveMode, rules = rules)
        writeRules(set)
        val snapshotId = writeSnapshot(set)
        return Saved(set, snapshotId)
    }

    /** 列出历史快照（新的在前）。 */
    @Synchronized
    fun history(): List<JSONObject> {
        val files = snapshotFiles() ?: return emptyList()
        val out = ArrayList<JSONObject>(files.size)
        for (f in files) {
            val item = JSONObject()
            item.put("id", f.name.removeSuffix(".json"))
            item.put("savedAt", formatTime(f.lastModified()))
            item.put("size", f.length())
            try {
                val set = parseRuleSet(JSONObject(f.readText(Charsets.UTF_8)))
                item.put("generatedAt", set.generatedAt)
                item.put("mode", set.mode)
                item.put("ruleCount", set.rules.size)
                item.put("ipCount", set.rules.sumOf { it.ips.size })
            } catch (e: Exception) {
                item.put("generatedAt", "")
                item.put("mode", "")
                item.put("ruleCount", 0)
                item.put("ipCount", 0)
            }
            out.add(item)
        }
        return out
    }

    /** 把指定快照恢复为当前规则（不新增快照）。 */
    @Synchronized
    fun rollback(id: String): RuleSet {
        if (!SNAPSHOT_ID_RE.matches(id)) throw IllegalArgumentException("快照 ID 无效")
        val file = File(historyDir, "$id.json")
        if (!file.isFile) throw IllegalArgumentException("规则快照不存在，请刷新")
        val set = try {
            parseRuleSet(JSONObject(file.readText(Charsets.UTF_8)))
        } catch (e: Exception) {
            throw IllegalArgumentException("快照内容损坏，无法回滚")
        }
        if (set.rules.isEmpty()) throw IllegalArgumentException("快照内容为空，无法回滚")
        writeRules(set)
        return set
    }

    /** 追加一段带时间头的操作日志到 apply-log.txt。 */
    @Synchronized
    fun appendLog(lines: List<String>) {
        if (lines.isEmpty()) return
        if (!filesDir.exists()) filesDir.mkdirs()
        val text = buildString {
            append("\n=== ").append(now()).append(" ===\n")
            for (line in lines) append(line).append('\n')
        }
        applyLogFile.appendText(text, Charsets.UTF_8)
    }

    /** 返回 apply-log.txt 最后 n 行非空内容。 */
    @Synchronized
    fun tailLog(n: Int): List<String> {
        if (n <= 0 || !applyLogFile.isFile) return emptyList()
        val raw = try {
            applyLogFile.readText(Charsets.UTF_8).replace("\r\n", "\n").trim()
        } catch (e: Exception) {
            return emptyList()
        }
        if (raw.isEmpty()) return emptyList()
        val lines = raw.split("\n").filter { it.isNotEmpty() }
        return if (lines.size > n) lines.subList(lines.size - n, lines.size).toList() else lines
    }

    // ---------- 内部实现 ----------

    private fun writeRules(set: RuleSet) {
        if (!filesDir.exists()) filesDir.mkdirs()
        val tmp = File(filesDir, "$RULES_FILE.part")
        tmp.writeText(ruleSetToJson(set).toString(2) + "\n", Charsets.UTF_8)
        if (rulesFile.exists()) rulesFile.delete()
        if (!tmp.renameTo(rulesFile)) {
            // 个别文件系统 rename 失败时退化为直接写入
            rulesFile.writeText(tmp.readText(Charsets.UTF_8), Charsets.UTF_8)
            tmp.delete()
        }
    }

    private fun writeSnapshot(set: RuleSet): String {
        if (!historyDir.exists()) historyDir.mkdirs()
        val id = nextSnapshotId()
        File(historyDir, "$id.json").writeText(ruleSetToJson(set).toString(2) + "\n", Charsets.UTF_8)
        pruneHistory()
        return id
    }

    private fun pruneHistory() {
        val files = snapshotFiles() ?: return
        for (i in MAX_HISTORY until files.size) {
            files[i].delete()
        }
    }

    private fun snapshotFiles(): List<File>? {
        if (!historyDir.isDirectory) return null
        val files = historyDir.listFiles { f -> f.isFile && f.name.endsWith(".json") } ?: return null
        return files.sortedByDescending { it.name }
    }

    private fun nextSnapshotId(): String {
        val base = SimpleDateFormat("yyyyMMdd-HHmmss-SSS", Locale.ROOT).format(Date())
        var id = base
        var n = 1
        while (File(historyDir, "$id.json").exists()) {
            id = "$base-${n.toString().padStart(2, '0')}"
            n++
        }
        return id
    }

    private fun parseRuleSet(obj: JSONObject): RuleSet {
        val rules = ArrayList<Rule>()
        val arr = obj.optJSONArray("rules") ?: JSONArray()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val domain = normalizeDomain(o.optString("domain", ""))
            if (!isValidDomain(domain)) continue
            val ips = ArrayList<String>()
            val ipArr = o.optJSONArray("ips") ?: JSONArray()
            for (j in 0 until ipArr.length()) {
                val ip = ipArr.optString(j, "").trim()
                if (isValidIp(ip) && ip !in ips) ips.add(ip)
            }
            if (ips.isEmpty()) continue
            val ttl = o.optInt("ttl", DEFAULT_TTL).coerceIn(1, MAX_TTL)
            rules.add(Rule(domain, ips, ttl))
        }
        return RuleSet(
            version = obj.optInt("version", SCHEMA_VERSION),
            generatedAt = obj.optString("generatedAt", ""),
            mode = normalizeMode(obj.optString("mode", "auto")),
            rules = rules,
        )
    }

    private fun parseEntries(arr: JSONArray): List<Rule> {
        val grouped = LinkedHashMap<String, MutableList<String>>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val domain = normalizeDomain(o.optString("domain", ""))
            val ip = o.optString("ip", "").trim()
            if (!isValidDomain(domain) || !isValidIp(ip)) continue
            val ips = grouped.getOrPut(domain) { ArrayList() }
            if (ip !in ips) ips.add(ip)
        }
        return grouped.map { (domain, ips) -> Rule(domain, ips, DEFAULT_TTL) }
    }

    private fun parseRulesArray(arr: JSONArray): List<Rule> {
        val grouped = LinkedHashMap<String, Rule>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val domain = normalizeDomain(o.optString("domain", ""))
            if (!isValidDomain(domain)) continue
            val ips = ArrayList<String>()
            val ipArr = o.optJSONArray("ips") ?: JSONArray()
            for (j in 0 until ipArr.length()) {
                val ip = ipArr.optString(j, "").trim()
                if (isValidIp(ip) && ip !in ips) ips.add(ip)
            }
            if (ips.isEmpty()) continue
            val ttl = o.optInt("ttl", DEFAULT_TTL).coerceIn(1, MAX_TTL)
            grouped[domain] = Rule(domain, ips, ttl)
        }
        return grouped.values.toList()
    }

    private fun ruleSetToJson(set: RuleSet): JSONObject {
        val root = JSONObject()
        root.put("version", set.version)
        root.put("generatedAt", set.generatedAt)
        root.put("mode", set.mode)
        val arr = JSONArray()
        for (r in set.rules) {
            val o = JSONObject()
            o.put("domain", r.domain)
            o.put("ips", JSONArray(r.ips))
            o.put("ttl", r.ttl)
            arr.put(o)
        }
        root.put("rules", arr)
        return root
    }

    private fun normalizeDomain(raw: String): String = raw.trim().lowercase(Locale.ROOT).trimEnd('.')

    private fun isValidDomain(domain: String): Boolean {
        return domain.isNotEmpty() && domain.length <= 253 && DOMAIN_RE.matches(domain)
    }

    private fun isValidIp(ip: String): Boolean {
        if (ip.isEmpty() || ip.length > 45) return false
        if (!IP_CHARS_RE.matches(ip)) return false
        return ip.contains(':') || ip.contains('.')
    }

    private fun normalizeMode(raw: String): String {
        val m = raw.trim().lowercase(Locale.ROOT)
        return if (m in MODES) m else "auto"
    }

    private fun now(): String = formatTime(System.currentTimeMillis())

    private fun formatTime(millis: Long): String =
        SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.ROOT).format(Date(millis))

    companion object {
        private const val RULES_FILE = "vpn-rules.json"
        private const val HISTORY_DIR = "rule-history"
        private const val APPLY_LOG = "apply-log.txt"
        private const val SCHEMA_VERSION = 1
        private const val DEFAULT_TTL = 60
        private const val MAX_TTL = 3600
        private const val MAX_HISTORY = 10

        private val MODES = setOf("auto", "ipv4", "ipv6", "both")
        private val SNAPSHOT_ID_RE = Regex("^[0-9A-Za-z_-]{1,40}$")
        private val DOMAIN_RE = Regex("^[a-z0-9_](?:[a-z0-9_-]{0,62})(?:\\.[a-z0-9_](?:[a-z0-9_-]{0,62}))*$")
        private val IP_CHARS_RE = Regex("^[0-9a-fA-F:.]+$")
    }
}
