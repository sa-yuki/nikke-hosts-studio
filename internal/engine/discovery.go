package engine

import (
	"context"
	"sort"
	"sync"
	"time"
)

// edgeOneExcludedDomains 是不经 EdgeOne CDN 的域名（CLB、独立源站或其它 CDN），
// 这些域名跳过 EdgeOne IPv6 动态发现，避免对无关边缘地址做无效的 TLS 探测。
var edgeOneExcludedDomains = map[string]bool{
	"api.blablalink.com":              true,
	"sg-community.playerinfinite.com": true,
	"rumt-sg.com":                     true,
	"na-report.playerinfinite.com":    true,
	"api-pass.levelinfinite.com":      true,
	"content.levelinfinite.com":       true,
	"sg-act.playerinfinite.com":       true,
	"account.levelinfinite.com":       true,
	"global.captcha.gtimg.com":        true,
	"sg.captcha.qcloud.com":           true,
	"openapi.smartlink.intlgame.com":  true,
	"cdn-apac.onetrust.com":           true,
	"geolocation.onetrust.com":        true,
	"cdn.aihelp.net":                  true,
	"iegg.aihelp.net":                 true,
	"cdn-go.cn":                       true,
	"sg-dr.intlgame.com":              true,
	"www.google-analytics.com":        true,
	"www.googletagmanager.com":        true,
	"privacyportal-apac.onetrust.com": true,
	"aws-na.intlgame.com":             true,
	"aws-na-dr.intlgame.com":          true,
	"sg.intlgame.com":                 true,
	"www.youtube.com":                 true,
}

// isEdgeOneDomain 判断域名是否可能由 EdgeOne 边缘节点提供（需要动态 IPv6 发现）。
func isEdgeOneDomain(domain string) bool {
	return !edgeOneExcludedDomains[normDomain(domain)]
}

// parallelFor 并发执行 fn(0..n-1)，最多 workers 个同时运行。
func parallelFor(n, workers int, fn func(i int)) {
	parallelForCtx(context.Background(), n, workers, fn)
}

// parallelForCtx 与 parallelFor 相同；ctx 取消后不再派发新任务，已派发的任务
// 由 fn 内部自行检查 ctx 尽快返回（所有阻塞操作都应支持 ctx）。
func parallelForCtx(ctx context.Context, n, workers int, fn func(i int)) {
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
				if ctx.Err() != nil {
					continue
				}
				fn(i)
			}
		}()
	}
send:
	for i := 0; i < n; i++ {
		if ctx.Err() != nil {
			break
		}
		select {
		case jobs <- i:
		case <-ctx.Done():
			break send
		}
	}
	close(jobs)
	wg.Wait()
}

// checkCandidateIP 对候选 IP 做预检 + 严格 TLS，返回 (ms, ip, ok)。
// 证书结果走 certCheck 缓存，后续正式检测同一 域名+IP 时可直接复用，避免重复握手。
func (e *Engine) checkCandidateIP(ip, targetDomain string) (int, string, bool) {
	return e.checkCandidateIPContext(context.Background(), ip, targetDomain)
}

func (e *Engine) checkCandidateIPContext(ctx context.Context, ip, targetDomain string) (int, string, bool) {
	if ctx.Err() != nil {
		return 0, "", false
	}
	ms := e.quickTCPContext(ctx, ip)
	if ms == nil || ctx.Err() != nil {
		return 0, "", false
	}
	if !e.certCheckContext(ctx, ip, targetDomain).OK {
		return 0, "", false
	}
	return *ms, ip, true
}

// discoverCloudfrontV6 动态发现 CloudFront 当前的 IPv6 边缘地址。
func (e *Engine) discoverCloudfrontV6(targetDomain string, limit int) []string {
	return e.discoverCloudfrontV6Context(context.Background(), targetDomain, limit)
}

