package engine

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestForumHTTPProbePolicy(t *testing.T) {
	for _, tc := range []struct {
		domain string
		status int
		wantOK bool
	}{
		{"www.blablalink.com", 200, true}, {"www.blablalink.com", 403, false},
		{"sg-cdn.blablalink.com", 403, false}, {"sg-cdn.blablalink.com", 404, false},
		{"sg-lipcommunity-cdn.levelinfinite.com", 200, true}, {"sg-lipcommunity-cdn.levelinfinite.com", 403, false}, {"sg-lipcommunity-cdn.levelinfinite.com", 404, false},
		{"sg-tools-cdn.blablalink.com", 200, true}, {"sg-tools-cdn.blablalink.com", 403, false}, {"sg-tools-cdn.blablalink.com", 404, false},
		{"privacyportal-apac.onetrust.com", 200, true}, {"privacyportal-apac.onetrust.com", 400, false},
		{"www.youtube.com", 200, true}, {"www.youtube.com", 404, false},
		{"api.blablalink.com", 404, true}, {"api.blablalink.com", 403, false},
		{"sg-lipcommunity.playerinfinite.com", 403, true}, {"sg-community.playerinfinite.com", 403, true},
		{"sg-gpts.playerinfinite.com", 403, true}, {"rumt-sg.com", 403, false},
		{"na-report.playerinfinite.com", 500, false}, {"sg-community.playerinfinite.com", 429, false},
		{"sg-community.playerinfinite.com", 408, false}, {"sg-community.playerinfinite.com", 421, false},
	} {
		t.Run(tc.domain+"/"+http.StatusText(tc.status), func(t *testing.T) {
			s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method == http.MethodOptions {
					w.Header().Set("Access-Control-Allow-Origin", "*")
				}
				w.WriteHeader(tc.status)
			}))
			defer s.Close()
			r := probeForumHTTPWithClient(context.Background(), s.Client(), s.URL, forumProbeFor(tc.domain))
			if r.OK != tc.wantOK || r.Status != tc.status || r.MS == nil {
				t.Fatalf("probe=%+v wantOK=%v", r, tc.wantOK)
			}
		})
	}
}

func TestForumAccountImageProbeUsesPublicResource(t *testing.T) {
	const path = "/cms/nrft/feeds/pic/_7d8c345ca71d38fd623dbe5d032573e62454f4a5-500x500-ori_s_80_50_ori_q_80.webp"
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != path {
			t.Errorf("account image probe requested %s %s", r.Method, r.URL.Path)
			w.WriteHeader(http.StatusForbidden)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer s.Close()
	r := probeForumHTTPWithClient(context.Background(), s.Client(), s.URL, forumProbeFor("sg-lipcommunity-cdn.levelinfinite.com"))
	if !r.OK || r.Path != path {
		t.Fatalf("account image probe=%+v", r)
	}
}

func TestForumStaticConfigProbeUsesPublicResource(t *testing.T) {
	const path = "/xx-97/b32816a11f83865b09bcf95e67ca83ae.json"
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != path {
			t.Errorf("forum config probe requested %s %s", r.Method, r.URL.Path)
			w.WriteHeader(http.StatusForbidden)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer s.Close()
	r := probeForumHTTPWithClient(context.Background(), s.Client(), s.URL, forumProbeFor("sg-tools-cdn.blablalink.com"))
	if !r.OK || r.Path != path {
		t.Fatalf("forum config probe=%+v", r)
	}
}

func TestForumReportingPreflight(t *testing.T) {
	var requests atomic.Int32
	var cors atomic.Bool
	cors.Store(true)
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if r.Method != http.MethodOptions || r.URL.Path != "/speed" || r.ContentLength > 0 || r.Header.Get("Origin") != "https://www.blablalink.com" || r.Header.Get("Access-Control-Request-Method") != http.MethodPost {
			t.Errorf("unexpected reporting probe: %s %s length=%d", r.Method, r.URL.Path, r.ContentLength)
		}
		if cors.Load() {
			w.Header().Set("Access-Control-Allow-Origin", "*")
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer s.Close()
	r := probeForumHTTPWithClient(context.Background(), s.Client(), s.URL, forumProbeFor("rumt-sg.com"))
	if !r.OK || requests.Load() != 1 {
		t.Fatalf("preflight=%+v requests=%d", r, requests.Load())
	}
	cors.Store(false)
	r = probeForumHTTPWithClient(context.Background(), s.Client(), s.URL, forumProbeFor("rumt-sg.com"))
	if r.OK || !strings.Contains(r.Note, "跨域") {
		t.Fatalf("missing CORS accepted: %+v", r)
	}
}

func TestForumCookieReceiptPreflight(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodOptions || r.URL.Path != "/request/v1/consentreceipts" || r.ContentLength > 0 {
			t.Errorf("cookie receipt probe must be a bodyless preflight: %s %s length=%d", r.Method, r.URL.Path, r.ContentLength)
		}
		if r.Header.Get("Origin") != "https://www.blablalink.com" || r.Header.Get("Access-Control-Request-Method") != http.MethodPost {
			t.Error("cookie receipt preflight lacks forum origin or POST method")
		}
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.WriteHeader(http.StatusOK)
	}))
	defer s.Close()
	r := probeForumHTTPWithClient(context.Background(), s.Client(), s.URL, forumProbeFor("privacyportal-apac.onetrust.com"))
	if !r.OK {
		t.Fatalf("cookie receipt preflight=%+v", r)
	}
}

