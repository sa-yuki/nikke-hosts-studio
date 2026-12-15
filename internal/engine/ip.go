package engine

import (
	"net/netip"
	"strings"
)

var badNetworks = func() []netip.Prefix {
	cidrs := []string{
		// IPv4：私网 / CGNAT / 回环 / 链路本地 / 文档与保留段
		"0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8",
		"169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24",
		"192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24",
		"203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4",
		// IPv6：未指定 / 回环 / ULA / 链路本地 / 组播 / 文档段
		"::/128", "::1/128", "fc00::/7", "fe80::/10", "ff00::/8", "2001:db8::/32",
	}
	out := make([]netip.Prefix, 0, len(cidrs))
	for _, c := range cidrs {
		out = append(out, netip.MustParsePrefix(c))
	}
	return out
}()

// parseIP 解析 IP 字面量：去掉空白、方括号和 %zone，IPv4-mapped IPv6 还原为 IPv4。
func parseIP(raw string) (netip.Addr, bool) {
	s := strings.TrimSpace(raw)
	s = strings.TrimPrefix(s, "[")
	s = strings.TrimSuffix(s, "]")
	if i := strings.IndexByte(s, '%'); i >= 0 {
		s = s[:i]
	}
	a, err := netip.ParseAddr(s)
	if err != nil {
		return netip.Addr{}, false
	}
	return a.Unmap(), true
}

// IPVersion 返回 4 / 6；非法字面量返回 0。
func IPVersion(raw string) int {
	a, ok := parseIP(raw)
	if !ok {
		return 0
	}
	if a.Is4() {
		return 4
	}
	return 6
}

// NormIP 规范化 IP 字面量；非法返回空串。
func NormIP(raw string) string {
	a, ok := parseIP(raw)
	if !ok {
		return ""
	}
	return a.String()
}

// IPIsUsable 判断是否值得写入 hosts 的全球单播地址。
func IPIsUsable(raw string) bool {
	a, ok := parseIP(raw)
	if !ok {
		return false
	}
	for _, p := range badNetworks {
		if p.Contains(a) {
			return false
		}
	}
	if !a.IsGlobalUnicast() || a.IsPrivate() || a.IsLoopback() || a.IsLinkLocalUnicast() || a.IsMulticast() {
		return false
	}
	return true
}

// IPLabel 给界面显示用：v4 43.174.12.42 / v6 240e:...。
func IPLabel(ip string) string {
	return "v" + itoa(IPVersion(ip)) + " " + ip
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}
