package engine

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// ---------- 备份与推荐清单 ----------

// BackupInfo 描述一份 hosts 备份。
type BackupInfo struct {
	Name    string `json:"name"`
	Path    string `json:"path"`
	Time    string `json:"time"`
	Size    int64  `json:"size"`
	ModTime int64  `json:"modTime"`
}

// Backups 列出 backup 目录下的 .bak 文件（名称倒序，最新的在前）。
func (e *Engine) Backups() []BackupInfo {
	out := []BackupInfo{}
	entries, err := os.ReadDir(e.paths.BackupDir)
	if err != nil {
		return out
	}
	for _, ent := range entries {
		if ent.IsDir() || !strings.HasSuffix(ent.Name(), ".bak") {
			continue
		}
		info, err := ent.Info()
		if err != nil {
			continue
		}
		out = append(out, BackupInfo{
			Name: ent.Name(), Path: filepath.Join(e.paths.BackupDir, ent.Name()),
			Time: info.ModTime().Format("2006-01-02 15:04"), Size: info.Size(), ModTime: info.ModTime().Unix(),
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name > out[j].Name })
	return out
}

// BackupDiffItem 描述恢复备份后某个 NIKKE 域名相对当前 hosts 的变化。
type BackupDiffItem struct {
	Domain string   `json:"domain"`
	Before []string `json:"before"` // 当前 hosts 中的地址
	After  []string `json:"after"`  // 备份中的地址
}

// BackupDiff 汇总恢复备份后 NIKKE 记录相对当前 hosts 的差异。
type BackupDiff struct {
	Added   []BackupDiffItem `json:"added"`   // 备份有、当前没有：恢复后新增
	Removed []BackupDiffItem `json:"removed"` // 当前有、备份没有：恢复后移除
	Changed []BackupDiffItem `json:"changed"` // 两边都有但地址不同
	Same    []string         `json:"same"`    // 两边一致的域名
}

// BackupPreview 是历史 hosts 备份的预览内容。
type BackupPreview struct {
	BackupInfo
	Lines      []string     `json:"lines"`
	TotalLines int          `json:"totalLines"`
	Records    []HostsEntry `json:"records"`
	Truncated  bool         `json:"truncated"`
	Diff       BackupDiff   `json:"diff"`
}

const backupPreviewMaxLines = 2000

func nikkeIPsByDomain(records []HostsEntry) map[string][]string {
	out := map[string][]string{}
	for _, r := range records {
		if !containsString(out[r.Domain], r.IP) {
			out[r.Domain] = append(out[r.Domain], r.IP)
		}
	}
	for d := range out {
		sort.Strings(out[d])
	}
	return out
}

func sameStringSlice(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// diffNikkeRecords 对比当前 hosts（before）与备份（after）的 NIKKE 记录，按域名归组。
func diffNikkeRecords(beforeRecords, afterRecords []HostsEntry) BackupDiff {
	diff := BackupDiff{
		Added:   []BackupDiffItem{},
		Removed: []BackupDiffItem{},
		Changed: []BackupDiffItem{},
		Same:    []string{},
	}
	before := nikkeIPsByDomain(beforeRecords)
	after := nikkeIPsByDomain(afterRecords)
	seen := map[string]bool{}
	domains := make([]string, 0, len(before)+len(after))
	for d := range before {
		seen[d] = true
		domains = append(domains, d)
	}
	for d := range after {
		if !seen[d] {
			domains = append(domains, d)
		}
	}
	sort.Strings(domains)
	for _, d := range domains {
		b, a := before[d], after[d]
		switch {
		case len(b) == 0:
			diff.Added = append(diff.Added, BackupDiffItem{Domain: d, Before: []string{}, After: a})
		case len(a) == 0:
			diff.Removed = append(diff.Removed, BackupDiffItem{Domain: d, Before: b, After: []string{}})
		case sameStringSlice(b, a):
			diff.Same = append(diff.Same, d)
		default:
			diff.Changed = append(diff.Changed, BackupDiffItem{Domain: d, Before: b, After: a})
		}
	}
	return diff
}

// PreviewBackup 读取指定备份并返回预览：原始行、NIKKE 记录及相对当前 hosts 的差异。
// 只允许 backup 目录下已列出的 .bak 文件，避免路径穿越。
func (e *Engine) PreviewBackup(backupName string) (*BackupPreview, error) {
	var found *BackupInfo
	for _, b := range e.Backups() {
		if b.Name == backupName {
			info := b
			found = &info
			break
		}
	}
	if found == nil {
		return nil, errors.New("备份不存在，请刷新")
	}
	raw, err := os.ReadFile(found.Path)
	if err != nil {
		return nil, fmt.Errorf("读取备份失败: %v", err)
	}
	text := strings.TrimPrefix(string(raw), "\uFEFF")
	allLines := splitHostsLines(text)
	lines := allLines
	truncated := false
	if len(lines) > backupPreviewMaxLines {
		lines = lines[:backupPreviewMaxLines]
		truncated = true
	}
	if lines == nil {
		lines = []string{}
	}
	records := hostsRecordsFromText(text)
	curText, _, _ := ReadHostsFile(e.paths.Hosts)
	curRecords := hostsRecordsFromText(curText)
	return &BackupPreview{
		BackupInfo: *found,
		Lines:      lines,
		TotalLines: len(allLines),
		Records:    records,
		Truncated:  truncated,
		Diff:       diffNikkeRecords(curRecords, records),
	}, nil
}

// Recommendations 读取上次生成的推荐清单。
func (e *Engine) Recommendations() []Entry {
	recs, err := ParseMappingFile(e.paths.Recommended)
	if err != nil {
		return []Entry{}
	}
	out := make([]Entry, 0, len(recs))
	for _, r := range recs {
		out = append(out, Entry{Domain: r[0], IP: r[1], Family: IPVersion(r[1])})
	}
	return out
}

// RecommendedInfo 返回推荐清单的文本与生成时间。
func (e *Engine) recommendedText() string {
	raw, err := os.ReadFile(e.paths.Recommended)
	if err != nil {
		return ""
	}
	return strings.TrimPrefix(string(raw), "\uFEFF")
}

// ---------- ShellExecuteW 提权 ----------

var (
	shell32           = syscall.NewLazyDLL("shell32.dll")
	procShellExecuteW = shell32.NewProc("ShellExecuteW")
)

// shellExecuteRunAs 以管理员身份启动 exe，返回 ShellExecuteW 的返回值。
func shellExecuteRunAs(exe, params string) uintptr {
	verb, _ := syscall.UTF16PtrFromString("runas")
	file, _ := syscall.UTF16PtrFromString(exe)
	p, _ := syscall.UTF16PtrFromString(params)
	r, _, _ := procShellExecuteW.Call(0,
		uintptr(unsafe.Pointer(verb)),
		uintptr(unsafe.Pointer(file)),
		uintptr(unsafe.Pointer(p)),
		0, 1)
	return r
}

// IsAdmin 当前进程是否已具备管理员权限。
func IsAdmin() bool {
	return windows.GetCurrentProcessToken().IsElevated()
}

// runElevated 以管理员身份重新启动本程序执行参数。
func (e *Engine) runElevated(args []string) (uintptr, error) {
	exe, err := os.Executable()
	if err != nil {
		return 0, err
	}
	quoted := make([]string, len(args))
	for i, a := range args {
		quoted[i] = syscall.EscapeArg(a)
	}
	return shellExecuteRunAs(exe, strings.Join(quoted, " ")), nil
}

// ---------- 提权子进程入口（--apply / --restore） ----------

// RunChildMode 检查命令行参数，若为提权子进程模式则执行并返回 handled=true。
func (e *Engine) RunChildMode(args []string) bool {
	for i, a := range args {
		if a == "--apply" && i+1 < len(args) {
			var p struct {
				File string `json:"file"`
			}
			if raw, err := os.ReadFile(args[i+1]); err == nil && json.Unmarshal([]byte(strings.TrimPrefix(string(raw), "\uFEFF")), &p) == nil && p.File != "" {
				if mapping, err := ParseMappingFile(p.File); err == nil {
					e.applyHosts(mapping)
				}
			}
			return true
		}
		if a == "--restore" && i+1 < len(args) {
			var p struct {
				Restore string `json:"restore"`
			}
			if raw, err := os.ReadFile(args[i+1]); err == nil && json.Unmarshal([]byte(strings.TrimPrefix(string(raw), "\uFEFF")), &p) == nil && p.Restore != "" {
				_ = e.doRestore(p.Restore)
			}
			return true
		}
		if a == "--clear" {
			e.clearHosts()
			return true
		}
	}
	return false
}

// ---------- 写入 hosts ----------

func (e *Engine) appendApplyLog(msgs []string) {
	f, err := os.OpenFile(e.paths.ApplyLog, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return
	}
	defer f.Close()
	_, _ = fmt.Fprintf(f, "\n=== %s ===\n%s\n", time.Now().Format("2006-01-02 15:04:05"), strings.Join(msgs, "\n"))
}

func flushDNS() {
	cmd := exec.Command("ipconfig", "/flushdns")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	_ = cmd.Run()
}

func (e *Engine) flushDNS() {
	if e.flushFn != nil {
		e.flushFn()
		return
	}
	flushDNS()
}

func (e *Engine) lookupHost(domain string) ([]string, error) {
	if e.lookupFn != nil {
		return e.lookupFn(domain)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	addrs, err := net.DefaultResolver.LookupHost(ctx, domain)
	if err != nil {
		return nil, err
	}
	got := []string{}
	for _, a := range addrs {
		if norm := NormIP(a); norm != "" && !containsString(got, norm) {
			got = append(got, norm)
		}
	}
	sort.Strings(got)
	return got, nil
}

// applyHosts 备份 -> 按映射替换/清理/追加 -> 刷 DNS。由管理员子进程或已提权的界面调用。
func (e *Engine) applyHosts(mapping [][2]string) []string {
	msgs := []string{}
	emit := func(format string, args ...any) {
		line := fmt.Sprintf(format, args...)
		msgs = append(msgs, line)
		e.logf("%s", line)
	}

	desired := map[string][]string{}
	order := []string{}
	for _, pair := range mapping {
		domain := normDomain(pair[0])
		ipRaw := pair[1]
		if !IsValidDomain(domain) {
			label := domain
			if label == "" {
				label = "(空)"
			}
			emit("  跳过无效域名: %s", label)
			continue
		}
		if IPVersion(ipRaw) == 0 {
			emit("  跳过无效地址: %s -> %s", domain, ipRaw)
			continue
		}
		ip := NormIP(ipRaw)
		if !IPIsUsable(ip) {
			emit("  跳过非全局地址: %s -> %s", domain, ip)
			continue
		}
		if _, ok := desired[domain]; !ok {
			order = append(order, domain)
			desired[domain] = []string{}
		}
		if !containsString(desired[domain], ip) {
			desired[domain] = append(desired[domain], ip)
		}
	}
	if len(desired) == 0 {
		emit("映射为空，未做任何修改")
		e.appendApplyLog(msgs)
		return msgs
	}
	if _, err := os.Stat(e.paths.Hosts); err != nil {
		emit("找不到 hosts 文件")
		e.appendApplyLog(msgs)
		return msgs
	}
	_ = os.MkdirAll(e.paths.BackupDir, 0o755)
	now := time.Now()
	stamp := now.Format("20060102-150405") + fmt.Sprintf("-%06d", now.Nanosecond()/1000%1000000)
	bak := filepath.Join(e.paths.BackupDir, "hosts-"+stamp+".bak")
	if raw, err := os.ReadFile(e.paths.Hosts); err == nil {
		_ = os.WriteFile(bak, raw, 0o644)
	}
	emit("已备份: %s", bak)

	text, bom, err := ReadHostsFile(e.paths.Hosts)
	if err != nil {
		emit("读取 hosts 失败: %v", err)
		e.appendApplyLog(msgs)
		return msgs
	}
	lines := splitHostsLines(text)

	outLines := []string{}
	satisfied := map[string]bool{}
	type change struct{ domain, old, newIP string }
	changed := []change{}
	type pair struct{ domain, ip string }
	added := []pair{}
	dropped := []pair{}
	normalized := []pair{}

	satKey := func(domain, ip string) string { return domain + "|" + ip }
	for _, line := range lines {
		rec := ParseHostsLine(line)
		if rec == nil {
			outLines = append(outLines, line)
			continue
		}
		hostnames := rec.Hosts
		touches := false
		for _, h := range hostnames {
			if _, ok := desired[normDomain(h)]; ok {
				touches = true
				break
			}
		}
		if !touches {
			outLines = append(outLines, line)
			continue
		}
		commentSuffix := ""
		if rec.Comment != "" {
			commentSuffix = " " + rec.Comment
		}
		// 单域名行：直接替换 IP，保留缩进、分隔符和行尾注释
		if len(hostnames) == 1 {
			domain := normDomain(hostnames[0])
			old := rec.IP
			if containsString(desired[domain], old) && !satisfied[satKey(domain, old)] {
				satisfied[satKey(domain, old)] = true
				if rec.Bracketed {
					normalized = append(normalized, pair{domain, old})
					outLines = append(outLines, rec.Indent+old+rec.Sep+hostnames[0]+commentSuffix)
				} else {
					outLines = append(outLines, line)
				}
				continue
			}
			newIP := ""
			for _, x := range desired[domain] {
				if !satisfied[satKey(domain, x)] {
					newIP = x
					break
				}
			}
			if newIP == "" {
				dropped = append(dropped, pair{domain, old})
				continue
			}
			satisfied[satKey(domain, newIP)] = true
			if newIP != old {
				changed = append(changed, change{domain, old, newIP})
			}
			outLines = append(outLines, rec.Indent+newIP+rec.Sep+hostnames[0]+commentSuffix)
			continue
		}
		// 多域名行：只摘掉需要改写的域名，其它域名保持原样
		keep := []string{}
		for _, host := range hostnames {
			domain := normDomain(host)
			if _, ok := desired[domain]; !ok {
				keep = append(keep, host)
				continue
			}
			old := rec.IP
			if containsString(desired[domain], old) && !satisfied[satKey(domain, old)] {
				satisfied[satKey(domain, old)] = true
				keep = append(keep, host)
			} else {
				dropped = append(dropped, pair{domain, old})
			}
		}
		if len(keep) > 0 {
			if rec.Bracketed {
				normalized = append(normalized, pair{keep[0], rec.IP})
			}
			outLines = append(outLines, rec.Indent+rec.IP+rec.Sep+strings.Join(keep, " ")+commentSuffix)
		}
	}

	for _, domain := range order {
		for _, ip := range desired[domain] {
			if !satisfied[satKey(domain, ip)] {
				outLines = append(outLines, fmt.Sprintf("%s %s #UHE_", ip, domain))
				added = append(added, pair{domain, ip})
			}
		}
	}

	// 去重 dropped（保留首次出现顺序）
	seenDrop := map[string]bool{}
	uniqDropped := []pair{}
	for _, d := range dropped {
		k := satKey(d.domain, d.ip)
		if !seenDrop[k] {
			seenDrop[k] = true
			uniqDropped = append(uniqDropped, d)
		}
	}
	dropped = uniqDropped

	if len(changed) == 0 && len(added) == 0 && len(dropped) == 0 && len(normalized) == 0 {
		emit("没有需要修改的条目（当前 hosts 已与推荐一致）")
		e.appendApplyLog(msgs)
		return msgs
	}
	if err := WriteHostsFile(e.paths.Hosts, outLines, bom); err != nil {
		emit("写入 hosts 失败: %v", err)
		e.appendApplyLog(msgs)
		return msgs
	}
	emit("完成：替换 %d 条，删除 %d 条，新增 %d 条，规范 %d 条", len(changed), len(dropped), len(added), len(normalized))
	for _, c := range changed {
		emit("  改 %-28s %s -> %s", c.domain, c.old, c.newIP)
	}
	for _, d := range dropped {
		emit("  删 %-28s %s", d.domain, d.ip)
	}
	for _, a := range added {
		emit("  加 %-28s %s", a.domain, a.ip)
	}
	for _, n := range normalized {
		emit("  规范 %-27s %s（去掉方括号）", n.domain, n.ip)
	}
	e.flushDNS()
	emit("已刷新 DNS 缓存")
	emit("--- 复核（按 hosts 解析）---")
	for _, domain := range order {
		got, err := e.lookupHost(domain)
		if err != nil {
			emit("  %-28s 解析失败 %v", domain, err)
			continue
		}
		missing := []string{}
		for _, ip := range desired[domain] {
			if !containsString(got, NormIP(ip)) {
				missing = append(missing, ip)
			}
		}
		status := "OK"
		if len(missing) > 0 {
			status = "缺少 " + strings.Join(missing, ", ")
		}
		shown := strings.Join(got, ", ")
		if shown == "" {
			shown = "-"
		}
		emit("  %-28s -> %s  %s", domain, shown, status)
	}
	e.appendApplyLog(msgs)
	return msgs
}

func (e *Engine) doRestore(src string) error {
	raw, err := os.ReadFile(src)
	if err != nil {
		return err
	}
	if err := os.WriteFile(e.paths.Hosts, raw, 0o644); err != nil {
		return err
	}
	e.flushDNS()
	msg := fmt.Sprintf("已恢复: %s\n已刷新 DNS 缓存", src)
	e.logf("%s", msg)
	f, ferr := os.OpenFile(e.paths.ApplyLog, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if ferr == nil {
		defer f.Close()
		_, _ = fmt.Fprintf(f, "\n=== %s ===\n%s\n", time.Now().Format("2006-01-02 15:04:05"), msg)
	}
	return nil
}

// ---------- 一键清空 NIKKE hosts 配置 ----------

// isNikkeHost 判断主机名是否属于本工具管理的 NIKKE 配置（与 hosts 页统计口径一致）。
func isNikkeHost(host string) bool {
	return strings.Contains(normDomain(host), "nikke")
}

// hostsHasNikkeLines 判断 hosts 文本里是否存在任何 NIKKE 相关记录行。
func hostsHasNikkeLines(text string) bool {
	for _, line := range splitHostsLines(text) {
		rec := ParseHostsLine(line)
		if rec == nil {
			continue
		}
		for _, h := range rec.Hosts {
			if isNikkeHost(h) {
				return true
			}
		}
	}
	return false
}

// clearHosts 备份 -> 移除所有 NIKKE 相关记录（多域名行保留其它域名）-> 刷 DNS。
// 由管理员子进程或已提权的界面调用，返回日志与实际移除的记录条数。
func (e *Engine) clearHosts() ([]string, int) {
	msgs := []string{}
	emit := func(format string, args ...any) {
		line := fmt.Sprintf(format, args...)
		msgs = append(msgs, line)
		e.logf("%s", line)
	}
	if _, err := os.Stat(e.paths.Hosts); err != nil {
		emit("找不到 hosts 文件")
		e.appendApplyLog(msgs)
		return msgs, 0
	}
	raw, err := os.ReadFile(e.paths.Hosts)
	if err != nil {
		emit("读取 hosts 失败: %v", err)
		e.appendApplyLog(msgs)
		return msgs, 0
	}
	text, bom, err := ReadHostsFile(e.paths.Hosts)
	if err != nil {
		emit("读取 hosts 失败: %v", err)
		e.appendApplyLog(msgs)
		return msgs, 0
	}
	lines := splitHostsLines(text)
	outLines := make([]string, 0, len(lines))
	type pair struct{ domain, ip string }
	removed := []pair{}
	for _, line := range lines {
		rec := ParseHostsLine(line)
		if rec == nil {
			outLines = append(outLines, line)
			continue
		}
		touches := false
		for _, h := range rec.Hosts {
			if isNikkeHost(h) {
				touches = true
				break
			}
		}
		if !touches {
			outLines = append(outLines, line)
			continue
		}
		keep := []string{}
		for _, h := range rec.Hosts {
			if isNikkeHost(h) {
				removed = append(removed, pair{normDomain(h), rec.IP})
			} else {
				keep = append(keep, h)
			}
		}
		if len(keep) == 0 {
			continue
		}
		// 多域名行：只摘掉 NIKKE 域名，保留其它域名、缩进与行尾注释。
		commentSuffix := ""
		if rec.Comment != "" {
			commentSuffix = " " + rec.Comment
		}
		outLines = append(outLines, rec.Indent+rec.IP+rec.Sep+strings.Join(keep, " ")+commentSuffix)
	}
	if len(removed) == 0 {
		emit("hosts 中没有 NIKKE 相关记录，未做任何修改")
		e.appendApplyLog(msgs)
		return msgs, 0
	}
	// 清空前先完整备份 hosts。
	if err := os.MkdirAll(e.paths.BackupDir, 0o755); err != nil {
		emit("创建备份目录失败，未清空: %v", err)
		e.appendApplyLog(msgs)
		return msgs, 0
	}
	now := time.Now()
	stamp := now.Format("20060102-150405") + fmt.Sprintf("-%06d", now.Nanosecond()/1000%1000000)
	bak := filepath.Join(e.paths.BackupDir, "hosts-"+stamp+".bak")
	if err := os.WriteFile(bak, raw, 0o644); err != nil {
		emit("备份 hosts 失败，未清空: %v", err)
		e.appendApplyLog(msgs)
		return msgs, 0
	}
	emit("已备份: %s", bak)
	if err := WriteHostsFile(e.paths.Hosts, outLines, bom); err != nil {
		emit("写入 hosts 失败: %v", err)
		e.appendApplyLog(msgs)
		return msgs, 0
	}
	domains := map[string]bool{}
	for _, r := range removed {
		domains[r.domain] = true
	}
	emit("完成：清空 NIKKE 记录 %d 条（涉及 %d 个域名），其它记录保持不变", len(removed), len(domains))
	for _, r := range removed {
		emit("  删 %-28s %s", r.domain, r.ip)
	}
	e.flushDNS()
	emit("已刷新 DNS 缓存")
	e.appendApplyLog(msgs)
	return msgs, len(removed)
}

// ClearHosts 一键清空 hosts 中所有 NIKKE 相关记录（清空前自动备份，必要时提权）。
func (e *Engine) ClearHosts() (*ActionResult, error) {
	ctx, done, err := e.begin()
	if err != nil {
		return nil, err
	}
	_ = ctx
	defer done()
	text, _, rerr := ReadHostsFile(e.paths.Hosts)
	if rerr != nil {
		if os.IsNotExist(rerr) {
			return nil, errors.New("找不到 hosts 文件")
		}
		return nil, fmt.Errorf("读取 hosts 失败: %v", rerr)
	}
	if !hostsHasNikkeLines(text) {
		return &ActionResult{OK: true, Message: "hosts 中没有需要清空的 NIKKE 配置", Log: []string{"hosts 中没有 NIKKE 相关记录，未做任何修改"}}, nil
	}
	if IsAdmin() {
		msgs, removed := e.clearHosts()
		if removed == 0 {
			return &ActionResult{OK: true, Message: "hosts 中没有需要清空的 NIKKE 配置", Log: msgs}, nil
		}
		return &ActionResult{OK: true, Message: fmt.Sprintf("已清空 %d 条 NIKKE 配置并刷新 DNS 缓存", removed), Log: msgs}, nil
	}
	prev := e.logSize()
	e.logf("即将弹出 Windows 的『用户账户控制』窗口，请点【是】。")
	ret, err := e.runElevated([]string{"--clear"})
	if err != nil {
		return nil, err
	}
	switch {
	case ret == 1223:
		return &ActionResult{Cancelled: true, Message: "你取消了授权，没有清空。"}, nil
	case ret == 5:
		return &ActionResult{Cancelled: true, Message: "系统拒绝了提权请求，没有清空。可以在 UAC 窗口出现时选择『是』后重试。"}, nil
	case ret <= 32:
		return &ActionResult{Message: fmt.Sprintf("发起提权失败（返回码 %d），没有清空。", ret)}, nil
	}
	e.logf("已发起提权，等待清空结果（最多 25 秒）...")
	if e.waitForLog(prev, 25*time.Second) {
		log := e.TailApplyLog(40)
		return &ActionResult{OK: true, Message: "已清空 hosts 中的 NIKKE 配置并刷新 DNS 缓存", Log: log}, nil
	}
	return &ActionResult{Message: "没等到清空结果，可能 UAC 窗口被取消或还没点确认。可以用刷新查看当前 hosts 有没有变化。"}, nil
}

// ---------- 界面调用的写入 / 恢复流程 ----------

// ActionResult 描述一次写入或恢复操作的结果。
type ActionResult struct {
	OK        bool     `json:"ok"`
	Cancelled bool     `json:"cancelled"`
	Message   string   `json:"message"`
	Log       []string `json:"log"`
}

func (e *Engine) logSize() int64 {
	if st, err := os.Stat(e.paths.ApplyLog); err == nil {
		return st.Size()
	}
	return 0
}

// TailApplyLog 返回 apply-log.txt 最后 n 行。
func (e *Engine) TailApplyLog(n int) []string {
	raw, err := os.ReadFile(e.paths.ApplyLog)
	if err != nil {
		return []string{}
	}
	lines := strings.Split(strings.ReplaceAll(strings.TrimRight(string(raw), "\r\n"), "\r\n", "\n"), "\n")
	if len(lines) > n {
		lines = lines[len(lines)-n:]
	}
	return lines
}

func (e *Engine) waitForLog(prev int64, seconds time.Duration) bool {
	deadline := time.Now().Add(seconds)
	for time.Now().Before(deadline) {
		if st, err := os.Stat(e.paths.ApplyLog); err == nil && st.Size() > prev {
			return true
		}
		time.Sleep(400 * time.Millisecond)
	}
	return false
}

// DoApplyFile 请求提权写入 file 指定的映射，并回读日志报告结果。
func (e *Engine) DoApplyFile(filePath string) (*ActionResult, error) {
	payloadBytes, _ := json.Marshal(map[string]string{"file": filePath})
	if err := os.WriteFile(e.paths.PendingFile, payloadBytes, 0o644); err != nil {
		return nil, fmt.Errorf("写入临时文件失败: %w", err)
	}
	if IsAdmin() {
		mapping, err := ParseMappingFile(filePath)
		if err != nil {
			return nil, fmt.Errorf("读取映射失败: %w", err)
		}
		msgs := e.applyHosts(mapping)
		return &ActionResult{OK: true, Message: "请核对写入日志和当前记录", Log: msgs}, nil
	}
	prev := e.logSize()
	e.logf("即将弹出 Windows 的『用户账户控制』窗口，请点【是】。")
	ret, err := e.runElevated([]string{"--apply", e.paths.PendingFile})
	if err != nil {
		return nil, err
	}
	switch {
	case ret == 1223:
		return &ActionResult{Cancelled: true, Message: "你取消了授权，没有写入。"}, nil
	case ret == 5:
		return &ActionResult{Cancelled: true, Message: "系统拒绝了提权请求，没有写入。可以在 UAC 窗口出现时选择『是』后重试。"}, nil
	case ret <= 32:
		return &ActionResult{Message: fmt.Sprintf("发起提权失败（返回码 %d），没有写入。", ret)}, nil
	}
	e.logf("已发起提权，等待写入结果（最多 25 秒）...")
	if e.waitForLog(prev, 25*time.Second) {
		log := e.TailApplyLog(40)
		return &ActionResult{OK: true, Message: "请核对写入日志和当前记录", Log: log}, nil
	}
	return &ActionResult{Message: "没等到写入结果，可能 UAC 窗口被取消或还没点确认。可以用刷新查看当前 hosts 有没有变化。"}, nil
}

// DoRestoreFile 请求提权从备份恢复 hosts。
func (e *Engine) DoRestoreFile(src string) (*ActionResult, error) {
	payloadBytes, _ := json.Marshal(map[string]string{"restore": src})
	if err := os.WriteFile(e.paths.RestoreFile, payloadBytes, 0o644); err != nil {
		return nil, fmt.Errorf("写入临时文件失败: %w", err)
	}
	if IsAdmin() {
		if err := e.doRestore(src); err != nil {
			return nil, err
		}
		return &ActionResult{OK: true, Message: "请核对恢复日志和当前记录", Log: e.TailApplyLog(20)}, nil
	}
	prev := e.logSize()
	e.logf("即将弹出『用户账户控制』窗口，请点【是】。")
	ret, err := e.runElevated([]string{"--restore", e.paths.RestoreFile})
	if err != nil {
		return nil, err
	}
	if ret == 5 || ret == 1223 {
		return &ActionResult{Cancelled: true, Message: "提权被拒绝或取消，没有恢复。"}, nil
	}
	if ret <= 32 {
		return &ActionResult{Message: fmt.Sprintf("发起提权失败（返回码 %d）。", ret)}, nil
	}
	e.logf("已发起提权，等待恢复结果（最多 25 秒）...")
	if e.waitForLog(prev, 25*time.Second) {
		return &ActionResult{OK: true, Message: "请核对恢复日志和当前记录", Log: e.TailApplyLog(20)}, nil
	}
	return &ActionResult{Message: "没等到结果，可能 UAC 被取消了。"}, nil
}

func entriesEqual(a, b []Entry) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if normDomain(a[i].Domain) != normDomain(b[i].Domain) || NormIP(a[i].IP) != NormIP(b[i].IP) {
			return false
		}
	}
	return true
}

// Apply 写入上次生成的推荐配置（界面确认后调用）。
func (e *Engine) Apply(entries []Entry) (*ActionResult, error) {
	ctx, done, err := e.begin()
	if err != nil {
		return nil, err
	}
	_ = ctx
	defer done()
	if _, err := ParseMappingFile(e.paths.Recommended); err != nil {
		return nil, errors.New("还没有生成过推荐配置，请先运行一次检测")
	}
	current := e.Recommendations()
	if len(current) == 0 || !entriesEqual(current, entries) {
		return nil, errors.New("推荐清单已变化，请刷新后重新确认")
	}
	return e.DoApplyFile(e.paths.Recommended)
}

// Restore 从指定备份恢复 hosts（只允许 backup 目录下的 .bak 文件）。
func (e *Engine) Restore(backupName string) (*ActionResult, error) {
	ctx, done, err := e.begin()
	if err != nil {
		return nil, err
	}
	_ = ctx
	defer done()
	found := ""
	for _, b := range e.Backups() {
		if b.Name == backupName {
			found = b.Path
			break
		}
	}
	if found == "" {
		return nil, errors.New("备份不存在，请刷新")
	}
	return e.DoRestoreFile(found)
}

// ApplyMapping 把若干条 (域名, IP) 写入 hosts（默认地址体检补入缺失项时使用）。
func (e *Engine) ApplyMapping(entries []Entry) (*ActionResult, error) {
	ctx, done, err := e.begin()
	if err != nil {
		return nil, err
	}
	_ = ctx
	defer done()
	lines := []string{}
	for _, en := range entries {
		d := normDomain(en.Domain)
		ip := NormIP(en.IP)
		if !IsValidDomain(d) || !IPIsUsable(ip) {
			continue
		}
		lines = append(lines, fmt.Sprintf("%s %s", ip, d))
	}
	if len(lines) == 0 {
		return nil, errors.New("没有可写入的条目")
	}
	if err := os.WriteFile(e.paths.DefaultMapFile, []byte(strings.Join(lines, "\n")+"\n"), 0o644); err != nil {
		return nil, err
	}
	return e.DoApplyFile(e.paths.DefaultMapFile)
}
