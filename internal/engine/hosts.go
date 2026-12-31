package engine

import (
	"bufio"
	"bytes"
	"fmt"
	"os"
	"regexp"
	"strconv"
	"strings"
)

var (
	hostsBOM    = []byte{0xEF, 0xBB, 0xBF}
	hostsLineRe = regexp.MustCompile(`^(\s*)(\S+)(\s+)(.+?)\s*$`)
	hostnameRe  = regexp.MustCompile(`^[A-Za-z0-9_](?:[A-Za-z0-9_-]{0,62})(?:\.[A-Za-z0-9_](?:[A-Za-z0-9_-]{0,62}))*\.?$`)
)

func normDomain(name string) string {
	s := strings.ToLower(strings.TrimSpace(name))
	s = strings.TrimSuffix(s, ".")
	s = strings.TrimSpace(s)
	return s
}

// IsValidDomain 保守校验主机名，避免把映射里的 IP / 乱码当成域名写进 hosts。
func IsValidDomain(name string) bool {
	domain := normDomain(name)
	if domain == "" || len(domain) > 253 || IPVersion(domain) != 0 {
		return false
	}
	return hostnameRe.MatchString(domain)
}

// HostsRecord 是 hosts 中一行有效记录。
type HostsRecord struct {
	Indent    string
	IP        string
	Sep       string
	Hosts     []string
	Comment   string // 含 "#" 前缀；无注释时为空
	Bracketed bool
}

// ParseHostsLine 解析一行 hosts；注释行 / 空行 / 非法行返回 nil。
func ParseHostsLine(line string) *HostsRecord {
	line = strings.TrimRight(line, "\r\n")
	if line == "" || strings.HasPrefix(strings.TrimLeft(line, " \t"), "#") {
		return nil
	}
	body := line
	comment := ""
	hasComment := false
	if i := strings.IndexByte(line, '#'); i >= 0 {
		body = line[:i]
		comment = line[i:]
		hasComment = true
	}
	m := hostsLineRe.FindStringSubmatch(body)
	if m == nil {
		return nil
	}
	rawToken := m[2]
	bracketed := strings.HasPrefix(rawToken, "[") && strings.HasSuffix(rawToken, "]")
	rawIP := strings.Trim(rawToken, "[]")
	if IPVersion(rawIP) == 0 {
		return nil
	}
	hostnames := strings.Fields(m[4])
	if len(hostnames) == 0 {
		return nil
	}
	rec := &HostsRecord{
		Indent:    m[1],
		IP:        NormIP(rawIP),
		Sep:       m[3],
		Hosts:     hostnames,
		Bracketed: bracketed,
	}
	if hasComment {
		rec.Comment = comment
	}
	return rec
}

// ReadHostsFile 按原始字节读 hosts，保留 BOM 与任意非 UTF-8 注释字节。
func ReadHostsFile(path string) (string, bool, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return "", false, err
	}
	bom := bytes.HasPrefix(raw, hostsBOM)
	if bom {
		raw = raw[len(hostsBOM):]
	}
	return string(raw), bom, nil
}

// splitHostsLines 按 \r\n / \n 拆行，去掉行尾 \r。
func splitHostsLines(text string) []string {
	if text == "" {
		return nil
	}
	sc := bufio.NewScanner(strings.NewReader(text))
	sc.Buffer(make([]byte, 0, 64*1024), 8*1024*1024)
	var lines []string
	for sc.Scan() {
		lines = append(lines, strings.TrimSuffix(sc.Text(), "\r"))
	}
	if sc.Err() != nil {
		rawLines := strings.Split(strings.TrimSuffix(text, "\n"), "\n")
		lines = make([]string, 0, len(rawLines))
		for _, line := range rawLines {
			lines = append(lines, strings.TrimSuffix(line, "\r"))
		}
	}
	return lines
}

// writeFileInPlace 直接打开目标文件覆盖写入。用于目标文件 ACL 允许修改内容、
// 但拒绝删除/改名（如 hosts 被安全软件保护或 ACL 限制 DELETE）的情况。
func writeFileInPlace(path string, data []byte) error {
	if st, err := os.Stat(path); err == nil && st.Mode().Perm()&0o200 == 0 {
		// 去掉只读属性，写入后恢复。
		_ = os.Chmod(path, st.Mode().Perm()|0o200)
		defer func() { _ = os.Chmod(path, st.Mode().Perm()) }()
	}
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_TRUNC, 0)
	if err != nil {
		return err
	}
	_, werr := f.Write(data)
	if werr == nil {
		werr = f.Sync()
	}
	if cerr := f.Close(); werr == nil {
		werr = cerr
	}
	return werr
}

