package engine

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
)

// ---------- DNS 报文解析（UDP 53 / DoH 共用） ----------

func dnsEncodeName(domain string) ([]byte, error) {
	var out []byte
	for _, label := range strings.Split(strings.TrimRight(domain, "."), ".") {
		if len(label) == 0 || len(label) > 63 {
			return nil, errors.New("bad DNS label")
		}
		out = append(out, byte(len(label)))
		out = append(out, label...)
	}
	return append(out, 0), nil
}

func dnsReadName(data []byte, offset int) (string, int, error) {
	var labels []string
	jumped := false
	next := offset
	hops := 0
	for {
		if offset >= len(data) {
			return "", 0, errors.New("DNS name out of range")
		}
		length := int(data[offset])
		if length == 0 {
			offset++
			if !jumped {
				next = offset
			}
			break
		}
		if length&0xC0 == 0xC0 {
			if offset+1 >= len(data) {
				return "", 0, errors.New("DNS pointer out of range")
			}
			ptr := ((length & 0x3F) << 8) | int(data[offset+1])
			if !jumped {
				next = offset + 2
			}
			jumped = true
			offset = ptr
			hops++
			if hops > 32 {
				return "", 0, errors.New("DNS compression loop")
			}
			continue
		}
		if length&0xC0 != 0 {
			return "", 0, errors.New("bad DNS label length")
		}
		offset++
		if offset+length > len(data) {
			return "", 0, errors.New("DNS label out of range")
		}
		labels = append(labels, string(data[offset:offset+length]))
		offset += length
		if !jumped {
			next = offset
		}
	}
	return strings.Join(labels, "."), next, nil
}

// parseDNSResponse 解析 DNS 响应，返回全局 A/AAAA 列表；无效响应返回 ok=false。
// rcode=3（NXDOMAIN）视为有效响应，返回空列表。
func parseDNSResponse(data []byte, queryID uint16, qtype uint16) (ips []string, ok bool) {
	if len(data) < 12 {
		return nil, false
	}
	rid := binary.BigEndian.Uint16(data[0:2])
	flags := binary.BigEndian.Uint16(data[2:4])
	qdcount := int(binary.BigEndian.Uint16(data[4:6]))
	ancount := int(binary.BigEndian.Uint16(data[6:8]))
	if rid != queryID || flags&0x0200 != 0 {
		return nil, false
	}
	rcode := flags & 0x000F
	if rcode != 0 && rcode != 3 {
		return nil, false
	}
	offset := 12
	out := []string{}
	for i := 0; i < qdcount; i++ {
		_, next, err := dnsReadName(data, offset)
		if err != nil {
			return nil, false
		}
		offset = next + 4
	}
	for i := 0; i < ancount; i++ {
		_, next, err := dnsReadName(data, offset)
		if err != nil {
			return nil, false
		}
		offset = next
		if offset+10 > len(data) {
			break
		}
		rtype := binary.BigEndian.Uint16(data[offset : offset+2])
		rclass := binary.BigEndian.Uint16(data[offset+2 : offset+4])
		rdlen := int(binary.BigEndian.Uint16(data[offset+8 : offset+10]))
		offset += 10
		if offset+rdlen > len(data) {
			break
		}
		rdata := data[offset : offset+rdlen]
		offset += rdlen
		if rclass != 1 {
			continue
		}
		var ip string
		if rtype == 1 && qtype == 1 && rdlen == 4 {
			ip = net.IP(append([]byte{}, rdata...)).String()
		} else if rtype == 28 && qtype == 28 && rdlen == 16 {
			ip = net.IP(append([]byte{}, rdata...)).String()
		} else {
			continue
		}
		if IPIsUsable(ip) && !containsString(out, ip) {
			out = append(out, ip)
		}
	}
	return out, true
}

