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
	SpeedSamples         = 1 // 单线程只采一次 2MB，避免逐个候选串行测速耗时翻倍
	SpeedTimeCap         = 6 // 秒
	SpeedTopPerFamily    = 5
	SpeedFullTopN        = 4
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

// 内置公共 DNS（UDP 53），国内优先，东亚与非 ECS 境外节点补足；查询时全部并行。
var IPv4DNSServers = []string{
	"223.5.5.5", "223.6.6.6", // AliDNS
	"119.29.29.29", "119.28.28.28", // DNSPod / 腾讯
	"180.184.1.1", "180.184.2.2", // 火山引擎 / 字节 TrafficRoute
	"114.114.114.114", "114.114.115.115", // 114DNS
	"180.76.76.76", // 百度
	"8.8.8.8", "8.8.4.4", // Google
	"1.1.1.1", "1.0.0.1", // Cloudflare
	"9.9.9.9", "149.112.112.112", // Quad9（安全过滤）
	"9.9.9.10", "149.112.112.10", // Quad9（无过滤）
	"208.67.222.222", "208.67.220.220", // OpenDNS
	"94.140.14.140", "94.140.14.141", // AdGuard（无过滤，避免屏蔽统计/账号依赖）
	"76.76.2.0", "76.76.10.0", // ControlD（无过滤）
	"185.222.222.222", "45.11.45.11", // DNS.SB
	"45.90.28.0", "45.90.30.0", // NextDNS anycast
	"101.101.101.101", "101.102.103.104", // Quad101（台湾 TWNIC）
	"168.126.63.1", "168.126.63.2", // KT（韩国电信）
	"210.220.163.82", "219.250.36.130", // SK Broadband（韩国）
	"156.154.70.1", "156.154.71.1", // Neustar / Vercara UltraDNS
	"193.17.47.1", "185.43.135.1", // CZ.NIC ODVR
	"4.2.2.1", "4.2.2.3", // Level3 / Lumen
	"84.200.69.80", "84.200.70.40", // DNS.WATCH（无过滤）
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
	"2a10:50c0::1:ff", "2a10:50c0::2:ff", // AdGuard（无过滤）
	"2606:1a40::", "2606:1a40:1::", // ControlD（无过滤）
	"2a09::", "2a11::", // DNS.SB
	"2a07:a8c0::", "2a07:a8c1::", // NextDNS anycast
	"2001:de4::101", "2001:de4::102", // Quad101（台湾 TWNIC）
	"2610:a1:1018::1", "2610:a1:1019::1", // Neustar / Vercara UltraDNS
	"2001:148f:ffff::1", "2001:148f:fffe::1", // CZ.NIC ODVR
	"2001:1608:10:25::1c04:b12f", "2001:1608:10:25::9249:d69b", // DNS.WATCH
	"2001:67c:28a4::", "2a01:3a0:53:53::", // UncensoredDNS anycast / unicast
	"2a02:6b8::feed:0ff", "2a02:6b8:0:1::feed:0ff", // Yandex DNS
	"2001:470:20::2",                     // Hurricane Electric
	"2620:74:1b::1:1", "2620:74:1c::2:2", // Verisign Public DNS
	"2a0d:2a00:1::2", "2a0d:2a00:2::2", // CleanBrowsing Security
}

