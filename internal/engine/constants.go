package engine

// 检测引擎的静态常量。

const (
	LatencyRounds    = 4
	LatencyWarmup    = 1
	LatencyTimeoutMS = 1500
	// 联机网关（*-lobby / *-match）稳定性采样：预热 1 次后连续建连 10 次，
	// 统计 P95 / 抖动 / 重传尖峰 / 失败次数，避免只看 4 次握手最小值。
	StabilityProbes      = 10
	StabilityWarmup      = 1
	StabilityTimeoutMS   = 1500
	StabilitySpikeWeight = 80  // 每次重传尖峰折算的毫秒惩罚
	StabilityFailWeight  = 500 // 每次建连失败折算的毫秒惩罚
	SpeedBytes           = 2 * 1024 * 1024
	SpeedSamples         = 2
	SpeedTimeCap         = 6 // 秒
	SpeedTopPerFamily    = 5
	SpeedFullTopN        = 8
	SpeedThreads         = 4
	SpeedThreadBytes     = 512 * 1024
	LatencyTopN          = 6
	MaxCheckPerFamily    = 8
	QuickSpeedBytes      = 256 * 1024
	DNSTimeoutMS         = 1000
	DOHTokenTimeoutMS    = 2500
	MaxResolvePerFamily  = 20
	ScanPrepareWorkers   = 12  // 准备阶段（DNS / 动态发现）并发域名数
	ScanWorkers          = 12  // 域名检测阶段并发域名数
	SpeedPrecheckWorkers = 4   // 下载粗测并发数
	DetectCacheTTL       = 180 // 秒
	SpeedMetaTTL         = 12 * 3600
	IPv6EgressCacheTTL   = 300 // 秒
	DefaultPort          = 443
)

// IPMode 是 hosts 写入模式。
var IPModes = []string{"auto", "ipv4", "ipv6", "both"}

var IPModeLabels = map[string]string{
	"auto": "自动（每个域名在 IPv4 / IPv6 里选实测最优）",
	"ipv4": "仅 IPv4",
	"ipv6": "仅 IPv6",
	"both": "双栈（同时写 A 和 AAAA 两行）",
}

var IPModeShort = map[string]string{"auto": "自动", "ipv4": "仅 IPv4", "ipv6": "仅 IPv6", "both": "双栈"}

// 内置公共 DNS（UDP 53），国内优先，海外补足；查询时全部并行。
var IPv4DNSServers = []string{
	"223.5.5.5", "223.6.6.6", // AliDNS
	"119.29.29.29",                       // DNSPod / 腾讯
	"114.114.114.114", "114.114.115.115", // 114DNS
	"180.76.76.76", "1.2.4.8", "210.2.4.8", // 百度 / CNNIC
	"8.8.8.8", "8.8.4.4", // Google
	"1.1.1.1", "1.0.0.1", // Cloudflare
	"9.9.9.9", "149.112.112.112", // Quad9（安全过滤）
	"9.9.9.10", "149.112.112.10", // Quad9（无过滤）
	"208.67.222.222", "208.67.220.220", // OpenDNS
	"94.140.14.14", "94.140.15.15", // AdGuard
	"76.76.2.0", "76.76.10.0", // ControlD
	"185.222.222.222", "45.11.45.11", // DNS.SB
	"45.90.28.0", "45.90.30.0", // NextDNS anycast
	"101.101.101.101", "101.102.103.104", // Quad101
	"77.88.8.8", "77.88.8.1", // Yandex DNS
	"74.82.42.42",            // Hurricane Electric
	"64.6.64.6", "64.6.65.6", // Verisign Public DNS
	"185.228.168.9", "185.228.169.9", // CleanBrowsing Security
	"8.26.56.26", "8.20.247.20", // Comodo Secure DNS
}

var IPv6DNSServers = []string{
	"2400:3200::1", "2400:3200:baba::1", // AliDNS
	"2402:4e00::", "2402:4e00:1::", // DNSPod / 腾讯
	"240c::6666", "240c::6644", // CFIEC IPv6 DNS
	"2606:4700:4700::1111", "2606:4700:4700::1001", // Cloudflare
	"2001:4860:4860::8888", "2001:4860:4860::8844", // Google
	"2620:fe::fe", "2620:fe::9", // Quad9（安全过滤）
	"2620:fe::10", "2620:fe::fe:10", // Quad9（无过滤）
	"2620:119:35::35", "2620:119:53::53", // OpenDNS
	"2a10:50c0::ad1:ff", "2a10:50c0::ad2:ff", // AdGuard
	"2606:1a40::", "2606:1a40:1::", // ControlD
	"2a09::", "2a11::", // DNS.SB
	"2a07:a8c0::", "2a07:a8c1::", // NextDNS anycast
	"2001:de4::101", "2001:de4::102", // Quad101
	"2001:67c:28a4::", "2a01:3a0:53:53::", // UncensoredDNS anycast / unicast
	"2a02:6b8::feed:0ff", "2a02:6b8:0:1::feed:0ff", // Yandex DNS
	"2001:470:20::2",                     // Hurricane Electric
	"2620:74:1b::1:1", "2620:74:1c::2:2", // Verisign Public DNS
	"2a0d:2a00:1::2", "2a0d:2a00:2::2", // CleanBrowsing Security
}

