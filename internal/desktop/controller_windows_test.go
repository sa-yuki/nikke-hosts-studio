//go:build windows

package desktop

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestProcessIdentityRoundTripsThroughJS(t *testing.T) {
	p, err := processInfo(uint32(os.Getpid()))
	if err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(p)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(raw), `"created":"`) {
		t.Fatal("FILETIME must travel as a string")
	}
	var restored Process
	if json.Unmarshal(raw, &restored) != nil || restored.Created != p.Created {
		t.Fatal("FILETIME lost precision")
	}
}

func TestProcessSelectionExcludesOwnExecutable(t *testing.T) {
	p, err := processInfo(uint32(os.Getpid()))
	if err != nil {
		t.Fatal(err)
	}
	p.Role = "game"
	if _, err = validateProcesses([]Process{p}); err == nil {
		t.Fatal("tool was accepted as a game")
	}
	all, err := ListProcesses()
	if err != nil {
		t.Fatal(err)
	}
	for _, candidate := range all {
		if strings.EqualFold(candidate.Path, p.Path) {
			t.Fatal("helper executable appeared in selection")
		}
	}
}

func TestStateMarksStaleCollectionAndKeepsPublishedRules(t *testing.T) {
	c := New(filepath.Join(t.TempDir(), "missing-hosts"), "")
	c.monitor = MonitorState{Running: true, Status: "running", SampledAt: 1, TotalBPS: 100}
	c.sharing = SharingState{Running: true, Status: "running", Snapshot: SnapshotFromText("43.174.12.42 nikke-jp.com")}
	state := c.State()
	if state.Monitor.Status != "stale" || state.Sharing.SourceError == "" {
		t.Fatalf("stale source state %#v", state)
	}
	if !state.Sharing.Running || state.Sharing.Snapshot.Domains != 1 {
		t.Fatal("hosts error removed published rules")
	}
	c.monitor = MonitorState{Running: true, Status: "no_process", Message: "进程未运行", SampledAt: time.Now().UnixMilli()}
	if c.State().Monitor.Status != "no_process" {
		t.Fatal("hosts read error concealed missing process")
	}
	c.Close()
}
func TestStaleSharingPreviewDoesNotPublish(t *testing.T) {
	hosts := filepath.Join(t.TempDir(), "hosts")
	os.WriteFile(hosts, []byte("43.174.12.42 nikke-jp.com"), 0600)
	old, _ := ReadSnapshot(hosts)
	c := New(hosts, "")
	defer c.Close()
	os.WriteFile(hosts, []byte("43.174.12.43 nikke-jp.com"), 0600)
	err := c.StartSharing(ShareRequest{PreviewID: old.ID})
	if err == nil || !strings.Contains(err.Error(), "已改变") {
		t.Fatalf("stale preview %v", err)
	}
	if c.State().Sharing.Running {
		t.Fatal("published stale mapping")
	}
	if err = c.UpdateSharing(ShareRequest{PreviewID: old.ID}); err == nil {
		t.Fatal("stale reload accepted")
	}
	c.sharing = SharingState{Running: true, Status: "running", Snapshot: old}
	state := c.State()
	if !state.Sharing.SourceChanged || state.Sharing.Snapshot.ID != old.ID {
		t.Fatal("changed hosts did not preserve and flag the reviewed snapshot")
	}
}
func TestStopServicesAreIndependentAndControllerCloses(t *testing.T) {
	c := New(filepath.Join(t.TempDir(), "hosts"), "")
	c.monitor = MonitorState{Running: true, Status: "running"}
	c.sharing = SharingState{Running: true, Status: "running"}
	c.moduleShare = ModuleShareState{Running: true, Status: "running"}
	c.StopMonitor()
	if !c.State().Sharing.Running || !c.State().ModuleShare.Running {
		t.Fatal("monitor stopped sharing services")
	}
	c.monitor = MonitorState{Running: true, Status: "running"}
	c.StopSharing()
	if !c.State().Monitor.Running || !c.State().ModuleShare.Running {
		t.Fatal("DNS stopped monitor or module share")
	}
	c.sharing = SharingState{Running: true, Status: "running"}
	c.StopModuleShare()
	if !c.State().Monitor.Running || !c.State().Sharing.Running {
		t.Fatal("module share stopped monitor or DNS")
	}
	c.Close()
	if c.State().Monitor.Running || c.State().Sharing.Running || c.State().ModuleShare.Running {
		t.Fatal("services still running")
	}
}

