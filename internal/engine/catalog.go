package engine

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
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
	return &versionLookup{e: e, timeout: timeout, configs: map[string]json.RawMessage{}}
}

type versionLookup struct {
	e            *Engine
	timeout      time.Duration
	officialOnce sync.Once
	officialVal  string
	logsOnce     sync.Once
	logPathsVal  []string
	mu           sync.Mutex
	configs      map[string]json.RawMessage
}

func (l *versionLookup) official() string {
	l.officialOnce.Do(func() {
		v := fetchOfficialGameVersion(l.timeout)
		if v != "" {
			l.e.logf("  官方启动器游戏版本 %s", v)
		}
		l.officialVal = v
	})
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
	for _, url := range urls {
		l.mu.Lock()
		raw, cached := l.configs[url]
		l.mu.Unlock()
		if !cached {
			body, err := httpGetBytes(url, map[string]string{"User-Agent": "nikke-hosts-studio"}, l.timeout, 256*1024)
			if err != nil {
				raw = nil
			} else {
				raw = body
			}
			l.mu.Lock()
			l.configs[url] = raw
			l.mu.Unlock()
		}
		if len(raw) == 0 {
			continue
		}
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && m != nil {
			out = append(out, m)
		}
	}
	return out
}

// patchRoot 是候选的补丁目录及其来源。
type patchRoot struct {
	Root    string
	Source  string
	Release string
}

func (l *versionLookup) patchRoots() []patchRoot {
	out := []patchRoot{}
	release := l.official()
	for _, path := range l.logPaths() {
		if m := patchRootRe.FindStringSubmatch(path); m != nil {
			out = append(out, patchRoot{m[1], "客户端日志", release})
		}
	}
	if release == BundledGameVersion {
		out = append(out, patchRoot{CurrentPatchRoot, "内置目录", release})
	}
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

// httpGetBytes 发起 GET 请求；自动重定向后的最终 URL 必须与原 URL 一致（与原实现一致）。
func httpGetBytes(url string, headers map[string]string, timeout time.Duration, limit int64) ([]byte, error) {
	client := &http.Client{Timeout: timeout}
	req, err := http.NewRequest("GET", url, nil)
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
	data, err := io.ReadAll(io.LimitReader(resp.Body, limit))
	if err != nil {
		return nil, err
	}
	return data, nil
}

// fetchOfficialGameVersion 读取国际服 PC 正式分支的游戏版本，忽略预下载和启动器版本。
func fetchOfficialGameVersion(timeout time.Duration) string {
	payload := []byte(`{"game_id":16601,"branch_id":1}`)
	client := &http.Client{Timeout: timeout}
	req, err := http.NewRequest("POST", LauncherVersionURL, strings.NewReader(string(payload)))
	if err != nil {
		return ""
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "nikke-hosts-studio")
	req.Header.Set("Referer", "https://nikke-en.com/")
	resp, err := client.Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 || resp.Request == nil || resp.Request.URL.String() != LauncherVersionURL {
		return ""
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 256*1024+1))
	if err != nil || len(body) > 256*1024 {
		return ""
	}
	dec := json.NewDecoder(strings.NewReader(string(body)))
	dec.UseNumber()
	var data map[string]any
	if dec.Decode(&data) != nil {
		return ""
	}
	result, _ := data["result"].(map[string]any)
	info, _ := data["version_info"].(map[string]any)
	if result == nil || info == nil {
		return ""
	}
	if fmt.Sprint(result["error_code"]) != "0" {
		return ""
	}
	if fmt.Sprint(info["game_id"]) != "16601" || fmt.Sprint(info["branch_id"]) != "1" {
		return ""
	}
	name, _ := info["version_name"].(string)
	m := cloudVersionNameRe.FindStringSubmatch(name)
	if m == nil {
		return ""
	}
	return m[1]
}

func repositoryGameVersion(config map[string]any) string {
	v, _ := config["TargetVersion"].(string)
	if semverRe.MatchString(v) {
		return v
	}
	return ""
}

// ---------- 日志扫描 ----------

func niikeLogDir() string {
	return filepath.Join(os.Getenv("USERPROFILE"), "AppData", "LocalLow", "com.proximabeta", "NIKKE")
}

