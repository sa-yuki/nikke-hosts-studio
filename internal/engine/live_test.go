package engine

import (
	"os"
	"path/filepath"
	"testing"
)

// TestLiveScan 真实网络冒烟测试：默认跳过，设置 NIKKE_LIVE=1 后运行。
// 会真实查询 DNS、校验证书与测速，不写入系统 hosts（使用临时目录）。
func TestLiveScan(t *testing.T) {
	if os.Getenv("NIKKE_LIVE") == "" {
		t.Skip("set NIKKE_LIVE=1 to run live network test")
	}
	dir := t.TempDir()
	paths := BuildPaths(dir, filepath.Join(dir, "hosts"))
	e := New(paths, func(event string, data any) {
		if event == "engine:log" {
			t.Logf("%v", data)
		}
	})
	res, err := e.Scan(ScanRequest{
		Domains: []string{"nikke-jp.com", "nikke-kr.com", "cloud.nikke-kr.com"},
		Mode:    "auto",
		Speed:   true,
	})
	if err != nil {
		t.Fatalf("scan failed: %v", err)
	}
	t.Logf("message=%s entries=%d duration=%dms", res.Message, len(res.Entries), res.DurationMS)
	for _, r := range res.Results {
		t.Logf("%s selected=%v bestV4=%s bestV6=%s rows=%d alive=%d dynamicV6=%d dynamicV4=%d speed=%v",
			r.Domain, r.Selected, r.BestV4, r.BestV6, len(r.Rows), r.AliveCandidates, r.DynamicV6, r.DynamicV4, r.RankedBySpeed)
		if len(r.Selected) == 0 {
			t.Errorf("domain %s has no usable address", r.Domain)
		}
	}
	if res.Target != nil {
		t.Logf("speed target: label=%s kbps=%d reliable=%v path=%s", res.Target.Label, res.Target.Kbps, res.Target.Reliable, res.Target.Path)
	}
	// 推荐文件应该已写出并包含 3 行映射
	mapping, err := ParseMappingFile(paths.Recommended)
	if err != nil || len(mapping) != len(res.Entries) {
		t.Fatalf("recommended file mismatch: err=%v len=%d want %d", err, len(mapping), len(res.Entries))
	}
	t.Logf("recommended file written: %d entries", len(mapping))
}