// writeRawHostsFile 先写同目录临时文件再改名替换，避免写一半崩溃把 hosts 截断；
// 若改名被系统拒绝（常见于 hosts 的 ACL 或安全软件拦截），退回原地覆盖写入。
func writeRawHostsFile(path string, data []byte) error {
	tmp := path + ".tmp-" + strconv.Itoa(os.Getpid())
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		// 目录不允许创建临时文件时直接原地写入。
		return writeFileInPlace(path, data)
	}
	_, werr := f.Write(data)
	if werr == nil {
		werr = f.Sync()
	}
	cerr := f.Close()
	if werr == nil {
		werr = cerr
	}
	if werr == nil {
		werr = os.Rename(tmp, path)
	}
	if werr != nil {
		_ = os.Remove(tmp)
		if inPlaceErr := writeFileInPlace(path, data); inPlaceErr == nil {
			return nil
		} else {
			return fmt.Errorf("替换失败(%v)，原地写入也失败(%v)", werr, inPlaceErr)
		}
	}
	return nil
}

// WriteHostsFile 按 CRLF 组装行并安全写入 hosts。
func WriteHostsFile(path string, lines []string, bom bool) error {
	text := strings.Join(lines, "\r\n")
	text = strings.TrimRight(text, "\r\n") + "\r\n"
	data := []byte(text)
	if bom {
		data = append(append([]byte{}, hostsBOM...), data...)
	}
	return writeRawHostsFile(path, data)
}

// hostsIPsMap 一次性解析 hosts 中所有域名的全局地址映射，供扫描流程按域名 O(1) 查询，
// 避免在多域名并发扫描中重复读取与解析整个 hosts 文件。
func (e *Engine) hostsIPsMap() map[string][]string {
	out := map[string][]string{}
	text, _, err := ReadHostsFile(e.paths.Hosts)
	if err != nil {
		return out
	}
	for _, line := range splitHostsLines(text) {
		rec := ParseHostsLine(line)
		if rec == nil || !IPIsUsable(rec.IP) {
			continue
		}
		for _, h := range rec.Hosts {
			domain := normDomain(h)
			if domain == "" {
				continue
			}
			if !containsString(out[domain], rec.IP) {
				out[domain] = append(out[domain], rec.IP)
			}
		}
	}
	return out
}

// hostsIPs 返回 hosts 里当前给该域名写的全局地址（A + AAAA）。
func (e *Engine) hostsIPs(domain string) []string {
	if ips := e.hostsIPsMap()[normDomain(domain)]; len(ips) > 0 {
		return ips
	}
	return []string{}
}

// HostsEntry 是 hosts 里的一条 NIKKE 记录。
type HostsEntry struct {
	Domain string `json:"domain"`
	IP     string `json:"ip"`
	Family int    `json:"family"`
}

// managedHosts 是本工具管理的全部域名（NIKKE 游戏域名 + 官方论坛相关域名），由 Domains 生成。
var managedHosts = func() map[string]bool {
	m := make(map[string]bool, len(Domains))
	for _, d := range Domains {
		m[d.Domain] = true
	}
	return m
}()

// isNikkeHost 判断主机名是否属于本工具管理的域名：
// 包含 nikke 的游戏域名，或 Domains 中登记的 NIKKE 官方论坛（blablalink）相关域名。
func isNikkeHost(host string) bool {
	h := normDomain(host)
	return strings.Contains(h, "nikke") || managedHosts[h]
}

// lineHasManagedHost 判断一行 hosts 记录是否包含本工具管理的域名。
func lineHasManagedHost(line string) bool {
	rec := ParseHostsLine(line)
	if rec == nil {
		return false
	}
	for _, h := range rec.Hosts {
		if isNikkeHost(h) {
			return true
		}
	}
	return false
}

// hostsRecordsFromText 解析 hosts 文本中所有本工具管理的生效记录。
func hostsRecordsFromText(text string) []HostsEntry {
	out := []HostsEntry{}
	for _, line := range splitHostsLines(text) {
		rec := ParseHostsLine(line)
		if rec == nil || !IPIsUsable(rec.IP) {
			continue
		}
		for _, h := range rec.Hosts {
			domain := normDomain(h)
			if isNikkeHost(domain) {
				out = append(out, HostsEntry{Domain: domain, IP: rec.IP, Family: IPVersion(rec.IP)})
			}
		}
	}
	return out
}

// HostsRecords 读取 hosts 中所有本工具管理的生效记录。
func (e *Engine) HostsRecords() []HostsEntry {
	text, _, err := ReadHostsFile(e.paths.Hosts)
	if err != nil {
		return []HostsEntry{}
	}
	return hostsRecordsFromText(text)
}

func hostsRawLinesFromText(text string) []string {
	out := []string{}
	for _, line := range splitHostsLines(text) {
		if strings.Contains(strings.ToLower(line), "nikke") || lineHasManagedHost(line) {
			out = append(out, line)
		}
	}
	return out
}