func dnsBuildQuery(domain string, qtype uint16) ([]byte, uint16, error) {
	qname, err := dnsEncodeName(domain)
	if err != nil {
		return nil, 0, err
	}
	var idb [2]byte
	if _, err := rand.Read(idb[:]); err != nil {
		return nil, 0, err
	}
	id := binary.BigEndian.Uint16(idb[:])
	pkt := make([]byte, 12, 12+len(qname)+4+11)
	binary.BigEndian.PutUint16(pkt[0:2], id)
	binary.BigEndian.PutUint16(pkt[2:4], 0x0100)
	binary.BigEndian.PutUint16(pkt[4:6], 1)
	binary.BigEndian.PutUint16(pkt[10:12], 1) // ARCOUNT = 1（EDNS0 OPT）
	pkt = append(pkt, qname...)
	pkt = binary.BigEndian.AppendUint16(pkt, qtype)
	pkt = binary.BigEndian.AppendUint16(pkt, 1)
	// EDNS0 OPT 伪记录：根域名 + TYPE=41 + UDP 负载 1232 + TTL=0 + RDLEN=0
	pkt = append(pkt, 0)
	pkt = binary.BigEndian.AppendUint16(pkt, 41)
	pkt = binary.BigEndian.AppendUint16(pkt, 1232)
	pkt = binary.BigEndian.AppendUint32(pkt, 0)
	pkt = binary.BigEndian.AppendUint16(pkt, 0)
	return pkt, id, nil
}

// dnsQuery 向指定 DNS 服务器发一次 UDP 查询；响应被截断（TC）时自动改用 TCP 重试。
// 失败 ok=false；成功返回列表（可能为空）。
func dnsQuery(server, domain string, qtype uint16, timeout time.Duration) ([]string, bool) {
	return dnsQueryContext(context.Background(), server, domain, qtype, timeout)
}

// dnsQueryContext 与 dnsQuery 相同；ctx 取消时立即关闭连接中止等待。
func dnsQueryContext(ctx context.Context, server, domain string, qtype uint16, timeout time.Duration) ([]string, bool) {
	if timeout <= 0 {
		timeout = DNSTimeoutMS * time.Millisecond
	}
	if ctx.Err() != nil {
		return nil, false
	}
	packet, id, err := dnsBuildQuery(domain, qtype)
	if err != nil {
		return nil, false
	}
	network := "udp4"
	if IPVersion(server) == 6 {
		network = "udp6"
	}
	dialer := net.Dialer{Timeout: timeout}
	conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(server, "53"))
	if err != nil {
		return nil, false
	}
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	defer stop()
	_ = conn.SetDeadline(time.Now().Add(timeout))
	if _, err := conn.Write(packet); err != nil {
		_ = conn.Close()
		return nil, false
	}
	buf := make([]byte, 4096)
	n, err := conn.Read(buf)
	_ = conn.Close()
	if err != nil || ctx.Err() != nil {
		return nil, false
	}
	if n >= 12 && binary.BigEndian.Uint16(buf[0:2]) == id && binary.BigEndian.Uint16(buf[2:4])&0x0200 != 0 {
		return dnsQueryTCPContext(ctx, server, packet, id, qtype, timeout)
	}
	return parseDNSResponse(buf[:n], id, qtype)
}

// dnsQueryTCP 以 TCP 重发同一查询（2 字节长度前缀），用于处理 TC 截断响应。
func dnsQueryTCP(server string, packet []byte, id uint16, qtype uint16, timeout time.Duration) ([]string, bool) {
	return dnsQueryTCPContext(context.Background(), server, packet, id, qtype, timeout)
}

func dnsQueryTCPContext(ctx context.Context, server string, packet []byte, id uint16, qtype uint16, timeout time.Duration) ([]string, bool) {
	if ctx.Err() != nil {
		return nil, false
	}
	network := "tcp4"
	if IPVersion(server) == 6 {
		network = "tcp6"
	}
	dialer := net.Dialer{Timeout: timeout}
	conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(server, "53"))
	if err != nil {
		return nil, false
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	defer stop()
	_ = conn.SetDeadline(time.Now().Add(timeout))
	msg := make([]byte, 2+len(packet))
	binary.BigEndian.PutUint16(msg[0:2], uint16(len(packet)))
	copy(msg[2:], packet)
	if _, err := conn.Write(msg); err != nil {
		return nil, false
	}
	var lenBuf [2]byte
	if _, err := io.ReadFull(conn, lenBuf[:]); err != nil {
		return nil, false
	}
	size := int(binary.BigEndian.Uint16(lenBuf[:]))
	if size < 12 {
		return nil, false
	}
	resp := make([]byte, size)
	if _, err := io.ReadFull(conn, resp); err != nil {
		return nil, false
	}
	if ctx.Err() != nil {
		return nil, false
	}
	return parseDNSResponse(resp, id, qtype)
}

