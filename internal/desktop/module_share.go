package desktop

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"html/template"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/sa-yuki/nikke-hosts-studio/internal/engine"
)

const moduleDisplayName = "NIKKE Hosts Studio"

// directRuleExcludedDomains lists registered domains that must NOT receive forced
// DIRECT rules because users commonly route them through proxies or ad-block lists.
var directRuleExcludedDomains = func() map[string]bool {
	m := map[string]bool{
		"www.google-analytics.com": true,
		"www.googletagmanager.com": true,
	}
	for _, d := range engine.ForumDNSOnlyDomains {
		m[strings.ToLower(strings.TrimSuffix(d, "."))] = true
	}
	return m
}()

func NormalizeModuleSource(raw string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", ModuleSourceHosts:
		return ModuleSourceHosts, nil
	case ModuleSourceRecommended:
		return ModuleSourceRecommended, nil
	default:
		return "", errors.New("未知的规则来源")
	}
}

func moduleSourceLabel(source string) string {
	if source == ModuleSourceRecommended {
		return "最近推荐清单"
	}
	return "当前 hosts"
}

type domainIPs struct {
	domain string
	ips    []string
}

func groupSnapshotDomains(snapshot Snapshot) ([]domainIPs, []string, []string) {
	byDomain := make(map[string]struct {
		v4 []string
		v6 []string
	})
	for _, e := range snapshot.Entries {
		d := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(e.Domain), "."))
		ip := strings.TrimSpace(e.IP)
		if d == "" || ip == "" {
			continue
		}
		rec := byDomain[d]
		if engine.IPVersion(ip) == 6 {
			if !containsIP(rec.v6, ip) {
				rec.v6 = append(rec.v6, ip)
			}
		} else {
			if !containsIP(rec.v4, ip) {
				rec.v4 = append(rec.v4, ip)
			}
		}
		byDomain[d] = rec
	}

	domains := make([]string, 0, len(byDomain))
	for d := range byDomain {
		domains = append(domains, d)
	}
	sort.Strings(domains)

	grouped := make([]domainIPs, 0, len(domains))
	var directDomains []string
	var excluded []string
	for _, d := range domains {
		rec := byDomain[d]
		sort.Strings(rec.v4)
		sort.Strings(rec.v6)
		ips := append(append([]string{}, rec.v4...), rec.v6...)
		grouped = append(grouped, domainIPs{domain: d, ips: ips})
		if directRuleExcludedDomains[d] {
			excluded = append(excluded, d)
		} else {
			directDomains = append(directDomains, d)
		}
	}
	return grouped, directDomains, excluded
}

func containsIP(list []string, target string) bool {
	for _, item := range list {
		if item == target {
			return true
		}
	}
	return false
}

func shortSnapshotID(id string) string {
	if len(id) > 8 {
		return id[:8]
	}
	return id
}

func yamlQuote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", "''") + "'"
}

func writeYAMLHosts(b *strings.Builder, indent string, grouped []domainIPs) {
	for _, g := range grouped {
		if len(g.ips) == 1 {
			b.WriteString(indent)
			b.WriteString(yamlQuote(g.domain))
			b.WriteString(": ")
			b.WriteString(yamlQuote(g.ips[0]))
			b.WriteByte('\n')
		} else {
			b.WriteString(indent)
			b.WriteString(yamlQuote(g.domain))
			b.WriteString(":\n")
			for _, ip := range g.ips {
				b.WriteString(indent)
				b.WriteString("  - ")
				b.WriteString(yamlQuote(ip))
				b.WriteByte('\n')
			}
		}
	}
}

func buildINIModule(desc string, grouped []domainIPs, directDomains []string, includeDirect bool) string {
	var b strings.Builder
	b.WriteString("#!name=" + moduleDisplayName + "\n")
	b.WriteString("#!desc=" + desc + "\n")
	b.WriteString("#!system=ios\n\n")
	b.WriteString("[Host]\n")
	for _, g := range grouped {
		b.WriteString(g.domain)
		b.WriteString(" = ")
		b.WriteString(strings.Join(g.ips, ", "))
		b.WriteByte('\n')
	}
	if includeDirect && len(directDomains) > 0 {
		b.WriteString("\n[Rule]\n")
		for _, d := range directDomains {
			b.WriteString("DOMAIN,")
			b.WriteString(d)
			b.WriteString(",DIRECT\n")
		}
	}
	return b.String()
}

