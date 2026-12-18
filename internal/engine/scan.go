package engine

import (
	"errors"
	"fmt"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Entry 是最终写入 hosts 的一条映射。
type Entry struct {
	Domain string `json:"domain"`
	IP     string `json:"ip"`
	Family int    `json:"family"`
}

// CandidateRow 是某个候选 IP 的检测结果。
type CandidateRow struct {
	IP           string   `json:"ip"`
	Family       int      `json:"family"`
	MS           *int     `json:"ms"`
	Cert         string   `json:"cert"` // ok / invalid / mismatch / fail
	CertText     string   `json:"certText"`
	CertNote     string   `json:"certNote"`
	Kbps         *int     `json:"kbps"`
	Samples      []int    `json:"samples"`
	MultiKbps    *int     `json:"multiKbps"`
	MultiThreads int      `json:"multiThreads"`
	Sources      []string `json:"sources"`
	QuickMS      *int     `json:"quickMs"`
}

// DomainResult 是一个域名的检测结果。
type DomainResult struct {
	Domain          string         `json:"domain"`
	Role            string         `json:"role"`
	Best            string         `json:"best"`
	BestV4          string         `json:"bestV4"`
	BestV6          string         `json:"bestV6"`
	Rows            []CandidateRow `json:"rows"`
	Selected        []string       `json:"selected"`
	RankedBySpeed   bool           `json:"rankedBySpeed"`
	DynamicV6       int            `json:"dynamicV6"`
	DynamicV4       int            `json:"dynamicV4"`
	TotalCandidates int            `json:"totalCandidates"`
	AliveCandidates int            `json:"aliveCandidates"`
	Reason          string         `json:"reason"` // "" / 无可用 / 当前模式跳过
	SpeedTested     bool           `json:"speedTested"`
	TriedSpeed      bool           `json:"triedSpeed"`
}

// ScanRequest 是界面发起检测时传入的参数。
type ScanRequest struct {
	Domains []string `json:"domains"`
	Mode    string   `json:"mode"`
	Speed   bool     `json:"speed"`
}

// ScanResult 是一次检测的完整结果。
type ScanResult struct {
	Mode            string         `json:"mode"`
	ModeLabel       string         `json:"modeLabel"`
	StartedAt       string         `json:"startedAt"`
	DurationMS      int64          `json:"durationMs"`
	Results         []DomainResult `json:"results"`
	Entries         []Entry        `json:"entries"`
	Skipped         []string       `json:"skipped"`
	Target          *SpeedTarget   `json:"target"`
	AssetInfo       *AssetInfo     `json:"assetInfo"`
	Recommended     bool           `json:"recommended"`
	RecommendedPath string         `json:"recommendedPath"`
	Message         string         `json:"message"`
	TargetMessages  []string       `json:"-"`
}

func selectedIPs(info *DomainResult, mode string) []string {
	var ips []string
	switch mode {
	case "ipv4":
		ips = []string{info.BestV4}
	case "ipv6":
		ips = []string{info.BestV6}
	case "both":
		ips = []string{info.BestV4, info.BestV6}
	default:
		ips = []string{info.Best}
	}
	out := []string{}
	for _, ip := range ips {
		if ip != "" && !containsString(out, ip) {
			out = append(out, ip)
		}
	}
	if out == nil {
		out = []string{}
	}
	return out
}

func recommendedEntries(results []DomainResult, mode string) []Entry {
	entries := []Entry{}
	for i := range results {
		for _, ip := range selectedIPs(&results[i], mode) {
			entries = append(entries, Entry{Domain: results[i].Domain, IP: ip, Family: IPVersion(ip)})
		}
	}
	return entries
}

// fastestCertIPs 返回证书通过且延迟已知的候选 IP，按延迟从低到高排序。
func fastestCertIPs(rows []*CandidateRow) []string {
	good := []*CandidateRow{}
	for _, r := range rows {
		if r.Cert == "ok" && r.MS != nil {
			good = append(good, r)
		}
	}
	sort.SliceStable(good, func(i, j int) bool { return msOf(good[i]) < msOf(good[j]) })
	ips := make([]string, 0, len(good))
	for _, r := range good {
		ips = append(ips, r.IP)
	}
	return ips
}

// speedPrecheckRows 下载粗测候选：每个地址族各取延迟最低的几条，再补已知种子。
func speedPrecheckRows(rows []*CandidateRow, seedIPs map[string]bool) []*CandidateRow {
	out := []*CandidateRow{}
	for _, fam := range []int{4, 6} {
		famRows := []*CandidateRow{}
		for _, r := range rows {
			if r.Family == fam {
				famRows = append(famRows, r)
			}
		}
		sort.SliceStable(famRows, func(i, j int) bool { return msOf(famRows[i]) < msOf(famRows[j]) })
		if len(famRows) > SpeedTopPerFamily {
			famRows = famRows[:SpeedTopPerFamily]
		}
		out = append(out, famRows...)
	}
	for _, row := range rows {
		if seedIPs[row.IP] && !containsRow(out, row) {
			out = append(out, row)
		}
	}
	return out
}

func containsRow(list []*CandidateRow, row *CandidateRow) bool {
	for _, r := range list {
		if r == row {
			return true
		}
	}
	return false
}

func msOf(r *CandidateRow) int {
	if r.MS == nil {
		return 999999
	}
	return *r.MS
}

func kbpsOf(r *CandidateRow) int {
	if r.Kbps != nil {
		return *r.Kbps
	}
	return 0
}

func multiOf(r *CandidateRow) int {
	if r.MultiKbps != nil {
		return *r.MultiKbps
	}
	return 0
}

// rankGoodRows 有测速结果时：多线程优先，单线程次之，最后按延迟。
func rankGoodRows(rows []*CandidateRow) {
	sort.SliceStable(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		am, bm := multiOf(a) > 0, multiOf(b) > 0
		if am != bm {
			return am
		}
		ka := multiOf(a)
		if ka == 0 {
			ka = kbpsOf(a)
		}
		kb := multiOf(b)
		if kb == 0 {
			kb = kbpsOf(b)
		}
		if ka != kb {
			return ka > kb
		}
		if kbpsOf(a) != kbpsOf(b) {
			return kbpsOf(a) > kbpsOf(b)
		}
		return msOf(a) < msOf(b)
	})
}

