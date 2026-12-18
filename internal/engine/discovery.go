package engine

import (
	"sort"
	"sync"
	"time"
)

// edgeOneExcludedDomains 是不经 EdgeOne CDN 的域名（腾讯云 CLB / 自建源站），
// 这些域名跳过 EdgeOne IPv6 动态发现，避免对无关边缘地址做无效的 TLS 探测。
var edgeOneExcludedDomains = map[string]bool{
	"api.blablalink.com":              true,
	"sg-community.playerinfinite.com": true,
}

// isEdgeOneDomain 判断域名是否可能由 EdgeOne 边缘节点提供（需要动态 IPv6 发现）。
func isEdgeOneDomain(domain string) bool {
	return !edgeOneExcludedDomains[normDomain(domain)]
}

// parallelFor 并发执行 fn(0..n-1)，最多 workers 个同时运行。
func parallelFor(n, workers int, fn func(i int)) {
	if n <= 0 {
		return
	}
	if workers <= 0 {
		workers = 1
	}
	if workers > n {
		workers = n
	}
	jobs := make(chan int)
	var wg sync.WaitGroup
	for w := 0; w < workers; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range jobs {
				fn(i)
			}
		}()
	}
	for i := 0; i < n; i++ {
		jobs <- i
	}
	close(jobs)
	wg.Wait()
}

// checkCandidateIP 对候选 IP 做预检 + 严格 TLS，返回 (ms, ip, ok)。
func (e *Engine) checkCandidateIP(ip, targetDomain string) (int, string, bool) {
	ms := e.quickTCP(ip)
	if ms == nil {
		return 0, "", false
	}
	chain, _ := strictTLSCheck(ip, targetDomain, 3*time.Second)
	if chain != CertOK {
		return 0, "", false
	}
	return *ms, ip, true
}

// discoverCloudfrontV6 动态发现 CloudFront 当前的 IPv6 边缘地址。
func (e *Engine) discoverCloudfrontV6(targetDomain string, limit int) []string {
	targetDomain = normDomain(targetDomain)
	key := targetDomain + "|" + itoa(limit)
	now := time.Now()
	e.cache.mu.Lock()
	if c, ok := e.cache.cfV6[key]; ok && now.Sub(c.at) < CloudFrontDiscoveryTTL*time.Second {
		ips := append([]string{}, c.ips...)
		e.cache.mu.Unlock()
		return ips
	}
	e.cache.mu.Unlock()
	if !e.ipv6EgressOK() {
		return []string{}
	}
	candidates := []string{}
	for _, donor := range CloudFrontV6Donors {
		ips := e.resolveIPs(donor, 6)
		if len(ips) > 3 {
			ips = ips[:3]
		}
		for _, ip := range ips {
			if !containsString(candidates, ip) {
				candidates = append(candidates, ip)
			}
		}
	}
	type goodItem struct {
		ms int
		ip string
	}
	items := make([]goodItem, len(candidates))
	okFlags := make([]bool, len(candidates))
	parallelFor(len(candidates), 12, func(i int) {
		ms, ip, ok := e.checkCandidateIP(candidates[i], targetDomain)
		if ok {
			items[i] = goodItem{ms, ip}
			okFlags[i] = true
		}
	})
	good := []goodItem{}
	for i, ok := range okFlags {
		if ok {
			good = append(good, items[i])
		}
	}
	sort.Slice(good, func(i, j int) bool {
		if good[i].ms != good[j].ms {
			return good[i].ms < good[j].ms
		}
		return good[i].ip < good[j].ip
	})
	if len(good) > limit {
		good = good[:limit]
	}
	out := make([]string, 0, len(good))
	for _, g := range good {
		out = append(out, g.ip)
	}
	e.cache.mu.Lock()
	e.cache.cfV6[key] = discEntry{at: now, ips: out}
	e.cache.mu.Unlock()
	return append([]string{}, out...)
}