// dohQuery 通过指定 DoH 服务器（RFC 8484 POST）查询 A/AAAA。
func (e *Engine) dohQuery(server, domain string, qtype uint16, timeout time.Duration) ([]string, bool) {
	return e.dohQueryContext(context.Background(), server, domain, qtype, timeout)
}

func (e *Engine) dohQueryContext(ctx context.Context, server, domain string, qtype uint16, timeout time.Duration) ([]string, bool) {
	if timeout <= 0 {
		timeout = DOHTokenTimeoutMS * time.Millisecond
	}
	if ctx.Err() != nil {
		return nil, false
	}
	packet, id, err := dnsBuildQuery(domain, qtype)
	if err != nil {
		return nil, false
	}
	req, err := http.NewRequestWithContext(ctx, "POST", server, bytes.NewReader(packet))
	if err != nil {
		return nil, false
	}
	req.Header.Set("Content-Type", "application/dns-message")
	req.Header.Set("Accept", "application/dns-message")
	req.Header.Set("User-Agent", "nikke-hosts-studio/"+Version)
	client := &http.Client{Timeout: timeout}
	resp, err := client.Do(req)
	if err != nil {
		return nil, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, false
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 65536))
	if err != nil || ctx.Err() != nil {
		return nil, false
	}
	return parseDNSResponse(data, id, qtype)
}

func dnsCacheKey(domain string, qtype uint16) string {
	return domain + "|" + itoa(int(qtype))
}

// dohLookupAll 并行查询所有可用的内置 DoH 服务器并合并去重。
func (e *Engine) dohLookupAll(domain string, qtype uint16) []string {
	return e.dohLookupAllContext(context.Background(), domain, qtype)
}

func (e *Engine) dohLookupAllContext(ctx context.Context, domain string, qtype uint16) []string {
	if qtype == 28 && !e.ipv6EgressOK() {
		return []string{}
	}
	if ctx.Err() != nil {
		return []string{}
	}
	domain = normDomain(domain)
	key := dnsCacheKey(domain, qtype)
	e.cache.mu.Lock()
	if v, ok := e.cache.doh[key]; ok {
		e.cache.mu.Unlock()
		return append([]string{}, v...)
	}
	servers := make([]string, 0, len(DOHServers))
	for _, server := range DOHServers {
		if !e.cache.dohDead[server] {
			servers = append(servers, server)
		}
	}
	e.cache.mu.Unlock()

	type dohRes struct {
		ips []string
		ok  bool
	}
	results := make([]dohRes, len(servers))
	var wg sync.WaitGroup
	for i, server := range servers {
		wg.Add(1)
		go func(i int, server string) {
			defer wg.Done()
			ips, ok := e.dohQueryContext(ctx, server, domain, qtype, 0)
			results[i] = dohRes{ips: ips, ok: ok}
		}(i, server)
	}
	wg.Wait()
	if ctx.Err() != nil {
		return []string{}
	}

	out := []string{}
	for i, r := range results {
		if !r.ok {
			e.cache.mu.Lock()
			e.cache.dohDead[servers[i]] = true
			e.cache.mu.Unlock()
			continue
		}
		for _, ip := range r.ips {
			if !containsString(out, ip) {
				out = append(out, ip)
			}
		}
	}
	e.cache.mu.Lock()
	e.cache.doh[key] = out
	e.cache.mu.Unlock()
	return append([]string{}, out...)
}

const (
	// dnsMaxConcurrentQueries 限制全引擎同时在飞的公共 UDP DNS 查询数，避免并行准备阶段瞬时打开上千个 UDP socket 导致家用路由器丢包。
	dnsMaxConcurrentQueries = 96
	// dnsDeadFailThreshold 单台公共 DNS 连续失败达到该次数后再在本轮扫描内跳过，避免偶发抖动误拉黑健康服务器。
	dnsDeadFailThreshold = 3
)

// resetDNSCache 清空 DNS 查询缓存与失败标记（每次 Scan 开始时调用，避免一次抖动永久禁用服务器）。
func (e *Engine) resetDNSCache() {
	e.cache.mu.Lock()
	e.cache.dnsAll = map[string][]string{}
	e.cache.doh = map[string][]string{}
	e.cache.sys = map[string][]string{}
	e.cache.dnsDead = map[string]bool{}
	e.cache.dnsFails = map[string]int{}
	e.cache.dohDead = map[string]bool{}
	e.cache.mu.Unlock()
}