func hasIPv6Hosts(grouped []domainIPs) bool {
	for _, g := range grouped {
		for _, ip := range g.ips {
			if engine.IPVersion(ip) == 6 {
				return true
			}
		}
	}
	return false
}

func buildStashOverride(desc string, grouped []domainIPs, directDomains []string, includeDirect bool) string {
	var b strings.Builder
	b.WriteString("name: " + moduleDisplayName + "\n")
	b.WriteString("desc: " + desc + "\n")
	if hasIPv6Hosts(grouped) {
		b.WriteString("ipv6: true\n")
		b.WriteString("dns:\n")
		b.WriteString("  ipv6: true\n")
	}
	b.WriteString("hosts:\n")
	writeYAMLHosts(&b, "  ", grouped)
	if includeDirect && len(directDomains) > 0 {
		b.WriteString("rules:\n")
		for _, d := range directDomains {
			b.WriteString("  - DOMAIN,")
			b.WriteString(d)
			b.WriteString(",DIRECT\n")
		}
	}
	return b.String()
}

func encodeQueryValue(s string) string {
	return strings.ReplaceAll(url.QueryEscape(s), "+", "%20")
}

func jsQuote(s string) string {
	var b strings.Builder
	b.WriteByte('\'')
	for _, r := range s {
		switch r {
		case '\\':
			b.WriteString(`\\`)
		case '\'':
			b.WriteString(`\'`)
		case '\n':
			b.WriteString(`\n`)
		case '\r':
			b.WriteString(`\r`)
		default:
			b.WriteRune(r)
		}
	}
	b.WriteByte('\'')
	return b.String()
}

func buildClashOverrideJS(desc string, grouped []domainIPs, directDomains []string, includeDirect bool) string {
	var b strings.Builder
	b.WriteString("// " + moduleDisplayName + " · Clash / Mihomo 覆写脚本（" + desc + "）\n")
	b.WriteString("// 适用于 Clash Mi（添加覆写 → JS）、Clash Verge Rev、Mihomo Party：合并 hosts 并前插 DIRECT，不覆盖原订阅规则\n")
	b.WriteString("function main(config) {\n")
	b.WriteString("  if (!config || typeof config !== 'object') config = {};\n")
	b.WriteString("  if (!config.dns || typeof config.dns !== 'object') config.dns = {};\n")
	b.WriteString("  config.dns['use-hosts'] = true;\n")
	if hasIPv6Hosts(grouped) {
		b.WriteString("  config.ipv6 = true;\n")
		b.WriteString("  config.dns.ipv6 = true;\n")
	}
	b.WriteString("  var extraHosts = {\n")
	for _, g := range grouped {
		b.WriteString("    ")
		b.WriteString(jsQuote(g.domain))
		b.WriteString(": ")
		if len(g.ips) == 1 {
			b.WriteString(jsQuote(g.ips[0]))
		} else {
			b.WriteByte('[')
			for i, ip := range g.ips {
				if i > 0 {
					b.WriteString(", ")
				}
				b.WriteString(jsQuote(ip))
			}
			b.WriteByte(']')
		}
		b.WriteString(",\n")
	}
	b.WriteString("  };\n")
	b.WriteString("  if (!config.hosts || typeof config.hosts !== 'object') config.hosts = {};\n")
	b.WriteString("  for (var host in extraHosts) {\n")
	b.WriteString("    if (Object.prototype.hasOwnProperty.call(extraHosts, host)) {\n")
	b.WriteString("      config.hosts[host] = extraHosts[host];\n")
	b.WriteString("    }\n")
	b.WriteString("  }\n")
	if includeDirect && len(directDomains) > 0 {
		b.WriteString("  var directRules = [\n")
		for _, d := range directDomains {
			b.WriteString("    ")
			b.WriteString(jsQuote("DOMAIN," + d + ",DIRECT"))
			b.WriteString(",\n")
		}
		b.WriteString("  ];\n")
		b.WriteString("  var existing = Array.isArray(config.rules) ? config.rules : [];\n")
		b.WriteString("  var seen = {};\n")
		b.WriteString("  for (var i = 0; i < directRules.length; i++) seen[directRules[i]] = true;\n")
		b.WriteString("  var merged = directRules.slice();\n")
		b.WriteString("  for (var j = 0; j < existing.length; j++) {\n")
		b.WriteString("    if (!seen[existing[j]]) merged.push(existing[j]);\n")
		b.WriteString("  }\n")
		b.WriteString("  config.rules = merged;\n")
	}
	b.WriteString("  return config;\n")
	b.WriteString("}\n")
	return b.String()
}