// 内置 DoH（RFC 8484，POST application/dns-message）。
// 仅保留原有的 doh.pub：国内 DoH 与国内 UDP 同出口，对 NIKKE 域名同样返回黑洞记录，
// 堆更多国内端点不会带来可用候选；实测海外 DoH 在当前网络全部超时/被重置，也不可用。
var DOHServers = []string{
	"https://doh.pub/dns-query", // DNSPod / 腾讯
}

// IPv6 出口探测目标：只做提示，不用于丢弃候选。
var IPv6EgressProbes = []string{
	"2400:3200::1",         // AliDNS
	"2606:4700:4700::1111", // Cloudflare DNS
	"2001:4860:4860::8888", // Google DNS
}

// 域名分组：core 为各服共用的核心域名，forum 为 NIKKE 官方论坛（blablalink）相关域名，其余为区服网关。
const (
	DomainGroupCore   = "core"
	DomainGroupForum  = "forum"
	DomainGroupGlobal = "global"
	DomainGroupJP     = "jp"
	DomainGroupUS     = "us"
	DomainGroupKR     = "kr"
	DomainGroupSEA    = "sea"
	DomainGroupHMT    = "hmt"
)

// Domain 是一个游戏 / 官方论坛域名及其用途、所属分组、是否做下载测速。
type Domain struct {
	Domain  string `json:"domain"`
	Role    string `json:"role"`
	Group   string `json:"group"`
	NeedSpd bool   `json:"needSpeed"`
}

var Domains = []Domain{
	{"nikke-jp.com", "主域名", DomainGroupCore, false},
	{"nikke-kr.com", "主域名", DomainGroupCore, false},
	{"nikke-en.com", "主域名", DomainGroupCore, false},
	{"cloud.nikke-kr.com", "资源下载", DomainGroupCore, true},
	{"cos-dev.nikke-kr.com", "资源下载", DomainGroupCore, true},
	{"global-lobby.nikke-kr.com", "国际服网关", DomainGroupGlobal, false},
	{"global-match.nikke-kr.com", "国际服网关", DomainGroupGlobal, false},
	{"jp-lobby.nikke-kr.com", "日服网关", DomainGroupJP, false},
	{"jp-match.nikke-kr.com", "日服网关", DomainGroupJP, false},
	{"us-lobby.nikke-kr.com", "北美网关", DomainGroupUS, false},
	{"us-match.nikke-kr.com", "北美网关", DomainGroupUS, false},
	{"kr-lobby.nikke-kr.com", "韩服网关", DomainGroupKR, false},
	{"kr-match.nikke-kr.com", "韩服网关", DomainGroupKR, false},
	{"sea-lobby.nikke-kr.com", "东南亚网关", DomainGroupSEA, false},
	{"sea-match.nikke-kr.com", "东南亚网关", DomainGroupSEA, false},
	{"hmt-lobby.nikke-kr.com", "港澳台网关", DomainGroupHMT, false},
	{"hmt-match.nikke-kr.com", "港澳台网关", DomainGroupHMT, false},
	// NIKKE 官方论坛（https://www.blablalink.com）页面、接口与静态资源域名。
	{"www.blablalink.com", "论坛主站", DomainGroupForum, false},
	{"api.blablalink.com", "论坛 API", DomainGroupForum, false},
	{"sg-cdn.blablalink.com", "论坛图片", DomainGroupForum, false},
	{"sg-tools-cdn.blablalink.com", "论坛静态", DomainGroupForum, false},
	{"sg-lipcommunity.playerinfinite.com", "社区头像", DomainGroupForum, false},
	{"sg-lipcommunity-cdn.levelinfinite.com", "社区图片", DomainGroupForum, false},
	{"sg-community.playerinfinite.com", "社区内容", DomainGroupForum, false},
	{"sg-gpts.playerinfinite.com", "社区字体", DomainGroupForum, false},
	{"common-web.intlgame.com", "登录 SDK", DomainGroupForum, false},
}