func TestModuleSharePreviewSourcesAndStaleRejection(t *testing.T) {
	dir := t.TempDir()
	hosts := filepath.Join(dir, "hosts")
	rec := filepath.Join(dir, "hosts-recommended.txt")
	_ = os.WriteFile(hosts, []byte("43.174.12.42 nikke-jp.com\n"), 0600)
	_ = os.WriteFile(rec, []byte("43.132.85.192 cloud.nikke-kr.com\n2402:4e00::1 cloud.nikke-kr.com\n"), 0600)
	c := New(hosts, rec)
	defer c.Close()

	prevHosts, err := c.PreviewModuleShare(ModuleShareOptions{Source: ModuleSourceHosts, IncludeDirectRules: true})
	if err != nil {
		t.Fatal(err)
	}
	if !prevHosts.HasRecommended || prevHosts.Source != ModuleSourceHosts || prevHosts.Snapshot.Domains != 1 || len(prevHosts.Artifacts) != 7 {
		t.Fatalf("unexpected hosts preview: %#v", prevHosts)
	}

	prevRec, err := c.PreviewModuleShare(ModuleShareOptions{Source: ModuleSourceRecommended, IncludeDirectRules: true})
	if err != nil {
		t.Fatal(err)
	}
	if prevRec.Source != ModuleSourceRecommended || prevRec.Snapshot.Domains != 1 || prevRec.Snapshot.ID == prevHosts.Snapshot.ID {
		t.Fatalf("unexpected recommended preview: %#v", prevRec)
	}

	// Mutate recommended file and verify stale preview is rejected.
	_ = os.WriteFile(rec, []byte("43.174.250.69 cloud.nikke-kr.com\n"), 0600)
	if err := c.StartModuleShare(ModuleShareRequest{Source: ModuleSourceRecommended, PreviewID: prevRec.Snapshot.ID, IncludeDirectRules: true}); err == nil || !strings.Contains(err.Error(), "已改变") {
		t.Fatalf("expected stale preview error, got %v", err)
	}
	c.moduleShare = ModuleShareState{Running: true, Status: "running", Source: ModuleSourceRecommended, Snapshot: prevRec.Snapshot}
	if !c.State().ModuleShare.SourceChanged {
		t.Fatal("expected SourceChanged=true after recommended file mutated")
	}
}
func TestAdapterReadOnlyDiscovery(t *testing.T) {
	adapters, err := ListAdapters()
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range adapters {
		if a.ID == "" || a.IP == "" || a.Index == 0 {
			t.Fatalf("incomplete adapter %#v", a)
		}
	}
}
func TestFilterUpstreamDNSAndVerifyLiveAdapter(t *testing.T) {
	got := filterUpstreamDNS([]string{
		"fec0:0:0:ffff::1",
		"fec0:0:0:ffff::2",
		"fe80::1",
		"2400:3200::1",
		"192.168.1.1",
		"223.5.5.5",
		"192.168.1.1",
		"0.0.0.0",
		"not-an-ip",
	})
	want := []string{"192.168.1.1", "223.5.5.5", "2400:3200::1"}
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("filterUpstreamDNS=%v want %v", got, want)
	}
	if err := verifyLiveAdapter(Adapter{Index: 999999, IP: "192.0.2.1", Prefix: "192.0.2.0/24"}); err == nil {
		t.Fatal("verifyLiveAdapter should fail for missing adapter index")
	}
}

func TestCustomUpstreamParsingAndRecommendedSharingSource(t *testing.T) {
	parsed, err := parseCustomUpstreamDNS([]string{"2400:3200::1, 223.5.5.5; 119.29.29.29 223.5.5.5"}, "192.168.1.10")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(parsed, ",") != "223.5.5.5,119.29.29.29,2400:3200::1" {
		t.Fatalf("unexpected parsed custom upstream: %v", parsed)
	}
	for _, bad := range []string{"127.0.0.1", "192.168.1.10", "fe80::1", "not-an-ip"} {
		if _, err := parseCustomUpstreamDNS([]string{bad}, "192.168.1.10"); err == nil {
			t.Fatalf("expected invalid custom upstream %q to fail", bad)
		}
	}
	if !hasUsableIPv6DNS([]string{"192.168.1.1", "fe80::1"}) {
		t.Fatal("expected link-local IPv6 DNS to trigger hasUsableIPv6DNS warning")
	}
	if hasUsableIPv6DNS([]string{"192.168.1.1", "fec0:0:0:ffff::1"}) {
		t.Fatal("deprecated fec0 site-local IPv6 DNS should not be flagged as usable")
	}

	dir := t.TempDir()
	hosts := filepath.Join(dir, "hosts")
	rec := filepath.Join(dir, "hosts-recommended.txt")
	_ = os.WriteFile(hosts, []byte("43.174.12.42 nikke-jp.com\n"), 0600)
	_ = os.WriteFile(rec, []byte("43.132.85.192 cloud.nikke-kr.com\n"), 0600)
	c := New(hosts, rec)
	defer c.Close()

	prev, err := c.PreviewSharing(ShareOptions{Source: ModuleSourceRecommended})
	if err != nil {
		t.Fatal(err)
	}
	if prev.Source != ModuleSourceRecommended || !prev.HasRecommended || prev.Snapshot.Domains != 1 {
		t.Fatalf("unexpected recommended sharing preview: %#v", prev)
	}
	c.sharing = SharingState{Running: true, Status: "running", Source: ModuleSourceRecommended, Snapshot: prev.Snapshot}
	if !c.IsSharingRunning() {
		t.Fatal("expected IsSharingRunning=true")
	}
	_ = os.WriteFile(rec, []byte("43.174.250.69 cloud.nikke-kr.com\n"), 0600)
	if !c.State().Sharing.SourceChanged {
		t.Fatal("expected SourceChanged=true when recommended file changed")
	}
}
