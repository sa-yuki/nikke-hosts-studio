package engine

import (
	"sort"
	"strings"
)

// IsGatewayDomain 判断域名是否为联机网关（*-lobby / *-match）。
// 这些域名的 TLS 证书通常在同一族内跨区服通用，候选地址可以同族共享，
// 并且需要多次建连的稳定性采样，而不是只看握手最小值。
func IsGatewayDomain(domain string) bool {
	d := normDomain(domain)
	const suffix = ".nikke-kr.com"
	if !strings.HasSuffix(d, suffix) {
		return false
	}
	label := strings.TrimSuffix(d, suffix)
	return strings.HasSuffix(label, "-lobby") || strings.HasSuffix(label, "-match")
}

// gatewaySeeds 返回所有联机网关域名（*-lobby / *-match）内置 IPv4 种子的并集。
// 例如 43.152.43.101 只登记在 jp-match 的种子里，但对 global/kr/sea/hmt 的
// lobby+match 证书都有效；共享后统一由严格 TLS 校验筛掉证书不符的地址。
func gatewaySeeds(domain string) []string {
	if !IsGatewayDomain(domain) {
		return nil
	}
	out := []string{}
	for _, d := range Domains {
		if !IsGatewayDomain(d.Domain) {
			continue
		}
		for _, ip := range Seeds[d.Domain] {
			if !containsString(out, ip) {
				out = append(out, ip)
			}
		}
	}
	return out
}

// gatewaySiblingSeeds 返回同族中不属于本域名自有种子的额外 IPv4 候选，
// 这样界面上的来源标签不会把“内置”重复标成“同族”。
func gatewaySiblingSeeds(domain string) []string {
	own := Seeds[domain]
	out := []string{}
	for _, ip := range gatewaySeeds(domain) {
		if !containsString(own, ip) {
			out = append(out, ip)
		}
	}
	return out
}

// gatewayV6Seeds 返回联机网关同族的内置 + 手填 IPv6 种子并集。
func (e *Engine) gatewayV6Seeds(domain string) []string {
	if !IsGatewayDomain(domain) {
		return nil
	}
	v6Seeds := e.v6SeedsSnapshot()
	out := []string{}
	for _, d := range Domains {
		if !IsGatewayDomain(d.Domain) {
			continue
		}
		for _, ip := range BuiltinV6Seeds[d.Domain] {
			if !containsString(out, ip) {
				out = append(out, ip)
			}
		}
		for _, ip := range v6Seeds[d.Domain] {
			if !containsString(out, ip) {
				out = append(out, ip)
			}
		}
	}
	return out
}

// gatewaySiblingV6Seeds 返回同族中不属于本域名自有 IPv6 种子的额外候选。
func (e *Engine) gatewaySiblingV6Seeds(domain string) []string {
	own := append([]string{}, BuiltinV6Seeds[domain]...)
	own = append(own, e.v6SeedsFor(domain)...)
	out := []string{}
	for _, ip := range e.gatewayV6Seeds(domain) {
		if !containsString(own, ip) {
			out = append(out, ip)
		}
	}
	return out
}

func stabilityScoreOf(r *CandidateRow) int {
	if r.Stats == nil {
		return msOf(r)
	}
	return stabilityScore(*r.Stats)
}

func p95Of(r *CandidateRow) int {
	if r.Stats == nil || r.Stats.Samples == 0 {
		return 1 << 30
	}
	return r.Stats.P95MS
}

func avgOf(r *CandidateRow) int {
	if r.Stats == nil || r.Stats.Samples == 0 {
		return 1 << 30
	}
	return r.Stats.AvgMS
}

// rankStableRows 按稳定性排序联机网关候选：得分（P95 + 抖动 + 重传/失败惩罚）
// 低者优先，同分时依次比较 P95、平均延迟、最小延迟与 IP，保证结果确定。
func rankStableRows(rows []*CandidateRow) {
	sort.SliceStable(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		as, bs := stabilityScoreOf(a), stabilityScoreOf(b)
		if as != bs {
			return as < bs
		}
		ap, bp := p95Of(a), p95Of(b)
		if ap != bp {
			return ap < bp
		}
		aa, ba := avgOf(a), avgOf(b)
		if aa != ba {
			return aa < ba
		}
		if msOf(a) != msOf(b) {
			return msOf(a) < msOf(b)
		}
		return a.IP < b.IP
	})
}