func collectLogFiles(extraDirs []string) []string {
	files := []string{}
	logdir := niikeLogDir()
	for _, name := range []string{"Player.log", "Player-prev.log"} {
		p := filepath.Join(logdir, name)
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			files = append(files, p)
		}
	}
	for _, d := range extraDirs {
		_ = filepath.WalkDir(d, func(path string, d os.DirEntry, err error) error {
			if err != nil {
				return nil
			}
			if !d.IsDir() && strings.HasSuffix(strings.ToLower(d.Name()), ".log") {
				files = append(files, path)
			}
			return nil
		})
	}
	return files
}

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

// gameInstallDir 从启动器配置里读出游戏安装目录（用于扫它的日志）。
func gameInstallDir() string {
	cfg := filepath.Join(os.Getenv("LOCALAPPDATA"), "nikke_Miniloader", "Local.xml")
	raw, err := os.ReadFile(cfg)
	if err != nil {
		return ""
	}
	m := selectPathRe.FindStringSubmatch(string(raw))
	if m == nil {
		return ""
	}
	dir := strings.TrimSpace(m[1])
	if st, err := os.Stat(dir); err == nil && st.IsDir() {
		return dir
	}
	return ""
}

// findAssetURL 从日志里找当前正在使用的最大资源文件，返回 (size, host, path, ok)。
func findAssetURL() (int64, string, string, bool) {
	logdir := niikeLogDir()
	var bestSize int64
	var bestHost, bestPath string
	found := false
	for _, name := range []string{"Player.log", "Player-prev.log"} {
		raw, err := os.ReadFile(filepath.Join(logdir, name))
		if err != nil {
			continue
		}
		for _, m := range assetJSONRe.FindAllStringSubmatch(string(raw), -1) {
			size, err := strconv.ParseInt(m[1], 10, 64)
			if err != nil {
				continue
			}
			mm := assetURLRe.FindStringSubmatch(m[2])
			if mm == nil {
				continue
			}
			if !found || size > bestSize {
				found = true
				bestSize, bestHost, bestPath = size, mm[1], mm[2]
			}
		}
	}
	return bestSize, bestHost, bestPath, found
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

func fetchCoreVersion(url string, timeout time.Duration) string {
	body, err := httpGetBytes(url, nil, timeout, 16385)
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

func catalogHeader(url string, timeout time.Duration) ([]byte, uint64, bool) {
	size := int64(4096)
	for attempt := 0; attempt < 2; attempt++ {
		client := &http.Client{Timeout: timeout}
		req, err := http.NewRequest("GET", url, nil)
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
func (e *Engine) verifiedCatalog(lookup *versionLookup) *catalogResult {
	seen := map[string]bool{}
	for _, pr := range lookup.patchRoots() {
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
				sem <- struct{}{}
				defer func() { <-sem }()
				url := fmt.Sprintf("%s%s/latest-%d.txt", CloudOrigin, pr.Root, serial)
				results[i] = verRes{serial, fetchCoreVersion(url, lookup.timeout)}
			}(i, serial)
		}
		wg.Wait()
		tried := map[string]bool{}
		for _, r := range results {
			version := r.version
			if version == "" || tried[version] || !coreMatchesGameRelease(pr.Release, version) ||
				!strings.HasPrefix(pr.Root, "/prdenv/"+majorOf(version)+"-") {
				continue
			}
			tried[version] = true
			path := pr.Root + "/core/" + version + "/catalog.ndb"
			header, total, ok := catalogHeader(CloudOrigin+path, lookup.timeout)
			if !ok {
				continue
			}
			if _, has := os.LookupEnv("NIKKE_TOOL_MANIFEST_ID"); !has {
				_ = os.WriteFile(e.paths.ManifestIDFile, []byte(strconv.Itoa(r.serial)), 0o644)
			}
			if pr.Release != "" && lookup.official() == "" {
				e.logf("  EpinelPS 备用游戏版本 %s", pr.Release)
			}
			e.logf("  官方 CDN 清单 latest-%d.txt，core %s（目录来自%s）", r.serial, version, pr.Source)
			return &catalogResult{Path: path, Header: header, Total: total, Serial: r.serial, Version: version, Source: pr.Source}
		}
	}
	return nil
}

// fetchOfficialSample 按已校验的目录与指纹选择测速样本，返回 (path, known)。
func (e *Engine) fetchOfficialSample(lookup *versionLookup) (string, bool, bool) {
	res := e.verifiedCatalog(lookup)
	if res == nil {
		return "", false, false
	}
	sum := sha256.Sum256(res.Header[:minInt(len(res.Header), 4096)])
	fp := hex.EncodeToString(sum[:])
	if res.Path == KnownCatalogPath && res.Total == KnownCatalogSize && fp == KnownCatalogFPPrt {
		return CurrentChunkPath, true, true
	}
	return res.Path, false, true
}

// fetchLatestCloudPath 返回已验证的 StaticData 路径和版本来源报告的游戏版本。
func (e *Engine) fetchLatestCloudPath(lookup *versionLookup) (string, string) {
	version := lookup.official()
	type pathSrc struct{ path, source string }
	paths := []pathSrc{}
	seenPath := map[string]bool{}
	add := func(p, src string) {
		if !seenPath[p] {
			seenPath[p] = true
			paths = append(paths, pathSrc{p, src})
		}
	}
	for _, p := range lookup.logPaths() {
		if staticDataRe.MatchString(p) {
			add(p, "客户端日志")
		}
	}
	if version == BundledGameVersion {
		for _, p := range CurrentCloudPaths {
			add(p, "内置配置")
		}
	}
	for _, item := range paths {
		if version != "" && !strings.HasPrefix(item.path, "/prdenv/"+majorOf(version)+"-") {
			continue
		}
		if e.pathWorks(item.path, "") {
			e.logf("  使用%s中的 StaticData 地址", item.source)
			src := "log"
			if version != "" {
				src = "official"
			}
			e.writeSpeedMeta(item.path, version, src)
			return item.path, version
		}
	}
	for _, cfg := range lookup.epinelConfigs(true) {
		static, _ := cfg["StaticDataMpk"].(map[string]any)
		url, _ := static["Url"].(string)
		if !strings.HasPrefix(url, CloudOrigin+"/") {
			continue
		}
		p := strings.TrimPrefix(url, CloudOrigin)
		if !staticDataRe.MatchString(p) || !e.pathWorks(p, "") {
			continue
		}
		sampleVersion := repositoryGameVersion(cfg)
		if sampleVersion != "" && !strings.HasPrefix(p, "/prdenv/"+majorOf(sampleVersion)+"-") {
			sampleVersion = ""
		}
		e.logf("  使用 EpinelPS 备用 StaticData 地址")
		if sampleVersion != "" {
			e.logf("  EpinelPS 配置中的游戏版本 %s", sampleVersion)
		}
		e.writeSpeedMeta(p, sampleVersion, "epinelps")
		return p, sampleVersion
	}
	return "", ""
}

// findCatalogPath 寻找可测速的大文件路径。
func (e *Engine) findCatalogPath(lookup *versionLookup) string {
	if lookup == nil {
		lookup = newVersionLookup(e, 4*time.Second)
	}
	candidates := []string{}
	for _, p := range lookup.logPaths() {
		if !strings.HasSuffix(p, "/StaticData.pack") {
			candidates = append(candidates, p)
		}
	}
	sort.SliceStable(candidates, func(i, j int) bool {
		bi, bj := isBigFile(candidates[i]), isBigFile(candidates[j])
		if bi != bj {
			return bi
		}
		return len(candidates[i]) > len(candidates[j])
	})
	fallback := ""
	for _, p := range candidates {
		if !e.pathWorks(p, "") {
			continue
		}
		if isBigFile(p) {
			e.writeSpeedCache(p)
			e.logf("  已从当前日志找到资源路径：%s", truncate(p, 70))
			return p
		}
		if fallback == "" {
			fallback = p
		}
	}
	if latest, _ := e.fetchLatestCloudPath(lookup); latest != "" {
		e.writeSpeedCache(latest)
		e.logf("  已获取 StaticData 备用测速地址：%s", truncate(latest, 70))
		return latest
	}
	for _, p := range DefaultCloudPaths {
		if e.pathWorks(p, "") && isBigFile(p) {
			e.logf("  使用历史路径作 CDN 吞吐参考：%s", truncate(p, 70))
			return p
		}
	}
	if fallback != "" {
		e.logf("  日志只找到小型版本文件，不用于吞吐测速：%s", truncate(fallback, 60))
	}
	return fallback
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n]
}

// localChunkHashes 读取本地补包临时文件，按修改时间倒序返回分片哈希。
func localChunkHashes() ([]string, bool) {
	install := gameInstallDir()
	if install == "" {
		return nil, false
	}
	ranges := filepath.Join(install, "Unity", "com_proximabeta_NIKKE", "com.shiftup.patch", "core", "chunk", "ranges")
	entries, err := os.ReadDir(ranges)
	if err != nil {
		return nil, false
	}
	mtimes := map[string]int64{}
	for _, ent := range entries {
		m := chunkTmpRe.FindStringSubmatch(strings.ToLower(ent.Name()))
		if m == nil {
			continue
		}
		info, err := ent.Info()
		if err != nil {
			continue
		}
		ts := info.ModTime().UnixNano()
		if ts > mtimes[m[1]] {
			mtimes[m[1]] = ts
		}
	}
	out := make([]string, 0, len(mtimes))
	for h := range mtimes {
		out = append(out, h)
	}
	sort.Slice(out, func(i, j int) bool { return mtimes[out[i]] > mtimes[out[j]] })
	return out, true
}

// findCurrentChunkPath 优先验证日志完整地址，可读取 ranges 时交叉核对哈希。
func (e *Engine) findCurrentChunkPath() string {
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
		if isBigFile(p) && e.pathWorks(p, "") {
			return p
		}
	}
	return ""
}