func TestForumHTTPDoesNotFollowRedirect(t *testing.T) {
	var followed atomic.Int32
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { followed.Add(1) }))
	defer other.Close()
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, other.URL, http.StatusFound) }))
	defer s.Close()
	client := s.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	r := probeForumHTTPWithClient(context.Background(), client, s.URL, forumProbeFor("www.blablalink.com"))
	if r.OK || r.Status != http.StatusFound || followed.Load() != 0 {
		t.Fatalf("redirect=%+v followed=%d", r, followed.Load())
	}
}

func TestForumHTTPAcceptsSameHostRedirectWithoutFollowing(t *testing.T) {
	var followed atomic.Int32
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			followed.Add(1)
		}
		http.Redirect(w, r, "/home", http.StatusFound)
	}))
	defer s.Close()
	client := s.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	r := probeForumHTTPWithClient(context.Background(), client, s.URL, forumProbeFor("www.blablalink.com"))
	if !r.OK || r.Status != http.StatusFound || followed.Load() != 0 {
		t.Fatalf("same-host redirect=%+v followed=%d", r, followed.Load())
	}
}

func TestForumHTTPProbeStrictTLSAndDirectIP(t *testing.T) {
	hosts := make(chan string, 1)
	s := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { hosts <- r.Host; w.WriteHeader(http.StatusOK) }))
	defer s.Close()
	_, port, _ := net.SplitHostPort(s.Listener.Addr().String())
	client := cloudHTTPClient("example.com", "127.0.0.1", time.Second)
	defer client.CloseIdleConnections()
	tr := client.Transport.(*http.Transport)
	pool := x509.NewCertPool()
	pool.AddCert(s.Certificate())
	tr.TLSClientConfig = &tls.Config{RootCAs: pool, MinVersion: tls.VersionTLS12}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	r := probeForumHTTPWithClient(context.Background(), client, "https://example.com:"+port, forumProbeFor("www.blablalink.com"))
	if !r.OK {
		t.Fatalf("strict TLS probe=%+v", r)
	}
	if host := <-hosts; host != "example.com:"+port || tr.Proxy != nil {
		t.Fatalf("host=%q proxyConfigured=%v", host, tr.Proxy != nil)
	}
	bad := cloudHTTPClient("wrong.example", "127.0.0.1", time.Second)
	defer bad.CloseIdleConnections()
	bad.Transport.(*http.Transport).TLSClientConfig = &tls.Config{RootCAs: pool, MinVersion: tls.VersionTLS12}
	r = probeForumHTTPWithClient(context.Background(), bad, "https://wrong.example:"+port, forumProbeFor("www.blablalink.com"))
	if r.OK || r.MS != nil {
		t.Fatalf("wrong SNI certificate accepted: %+v", r)
	}
}

func TestForumHTTPProbeCancellation(t *testing.T) {
	started := make(chan struct{})
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { close(started); <-r.Context().Done() }))
	defer s.Close()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan HTTPProbeResult, 1)
	go func() { done <- probeForumHTTPWithClient(ctx, s.Client(), s.URL, forumProbeFor("www.blablalink.com")) }()
	<-started
	cancel()
	select {
	case r := <-done:
		if r.OK || r.MS != nil {
			t.Fatalf("cancelled probe=%+v", r)
		}
	case <-time.After(time.Second):
		t.Fatal("HTTP probe did not cancel promptly")
	}
}

func TestForumProbeStopsAtResponseHeaders(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	}))
	defer s.Close()
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	r := probeForumHTTPWithClient(ctx, s.Client(), s.URL, forumProbeFor("www.blablalink.com"))
	if !r.OK || ctx.Err() != nil {
		t.Fatalf("probe waited for an endless body: %+v", r)
	}
}

func TestForumSelectionRejectsFailedHTTPAndPrefersResponseTime(t *testing.T) {
	e, _, _ := testEngine(t)
	item := Domain{Domain: "forum.example.com", Group: DomainGroupForum}
	ptr := func(v int) *int { return &v }
	ips := []string{"1.1.1.1", "8.8.8.8", "9.9.9.9"}
	e.tcpProbeFn = func(_ context.Context, ip string, full bool) *int {
		if full {
			t.Error("forum response ranking should not add full TCP sampling")
		}
		if ip == ips[0] {
			return ptr(1)
		}
		return ptr(100)
	}
	e.httpProbeFn = func(_ context.Context, ip, domain string) HTTPProbeResult {
		if ip == ips[0] {
			return HTTPProbeResult{Status: 503, MS: ptr(10)}
		}
		if ip == ips[1] {
			return HTTPProbeResult{OK: true, Status: 200, MS: ptr(600)}
		}
		return HTTPProbeResult{OK: true, Status: 200, MS: ptr(200)}
	}
	for _, ip := range ips {
		e.cache.cert[ip+"|"+item.Domain] = certEntry{at: time.Now(), cert: CertResult{OK: true, State: "ok", Text: "OK"}}
	}
	var log domainLog
	out := e.scanDomain(context.Background(), item, prepInfo{dns4: ips}, ScanRequest{Speed: true}, "ipv4", true, &log, func(string, string) {})
	if out.err != nil || out.info.Best != ips[2] || !out.info.RankedByHTTP {
		t.Fatalf("selection=%+v", out)
	}
	if len(out.info.Rows) != 3 || out.info.Rows[0].Cert != "ok" || out.info.Rows[0].HTTP.OK {
		t.Fatalf("HTTP failure was hidden or changed certificate: %+v", out.info.Rows)
	}
}
