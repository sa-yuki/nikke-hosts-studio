package engine

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

var (
	cloudVersionNameRe = regexp.MustCompile(`^NIKKE\.PC_Offi?cial_GL_([0-9]+\.[0-9]+\.[0-9]+)$`)
	semverRe           = regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+$`)
	patchRootRe        = regexp.MustCompile(`^(/prdenv/[0-9]+-[a-f0-9]+/StandaloneWindows64/pck)/`)
	resourceBaseRe     = regexp.MustCompile(`^https://cloud\.nikke-kr\.com(/prdenv/[0-9]+-[a-f0-9]+)/\{Platform\}$`)
	staticDataRe       = regexp.MustCompile(`^/prdenv/([0-9]+)-[a-f0-9]+/staticdata/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*/)*StaticData\.pack$`)
	cloudLogURLRe      = regexp.MustCompile(`https://cloud\.nikke-kr\.com(/[^\s'"<>]+)`)
	assetJSONRe        = regexp.MustCompile(`\\?"size\\?":\s*(\d+)\s*,\s*\\?"url\\?":\s*\\?"(https?://[^"\\]+)`)
	assetURLRe         = regexp.MustCompile(`^https://([^/]+)(/.+)$`)
	coreFirstLineRe    = regexp.MustCompile(`^[a-f0-9]{7,64}$`)
	coreVersionRe      = regexp.MustCompile(`^core:([0-9]+(?:\.[a-z0-9]+)+),[0-9]+$`)
	coreGameReleaseRe  = regexp.MustCompile(`^([0-9]+\.[0-9]+)\.[bp][0-9]+$`)
	contentRangeRe     = regexp.MustCompile(`^bytes 0-([0-9]+)/([0-9]+)$`)
	chunkLogRe         = regexp.MustCompile(`cloud\.nikke-kr\.com(/[^\s'"<>]+/chunk/[0-9a-fA-F]{32}\.pak)`)
	chunkTmpRe         = regexp.MustCompile(`^([0-9a-f]{32})\.pak_\d+_\d+\.tmp$`)
	onlineChunkRangeRe = regexp.MustCompile(`^bytes 0-1023/([0-9]+)$`)
	selectPathRe       = regexp.MustCompile(`<SelectPath>([^<]+)</SelectPath>`)
	serialRe           = regexp.MustCompile(`^[0-9]{1,9}$`)
	patchPathVerRe     = regexp.MustCompile(`^/prdenv/([0-9]+)-`)
)