func (e *Engine) acquireDNSSem(ctx context.Context) bool {
	if e.dnsSem == nil {
		return true
	}
	select {
	case e.dnsSem <- struct{}{}:
		return true
	case <-ctx.Done():
		return false
	}
}

func (e *Engine) releaseDNSSem() {
	if e.dnsSem != nil {
		<-e.dnsSem
	}
}

func (e *Engine) recordDNSServerResult(server string, ok bool) {
	e.cache.mu.Lock()
	defer e.cache.mu.Unlock()
	if ok {
		delete(e.cache.dnsFails, server)
		return
	}
	e.cache.dnsFails[server]++
	if e.cache.dnsFails[server] >= dnsDeadFailThreshold {
		e.cache.dnsDead[server] = true
	}
}

// dnsLookupAll 同时向所有可用的内置 IPv4 / IPv6 DNS 查询并合并去重。
func (e *Engine) dnsLookupAll(domain string, qtype uint16) []string {
	return e.dnsLookupAllContext(context.Background(), domain, qtype)
}

func (e *Engine) dnsLookupAllContext(ctx context.Context, domain string, qtype uint16) []string {
	if qtype == 28 && !e.ipv6EgressOK() {
		return []string{}
	}
	if ctx.Err() != nil {
		return []string{}
	}
	domain = normDomain(domain)
	key := dnsCacheKey(domain, qtype)
	e.cache.mu.Lock()
	if v, ok := e.cache.dnsAll[key]; ok {
		e.cache.mu.Unlock()
		return append([]string{}, v...)
	}
	e.cache.mu.Unlock()

	servers := append([]string{}, IPv4DNSServers...)
	if e.ipv6EgressOK() {
		servers = append(servers, IPv6DNSServers...)
	}
	e.cache.mu.Lock()
	live := make([]string, 0, len(servers))
	for _, s := range servers {
		if !e.cache.dnsDead[s] {
			live = append(live, s)
		}
	}
	e.cache.mu.Unlock()

	// DoH 与 UDP 查询并行，避免 UDP 全部超时后再白等一次 DoH 超时。
	dohCh := make(chan []string, 1)
	go func() { dohCh <- e.dohLookupAllContext(ctx, domain, qtype) }()

	type res struct {
		server string
		ips    []string
		ok     bool
	}
	// 受全局信号量保护的并发查询：单台超时 1s 只影响自己，同时防止上千 UDP socket 瞬时洪泛。
	results := make([]res, len(live))
	parallelForCtx(ctx, len(live), len(live), func(i int) {
		if !e.acquireDNSSem(ctx) {
			return
		}
		defer e.releaseDNSSem()
		// 拿到信号量后复查 dnsDead，避免并发域名队列已将死服务器拉黑后仍白等 1 秒超时。
		e.cache.mu.Lock()
		dead := e.cache.dnsDead[live[i]]
		e.cache.mu.Unlock()
		if dead {
			return
		}
		ips, ok := dnsQueryContext(ctx, live[i], domain, qtype, 0)
		results[i] = res{live[i], ips, ok}
	})
	if ctx.Err() != nil {
		return []string{}
	}
	var dohIPs []string
	select {
	case dohIPs = <-dohCh:
	case <-ctx.Done():
		return []string{}
	}
	out := []string{}
	for _, r := range results {
		if r.server == "" {
			continue
		}
		e.recordDNSServerResult(r.server, r.ok)
		if !r.ok {
			continue
		}
		for _, ip := range r.ips {
			if !containsString(out, ip) {
				out = append(out, ip)
			}
		}
	}
	for _, ip := range dohIPs {
		if !containsString(out, ip) {
			out = append(out, ip)
		}
	}
	e.cache.mu.Lock()
	e.cache.dnsAll[key] = out
	e.cache.mu.Unlock()
	return append([]string{}, out...)
}

// lookupSystemIPs 只走系统解析（含 hosts），不查内置公共 DNS。
func lookupSystemIPs(domain string, family int) []string {
	return lookupSystemIPsContext(context.Background(), domain, family)
}