// Seeds 内置历史 IPv4 候选。
var Seeds = func() map[string][]string {
	seed := map[string][]string{
		"nikke-jp.com":          {"43.174.12.42", "43.132.85.192", "43.174.75.53", "175.99.198.179", "43.152.182.96"},
		"nikke-kr.com":          {"43.174.12.42", "43.132.85.192", "43.174.12.42", "175.99.198.179", "43.152.182.96"},
		"nikke-en.com":          {"43.174.12.42", "43.132.65.38", "43.132.85.192", "175.99.198.179"},
		"cloud.nikke-kr.com":    {"108.156.144.16", "43.174.12.42", "18.65.214.31", "18.155.202.10", "18.65.216.36"},
		"cos-dev.nikke-kr.com":  {"43.174.196.205", "43.152.186.225"},
		"jp-lobby.nikke-kr.com": {"43.174.250.69", "43.174.196.205", "18.65.214.31", "43.152.186.163"},
		"jp-match.nikke-kr.com": {"43.174.250.69", "43.174.196.205", "43.152.43.101"},
		"us-lobby.nikke-kr.com": {"43.174.196.205", "43.152.186.225", "43.174.250.69"},
		"us-match.nikke-kr.com": {"43.174.196.205", "43.152.186.225", "43.174.250.69"},
		// NIKKE 官方论坛（blablalink）相关域名：EdgeOne 边缘 / 源站实测可用地址（2026-12-18 验证）。
		"www.blablalink.com":                    {"43.174.32.193", "43.174.52.35", "43.152.14.167", "43.174.128.123"},
		"api.blablalink.com":                    {"101.32.174.59"},
		"sg-cdn.blablalink.com":                 {"43.174.32.193", "43.174.52.35", "43.152.14.167", "43.174.128.123"},
		"sg-tools-cdn.blablalink.com":           {"43.174.32.193", "43.174.52.35", "43.152.14.167", "43.174.128.123"},
		"sg-lipcommunity.playerinfinite.com":    {"43.174.32.193", "43.174.52.35", "43.152.14.167", "43.174.128.123"},
		"sg-lipcommunity-cdn.levelinfinite.com": {"43.174.32.193", "43.174.52.35", "43.152.14.167", "43.174.128.123"},
		"sg-community.playerinfinite.com":       {"150.109.28.70"},
		"sg-gpts.playerinfinite.com":            {"43.174.32.193", "43.174.52.35", "43.152.14.167", "43.174.128.123"},
		"common-web.intlgame.com":               {"43.174.127.245", "43.168.147.110", "43.168.152.146", "43.168.156.73"},
	}
	for _, d := range Domains {
		if d.Group == DomainGroupForum {
			continue // 论坛域名使用各自实测的 EdgeOne / 源站地址，不追加游戏边缘 IP
		}
		seed[d.Domain] = append(seed[d.Domain], "43.174.250.69")
	}
	return seed
}()

// BuiltinV6Seeds 内置 IPv6 兜底候选（已逐个验证过证书的 域名 -> 地址 组合）。
var BuiltinV6Seeds = func() map[string][]string {
	m := map[string][]string{
		"cloud.nikke-kr.com": {
			"2600:9000:20ef:e200:b:7be6:e1c0:93a1",
			"2600:9000:20ef:f200:b:7be6:e1c0:93a1",
			"2600:9000:20ef:fc00:b:7be6:e1c0:93a1",
			"2600:9000:20ea:3c00:1b:ef38:3680:21",
			"2600:9000:20ea:4000:1b:ef38:3680:21",
			"2600:9000:20ea:8c00:1b:ef38:3680:21",
			"2600:9000:201d:1200:18:a6f3:c0:21",
			"2600:9000:201d:2200:18:a6f3:c0:21",
			"2600:9000:201d:5400:18:a6f3:c0:21",
			"2600:9000:28ac:2600:1d:4618:5c80:21",
		},
		"cos-dev.nikke-kr.com":  {"240d:c010:15c:1::158"},
		"us-lobby.nikke-kr.com": {"240d:c010:15c:1::158"},
		"us-match.nikke-kr.com": {"240d:c010:15c:1::158"},
	}
	for _, d := range []string{
		"jp-lobby.nikke-kr.com", "jp-match.nikke-kr.com",
		"kr-lobby.nikke-kr.com", "kr-match.nikke-kr.com",
		"global-lobby.nikke-kr.com", "global-match.nikke-kr.com",
		"sea-lobby.nikke-kr.com", "sea-match.nikke-kr.com",
		"hmt-lobby.nikke-kr.com", "hmt-match.nikke-kr.com",
	} {
		m[d] = []string{"240d:c010:81:2:2c00::3c", "240d:c010:81:2:2c00::59"}
	}
	return m
}()

