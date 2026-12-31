package engine

import (
	"errors"
	"fmt"
	"os"
	"strings"
	"time"
)

// DefaultCheckRow 是默认地址体检的一行结果。
type DefaultCheckRow struct {
	Domain    string `json:"domain"`
	IP        string `json:"ip"`
	Family    int    `json:"family"`
	Source    string `json:"source"` // hosts / 内置
	MS        *int   `json:"ms"`
	Cert      string `json:"cert"`      // OK / 超时 / 不符 / 过期 / 不受信 / 失败 / 不通
	CertState string `json:"certState"` // ok / timeout / mismatch / invalid / fail / dead
	Note      string `json:"note"`
	Kbps      *int   `json:"kbps"`
}

// DefaultCheckResult 是默认地址体检的完整结果。
type DefaultCheckResult struct {
	Rows        []DefaultCheckRow `json:"rows"`
	OK          int               `json:"ok"`
	Bad         int               `json:"bad"`
	Dead        int               `json:"dead"`
	Timeout     int               `json:"timeout"`
	Missing     []Entry           `json:"missing"`
	SpeedPath   string            `json:"speedPath"`
	Summary     string            `json:"summary"`
	Advice      string            `json:"advice"`
	GeneratedAt string            `json:"generatedAt"`
	ReportPath  string            `json:"reportPath"`
}

type defaultTarget struct {
	Domain string
	IP     string
	Source string
}

func isDownloadDomain(domain string) bool {
	return domain == "cloud.nikke-kr.com" || domain == "cos-dev.nikke-kr.com" ||
		strings.Contains(domain, "myqcloud.com") || strings.Contains(domain, "gamenative")
}

// loadDefaultTargets 默认目标清单 = hosts 里现有的记录（A + AAAA）+ 内置默认（缺的补上）。
func (e *Engine) loadDefaultTargets() []defaultTarget {
	inHosts := map[string][]string{}
	order := []string{}
	for _, rec := range e.HostsRecords() {
		if _, ok := inHosts[rec.Domain]; !ok {
			order = append(order, rec.Domain)
		}
		if !containsString(inHosts[rec.Domain], rec.IP) {
			inHosts[rec.Domain] = append(inHosts[rec.Domain], rec.IP)
		}
	}
	targets := []defaultTarget{}
	for _, dt := range DefaultTargets {
		if ips, ok := inHosts[dt.Domain]; ok {
			for _, hostIP := range ips {
				targets = append(targets, defaultTarget{dt.Domain, hostIP, "hosts"})
			}
			delete(inHosts, dt.Domain)
		} else {
			targets = append(targets, defaultTarget{dt.Domain, dt.IP, "内置"})
		}
	}
	for _, domain := range order {
		for _, ip := range inHosts[domain] {
			targets = append(targets, defaultTarget{domain, ip, "hosts"})
		}
	}
	return targets
}