func buildClashProfile(desc string, grouped []domainIPs, directDomains []string, includeDirect bool) string {
	var b strings.Builder
	b.WriteString("# " + moduleDisplayName + " · Clash / Mihomo 独立直连配置（无需代理节点）\n")
	b.WriteString("# " + desc + "\n")
	b.WriteString("mode: rule\n")
	b.WriteString("ipv6: true\n")
	b.WriteString("dns:\n")
	b.WriteString("  enable: true\n")
	b.WriteString("  ipv6: true\n")
	b.WriteString("  use-hosts: true\n")
	b.WriteString("  enhanced-mode: redir-host\n")
	b.WriteString("  nameserver:\n")
	b.WriteString("    - 223.5.5.5\n")
	b.WriteString("    - 119.29.29.29\n")
	b.WriteString("hosts:\n")
	writeYAMLHosts(&b, "  ", grouped)
	b.WriteString("proxies: []\n")
	b.WriteString("proxy-groups: []\n")
	b.WriteString("rules:\n")
	if includeDirect {
		for _, d := range directDomains {
			b.WriteString("  - DOMAIN,")
			b.WriteString(d)
			b.WriteString(",DIRECT\n")
		}
	}
	b.WriteString("  - MATCH,DIRECT\n")
	return b.String()
}

func buildEgernModule(desc string, grouped []domainIPs, directDomains []string, includeDirect bool) string {
	var b strings.Builder
	b.WriteString("name: " + moduleDisplayName + "\n")
	b.WriteString("description: " + desc + "\n")
	b.WriteString("dns:\n")
	b.WriteString("  hosts:\n")
	writeYAMLHosts(&b, "    ", grouped)
	if includeDirect && len(directDomains) > 0 {
		b.WriteString("rules:\n")
		for _, d := range directDomains {
			b.WriteString("  - domain:\n")
			b.WriteString("      match: ")
			b.WriteString(yamlQuote(d))
			b.WriteString("\n      policy: DIRECT\n")
		}
	}
	return b.String()
}

// BuildModuleArtifacts builds all supported iOS proxy client modules/overrides
// from a normalized Snapshot.
func BuildModuleArtifacts(snapshot Snapshot, source string, includeDirect bool) ([]ModuleClientArtifact, int, []string) {
	grouped, directDomains, excluded := groupSnapshotDomains(snapshot)
	desc := fmt.Sprintf("NIKKE 游戏/账号/论坛 hosts 加速（来源：%s，%d 个域名，版本 %s）", moduleSourceLabel(source), len(grouped), shortSnapshotID(snapshot.ID))
	iniText := buildINIModule(desc, grouped, directDomains, includeDirect)
	stashText := buildStashOverride(desc, grouped, directDomains, includeDirect)
	clashProfileText := buildClashProfile(desc, grouped, directDomains, includeDirect)
	clashOverrideText := buildClashOverrideJS(desc, grouped, directDomains, includeDirect)
	egernText := buildEgernModule(desc, grouped, directDomains, includeDirect)

	directCount := 0
	if includeDirect {
		directCount = len(directDomains)
	}
	if excluded == nil {
		excluded = []string{}
	}

	artifacts := []ModuleClientArtifact{
		{
			ID:       "shadowrocket",
			Label:    "Shadowrocket",
			Category: "surge",
			Filename: "nikke-hosts.sgmodule",
			Content:  iniText,
			Hint:     "iPhone 相机或小火箭扫一扫即可安装模块；无需代理节点，开直连或配置模式均生效。",
		},
		{
			ID:       "stash",
			Label:    "Stash",
			Category: "clash",
			Filename: "nikke-hosts.stoverride",
			Content:  stashText,
			Hint:     "iPhone 相机扫码一键拉起 Stash 安装覆写，自动合并 hosts 并将直连规则置顶，不影响原有订阅。",
		},
		{
			ID:       "clash-profile",
			Label:    "Clash 独立直连",
			Category: "clash",
			Filename: "nikke-hosts-clash-profile.yaml",
			Content:  clashProfileText,
			Hint:     "适合 Clash Mi 等未配机场订阅的场景：在 Clash Mi「添加配置 → 扫描二维码」扫配置链接码，或用 iPhone 相机扫通用网页引导码一键拉起。",
		},
		{
			ID:       "clash-override",
			Label:    "Clash 覆写脚本",
			Category: "clash",
			Filename: "nikke-hosts-clash-override.js",
			Content:  clashOverrideText,
			Hint:     "适合已有订阅的 Clash Mi（添加覆写 → JS）/ Clash Verge / Mihomo Party 用户，自动合并 hosts 并前插直连规则，不会覆盖原订阅分流。",
		},
		{
			ID:       "surge",
			Label:    "Surge",
			Category: "surge",
			Filename: "nikke-hosts.sgmodule",
			Content:  iniText,
			Hint:     "用 iPhone 相机扫码一键拉起 Surge 安装模块，同名覆盖更新，不改动主配置。",
		},
		{
			ID:       "loon",
			Label:    "Loon",
			Category: "surge",
			Filename: "nikke-hosts.plugin",
			Content:  iniText,
			Hint:     "用 iPhone 相机扫码一键拉起 Loon 安装插件，导入后开启插件即可生效。",
		},
		{
			ID:       "egern",
			Label:    "Egern",
			Category: "egern",
			Filename: "nikke-hosts-egern.yaml",
			Content:  egernText,
			Hint:     "用 iPhone 相机扫码一键拉起 Egern 安装模块，通过 dns.hosts 与直连规则生效。",
		},
	}
	return artifacts, directCount, excluded
}