// writeFileAtomic 先写临时文件再改名，避免半截文件。
func writeFileAtomic(path string, data []byte) error {
	tmp := path + ".part"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

func majorOf(version string) string {
	if i := strings.IndexByte(version, '.'); i >= 0 {
		return version[:i]
	}
	return version
}

func majorMinor(version string) string {
	if i := strings.LastIndexByte(version, '.'); i >= 0 {
		return version[:i]
	}
	return version
}

// ---------- 速度缓存与元数据 ----------

func (e *Engine) readSpeedCache() string {
	raw, err := os.ReadFile(e.paths.SpeedCache)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(strings.TrimPrefix(string(raw), "\uFEFF"))
}

func (e *Engine) writeSpeedCache(path string) bool {
	if !isBigFile(path) {
		return false
	}
	return os.WriteFile(e.paths.SpeedCache, []byte(path+"\n"), 0o644) == nil
}

type speedMeta struct {
	Path    string  `json:"path"`
	Version string  `json:"version"`
	Source  string  `json:"source"`
	Time    float64 `json:"time"`
}

func (e *Engine) readSpeedMeta() *speedMeta {
	raw, err := os.ReadFile(e.paths.SpeedMeta)
	if err != nil {
		return nil
	}
	var m speedMeta
	if json.Unmarshal(raw, &m) != nil || m.Path == "" {
		return nil
	}
	return &m
}

func (e *Engine) writeSpeedMeta(path, version, source string) {
	m := speedMeta{Path: path, Version: version, Source: source, Time: float64(time.Now().Unix())}
	data, err := json.Marshal(m)
	if err == nil {
		_ = os.WriteFile(e.paths.SpeedMeta, data, 0o644)
	}
}

// ---------- 版本信息查询 ----------

func newVersionLookup(e *Engine, timeout time.Duration) *versionLookup {
	return &versionLookup{e: e, ctx: context.Background(), timeout: timeout, configs: map[string]json.RawMessage{}, logf: e.logf}
}

type versionLookup struct {
	e        *Engine
	ctx      context.Context // 检测取消时中止所有清单查询与样本下载
	timeout  time.Duration
	cloudIPs []string // cloud.nikke-kr.com 候选地址，按优先级排列（最快在前）；为空时走系统解析
	logf     func(format string, args ...any)

	officialOnce  sync.Once
	officialVal   string
	officialInfo  *officialLauncherInfo
	logsOnce      sync.Once
	logPathsVal   []string
	pathWorksFn   func(path, host string) bool // 单测注入用，为空时走 Engine.pathWorksIPsContext
	mu            sync.Mutex
	configs       map[string]json.RawMessage
	cloudClient   *http.Client
	cloudClientIP string
}

// sharedCloudClient 复用指向最快 cloud 候选 IP 的 HTTP/2 客户端，避免清单探测阶段反复做 TLS 握手。
func (l *versionLookup) sharedCloudClient(timeout time.Duration) *http.Client {
	if len(l.cloudIPs) == 0 {
		return nil
	}
	ip := l.cloudIPs[0]
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.cloudClient != nil && l.cloudClientIP == ip {
		return l.cloudClient
	}
	if l.cloudClient != nil {
		l.cloudClient.CloseIdleConnections()
	}
	if timeout <= 0 {
		timeout = l.timeout
	}
	if timeout <= 0 {
		timeout = 8 * time.Second
	}
	l.cloudClient = cloudHTTPClient("cloud.nikke-kr.com", ip, timeout)
	l.cloudClientIP = ip
	return l.cloudClient
}

// close 释放复用的 HTTP 连接池。
func (l *versionLookup) close() {
	l.mu.Lock()
	c := l.cloudClient
	l.cloudClient = nil
	l.cloudClientIP = ""
	l.mu.Unlock()
	if c != nil {
		c.CloseIdleConnections()
	}
}

// context 返回查询使用的上下文；零值或未设置时退回 Background。
func (l *versionLookup) context() context.Context {
	if l.ctx != nil {
		return l.ctx
	}
	return context.Background()
}

// log 输出检测日志；默认走引擎日志，检测中可替换为按域名缓冲的日志器。
func (l *versionLookup) log(format string, args ...any) {
	if l.logf != nil {
		l.logf(format, args...)
	}
}

func (l *versionLookup) officialLauncher() *officialLauncherInfo {
	l.officialOnce.Do(func() {
		info := fetchOfficialLauncherInfoContext(l.context(), l.timeout)
		l.officialInfo = info
		if info != nil && info.Version != "" {
			l.officialVal = info.Version
			l.log("  官方启动器游戏版本 %s", info.Version)
		}
	})
	return l.officialInfo
}

func (l *versionLookup) official() string {
	l.officialLauncher()
	return l.officialVal
}

func (l *versionLookup) logPaths() []string {
	l.logsOnce.Do(func() {
		extra := []string{}
		if install := gameInstallDir(); install != "" {
			for _, sub := range []string{`Launcher\log`, `Launcher\Cache`, `Launcher\intl_service`} {
				dir := filepath.Join(install, sub)
				if st, err := os.Stat(dir); err == nil && st.IsDir() {
					extra = append(extra, dir)
				}
			}
		}
		l.logPathsVal = scanLogsForAll(cloudLogURLRe, extra)
	})
	return l.logPathsVal
}

func (l *versionLookup) epinelConfigs(mirrorsFirst bool) []map[string]any {
	ctx := l.context()
	if ctx.Err() != nil {
		return nil
	}
	urls := []string{}
	mirrors := make([]string, 0, len(GitHubMirrors))
	for _, m := range GitHubMirrors {
		mirrors = append(mirrors, m+EpinelPSGameConfigRaw)
	}
	if mirrorsFirst {
		urls = append(urls, mirrors...)
		urls = append(urls, EpinelPSGameConfigRaw)
	} else {
		urls = append(urls, EpinelPSGameConfigRaw)
		urls = append(urls, mirrors...)
	}
	out := []map[string]any{}
	pending := []string{}
	for _, url := range urls {
		l.mu.Lock()
		raw, cached := l.configs[url]
		l.mu.Unlock()
		if !cached {
			pending = append(pending, url)
			continue
		}
		if len(raw) == 0 {
			continue
		}
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && isValidEpinelConfig(m) {
			out = append(out, m)
		}
	}
	if len(out) > 0 || len(pending) == 0 {
		return out
	}
	// 各镜像内容相同：全部并行拉取，拿到第一份有效配置立即返回并取消其余镜像，
	// 不再被失效镜像的逐个超时串行拖住（最坏原先要 8×timeout）。
	raceCtx, raceCancel := context.WithCancel(ctx)
	defer raceCancel()
	type cfgRes struct {
		raw []byte
		ok  bool
	}
	results := make(chan cfgRes, len(pending))
	for _, url := range pending {
		go func(url string) {
			body, err := httpGetBytesContext(raceCtx, url, map[string]string{"User-Agent": "nikke-hosts-studio"}, l.timeout, 256*1024)
			var raw []byte
			if err == nil {
				raw = body
			}
			if raceCtx.Err() == nil {
				l.mu.Lock()
				l.configs[url] = raw
				l.mu.Unlock()
			}
			results <- cfgRes{raw: raw, ok: err == nil}
		}(url)
	}
	for range pending {
		select {
		case r := <-results:
			if !r.ok || len(r.raw) == 0 {
				continue
			}
			var m map[string]any
			if json.Unmarshal(r.raw, &m) == nil && isValidEpinelConfig(m) {
				return []map[string]any{m}
			}
		case <-ctx.Done():
			return nil
		}
	}
	return nil
}

func isValidEpinelConfig(m map[string]any) bool {
	if m == nil {
		return false
	}
	if base, ok := m["ResourceBaseURL"].(string); ok && strings.TrimSpace(base) != "" {
		return true
	}
	if static, ok := m["StaticDataMpk"].(map[string]any); ok && len(static) > 0 {
		return true
	}
	return false
}

// patchRoot 是候选的补丁目录及其来源。
type patchRoot struct {
	Root    string
	Source  string
	Release string
}

// localPatchRoots 来自客户端日志的补丁目录，版本均实时查询不内置固定版本号。
func (l *versionLookup) localPatchRoots() []patchRoot {
	out := []patchRoot{}
	release := l.official()
	for _, path := range l.logPaths() {
		if m := patchRootRe.FindStringSubmatch(path); m != nil {
			out = append(out, patchRoot{m[1], "客户端日志", release})
		}
	}
	return out
}

// epinelPatchRoots 来自 EpinelPS 公开配置的备用补丁目录（需要访问 GitHub / 镜像）。
func (l *versionLookup) epinelPatchRoots() []patchRoot {
	out := []patchRoot{}
	release := l.official()
	for _, cfg := range l.epinelConfigs(false) {
		base, _ := cfg["ResourceBaseURL"].(string)
		if base == "" {
			continue
		}
		m := resourceBaseRe.FindStringSubmatch(base)
		if m == nil {
			continue
		}
		rel := release
		if rel == "" {
			rel = repositoryGameVersion(cfg)
		}
		out = append(out, patchRoot{m[1] + "/StandaloneWindows64/pck", "EpinelPS", rel})
	}
	return out
}

func (l *versionLookup) patchRoots() []patchRoot {
	return append(l.localPatchRoots(), l.epinelPatchRoots()...)
}

// cloudHTTPClient 返回把 host 的 TCP 连接固定到 ip 的 HTTP 客户端；TLS 仍按 host 校验证书。
// ip 为空时按系统解析连接。
func cloudHTTPClient(host, ip string, timeout time.Duration) *http.Client {
	dialer := &net.Dialer{Timeout: 6 * time.Second}
	tr := &http.Transport{
		ForceAttemptHTTP2: true,
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			if ip != "" {
				if h, port, err := net.SplitHostPort(addr); err == nil && strings.EqualFold(h, host) {
					addr = net.JoinHostPort(ip, port)
				}
			}
			return dialer.DialContext(ctx, network, addr)
		},
	}
	return &http.Client{Timeout: timeout, Transport: tr}
}

// httpGetBytesWithClient 发起 GET 请求并校验最终 URL 未发生跳转。
func httpGetBytesWithClient(client *http.Client, url string, headers map[string]string, limit int64) ([]byte, error) {
	return httpGetBytesWithClientContext(context.Background(), client, url, headers, limit)
}

