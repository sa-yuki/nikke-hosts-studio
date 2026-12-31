package com.sayuki.nikkehosts

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.ArrayDeque
import java.util.Locale

/**
 * 最近 DNS 拦截日志的环形缓冲。
 * 后续由 DnsProxy 在应答每次查询时写入；GetDnsLog / GetMobileState 读取。
 */
class DnsLog(private val capacity: Int = 200) {

    data class Entry(
        val at: String,
        val domain: String,
        val qtype: String,
        val hit: Boolean,
        val ips: List<String>,
        val source: String,
        val note: String = "",
    )

    private data class RawEntry(
        val atMillis: Long,
        val domain: String,
        val qtype: String,
        val hit: Boolean,
        val ips: List<String>,
        val source: String,
        val note: String,
    )

    private val items = ArrayDeque<RawEntry>()

    @Synchronized
    fun add(
        domain: String,
        qtype: String = "A",
        hit: Boolean = false,
        ips: List<String> = emptyList(),
        source: String = "",
        note: String = "",
    ) {
        items.addLast(RawEntry(System.currentTimeMillis(), domain, qtype, hit, ips, source, note))
        while (items.size > capacity) items.removeFirst()
    }

    /** 返回最近 limit 条（时间升序）。 */
    fun tail(limit: Int = capacity): List<Entry> {
        if (limit <= 0) return emptyList()
        val snapshot: List<RawEntry> = synchronized(this) {
            val all = items.toList()
            if (all.size > limit) all.subList(all.size - limit, all.size).toList() else all
        }
        val zone = ZoneId.systemDefault()
        return snapshot.map { raw ->
            Entry(
                at = Instant.ofEpochMilli(raw.atMillis).atZone(zone).format(TIME_FMT),
                domain = raw.domain,
                qtype = raw.qtype,
                hit = raw.hit,
                ips = raw.ips,
                source = raw.source,
                note = raw.note,
            )
        }
    }

    @Synchronized
    fun clear() {
        items.clear()
    }

    companion object {
        private val TIME_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm:ss", Locale.ROOT)
    }
}

/** 进程内共享实例：MainActivity 注入给 MobileLocalApi，AccelVpnService 的 DnsProxy 写入同一份。 */
val sharedDnsLog: DnsLog = DnsLog()