func attachArtifactURLs(artifacts []ModuleClientArtifact, baseURL string) []ModuleClientArtifact {
	out := make([]ModuleClientArtifact, len(artifacts))
	encName := encodeQueryValue(moduleDisplayName)
	for i, a := range artifacts {
		a.FileURL = baseURL + a.Filename
		enc := encodeQueryValue(a.FileURL)
		switch a.ID {
		case "shadowrocket":
			a.InstallURL = "shadowrocket://install?module=" + enc
		case "stash":
			a.InstallURL = "stash://install-override?url=" + enc
		case "clash-profile":
			a.InstallURL = "clash://install-config?url=" + enc + "&name=" + encName
		case "clash-override":
			a.InstallURL = ""
		case "surge":
			a.InstallURL = "surge:///install-module?url=" + enc
		case "loon":
			a.InstallURL = "loon://import?plugin=" + enc
		case "egern":
			a.InstallURL = "egern:/modules/new?name=" + encName + "&url=" + enc
		}
		out[i] = a
	}
	return out
}

type moduleFileEntry struct {
	contentType string
	formatLabel string
	content     []byte
}

type moduleBundle struct {
	snapshot           Snapshot
	source             string
	includeDirectRules bool
	directRuleCount    int
	excludedDirect     []string
	artifacts          []ModuleClientArtifact
	files              map[string]moduleFileEntry
	landingHTML        []byte
}

