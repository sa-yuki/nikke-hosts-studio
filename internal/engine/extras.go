package engine

import (
	"errors"
	"fmt"
	"os"
	"regexp"
	"strings"
	"time"
)

// V6SeedItem 是一条 IPv6 候选（手填或内置）。
type V6SeedItem struct {
	Domain  string `json:"domain"`
	IP      string `json:"ip"`
	Builtin bool   `json:"builtin"`
}

// PathInfo 暴露给界面的本地文件位置。
type PathInfo struct {
	Base          string `json:"base"`
	Hosts         string `json:"hosts"`
	BackupDir     string `json:"backupDir"`
	Recommended   string `json:"recommended"`
	ConfigFile    string `json:"configFile"`
	IPv6SeedsFile string `json:"ipv6SeedsFile"`
	SpeedCache    string `json:"speedCache"`
	ApplyLog      string `json:"applyLog"`
	DefaultReport string `json:"defaultReport"`
}

// State 是界面刷新时读取的完整本地状态。
type State struct {
	Version         string       `json:"version"`
	IsAdmin         bool         `json:"isAdmin"`
	HostsExists     bool         `json:"hostsExists"`
	Mode            string       `json:"mode"`
	ModeLabel       string       `json:"modeLabel"`
	Domains         []Domain     `json:"domains"`
	Current         []HostsEntry `json:"current"`
	RawHostsLines   []string     `json:"rawHostsLines"`
	Entries         []Entry      `json:"entries"`
	RecommendedText string       `json:"recommendedText"`
	RecommendedTime string       `json:"recommendedTime"`
	HasRecommended  bool         `json:"hasRecommended"`
	Backups         []BackupInfo `json:"backups"`
	V6Seeds         []V6SeedItem `json:"v6Seeds"`
	BuiltinV6       []V6SeedItem `json:"builtinV6"`
	SpeedCache      string       `json:"speedCache"`
	SpeedMeta       *speedMeta   `json:"speedMeta"`
	ApplyLogTail    []string     `json:"applyLogTail"`
	Paths           PathInfo     `json:"paths"`
	DNSIPv4Count    int          `json:"dnsIPv4Count"`
	DNSIPv6Count    int          `json:"dnsIPv6Count"`
	DOHCount        int          `json:"dohCount"`
	IPv6Available   bool         `json:"ipv6Available"`
}

