package desktop

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestBuildModuleArtifactsFormatsAndDirectExclusions(t *testing.T) {
	snap := SnapshotFromText(strings.Join([]string{
		"43.174.12.42 cloud.nikke-kr.com",
		"2402:4e00::1 jp-lobby.nikke-kr.com",
		"43.174.250.69 jp-lobby.nikke-kr.com",
		"142.250.66.78 www.youtube.com",
		"58.254.137.225 www.google-analytics.com",
		"142.250.66.10 www.googletagmanager.com",
	}, "\n"))

	artifacts, directCount, excluded := BuildModuleArtifacts(snap, ModuleSourceHosts, true)
	if len(artifacts) != 7 {
		t.Fatalf("expected 7 client artifacts, got %d", len(artifacts))
	}
	if directCount != 2 {
		t.Fatalf("expected 2 direct rules (cloud + jp-lobby), got %d", directCount)
	}
	if strings.Join(excluded, ",") != "www.google-analytics.com,www.googletagmanager.com,www.youtube.com" {
		t.Fatalf("unexpected excluded direct domains: %v", excluded)
	}

	byID := make(map[string]ModuleClientArtifact, len(artifacts))
	for _, a := range artifacts {
		byID[a.ID] = a
	}

	// Shadowrocket / Surge / Loon INI: IPv4 before IPv6, comma-separated, excluded domains absent from [Rule].
	sg := byID["shadowrocket"].Content
	if !strings.Contains(sg, "#!name=NIKKE Hosts Studio\n") {
		t.Fatalf("missing stable #!name in sgmodule:\n%s", sg)
	}
	if !strings.Contains(sg, "jp-lobby.nikke-kr.com = 43.174.250.69, 2402:4e00::1\n") {
		t.Fatalf("missing dual-stack Host line in sgmodule:\n%s", sg)
	}
	if !strings.Contains(sg, "DOMAIN,cloud.nikke-kr.com,DIRECT\n") || !strings.Contains(sg, "DOMAIN,jp-lobby.nikke-kr.com,DIRECT\n") {
		t.Fatalf("missing DIRECT rules in sgmodule:\n%s", sg)
	}
	if strings.Contains(sg, "DOMAIN,www.youtube.com,DIRECT") || strings.Contains(sg, "DOMAIN,www.google-analytics.com,DIRECT") {
		t.Fatalf("third-party domain must not be forced DIRECT:\n%s", sg)
	}
	if byID["surge"].Content != sg || byID["loon"].Content != sg {
		t.Fatal("surge/loon INI content diverged from shadowrocket")
	}

	// Stash YAML override: single quoted string and YAML array for dual-stack; enables IPv6 when IPv6 hosts exist.
	stash := byID["stash"].Content
	if !strings.Contains(stash, "ipv6: true\ndns:\n  ipv6: true\n") {
		t.Fatalf("missing IPv6 enablement in stash override when IPv6 hosts are present:\n%s", stash)
	}
	if !strings.Contains(stash, "  'cloud.nikke-kr.com': '43.174.12.42'\n") {
		t.Fatalf("missing single-IP YAML host in stash:\n%s", stash)
	}
	if !strings.Contains(stash, "  'jp-lobby.nikke-kr.com':\n    - '43.174.250.69'\n    - '2402:4e00::1'\n") {
		t.Fatalf("missing dual-stack YAML array in stash:\n%s", stash)
	}
	if !strings.Contains(stash, "  - DOMAIN,cloud.nikke-kr.com,DIRECT\n") || strings.Contains(stash, "www.youtube.com,DIRECT") {
		t.Fatalf("unexpected rules in stash:\n%s", stash)
	}

	// Clash standalone profile & JS override script.
	clashProfile := byID["clash-profile"].Content
	if !strings.Contains(clashProfile, "use-hosts: true\n") || !strings.Contains(clashProfile, "enhanced-mode: redir-host\n") || !strings.Contains(clashProfile, "proxies: []\n") || !strings.Contains(clashProfile, "proxy-groups: []\n") || !strings.Contains(clashProfile, "  - MATCH,DIRECT\n") {
		t.Fatalf("invalid clash standalone profile:\n%s", clashProfile)
	}
	clashOverride := byID["clash-override"].Content
	if byID["clash-override"].Filename != "nikke-hosts-clash-override.js" {
		t.Fatalf("unexpected clash override filename: %q", byID["clash-override"].Filename)
	}
	if !strings.Contains(clashOverride, "function main(config)") || !strings.Contains(clashOverride, "config.dns['use-hosts'] = true;") || !strings.Contains(clashOverride, "config.ipv6 = true;\n  config.dns.ipv6 = true;") || !strings.Contains(clashOverride, "'jp-lobby.nikke-kr.com': ['43.174.250.69', '2402:4e00::1']") || !strings.Contains(clashOverride, "'DOMAIN,cloud.nikke-kr.com,DIRECT'") || strings.Contains(clashOverride, "www.youtube.com,DIRECT") {
		t.Fatalf("invalid clash JS override:\n%s", clashOverride)
	}

	// IPv4-only snapshot should not force-enable IPv6 in Stash / Clash overrides.
	v4OnlySnap := SnapshotFromText("43.174.12.42 cloud.nikke-kr.com\n")
	v4Artifacts, _, _ := BuildModuleArtifacts(v4OnlySnap, ModuleSourceHosts, true)
	for _, a := range v4Artifacts {
		if a.ID == "stash" && strings.Contains(a.Content, "ipv6: true") {
			t.Fatalf("IPv4-only stash override should not force ipv6: true:\n%s", a.Content)
		}
		if a.ID == "clash-override" && (strings.Contains(a.Content, "config.ipv6 = true") || strings.Contains(a.Content, "config.dns.ipv6 = true")) {
			t.Fatalf("IPv4-only clash override should not force ipv6:\n%s", a.Content)
		}
	}

	// Egern YAML: dns.hosts and official externally-tagged domain rules.
	egern := byID["egern"].Content
	if !strings.Contains(egern, "dns:\n  hosts:\n    'cloud.nikke-kr.com': '43.174.12.42'\n") {
		t.Fatalf("invalid egern dns.hosts:\n%s", egern)
	}
	if !strings.Contains(egern, "  - domain:\n      match: 'cloud.nikke-kr.com'\n      policy: DIRECT\n") || strings.Contains(egern, "type: domain") || strings.Contains(egern, "www.youtube.com") && strings.Contains(egern, "match: 'www.youtube.com'") {
		t.Fatalf("invalid egern rules:\n%s", egern)
	}

	// Disable DIRECT rules: INI/Stash/Clash-override/Egern omit rules, Clash standalone keeps MATCH,DIRECT.
	noDirect, count, _ := BuildModuleArtifacts(snap, ModuleSourceRecommended, false)
	if count != 0 {
		t.Fatalf("expected 0 direct rules when disabled, got %d", count)
	}
	for _, a := range noDirect {
		switch a.ID {
		case "shadowrocket", "surge", "loon":
			if strings.Contains(a.Content, "[Rule]") {
				t.Fatalf("%s should omit [Rule] when direct disabled", a.ID)
			}
		case "stash", "egern":
			if strings.Contains(a.Content, "\nrules:\n") {
				t.Fatalf("%s should omit rules when direct disabled", a.ID)
			}
		case "clash-override":
			if strings.Contains(a.Content, "directRules") || strings.Contains(a.Content, "DOMAIN,") {
				t.Fatalf("clash-override should omit directRules when direct disabled:\n%s", a.Content)
			}
		case "clash-profile":
			if !strings.Contains(a.Content, "  - MATCH,DIRECT\n") || strings.Contains(a.Content, "DOMAIN,cloud.nikke-kr.com,DIRECT") {
				t.Fatalf("clash-profile should keep only MATCH,DIRECT when direct disabled:\n%s", a.Content)
			}
		}
	}
}