var landingTemplate = template.Must(template.New("landing").Parse(`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>NIKKE Hosts Studio · iOS 模块导入</title>
<style>
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#ffffff;--ink:#111827;--muted:#6b7280;--bd:#e5e7eb;--btn:#111827;--btn-ink:#ffffff;--sub:#f3f4f6;--ok:#047857;--ok-bg:#ecfdf5}
@media (prefers-color-scheme:dark){:root{--bg:#0d0f14;--card:#151922;--ink:#f3f4f6;--muted:#9ca3af;--bd:#262d3d;--btn:#f3f4f6;--btn-ink:#111827;--sub:#1e2433;--ok:#34d399;--ok-bg:#064e3b}}
*{box-sizing:border-box}
body{margin:0;padding:18px 14px 36px;background:var(--bg);color:var(--ink);font:14px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue",sans-serif}
.wrap{max-width:520px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
.card{background:var(--card);border:1px solid var(--bd);border-radius:14px;padding:14px}
h1{font-size:18px;margin:0 0 4px}
.meta{font-size:12px;color:var(--muted)}
.tip{background:var(--ok-bg);color:var(--ok);border-radius:10px;padding:10px 12px;font-size:12.5px}
.group{font-size:12px;font-weight:600;color:var(--muted);margin:0 0 8px;text-transform:uppercase;letter-spacing:.03em}
.item{display:flex;flex-direction:column;gap:8px;padding:10px 0;border-top:1px solid var(--bd)}
.item:first-of-type{border-top:0;padding-top:0}
.item-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
.name{font-weight:600;font-size:14.5px}
.file{font:11.5px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--muted)}
.hint{font-size:12px;color:var(--muted);margin:0}
.actions{display:flex;flex-wrap:wrap;gap:8px}
.btn{display:inline-flex;align-items:center;justify-content:center;padding:8px 12px;border-radius:9px;text-decoration:none;font-size:13px;font-weight:600;border:1px solid var(--bd);background:var(--sub);color:var(--ink);cursor:pointer}
.btn.primary{background:var(--btn);color:var(--btn-ink);border-color:transparent}
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <h1>NIKKE Hosts Studio</h1>
    <div class="meta">{{.SourceLabel}} · {{.Domains}} 个域名 · 版本 {{.ShortID}}</div>
  </div>
  <div class="tip">选择你手机上的代理软件一键导入。导入完成后即可关闭电脑，手机不会断网，切 5G 流量同样可用。</div>
  <div class="card">
    <div class="group">Surge 系模块（Shadowrocket / Surge / Loon）</div>
    {{range .SurgeItems}}
    <div class="item">
      <div class="item-top"><span class="name">{{.Label}}</span><span class="file">{{.Filename}}</span></div>
      <p class="hint">{{.Hint}}</p>
      <div class="actions">
        {{if .InstallHref}}<a class="btn primary" href="{{.InstallHref}}">一键导入 {{.Label}}</a>{{end}}
        <a class="btn" href="{{.FileHref}}">下载文件</a>
      </div>
    </div>
    {{end}}
  </div>
  <div class="card">
    <div class="group">Clash / Mihomo 内核（Stash / Clash Mi）</div>
    {{range .ClashItems}}
    <div class="item">
      <div class="item-top"><span class="name">{{.Label}}</span><span class="file">{{.Filename}}</span></div>
      <p class="hint">{{.Hint}}</p>
      <div class="actions">
        {{if .AltInstallHref}}<a class="btn primary" href="{{.AltInstallHref}}">{{.AltInstallLabel}}</a>{{end}}
        {{if .InstallHref}}<a class="btn{{if not .AltInstallHref}} primary{{end}}" href="{{.InstallHref}}">一键导入 {{.Label}}</a>{{end}}
        <a class="btn" href="{{.FileHref}}">下载文件</a>
        <button class="btn" type="button" data-copy="{{.FileURL}}">复制链接</button>
      </div>
    </div>
    {{end}}
  </div>
  <div class="card">
    <div class="group">Egern</div>
    {{range .EgernItems}}
    <div class="item">
      <div class="item-top"><span class="name">{{.Label}}</span><span class="file">{{.Filename}}</span></div>
      <p class="hint">{{.Hint}}</p>
      <div class="actions">
        {{if .InstallHref}}<a class="btn primary" href="{{.InstallHref}}">一键导入 {{.Label}}</a>{{end}}
        <a class="btn" href="{{.FileHref}}">下载文件</a>
      </div>
    </div>
    {{end}}
  </div>
</div>
<script>
document.querySelectorAll('[data-copy]').forEach(function(btn){
  btn.addEventListener('click',function(){
    var v=btn.getAttribute('data-copy')||'';
    if(navigator.clipboard&&navigator.clipboard.writeText){
      navigator.clipboard.writeText(v).then(function(){btn.textContent='已复制';setTimeout(function(){btn.textContent='复制链接'},1600);});
    }else{
      window.prompt('请手动复制链接：',v);
    }
  });
});
</script>
</body>
</html>`))

type landingItem struct {
	Label           string
	Filename        string
	Hint            string
	FileURL         string
	FileHref        template.URL
	InstallHref     template.URL
	AltInstallLabel string
	AltInstallHref  template.URL
}