// CloudFront / EdgeOne 探针域名。
var CloudFrontV6Donors = []string{"d1.awsstatic.com", "aws.amazon.com", "docs.aws.amazon.com"}
var CloudFrontV4Donors = CloudFrontV6Donors

var EdgeOneV6Donors = []string{
	"www.qq.com", "edgeone.ai", "www.tencent.com", "cloud.tencent.com", "dnspod.cn",
}

var EdgeOneDNSServers = []string{
	"2606:4700:4700::1111", "2606:4700:4700::1001",
	"2001:4860:4860::8888", "2001:4860:4860::8844",
	"2620:fe::fe", "2620:fe::9",
}

const (
	CloudOrigin             = "https://cloud.nikke-kr.com"
	LauncherVersionURL      = "https://www.jupiterlauncher.com/api/v1/fleet.repo.game.RepoSVC/GetVersion"
	EpinelPSGameConfigRaw   = "https://raw.githubusercontent.com/EpinelPS/EpinelPS/main/EpinelPS/gameconfig.json"
	BundledGameVersion      = "154.8.6"
	CloudFrontDiscoveryTTL  = 300
	EdgeOneDiscoveryTTL     = 300
	DefaultSpeedBytesThread = SpeedThreads * SpeedThreadBytes
)

var GitHubMirrors = []string{
	"https://gh-proxy.com/",
	"https://xsadwsd.kdns.fr/",
	"https://github.ednovas.xyz/",
	"https://tvv.tw/",
	"https://ghproxy.imciel.com/",
	"https://fastgit.cc/",
}

var CurrentCloudPaths = []string{
	"/prdenv/154-c1495893d5/staticdata/data/qa-261203-12b/588579/mpk/StaticData.pack",
}

const (
	CurrentChunkBase  = "/prdenv/154-b81bacd0d4/StandaloneWindows64/pck/core/154.8.b19"
	CurrentPatchRoot  = "/prdenv/154-b81bacd0d4/StandaloneWindows64/pck"
	CurrentChunkPath  = CurrentChunkBase + "/chunk/e96082245d6be914db81c23967d2fdbf.pak"
	KnownCatalogPath  = CurrentChunkBase + "/catalog.ndb"
	KnownCatalogSize  = 27623175
	KnownCatalogFPPrt = "d4c487b0939572ab78b8b51b891d06dc0b1df7290f565c7ff1e190aedc17b489"
)

var DefaultCloudPaths = append(append([]string{}, CurrentCloudPaths...),
	"/prdenv/153-b264a06854/StandaloneWindows64/pck/core/153.6.p12/catalog.ndb")

// DefaultTarget 是体检用的内置默认地址（2026-11-20 验证可用）。
type DefaultTarget struct {
	Domain string
	IP     string
}

var DefaultTargets = []DefaultTarget{
	{"cloud.nikke-kr.com", "108.156.144.16"},
	{"nikke-en.com", "43.174.12.42"},
	{"nikke-jp.com", "43.174.12.42"},
	{"nikke-kr.com", "43.174.12.42"},
	{"jp-lobby.nikke-kr.com", "43.174.250.69"},
	{"jp-match.nikke-kr.com", "43.174.250.69"},
	{"kr-lobby.nikke-kr.com", "43.174.250.69"},
	{"kr-match.nikke-kr.com", "43.174.250.69"},
	{"global-lobby.nikke-kr.com", "43.174.250.69"},
	{"global-match.nikke-kr.com", "43.174.250.69"},
	{"sea-lobby.nikke-kr.com", "43.174.250.69"},
	{"sea-match.nikke-kr.com", "43.174.250.69"},
	{"hmt-lobby.nikke-kr.com", "43.174.250.69"},
	{"hmt-match.nikke-kr.com", "43.174.250.69"},
	{"us-match.nikke-kr.com", "43.174.196.205"},
	{"us-lobby.nikke-kr.com", "43.174.196.205"},
	{"cos-dev.nikke-kr.com", "43.174.196.205"},
	// NIKKE 官方论坛（blablalink）相关域名（2026-12-18 验证可用）。
	{"www.blablalink.com", "43.174.32.193"},
	{"api.blablalink.com", "101.32.174.59"},
	{"sg-cdn.blablalink.com", "43.174.32.193"},
	{"sg-tools-cdn.blablalink.com", "43.174.32.193"},
	{"sg-lipcommunity.playerinfinite.com", "43.174.32.193"},
	{"sg-lipcommunity-cdn.levelinfinite.com", "43.174.32.193"},
	{"sg-community.playerinfinite.com", "150.109.28.70"},
	{"sg-gpts.playerinfinite.com", "43.174.32.193"},
	{"common-web.intlgame.com", "43.174.127.245"},
}