func lookupSystemIPsContext(parent context.Context, domain string, family int) []string {
	domain = normDomain(domain)
	network := "ip"
	switch family {
	case 4:
		network = "ip4"
	case 6:
		network = "ip6"
	}
	ctx, cancel := context.WithTimeout(parent, 3*time.Second)
	defer cancel()
	addrs, err := net.DefaultResolver.LookupIP(ctx, network, domain)
	if err != nil {
		return []string{}
	}
	out := []string{}
	for _, a := range addrs {
		ip := NormIP(a.String())
		if IPIsUsable(ip) && !containsString(out, ip) {
			out = append(out, ip)
		}
	}
	return out
}

// systemIPs 只走系统解析（含 hosts），同一次检测内按 域名+族 缓存，避免重复解析。
func (e *Engine) systemIPs(domain string, family int) []string {
	return e.systemIPsContext(context.Background(), domain, family)
}

func (e *Engine) systemIPsContext(ctx context.Context, domain string, family int) []string {
	if ctx.Err() != nil {
		return []string{}
	}
	domain = normDomain(domain)
	key := dnsCacheKey(domain, uint16(family))
	e.cache.mu.Lock()
	if v, ok := e.cache.sys[key]; ok {
		e.cache.mu.Unlock()
		return append([]string{}, v...)
	}
	e.cache.mu.Unlock()
	out := lookupSystemIPsContext(ctx, domain, family)
	if ctx.Err() != nil {
		return []string{}
	}
	e.cache.mu.Lock()
	e.cache.sys[key] = out
	e.cache.mu.Unlock()
	return append([]string{}, out...)
}

// resolveIPs 解析域名的全局地址：系统解析 + 全部内置公共 DNS + DoH，按 v4 在前排序。
// family: 0 双栈 / 4 仅 IPv4 / 6 仅 IPv6。系统解析、v4 与 v6 查询并行进行。
func (e *Engine) resolveIPs(domain string, family int) []string {
	return e.resolveIPsContext(context.Background(), domain, family)
}

func (e *Engine) resolveIPsContext(ctx context.Context, domain string, family int) []string {
	if ctx.Err() != nil {
		return []string{}
	}
	domain = normDomain(domain)
	v6OK := e.ipv6EgressOK()
	want4 := family == 0 || family == 4
	want6 := (family == 0 || family == 6) && v6OK
	sysCh := make(chan []string, 1)
	go func() {
		if family != 6 || v6OK {
			sysCh <- e.systemIPsContext(ctx, domain, family)
		} else {
			sysCh <- nil
		}
	}()
	var dns4, dns6 []string
	var wg sync.WaitGroup
	if want4 {
		wg.Add(1)
		go func() { defer wg.Done(); dns4 = e.dnsLookupAllContext(ctx, domain, 1) }()
	}
	if want6 {
		wg.Add(1)
		go func() { defer wg.Done(); dns6 = e.dnsLookupAllContext(ctx, domain, 28) }()
	}
	var sys []string
	select {
	case sys = <-sysCh:
	case <-ctx.Done():
		wg.Wait()
		return []string{}
	}
	wg.Wait()
	if ctx.Err() != nil {
		return []string{}
	}
	out := []string{}
	for _, ips := range [][]string{sys, dns4, dns6} {
		for _, ip := range ips {
			if !containsString(out, ip) {
				out = append(out, ip)
			}
		}
	}
	var v4, v6 []string
	for _, ip := range out {
		if IPVersion(ip) == 4 {
			v4 = append(v4, ip)
		} else if IPVersion(ip) == 6 && v6OK {
			v6 = append(v6, ip)
		}
	}
	if len(v4) > MaxResolvePerFamily {
		v4 = v4[:MaxResolvePerFamily]
	}
	if len(v6) > MaxResolvePerFamily {
		v6 = v6[:MaxResolvePerFamily]
	}
	res := append(v4, v6...)
	if res == nil {
		res = []string{}
	}
	return res
}