func TestModuleHTTPServiceSecurityRoutesAndReload(t *testing.T) {
	adapter := Adapter{ID: "lo", Index: 1, Name: "Loopback", IP: "127.0.0.1", Prefix: "127.0.0.0/8", Private: true}
	snap1 := SnapshotFromText("43.174.12.42 cloud.nikke-kr.com\n")
	svc, err := newModuleHTTPService(adapter, snap1, ModuleSourceHosts, true)
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.start(0); err != nil {
		t.Fatal(err)
	}
	defer svc.close()

	st := svc.state()
	if st.Port <= 0 || !strings.HasPrefix(st.LandingURL, "http://127.0.0.1:") {
		t.Fatalf("unexpected service state: %#v", st)
	}

	// Verify landing page includes one-tap links for all supported iOS clients.
	resp, err := http.Get(st.LandingURL)
	if err != nil {
		t.Fatal(err)
	}
	landingBody, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("landing status %d", resp.StatusCode)
	}
	landingText := string(landingBody)
	for _, want := range []string{
		"shadowrocket://install?module=",
		"stash://install-override?url=",
		"clashmi://install-config?url=",
		"clash://install-config?url=",
		"name=NIKKE%20Hosts%20Studio",
		"surge:///install-module?url=",
		"loon://import?plugin=",
		"egern:/modules/new?name=NIKKE%20Hosts%20Studio&amp;url=",
	} {
		if !strings.Contains(landingText, want) {
			t.Fatalf("landing page missing %q", want)
		}
	}
	if strings.Contains(landingText, "NIKKE+Hosts+Studio") {
		t.Fatalf("landing page must encode spaces as %%20 instead of '+' for iOS URLComponents")
	}
	if svc.state().Downloads != 0 {
		t.Fatal("visiting landing page should not count as module download")
	}

	// HEAD must succeed without incrementing download counter.
	headResp, err := http.Head(st.LandingURL + "nikke-hosts.stoverride")
	if err != nil {
		t.Fatal(err)
	}
	headResp.Body.Close()
	if headResp.StatusCode != http.StatusOK || svc.state().Downloads != 0 {
		t.Fatalf("HEAD status=%d downloads=%d", headResp.StatusCode, svc.state().Downloads)
	}

	// GET each distinct file route and verify counter increments.
	for _, filename := range []string{
		"nikke-hosts.sgmodule",
		"nikke-hosts.plugin",
		"nikke-hosts.stoverride",
		"nikke-hosts-clash-profile.yaml",
		"nikke-hosts-clash-override.js",
		"nikke-hosts-egern.yaml",
	} {
		r, err := http.Get(st.LandingURL + filename)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(r.Body)
		r.Body.Close()
		if r.StatusCode != http.StatusOK || !strings.Contains(string(body), "43.174.12.42") {
			t.Fatalf("route %s status=%d body=%s", filename, r.StatusCode, string(body))
		}
		if filename == "nikke-hosts-clash-profile.yaml" && r.Header.Get("Profile-Title") != moduleDisplayName {
			t.Fatalf("clash profile missing Profile-Title header, got %q", r.Header.Get("Profile-Title"))
		}
		if filename == "nikke-hosts-clash-override.js" && !strings.HasPrefix(r.Header.Get("Content-Type"), "application/javascript") {
			t.Fatalf("clash JS override wrong content-type: %q", r.Header.Get("Content-Type"))
		}
	}
	after := svc.state()
	if after.Downloads != 6 || after.LastClientIP != "127.0.0.1" || after.LastFormat != "Egern" {
		t.Fatalf("unexpected download stats: %#v", after)
	}

	// Wrong token -> 404; POST -> 405; non-subnet IP -> 403.
	badTokenResp, err := http.Get(strings.Replace(st.LandingURL, svc.token, strings.Repeat("0", len(svc.token)), 1) + "nikke-hosts.sgmodule")
	if err != nil {
		t.Fatal(err)
	}
	badTokenResp.Body.Close()
	if badTokenResp.StatusCode != http.StatusNotFound {
		t.Fatalf("wrong token status=%d want 404", badTokenResp.StatusCode)
	}

	postResp, err := http.Post(st.LandingURL+"nikke-hosts.sgmodule", "text/plain", nil)
	if err != nil {
		t.Fatal(err)
	}
	postResp.Body.Close()
	if postResp.StatusCode != http.StatusMethodNotAllowed {
		t.Fatalf("POST status=%d want 405", postResp.StatusCode)
	}

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/m/"+svc.token+"/nikke-hosts.sgmodule", nil)
	req.RemoteAddr = "198.51.100.7:54321"
	svc.serveHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("out-of-subnet status=%d want 403", rec.Code)
	}

	// DNS rebinding / mismatched Host header -> 403.
	rebindRec := httptest.NewRecorder()
	rebindReq := httptest.NewRequest(http.MethodGet, "/m/"+svc.token+"/nikke-hosts.sgmodule", nil)
	rebindReq.RemoteAddr = "127.0.0.1:54321"
	rebindReq.Host = "evil.example:8080"
	svc.serveHTTP(rebindRec, rebindReq)
	if rebindRec.Code != http.StatusForbidden {
		t.Fatalf("mismatched Host status=%d want 403", rebindRec.Code)
	}

	// Security headers on landing page & Keep-Alive disabled.
	secResp, err := http.Get(st.LandingURL)
	if err != nil {
		t.Fatal(err)
	}
	secResp.Body.Close()
	if secResp.Header.Get("Referrer-Policy") != "no-referrer" {
		t.Fatalf("missing Referrer-Policy=no-referrer, got %q", secResp.Header.Get("Referrer-Policy"))
	}
	if secResp.Header.Get("X-Frame-Options") != "DENY" {
		t.Fatalf("missing X-Frame-Options=DENY, got %q", secResp.Header.Get("X-Frame-Options"))
	}
	if !strings.Contains(secResp.Header.Get("Content-Security-Policy"), "frame-ancestors 'none'") {
		t.Fatalf("CSP missing frame-ancestors 'none': %q", secResp.Header.Get("Content-Security-Policy"))
	}
	if !secResp.Close {
		t.Fatalf("expected HTTP keep-alive disabled (Connection: close)")
	}

	// Hot reload updates served payload while keeping URL/port/token stable.
	snap2 := SnapshotFromText("43.132.85.192 cloud.nikke-kr.com\n")
	if err := svc.reload(snap2, ModuleSourceRecommended, false); err != nil {
		t.Fatal(err)
	}
	r2, err := http.Get(st.LandingURL + "nikke-hosts.stoverride")
	if err != nil {
		t.Fatal(err)
	}
	body2, _ := io.ReadAll(r2.Body)
	r2.Body.Close()
	if !strings.Contains(string(body2), "43.132.85.192") || strings.Contains(string(body2), "\nrules:\n") {
		t.Fatalf("reload did not update served artifact:\n%s", string(body2))
	}
}