// HostsRawLines 返回 hosts 中包含本工具管理域名（或 nikke 字样）的原始文本行。
func (e *Engine) HostsRawLines() []string {
	text, _, err := ReadHostsFile(e.paths.Hosts)
	if err != nil {
		return []string{}
	}
	return hostsRawLinesFromText(text)
}

func containsString(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

// parseMappingText 解析 hosts 风格映射文本，返回 [(域名, IP)]。
func parseMappingText(text string) (out [][2]string) {
	for _, line := range strings.Split(strings.TrimPrefix(text, "\uFEFF"), "\n") {
		s := line
		if i := strings.IndexByte(s, '#'); i >= 0 {
			s = s[:i]
		}
		s = strings.TrimSpace(s)
		if s == "" {
			continue
		}
		parts := strings.Fields(s)
		if len(parts) < 2 {
			continue
		}
		var ipToken string
		var domains []string
		if IPVersion(parts[0]) != 0 {
			ipToken, domains = parts[0], parts[1:]
		} else if IPVersion(parts[len(parts)-1]) != 0 {
			ipToken, domains = parts[len(parts)-1], parts[:len(parts)-1]
		} else {
			continue
		}
		if !IPIsUsable(ipToken) {
			continue
		}
		ip := NormIP(ipToken)
		for _, d := range domains {
			if !IsValidDomain(d) {
				continue
			}
			out = append(out, [2]string{normDomain(d), ip})
		}
	}
	return out
}

// ParseMappingFile 读取映射文件（hosts-recommended.txt）并返回 [(域名, IP)]。
func ParseMappingFile(path string) ([][2]string, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return parseMappingText(string(raw)), nil
}

// parseSeedLine 解析手填 IPv6 行，支持 `IP 域名` / `域名 IP` / `域名 = IP`。
func parseSeedLine(line string) (domain, ip string, ok bool) {
	s := line
	if i := strings.IndexByte(s, '#'); i >= 0 {
		s = s[:i]
	}
	s = strings.TrimSpace(s)
	if s == "" {
		return "", "", false
	}
	for _, sep := range []string{"=", ",", "\t"} {
		s = strings.ReplaceAll(s, sep, " ")
	}
	parts := strings.Fields(s)
	if len(parts) < 2 {
		return "", "", false
	}
	for _, pair := range [][2]string{{parts[0], parts[1]}, {parts[1], parts[0]}} {
		ipTok := strings.Trim(pair[0], "[]")
		if IPVersion(ipTok) == 6 {
			d := normDomain(pair[1])
			if !IsValidDomain(d) {
				continue
			}
			return d, NormIP(ipTok), true
		}
	}
	return "", "", false
}

// LoadV6Seeds 读取手填 IPv6 候选；includeBuiltin 为 true 时先合并内置兜底地址。
func (e *Engine) LoadV6Seeds(includeBuiltin bool) map[string][]string {
	seeds := map[string][]string{}
	add := func(domain, ip string) {
		if !IPIsUsable(ip) {
			return
		}
		ip = NormIP(ip)
		if seeds[domain] == nil {
			seeds[domain] = []string{}
		}
		if !containsString(seeds[domain], ip) {
			seeds[domain] = append(seeds[domain], ip)
		}
	}
	if includeBuiltin {
		for domain, ips := range BuiltinV6Seeds {
			for _, ip := range ips {
				add(domain, ip)
			}
		}
	}
	raw, err := os.ReadFile(e.paths.IPv6SeedsFile)
	if err != nil {
		return seeds
	}
	for _, line := range strings.Split(strings.TrimPrefix(string(raw), "\uFEFF"), "\n") {
		if domain, ip, ok := parseSeedLine(line); ok {
			add(domain, ip)
		}
	}
	return seeds
}

// reloadV6Seeds 读取手填种子到引擎缓存（不含内置），整体替换避免删除后残留旧键。
func (e *Engine) reloadV6Seeds() {
	loaded := e.LoadV6Seeds(false)
	e.v6SeedsMu.Lock()
	e.v6Seeds = loaded
	e.v6SeedsMu.Unlock()
}

// v6SeedsSnapshot 返回当前手填 IPv6 种子的只读深拷贝，供并发读安全访问。
func (e *Engine) v6SeedsSnapshot() map[string][]string {
	e.v6SeedsMu.RLock()
	defer e.v6SeedsMu.RUnlock()
	out := make(map[string][]string, len(e.v6Seeds))
	for k, v := range e.v6Seeds {
		out[k] = append([]string{}, v...)
	}
	return out
}

// v6SeedsFor 返回单个域名当前手填 IPv6 种子的副本。
func (e *Engine) v6SeedsFor(domain string) []string {
	e.v6SeedsMu.RLock()
	defer e.v6SeedsMu.RUnlock()
	return append([]string{}, e.v6Seeds[domain]...)
}
