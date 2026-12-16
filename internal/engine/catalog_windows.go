//go:build windows

package engine

import (
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// 本文件集中放置依赖 Windows 游戏日志 / 安装目录的扫描逻辑。
// 其他平台由 catalog_other.go 提供同名空实现，检测引擎会自动走云端清单回退。

// niikeLogDir 返回 NIKKE 游戏日志目录。
func niikeLogDir() string {
	return filepath.Join(os.Getenv("USERPROFILE"), "AppData", "LocalLow", "com.proximabeta", "NIKKE")
}

// collectLogFiles 收集 Player.log、Player-prev.log 以及额外目录下的 .log 文件。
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