// GetState 汇总当前 hosts、推荐清单、备份、候选与配置，供界面整体刷新。
func (e *Engine) GetState() State {
	e.reloadV6Seeds()
	v6OK := e.ipv6EgressOK()
	st := State{
		Version:       Version,
		IsAdmin:       IsAdmin(),
		Mode:          e.LoadIPMode(),
		Domains:       Domains,
		Entries:       []Entry{},
		Backups:       e.Backups(),
		SpeedCache:    e.readSpeedCache(),
		SpeedMeta:     e.readSpeedMeta(),
		ApplyLogTail:  e.TailApplyLog(40),
		V6Seeds:       []V6SeedItem{},
		BuiltinV6:     []V6SeedItem{},
		DNSIPv4Count:  len(IPv4DNSServers),
		DNSIPv6Count:  len(IPv6DNSServers),
		DOHCount:      len(DOHServers),
		IPv6Available: v6OK,
	}
	st.ModeLabel = IPModeLabels[st.Mode]
	st.Paths = PathInfo{
		Base: e.paths.Base, Hosts: e.paths.Hosts, BackupDir: e.paths.BackupDir,
		Recommended: e.paths.Recommended, ConfigFile: e.paths.ConfigFile,
		IPv6SeedsFile: e.paths.IPv6SeedsFile, SpeedCache: e.paths.SpeedCache,
		ApplyLog: e.paths.ApplyLog, DefaultReport: e.paths.DefaultReport,
	}
	// 单次读取 hosts 同时提取生效记录与原始行，避免重复读盘解析。
	if text, _, err := ReadHostsFile(e.paths.Hosts); err == nil {
		st.HostsExists = true
		st.Current = hostsRecordsFromText(text)
		st.RawHostsLines = hostsRawLinesFromText(text)
	} else {
		if _, statErr := os.Stat(e.paths.Hosts); statErr == nil {
			st.HostsExists = true
		}
		st.Current = []HostsEntry{}
		st.RawHostsLines = []string{}
	}
	// 单次读取推荐清单同时解析条目与展示文本。
	if raw, err := os.ReadFile(e.paths.Recommended); err == nil {
		st.HasRecommended = true
		st.RecommendedText = strings.TrimPrefix(string(raw), "\uFEFF")
		if info, err := os.Stat(e.paths.Recommended); err == nil {
			st.RecommendedTime = info.ModTime().Format("2006-01-02 15:04:05")
		}
		for _, line := range splitHostsLines(st.RecommendedText) {
			rec := ParseHostsLine(line)
			if rec == nil {
				continue
			}
			for _, h := range rec.Hosts {
				d := normDomain(h)
				if !IsValidDomain(d) || !IPIsUsable(rec.IP) {
					continue
				}
				st.Entries = append(st.Entries, Entry{Domain: d, IP: rec.IP, Family: IPVersion(rec.IP)})
			}
		}
	}
	// 手填 IPv6 候选（按域名在 DOMAINS 中的顺序）
	v6Seeds := e.v6SeedsSnapshot()
	added := map[string]bool{}
	for _, d := range Domains {
		for _, ip := range v6Seeds[d.Domain] {
			st.V6Seeds = append(st.V6Seeds, V6SeedItem{Domain: d.Domain, IP: ip})
			added[d.Domain+"|"+ip] = true
		}
	}
	for domain, ips := range v6Seeds {
		for _, ip := range ips {
			if !added[domain+"|"+ip] {
				st.V6Seeds = append(st.V6Seeds, V6SeedItem{Domain: domain, IP: ip})
			}
		}
	}
	for _, d := range Domains {
		for _, ip := range BuiltinV6Seeds[d.Domain] {
			if IPIsUsable(ip) {
				st.BuiltinV6 = append(st.BuiltinV6, V6SeedItem{Domain: d.Domain, IP: NormIP(ip), Builtin: true})
			}
		}
	}
	if st.ApplyLogTail == nil {
		st.ApplyLogTail = []string{}
	}
	return st
}

// SeedTestResult 是添加 IPv6 候选后的测试结果。
type SeedTestResult struct {
	Domain    string `json:"domain"`
	IP        string `json:"ip"`
	Added     bool   `json:"added"`
	Already   bool   `json:"already"`
	Message   string `json:"message"`
	TCPOK     bool   `json:"tcpOk"`
	LatencyMS *int   `json:"latencyMs"`
	Cert      string `json:"cert"`
	CertNote  string `json:"certNote"`
	Usable    bool   `json:"usable"`
}