// CheckDefaults 逐条体检 hosts 现有记录 + 内置默认地址（不读游戏日志）。
func (e *Engine) CheckDefaults() (*DefaultCheckResult, error) {
	ctx, done, err := e.begin()
	if err != nil {
		return nil, err
	}
	defer done()

	targets := e.loadDefaultTargets()
	skippedV6 := 0
	if !e.ipv6EgressOK() {
		kept := make([]defaultTarget, 0, len(targets))
		for _, t := range targets {
			if IPVersion(t.IP) == 6 {
				skippedV6++
				continue
			}
			kept = append(kept, t)
		}
		targets = kept
	}
	if len(targets) == 0 {
		return nil, errors.New("没有可测的目标（IPv6 相关检测已自动禁用）")
	}
	speedPath := ""
	hasDownload := false
	for _, t := range targets {
		if t.Domain == "cloud.nikke-kr.com" || t.Domain == "cos-dev.nikke-kr.com" {
			hasDownload = true
		}
	}
	if hasDownload {
		e.logf("")
		cached := e.readSpeedCache()
		if cached != "" && e.pathWorksIPsContext(ctx, cached, "", nil) {
			speedPath = cached
			e.logf("  下载域名会用缓存路径测速：%s", truncate(cached, 60))
		} else if ctx.Err() == nil {
			e.logf("  没有可用的资源路径，下载域名只测延迟（不影响其它结论）")
		}
	}
	if ctx.Err() != nil {
		e.logf("已取消体检")
		e.emitProgress("cancelled", "", 0, len(targets), 0, "已取消")
		return nil, errors.New("已取消体检")
	}

	mode := e.LoadIPMode()
	e.emitProgress("defaults", "", 0, len(targets), 0, "正在体检默认地址…")
	e.logf("")
	e.logf("════ 按默认地址检测（hosts 现有记录 + 内置默认，不读日志）════")
	nBuiltin := 0
	for _, t := range targets {
		if t.Source == "内置" {
			nBuiltin++
		}
	}
	if nBuiltin > 0 {
		e.logf("其中 %d 条用的是内置默认地址（hosts 里没有）", nBuiltin)
	}
	if skippedV6 > 0 {
		e.logf("本机没有可用的 IPv6 出口，已跳过 %d 条 IPv6 记录", skippedV6)
	}
	e.logf("%-28s %-22s %6s %7s %7s %12s", "域名", "IP", "来源", "延迟", "证书", "下载速度")

	rows := make([]DefaultCheckRow, len(targets))
	parallelForCtx(ctx, len(targets), 8, func(i int) {
		if ctx.Err() != nil {
			return
		}
		t := targets[i]
		row := DefaultCheckRow{Domain: t.Domain, IP: t.IP, Family: IPVersion(t.IP), Source: t.Source}
		ms := tcpMsContext(ctx, t.IP, DefaultPort, LatencyRounds, LatencyWarmup, LatencyTimeoutMS*time.Millisecond)
		if ctx.Err() != nil {
			return
		}
		if ms == nil {
			row.Cert = "不通"
			row.CertState = "dead"
			rows[i] = row
			return
		}
		row.MS = ms
		chain, note := strictTLSCheckContext(ctx, t.IP, t.Domain, 6*time.Second)
		if ctx.Err() != nil {
			return
		}
		switch chain {
		case CertOK:
			row.Cert, row.CertState = "OK", "ok"
		case CertExpired:
			row.Cert, row.CertState, row.Note = "过期", "invalid", note
		case CertMismatch:
			row.Cert, row.CertState = "不符", "mismatch"
		case CertUntrust:
			row.Cert, row.CertState = "不受信", "invalid"
		default:
			if note == "连接超时" {
				row.Cert, row.CertState = "超时", "timeout"
			} else {
				row.Cert, row.CertState, row.Note = "失败", "fail", note
			}
		}
		if isDownloadDomain(t.Domain) && row.Cert == "OK" && speedPath != "" {
			row.Kbps = downloadOnceContext(ctx, t.IP, t.Domain, speedPath, SpeedBytes)
		}
		rows[i] = row
	})
	if ctx.Err() != nil {
		e.logf("已取消体检")
		e.emitProgress("cancelled", "", 0, len(targets), 0, "已取消")
		return nil, errors.New("已取消体检")
	}

	res := &DefaultCheckResult{Rows: rows, Missing: []Entry{}, SpeedPath: speedPath}
	for i, row := range rows {
		msTxt := "不通"
		if row.MS != nil {
			msTxt = fmt.Sprintf("%dms", *row.MS)
		}
		kbpsTxt := "-"
		if row.Kbps != nil {
			kbpsTxt = fmt.Sprintf("%d KB/s", *row.Kbps)
		}
		e.logf("%-28s %-22s %6s %7s %7s %12s %s", row.Domain, IPLabel(row.IP), row.Source, msTxt, row.Cert, kbpsTxt, row.Note)
		switch row.CertState {
		case "ok":
			res.OK++
			if row.Source == "内置" {
				res.Missing = append(res.Missing, Entry{Domain: row.Domain, IP: row.IP, Family: row.Family})
			}
		case "dead":
			res.Dead++
		case "timeout":
			res.Timeout++
		default:
			res.Bad++
		}
		if i%3 == 2 || i == len(rows)-1 {
			e.emitProgress("defaults", row.Domain, i+1, len(targets), (i+1)*100/len(targets), "正在体检默认地址…")
		}
	}
	e.logf("")
	e.logf("结论：可用 %d 条，证书有问题 %d 条，连不上 %d 条，取证书超时 %d 条", res.OK, res.Bad, res.Dead, res.Timeout)
	if res.Bad > 0 || res.Dead > 0 || res.Timeout > 0 {
		res.Advice = "现有记录有异常：请到「检测台」重新检测生成推荐清单，再到「推荐清单」核对并写入 hosts。"
	} else if len(res.Missing) == 0 {
		res.Advice = "这套默认地址目前都正常。"
	} else {
		res.Advice = fmt.Sprintf("其中 %d 条 hosts 里没有（用内置默认测的），到「推荐清单」核对并写入 hosts 后长期生效。", len(res.Missing))
	}
	e.logf("%s", res.Advice)

	// 写报告文件
	now := time.Now()
	report := "# 默认地址体检  " + now.Format("2006-01-02 15:04:05") + "\n"
	report += "# 写入模式: " + IPModeLabels[mode] + "\n"
	report += "# 域名, IP, 来源, 延迟, 证书, 下载速度\n"
	for _, row := range rows {
		msTxt := "不通"
		if row.MS != nil {
			msTxt = fmt.Sprintf("%dms", *row.MS)
		}
		kbpsTxt := "-"
		if row.Kbps != nil {
			kbpsTxt = fmt.Sprintf("%dKB/s", *row.Kbps)
		}
		report += fmt.Sprintf("%s, %s, %s, %s, %s, %s\n", row.Domain, row.IP, row.Source, msTxt, row.Cert, kbpsTxt)
	}
	if err := os.WriteFile(e.paths.DefaultReport, []byte(report), 0o644); err == nil {
		e.logf("报告已写入: %s", e.paths.DefaultReport)
	}
	res.ReportPath = e.paths.DefaultReport
	res.GeneratedAt = now.Format("2006-01-02 15:04:05")
	res.Summary = fmt.Sprintf("可用 %d 条 · 异常 %d 条 · 连不上 %d 条 · 超时 %d 条", res.OK, res.Bad, res.Dead, res.Timeout)
	e.emitProgress("done", "", len(targets), len(targets), 100, "体检完成")
	return res, nil
}