// 内置 DoH（RFC 8484，POST application/dns-message）。
// 保留腾讯 DNSPod 与阿里 IP 直连（免域名引导解析）互为备份，避免单点故障并绕过运营商 UDP 53 劫持；
// 实测海外 DoH 在国内直连网络下全部超时/被重置，暂不纳入。
var DOHServers = []string{
	"https://doh.pub/dns-query",   // DNSPod / 腾讯
	"https://223.5.5.5/dns-query", // AliDNS（IP 直连）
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

// Domain 是一个游戏 / 账号 / 官方论坛域名及其用途、所属分组、是否做下载测速。
type Domain struct {
	Domain  string `json:"domain"`
	Role    string `json:"role"`
	Group   string `json:"group"`
	NeedSpd bool   `json:"needSpeed"`
}

// LevelInfinitePassDomains 覆盖账号页面及生产登录 / 客服 SDK 的依赖，包含共用的论坛资源。
var LevelInfinitePassDomains = []string{
	"pass.levelinfinite.com",
	"api-pass.levelinfinite.com",
	"content.levelinfinite.com",
	"sg-act.playerinfinite.com",
	"account.levelinfinite.com",
	"li-sg.intlgame.com",
	"common-web.intlgame.com",
	"global.captcha.gtimg.com",
	"sg.captcha.qcloud.com",
	"openapi.smartlink.intlgame.com",
	"cdn-apac.onetrust.com",
	"geolocation.onetrust.com",
	"cdn.aihelp.net",
	"iegg.aihelp.net",
	"cdn-go.cn",
	"sg-dr.intlgame.com",
	"www.google-analytics.com",
	"www.googletagmanager.com",
	"sg-lipcommunity.playerinfinite.com",
	"sg-lipcommunity-cdn.levelinfinite.com",
	"rumt-sg.com",
}

// ForumDomains 包含 blablalink 页面、登录区服与共用组件的完整检测集合。
var ForumDomains = []string{
	"www.blablalink.com", "api.blablalink.com", "sg-cdn.blablalink.com",
	"sg-tools-cdn.blablalink.com", "sg-lipcommunity.playerinfinite.com",
	"sg-lipcommunity-cdn.levelinfinite.com", "sg-community.playerinfinite.com", "sg-gpts.playerinfinite.com",
	"common-web.intlgame.com", "rumt-sg.com", "na-report.playerinfinite.com",
	"cdn-apac.onetrust.com", "geolocation.onetrust.com", "privacyportal-apac.onetrust.com",
	"aws-na.intlgame.com", "aws-na-dr.intlgame.com", "sg.intlgame.com", "sg-dr.intlgame.com",
	"global.captcha.gtimg.com", "www.youtube.com",
}

// ForumDNSOnlyDomains 没有经过验证的内置 IP；检测时仅用运行时解析并严格校验证书。
var ForumDNSOnlyDomains = []string{"www.youtube.com"}

var Domains = []Domain{
	{"nikke-jp.com", "主域名", DomainGroupCore, false},
	{"nikke-kr.com", "主域名", DomainGroupCore, false},
	{"nikke-en.com", "主域名", DomainGroupCore, false},
	{"cloud.nikke-kr.com", "资源下载", DomainGroupCore, true},
	{"cos-dev.nikke-kr.com", "资源下载", DomainGroupCore, true},
	{"pass.levelinfinite.com", "账号登录", DomainGroupCore, false},
	{"api-pass.levelinfinite.com", "账号 API", DomainGroupCore, false},
	{"content.levelinfinite.com", "账号内容", DomainGroupCore, false},
	{"sg-act.playerinfinite.com", "账号活动", DomainGroupCore, false},
	{"account.levelinfinite.com", "账号站点", DomainGroupCore, false},
	{"li-sg.intlgame.com", "登录接口", DomainGroupCore, false},
	{"global.captcha.gtimg.com", "验证码静态", DomainGroupCore, false},
	{"sg.captcha.qcloud.com", "验证码接口", DomainGroupCore, false},
	{"openapi.smartlink.intlgame.com", "账号链接", DomainGroupCore, false},
	{"cdn-apac.onetrust.com", "Cookie 配置", DomainGroupCore, false},
	{"geolocation.onetrust.com", "Cookie 定位", DomainGroupCore, false},
	{"cdn.aihelp.net", "客服组件", DomainGroupCore, false},
	{"iegg.aihelp.net", "客服接口", DomainGroupCore, false},
	{"cdn-go.cn", "监控 SDK", DomainGroupCore, false},
	{"sg-dr.intlgame.com", "账号上报", DomainGroupCore, false},
	{"www.google-analytics.com", "账号统计", DomainGroupCore, false},
	{"www.googletagmanager.com", "统计 SDK", DomainGroupCore, false},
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
	{"rumt-sg.com", "论坛性能上报", DomainGroupForum, false},
	{"na-report.playerinfinite.com", "论坛统计上报", DomainGroupForum, false},
	{"privacyportal-apac.onetrust.com", "Cookie 回执", DomainGroupForum, false},
	{"aws-na.intlgame.com", "国际服登录", DomainGroupForum, false},
	{"aws-na-dr.intlgame.com", "国际服上报", DomainGroupForum, false},
	{"sg.intlgame.com", "港澳台登录", DomainGroupForum, false},
	{"www.youtube.com", "嵌入视频", DomainGroupForum, false},
}

// Seeds 内置历史 IPv4 候选。
var Seeds = func() map[string][]string {
	seed := map[string][]string{
		"nikke-jp.com":          {"43.174.12.42", "43.132.85.192", "43.174.75.53", "175.99.198.179", "43.152.182.96"},
		"nikke-kr.com":          {"43.174.12.42", "43.132.85.192", "175.99.198.179", "43.152.182.96"},
		"nikke-en.com":          {"43.174.12.42", "43.132.65.38", "43.132.85.192", "175.99.198.179"},
		"cloud.nikke-kr.com":    {"108.156.144.16", "43.174.12.42", "18.65.214.31", "18.155.202.10", "18.65.216.36"},
		"cos-dev.nikke-kr.com":  {"43.174.196.205", "43.152.186.225"},
		"jp-lobby.nikke-kr.com": {"43.174.250.69", "43.174.196.205", "18.65.214.31", "43.152.186.163"},
		"jp-match.nikke-kr.com": {"43.174.250.69", "43.174.196.205", "43.152.43.101"},
		"us-lobby.nikke-kr.com": {"43.174.196.205", "43.152.186.225", "43.174.250.69"},
		"us-match.nikke-kr.com": {"43.174.196.205", "43.152.186.225", "43.174.250.69"},
		// Level Infinite Pass：2026-12-23 直连严格 TLS / HTTP 200 验证的 EdgeOne 地址。
		"pass.levelinfinite.com": {"43.174.53.130", "43.146.23.116", "43.132.84.153"},
		// 页面请求及生产 SDK 依赖：2026-12-23 逐域名直连严格 TLS 验证。
		"api-pass.levelinfinite.com":     {"101.32.174.59"},
		"content.levelinfinite.com":      {"150.109.28.70"},
		"sg-act.playerinfinite.com":      {"43.134.152.232"},
		"account.levelinfinite.com":      {"43.168.117.43", "43.175.119.223"},
		"li-sg.intlgame.com":             {"43.174.76.9", "43.174.79.15", "43.152.182.46"},
		"global.captcha.gtimg.com":       {"211.97.81.105", "211.97.84.124", "43.168.117.36", "43.168.117.39", "43.168.117.43"},
		"sg.captcha.qcloud.com":          {"157.255.202.214", "157.255.219.116", "43.153.127.231", "43.159.158.221"},
		"openapi.smartlink.intlgame.com": {"34.160.93.202"},
		"cdn-apac.onetrust.com":          {"104.18.32.137", "172.64.155.119"},
		"geolocation.onetrust.com":       {"104.18.32.137", "172.64.155.119"},
		"cdn.aihelp.net":                 {"154.41.93.240", "104.18.62.4"},
		"iegg.aihelp.net":                {"124.156.173.70", "169.53.40.82", "169.55.254.202", "169.61.195.139"},
		"cdn-go.cn":                      {"211.97.94.62", "211.97.94.102", "43.168.118.28"},
		"sg-dr.intlgame.com":             {"101.32.113.182"},
		"www.google-analytics.com":       {"58.254.137.225"},
		"www.googletagmanager.com":       {"58.254.149.169", "58.254.149.233", "58.254.137.169", "58.254.137.233"},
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
		// 独立上报服务的公网 DNS 地址，2026-12-23 直连严格 TLS / HTTP 验证。
		"rumt-sg.com":                  {"43.156.86.55"},
		"na-report.playerinfinite.com": {"43.159.190.215"},
		// blablalink 页面及两个公开登录区服实际请求，2026-12-23 严格 TLS 验证。
		"privacyportal-apac.onetrust.com": {"104.18.32.137", "172.64.155.119"},
		"aws-na.intlgame.com":             {"52.9.103.145", "18.144.119.195"},
		"aws-na-dr.intlgame.com":          {"54.67.42.177", "52.8.75.212"},
		"sg.intlgame.com":                 {"43.153.253.165", "170.106.135.218"},
		// www.youtube.com 当前公共 DNS 受污染；不内置未通过播放器资源验证的地址。
	}
	for _, d := range Domains {
		if d.Group == DomainGroupForum || containsString(LevelInfinitePassDomains, d.Domain) {
			continue // 账号 / 论坛域名使用各自实测的边缘 / 源站地址，不追加游戏边缘 IP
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
	"2001:de4::101", "2606:1a40::", "2a09::",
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
	{"pass.levelinfinite.com", "43.174.53.130"}, // 2026-12-23 严格 TLS / HTTP 200 验证
	// 账号页面依赖：2026-12-23 直连严格 TLS 验证。
	{"api-pass.levelinfinite.com", "101.32.174.59"},
	{"content.levelinfinite.com", "150.109.28.70"},
	{"sg-act.playerinfinite.com", "43.134.152.232"},
	{"account.levelinfinite.com", "43.168.117.43"},
	{"li-sg.intlgame.com", "43.174.76.9"},
	{"global.captcha.gtimg.com", "211.97.81.105"},
	{"sg.captcha.qcloud.com", "157.255.202.214"},
	{"openapi.smartlink.intlgame.com", "34.160.93.202"},
	{"cdn-apac.onetrust.com", "104.18.32.137"},
	{"geolocation.onetrust.com", "104.18.32.137"},
	{"cdn.aihelp.net", "154.41.93.240"},
	{"iegg.aihelp.net", "124.156.173.70"},
	{"cdn-go.cn", "211.97.94.62"},
	{"sg-dr.intlgame.com", "101.32.113.182"},
	{"www.google-analytics.com", "58.254.137.225"},
	{"www.googletagmanager.com", "58.254.149.169"},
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
	{"rumt-sg.com", "43.156.86.55"},
	{"na-report.playerinfinite.com", "43.159.190.215"},
	{"privacyportal-apac.onetrust.com", "104.18.32.137"},
	{"aws-na.intlgame.com", "52.9.103.145"},
	{"aws-na-dr.intlgame.com", "54.67.42.177"},
	{"sg.intlgame.com", "43.153.253.165"},
}
