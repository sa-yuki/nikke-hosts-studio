package engine

import (
	"os"
	"path/filepath"
	"strings"
)

// Version 与前端“关于”页共用。
const Version = "1.1.0-test.1"

// Paths 汇总程序运行需要的所有本地文件位置。所有状态都落在 Base 目录，
// 采用“便携目录”约定：数据与程序放在同一目录。
type Paths struct {
	Base           string
	Hosts          string
	BackupDir      string
	Recommended    string
	ConfigFile     string
	IPv6SeedsFile  string
	SpeedCache     string
	SpeedMeta      string
	ManifestIDFile string
	CatalogFile    string
	ApplyLog       string
	DefaultReport  string
	PendingFile    string
	RestoreFile    string
	DefaultMapFile string
}

// ResolveBase 决定数据目录：显式环境变量 > 可执行文件所在目录（便携）> 当前目录。
// `go run` 的临时构建目录不可作为数据目录，自动退回当前目录。
func ResolveBase() string {
	if v := strings.TrimSpace(os.Getenv("NIKKE_TOOL_HOME")); v != "" {
		if abs, err := filepath.Abs(v); err == nil {
			return abs
		}
	}
	if exe, err := os.Executable(); err == nil {
		dir := filepath.Dir(exe)
		lower := strings.ToLower(dir)
		if !strings.Contains(lower, "go-build") && !strings.Contains(lower, os.TempDir()) && isWritableDir(dir) {
			return dir
		}
	}
	if wd, err := os.Getwd(); err == nil {
		return wd
	}
	return "."
}

func isWritableDir(dir string) bool {
	f, err := os.CreateTemp(dir, ".nikke-write-test-*")
	if err != nil {
		return false
	}
	name := f.Name()
	_ = f.Close()
	_ = os.Remove(name)
	return true
}

// BuildPaths 以 base 目录和 hosts 路径构造完整路径集合；空值走环境变量 / 默认位置。
func BuildPaths(base, hosts string) Paths {
	if base == "" {
		base = ResolveBase()
	}
	if hosts == "" {
		hosts = os.Getenv("NIKKE_TOOL_HOSTS")
	}
	if hosts == "" {
		root := os.Getenv("SystemRoot")
		if root == "" {
			root = `C:\Windows`
		}
		hosts = filepath.Join(root, "System32", "drivers", "etc", "hosts")
	}
	join := func(parts ...string) string { return filepath.Join(append([]string{base}, parts...)...) }
	return Paths{
		Base:           base,
		Hosts:          hosts,
		BackupDir:      join("backup"),
		Recommended:    join("hosts-recommended.txt"),
		ConfigFile:     join("config.json"),
		IPv6SeedsFile:  join("ipv6-seeds.txt"),
		SpeedCache:     join("speed_path.txt"),
		SpeedMeta:      join("speed_path_meta.json"),
		ManifestIDFile: join("manifest_id.txt"),
		CatalogFile:    join("catalog.ndb"),
		ApplyLog:       join("apply-log.txt"),
		DefaultReport:  join("default-check.txt"),
		PendingFile:    join("_pending.json"),
		RestoreFile:    join("_restore.json"),
		DefaultMapFile: join("_default_map.txt"),
	}
}

// DefaultPaths 使用自动探测的目录与系统 hosts 路径。
func DefaultPaths() Paths { return BuildPaths("", "") }