// probeIPv6Egress 实际探测本机是否有可用的 IPv6 出口（并行探测，任一连通立即取消其余探测）。
func (e *Engine) probeIPv6Egress() bool {
	if e.ipv6Fn != nil {
		return e.ipv6Fn()
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	results := make(chan bool, len(IPv6EgressProbes))
	for _, ip := range IPv6EgressProbes {
		go func(ip string) {
			d := net.Dialer{Timeout: time.Second}
			conn, err := d.DialContext(ctx, "tcp6", net.JoinHostPort(ip, "443"))
			if err == nil {
				_ = conn.Close()
				results <- true
				return
			}
			results <- false
		}(ip)
	}
	for range IPv6EgressProbes {
		if <-results {
			cancel()
			return true
		}
	}
	return false
}

// ipv6EgressOK 探测本机 IPv6 出口；结果短时缓存。
func (e *Engine) ipv6EgressOK() bool {
	now := time.Now()
	e.cache.mu.Lock()
	if e.cache.egress != nil && now.Sub(e.cache.egressAt) < IPv6EgressCacheTTL*time.Second {
		v := *e.cache.egress
		e.cache.mu.Unlock()
		return v
	}
	e.cache.mu.Unlock()
	ok := e.probeIPv6Egress()
	e.cache.mu.Lock()
	e.cache.egress = &ok
	e.cache.egressAt = time.Now()
	e.cache.mu.Unlock()
	return ok
}

// ProbeIPv6Egress 强制重新探测 IPv6 出口并刷新缓存（设置页手动探测用）。
func (e *Engine) ProbeIPv6Egress() bool {
	ok := e.probeIPv6Egress()
	e.cache.mu.Lock()
	e.cache.egress = &ok
	e.cache.egressAt = time.Now()
	e.cache.mu.Unlock()
	return ok
}

// preferIPv4 排序：IPv4 在前，再按字符串。
func preferIPv4(ips []string) []string {
	out := append([]string{}, ips...)
	sort.SliceStable(out, func(i, j int) bool {
		vi, vj := IPVersion(out[i]), IPVersion(out[j])
		if vi != vj {
			return vi < vj
		}
		return out[i] < out[j]
	})
	return out
}

// TestDNS 查询内置公共 DNS 列表对 dns.alidns.com 的响应（诊断用）。
type DNSProbe struct {
	Server string   `json:"server"`
	OK     bool     `json:"ok"`
	MS     int      `json:"ms"`
	IPs    []string `json:"ips"`
}

func (e *Engine) testDNS(family int) []DNSProbe {
	if family == 6 && !e.ipv6EgressOK() {
		return []DNSProbe{}
	}
	servers := IPv4DNSServers
	qtype := uint16(1)
	if family == 6 {
		servers = IPv6DNSServers
		qtype = 28
	}
	out := make([]DNSProbe, len(servers))
	var wg sync.WaitGroup
	sem := make(chan struct{}, 16)
	for i, s := range servers {
		wg.Add(1)
		go func(i int, s string) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			t0 := time.Now()
			ips, ok := dnsQuery(s, "dns.alidns.com", qtype, 2*time.Second)
			ms := int(time.Since(t0).Milliseconds())
			if ips == nil {
				ips = []string{}
			}
			out[i] = DNSProbe{Server: s, OK: ok, MS: ms, IPs: ips}
		}(i, s)
	}
	wg.Wait()
	return out
}

// IPv6EgressOK 对外暴露本机 IPv6 出口探测结果（界面设置页使用）。
func (e *Engine) IPv6EgressOK() bool { return e.ipv6EgressOK() }

// testDOH 查询内置 DoH 列表对 dns.alidns.com 的响应（诊断用）。
func (e *Engine) testDOH() []DNSProbe {
	out := make([]DNSProbe, len(DOHServers))
	var wg sync.WaitGroup
	for i, s := range DOHServers {
		wg.Add(1)
		go func(i int, s string) {
			defer wg.Done()
			t0 := time.Now()
			ips, ok := e.dohQuery(s, "dns.alidns.com", 1, 3*time.Second)
			ms := int(time.Since(t0).Milliseconds())
			if ips == nil {
				ips = []string{}
			}
			out[i] = DNSProbe{Server: s, OK: ok, MS: ms, IPs: ips}
		}(i, s)
	}
	wg.Wait()
	return out
}

// TestDNS 对外暴露内置公共 DNS 测试（family: 4 / 6）。
func (e *Engine) TestDNS(family int) []DNSProbe { return e.testDNS(family) }

// TestDOH 对外暴露内置 DoH 测试。
func (e *Engine) TestDOH() []DNSProbe { return e.testDOH() }
