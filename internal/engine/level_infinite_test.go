package engine

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type passDomainInventory struct {
	Observed      []string `json:"observed"`
	ProductionSDK []string `json:"productionSdk"`
	EdgeOne       []string `json:"edgeOne"`
}

func loadPassDomainInventory(t *testing.T) passDomainInventory {
	t.Helper()
	raw, err := os.ReadFile("testdata/level-infinite-pass-domains.json")
	if err != nil {
		t.Fatal(err)
	}
	var inventory passDomainInventory
	if err := json.Unmarshal(raw, &inventory); err != nil {
		t.Fatal(err)
	}
	return inventory
}

func TestLevelInfinitePassDependenciesRegistered(t *testing.T) {
	inventory := loadPassDomainInventory(t)
	expected := append(inventory.Observed, inventory.ProductionSDK...)
	e, _, _ := testEngine(t)
	registered := map[string][]Domain{}
	for _, domain := range e.GetState().Domains {
		registered[domain.Domain] = append(registered[domain.Domain], domain)
	}
	profile := map[string]int{}
	for _, domain := range LevelInfinitePassDomains {
		profile[domain]++
	}
	if len(LevelInfinitePassDomains) != len(expected) {
		t.Errorf("account profile has %d domains, captured inventory has %d", len(LevelInfinitePassDomains), len(expected))
	}
	defaults := map[string]string{}
	for _, target := range e.loadDefaultTargets() {
		defaults[target.Domain] = target.IP
	}
	for _, domain := range expected {
		t.Run(domain, func(t *testing.T) {
			if profile[domain] != 1 || len(registered[domain]) != 1 {
				t.Fatalf("captured dependency must appear once in profile and registry: profile=%d registry=%v", profile[domain], registered[domain])
			}
			if registered[domain][0].NeedSpd {
				t.Error("account dependencies must not run game download throughput tests")
			}
			if len(Seeds[domain]) == 0 || containsString(Seeds[domain], "43.174.250.69") {
				t.Errorf("dependency seeds must be independent of the game fallback: %v", Seeds[domain])
			}
			if !containsString(Seeds[domain], defaults[domain]) {
				t.Errorf("health default %q is absent from dependency seeds", defaults[domain])
			}
			if isEdgeOneDomain(domain) != containsString(inventory.EdgeOne, domain) {
				t.Error("CDN discovery classification differs from the captured service inventory")
			}
		})
	}
}

func TestLevelInfinitePassDependenciesHostsClear(t *testing.T) {
	inventory := loadPassDomainInventory(t)
	domains := append(inventory.Observed, inventory.ProductionSDK...)
	e, _, hosts := testEngine(t)
	var original, expected strings.Builder
	for i, domain := range domains {
		fmt.Fprintf(&original, "43.146.23.116 %s shared-%d.example.com # keep-%d\r\n", domain, i, i)
		fmt.Fprintf(&expected, "43.146.23.116 shared-%d.example.com # keep-%d\r\n", i, i)
	}
	original.WriteString("127.0.0.1 localhost\r\n")
	expected.WriteString("127.0.0.1 localhost\r\n")
	if err := os.WriteFile(hosts, []byte(original.String()), 0o644); err != nil {
		t.Fatal(err)
	}
	if records := e.HostsRecords(); len(records) != len(domains) {
		t.Fatalf("managed dependency records = %d, want %d", len(records), len(domains))
	}
	if _, removed := e.clearHosts(); removed != len(domains) {
		t.Errorf("cleared %d dependency records, want %d", removed, len(domains))
	}
	raw, err := os.ReadFile(hosts)
	if err != nil {
		t.Fatal(err)
	}
	if string(raw) != expected.String() {
		t.Errorf("clearing dependencies changed unrelated aliases or comments: %q", raw)
	}
}

func TestLevelInfinitePassHostsManagement(t *testing.T) {
	const domain = "pass.levelinfinite.com"
	e, _, hosts := testEngine(t)
	original := "43.146.23.116 pass.levelinfinite.com unrelated.example.com # shared\r\n127.0.0.1 localhost\r\n"
	if err := os.WriteFile(hosts, []byte(original), 0o644); err != nil {
		t.Fatal(err)
	}
	state := e.GetState()
	found := false
	for _, d := range state.Domains {
		if d.Domain == domain {
			found = true
			if d.Group != DomainGroupCore || d.NeedSpd {
				t.Errorf("account portal must be a core domain without download testing: %+v", d)
			}
		}
	}
	if !found {
		t.Fatal("account portal missing from engine state")
	}
	if len(state.Current) != 1 || state.Current[0].Domain != domain || state.Current[0].IP != "43.146.23.116" {
		t.Fatalf("managed hosts = %+v", state.Current)
	}
	if len(state.RawHostsLines) != 1 {
		t.Errorf("managed raw hosts lines = %v", state.RawHostsLines)
	}
	checkTarget := func(source string) {
		t.Helper()
		for _, target := range e.loadDefaultTargets() {
			if target.Domain == domain {
				if target.Source != source || !containsString(Seeds[domain], target.IP) {
					t.Errorf("account health target = %+v, want source %q and a registered seed", target, source)
				}
				return
			}
		}
		t.Error("account portal missing from health targets")
	}
	checkTarget("hosts")
	if containsString(Seeds[domain], "43.174.250.69") {
		t.Error("account portal must not inherit the certificate-mismatched game fallback")
	}
	if _, removed := e.clearHosts(); removed != 1 {
		t.Errorf("clearHosts removed %d records, want 1", removed)
	}
	raw, err := os.ReadFile(hosts)
	if err != nil {
		t.Fatal(err)
	}
	want := "43.146.23.116 unrelated.example.com # shared\r\n127.0.0.1 localhost\r\n"
	if string(raw) != want {
		t.Errorf("hosts after clearing = %q, want %q", raw, want)
	}
	checkTarget("内置")
}

