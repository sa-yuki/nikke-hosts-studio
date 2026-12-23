package engine

import (
	"os"
	"path/filepath"
	"testing"
)

// TestLiveDNS 真实网络检查内置 IPv4 DNS / DoH 与域名解析，默认跳过。
func TestLiveDNS(t *testing.T) {
	if os.Getenv("NIKKE_LIVE") == "" {
		t.Skip("set NIKKE_LIVE=1 to run live network test")
	}
	dir := t.TempDir()
	paths := BuildPaths(dir, filepath.Join(dir, "hosts"))
	e := New(paths, nil)
	v4 := e.TestDNS(4)
	okV4 := 0
	for _, p := range v4 {
		if p.OK {
			okV4++
		}
	}
	if len(v4) != len(IPv4DNSServers) || okV4 == 0 {
		t.Errorf("IPv4 DNS probes: %d/%d ok", okV4, len(v4))
	}
	doh := e.TestDOH()
	okDOH := 0
	for _, p := range doh {
		if p.OK {
			okDOH++
		} else {
			t.Logf("DoH failed: %+v", p)
		}
	}
	if len(doh) != len(DOHServers) || okDOH == 0 {
		t.Errorf("DoH probes: %d/%d ok", okDOH, len(doh))
	}
	ips := e.resolveIPs("nikke-jp.com", 4)
	if len(ips) == 0 {
		t.Errorf("resolveIPs(nikke-jp.com) returned no IPv4")
	}
	t.Logf("IPv4 DNS ok=%d/%d, DoH ok=%d/%d, nikke-jp.com IPv4=%v", okV4, len(v4), okDOH, len(doh), ips)
}

// TestLiveForumScan 真实网络检查 NIKKE 官方论坛（blablalink）相关域名能否选出可用地址。
func TestLiveForumScan(t *testing.T) {
	if os.Getenv("NIKKE_LIVE") == "" {
		t.Skip("set NIKKE_LIVE=1 to run live network test")
	}
	domains := append([]string{}, ForumDomains...)
	if len(domains) == 0 {
		t.Fatal("no forum domains registered")
	}
	dir := t.TempDir()
	paths := BuildPaths(dir, filepath.Join(dir, "hosts"))
	e := New(paths, func(event string, data any) {
		if event == "engine:log" {
			t.Logf("%v", data)
		}
	})
	res, err := e.Scan(ScanRequest{Domains: domains, Mode: "auto", Speed: false})
	if err != nil {
		t.Fatalf("forum scan failed: %v", err)
	}
	t.Logf("forum scan duration=%dms domains=%d", res.DurationMS, len(res.Results))
	if len(res.Results) != len(domains) {
		t.Errorf("forum scan returned %d results for %d registered dependencies", len(res.Results), len(domains))
	}
	forumHTTP := map[string]bool{}
	for _, d := range Domains {
		forumHTTP[d.Domain] = d.Group == DomainGroupForum
	}
	for _, r := range res.Results {
		t.Logf("%s selected=%v bestV4=%s bestV6=%s rows=%d alive=%d dynamicV6=%d",
			r.Domain, r.Selected, r.BestV4, r.BestV6, len(r.Rows), r.AliveCandidates, r.DynamicV6)
		if len(r.Selected) == 0 {
			if containsString(ForumDNSOnlyDomains, r.Domain) {
				t.Logf("DNS-only external dependency %s has no verified address on this network; no fixed mapping generated", r.Domain)
			} else {
				t.Errorf("forum domain %s has no usable address", r.Domain)
			}
		}
		for _, ip := range r.Selected {
			found := false
			for _, row := range r.Rows {
				if row.IP == ip && row.Cert == "ok" && (!forumHTTP[r.Domain] || (row.HTTP != nil && row.HTTP.OK && row.HTTP.MS != nil)) {
					found = true
					if row.HTTP != nil && row.HTTP.MS != nil {
						t.Logf("%s %s HTTP=%d response=%dms method=%s path=%s note=%s", r.Domain, ip, row.HTTP.Status, *row.HTTP.MS, row.HTTP.Method, row.HTTP.Path, row.HTTP.Note)
					} else {
						t.Logf("shared dependency %s %s selected with strict TLS", r.Domain, ip)
					}
				}
			}
			if !found {
				t.Errorf("forum selected node %s/%s lacks successful strict TLS and HTTP probe", r.Domain, ip)
			}
		}
	}
}

// TestLiveGatewayScan 真实网络检查联机网关：同族候选共享与稳定性采样排序。
func TestLiveGatewayScan(t *testing.T) {
	if os.Getenv("NIKKE_LIVE") == "" {
		t.Skip("set NIKKE_LIVE=1 to run live network test")
	}
	domains := []string{"global-match.nikke-kr.com", "jp-match.nikke-kr.com", "us-match.nikke-kr.com"}
	dir := t.TempDir()
	paths := BuildPaths(dir, filepath.Join(dir, "hosts"))
	e := New(paths, nil)
	res, err := e.Scan(ScanRequest{Domains: domains, Mode: "auto", Speed: false})
	if err != nil {
		t.Fatalf("gateway scan failed: %v", err)
	}
	for _, r := range res.Results {
		withStats := 0
		for _, row := range r.Rows {
			if row.Stats != nil {
				withStats++
			}
		}
		t.Logf("%s selected=%v stable=%v rows=%d withStats=%d", r.Domain, r.Selected, r.RankedByStability, len(r.Rows), withStats)
		if len(r.Selected) == 0 {
			t.Errorf("gateway domain %s has no usable address", r.Domain)
		}
		if !r.RankedByStability || withStats == 0 {
			t.Errorf("gateway domain %s did not run stability sampling", r.Domain)
		}
	}
}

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