// discoverCloudfrontV4 用 AWS 域名的 A 记录补充 CloudFront IPv4 候选。
func (e *Engine) discoverCloudfrontV4(targetDomain string, limit int) []string {
	targetDomain = normDomain(targetDomain)
	key := targetDomain + "|" + itoa(limit)
	now := time.Now()
	e.cache.mu.Lock()
	if c, ok := e.cache.cfV4[key]; ok && now.Sub(c.at) < CloudFrontDiscoveryTTL*time.Second {
		ips := append([]string{}, c.ips...)
		e.cache.mu.Unlock()
		return ips
	}
	e.cache.mu.Unlock()
	candidates := []string{}
	for _, donor := range CloudFrontV4Donors {
		ips := e.resolveIPs(donor, 4)
		if len(ips) > 4 {
			ips = ips[:4]
		}
		for _, ip := range ips {
			if !containsString(candidates, ip) {
				candidates = append(candidates, ip)
			}
		}
	}
	type goodItem struct {
		ms int
		ip string
	}
	items := make([]goodItem, len(candidates))
	okFlags := make([]bool, len(candidates))
	parallelFor(len(candidates), 12, func(i int) {
		ms, ip, ok := e.checkCandidateIP(candidates[i], targetDomain)
		if ok {
			items[i] = goodItem{ms, ip}
			okFlags[i] = true
		}
	})
	good := []goodItem{}
	for i, ok := range okFlags {
		if ok {
			good = append(good, items[i])
		}
	}
	sort.Slice(good, func(i, j int) bool {
		if good[i].ms != good[j].ms {
			return good[i].ms < good[j].ms
		}
		return good[i].ip < good[j].ip
	})
	if len(good) > limit {
		good = good[:limit]
	}
	out := make([]string, 0, len(good))
	for _, g := range good {
		out = append(out, g.ip)
	}
	e.cache.mu.Lock()
	e.cache.cfV4[key] = discEntry{at: now, ips: out}
	e.cache.mu.Unlock()
	return append([]string{}, out...)
}

// edgeoneV6Pool 查 EdgeOne 探针域名的 AAAA，返回当前 IPv6 边缘地址池。
// 必须用境外公共 DNS（Cloudflare/Google/Quad9）查，避免国内 240e: 节点。
func (e *Engine) edgeoneV6Pool() []string {
	now := time.Now()
	e.cache.mu.Lock()
	if e.cache.eoPool != nil && now.Sub(e.cache.eoPool.at) < EdgeOneDiscoveryTTL*time.Second {
		ips := append([]string{}, e.cache.eoPool.ips...)
		e.cache.mu.Unlock()
		return ips
	}
	e.cache.mu.Unlock()
	if !e.ipv6EgressOK() {
		return []string{}
	}
	out := []string{}
	for _, donor := range EdgeOneV6Donors {
		var ips []string
		for _, server := range EdgeOneDNSServers {
			if got, ok := dnsQuery(server, donor, 28, 0); ok && len(got) > 0 {
				ips = got
				break
			}
		}
		if len(ips) > 3 {
			ips = ips[:3]
		}
		for _, ip := range ips {
			if IPIsUsable(ip) && !containsString(out, NormIP(ip)) {
				out = append(out, NormIP(ip))
			}
		}
	}
	e.cache.mu.Lock()
	e.cache.eoPool = &discEntry{at: now, ips: out}
	e.cache.mu.Unlock()
	return append([]string{}, out...)
}

// discoverEdgeOneV6 在 EdgeOne IPv6 地址池里找能通过目标域名证书校验的地址。
func (e *Engine) discoverEdgeOneV6(targetDomain string, limit int) []string {
	targetDomain = normDomain(targetDomain)
	key := targetDomain + "|" + itoa(limit)
	now := time.Now()
	e.cache.mu.Lock()
	if c, ok := e.cache.eoV6[key]; ok && now.Sub(c.at) < EdgeOneDiscoveryTTL*time.Second {
		ips := append([]string{}, c.ips...)
		e.cache.mu.Unlock()
		return ips
	}
	e.cache.mu.Unlock()
	if !e.ipv6EgressOK() {
		return []string{}
	}
	candidates := e.edgeoneV6Pool()
	type goodItem struct {
		ms int
		ip string
	}
	items := make([]goodItem, len(candidates))
	okFlags := make([]bool, len(candidates))
	parallelFor(len(candidates), 12, func(i int) {
		ms, ip, ok := e.checkCandidateIP(candidates[i], targetDomain)
		if ok {
			items[i] = goodItem{ms, ip}
			okFlags[i] = true
		}
	})
	good := []goodItem{}
	for i, ok := range okFlags {
		if ok {
			good = append(good, items[i])
		}
	}
	sort.Slice(good, func(i, j int) bool {
		if good[i].ms != good[j].ms {
			return good[i].ms < good[j].ms
		}
		return good[i].ip < good[j].ip
	})
	if len(good) > limit {
		good = good[:limit]
	}
	out := make([]string, 0, len(good))
	for _, g := range good {
		out = append(out, g.ip)
	}
	e.cache.mu.Lock()
	e.cache.eoV6[key] = discEntry{at: now, ips: out}
	e.cache.mu.Unlock()
	return append([]string{}, out...)
}