func TestLiveLevelInfinitePassScan(t *testing.T) {
	if os.Getenv("NIKKE_LIVE") == "" {
		t.Skip("set NIKKE_LIVE=1 to run live network test")
	}
	const domain = "pass.levelinfinite.com"
	dir := t.TempDir()
	hosts := filepath.Join(dir, "hosts")
	original := "127.0.0.1 localhost\n"
	if err := os.WriteFile(hosts, []byte(original), 0o644); err != nil {
		t.Fatal(err)
	}
	e := New(BuildPaths(dir, hosts), nil)
	res, err := e.Scan(ScanRequest{Domains: []string{domain}, Mode: "ipv4", Speed: false})
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Results) != 1 || len(res.Entries) != 1 || !res.Recommended || res.Entries[0].Domain != domain {
		t.Fatalf("account scan did not generate a recommendation: %+v", res)
	}
	result := res.Results[0]
	selected := res.Entries[0].IP
	valid := false
	for _, row := range result.Rows {
		if row.IP == selected && row.Cert == "ok" && row.Family == 4 && IPIsUsable(row.IP) && row.MS != nil {
			valid = true
			t.Logf("%s selected=%s latency=%dms cert=%s duration=%dms", domain, selected, *row.MS, row.Cert, res.DurationMS)
		}
	}
	if !valid {
		t.Errorf("selected account candidate %s lacks strict TLS validation", selected)
	}
	if got := e.Recommendations(); len(got) != 1 || got[0] != res.Entries[0] {
		t.Errorf("persisted recommendations = %+v", got)
	}
	raw, err := os.ReadFile(hosts)
	if err != nil {
		t.Fatal(err)
	}
	if strings.TrimSpace(string(raw)) != strings.TrimSpace(original) {
		t.Errorf("scan changed temporary hosts: %q", raw)
	}
}

func TestLiveLevelInfinitePassDependenciesScan(t *testing.T) {
	if os.Getenv("NIKKE_LIVE") == "" {
		t.Skip("set NIKKE_LIVE=1 to run live network test")
	}
	inventory := loadPassDomainInventory(t)
	domains := append(inventory.Observed, inventory.ProductionSDK...)
	dir := t.TempDir()
	hosts := filepath.Join(dir, "hosts")
	original := "127.0.0.1 localhost\n"
	if err := os.WriteFile(hosts, []byte(original), 0o644); err != nil {
		t.Fatal(err)
	}
	e := New(BuildPaths(dir, hosts), nil)
	res, err := e.Scan(ScanRequest{Domains: domains, Mode: "ipv4", Speed: false})
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Results) != len(domains) {
		t.Fatalf("scan returned %d results for %d dependencies", len(res.Results), len(domains))
	}
	for _, result := range res.Results {
		t.Logf("%s selected=%v candidates=%d", result.Domain, result.Selected, result.AliveCandidates)
		if len(result.Selected) != 1 {
			t.Errorf("dependency %s has no usable IPv4 recommendation: %s", result.Domain, result.Reason)
			continue
		}
		valid := false
		for _, row := range result.Rows {
			if row.IP == result.Selected[0] && row.Cert == "ok" && row.Family == 4 && IPIsUsable(row.IP) {
				valid = true
			}
		}
		if !valid {
			t.Errorf("selected dependency node %s/%s lacks strict TLS", result.Domain, result.Selected[0])
		}
	}
	if len(e.Recommendations()) != len(domains) || !res.Recommended {
		t.Error("complete dependency recommendation was not persisted")
	}
	raw, err := os.ReadFile(hosts)
	if err != nil {
		t.Fatal(err)
	}
	if string(raw) != original {
		t.Errorf("scan changed temporary hosts: %q", raw)
	}
	t.Logf("account dependency scan: domains=%d duration=%dms", len(domains), res.DurationMS)
}