// writeRecommended 按当前模式写出 hosts 推荐清单；没有可用条目时保留旧文件。
func (e *Engine) writeRecommended(results []DomainResult, mode string) bool {
	entries := recommendedEntries(results, mode)
	if len(entries) == 0 {
		e.logf("")
		e.logf("════ 推荐 hosts 清单 ════")
		e.logf("本次没有可写入的地址（模式：%s）。", IPModeLabels[mode])
		e.logf("已保留上次的推荐文件，没有覆盖它。")
		return false
	}
	skipped := []string{}
	for i := range results {
		if len(selectedIPs(&results[i], mode)) == 0 {
			skipped = append(skipped, results[i].Domain)
		}
	}
	domainSet := map[string]bool{}
	width := 16
	for _, en := range entries {
		domainSet[en.Domain] = true
		if len(en.IP) > width {
			width = len(en.IP)
		}
	}
	lines := []string{
		fmt.Sprintf("# NIKKE hosts 推荐配置  (生成于 %s)", time.Now().Format("2006-01-02 15:04:05")),
		"# 由 NIKKE Hosts Studio 自动生成；写入时只改动本文件列出的域名",
		fmt.Sprintf("# IP 版本模式: %s", IPModeLabels[mode]),
		"# 双栈模式下同一域名会有一行 IPv4、一行 IPv6；Windows 通常优先走 IPv6",
		fmt.Sprintf("# 本次共 %d 个域名 / %d 条地址（没列出的域名不会被改动）", len(domainSet), len(entries)),
		"",
	}
	for _, en := range entries {
		lines = append(lines, fmt.Sprintf("%-*s %s", width, en.IP, en.Domain))
	}
	text := strings.Join(lines, "\n") + "\n"
	if err := os.WriteFile(e.paths.Recommended, []byte(text), 0o644); err != nil {
		e.logf("写入推荐文件失败: %v", err)
		return false
	}
	e.logf("")
	e.logf("════ 推荐 hosts 清单 ════")
	for _, line := range strings.Split(strings.TrimRight(text, "\n"), "\n") {
		e.logf("%s", line)
	}
	if len(skipped) > 0 {
		e.logf("注意: %d 个域名在「%s」下没有可用地址，已跳过（保留原记录）：%s",
			len(skipped), IPModeLabels[mode], strings.Join(skipped, ", "))
	}
	e.logf("已保存到: %s", e.paths.Recommended)
	return true
}

type prepInfo struct {
	dns4, dns6, dynV6, dynV4 []string
}