func renderLandingHTML(snapshot Snapshot, source string, artifacts []ModuleClientArtifact) []byte {
	data := struct {
		SourceLabel string
		Domains     int
		ShortID     string
		SurgeItems  []landingItem
		ClashItems  []landingItem
		EgernItems  []landingItem
	}{
		SourceLabel: moduleSourceLabel(source),
		Domains:     snapshot.Domains,
		ShortID:     shortSnapshotID(snapshot.ID),
	}
	for _, a := range artifacts {
		item := landingItem{
			Label:       a.Label,
			Filename:    a.Filename,
			Hint:        a.Hint,
			FileURL:     a.FileURL,
			FileHref:    template.URL(a.Filename),
			InstallHref: template.URL(a.InstallURL),
		}
		if a.ID == "clash-profile" && a.FileURL != "" {
			item.AltInstallLabel = "一键导入 Clash Mi"
			item.AltInstallHref = template.URL("clashmi://install-config?url=" + encodeQueryValue(a.FileURL) + "&name=" + encodeQueryValue(moduleDisplayName))
		}
		switch a.Category {
		case "surge":
			data.SurgeItems = append(data.SurgeItems, item)
		case "clash":
			data.ClashItems = append(data.ClashItems, item)
		default:
			data.EgernItems = append(data.EgernItems, item)
		}
	}
	var buf bytes.Buffer
	_ = landingTemplate.Execute(&buf, data)
	return buf.Bytes()
}

func buildModuleBundle(snapshot Snapshot, source string, includeDirect bool, baseURL string) *moduleBundle {
	rawArtifacts, directCount, excluded := BuildModuleArtifacts(snapshot, source, includeDirect)
	artifacts := attachArtifactURLs(rawArtifacts, baseURL)
	files := make(map[string]moduleFileEntry, 6)
	for _, a := range artifacts {
		ct := "text/plain; charset=utf-8"
		if strings.HasSuffix(a.Filename, ".yaml") || strings.HasSuffix(a.Filename, ".stoverride") {
			ct = "text/yaml; charset=utf-8"
		} else if strings.HasSuffix(a.Filename, ".js") {
			ct = "application/javascript; charset=utf-8"
		}
		label := a.Label
		if a.Filename == "nikke-hosts.sgmodule" {
			label = "Shadowrocket / Surge"
		}
		files[a.Filename] = moduleFileEntry{
			contentType: ct,
			formatLabel: label,
			content:     []byte(a.Content),
		}
	}
	return &moduleBundle{
		snapshot:           snapshot,
		source:             source,
		includeDirectRules: includeDirect,
		directRuleCount:    directCount,
		excludedDirect:     excluded,
		artifacts:          artifacts,
		files:              files,
		landingHTML:        renderLandingHTML(snapshot, source, artifacts),
	}
}

type moduleHTTPService struct {
	adapter       Adapter
	adapterPrefix netip.Prefix
	prefixValid   bool
	token         string
	port          int
	baseURL       string
	bundle        atomic.Pointer[moduleBundle]
	mu            sync.Mutex
	stats         ModuleShareState
	listener      net.Listener
	server        *http.Server
	done          chan error
}