func httpGetBytesWithClientContext(ctx context.Context, client *http.Client, url string, headers map[string]string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return nil, err
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.Request == nil || resp.Request.URL.String() != url {
		return nil, errors.New("unexpected redirect")
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("unexpected status %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, limit))
	if err != nil {
		return nil, err
	}
	return data, nil
}

// httpGetBytes 发起 GET 请求；自动重定向后的最终 URL 必须与原 URL 一致（与原实现一致）。
func httpGetBytes(url string, headers map[string]string, timeout time.Duration, limit int64) ([]byte, error) {
	return httpGetBytesContext(context.Background(), url, headers, timeout, limit)
}

func httpGetBytesContext(ctx context.Context, url string, headers map[string]string, timeout time.Duration, limit int64) ([]byte, error) {
	client := &http.Client{Timeout: timeout}
	defer client.CloseIdleConnections()
	return httpGetBytesWithClientContext(ctx, client, url, headers, limit)
}

// cloudGet 请求 cloud.nikke-kr.com 上的 URL；有候选地址时优先走最快的地址（复用 HTTP/2 连接），失败再回退到系统解析。
func (l *versionLookup) cloudGet(url string, headers map[string]string, timeout time.Duration, limit int64) ([]byte, error) {
	ctx := l.context()
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if len(l.cloudIPs) == 0 || !strings.HasPrefix(url, CloudOrigin+"/") {
		return httpGetBytesContext(ctx, url, headers, timeout, limit)
	}
	reqCtx := ctx
	var cancel context.CancelFunc
	if timeout > 0 {
		reqCtx, cancel = context.WithTimeout(ctx, timeout)
		defer cancel()
	}
	client := l.sharedCloudClient(timeout)
	body, err := httpGetBytesWithClientContext(reqCtx, client, url, headers, limit)
	if err == nil {
		return body, nil
	}
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	return httpGetBytesContext(ctx, url, headers, timeout, limit)
}

// pathWorks 验证资源路径可用；有 cloud 候选地址时优先用最快的地址验证。
func (l *versionLookup) pathWorks(path, host string) bool {
	if l.pathWorksFn != nil {
		return l.pathWorksFn(path, host)
	}
	return l.e.pathWorksIPsContext(l.context(), path, host, l.cloudIPs)
}

// fetchOfficialGameVersion 读取国际服 PC 正式分支的游戏版本，忽略预下载和启动器版本。
func fetchOfficialGameVersion(timeout time.Duration) string {
	return fetchOfficialGameVersionContext(context.Background(), timeout)
}

func fetchOfficialGameVersionContext(ctx context.Context, timeout time.Duration) string {
	if info := fetchOfficialLauncherInfoContext(ctx, timeout); info != nil {
		return info.Version
	}
	return ""
}

func repositoryGameVersion(config map[string]any) string {
	v, _ := config["TargetVersion"].(string)
	if semverRe.MatchString(v) {
		return v
	}
	return ""
}

// compareVersions 逐段比较点分数字版本，返回 -1/0/1；无法解析时 ok=false。
func compareVersions(a, b string) (int, bool) {
	pa := strings.Split(strings.TrimSpace(a), ".")
	pb := strings.Split(strings.TrimSpace(b), ".")
	if len(pa) == 0 || len(pb) == 0 {
		return 0, false
	}
	n := len(pa)
	if len(pb) > n {
		n = len(pb)
	}
	for i := 0; i < n; i++ {
		x, y := 0, 0
		if i < len(pa) {
			v, err := strconv.Atoi(pa[i])
			if err != nil {
				return 0, false
			}
			x = v
		}
		if i < len(pb) {
			v, err := strconv.Atoi(pb[i])
			if err != nil {
				return 0, false
			}
			y = v
		}
		if x < y {
			return -1, true
		}
		if x > y {
			return 1, true
		}
	}
	return 0, true
}

// versionLowerThan 判断 a 是否低于 b；任一方缺失或无法解析时返回 false。
func versionLowerThan(a, b string) bool {
	a, b = strings.TrimSpace(a), strings.TrimSpace(b)
	if a == "" || b == "" {
		return false
	}
	if c, ok := compareVersions(a, b); ok {
		return c < 0
	}
	am, bm := majorOf(a), majorOf(b)
	ai, e1 := strconv.Atoi(am)
	bi, e2 := strconv.Atoi(bm)
	return e1 == nil && e2 == nil && ai < bi
}

// pathGameVersion 从 /prdenv/<版本号>-... 路径里取出版本段。
func pathGameVersion(p string) string {
	if m := patchPathVerRe.FindStringSubmatch(p); m != nil {
		return m[1]
	}
	return ""
}

// ---------- 日志扫描 ----------
//
// niikeLogDir / collectLogFiles 由平台文件提供：
//   - Windows：读取 %USERPROFILE%\AppData\LocalLow\com.proximabeta\NIKKE 与安装目录日志；
//   - 其他平台（Android 等）：返回空，测速样本走实时清单与 StaticData 回退（不可用时降级按延迟 + 证书选择）。

// scanLogsForAll 在游戏日志里找匹配，优先最近出现的路径，并去重。
func scanLogsForAll(re *regexp.Regexp, extraDirs []string) []string {
	found := []string{}
	for _, p := range collectLogFiles(extraDirs) {
		st, err := os.Stat(p)
		if err != nil || st.Size() > 30*1024*1024 {
			continue
		}
		raw, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		matches := re.FindAllStringSubmatch(string(raw), -1)
		for i := len(matches) - 1; i >= 0; i-- {
			m := matches[i]
			val := m[0]
			if len(m) > 1 {
				val = m[1]
			}
			found = append(found, val)
		}
	}
	out := []string{}
	seen := map[string]bool{}
	for _, f := range found {
		if !seen[f] {
			seen[f] = true
			out = append(out, f)
		}
	}
	return out
}

// ---------- 清单校验 ----------

func isBigFile(path string) bool {
	low := strings.ToLower(path)
	for _, ext := range []string{".ndb", ".bundle", ".pak", ".pack", ".assetbundle", ".zip", ".bin", ".dat", ".pck"} {
		if strings.Contains(low, ext) {
			return true
		}
	}
	return false
}

// validCatalogHeader 校验 NKDB 文件头与偏移表是否自洽。
func validCatalogHeader(header []byte, total uint64) bool {
	if len(header) < 36 || string(header[:8]) != "NKDB\x00\x00\x00\x01" {
		return false
	}
	blockSize := uint64(be32(header[24:28]))
	count := uint64(be32(header[28:32]))
	end := 36 + count*4
	if blockSize != 65536 || count == 0 || end > uint64(len(header)) {
		return false
	}
	prev := uint64(0)
	for i := uint64(0); i <= count; i++ {
		off := uint64(be32(header[32+i*4 : 36+i*4]))
		if i == 0 {
			if off != end {
				return false
			}
		} else if off <= prev {
			return false
		}
		prev = off
	}
	return prev == total
}

func be32(b []byte) uint32 {
	return uint32(b[0])<<24 | uint32(b[1])<<16 | uint32(b[2])<<8 | uint32(b[3])
}

// manifestIDs 计算要尝试的清单序号（latest-N.txt 的 N），降序。
func (e *Engine) manifestIDs(root string, logPaths []string, logPathsKnown bool) []int {
	if override, ok := os.LookupEnv("NIKKE_TOOL_MANIFEST_ID"); ok {
		if serialRe.MatchString(override) {
			n, err := strconv.Atoi(override)
			if err == nil {
				return []int{n}
			}
		}
		return nil
	}
	seed := 659
	if raw, err := os.ReadFile(e.paths.ManifestIDFile); err == nil {
		s := strings.TrimSpace(string(raw))
		if len(s) > 32 {
			s = s[:32]
		}
		if serialRe.MatchString(s) {
			if n, err := strconv.Atoi(s); err == nil && n > seed {
				seed = n
			}
		}
	}
	pattern := regexp.MustCompile(regexp.QuoteMeta(root) + `/latest-([0-9]{1,9})\.txt`)
	hints := []int{}
	if logPathsKnown {
		for _, p := range logPaths {
			if m := pattern.FindStringSubmatch(p); m != nil {
				if n, err := strconv.Atoi(m[1]); err == nil {
					hints = append(hints, n)
				}
			}
		}
	} else {
		full := regexp.MustCompile(`cloud\.nikke-kr\.com` + regexp.QuoteMeta(root) + `/latest-([0-9]{1,9})\.txt`)
		for _, v := range scanLogsForAll(full, nil) {
			if n, err := strconv.Atoi(v); err == nil {
				hints = append(hints, n)
			}
		}
	}
	set := map[int]bool{659: true}
	for i := seed; i < seed+4; i++ {
		set[i] = true
	}
	sort.Sort(sort.Reverse(sort.IntSlice(hints)))
	for i, h := range hints {
		if i >= 2 {
			break
		}
		set[h] = true
	}
	out := make([]int, 0, len(set))
	for n := range set {
		out = append(out, n)
	}
	sort.Sort(sort.Reverse(sort.IntSlice(out)))
	return out
}

func (l *versionLookup) fetchCoreVersion(url string) string {
	if l.context().Err() != nil {
		return ""
	}
	body, err := l.cloudGet(url, nil, l.timeout, 16385)
	if err != nil || len(body) > 16384 {
		return ""
	}
	lines := strings.Split(strings.ReplaceAll(string(body), "\r\n", "\n"), "\n")
	if len(lines) == 0 || !coreFirstLineRe.MatchString(lines[0]) {
		return ""
	}
	core := []string{}
	for _, line := range lines[1:] {
		if strings.HasPrefix(line, "core:") {
			core = append(core, line)
		}
	}
	if len(core) != 1 {
		return ""
	}
	m := coreVersionRe.FindStringSubmatch(core[0])
	if m == nil {
		return ""
	}
	return m[1]
}

func catalogHeaderWithClient(ctx context.Context, client *http.Client, url string) ([]byte, uint64, bool) {
	size := int64(4096)
	for attempt := 0; attempt < 2; attempt++ {
		if ctx.Err() != nil {
			return nil, 0, false
		}
		req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
		if err != nil {
			return nil, 0, false
		}
		req.Header.Set("Range", fmt.Sprintf("bytes=0-%d", size-1))
		resp, err := client.Do(req)
		if err != nil {
			return nil, 0, false
		}
		ok := resp.Request != nil && resp.Request.URL.String() == url && resp.StatusCode == 206
		span := contentRangeRe.FindStringSubmatch(resp.Header.Get("Content-Range"))
		var total uint64
		if ok && span != nil {
			end, _ := strconv.ParseInt(span[1], 10, 64)
			if end != size-1 {
				ok = false
			}
			total, _ = strconv.ParseUint(span[2], 10, 64)
		} else {
			ok = false
		}
		var header []byte
		if ok {
			header, err = io.ReadAll(io.LimitReader(resp.Body, size+1))
			if err != nil {
				ok = false
			}
		}
		_ = resp.Body.Close()
		if !ok || int64(len(header)) != size || total < uint64(SpeedBytes) || total < uint64(SpeedThreads*SpeedThreadBytes) {
			return nil, 0, false
		}
		if validCatalogHeader(header, total) {
			return header, total, true
		}
		if string(header[:4]) != "NKDB" {
			return nil, 0, false
		}
		required := int64(36 + 4*be32(header[28:32]))
		if !(size < required && required <= 65536) {
			return nil, 0, false
		}
		size = required
	}
	return nil, 0, false
}

// catalogHeader 读取 catalog.ndb 头部；有候选地址时优先走最快的地址，失败再回退到系统解析。
func (l *versionLookup) catalogHeader(url string) ([]byte, uint64, bool) {
	ctx := l.context()
	if ctx.Err() != nil {
		return nil, 0, false
	}
	if len(l.cloudIPs) > 0 && strings.HasPrefix(url, CloudOrigin+"/") {
		reqCtx := ctx
		var cancel context.CancelFunc
		if l.timeout > 0 {
			reqCtx, cancel = context.WithTimeout(ctx, l.timeout)
			defer cancel()
		}
		client := l.sharedCloudClient(l.timeout)
		header, total, ok := catalogHeaderWithClient(reqCtx, client, url)
		if ok {
			return header, total, true
		}
		if ctx.Err() != nil {
			return nil, 0, false
		}
	}
	client := &http.Client{Timeout: l.timeout}
	defer client.CloseIdleConnections()
	return catalogHeaderWithClient(ctx, client, url)
}

func coreMatchesGameRelease(gameRelease, coreVersion string) bool {
	m := coreGameReleaseRe.FindStringSubmatch(coreVersion)
	if m == nil {
		return false
	}
	if gameRelease == "" {
		return true
	}
	return majorMinor(gameRelease) == m[1]
}

type catalogResult struct {
	Path    string
	Header  []byte
	Total   uint64
	Serial  int
	Version string
	Source  string
}

// verifiedCatalog 官方目录、备用目录依次尝试，只接受清单与 NKDB 索引均有效的版本。
// 客户端日志优先；日志不可用或版本不匹配时再联网拉取 EpinelPS 备用目录。
func (e *Engine) verifiedCatalog(lookup *versionLookup) *catalogResult {
	ctx := lookup.context()
	if ctx.Err() != nil {
		return nil
	}
	seen := map[string]bool{}
	if res := e.verifiedCatalogRoots(lookup, lookup.localPatchRoots(), seen); res != nil {
		return res
	}
	if ctx.Err() != nil {
		return nil
	}
	return e.verifiedCatalogRoots(lookup, lookup.epinelPatchRoots(), seen)
}

func (e *Engine) verifiedCatalogRoots(lookup *versionLookup, roots []patchRoot, seen map[string]bool) *catalogResult {
	ctx := lookup.context()
	for _, pr := range roots {
		if ctx.Err() != nil {
			return nil
		}
		key := pr.Root + "|" + majorMinor(pr.Release)
		if seen[key] {
			continue
		}
		if pr.Release != "" && !strings.HasPrefix(pr.Root, "/prdenv/"+majorOf(pr.Release)+"-") {
			continue
		}
		seen[key] = true
		ids := e.manifestIDs(pr.Root, lookup.logPaths(), true)
		if len(ids) == 0 {
			return nil
		}
		type verRes struct {
			serial  int
			version string
		}
		results := make([]verRes, len(ids))
		var wg sync.WaitGroup
		sem := make(chan struct{}, 4)
		for i, serial := range ids {
			wg.Add(1)
			go func(i, serial int) {
				defer wg.Done()
				select {
				case sem <- struct{}{}:
				case <-ctx.Done():
					return
				}
				defer func() { <-sem }()
				if ctx.Err() != nil {
					return
				}
				url := fmt.Sprintf("%s%s/latest-%d.txt", CloudOrigin, pr.Root, serial)
				results[i] = verRes{serial, lookup.fetchCoreVersion(url)}
			}(i, serial)
		}
		wg.Wait()
		if ctx.Err() != nil {
			return nil
		}
		tried := map[string]bool{}
		for _, r := range results {
			if ctx.Err() != nil {
				return nil
			}
			version := r.version
			if version == "" || tried[version] || !coreMatchesGameRelease(pr.Release, version) ||
				!strings.HasPrefix(pr.Root, "/prdenv/"+majorOf(version)+"-") {
				continue
			}
			tried[version] = true
			path := pr.Root + "/core/" + version + "/catalog.ndb"
			header, total, ok := lookup.catalogHeader(CloudOrigin + path)
			if !ok {
				continue
			}
			if _, has := os.LookupEnv("NIKKE_TOOL_MANIFEST_ID"); !has {
				_ = os.WriteFile(e.paths.ManifestIDFile, []byte(strconv.Itoa(r.serial)), 0o644)
			}
			if pr.Release != "" && lookup.official() == "" {
				lookup.log("  EpinelPS 备用游戏版本 %s", pr.Release)
			}
			lookup.log("  官方 CDN 清单 latest-%d.txt，core %s（目录来自%s）", r.serial, version, pr.Source)
			return &catalogResult{Path: path, Header: header, Total: total, Serial: r.serial, Version: version, Source: pr.Source}
		}
	}
	return nil
}

// fetchOfficialSample 按已校验的官方清单返回测速样本路径（catalog.ndb）。
func (e *Engine) fetchOfficialSample(lookup *versionLookup) (string, bool) {
	res := e.verifiedCatalog(lookup)
	if res == nil {
		return "", false
	}
	return res.Path, true
}

// fetchLatestCloudPath 返回已验证的 StaticData 路径和版本来源报告的游戏版本。
// 优先使用与实时官方版本匹配的 StaticData；若备用地址版本滞后于官方版本但文件仍在 CDN 上可下载，
// 则保留作为 CDN 吞吐测速参考（不中断检测）；若不可下载则跳过，由调用方降级按延迟 + 证书选择。
func (e *Engine) fetchLatestCloudPath(lookup *versionLookup) (string, string, error) {
	ctx := lookup.context()
	if ctx.Err() != nil {
		return "", "", ctx.Err()
	}
	version := lookup.official()
	if ctx.Err() != nil {
		return "", "", ctx.Err()
	}
	type staleCandidate struct {
		path      string
		version   string
		backupVer string
		source    string
		metaSrc   string
	}
	stale := []staleCandidate{}
	seenStale := map[string]bool{}
	addStale := func(sc staleCandidate) {
		if sc.path == "" || seenStale[sc.path] {
			return
		}
		seenStale[sc.path] = true
		stale = append(stale, sc)
	}

	seenPath := map[string]bool{}
	for _, p := range lookup.logPaths() {
		if ctx.Err() != nil {
			return "", "", ctx.Err()
		}
		if !staticDataRe.MatchString(p) || seenPath[p] {
			continue
		}
		seenPath[p] = true
		if version != "" && !strings.HasPrefix(p, "/prdenv/"+majorOf(version)+"-") {
			pv := pathGameVersion(p)
			addStale(staleCandidate{path: p, version: pv, backupVer: pv, source: "客户端日志", metaSrc: "log"})
			continue
		}
		if lookup.pathWorks(p, "") {
			lookup.log("  使用客户端日志中的 StaticData 地址")
			src := "log"
			if version != "" {
				src = "official"
			}
			e.writeSpeedMeta(p, version, src)
			return p, version, nil
		}
	}
	if ctx.Err() != nil {
		return "", "", ctx.Err()
	}
	for _, cfg := range lookup.epinelConfigs(true) {
		if ctx.Err() != nil {
			return "", "", ctx.Err()
		}
		static, _ := cfg["StaticDataMpk"].(map[string]any)
		url, _ := static["Url"].(string)
		if !strings.HasPrefix(url, CloudOrigin+"/") {
			continue
		}
		p := strings.TrimPrefix(url, CloudOrigin)
		if !staticDataRe.MatchString(p) {
			continue
		}
		sampleVersion := repositoryGameVersion(cfg)
		pathVer := pathGameVersion(p)
		if sampleVersion != "" && pathVer != "" && majorOf(sampleVersion) != pathVer {
			sampleVersion = ""
		}
		backupVer := sampleVersion
		if backupVer == "" {
			backupVer = pathVer
		}
		if version != "" && versionLowerThan(backupVer, version) {
			addStale(staleCandidate{path: p, version: sampleVersion, backupVer: backupVer, source: "EpinelPS", metaSrc: "epinelps"})
			continue
		}
		if !lookup.pathWorks(p, "") {
			continue
		}
		lookup.log("  使用 EpinelPS 备用 StaticData 地址")
		if sampleVersion != "" {
			lookup.log("  EpinelPS 配置中的游戏版本 %s", sampleVersion)
		}
		e.writeSpeedMeta(p, sampleVersion, "epinelps")
		return p, sampleVersion, nil
	}
	// 无匹配官方版本的 StaticData 时，尝试仍可从 CDN 下载的滞后版本文件作吞吐测速参考。
	for _, sc := range stale {
		if ctx.Err() != nil {
			return "", "", ctx.Err()
		}
		if lookup.pathWorks(sc.path, "") {
			lookup.log("  备用 StaticData 地址版本 %s 低于官方版本 %s，但文件在 CDN 上仍可下载，将作为 CDN 吞吐测速参考", sc.backupVer, version)
			e.writeSpeedMeta(sc.path, sc.version, sc.metaSrc)
			return sc.path, sc.version, nil
		}
		lookup.log("  备用 StaticData 地址版本 %s 低于官方版本 %s 且不可下载，已跳过", sc.backupVer, version)
	}
	return "", "", nil
}

// findCatalogPath 寻找可测速的大文件路径；优先当前版本，滞后版本若仍在 CDN 上可下载则降级为吞吐参考，不中断检测。
func (e *Engine) findCatalogPath(lookup *versionLookup) (string, error) {
	if lookup == nil {
		lookup = newVersionLookup(e, 8*time.Second)
	}
	ctx := lookup.context()
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	version := lookup.official()
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	candidates := []string{}
	staleCandidates := []string{}
	for _, p := range lookup.logPaths() {
		if strings.HasSuffix(p, "/StaticData.pack") {
			continue
		}
		if version != "" {
			if pv := pathGameVersion(p); pv != "" && versionLowerThan(pv, version) {
				staleCandidates = append(staleCandidates, p)
				continue
			}
		}
		candidates = append(candidates, p)
	}
	sortLogCandidates := func(list []string) {
		sort.SliceStable(list, func(i, j int) bool {
			bi, bj := isBigFile(list[i]), isBigFile(list[j])
			if bi != bj {
				return bi
			}
			return len(list[i]) > len(list[j])
		})
	}
	sortLogCandidates(candidates)
	sortLogCandidates(staleCandidates)
	fallback := ""
	for _, p := range candidates {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		if !lookup.pathWorks(p, "") {
			continue
		}
		if isBigFile(p) {
			e.writeSpeedCache(p)
			lookup.log("  已从当前日志找到资源路径：%s", truncate(p, 70))
			return p, nil
		}
		if fallback == "" {
			fallback = p
		}
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if latest, _, err := e.fetchLatestCloudPath(lookup); err != nil {
		return "", err
	} else if latest != "" {
		e.writeSpeedCache(latest)
		lookup.log("  已获取 StaticData 备用测速地址：%s", truncate(latest, 70))
		return latest, nil
	}
	for _, p := range staleCandidates {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		if isBigFile(p) && lookup.pathWorks(p, "") {
			lookup.log("  使用历史日志路径作 CDN 吞吐参考：%s", truncate(p, 70))
			return p, nil
		}
	}
	if cached := e.readSpeedCache(); cached != "" && isBigFile(cached) && lookup.pathWorks(cached, "") {
		lookup.log("  使用已缓存的测速路径：%s", truncate(cached, 70))
		return cached, nil
	}
	if fallback != "" {
		lookup.log("  日志只找到小型版本文件，不用于吞吐测速：%s", truncate(fallback, 60))
	}
	return fallback, nil
}

func truncate(s string, n int) string {
	if n <= 0 {
		return ""
	}
	runes := []rune(s)
	if len(runes) <= n {
		return s
	}
	return string(runes[:n])
}

// findCurrentChunkPath 优先验证日志完整地址，可读取 ranges 时交叉核对哈希。
func (e *Engine) findCurrentChunkPath(lookup *versionLookup) string {
	ctx := lookup.context()
	if ctx.Err() != nil {
		return ""
	}
	candidates := scanLogsForAll(chunkLogRe, nil)
	if hashes, ok := localChunkHashes(); ok {
		avail := map[string]bool{}
		for _, h := range hashes {
			avail[h] = true
		}
		filtered := []string{}
		for _, p := range candidates {
			if len(p) >= 36 && avail[strings.ToLower(p[len(p)-36:len(p)-4])] {
				filtered = append(filtered, p)
			}
		}
		candidates = filtered
	}
	for _, p := range candidates {
		if ctx.Err() != nil {
			return ""
		}
		if isBigFile(p) && lookup.pathWorks(p, "") {
			return p
		}
	}
	return ""
}

func verifyOnlineChunkWithClient(ctx context.Context, client *http.Client, url string) bool {
	if ctx.Err() != nil {
		return false
	}
	req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return false
	}
	req.Header.Set("Range", "bytes=0-1023")
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	if resp.Request == nil || resp.Request.URL.String() != url || resp.StatusCode != 206 {
		return false
	}
	span := onlineChunkRangeRe.FindStringSubmatch(resp.Header.Get("Content-Range"))
	if span == nil {
		return false
	}
	total, err := strconv.ParseUint(span[1], 10, 64)
	if err != nil || total < uint64(SpeedBytes) || total < uint64(SpeedThreads*SpeedThreadBytes) {
		return false
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1025))
	return err == nil && len(body) == 1024
}

// verifyOnlineChunk 验证线上补包分片存在且足够大（支持精确 Range）；有候选地址时优先用最快地址并复用 HTTP/2 连接。
func (l *versionLookup) verifyOnlineChunk(path string, timeout time.Duration) bool {
	ctx := l.context()
	if ctx.Err() != nil {
		return false
	}
	url := CloudOrigin + path
	if len(l.cloudIPs) > 0 {
		reqCtx := ctx
		var cancel context.CancelFunc
		if timeout > 0 {
			reqCtx, cancel = context.WithTimeout(ctx, timeout)
			defer cancel()
		}
		client := l.sharedCloudClient(timeout)
		if verifyOnlineChunkWithClient(reqCtx, client, url) {
			return true
		}
		if ctx.Err() != nil {
			return false
		}
	}
	client := &http.Client{Timeout: timeout}
	defer client.CloseIdleConnections()
	return verifyOnlineChunkWithClient(ctx, client, url)
}

// catalogNdbPaths 候选的 catalog.ndb 位置（本地目录 + 游戏安装目录）。
func (e *Engine) catalogNdbPaths() []string {
	roots := []string{e.paths.Base}
	if install := gameInstallDir(); install != "" {
		roots = append(roots, filepath.Join(install, "Unity", "com_proximabeta_NIKKE", "com.shiftup.patch"))
	}
	seen := map[string]bool{}
	out := []string{}
	for _, root := range roots {
		for _, cand := range []string{
			filepath.Join(root, "catalog.ndb"),
			filepath.Join(root, "core", "catalog.ndb"),
			filepath.Clean(filepath.Join(root, "..", "catalog.ndb")),
		} {
			if !seen[cand] {
				seen[cand] = true
				out = append(out, cand)
			}
		}
	}
	return out
}

// catalogPakNames 返回本地已有 catalog.ndb 里的核心桶资源分片名（<32hex>.pak），最多六个。
// 只读取数据目录 / 游戏安装目录里现成的清单，不会为了枚举分片名联网下载整个 catalog.ndb：
// 测速只需要一个可用的大文件，实时校验到的清单本身就能当样本。
func (e *Engine) catalogPakNames() []string {
	const limit = 6
	for _, p := range e.catalogNdbPaths() {
		st, err := os.Stat(p)
		if err != nil || st.IsDir() {
			continue
		}
		names, err := NkdbPakNamesFile(p)
		if err != nil || len(names) == 0 {
			continue
		}
		if len(names) > limit {
			names = names[:limit]
		}
		return names
	}
	return nil
}

// ---------- 测速目标选择 ----------

// SpeedTarget 是 cloud.nikke-kr.com 的测速通道信息。
type SpeedTarget struct {
	Host     string `json:"host"`
	Path     string `json:"path"`
	Kind     string `json:"kind"`
	Reliable bool   `json:"reliable"`
	Source   string `json:"source"`
	Kbps     int    `json:"kbps"`
	Label    string `json:"label"`
	Note     string `json:"note"`
}

// AssetInfo 是游戏真实资源 CDN 的参考信息。
type AssetInfo struct {
	Host string `json:"host"`
	Kbps int    `json:"kbps"`
	Size int64  `json:"size"`
}

type speedCandidate struct {
	Path   string
	Source string
}

// fetchOfficialLauncherBundle 从官方启动器 GetVersion 返回的 rail_setup 仓库清单中实时提取 >=2MB 的最新 .bundle 分片。
func (e *Engine) fetchOfficialLauncherBundle(lookup *versionLookup) (string, uint64, bool) {
	ctx := lookup.context()
	if ctx.Err() != nil {
		return "", 0, false
	}
	info := lookup.officialLauncher()
	if info == nil || len(info.Repos) == 0 {
		return "", 0, false
	}
	for _, repo := range info.Repos {
		if ctx.Err() != nil {
			return "", 0, false
		}
		for _, fileURL := range repo.ManifestURLs {
			if ctx.Err() != nil {
				return "", 0, false
			}
			manifestURL := CloudOrigin + repo.CDNRootPath + fileURL
			raw, err := lookup.cloudGet(manifestURL, nil, lookup.timeout, railManifestMaxRawBytes+1)
			if err != nil || len(raw) == 0 || len(raw) > railManifestMaxRawBytes {
				continue
			}
			cands, err := extractRailBundleCandidates(raw, repo.CDNRootPath, uint64(SpeedBytes), 3)
			if err != nil {
				continue
			}
			for _, cand := range cands {
				if ctx.Err() != nil {
					return "", 0, false
				}
				if lookup.verifyOnlineChunk(cand.Path, 4*time.Second) {
					lookup.log("  官方启动器实时分片（版本 %s，%.1f MB）：%s", info.Version, float64(cand.Size)/1048576, truncate(cand.Path, 60))
					e.writeSpeedMeta(cand.Path, info.Version, "launcher")
					return cand.Path, cand.Size, true
				}
			}
		}
	}
	return "", 0, false
}

func (e *Engine) cloudSpeedCandidates(lookup *versionLookup) []speedCandidate {
	out := []speedCandidate{}
	ctx := lookup.context()
	if ctx.Err() != nil {
		return out
	}
	tried := map[string]bool{}
	add := func(path, source string) {
		if path == "" || tried[path] {
			return
		}
		tried[path] = true
		out = append(out, speedCandidate{path, source})
	}
	appendCatalog := func(path string) {
		if path == "" || ctx.Err() != nil {
			return
		}
		base := ""
		if i := strings.LastIndexByte(path, '/'); i >= 0 {
			base = path[:i]
		}
		// 本地补包临时文件对应的分片是当前实际补包，优先作为可靠样本。
		if hashes, ok := localChunkHashes(); ok {
			for i, digest := range hashes {
				if i >= 3 {
					break
				}
				if ctx.Err() != nil {
					return
				}
				cand := base + "/chunk/" + digest + ".pak"
				if !tried[cand] && lookup.verifyOnlineChunk(cand, 3*time.Second) {
					add(cand, "ranges")
				}
			}
		}
		if ctx.Err() != nil {
			return
		}
		// 只有前面没有任何可用候选时，才用本地已有的 catalog.ndb 枚举备用分片。
		if len(out) == 0 {
			verified := 0
			for _, name := range e.catalogPakNames() {
				if ctx.Err() != nil {
					return
				}
				cand := base + "/chunk/" + name
				if !tried[cand] && lookup.verifyOnlineChunk(cand, 6*time.Second) {
					add(cand, "ndb")
					verified++
					if verified >= 3 {
						break
					}
				}
			}
		}
		if !tried[path] {
			add(path, "catalog")
		}
	}

	// 1. 本机游戏日志中的当前补包分片（无需额外下载清单）。
	chunk := e.findCurrentChunkPath(lookup)
	if ctx.Err() != nil {
		return out
	}
	add(chunk, "local")

	// 2. 本机日志对应的官方清单与本地 ranges 分片。
	seen := map[string]bool{}
	if res := e.verifiedCatalogRoots(lookup, lookup.localPatchRoots(), seen); res != nil {
		appendCatalog(res.Path)
	}
	if ctx.Err() != nil {
		return out
	}

	// 3. 实时官方启动器清单（rail_setup）提取最新版本的 >=2MB .bundle 分片，零滞后且不依赖 EpinelPS。
	if len(out) == 0 {
		if bundlePath, _, ok := e.fetchOfficialLauncherBundle(lookup); ok {
			add(bundlePath, "launcher")
			return out
		}
	}
	if ctx.Err() != nil {
		return out
	}

	// 4. 上述来源都不可用时，再回退到 EpinelPS 备用目录。
	if len(out) == 0 {
		if res := e.verifiedCatalogRoots(lookup, lookup.epinelPatchRoots(), seen); res != nil {
			appendCatalog(res.Path)
		}
	}
	return out
}

// pickSpeedTarget 决定下载测速怎么测，返回 cloud 通道与游戏实际 CDN 参考信息。
// cloudIPs 是 cloud.nikke-kr.com 证书通过且按延迟排好序的候选地址（最快在前），
// 清单查询、catalog.ndb 下载与样本测速都优先走这些地址。
// logf 非空时清单查询相关日志写入该日志器（并发检测时按域名缓冲）。
func (e *Engine) pickSpeedTarget(cloudIPs []string, logf func(string, ...any)) (*SpeedTarget, *AssetInfo, error) {
	return e.pickSpeedTargetContext(context.Background(), cloudIPs, logf)
}

func (e *Engine) pickSpeedTargetContext(ctx context.Context, cloudIPs []string, logf func(string, ...any)) (*SpeedTarget, *AssetInfo, error) {
	if ctx.Err() != nil {
		return nil, nil, ctx.Err()
	}
	// 清单查询涉及多次 HTTPS 请求（latest-N、Range 头校验、下载 catalog.ndb），
	// 3 秒容易在跨境链路上偶发超时，导致直接掉到 StaticData 备用样本。
	lookup := newVersionLookup(e, 8*time.Second)
	lookup.ctx = ctx
	defer lookup.close()
	if logf != nil {
		lookup.logf = logf
	}
	lookup.log("")
	var cloud *SpeedTarget
	lookup.cloudIPs = append([]string{}, cloudIPs...)
	if len(lookup.cloudIPs) > 0 {
		lookup.log("  按最快地址获取清单与测速样本：%s", IPLabel(lookup.cloudIPs[0]))
	}
	report := func(cand speedCandidate, kbps int) {
		meta := e.readSpeedMeta()
		isCurrent := cand.Source == "local" || cand.Source == "ranges" || cand.Source == "launcher"
		lookup.log("  测速路径: cloud.nikke-kr.com  [%s]", truncate(cand.Path, 60))
		label := ""
		note := ""
		switch {
		case cand.Source == "launcher":
			label = "官方最新分片"
			note = fmt.Sprintf("实测 %d KB/s —— 官方启动器最新游戏分片，用它给 cloud 候选排速度", kbps)
		case isCurrent:
			label = "当前补包分片"
			note = fmt.Sprintf("实测 %d KB/s —— 当前实际补包分片，用它给 cloud 候选排速度", kbps)
		case cand.Source == "ndb":
			label = "清单分片"
			note = fmt.Sprintf("实测 %d KB/s —— catalog.ndb 清单分片，仅作 CDN 参考", kbps)
		case cand.Source == "catalog":
			label = "官方资源清单"
			note = fmt.Sprintf("实测 %d KB/s —— 官方资源清单，未确认本机补丁版本，仅作 CDN 参考", kbps)
		case meta != nil && meta.Path == cand.Path && strings.HasSuffix(cand.Path, "/StaticData.pack"):
			label = "StaticData 样本"
			note = fmt.Sprintf("实测 %d KB/s —— StaticData 备用样本，仅作 CDN 参考，不代表当前补丁", kbps)
		default:
			label = "CDN 参考样本"
			note = fmt.Sprintf("实测 %d KB/s —— 仅作 CDN 边缘吞吐参考，不参与最终排序", kbps)
		}
		lookup.log("            %s", note)
		cloud = &SpeedTarget{Host: "cloud.nikke-kr.com", Path: cand.Path, Kind: "cloud", Reliable: isCurrent, Source: cand.Source, Kbps: kbps, Label: label, Note: note}
	}
	for _, cand := range e.cloudSpeedCandidates(lookup) {
		if ctx.Err() != nil {
			return nil, nil, ctx.Err()
		}
		_, k := e.downloadHostIPsContext(ctx, "cloud.nikke-kr.com", cand.Path, lookup.cloudIPs)
		if ctx.Err() != nil {
			return nil, nil, ctx.Err()
		}
		if k == nil {
			continue
		}
		report(cand, *k)
		break
	}
	if ctx.Err() != nil {
		return nil, nil, ctx.Err()
	}
	// 只有官方清单分片全都不可用时才去找 StaticData 备用样本，避免每次日志都误报已启用备用地址。
	if cloud == nil {
		fallback, err := e.findCatalogPath(lookup)
		if err != nil {
			if ctx.Err() != nil {
				return nil, nil, ctx.Err()
			}
			return nil, nil, err
		}
		if ctx.Err() != nil {
			return nil, nil, ctx.Err()
		}
		if fallback != "" && isBigFile(fallback) {
			if _, k := e.downloadHostIPsContext(ctx, "cloud.nikke-kr.com", fallback, lookup.cloudIPs); k != nil {
				report(speedCandidate{fallback, "fallback"}, *k)
			}
		}
	}
	if ctx.Err() != nil {
		return nil, nil, ctx.Err()
	}
	if cloud == nil {
		lookup.log("  cloud.nikke-kr.com 未找到可下载的测速样本")
	}
	var asset *AssetInfo
	if size, host, path, ok := findAssetURL(); ok {
		if ctx.Err() != nil {
			return nil, nil, ctx.Err()
		}
		var ips []string
		if strings.EqualFold(host, "cloud.nikke-kr.com") {
			ips = lookup.cloudIPs
		}
		if _, k := e.downloadHostIPsContext(ctx, host, path, ips); k != nil {
			lookup.log("")
			lookup.log("  参考信息: 游戏资源实际走 [%s]", host)
			lookup.log("            实测 %d KB/s（样本 %.1f MB）—— 这条由游戏自己解析，改 hosts 影响不到", *k, float64(size)/1048576)
			asset = &AssetInfo{Host: host, Kbps: *k, Size: size}
		}
	}
	if ctx.Err() != nil {
		return nil, nil, ctx.Err()
	}
	lookup.log("")
	lookup.log("  说明: cloud.nikke-kr.com 是启动必需（第 4/7 步要靠它拿资源清单）。")
	lookup.log("        程序会自动找可用的资源大文件测吞吐；找不到就自动按延迟 + 证书选。")
	if cloud == nil {
		lookup.log("  → 没有可自动验证的大文件，cloud 按延迟 + 证书选择（不需要输入）")
	}
	return cloud, asset, nil
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}
