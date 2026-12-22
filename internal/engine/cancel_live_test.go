package engine

import (
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

// TestLiveCancelScan 真实网络检查：完整检测进行中点击取消后，Scan 应在短时间内返回。
func TestLiveCancelScan(t *testing.T) {
	if os.Getenv("NIKKE_LIVE") == "" {
		t.Skip("set NIKKE_LIVE=1 to run live network test")
	}
	dir := t.TempDir()
	paths := BuildPaths(dir, filepath.Join(dir, "hosts"))
	var mu sync.Mutex
	lastPhase := ""
	e := New(paths, func(event string, data any) {
		if event != "engine:progress" {
			return
		}
		if m, ok := data.(map[string]any); ok {
			if phase, ok := m["phase"].(string); ok {
				mu.Lock()
				lastPhase = phase
				mu.Unlock()
			}
		}
	})
	domains := make([]string, 0, len(Domains))
	for _, d := range Domains {
		domains = append(domains, d.Domain)
	}
	done := make(chan error, 1)
	go func() {
		_, err := e.Scan(ScanRequest{Domains: domains, Mode: "auto", Speed: true})
		done <- err
	}()
	time.Sleep(6 * time.Second)
	mu.Lock()
	phase := lastPhase
	mu.Unlock()
	start := time.Now()
	e.Cancel()
	select {
	case err := <-done:
		elapsed := time.Since(start)
		t.Logf("cancel returned in %v (phase=%s) err=%v", elapsed, phase, err)
		if elapsed > 2*time.Second {
			t.Errorf("Scan took %v to return after Cancel; want <= 2s", elapsed)
		}
		if err == nil {
			t.Logf("scan finished before cancel took effect")
		}
	case <-time.After(15 * time.Second):
		t.Fatal("Scan did not return within 15s after Cancel")
	}
}
