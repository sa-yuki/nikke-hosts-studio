package com.sayuki.nikkehosts

import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.ArrayDeque
import java.util.Locale

/**
 * 最近 DNS 拦截日志的环形缓冲。
 * 后续由 DnsProxy 在应答每次查询时写入；GetDnsLog / GetMobileState 读取。
 */
class DnsLog(private val capacity: Int = 50) {

    data class Entry(
        val at: String,
        val domain: String,
        val qtype: String,
        val hit: Boolean,
        val ips: List<String>,
        val source: String,
        val note: String = "",
    )

    private val items = ArrayDeque<Entry>()

    @Synchronized
    fun add(
        domain: String,
        qtype: String = "A",
        hit: Boolean = false,
        ips: List<String> = emptyList(),
        source: String = "",
        note: String = "",
    ) {
        val at = LocalTime.now().format(TIME_FMT)
        items.addLast(Entry(at, domain, qtype, hit, ips, source, note))
        while (items.size > capacity) items.removeFirst()
    }

    /** 返回最近 limit 条（时间升序）。 */
    @Synchronized
    fun tail(limit: Int = capacity): List<Entry> {
        if (limit <= 0) return emptyList()
        val all = items.toList()
        return if (all.size > limit) all.subList(all.size - limit, all.size).toList() else all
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
