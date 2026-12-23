package engine

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
)

type forumDomainInventory struct {
	Observed []string `json:"observed"`
	Retained []string `json:"retained"`
	DNSOnly  []string `json:"dnsOnly"`
}

func loadForumDomainInventory(t *testing.T) forumDomainInventory {
	t.Helper()
	raw, err := os.ReadFile("testdata/blablalink-domains.json")
	if err != nil {
		t.Fatal(err)
	}
	var inventory forumDomainInventory
	if err := json.Unmarshal(raw, &inventory); err != nil {
		t.Fatal(err)
	}
	return inventory
}

func TestForumDependencyInventoryRegistered(t *testing.T) {
	inventory := loadForumDomainInventory(t)
	expected := append(inventory.Observed, inventory.Retained...)
	registered := map[string][]Domain{}
	for _, domain := range Domains {
		registered[domain.Domain] = append(registered[domain.Domain], domain)
	}
	profile := map[string]int{}
	for _, domain := range ForumDomains {
		profile[domain]++
	}
	if len(ForumDomains) != len(expected) {
		t.Errorf("forum profile has %d domains, captured inventory has %d", len(ForumDomains), len(expected))
	}
	defaults := map[string]string{}
	for _, target := range DefaultTargets {
		defaults[target.Domain] = target.IP
	}
	for _, domain := range expected {
		t.Run(domain, func(t *testing.T) {
			if profile[domain] != 1 || len(registered[domain]) != 1 {
				t.Fatalf("forum dependency must appear once in profile and registry: profile=%d registry=%v", profile[domain], registered[domain])
			}
			if registered[domain][0].NeedSpd {
				t.Error("forum dependencies must not run game download throughput tests")
			}
			if !isNikkeHost(domain) {
				t.Error("registered forum dependency is not managed by hosts")
			}
			dnsOnly := containsString(inventory.DNSOnly, domain)
			if containsString(ForumDNSOnlyDomains, domain) != dnsOnly {
				t.Errorf("DNS-only classification differs from captured inventory for %s", domain)
			}
			if dnsOnly {
				if len(Seeds[domain]) != 0 || defaults[domain] != "" {
					t.Errorf("DNS-only dependency must not invent unverified fixed addresses: seeds=%v default=%q", Seeds[domain], defaults[domain])
				}
				return
			}
			if len(Seeds[domain]) == 0 || containsString(Seeds[domain], "43.174.250.69") {
				t.Errorf("forum dependency needs independently verified seeds: %v", Seeds[domain])
			}
			for _, ip := range Seeds[domain] {
				if !IPIsUsable(ip) {
					t.Errorf("unusable forum seed %q", ip)
				}
			}
			if !containsString(Seeds[domain], defaults[domain]) {
				t.Errorf("health default %q is absent from forum dependency seeds", defaults[domain])
			}
		})
	}
	for _, domain := range []string{
		"privacyportal-apac.onetrust.com", "aws-na.intlgame.com", "aws-na-dr.intlgame.com", "sg.intlgame.com",
		"cdn-apac.onetrust.com", "geolocation.onetrust.com", "global.captcha.gtimg.com", "sg-dr.intlgame.com", "www.youtube.com",
	} {
		if isEdgeOneDomain(domain) {
			t.Errorf("independent forum service %s should not use EdgeOne donor discovery", domain)
		}
	}
}

func TestForumDependenciesHostsClearPreservesUnrelatedAliases(t *testing.T) {
	inventory := loadForumDomainInventory(t)
	domains := append(inventory.Observed, inventory.Retained...)
	e, _, hosts := testEngine(t)
	var original, expected strings.Builder
	for i, domain := range domains {
		fmt.Fprintf(&original, "43.174.32.193 %s shared-%d.example.com # keep-%d\r\n", domain, i, i)
		fmt.Fprintf(&expected, "43.174.32.193 shared-%d.example.com # keep-%d\r\n", i, i)
	}
	original.WriteString("127.0.0.1 localhost\r\n")
	expected.WriteString("127.0.0.1 localhost\r\n")
	if err := os.WriteFile(hosts, []byte(original.String()), 0o644); err != nil {
		t.Fatal(err)
	}
	if records := e.HostsRecords(); len(records) != len(domains) {
		t.Fatalf("managed forum records = %d, want %d", len(records), len(domains))
	}
	if _, removed := e.clearHosts(); removed != len(domains) {
		t.Errorf("cleared %d forum records, want %d", removed, len(domains))
	}
	raw, err := os.ReadFile(hosts)
	if err != nil {
		t.Fatal(err)
	}
	if string(raw) != expected.String() {
		t.Errorf("clearing forum dependencies changed unrelated aliases or comments: %q", raw)
	}
}