// Scan 执行检测：收集候选、预检、证书校验、完整延迟、云端测速、筛选并写出推荐清单。
func (e *Engine) Scan(req ScanRequest) (*ScanResult, error) {
	ctx, done, err := e.begin()
	if err != nil {
		return nil, err
	}
	defer done()

	mode := req.Mode
	if mode == "" {
		mode = e.LoadIPMode()
	}
	if !validIPMode(mode) {
		return nil, errors.New("请选择有效的写入模式")
	}
	selected := map[string]bool{}
	for _, d := range req.Domains {
		selected[normDomain(d)] = true
	}
	domains := []Domain{}
	for _, row := range Domains {
		if selected[row.Domain] {
			domains = append(domains, row)
		}
	}
	if len(domains) == 0 || len(domains) != len(selected) {
		return nil, errors.New("请选择有效的域名")
	}
	v6OK := e.ipv6EgressOK()
	requestedMode := mode
	mode = normalizeIPMode(mode, v6OK)
	if !e.saveIPMode(mode) {
		return nil, errors.New("无法保存 IP 模式，请检查目录权限")
	}
	e.reloadV6Seeds()
	e.resetDNSCache()

	start := time.Now()
	res := &ScanResult{
		Mode: mode, ModeLabel: IPModeLabels[mode],
		StartedAt: start.Format("2006-01-02 15:04:05"),
		Entries:   []Entry{}, Skipped: []string{}, Results: []DomainResult{},
	}
	if !v6OK {
		e.logf("本机没有可用的 IPv6 出口，已自动禁用 IPv6 相关检测（仅使用 IPv4）")
		if mode != requestedMode {
			e.logf("模式「%s」需要 IPv6，已自动改为「%s」", IPModeLabels[requestedMode], IPModeLabels[mode])
		}
	}
	total := len(domains)

	// ---- 1. 并行准备所有域名的 DNS / 动态发现 ----
	e.emitProgress("prepare", "", 0, total, 3, fmt.Sprintf("正在解析 %d 个域名的候选地址…", total))
	if v6OK {
		e.edgeoneV6Pool()
	}
	if ctx.Err() != nil {
		return nil, errors.New("检测已取消")
	}
	prep := make([]prepInfo, total)
	parallelFor(total, 4, func(i int) {
		domain := domains[i].Domain
		var p prepInfo
		p.dns4 = e.resolveIPs(domain, 4)
		if v6OK {
			p.dns6 = e.resolveIPs(domain, 6)
		}
		if strings.EqualFold(domain, "cloud.nikke-kr.com") {
			if v6OK {
				p.dynV6 = e.discoverCloudfrontV6(domain, 4)
			}
			p.dynV4 = e.discoverCloudfrontV4(domain, 6)
		} else if v6OK && isEdgeOneDomain(domain) {
			p.dynV6 = e.discoverEdgeOneV6(domain, 4)
		}
		prep[i] = p
	})
	if ctx.Err() != nil {
		return nil, errors.New("检测已取消")
	}
	e.emitProgress("scan", "", 0, total, 20, "候选地址就绪，开始逐域名测速与证书校验")

	// ---- 2. 逐域名检测 ----
	for idx, item := range domains {
		if ctx.Err() != nil {
			return nil, errors.New("检测已取消")
		}
		domain := item.Domain
		role := item.Role
		needSpd := item.NeedSpd
		isCloud := strings.EqualFold(domain, "cloud.nikke-kr.com")
		wantCloudSpeed := req.Speed && needSpd && isCloud
		basePercent := 20
		endPercent := 20
		span := 75
		if total > 0 {
			basePercent = 20 + span*idx/total
			endPercent = 20 + span*(idx+1)/total
		}
		// 当前域名内部的测速子阶段落在该域名的进度区间中点，保证进度只增不减。
		speedPercent := basePercent + (endPercent-basePercent)/2
		e.emitProgress("scan", domain, idx+1, total, basePercent, fmt.Sprintf("正在检测 %s", domain))
		e.logf("")
		e.logf("[%d/%d] %s  (%s)", idx+1, total, domain, role)

		p := prep[idx]
		systemAll := map[string]bool{}
		for _, ip := range systemIPs(domain, 4) {
			systemAll[ip] = true
		}
		if v6OK {
			for _, ip := range systemIPs(domain, 6) {
				systemAll[ip] = true
			}
		}
		hostsIPList := e.hostsIPs(domain)
		hostsSet := map[string]bool{}
		for _, ip := range hostsIPList {
			hostsSet[ip] = true
		}
		familyLabel := "EdgeOne"
		if isCloud {
			familyLabel = "CloudFront"
		} else if !isEdgeOneDomain(domain) {
			familyLabel = ""
		}
		dynV6 := p.dynV6
		if v6OK {
			if len(dynV6) > 0 {
				e.logf("      动态发现 %d 条 %s IPv6（已过证书校验）", len(dynV6), familyLabel)
			} else {
				dynV6 = []string{}
				for _, x := range BuiltinV6Seeds[domain] {
					if IPIsUsable(x) {
						dynV6 = append(dynV6, NormIP(x))
					}
				}
				if len(dynV6) > 0 {
					e.logf("      动态发现失败，改用内置 %d 条 %s IPv6", len(dynV6), familyLabel)
				} else if familyLabel == "EdgeOne" {
					e.logf("      没有匹配该域名的 EdgeOne IPv6 候选，仍按 IPv4 检测")
				}
			}
		} else {
			dynV6 = []string{}
		}
		dynV4 := p.dynV4
		if len(dynV4) > 0 {
			e.logf("      动态发现 %d 条 AWS CloudFront IPv4（已过证书校验）", len(dynV4))
		}

		type candSrc struct {
			ip     string
			source string
		}
		rawCands := []candSrc{}
		addRaw := func(ips []string, src string) {
			for _, ip := range ips {
				rawCands = append(rawCands, candSrc{ip, src})
			}
		}
		addRaw(p.dns4, "system_dns")
		if v6OK {
			addRaw(p.dns6, "system_dns")
		}
		for _, ip := range hostsIPList {
			rawCands = append(rawCands, candSrc{ip, "hosts"})
		}
		addRaw(Seeds[domain], "seed")
		if v6OK {
			addRaw(e.v6Seeds[domain], "v6seed")
			addRaw(dynV6, "dynamic_v6")
		}
		addRaw(dynV4, "dynamic_v4")

		cands := []string{}
		sources := map[string][]string{}
		for _, rc := range rawCands {
			if !IPIsUsable(rc.ip) {
				continue
			}
			if !v6OK && IPVersion(rc.ip) == 6 {
				continue
			}
			ip := NormIP(rc.ip)
			if !containsString(sources[ip], rc.source) {
				sources[ip] = append(sources[ip], rc.source)
			}
			if !containsString(cands, ip) {
				cands = append(cands, ip)
			}
		}
		sort.SliceStable(cands, func(i, j int) bool {
			vi, vj := IPVersion(cands[i]), IPVersion(cands[j])
			if vi != vj {
				return vi < vj
			}
			return cands[i] < cands[j]
		})

		// 短超时预检
		quick := make(map[string]*int, len(cands))
		quickSlice := make([]*int, len(cands))
		parallelFor(len(cands), 12, func(i int) {
			quickSlice[i] = e.quickTCP(cands[i])
		})
		for i, ip := range cands {
			quick[ip] = quickSlice[i]
		}
		alive := []string{}
		for _, ip := range cands {
			if quick[ip] != nil {
				alive = append(alive, ip)
			}
		}
		checkIPs := []string{}
		for _, fam := range []int{4, 6} {
			famIPs := []string{}
			for _, ip := range alive {
				if IPVersion(ip) == fam {
					famIPs = append(famIPs, ip)
				}
			}
			sort.SliceStable(famIPs, func(i, j int) bool { return *quick[famIPs[i]] < *quick[famIPs[j]] })
			if len(famIPs) > MaxCheckPerFamily {
				famIPs = famIPs[:MaxCheckPerFamily]
			}
			checkIPs = append(checkIPs, famIPs...)
		}
		checkSet := map[string]bool{}
		for _, ip := range checkIPs {
			checkSet[ip] = true
		}
		if len(checkIPs) < len(alive) {
			e.logf("      预检通过 %d 条，按族取最快 %d 条做详细检测", len(alive), len(checkIPs))
		}

		certMap := map[string]CertResult{}
		latMap := map[string]*int{}
		if len(checkIPs) > 0 {
			certSlice := make([]CertResult, len(checkIPs))
			parallelFor(len(checkIPs), 12, func(i int) {
				certSlice[i] = e.certCheck(checkIPs[i], domain)
			})
			for i, ip := range checkIPs {
				certMap[ip] = certSlice[i]
				latMap[ip] = quick[ip]
			}
			okAlive := []string{}
			for _, ip := range checkIPs {
				if certMap[ip].OK {
					okAlive = append(okAlive, ip)
				}
			}
			sort.SliceStable(okAlive, func(i, j int) bool { return *quick[okAlive[i]] < *quick[okAlive[j]] })
			fullIPs := okAlive
			if len(fullIPs) > LatencyTopN {
				fullIPs = fullIPs[:LatencyTopN]
			}
			fullSlice := make([]*int, len(fullIPs))
			parallelFor(len(fullIPs), 4, func(i int) {
				fullSlice[i] = e.tcpMsCached(fullIPs[i])
			})
			for i, ip := range fullIPs {
				latMap[ip] = fullSlice[i]
			}
		}

		rowPtrs := []*CandidateRow{}
		for _, ip := range cands {
			if quick[ip] == nil {
				continue
			}
			if !checkSet[ip] {
				continue
			}
			ms := latMap[ip]
			if ms == nil {
				continue
			}
			cr, has := certMap[ip]
			if !has {
				cr = CertResult{Text: "失败", State: "fail"}
			}
			row := &CandidateRow{
				IP: ip, Family: IPVersion(ip), MS: ms,
				Cert: cr.State, CertText: cr.Text, CertNote: cr.Note,
				Samples: []int{}, Sources: sources[ip], QuickMS: quick[ip],
			}
			rowPtrs = append(rowPtrs, row)
			marker := ""
			if hostsSet[ip] {
				marker = " ← hosts"
			} else if systemAll[ip] {
				marker = " ← 系统 DNS"
			}
			e.logf("      %-22s %4dms  证书%s%s %s", IPLabel(ip), *ms, cr.Text, marker, cr.Note)
		}

		// 测速样本获取放在候选地址检测之后：用该域名证书通过且延迟最低的地址
		// 去拉取官方清单（catalog.ndb）与测速样本，避免走系统 DNS 解析到的慢地址。
		var chanTarget *SpeedTarget
		if wantCloudSpeed {
			e.emitProgress("target", domain, idx+1, total, speedPercent, "正在用最快地址获取测速样本…")
			target, asset, err := e.pickSpeedTarget(fastestCertIPs(rowPtrs))
			if err != nil {
				return nil, err
			}
			res.Target, res.AssetInfo = target, asset
			e.emit("engine:target", map[string]any{"target": target, "assetInfo": asset})
			chanTarget = target
			if chanTarget == nil {
				e.logf("      （没有 cloud 大文件路径，按延迟 + 证书选）")
			}
		}

		// 下载测速两段式：256KB 粗测 → 2MB×2 单线程 + 4 线程聚合
		speedTested := false
		if chanTarget != nil {
			goodRows := []*CandidateRow{}
			for _, r := range rowPtrs {
				if r.Cert == "ok" && r.MS != nil {
					goodRows = append(goodRows, r)
				}
			}
			seedIPs := map[string]bool{}
			if s := Seeds[domain]; len(s) > 0 {
				seedIPs[s[0]] = true
			}
			speedRows := speedPrecheckRows(goodRows, seedIPs)
			quickSpeed := []*CandidateRow{}
			for _, row := range speedRows {
				if ctx.Err() != nil {
					return nil, errors.New("检测已取消")
				}
				if kbps := downloadOnce(row.IP, chanTarget.Host, chanTarget.Path, QuickSpeedBytes); kbps != nil {
					row.Kbps = kbps
					quickSpeed = append(quickSpeed, row)
				}
			}
			sort.SliceStable(quickSpeed, func(i, j int) bool { return kbpsOf(quickSpeed[i]) > kbpsOf(quickSpeed[j]) })

			finalRows := []*CandidateRow{}
			top := quickSpeed
			if len(top) > SpeedFullTopN {
				top = top[:SpeedFullTopN]
			}
			finalRows = append(finalRows, top...)
			for _, fam := range []int{4, 6} {
				for _, row := range quickSpeed {
					if row.Family == fam {
						if !containsRow(finalRows, row) {
							finalRows = append(finalRows, row)
						}
						break
					}
				}
			}
			for _, row := range quickSpeed {
				if seedIPs[row.IP] && !containsRow(finalRows, row) {
					finalRows = append(finalRows, row)
				}
			}
			for _, row := range finalRows {
				if ctx.Err() != nil {
					return nil, errors.New("检测已取消")
				}
				e.emitProgress("speed", domain, idx+1, total, speedPercent, fmt.Sprintf("正在测速 %s", IPLabel(row.IP)))
				kbps, samples := downloadKbps(row.IP, chanTarget.Host, chanTarget.Path)
				row.Kbps, row.Samples = kbps, samples
				multi, okThreads := downloadMulti(row.IP, chanTarget.Host, chanTarget.Path, SpeedThreads, SpeedThreadBytes)
				row.MultiKbps, row.MultiThreads = multi, okThreads
				if kbps != nil || multi != nil {
					speedTested = true
					single := "失败"
					if kbps != nil {
						single = strconv.Itoa(*kbps) + " KB/s"
					}
					multiTxt := "失败"
					if multi != nil {
						multiTxt = strconv.Itoa(*multi) + " KB/s"
					}
					e.logf("      %-22s  单线程 %s / %d线程 %s", IPLabel(row.IP), single, okThreads, multiTxt)
				}
			}
			if !chanTarget.Reliable {
				e.logf("      （参考样本不参与排序，最终按延迟 + 证书排序）")
			}
		}

		// 选出最优
		good := []*CandidateRow{}
		for _, r := range rowPtrs {
			if r.Cert == "ok" && r.MS != nil {
				good = append(good, r)
			}
		}
		useSpeed := chanTarget != nil && chanTarget.Reliable
		if useSpeed {
			hasSpeed := false
			for _, r := range good {
				if r.MultiKbps != nil || r.Kbps != nil {
					hasSpeed = true
					break
				}
			}
			useSpeed = useSpeed && hasSpeed
		}
		if req.Speed && useSpeed {
			rankGoodRows(good)
		} else {
			sort.SliceStable(good, func(i, j int) bool { return msOf(good[i]) < msOf(good[j]) })
		}
		info := DomainResult{
			Domain: domain, Role: role, Rows: make([]CandidateRow, 0, len(rowPtrs)),
			DynamicV6: len(p.dynV6), DynamicV4: len(p.dynV4),
			TotalCandidates: len(cands), AliveCandidates: len(alive),
			RankedBySpeed: useSpeed, SpeedTested: speedTested, TriedSpeed: chanTarget != nil,
		}
		if len(good) > 0 {
			info.Best = good[0].IP
		}
		for _, r := range good {
			if r.Family == 4 && info.BestV4 == "" {
				info.BestV4 = r.IP
			}
			if r.Family == 6 && info.BestV6 == "" {
				info.BestV6 = r.IP
			}
		}
		rowsOut := make([]CandidateRow, 0, len(rowPtrs))
		for _, r := range rowPtrs {
			rowsOut = append(rowsOut, *r)
		}
		info.Rows = rowsOut
		info.Selected = selectedIPs(&info, mode)
		if len(info.Selected) > 0 {
			labels := make([]string, 0, len(info.Selected))
			for _, ip := range info.Selected {
				labels = append(labels, IPLabel(ip))
			}
			e.logf("      → 选中 %s", strings.Join(labels, " + "))
			if req.Speed && useSpeed {
				anyMulti := false
				for _, r := range good {
					if r.MultiKbps != nil {
						anyMulti = true
						break
					}
				}
				if anyMulti {
					e.logf("        （按多线程聚合吞吐排序，单线程作次关键字）")
				}
			}
			if mode == "auto" && info.BestV4 != "" && info.BestV6 != "" {
				e.logf("        （v4 / v6 都有可用节点，按实测结果选了其中一个；双栈模式可同时写两行）")
			}
		} else if len(good) > 0 {
			info.Reason = "当前模式跳过"
			e.logf("      → 当前模式（%s）下没有可用地址；已找到：%s", IPModeLabels[mode], IPLabel(good[0].IP))
		} else {
			info.Reason = "无可用"
			e.logf("      → 没有可用 IP（证书全不符或连不上）")
		}
		res.Results = append(res.Results, info)
		e.emit("engine:domain", info)
		if total > 0 {
			e.emitProgress("scan", domain, idx+1, total, endPercent, fmt.Sprintf("%s 检测完成", domain))
		}
	}

	// ---- 3. 汇总与推荐清单 ----
	res.Entries = recommendedEntries(res.Results, mode)
	for i := range res.Results {
		if len(res.Results[i].Selected) == 0 {
			res.Skipped = append(res.Skipped, res.Results[i].Domain)
		}
	}
	res.Recommended = e.writeRecommended(res.Results, mode)
	res.RecommendedPath = e.paths.Recommended
	res.DurationMS = time.Since(start).Milliseconds()
	if res.Recommended {
		res.Message = "检测完成"
	} else {
		res.Message = "无可用地址，保留上次清单"
	}
	e.emitProgress("done", "", total, total, 100, res.Message)
	return res, nil
}
