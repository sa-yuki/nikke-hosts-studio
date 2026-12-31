package com.sayuki.nikkehosts

import android.util.Log
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.Locale
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ExecutorService
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * 本地 DNS 代理（读写 VpnService 的 TUN）：
 *
 *   - 读取 IPv4/UDP 发往虚拟 DNS（AccelVpnService.DNS_ADDRESS:53）的 DNS 查询；
 *   - 规则命中的域名：走本地快路径直接返回预解析的 A / AAAA 推荐 IP（缺失地址族或其它类型返回 NODATA），
 *     避免 HTTPS / SVCB 记录里的 ipv4hint / ipv6hint 泄漏真实地址绕过规则，且不被慢上游阻塞；
 *   - 未命中的域名：交由有界转发线程池转发至底层网络 DNS，响应超 MTU 时回写 TC=1 截断包；
 *   - 每次查询写入 DnsLog，供 GetDnsLog / GetMobileState 展示。
 */
class DnsProxy(
    private val input: FileInputStream,
    private val output: FileOutputStream,
    private val store: RuleStore,
    private val dnsLog: DnsLog,
    private val upstreamProvider: () -> List<String>,
    private val protectSocket: (DatagramSocket) -> Boolean,
    private val protectTcpSocket: (Socket) -> Boolean = { true },
) {
    private data class CompiledIp(val text: String, val bytes: ByteArray)

    private data class CompiledRule(
        val v4: List<CompiledIp>,
        val v6: List<CompiledIp>,
        val ttl: Int,
    )

    private data class DnsRequest(
        val query: ByteArray,
        val srcIp: ByteArray, // 发起方（游戏）地址
        val srcPort: Int,
        val dstIp: ByteArray, // 虚拟 DNS 地址
        val dstPort: Int,
    )

    private class Question(val name: String, val qtype: Int, val end: Int)

    private class CacheEntry(val payload: ByteArray, val expiresAtMs: Long)

    @Volatile
    private var rules: Map<String, CompiledRule> = emptyMap()

    private val cacheLock = Any()
    private val upstreamCache = object : LinkedHashMap<String, CacheEntry>(256, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, CacheEntry>?): Boolean =
            size > MAX_CACHE_ENTRIES
    }

    @Volatile
    private var running = true

    @Volatile
    private var readerThread: Thread? = null

    private val workers: ExecutorService = ThreadPoolExecutor(
        MAX_WORKERS,
        MAX_WORKERS,
        30L,
        TimeUnit.SECONDS,
        ArrayBlockingQueue(MAX_QUEUE),
    ).apply {
        allowCoreThreadTimeOut(true)
    }
    private val writeLock = Any()
    private val dnsDst: ByteArray = AccelVpnService.DNS_ADDRESS.split('.').map { it.toInt().toByte() }.toByteArray()

    fun start() {
        reloadRules()
        val t = Thread({ readLoop() }, "DnsProxy")
        readerThread = t
        t.start()
    }

    /** 重新加载 vpn-rules.json 并预解析 IP 字节数组（规则热更新，不断开 TUN）。 */
    fun reloadRules() {
        val set = store.load()
        if (set == null) {
            rules = emptyMap()
            return
        }
        val map = HashMap<String, CompiledRule>(set.rules.size)
        for (r in set.rules) {
            val v4 = ArrayList<CompiledIp>()
            val v6 = ArrayList<CompiledIp>()
            for (ip in r.ips) {
                val b4 = ipv4Bytes(ip)
                if (b4 != null) {
                    v4.add(CompiledIp(ip, b4))
                    continue
                }
                val b6 = ipv6Bytes(ip)
                if (b6 != null) {
                    v6.add(CompiledIp(ip, b6))
                }
            }
            map[r.domain] = CompiledRule(v4, v6, r.ttl)
        }
        rules = map
        synchronized(cacheLock) { upstreamCache.clear() }
    }

    /** 停止代理；中断读线程并关闭流与转发线程池。 */
    fun stop() {
        running = false
        readerThread?.interrupt()
        readerThread = null
        workers.shutdownNow()
        synchronized(cacheLock) { upstreamCache.clear() }
        try { input.close() } catch (_: Exception) {}
        try { output.close() } catch (_: Exception) {}
    }

    // ---------- TUN 读循环 ----------

    private fun readLoop() {
        val buf = ByteArray(MAX_PACKET)
        while (running) {
            val n = try {
                input.read(buf)
            } catch (e: IOException) {
                if (running) Log.w(TAG, "tun 读取结束: ${e.message}")
                break
            }
            if (n <= 0) continue
            val req = parseRequest(buf, n) ?: continue
            val q = parseQuestion(req.query)
            val rule = if (q != null) rules[q.name] else null
            if (q != null && rule != null) {
                // 规则命中走无阻塞快路径，不与外部上游转发争抢线程池
                handleRuleHit(req, q, rule)
                continue
            }
            try {
                workers.execute { handleUpstream(req, q) }
            } catch (e: RejectedExecutionException) {
                if (!running) break
                sendResponse(req, buildServFail(req.query, q?.end), q?.end)
            }
        }
    }

    // ---------- 查询处理 ----------

    private fun handleRuleHit(req: DnsRequest, q: Question, rule: CompiledRule) {
        val answers = ArrayList<ByteArray>()
        val answeredIps = ArrayList<String>()
        when (q.qtype) {
            TYPE_A -> {
                for (ip in rule.v4) {
                    answers.add(answerRecord(TYPE_A, rule.ttl, ip.bytes))
                    answeredIps.add(ip.text)
                }
            }
            TYPE_AAAA -> {
                for (ip in rule.v6) {
                    answers.add(answerRecord(TYPE_AAAA, rule.ttl, ip.bytes))
                    answeredIps.add(ip.text)
                }
            }
            else -> {
                // HTTPS / SVCB / ANY 等：命中域名返回 NODATA，不把真实地址提示透给客户端
            }
        }
        val response = buildResponse(req.query, q.end, RCODE_NOERROR, answers)
        dnsLog.add(
            domain = q.name,
            qtype = qtypeName(q.qtype),
            hit = true,
            ips = answeredIps,
            source = "rule",
            note = if (answeredIps.isEmpty() && (q.qtype == TYPE_A || q.qtype == TYPE_AAAA)) "NODATA" else "",
        )
        sendResponse(req, response, q.end)
    }

    private fun handleUpstream(req: DnsRequest, q: Question?) {
        val query = req.query
        if (query.size < 12) return
        val cacheKey = if (q != null && (u16(query, 2) and 0x0100) != 0) "${q.qtype}|${q.name}" else null
        if (cacheKey != null) {
            val cached = getCachedResponse(cacheKey, query)
            if (cached != null) {
                dnsLog.add(q!!.name, qtypeName(q.qtype), hit = false, ips = emptyList(), source = "cache")
                sendResponse(req, cached, q.end)
                return
            }
        }
        val upstream = forward(query)
        val response: ByteArray
        if (upstream != null) {
            response = upstream
            if (cacheKey != null && q != null) {
                putCachedResponse(cacheKey, upstream, q.end)
            }
            if (q != null) {
                dnsLog.add(q.name, qtypeName(q.qtype), hit = false, ips = emptyList(), source = "upstream")
            }
        } else {
            response = buildServFail(query, q?.end)
            dnsLog.add(
                domain = q?.name ?: "?",
                qtype = qtypeName(q?.qtype ?: 0),
                hit = false,
                ips = emptyList(),
                source = "upstream",
                note = "上游无响应",
            )
        }
        sendResponse(req, response, q?.end)
    }

    private fun getCachedResponse(key: String, query: ByteArray): ByteArray? {
        val now = System.currentTimeMillis()
        val payload = synchronized(cacheLock) {
            val entry = upstreamCache[key] ?: return null
            if (now >= entry.expiresAtMs) {
                upstreamCache.remove(key)
                return null
            }
            entry.payload.copyOf()
        }
        if (payload.size < 12) return null
        payload[0] = query[0]
        payload[1] = query[1]
        return payload
    }

    private fun putCachedResponse(key: String, resp: ByteArray, questionEnd: Int) {
        if (resp.size < 12) return
        val flags = u16(resp, 2)
        if ((flags and 0x0200) != 0) return // 不缓存 TC=1 截断响应
        val rcode = flags and 0x0F
        if (rcode != RCODE_NOERROR && rcode != RCODE_NXDOMAIN) return
        val minTtlSec = extractMinTtlSeconds(resp, questionEnd) ?: DEFAULT_CACHE_TTL_SEC
        val clampedSec = minTtlSec.coerceIn(MIN_CACHE_TTL_SEC, MAX_CACHE_TTL_SEC)
        val expiresAt = System.currentTimeMillis() + clampedSec * 1000L
        synchronized(cacheLock) {
            upstreamCache[key] = CacheEntry(resp.copyOf(), expiresAt)
        }
    }

    private fun extractMinTtlSeconds(msg: ByteArray, questionEnd: Int): Int? {
        if (questionEnd < 12 || questionEnd > msg.size) return null
        val anCount = u16(msg, 6)
        val nsCount = u16(msg, 8)
        val count = if (anCount > 0) anCount else nsCount
        if (count == 0) return null
        var off = questionEnd
        var minTtl: Int? = null
        for (i in 0 until count) {
            off = skipDnsName(msg, off) ?: return minTtl
            if (off + 10 > msg.size) return minTtl
            val rtype = u16(msg, off)
            val ttl = ((msg[off + 4].toInt() and 0xFF) shl 24) or
                ((msg[off + 5].toInt() and 0xFF) shl 16) or
                ((msg[off + 6].toInt() and 0xFF) shl 8) or
                (msg[off + 7].toInt() and 0xFF)
            val rdLen = u16(msg, off + 8)
            off += 10 + rdLen
            if (off > msg.size) return minTtl
            if (rtype != TYPE_OPT && ttl >= 0) {
                minTtl = if (minTtl == null) ttl else minOf(minTtl, ttl)
            }
        }
        return minTtl
    }

    private fun skipDnsName(msg: ByteArray, start: Int): Int? {
        var off = start
        var steps = 0
        while (off < msg.size && steps < 128) {
            val len = msg[off].toInt() and 0xFF
            if (len == 0) return off + 1
            if ((len and 0xC0) == 0xC0) {
                return if (off + 2 <= msg.size) off + 2 else null
            }
            if (len > 63 || off + 1 + len > msg.size) return null
            off += 1 + len
            steps++
        }
        return null
    }

    private fun forward(query: ByteArray): ByteArray? {
        if (query.size < 12) return null
        val servers = try {
            upstreamProvider()
        } catch (e: Exception) {
            emptyList()
        }
        var attempts = 0
        for (server in servers) {
            if (!running || attempts >= MAX_UPSTREAM_ATTEMPTS) break
            attempts++
            var socket: DatagramSocket? = null
            try {
                val s = DatagramSocket()
                socket = s
                if (!protectSocket(s)) {
                    Log.w(TAG, "VpnService.protect 失败，跳过上游 $server")
                    continue
                }
                val addr = InetAddress.getByName(server)
                s.send(DatagramPacket(query, query.size, addr, DNS_PORT))
                val buf = ByteArray(MAX_UPSTREAM_RESPONSE)
                val deadline = System.currentTimeMillis() + UPSTREAM_TIMEOUT_MS
                while (running) {
                    val remaining = (deadline - System.currentTimeMillis()).toInt()
                    if (remaining <= 0) break
                    s.soTimeout = remaining
                    val packet = DatagramPacket(buf, buf.size)
                    try {
                        s.receive(packet)
                    } catch (_: SocketTimeoutException) {
                        break
                    }
                    if (packet.address != addr || packet.port != DNS_PORT) continue
                    if (packet.length < 12) continue
                    if (buf[0] != query[0] || buf[1] != query[1]) continue // 事务 ID 不一致
                    val resp = buf.copyOfRange(0, packet.length)
                    val flags = u16(resp, 2)
                    if ((flags and 0x0200) != 0) {
                        // 上游 UDP 返回 TC=1（截断），改走 TCP 53 获取完整响应
                        val tcpResp = forwardTcp(query, addr)
                        if (tcpResp != null) return tcpResp
                    }
                    return resp
                }
            } catch (e: Exception) {
                // 当前上游不可用，换下一个
            } finally {
                try {
                    socket?.close()
                } catch (e: Exception) {
                    // ignore
                }
            }
        }
        return null
    }

    private fun forwardTcp(query: ByteArray, addr: InetAddress): ByteArray? {
        var tcp: Socket? = null
        return try {
            val s = Socket()
            tcp = s
            if (!protectTcpSocket(s)) return null
            s.soTimeout = UPSTREAM_TIMEOUT_MS
            s.connect(InetSocketAddress(addr, DNS_PORT), UPSTREAM_TIMEOUT_MS)
            val dos = DataOutputStream(s.getOutputStream())
            dos.writeShort(query.size)
            dos.write(query)
            dos.flush()
            val dis = DataInputStream(s.getInputStream())
            val respLen = dis.readUnsignedShort()
            if (respLen < 12 || respLen > MAX_UPSTREAM_RESPONSE) return null
            val out = ByteArray(respLen)
            dis.readFully(out)
            if (out[0] != query[0] || out[1] != query[1]) return null
            out
        } catch (_: Exception) {
            null
        } finally {
            try {
                tcp?.close()
            } catch (_: Exception) {
                // ignore
            }
        }
    }

    private fun sendResponse(req: DnsRequest, dnsPayload: ByteArray, questionEnd: Int?) {
        if (dnsPayload.isEmpty()) return
        var packet = buildResponsePacket(req, dnsPayload)
        if (packet.size > MTU_LIMIT) {
            val truncated = buildTruncatedResponse(req.query, questionEnd)
            if (truncated.isEmpty()) return
            packet = buildResponsePacket(req, truncated)
            if (packet.size > MTU_LIMIT) {
                Log.w(TAG, "截断响应仍超过 MTU 被丢弃: ${packet.size} bytes")
                return
            }
        }
        synchronized(writeLock) {
            try {
                output.write(packet)
                output.flush()
            } catch (e: IOException) {
                if (running) Log.w(TAG, "tun 写入失败: ${e.message}")
            }
        }
    }

    // ---------- TUN 包解析 / 构造 ----------

    private fun parseRequest(packet: ByteArray, len: Int): DnsRequest? {
        if (len < 28) return null
        val version = (packet[0].toInt() ushr 4) and 0x0F
        if (version != 4) return null
        val ihl = (packet[0].toInt() and 0x0F) * 4
        if (ihl < 20 || len < ihl + 8) return null
        if ((packet[9].toInt() and 0xFF) != 17) return null // 仅 UDP
        val frag = ((packet[6].toInt() and 0x3F) shl 8) or (packet[7].toInt() and 0xFF)
        if (frag != 0) return null
        val totalLen = u16(packet, 2)
        if (totalLen < ihl + 8 || totalLen > len) return null
        if (!sameBytes(packet, 16, dnsDst)) return null // 目的地址必须是虚拟 DNS
        val srcPort = u16(packet, ihl)
        val dstPort = u16(packet, ihl + 2)
        val udpLen = u16(packet, ihl + 4)
        if (dstPort != DNS_PORT || udpLen < 8 + 12) return null
        val payloadLen = udpLen - 8
        if (ihl + 8 + payloadLen > totalLen) return null
        return DnsRequest(
            query = packet.copyOfRange(ihl + 8, ihl + 8 + payloadLen),
            srcIp = packet.copyOfRange(12, 16),
            srcPort = srcPort,
            dstIp = packet.copyOfRange(16, 20),
            dstPort = dstPort,
        )
    }

    private fun buildResponsePacket(req: DnsRequest, payload: ByteArray): ByteArray {
        val srcIp = req.dstIp
        val dstIp = req.srcIp
        val srcPort = req.dstPort
        val dstPort = req.srcPort
        val udpLen = 8 + payload.size
        val total = 20 + udpLen
        val p = ByteArray(total)
        p[0] = 0x45
        p[1] = 0
        writeU16(p, 2, total)
        writeU16(p, 4, 0)
        writeU16(p, 6, 0x4000) // DF
        p[8] = 64 // TTL
        p[9] = 17 // UDP
        writeU16(p, 10, 0)
        System.arraycopy(srcIp, 0, p, 12, 4)
        System.arraycopy(dstIp, 0, p, 16, 4)
        writeU16(p, 10, checksum(p, 0, 20))

        val u = 20
        writeU16(p, u, srcPort)
        writeU16(p, u + 2, dstPort)
        writeU16(p, u + 4, udpLen)
        writeU16(p, u + 6, 0)
        System.arraycopy(payload, 0, p, u + 8, payload.size)
        var udpSum = udpChecksum(srcIp, dstIp, p, u, udpLen)
        if (udpSum == 0) udpSum = 0xFFFF
        writeU16(p, u + 6, udpSum)
        return p
    }

    private fun checksum(data: ByteArray, offset: Int, length: Int): Int {
        var sum = 0
        var i = offset
        val end = offset + length
        while (i + 1 < end) {
            sum += ((data[i].toInt() and 0xFF) shl 8) or (data[i + 1].toInt() and 0xFF)
            i += 2
        }
        if (i < end) sum += (data[i].toInt() and 0xFF) shl 8
        while ((sum ushr 16) != 0) sum = (sum and 0xFFFF) + (sum ushr 16)
        return sum.inv() and 0xFFFF
    }

    private fun udpChecksum(
        srcIp: ByteArray,
        dstIp: ByteArray,
        packet: ByteArray,
        udpOff: Int,
        udpLen: Int,
    ): Int {
        var sum = 0
        // 伪头部：src(4) + dst(4) + 0 + proto(17) + udpLen(2)
        sum += u16(srcIp, 0) + u16(srcIp, 2) + u16(dstIp, 0) + u16(dstIp, 2)
        sum += 17
        sum += udpLen
        var i = udpOff
        val end = udpOff + udpLen
        while (i + 1 < end) {
            sum += ((packet[i].toInt() and 0xFF) shl 8) or (packet[i + 1].toInt() and 0xFF)
            i += 2
        }
        if (i < end) sum += (packet[i].toInt() and 0xFF) shl 8
        while ((sum ushr 16) != 0) sum = (sum and 0xFFFF) + (sum ushr 16)
        return sum.inv() and 0xFFFF
    }

    // ---------- DNS 报文 ----------

    private fun parseQuestion(msg: ByteArray): Question? {
        if (msg.size < 17) return null
        val flags = u16(msg, 2)
        if ((flags and 0x8000) != 0) return null // QR=1，不是查询
        if (((flags ushr 11) and 0x0F) != 0) return null // 只处理标准查询
        if (u16(msg, 4) != 1) return null // 只处理单问题
        var i = 12
        val labels = ArrayList<String>()
        while (i < msg.size) {
            val len = msg[i].toInt() and 0xFF
            i++
            if (len == 0) break
            if (len > 63 || i + len > msg.size) return null
            labels.add(String(msg, i, len, Charsets.US_ASCII))
            i += len
        }
        if (i + 4 > msg.size) return null
        val qtype = u16(msg, i)
        val qclass = u16(msg, i + 2)
        if (qclass != 1) return null // 只处理 IN 类，其它走上游
        if (labels.isEmpty()) return null
        val name = labels.joinToString(".").lowercase(Locale.ROOT)
        return Question(name, qtype, i + 4)
    }

    private fun buildResponse(query: ByteArray, questionEnd: Int, rcode: Int, answers: List<ByteArray>): ByteArray {
        if (questionEnd > query.size || questionEnd < 12) return buildServFail(query)
        val qSection = query.copyOfRange(12, questionEnd)
        val out = ByteArray(12 + qSection.size + answers.sumOf { it.size })
        out[0] = query[0]
        out[1] = query[1]
        var flags = 0x8000 // QR
        flags = flags or (u16(query, 2) and 0x0100) // 复制 RD
        flags = flags or 0x0080 // RA
        flags = flags or (rcode and 0x0F)
        writeU16(out, 2, flags)
        writeU16(out, 4, 1) // QDCOUNT
        writeU16(out, 6, answers.size) // ANCOUNT
        writeU16(out, 8, 0) // NSCOUNT
        writeU16(out, 10, 0) // ARCOUNT
        System.arraycopy(qSection, 0, out, 12, qSection.size)
        var off = 12 + qSection.size
        for (a in answers) {
            System.arraycopy(a, 0, out, off, a.size)
            off += a.size
        }
        return out
    }

    private fun buildServFail(query: ByteArray, questionEnd: Int? = null): ByteArray {
        if (query.size < 12) return ByteArray(0)
        val hasQuestion = questionEnd != null && questionEnd in 12..query.size
        val out = query.copyOfRange(0, if (hasQuestion) questionEnd!! else 12)
        var flags = 0x8000 // QR
        flags = flags or (u16(query, 2) and 0x0100) // RD
        flags = flags or 0x0080 // RA
        flags = flags or RCODE_SERVFAIL
        writeU16(out, 2, flags)
        writeU16(out, 4, if (hasQuestion) 1 else 0)
        writeU16(out, 6, 0)
        writeU16(out, 8, 0)
        writeU16(out, 10, 0)
        return out
    }

    private fun buildTruncatedResponse(query: ByteArray, questionEnd: Int?): ByteArray {
        if (query.size < 12) return ByteArray(0)
        val hasQuestion = questionEnd != null && questionEnd in 12..query.size
        val out = query.copyOfRange(0, if (hasQuestion) questionEnd!! else 12)
        var flags = 0x8000 or 0x0200 // QR | TC
        flags = flags or (u16(query, 2) and 0x0100) // RD
        flags = flags or 0x0080 // RA
        flags = flags or RCODE_NOERROR
        writeU16(out, 2, flags)
        writeU16(out, 4, if (hasQuestion) 1 else 0)
        writeU16(out, 6, 0)
        writeU16(out, 8, 0)
        writeU16(out, 10, 0)
        return out
    }

    private fun answerRecord(type: Int, ttl: Int, rdata: ByteArray): ByteArray {
        val out = ByteArray(12 + rdata.size)
        writeU16(out, 0, 0xC00C) // 压缩指针：指向 question 的域名
        writeU16(out, 2, type)
        writeU16(out, 4, 1) // IN
        writeU16(out, 6, (ttl ushr 16) and 0xFFFF)
        writeU16(out, 8, ttl and 0xFFFF)
        writeU16(out, 10, rdata.size)
        System.arraycopy(rdata, 0, out, 12, rdata.size)
        return out
    }

    // ---------- 工具 ----------

    private fun ipv4Bytes(ip: String): ByteArray? {
        val parts = ip.trim().split('.')
        if (parts.size != 4) return null
        val out = ByteArray(4)
        for (i in 0 until 4) {
            val v = parts[i].toIntOrNull() ?: return null
            if (v !in 0..255) return null
            out[i] = v.toByte()
        }
        return out
    }

    private fun ipv6Bytes(ip: String): ByteArray? {
        if (!ip.contains(':')) return null
        return try {
            // 仅解析字面量（含冒号时 Java 不会触发 DNS 查询）
            val addr = InetAddress.getByName(ip).address
            if (addr.size == 16) addr else null
        } catch (e: Exception) {
            null
        }
    }

    private fun qtypeName(qtype: Int): String = when (qtype) {
        1 -> "A"
        28 -> "AAAA"
        5 -> "CNAME"
        12 -> "PTR"
        16 -> "TXT"
        33 -> "SRV"
        64 -> "SVCB"
        65 -> "HTTPS"
        255 -> "ANY"
        else -> "TYPE$qtype"
    }

    private fun u16(buf: ByteArray, off: Int): Int {
        if (off < 0 || off + 1 >= buf.size) return 0
        return ((buf[off].toInt() and 0xFF) shl 8) or (buf[off + 1].toInt() and 0xFF)
    }

    private fun writeU16(buf: ByteArray, off: Int, value: Int) {
        buf[off] = (value ushr 8).toByte()
        buf[off + 1] = value.toByte()
    }

    private fun sameBytes(buf: ByteArray, off: Int, target: ByteArray): Boolean {
        if (off < 0 || off + target.size > buf.size) return false
        for (i in target.indices) {
            if (buf[off + i] != target[i]) return false
        }
        return true
    }

    companion object {
        private const val TAG = "DnsProxy"
        private const val MAX_WORKERS = 16
        private const val MAX_QUEUE = 128
        private const val MAX_UPSTREAM_ATTEMPTS = 3
        private const val MAX_PACKET = 4096
        private const val MAX_UPSTREAM_RESPONSE = 4096
        private const val UPSTREAM_TIMEOUT_MS = 1200
        private const val MTU_LIMIT = 1500
        private const val DNS_PORT = 53
        private const val TYPE_A = 1
        private const val TYPE_AAAA = 28
        private const val TYPE_OPT = 41
        private const val RCODE_NOERROR = 0
        private const val RCODE_SERVFAIL = 2
        private const val RCODE_NXDOMAIN = 3
        private const val MAX_CACHE_ENTRIES = 512
        private const val MIN_CACHE_TTL_SEC = 5
        private const val MAX_CACHE_TTL_SEC = 60
        private const val DEFAULT_CACHE_TTL_SEC = 30
    }
}