// verifyOnlineChunk 验证线上补包分片存在且足够大（支持精确 Range）。
func (e *Engine) verifyOnlineChunk(path string, timeout time.Duration) bool {
	url := CloudOrigin + path
	client := &http.Client{Timeout: timeout}
	req, err := http.NewRequest("GET", url, nil)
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

// downloadLatestCatalog 下载最新 catalog.ndb 到 dest（原子写入）。
func (e *Engine) downloadLatestCatalog(dest string, timeout time.Duration, catalogPathOverride string) bool {
	url := catalogPathOverride
	if url != "" {
		url = CloudOrigin + catalogPathOverride
	} else {
		res := e.verifiedCatalog(newVersionLookup(e, 4*time.Second))
		if res == nil {
			return false
		}
		url = CloudOrigin + res.Path
	}
	body, err := httpGetBytes(url, map[string]string{"User-Agent": "nikke-hosts-studio"}, timeout, 64*1024*1024)
	if err != nil || !validCatalogHeader(body, uint64(len(body))) {
		return false
	}
	tmp := dest + ".part"
	if err := os.WriteFile(tmp, body, 0o644); err != nil {
		return false
	}
	if err := os.Rename(tmp, dest); err != nil {
		_ = os.Remove(tmp)
		return false
	}
	e.logf("  已下载最新 catalog.ndb：%s（%.1f MB）", url, float64(len(body))/1048576)
	return true
}

// catalogPakNames 返回核心桶资源分片名（<32hex>.pak），最多三个。
func (e *Engine) catalogPakNames(catalogPathOverride string) []string {
	for _, p := range e.catalogNdbPaths() {
		st, err := os.Stat(p)
		if err != nil || st.IsDir() {
			continue
		}
		names, err := NkdbPakNamesFile(p)
		if err != nil || len(names) == 0 {
			continue
		}
		if len(names) > 3 {
			names = names[:3]
		}
		return names
	}
	local := e.paths.CatalogFile
	if e.downloadLatestCatalog(local, 60*time.Second, catalogPathOverride) {
		names, err := NkdbPakNamesFile(local)
		if err == nil && len(names) > 0 {
			if len(names) > 3 {
				names = names[:3]
			}
			return names
		}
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

func (e *Engine) cloudSpeedCandidates(lookup *versionLookup) []speedCandidate {
	out := []speedCandidate{}
	chunk := e.findCurrentChunkPath()
	if chunk != "" {
		out = append(out, speedCandidate{chunk, "local"})
	}
	tried := map[string]bool{chunk: chunk != ""}
	if path, known, ok := e.fetchOfficialSample(lookup); ok {
		base := ""
		if known {
			base = strings.Split(path, "/chunk/")[0]
		} else if i := strings.LastIndexByte(path, '/'); i >= 0 {
			base = path[:i]
		}
		if hashes, ok := localChunkHashes(); ok {
			for i, digest := range hashes {
				if i >= 3 {
					break
				}
				cand := base + "/chunk/" + digest + ".pak"
				if !tried[cand] && e.verifyOnlineChunk(cand, 3*time.Second) {
					tried[cand] = true
					out = append(out, speedCandidate{cand, "ranges"})
				}
			}
		}
		for _, name := range e.catalogPakNames(base + "/catalog.ndb") {
			cand := base + "/chunk/" + name
			if !tried[cand] && e.verifyOnlineChunk(cand, 3*time.Second) {
				tried[cand] = true
				out = append(out, speedCandidate{cand, "ndb"})
			}
		}
		if !tried[path] {
			src := "catalog"
			if known {
				src = "known"
			}
			out = append(out, speedCandidate{path, src})
		}
	}
	fallback := e.findCatalogPath(lookup)
	if fallback != "" && isBigFile(fallback) {
		out = append(out, speedCandidate{fallback, "fallback"})
	}
	return out
}

// pickSpeedTarget 决定下载测速怎么测，返回 cloud 通道与游戏实际 CDN 参考信息。
func (e *Engine) pickSpeedTarget() (*SpeedTarget, *AssetInfo) {
	e.logf("")
	var cloud *SpeedTarget
	lookup := newVersionLookup(e, 3*time.Second)
	for _, cand := range e.cloudSpeedCandidates(lookup) {
		_, k := e.downloadHost("cloud.nikke-kr.com", cand.Path)
		if k == nil {
			continue
		}
		meta := e.readSpeedMeta()
		isCurrent := cand.Source == "local" || cand.Source == "ranges"
		e.logf("  测速路径: cloud.nikke-kr.com  [%s]", truncate(cand.Path, 60))
		label := ""
		note := ""
		switch {
		case isCurrent:
			label = "当前补包分片"
			note = fmt.Sprintf("实测 %d KB/s —— 当前实际补包分片，用它给 cloud 候选排速度", *k)
		case cand.Source == "ndb":
			label = "清单分片"
			note = fmt.Sprintf("实测 %d KB/s —— catalog.ndb 清单分片，仅作 CDN 参考", *k)
		case cand.Source == "known" || cand.Source == "catalog":
			l := "官方资源清单"
			if cand.Source == "known" {
				l = "匹配清单指纹的已知分片"
			}
			label = l
			note = fmt.Sprintf("实测 %d KB/s —— %s，未确认本机补丁版本，仅作 CDN 参考", *k, l)
		case meta != nil && meta.Path == cand.Path && strings.HasSuffix(cand.Path, "/StaticData.pack"):
			label = "StaticData 样本"
			note = fmt.Sprintf("实测 %d KB/s —— StaticData 备用样本，仅作 CDN 参考，不代表当前补丁", *k)
		default:
			label = "CDN 参考样本"
			note = fmt.Sprintf("实测 %d KB/s —— 仅作 CDN 边缘吞吐参考，不参与最终排序", *k)
		}
		e.logf("            %s", note)
		cloud = &SpeedTarget{Host: "cloud.nikke-kr.com", Path: cand.Path, Kind: "cloud", Reliable: isCurrent, Source: cand.Source, Kbps: *k, Label: label, Note: note}
		break
	}
	if cloud == nil {
		e.logf("  cloud.nikke-kr.com 未找到可下载的测速样本")
	}
	var asset *AssetInfo
	if size, host, path, ok := findAssetURL(); ok {
		if _, k := e.downloadHost(host, path); k != nil {
			e.logf("")
			e.logf("  参考信息: 游戏资源实际走 [%s]", host)
			e.logf("            实测 %d KB/s（样本 %.1f MB）—— 这条由游戏自己解析，改 hosts 影响不到", *k, float64(size)/1048576)
			asset = &AssetInfo{Host: host, Kbps: *k, Size: size}
		}
	}
	e.logf("")
	e.logf("  说明: cloud.nikke-kr.com 是启动必需（第 4/7 步要靠它拿资源清单）。")
	e.logf("        程序会自动找可用的资源大文件测吞吐；找不到就自动按延迟 + 证书选。")
	if cloud == nil {
		e.logf("  → 没有可自动验证的大文件，cloud 按延迟 + 证书选择（不需要输入）")
	}
	return cloud, asset
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}