func (e *Engine) discoverCloudfrontV6Context(ctx context.Context, targetDomain string, limit int) []string {
	if ctx.Err() != nil {
		return []string{}
	}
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
	donorIPs := make([][]string, len(CloudFrontV6Donors))
	parallelForCtx(ctx, len(CloudFrontV6Donors), len(CloudFrontV6Donors), func(i int) {
		ips := e.resolveIPsContext(ctx, CloudFrontV6Donors[i], 6)
		if len(ips) > 3 {
			ips = ips[:3]
		}
		donorIPs[i] = ips
	})
	if ctx.Err() != nil {
		return []string{}
	}
	candidates := []string{}
	for _, ips := range donorIPs {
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
	parallelForCtx(ctx, len(candidates), len(candidates), func(i int) {
		ms, ip, ok := e.checkCandidateIPContext(ctx, candidates[i], targetDomain)
		if ok {
			items[i] = goodItem{ms, ip}
			okFlags[i] = true
		}
	})
	if ctx.Err() != nil {
		return []string{}
	}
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
	return e.discoverCloudfrontV4Context(context.Background(), targetDomain, limit)
}

func (e *Engine) discoverCloudfrontV4Context(ctx context.Context, targetDomain string, limit int) []string {
	if ctx.Err() != nil {
		return []string{}
	}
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
	donorIPs := make([][]string, len(CloudFrontV4Donors))
	parallelForCtx(ctx, len(CloudFrontV4Donors), len(CloudFrontV4Donors), func(i int) {
		ips := e.resolveIPsContext(ctx, CloudFrontV4Donors[i], 4)
		if len(ips) > 4 {
			ips = ips[:4]
		}
		donorIPs[i] = ips
	})
	if ctx.Err() != nil {
		return []string{}
	}
	for _, ips := range donorIPs {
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
	parallelForCtx(ctx, len(candidates), len(candidates), func(i int) {
		ms, ip, ok := e.checkCandidateIPContext(ctx, candidates[i], targetDomain)
		if ok {
			items[i] = goodItem{ms, ip}
			okFlags[i] = true
		}
	})
	if ctx.Err() != nil {
		return []string{}
	}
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
	return e.edgeoneV6PoolContext(context.Background())
}

func (e *Engine) edgeoneV6PoolContext(ctx context.Context) []string {
	if ctx.Err() != nil {
		return []string{}
	}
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
	donorIPs := make([][]string, len(EdgeOneV6Donors))
	parallelForCtx(ctx, len(EdgeOneV6Donors), len(EdgeOneV6Donors), func(i int) {
		donor := EdgeOneV6Donors[i]
		// 同一探针域名并行询问全部境外 DNS，取最先返回的非空结果并立即取消其余竞速查询。
		raceCtx, raceCancel := context.WithCancel(ctx)
		defer raceCancel()
		ch := make(chan []string, len(EdgeOneDNSServers))
		for _, server := range EdgeOneDNSServers {
			go func(server string) {
				got, ok := dnsQueryContext(raceCtx, server, donor, 28, 0)
				if ok && len(got) > 0 {
					ch <- got
					return
				}
				ch <- nil
			}(server)
		}
		for range EdgeOneDNSServers {
			select {
			case ips := <-ch:
				if len(ips) == 0 {
					continue
				}
				if len(ips) > 3 {
					ips = ips[:3]
				}
				donorIPs[i] = ips
				raceCancel()
				return
			case <-ctx.Done():
				return
			}
		}
	})
	if ctx.Err() != nil {
		return []string{}
	}
	for _, ips := range donorIPs {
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
	return e.discoverEdgeOneV6Context(context.Background(), targetDomain, limit)
}

func (e *Engine) discoverEdgeOneV6Context(ctx context.Context, targetDomain string, limit int) []string {
	if ctx.Err() != nil {
		return []string{}
	}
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
	candidates := e.edgeoneV6PoolContext(ctx)
	if ctx.Err() != nil {
		return []string{}
	}
	type goodItem struct {
		ms int
		ip string
	}
	items := make([]goodItem, len(candidates))
	okFlags := make([]bool, len(candidates))
	parallelForCtx(ctx, len(candidates), len(candidates), func(i int) {
		ms, ip, ok := e.checkCandidateIPContext(ctx, candidates[i], targetDomain)
		if ok {
			items[i] = goodItem{ms, ip}
			okFlags[i] = true
		}
	})
	if ctx.Err() != nil {
		return []string{}
	}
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