// AddV6Seed 校验并追加一条手填 IPv6 候选，然后立即测试延迟与证书。
func (e *Engine) AddV6Seed(domain, ipRaw string) (*SeedTestResult, error) {
	if !e.ipv6EgressOK() {
		return nil, errors.New("本机没有可用的 IPv6 出口，IPv6 相关功能已自动禁用")
	}
	domain = normDomain(domain)
	validDomain := false
	for _, d := range Domains {
		if d.Domain == domain {
			validDomain = true
			break
		}
	}
	if !validDomain {
		return nil, errors.New("只支持游戏内置域名列表里的域名")
	}
	raw := strings.Trim(strings.TrimSpace(ipRaw), "[]")
	if IPVersion(raw) != 6 {
		return nil, errors.New("不是合法的 IPv6 地址")
	}
	ip := NormIP(raw)
	if !IPIsUsable(ip) {
		return nil, errors.New("这个地址不是全局单播（回环/链路本地/内网/保留段），不写入")
	}
	e.reloadV6Seeds()
	res := &SeedTestResult{Domain: domain, IP: ip}
	builtin := []string{}
	for _, x := range BuiltinV6Seeds[domain] {
		builtin = append(builtin, NormIP(x))
	}
	res.Already = containsString(e.v6SeedsFor(domain), ip) || containsString(builtin, ip)
	if !res.Already {
		f, err := os.OpenFile(e.paths.IPv6SeedsFile, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
		if err != nil {
			return nil, fmt.Errorf("写入失败: %v", err)
		}
		_, werr := fmt.Fprintf(f, "%s %s\n", ip, domain)
		_ = f.Close()
		if werr != nil {
			return nil, fmt.Errorf("写入失败: %v", werr)
		}
		e.reloadV6Seeds()
		res.Added = true
		res.Message = "已追加到: " + e.paths.IPv6SeedsFile
	} else {
		res.Message = "这个候选已经在内置列表/文件里了，直接测试。"
	}
	e.logf("测试 %s ...", IPLabel(ip))
	ms := tcpMs(ip, DefaultPort, LatencyRounds, LatencyWarmup, LatencyTimeoutMS*time.Millisecond)
	if ms == nil {
		res.Message += " · TCP 443 连不上（本机 IPv6 不通 / 地址失效 / 对端没开）"
		return res, nil
	}
	res.TCPOK = true
	res.LatencyMS = ms
	chain, note := strictTLSCheck(ip, domain, 6*time.Second)
	res.Cert = chain
	res.CertNote = note
	res.Usable = chain == CertOK
	if res.Usable {
		res.Message += " · 证书校验通过，这条地址可用"
	} else {
		res.Message += " · 证书" + chain + "，游戏会拒绝这个地址，建议换一个"
	}
	return res, nil
}

// RemoveV6Seed 从 ipv6-seeds.txt 删除一条手填候选。
func (e *Engine) RemoveV6Seed(domain, ip string) error {
	domain = normDomain(domain)
	ip = NormIP(ip)
	raw, err := os.ReadFile(e.paths.IPv6SeedsFile)
	if err != nil {
		return errors.New("还没有手填的候选文件")
	}
	lines := strings.Split(strings.ReplaceAll(string(raw), "\r\n", "\n"), "\n")
	kept := []string{}
	removed := false
	for _, line := range lines {
		d, p, ok := parseSeedLine(line)
		if ok && d == domain && p == ip {
			removed = true
			continue
		}
		kept = append(kept, line)
	}
	if !removed {
		return errors.New("没有找到这条手填候选")
	}
	text := strings.TrimRight(strings.Join(kept, "\n"), "\n")
	if text != "" {
		text += "\n"
	}
	if err := os.WriteFile(e.paths.IPv6SeedsFile, []byte(text), 0o644); err != nil {
		return err
	}
	e.reloadV6Seeds()
	return nil
}

// SpeedPathResult 是设置测速路径的结果。
type SpeedPathResult struct {
	Action  string `json:"action"` // cleared / set / invalid
	Path    string `json:"path"`
	Kbps    *int   `json:"kbps"`
	Cached  bool   `json:"cached"`
	Message string `json:"message"`
}

var speedPathRe = regexp.MustCompile(`cloud\.nikke-kr\.com(/[^\s"']+)|^(/[^\s"']+)$`)

// SetSpeedPath 设置或清除 cloud 测速路径缓存（raw 为 "0" 时清除）。
func (e *Engine) SetSpeedPath(raw string) (*SpeedPathResult, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, errors.New("已取消")
	}
	if raw == "0" {
		if err := os.Remove(e.paths.SpeedCache); err != nil {
			return &SpeedPathResult{Action: "cleared", Message: "没有可清除的缓存"}, nil
		}
		return &SpeedPathResult{Action: "cleared", Message: "已清除测速路径缓存"}, nil
	}
	m := speedPathRe.FindStringSubmatch(raw)
	if m == nil {
		return nil, errors.New("没认出格式：需要以 / 开头的路径，或含 cloud.nikke-kr.com 的完整 URL")
	}
	path := m[1]
	if path == "" {
		path = m[2]
	}
	_, kbps := e.downloadHost("cloud.nikke-kr.com", path)
	if kbps == nil {
		return nil, errors.New("路径能访问但没有数据返回（可能是很小的文件，或地址都连不上）")
	}
	cached := e.writeSpeedCache(path)
	msg := fmt.Sprintf("有效！实测 %d KB/s。", *kbps)
	if cached {
		msg += " 已缓存，下次测速会自动使用。"
	} else {
		msg += " 路径有效，但不像大文件，未写入缓存。"
	}
	return &SpeedPathResult{Action: "set", Path: path, Kbps: kbps, Cached: cached, Message: msg}, nil
}