func randomModuleToken() (string, error) {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

func newModuleHTTPService(adapter Adapter, snapshot Snapshot, source string, includeDirect bool) (*moduleHTTPService, error) {
	token, err := randomModuleToken()
	if err != nil {
		return nil, fmt.Errorf("生成分发令牌失败: %w", err)
	}
	prefix, pErr := netip.ParsePrefix(adapter.Prefix)
	s := &moduleHTTPService{
		adapter:       adapter,
		adapterPrefix: prefix,
		prefixValid:   pErr == nil,
		token:         token,
		done:          make(chan error, 1),
	}
	s.bundle.Store(buildModuleBundle(snapshot, source, includeDirect, ""))
	s.stats = ModuleShareState{
		Running:            true,
		Status:             "running",
		Source:             source,
		IncludeDirectRules: includeDirect,
		Adapter:            adapter,
		Snapshot:           snapshot,
		StartedAt:          time.Now().UnixMilli(),
	}
	return s, nil
}

func (s *moduleHTTPService) start(port int) error {
	if port < 0 || port > 65535 {
		return errors.New("无效分发端口")
	}
	rawListener, err := net.Listen("tcp4", net.JoinHostPort(s.adapter.IP, strconv.Itoa(port)))
	if err != nil {
		return fmt.Errorf("局域网模块分发端口不可用: %w", err)
	}
	tcpAddr, ok := rawListener.Addr().(*net.TCPAddr)
	if !ok || tcpAddr.Port <= 0 {
		rawListener.Close()
		return errors.New("无法读取分发监听端口")
	}
	s.port = tcpAddr.Port
	s.baseURL = fmt.Sprintf("http://%s/m/%s/", net.JoinHostPort(s.adapter.IP, strconv.Itoa(s.port)), s.token)
	cur := s.bundle.Load()
	s.bundle.Store(buildModuleBundle(cur.snapshot, cur.source, cur.includeDirectRules, s.baseURL))

	s.listener = &limitedListener{Listener: rawListener, permits: make(chan struct{}, 16)}
	s.server = &http.Server{
		Handler:           http.HandlerFunc(s.serveHTTP),
		ReadHeaderTimeout: 3 * time.Second,
		ReadTimeout:       5 * time.Second,
		WriteTimeout:      5 * time.Second,
		IdleTimeout:       5 * time.Second,
		MaxHeaderBytes:    4096,
	}
	s.server.SetKeepAlivesEnabled(false)
	go func() {
		err := s.server.Serve(s.listener)
		if errors.Is(err, http.ErrServerClosed) {
			err = nil
		}
		s.done <- err
	}()
	return nil
}

func (s *moduleHTTPService) serveHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	addr, err2 := netip.ParseAddr(host)
	if err != nil || err2 != nil || !s.prefixValid || !s.adapterPrefix.Contains(addr.Unmap()) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	if !s.allowedRequestHost(r.Host) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	if !strings.HasPrefix(r.URL.Path, "/m/") {
		http.NotFound(w, r)
		return
	}
	rest := strings.TrimPrefix(r.URL.Path, "/m/")
	slash := strings.IndexByte(rest, '/')
	if slash <= 0 {
		http.NotFound(w, r)
		return
	}
	gotToken := rest[:slash]
	if subtle.ConstantTimeCompare([]byte(gotToken), []byte(s.token)) != 1 {
		http.NotFound(w, r)
		return
	}
	target := rest[slash+1:]
	bundle := s.bundle.Load()

	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Frame-Options", "DENY")

	if target == "" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'")
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodGet {
			_, _ = w.Write(bundle.landingHTML)
		}
		return
	}

	file, ok := bundle.files[target]
	if !ok {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", file.contentType)
	w.Header().Set("Content-Disposition", fmt.Sprintf(`inline; filename="%s"`, target))
	if target == "nikke-hosts-clash-profile.yaml" {
		w.Header().Set("Profile-Title", moduleDisplayName)
	}
	w.WriteHeader(http.StatusOK)
	if r.Method == http.MethodGet {
		_, _ = w.Write(file.content)
		s.recordDownload(addr.Unmap().String(), file.formatLabel)
	}
}

func (s *moduleHTTPService) allowedRequestHost(rawHost string) bool {
	if s.port <= 0 {
		return true
	}
	trimmed := strings.TrimSpace(rawHost)
	if trimmed == "" {
		return false
	}
	expectedWithPort := net.JoinHostPort(s.adapter.IP, strconv.Itoa(s.port))
	if strings.EqualFold(trimmed, expectedWithPort) {
		return true
	}
	if strings.EqualFold(trimmed, s.adapter.IP) {
		return true
	}
	return false
}

func (s *moduleHTTPService) recordDownload(clientIP, formatLabel string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.stats.Downloads++
	s.stats.LastClientIP = clientIP
	s.stats.LastFormat = formatLabel
	s.stats.LastDownloadAt = time.Now().UnixMilli()
}

func (s *moduleHTTPService) reload(snapshot Snapshot, source string, includeDirect bool) error {
	if err := validateSnapshot(snapshot); err != nil {
		return err
	}
	normSource, err := NormalizeModuleSource(source)
	if err != nil {
		return err
	}
	s.bundle.Store(buildModuleBundle(snapshot, normSource, includeDirect, s.baseURL))
	return nil
}

func (s *moduleHTTPService) state() ModuleShareState {
	s.mu.Lock()
	defer s.mu.Unlock()
	bundle := s.bundle.Load()
	st := s.stats
	st.Port = s.port
	st.LandingURL = s.baseURL
	st.Source = bundle.source
	st.IncludeDirectRules = bundle.includeDirectRules
	st.Snapshot = bundle.snapshot
	st.DirectRuleCount = bundle.directRuleCount
	st.ExcludedDirect = append([]string{}, bundle.excludedDirect...)
	st.Artifacts = append([]ModuleClientArtifact{}, bundle.artifacts...)
	return st
}

func (s *moduleHTTPService) close() {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if s.server != nil {
		_ = s.server.Shutdown(ctx)
	}
	if s.listener != nil {
		_ = s.listener.Close()
	}
}
