package engine

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func testEngine(t *testing.T) (*Engine, Paths, string) {
	t.Helper()
	dir := t.TempDir()
	hosts := filepath.Join(dir, "hosts")
	paths := BuildPaths(dir, hosts)
	e := New(paths, nil)
	e.flushFn = func() {}
	e.ipv6Fn = func() bool { return true }
	e.lookupFn = func(domain string) ([]string, error) {
		// 从测试 hosts 里读出该域名的 IP，模拟写入后的解析结果
		return e.hostsIPs(domain), nil
	}
	return e, paths, hosts
}

func TestIPHelpers(t *testing.T) {
	cases := []struct {
		raw  string
		ver  int
		norm string
	}{
		{"43.174.12.42", 4, "43.174.12.42"},
		{"[240e:353:3002:c600::1]", 6, "240e:353:3002:c600::1"},
		{"::ffff:43.174.12.42", 4, "43.174.12.42"},
		{"fe80::1%eth0", 6, "fe80::1"},
		{"not-an-ip", 0, ""},
	}
	for _, c := range cases {
		if got := IPVersion(c.raw); got != c.ver {
			t.Errorf("IPVersion(%q)=%d want %d", c.raw, got, c.ver)
		}
		if got := NormIP(c.raw); got != c.norm {
			t.Errorf("NormIP(%q)=%q want %q", c.raw, got, c.norm)
		}
	}
	usable := map[string]bool{
		"43.174.12.42":                         true,
		"2600:9000:20ef:fc00:b:7be6:e1c0:93a1": true,
		"127.0.0.1":                            false,
		"10.0.0.1":                             false,
		"100.64.0.1":                           false,
		"192.168.1.2":                          false,
		"169.254.1.1":                          false,
		"224.0.0.1":                            false,
		"::1":                                  false,
		"fc00::1":                              false,
		"fe80::1":                              false,
		"2001:db8::1":                          false,
		"":                                     false,
	}
	for ip, want := range usable {
		if got := IPIsUsable(ip); got != want {
			t.Errorf("IPIsUsable(%q)=%v want %v", ip, got, want)
		}
	}
	if got := IPLabel("43.174.12.42"); got != "v4 43.174.12.42" {
		t.Errorf("IPLabel=%q", got)
	}
}

func TestParseHostsLine(t *testing.T) {
	rec := ParseHostsLine("  43.174.12.42   nikke-jp.com # 主域名")
	if rec == nil || rec.IP != "43.174.12.42" || rec.Hosts[0] != "nikke-jp.com" || rec.Comment != "# 主域名" || rec.Indent != "  " {
		t.Fatalf("unexpected record: %+v", rec)
	}
	if rec := ParseHostsLine("# 43.174.12.42 nikke-jp.com"); rec != nil {
		t.Fatalf("comment line should be nil")
	}
	v6 := ParseHostsLine("[240e::1] nikke-kr.com other.com")
	if v6 == nil || !v6.Bracketed || v6.IP != "240e::1" || len(v6.Hosts) != 2 {
		t.Fatalf("bracket v6 record wrong: %+v", v6)
	}
}

func TestParseMappingAndSeedLine(t *testing.T) {
	text := "# c\n43.174.12.42 nikke-jp.com\nnikke-kr.com 43.132.85.192 # x\n240e:353:3002:c600::1 nikke-kr.com\n10.0.0.1 nikke-en.com\nbad\n"
	got := parseMappingText(text)
	want := [][2]string{
		{"nikke-jp.com", "43.174.12.42"},
		{"nikke-kr.com", "43.132.85.192"},
		{"nikke-kr.com", "240e:353:3002:c600::1"},
	}
	if len(got) != len(want) {
		t.Fatalf("got %v want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("row %d got %v want %v", i, got[i], want[i])
		}
	}
	cases := map[string][2]string{
		"240e:353:3002:c600::1            nikke-jp.com": {"nikke-jp.com", "240e:353:3002:c600::1"},
		"nikke-jp.com 240e:353:3002:c600::1":            {"nikke-jp.com", "240e:353:3002:c600::1"},
		"nikke-kr.com = [240e:353:3002:c600::1] # hi":   {"nikke-kr.com", "240e:353:3002:c600::1"},
	}
	for line, want := range cases {
		d, ip, ok := parseSeedLine(line)
		if !ok || d != want[0] || ip != want[1] {
			t.Errorf("parseSeedLine(%q)=%q,%q,%v", line, d, ip, ok)
		}
	}
	if _, _, ok := parseSeedLine("43.174.12.42 nikke-jp.com"); ok {
		t.Errorf("v4 should not be accepted as v6 seed")
	}
}

func TestApplyHostsReplaceAndClean(t *testing.T) {
	e, paths, hosts := testEngine(t)
	original := "\uFEFF# header\r\n" + strings.Join([]string{
		"43.174.12.42   nikke-jp.com # 主域名",
		"127.0.0.1 localhost",
		"240e:353:3002:c600::1 nikke-jp.com",
		"43.174.12.42 nikke-kr.com other.example.com",
		"1.2.3.4 unrelated.com",
	}, "\r\n") + "\r\n"
	if err := os.WriteFile(hosts, []byte(original), 0o644); err != nil {
		t.Fatal(err)
	}
	msgs := e.applyHosts([][2]string{
		{"nikke-jp.com", "43.132.85.192"},
		{"nikke-kr.com", "43.132.85.192"},
		{"cloud.nikke-kr.com", "108.156.144.16"},
	})
	joined := strings.Join(msgs, "\n")
	if !strings.Contains(joined, "完成：") {
		t.Fatalf("apply did not complete: %s", joined)
	}
	raw, _ := os.ReadFile(hosts)
	text := string(raw)
	if !strings.HasPrefix(text, "\uFEFF") {
		t.Errorf("BOM should be preserved")
	}
	lines := splitHostsLines(strings.TrimPrefix(text, "\uFEFF"))
	expect := []string{
		"# header",
		"43.132.85.192   nikke-jp.com # 主域名",
		"127.0.0.1 localhost",
		"43.174.12.42 other.example.com",
		"1.2.3.4 unrelated.com",
		"43.132.85.192 nikke-kr.com #UHE_",
		"108.156.144.16 cloud.nikke-kr.com #UHE_",
	}
	if len(lines) != len(expect) {
		t.Fatalf("lines=%q\nexpect=%q", lines, expect)
	}
	for i := range expect {
		if lines[i] != expect[i] {
			t.Errorf("line %d = %q want %q", i, lines[i], expect[i])
		}
	}
	// 备份已生成且内容为原始 hosts
	backups := e.Backups()
	if len(backups) != 1 {
		t.Fatalf("backups=%d", len(backups))
	}
	bakRaw, _ := os.ReadFile(backups[0].Path)
	if string(bakRaw) != original {
		t.Errorf("backup content mismatch")
	}
	// 幂等：再次写入不应改变文件
	msgs2 := e.applyHosts([][2]string{
		{"nikke-jp.com", "43.132.85.192"},
		{"nikke-kr.com", "43.132.85.192"},
		{"cloud.nikke-kr.com", "108.156.144.16"},
	})
	if !strings.Contains(strings.Join(msgs2, "\n"), "没有需要修改的条目") {
		t.Fatalf("second apply should be no-op: %v", msgs2)
	}
	raw2, _ := os.ReadFile(hosts)
	if string(raw2) != string(raw) {
		t.Errorf("second apply changed hosts")
	}
	if len(e.Backups()) != 2 {
		t.Errorf("expected backup each apply run, got %d", len(e.Backups()))
	}
	_ = paths
}

func TestApplyHostsBracketNormalizeAndDualStack(t *testing.T) {
	e, _, hosts := testEngine(t)
	_ = os.WriteFile(hosts, []byte("[240e:353:3002:c600::1] nikke-jp.com\r\n"), 0o644)
	e.applyHosts([][2]string{
		{"nikke-jp.com", "240e:353:3002:c600::1"},
		{"nikke-jp.com", "43.132.85.192"},
	})
	raw, _ := os.ReadFile(hosts)
	lines := splitHostsLines(string(raw))
	want := []string{"240e:353:3002:c600::1 nikke-jp.com", "43.132.85.192 nikke-jp.com #UHE_"}
	if len(lines) != 2 || lines[0] != want[0] || lines[1] != want[1] {
		t.Fatalf("got %q want %q", lines, want)
	}
	// 单独验证方括号规范化计数
	_ = os.WriteFile(hosts, []byte("[240e:353:3002:c600::1] nikke-jp.com\r\n"), 0o644)
	msgs := e.applyHosts([][2]string{{"nikke-jp.com", "240e:353:3002:c600::1"}})
	if !strings.Contains(strings.Join(msgs, "\n"), "规范 1 条") {
		t.Fatalf("bracket line should be normalized: %v", msgs)
	}
}

type fakeConn struct {
	io.Reader
}

func (f *fakeConn) Read(p []byte) (int, error)         { return f.Reader.Read(p) }
func (f *fakeConn) Write(p []byte) (int, error)        { return len(p), nil }
func (f *fakeConn) Close() error                       { return nil }
func (f *fakeConn) LocalAddr() net.Addr                { return &net.TCPAddr{} }
func (f *fakeConn) RemoteAddr() net.Addr               { return &net.TCPAddr{} }
func (f *fakeConn) SetDeadline(t time.Time) error      { return nil }
func (f *fakeConn) SetReadDeadline(t time.Time) error  { return nil }
func (f *fakeConn) SetWriteDeadline(t time.Time) error { return nil }

func TestReadHTTPRange(t *testing.T) {
	body := bytes.Repeat([]byte("x"), 1024)
	ok := "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-1023/4096\r\nContent-Length: 1024\r\n\r\n" + string(body)
	n, _ := readHTTPRange(&fakeConn{bytes.NewReader([]byte(ok))}, 0, 1024, 6*time.Second)
	if n != 1024 {
		t.Fatalf("exact 206 got %d", n)
	}
	ignored := "HTTP/1.1 200 OK\r\nContent-Length: 1024\r\n\r\n" + string(body)
	if n, _ := readHTTPRange(&fakeConn{bytes.NewReader([]byte(ignored))}, 0, 1024, 6*time.Second); n != 0 {
		t.Fatalf("200 should be rejected, got %d", n)
	}
	wrongRange := "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-1023/4096\r\nContent-Length: 1024\r\n\r\n" + string(body)
	if n, _ := readHTTPRange(&fakeConn{bytes.NewReader([]byte(wrongRange))}, 1024, 1024, 6*time.Second); n != 0 {
		t.Fatalf("wrong content-range should be rejected, got %d", n)
	}
	partial := "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-1023/4096\r\nContent-Length: 1024\r\n\r\n" + string(body[:128])
	if n, _ := readHTTPRange(&fakeConn{bytes.NewReader([]byte(partial))}, 0, 1024, 6*time.Second); n != 0 {
		t.Fatalf("partial body should be rejected, got %d", n)
	}
	badLen := "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-1023/4096\r\nContent-Length: 999\r\n\r\n" + string(body)
	if n, _ := readHTTPRange(&fakeConn{bytes.NewReader([]byte(badLen))}, 0, 1024, 6*time.Second); n != 0 {
		t.Fatalf("bad content-length should be rejected, got %d", n)
	}
}

func TestDownloadMultiAddrWindowAndKeepAlive(t *testing.T) {
	payload := bytes.Repeat([]byte("A"), 512*1024) // 512 KB 文件，验证 Keep-Alive 续拉能突破单文件体积
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/ok":
			http.ServeContent(w, r, "sample.bundle", time.Unix(0, 0), bytes.NewReader(payload))
		case "/delayed":
			// 模拟 250ms 建连/首字节延迟，验证不计入纯传输吞吐
			select {
			case <-time.After(250 * time.Millisecond):
			case <-r.Context().Done():
				return
			}
			http.ServeContent(w, r, "sample.bundle", time.Unix(0, 0), bytes.NewReader(payload))
		case "/no-range":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(payload)
		}
	}))
	defer srv.Close()

	u, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	tlsCfg := &tls.Config{InsecureSkipVerify: true, MinVersion: tls.VersionTLS12}

	// 1. 8 线程并发 + Keep-Alive 续拉达到 4 MB 上限提前结束
	kbps, okThreads := downloadMultiAddrContext(
		context.Background(),
		u.Host,
		"cloud.nikke-kr.com",
		"/ok",
		8,
		2*time.Second,
		4*1024*1024,
		64*1024,
		256*1024,
		tlsCfg,
	)
	if kbps == nil || *kbps < 1024 || okThreads < 4 {
		t.Fatalf("multi download /ok failed: kbps=%v okThreads=%d", kbps, okThreads)
	}

	// 2. 250ms 握手/首字节延迟不稀释纯传输吞吐：2 MB 在本地极短时间传完，速率应远高于 2048/0.3 ≈ 6800 KB/s
	kbpsDelayed, okDelayed := downloadMultiAddrContext(
		context.Background(),
		u.Host,
		"cloud.nikke-kr.com",
		"/delayed",
		4,
		2*time.Second,
		2*1024*1024,
		64*1024,
		256*1024,
		tlsCfg,
	)
	if kbpsDelayed == nil || okDelayed == 0 || *kbpsDelayed < 8000 {
		t.Fatalf("handshake/header delay should be excluded from throughput: kbps=%v ok=%d", kbpsDelayed, okDelayed)
	}

	// 3. 非 206 响应必须拒绝
	if k, ok := downloadMultiAddrContext(context.Background(), u.Host, "cloud.nikke-kr.com", "/no-range", 4, 500*time.Millisecond, 1024*1024, 64*1024, 256*1024, tlsCfg); k != nil || ok != 0 {
		t.Fatalf("200 response should be rejected, got kbps=%v ok=%d", k, ok)
	}
}

func TestRankRowsAndSelection(t *testing.T) {
	i := func(v int) *int { return &v }
	rows := []*CandidateRow{
		{IP: "1.1.1.1", Family: 4, MS: i(10), Kbps: i(5000)},
		{IP: "2.2.2.2", Family: 4, MS: i(20), Kbps: i(1000), MultiKbps: i(3000), MultiThreads: 4},
	}
	rankGoodRows(rows)
	if rows[0].IP != "2.2.2.2" {
		t.Fatalf("multi-thread should rank first: %+v", rows)
	}
	// 无测速时按延迟
	info := DomainResult{Best: "2.2.2.2", BestV4: "2.2.2.2", BestV6: "240e::1"}
	if got := selectedIPs(&info, "auto"); len(got) != 1 || got[0] != "2.2.2.2" {
		t.Errorf("auto selection = %v", got)
	}
	if got := selectedIPs(&info, "ipv6"); len(got) != 1 || got[0] != "240e::1" {
		t.Errorf("ipv6 selection = %v", got)
	}
	if got := selectedIPs(&info, "both"); len(got) != 2 {
		t.Errorf("both selection = %v", got)
	}
	if got := selectedIPs(&info, "ipv4"); len(got) != 1 || got[0] != "2.2.2.2" {
		t.Errorf("ipv4 selection = %v", got)
	}
}

func TestFastestCertIPs(t *testing.T) {
	i := func(v int) *int { return &v }
	rows := []*CandidateRow{
		{IP: "1.1.1.1", Cert: "ok", MS: i(30)},
		{IP: "2.2.2.2", Cert: "invalid", MS: i(5)},
		{IP: "3.3.3.3", Cert: "ok", MS: i(10)},
		{IP: "4.4.4.4", Cert: "ok", MS: nil},
		{IP: "5.5.5.5", Cert: "mismatch", MS: i(1)},
	}
	got := fastestCertIPs(rows)
	want := []string{"3.3.3.3", "1.1.1.1"}
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("fastestCertIPs=%v want %v", got, want)
	}
	if rows[0].IP != "1.1.1.1" || rows[2].IP != "3.3.3.3" {
		t.Errorf("input rows should not be reordered")
	}
}

func TestCloudHTTPClientPinsIP(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("host=" + r.Host))
	}))
	defer srv.Close()
	u, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	pinnedURL := "http://cloud.nikke-kr.com:" + u.Port() + "/test"
	client := cloudHTTPClient("cloud.nikke-kr.com", "127.0.0.1", 2*time.Second)
	defer client.CloseIdleConnections()
	body, err := httpGetBytesWithClient(client, pinnedURL, nil, 1024)
	if err != nil {
		t.Fatalf("pinned request failed: %v", err)
	}
	if !strings.Contains(string(body), "host=cloud.nikke-kr.com") {
		t.Fatalf("unexpected body %q", string(body))
	}
	// 非固定主机的请求保持原样（仍能访问本地测试服务）
	body, err = httpGetBytesWithClient(client, srv.URL, nil, 1024)
	if err != nil || !strings.Contains(string(body), "host=127.0.0.1") {
		t.Fatalf("non-pinned request failed: body=%q err=%v", string(body), err)
	}
}

func TestSpeedPrecheckRows(t *testing.T) {
	i := func(v int) *int { return &v }
	rows := []*CandidateRow{}
	for n := 0; n < 8; n++ {
		rows = append(rows, &CandidateRow{IP: net.IPv4(10, 0, byte(n), 1).String(), Family: 4, MS: i(100 - n)})
	}
	seed := &CandidateRow{IP: "9.9.9.9", Family: 4, MS: i(500)}
	rows = append(rows, seed)
	out := speedPrecheckRows(rows, map[string]bool{"9.9.9.9": true})
	if len(out) != SpeedTopPerFamily+1 {
		t.Fatalf("len=%d", len(out))
	}
	if out[0].MS != rows[7].MS {
		t.Errorf("fastest v4 should come first")
	}
	if out[len(out)-1] != seed {
		t.Errorf("seed should be appended")
	}
}

func TestFinalSpeedRows(t *testing.T) {
	i := func(v int) *int { return &v }
	quick := []*CandidateRow{
		{IP: "v4-1", Family: 4, Kbps: i(900)},
		{IP: "v4-2", Family: 4, Kbps: i(800)},
		{IP: "v4-3", Family: 4, Kbps: i(700)},
		{IP: "v4-4", Family: 4, Kbps: i(600)},
		{IP: "v4-5", Family: 4, Kbps: i(500)},
		{IP: "v6-1", Family: 6, Kbps: i(100)},
	}
	got := finalSpeedRows(quick, map[string]bool{"v4-5": true})
	want := []string{"v4-1", "v4-2", "v4-3", "v4-4", "v6-1", "v4-5"}
	ips := make([]string, 0, len(got))
	for _, r := range got {
		ips = append(ips, r.IP)
	}
	if strings.Join(ips, ",") != strings.Join(want, ",") {
		t.Fatalf("finalSpeedRows=%v want %v", ips, want)
	}
}

func TestIsBigFileAndCoreMatch(t *testing.T) {
	if !isBigFile("/a/b/catalog.ndb") || !isBigFile("/x/chunk/e960.pak") || isBigFile("/latest-659.txt") || isBigFile("/a/config.json") {
		t.Errorf("isBigFile mismatch")
	}
	if !coreMatchesGameRelease("154.8.6", "154.8.b19") || coreMatchesGameRelease("154.8.6", "153.6.p12") || !coreMatchesGameRelease("", "154.8.b19") {
		t.Errorf("coreMatchesGameRelease mismatch")
	}
}

func TestValidCatalogHeader(t *testing.T) {
	// 合法：count=2，偏移表 [44, 100, 200]，total=200
	header := make([]byte, 44)
	copy(header, "NKDB\x00\x00\x00\x01")
	binary.BigEndian.PutUint32(header[24:28], 65536)
	binary.BigEndian.PutUint32(header[28:32], 2)
	for i, off := range []uint32{44, 100, 200} {
		binary.BigEndian.PutUint32(header[32+i*4:36+i*4], off)
	}
	if !validCatalogHeader(header, 200) {
		t.Errorf("valid header rejected")
	}
	if validCatalogHeader(header, 201) {
		t.Errorf("total mismatch should fail")
	}
	header[36] = 99
	if validCatalogHeader(header, 200) {
		t.Errorf("non-increasing offsets should fail")
	}
}

func TestVersionLowerThan(t *testing.T) {
	cases := []struct {
		a, b string
		want bool
	}{
		{"154.8.5", "154.8.6", true},
		{"154.7.9", "154.8.6", true},
		{"153.6.p12", "154.8.6", true},
		{"153", "154.8.6", true},
		{"154.8.6", "154.8.6", false},
		{"154.8.10", "154.8.6", false},
		{"155.0.0", "154.8.6", false},
		{"", "154.8.6", false},
		{"154.8.6", "", false},
	}
	for _, c := range cases {
		if got := versionLowerThan(c.a, c.b); got != c.want {
			t.Errorf("versionLowerThan(%q,%q)=%v want %v", c.a, c.b, got, c.want)
		}
	}
	p := "/prdenv/154-c1495893d5/staticdata/data/qa-261203-12b/588579/mpk/StaticData.pack"
	if pathGameVersion(p) != "154" {
		t.Errorf("pathGameVersion=%q", pathGameVersion(p))
	}
}

func TestStaleBackupStaticDataSkipsWithoutAborting(t *testing.T) {
	e, _, _ := testEngine(t)

	newLookup := func(official string, logPaths []string, epinelJSON string, pathWorks func(string, string) bool) (*versionLookup, *[]string) {
		logs := []string{}
		l := newVersionLookup(e, 2*time.Second)
		l.logf = func(format string, args ...any) {
			logs = append(logs, fmt.Sprintf(format, args...))
		}
		l.officialOnce.Do(func() { l.officialVal = official })
		l.logsOnce.Do(func() { l.logPathsVal = logPaths })
		if epinelJSON != "" {
			l.configs[EpinelPSGameConfigRaw] = json.RawMessage(epinelJSON)
		}
		l.pathWorksFn = pathWorks
		return l, &logs
	}

	// 无本地日志时不注入任何内置固定版本的补丁目录。
	emptyLocal, _ := newLookup("154.8.6", nil, "", nil)
	if roots := emptyLocal.localPatchRoots(); len(roots) != 0 {
		t.Fatalf("localPatchRoots without logs should be empty, got %+v", roots)
	}

	staleStatic := "/prdenv/154-c1495893d5/staticdata/data/qa-261203-12b/588579/mpk/StaticData.pack"
	staleCfg := `{"TargetVersion":"154.8.6","ResourceBaseURL":"https://cloud.nikke-kr.com/prdenv/154-b81bacd0d4/{Platform}","StaticDataMpk":{"Url":"https://cloud.nikke-kr.com` + staleStatic + `"}}`

	// 1. 备用 StaticData 版本滞后但文件在 CDN 仍可下载时：不中断检测，且保留作 CDN 吞吐测速参考。
	lookupDownloadable, logsDownloadable := newLookup("155.6.11", nil, staleCfg, func(p, _ string) bool {
		return p == staleStatic
	})
	path, err := e.findCatalogPath(lookupDownloadable)
	if err != nil {
		t.Fatalf("downloadable stale backup should not return error, got: %v", err)
	}
	if path != staleStatic {
		t.Fatalf("downloadable stale backup should be used for CDN throughput reference, got %q", path)
	}
	joined := strings.Join(*logsDownloadable, "\n")
	if !strings.Contains(joined, "154.8.6") || !strings.Contains(joined, "155.6.11") || !strings.Contains(joined, "仍可下载") {
		t.Errorf("expected downloadable stale-version log, got: %v", *logsDownloadable)
	}

	// 2. 备用 StaticData 版本滞后且 CDN 已不可下载时：不中断检测，跳过并降级按延迟 + 证书选择。
	lookupGone, logsGone := newLookup("155.6.11", []string{"/prdenv/154-b81bacd0d4/StandaloneWindows64/pck/core/154.8.b19/catalog.ndb"}, staleCfg, func(string, string) bool {
		return false
	})
	pathGone, err := e.findCatalogPath(lookupGone)
	if err != nil {
		t.Fatalf("unavailable stale backup should degrade instead of returning error, got: %v", err)
	}
	if pathGone != "" {
		t.Fatalf("unavailable stale backup should be skipped, got %q", pathGone)
	}
	joinedGone := strings.Join(*logsGone, "\n")
	if !strings.Contains(joinedGone, "154.8.6") || !strings.Contains(joinedGone, "155.6.11") || !strings.Contains(joinedGone, "已跳过") {
		t.Errorf("expected unavailable stale skip log, got: %v", *logsGone)
	}

	// 3. 同版本的实时 EpinelPS 配置应优先被接受。
	freshCfg := `{"TargetVersion":"155.6.11","StaticDataMpk":{"Url":"https://cloud.nikke-kr.com/prdenv/155-abcdef1234/staticdata/data/qa-261231-01/600001/mpk/StaticData.pack"}}`
	lookupFresh, _ := newLookup("155.6.11", nil, freshCfg, func(p, _ string) bool {
		return strings.HasPrefix(p, "/prdenv/155-")
	})
	got, ver, err := e.fetchLatestCloudPath(lookupFresh)
	if err != nil {
		t.Fatalf("fresh backup failed: %v", err)
	}
	if got != "/prdenv/155-abcdef1234/staticdata/data/qa-261231-01/600001/mpk/StaticData.pack" || ver != "155.6.11" {
		t.Fatalf("fresh backup got (%q, %q)", got, ver)
	}
}

func TestParseDNSResponse(t *testing.T) {
	// 构造响应：查询 A 记录 43.174.12.42 + 127.0.0.1（应被过滤）
	msg := []byte{0x12, 0x34, 0x81, 0x80, 0x00, 0x01, 0x00, 0x02, 0, 0, 0, 0}
	qname := []byte{5, 'n', 'i', 'k', 'k', 'e', 2, 'j', 'p', 0}
	msg = append(msg, qname...)
	msg = append(msg, 0, 1, 0, 1)
	answer := func(name []byte, rtype uint16, rdata []byte) {
		msg = append(msg, name...)
		msg = append(msg, 0, 1, 0, 1, 0, 0, 0, 60)
		msg = binary.BigEndian.AppendUint16(msg, uint16(len(rdata)))
		msg = append(msg, rdata...)
	}
	answer(qname, 1, []byte{43, 174, 12, 42})
	answer([]byte{0xC0, 0x0C}, 1, []byte{127, 0, 0, 1})
	ips, ok := parseDNSResponse(msg, 0x1234, 1)
	if !ok || len(ips) != 1 || ips[0] != "43.174.12.42" {
		t.Fatalf("ips=%v ok=%v", ips, ok)
	}
	if _, ok := parseDNSResponse(msg, 0x9999, 1); ok {
		t.Errorf("wrong id should fail")
	}
	// NXDOMAIN
	nx := append([]byte{}, msg[:12]...)
	nx[3] = 0x83
	nx[7] = 0
	nx = append(nx, qname...)
	nx = append(nx, 0, 1, 0, 1)
	ips, ok = parseDNSResponse(nx, 0x1234, 1)
	if !ok || len(ips) != 0 {
		t.Errorf("nxdomain should be ok with empty list, got %v %v", ips, ok)
	}
	// TC（截断）响应必须判为无效，交给 TCP 重试
	tc := append([]byte{}, msg...)
	tc[2] |= 0x02
	if _, ok := parseDNSResponse(tc, 0x1234, 1); ok {
		t.Errorf("truncated response should be rejected")
	}
}

func TestDNSBuildQueryEDNS0(t *testing.T) {
	pkt, id, err := dnsBuildQuery("nikke-jp.com", 1)
	if err != nil {
		t.Fatal(err)
	}
	if binary.BigEndian.Uint16(pkt[0:2]) != id {
		t.Errorf("query id mismatch")
	}
	if got := binary.BigEndian.Uint16(pkt[10:12]); got != 1 {
		t.Fatalf("ARCOUNT=%d want 1 (EDNS0 OPT)", got)
	}
	opt := pkt[len(pkt)-11:]
	if opt[0] != 0 {
		t.Errorf("OPT root name = %d want 0", opt[0])
	}
	if got := binary.BigEndian.Uint16(opt[1:3]); got != 41 {
		t.Errorf("OPT type = %d want 41", got)
	}
	if got := binary.BigEndian.Uint16(opt[3:5]); got != 1232 {
		t.Errorf("EDNS0 UDP payload = %d want 1232", got)
	}
	if got := binary.BigEndian.Uint16(opt[9:11]); got != 0 {
		t.Errorf("OPT RDLEN = %d want 0", got)
	}
}

func TestBuiltinDNSServers(t *testing.T) {
	unique := func(name string, list []string) {
		seen := map[string]bool{}
		for _, s := range list {
			if seen[s] {
				t.Errorf("%s 存在重复条目 %q", name, s)
			}
			seen[s] = true
		}
	}
	unique("IPv4DNSServers", IPv4DNSServers)
	unique("IPv6DNSServers", IPv6DNSServers)
	unique("DOHServers", DOHServers)
	unique("EdgeOneDNSServers", EdgeOneDNSServers)
	for _, s := range IPv4DNSServers {
		if IPVersion(s) != 4 {
			t.Errorf("IPv4DNSServers 条目 %q 不是合法 IPv4", s)
		}
		if s == "94.140.14.14" || s == "94.140.15.15" {
			t.Errorf("AdGuard 去广告过滤地址 %q 会误屏蔽账号统计依赖，应使用无过滤地址", s)
		}
	}
	for _, s := range IPv6DNSServers {
		if IPVersion(s) != 6 {
			t.Errorf("IPv6DNSServers 条目 %q 不是合法 IPv6", s)
		}
		if s == "2a00:1098:2b::1" || s == "2a00:1098:2c::1" {
			t.Errorf("NAT64/DNS64 服务器 %q 不应作为公共递归 DNS 使用", s)
		}
		if s == "2a10:50c0::ad1:ff" || s == "2a10:50c0::ad2:ff" {
			t.Errorf("AdGuard 去广告过滤 IPv6 地址 %q 会误屏蔽账号统计依赖，应使用无过滤地址", s)
		}
	}
	for _, s := range EdgeOneDNSServers {
		if IPVersion(s) != 6 {
			t.Errorf("EdgeOneDNSServers 条目 %q 不是合法 IPv6", s)
		}
	}
	for _, s := range DOHServers {
		if !strings.HasPrefix(s, "https://") || !strings.HasSuffix(s, "/dns-query") {
			t.Errorf("DOHServers 条目 %q 不是 RFC 8484 HTTPS 端点", s)
		}
	}
}

func TestResetDNSCache(t *testing.T) {
	e, _, _ := testEngine(t)
	e.cache.mu.Lock()
	e.cache.dnsAll["nikke-jp.com|1"] = []string{"43.174.12.42"}
	e.cache.doh["nikke-jp.com|1"] = []string{"43.174.12.42"}
	e.cache.dnsDead["1.1.1.1"] = true
	e.cache.dohDead["https://doh.pub/dns-query"] = true
	e.cache.mu.Unlock()
	e.resetDNSCache()
	e.cache.mu.Lock()
	defer e.cache.mu.Unlock()
	if len(e.cache.dnsAll) != 0 || len(e.cache.doh) != 0 || len(e.cache.dnsDead) != 0 || len(e.cache.dohDead) != 0 {
		t.Errorf("DNS 缓存/失败标记未完全清空: all=%d doh=%d dead=%d dohDead=%d",
			len(e.cache.dnsAll), len(e.cache.doh), len(e.cache.dnsDead), len(e.cache.dohDead))
	}
}

func TestNKDBDecryptFixture(t *testing.T) {
	raw, err := base64.StdEncoding.DecodeString("TktEQgAAAAEwMTIzNDU2Nzg5YWJjZGVmAAEAAAAAAAIAAAAsAAAAXwAAAHNBo68IBdANAX3KG1jvUUgImSL+cMIt/nEeUOQWsLFcWGE/CiBEAgb9YmAWjT2N6EHueHcFVQuWM6Y9pAn742gpHkQShDteqQ==")
	if err != nil {
		t.Fatal(err)
	}
	names, err := NkdbPakNames(raw, 5)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"00000000000000000000000000000000.pak",
		"00000001000000000000000000000000.pak",
		"00000002000000000000000000000000.pak",
		"00000003000000000000000000000000.pak",
	}
	if strings.Join(names, ",") != strings.Join(want, ",") {
		t.Fatalf("names=%v want=%v", names, want)
	}
	plain, header, err := decryptNKDB(raw, 0)
	if err != nil || header.segmentCount != 2 || !bytes.HasPrefix(plain, []byte("SQLite format 3\x00")) {
		t.Fatalf("decrypt failed: %v", err)
	}
	if _, _, err := decryptNKDB([]byte("XXXX"+string(make([]byte, 40))), 1); err == nil {
		t.Errorf("bad magic should fail")
	}
}

func TestCatalogPakNamesReadsLocalOnly(t *testing.T) {
	e, paths, _ := testEngine(t)
	t.Setenv("LOCALAPPDATA", t.TempDir()) // 隔离本机游戏安装目录，保证只读测试目录
	if names := e.catalogPakNames(); len(names) != 0 {
		t.Fatalf("expected no names without local catalog, got %v", names)
	}
	if _, err := os.Stat(paths.CatalogFile); !os.IsNotExist(err) {
		t.Fatalf("catalogPakNames must not download catalog.ndb: %v", err)
	}
	raw, err := base64.StdEncoding.DecodeString("TktEQgAAAAEwMTIzNDU2Nzg5YWJjZGVmAAEAAAAAAAIAAAAsAAAAXwAAAHNBo68IBdANAX3KG1jvUUgImSL+cMIt/nEeUOQWsLFcWGE/CiBEAgb9YmAWjT2N6EHueHcFVQuWM6Y9pAn742gpHkQShDteqQ==")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(paths.CatalogFile, raw, 0o644); err != nil {
		t.Fatal(err)
	}
	want := []string{
		"00000000000000000000000000000000.pak",
		"00000001000000000000000000000000.pak",
		"00000002000000000000000000000000.pak",
		"00000003000000000000000000000000.pak",
	}
	if got := e.catalogPakNames(); strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("names=%v want=%v", got, want)
	}
}

func TestStateAndRecommendations(t *testing.T) {
	e, paths, hosts := testEngine(t)
	_ = os.WriteFile(hosts, []byte("43.174.12.42 nikke-jp.com\n127.0.0.1 localhost\n"), 0o644)
	_ = os.WriteFile(paths.Recommended, []byte("# r\n43.174.12.42 nikke-jp.com\n240e:353:3002:c600::1 nikke-kr.com\n"), 0o644)
	st := e.GetState()
	if !st.HasRecommended || len(st.Entries) != 2 || len(st.Current) != 1 {
		t.Fatalf("state wrong: %+v", st)
	}
	if st.Entries[1].Family != 6 {
		t.Errorf("family detection wrong")
	}
	if err := e.SaveIPMode("both"); err != nil {
		t.Fatal(err)
	}
	if got := e.LoadIPMode(); got != "both" {
		t.Errorf("mode=%q", got)
	}
}

func TestApplyRejectsStaleEntries(t *testing.T) {
	e, paths, _ := testEngine(t)
	_ = os.WriteFile(paths.Recommended, []byte("43.174.12.42 nikke-jp.com\n"), 0o644)
	_, err := e.Apply([]Entry{{Domain: "nikke-jp.com", IP: "43.132.85.192", Family: 4}})
	if err == nil || !strings.Contains(err.Error(), "推荐清单已变化") {
		t.Fatalf("stale entries should be rejected, got %v", err)
	}
	_, err = e.Restore("../../hosts")
	if err == nil || !strings.Contains(err.Error(), "备份不存在") {
		t.Fatalf("path traversal should be rejected, got %v", err)
	}
}

func TestPreviewBackup(t *testing.T) {
	e, paths, hosts := testEngine(t)
	backupText := "\uFEFF# backup header\r\n" + strings.Join([]string{
		"43.174.12.42   nikke-jp.com # 主域名",
		"127.0.0.1 localhost",
		"18.65.214.31   cloud.nikke-kr.com #UHE_",
		"43.174.250.69  hmt-lobby.nikke-kr.com",
		"43.174.196.205 us-lobby.nikke-kr.com",
	}, "\r\n") + "\r\n"
	if err := os.MkdirAll(paths.BackupDir, 0o755); err != nil {
		t.Fatal(err)
	}
	bakName := "hosts-20261215-114203-004512.bak"
	if err := os.WriteFile(filepath.Join(paths.BackupDir, bakName), []byte(backupText), 0o644); err != nil {
		t.Fatal(err)
	}
	current := strings.Join([]string{
		"43.174.12.42 nikke-jp.com",
		"108.156.144.16 cloud.nikke-kr.com",
		"240d:c010:81:2:2c00::3c hmt-lobby.nikke-kr.com",
		"43.174.250.69 sea-lobby.nikke-kr.com",
	}, "\r\n") + "\r\n"
	if err := os.WriteFile(hosts, []byte(current), 0o644); err != nil {
		t.Fatal(err)
	}
	p, err := e.PreviewBackup(bakName)
	if err != nil {
		t.Fatalf("preview failed: %v", err)
	}
	if p.Name != bakName || p.TotalLines != 6 || len(p.Lines) != 6 || p.Truncated {
		t.Fatalf("preview meta wrong: %+v", p)
	}
	if len(p.Records) != 4 {
		t.Fatalf("records=%+v", p.Records)
	}
	if len(p.Diff.Same) != 1 || p.Diff.Same[0] != "nikke-jp.com" {
		t.Errorf("same=%v", p.Diff.Same)
	}
	if len(p.Diff.Changed) != 2 {
		t.Errorf("changed=%+v", p.Diff.Changed)
	}
	if len(p.Diff.Added) != 1 || p.Diff.Added[0].Domain != "us-lobby.nikke-kr.com" {
		t.Errorf("added=%+v", p.Diff.Added)
	}
	if len(p.Diff.Removed) != 1 || p.Diff.Removed[0].Domain != "sea-lobby.nikke-kr.com" {
		t.Errorf("removed=%+v", p.Diff.Removed)
	}
	if _, err := e.PreviewBackup("../hosts"); err == nil || !strings.Contains(err.Error(), "备份不存在") {
		t.Errorf("path traversal should be rejected, got %v", err)
	}
}

func TestClearHosts(t *testing.T) {
	e, _, hosts := testEngine(t)
	original := "\uFEFF# header\r\n" + strings.Join([]string{
		"43.174.12.42   nikke-jp.com # 主域名",
		"127.0.0.1 localhost",
		"43.174.12.42 nikke-kr.com other.example.com",
		"240e:353:3002:c600::1 nikke-jp.com",
		"1.2.3.4 unrelated.com",
		"43.132.85.192   cloud.nikke-kr.com #UHE_",
		"# 43.174.12.42 nikke-en.com",
	}, "\r\n") + "\r\n"
	if err := os.WriteFile(hosts, []byte(original), 0o644); err != nil {
		t.Fatal(err)
	}
	if !hostsHasNikkeLines(original) {
		t.Fatalf("hostsHasNikkeLines should detect NIKKE records")
	}
	msgs, removed := e.clearHosts()
	if removed != 4 {
		t.Fatalf("removed=%d msgs=%v", removed, msgs)
	}
	raw, _ := os.ReadFile(hosts)
	text := string(raw)
	if !strings.HasPrefix(text, "\uFEFF") {
		t.Errorf("BOM should be preserved")
	}
	lines := splitHostsLines(strings.TrimPrefix(text, "\uFEFF"))
	want := []string{
		"# header",
		"127.0.0.1 localhost",
		"43.174.12.42 other.example.com",
		"1.2.3.4 unrelated.com",
		"# 43.174.12.42 nikke-en.com",
	}
	if len(lines) != len(want) {
		t.Fatalf("lines=%q\nexpect=%q", lines, want)
	}
	for i := range want {
		if lines[i] != want[i] {
			t.Errorf("line %d = %q want %q", i, lines[i], want[i])
		}
	}
	// 清空前已生成完整备份
	backups := e.Backups()
	if len(backups) != 1 {
		t.Fatalf("backups=%d", len(backups))
	}
	bakRaw, _ := os.ReadFile(backups[0].Path)
	if string(bakRaw) != original {
		t.Errorf("backup content mismatch")
	}
	if st := e.GetState(); len(st.Current) != 0 {
		t.Errorf("state still has nikke records: %+v", st.Current)
	} else if len(st.RawHostsLines) != 1 || !strings.HasPrefix(st.RawHostsLines[0], "#") {
		t.Errorf("raw lines should only keep the comment line: %+v", st.RawHostsLines)
	}
	if hostsHasNikkeLines(strings.TrimPrefix(text, "\uFEFF")) {
		t.Errorf("hosts should have no NIKKE records after clear")
	}
	// 再次清空应为无操作，不再生成备份
	msgs2, removed2 := e.clearHosts()
	if removed2 != 0 || !strings.Contains(strings.Join(msgs2, "\n"), "没有 NIKKE 相关记录") {
		t.Fatalf("second clear should be no-op: %d %v", removed2, msgs2)
	}
	if len(e.Backups()) != 1 {
		t.Errorf("second clear should not create backup, got %d", len(e.Backups()))
	}
}

func TestClearHostsChildMode(t *testing.T) {
	e, _, hosts := testEngine(t)
	if err := os.WriteFile(hosts, []byte("43.174.12.42 nikke-jp.com\r\n127.0.0.1 localhost\r\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if !e.RunChildMode([]string{"--clear"}) {
		t.Fatalf("--clear should be handled as child mode")
	}
	raw, _ := os.ReadFile(hosts)
	lines := splitHostsLines(string(raw))
	if len(lines) != 1 || lines[0] != "127.0.0.1 localhost" {
		t.Fatalf("child clear result=%q", lines)
	}
}

func TestScanDomainValidation(t *testing.T) {
	e, _, _ := testEngine(t)
	if _, err := e.Scan(ScanRequest{Domains: []string{"evil.com"}, Mode: "auto"}); err == nil {
		t.Fatalf("invalid domain should be rejected")
	}
	_, _ = e.Scan(ScanRequest{Domains: []string{"nikke-jp.com"}, Mode: "nope"})
	if e.Busy() {
		t.Fatalf("engine should not stay busy after validation error")
	}
}

func TestIPv6DisabledWhenNoEgress(t *testing.T) {
	dir := t.TempDir()
	paths := BuildPaths(dir, filepath.Join(dir, "hosts"))
	e := New(paths, nil)
	e.ipv6Fn = func() bool { return false }

	if e.IPv6EgressOK() {
		t.Fatalf("ipv6 egress should be false")
	}
	if got := normalizeIPMode("both", false); got != "ipv4" {
		t.Errorf("both without ipv6 = %q", got)
	}
	if got := normalizeIPMode("ipv6", false); got != "ipv4" {
		t.Errorf("ipv6 without ipv6 = %q", got)
	}
	if got := normalizeIPMode("auto", false); got != "auto" {
		t.Errorf("auto without ipv6 = %q", got)
	}
	if got := normalizeIPMode("both", true); got != "both" {
		t.Errorf("both with ipv6 = %q", got)
	}
	if err := e.SaveIPMode("both"); err == nil {
		t.Errorf("saving both should fail without ipv6")
	}
	if err := e.SaveIPMode("ipv6"); err == nil {
		t.Errorf("saving ipv6 should fail without ipv6")
	}
	if err := e.SaveIPMode("auto"); err != nil {
		t.Fatalf("saving auto failed: %v", err)
	}
	_ = os.WriteFile(paths.ConfigFile, []byte(`{"ip_mode":"both"}`), 0o644)
	if got := e.LoadIPMode(); got != "ipv4" {
		t.Errorf("config both should downgrade to ipv4, got %q", got)
	}
	st := e.GetState()
	if st.IPv6Available {
		t.Errorf("state should report IPv6 unavailable")
	}
	if st.Mode != "ipv4" {
		t.Errorf("state mode = %q, want ipv4", st.Mode)
	}
	if got := e.TestDNS(6); len(got) != 0 {
		t.Errorf("IPv6 DNS test should be disabled, got %d rows", len(got))
	}
	if ips := e.resolveIPs("nikke-jp.com", 6); len(ips) != 0 {
		t.Errorf("IPv6 resolve should be empty, got %v", ips)
	}
	if _, err := e.AddV6Seed("nikke-jp.com", "2408:8710:1040:2::9"); err == nil {
		t.Errorf("AddV6Seed should fail without ipv6")
	}
}

func TestForumDomainsRegistered(t *testing.T) {
	forum := []string{
		"www.blablalink.com",
		"api.blablalink.com",
		"sg-cdn.blablalink.com",
		"sg-tools-cdn.blablalink.com",
		"sg-lipcommunity.playerinfinite.com",
		"sg-lipcommunity-cdn.levelinfinite.com",
		"sg-community.playerinfinite.com",
		"sg-gpts.playerinfinite.com",
		"common-web.intlgame.com",
		"rumt-sg.com",
		"na-report.playerinfinite.com",
	}
	seen := map[string]bool{}
	for _, d := range Domains {
		if seen[d.Domain] {
			t.Errorf("duplicate domain %q", d.Domain)
		}
		seen[d.Domain] = true
		if !IsValidDomain(d.Domain) {
			t.Errorf("invalid domain %q", d.Domain)
		}
		if containsString(ForumDNSOnlyDomains, d.Domain) {
			if len(Seeds[d.Domain]) != 0 {
				t.Errorf("DNS-only domain %q must not have unverified fixed seeds", d.Domain)
			}
		} else if len(Seeds[d.Domain]) == 0 {
			t.Errorf("domain %q has no seed", d.Domain)
		}
		for _, ip := range Seeds[d.Domain] {
			if !IPIsUsable(ip) {
				t.Errorf("seed %q for %s is not usable", ip, d.Domain)
			}
		}
	}
	for _, dt := range DefaultTargets {
		if !seen[dt.Domain] {
			t.Errorf("default target domain %q missing from Domains", dt.Domain)
		}
		if !IPIsUsable(dt.IP) {
			t.Errorf("default target IP %q for %s is not usable", dt.IP, dt.Domain)
		}
	}
	for _, host := range forum {
		if !seen[host] {
			t.Errorf("forum domain %q missing from Domains", host)
		}
		if !isNikkeHost(host) {
			t.Errorf("isNikkeHost(%q) = false", host)
		}
	}
	for _, host := range []string{"api.blablalink.com", "sg-community.playerinfinite.com", "rumt-sg.com", "na-report.playerinfinite.com"} {
		if isEdgeOneDomain(host) {
			t.Errorf("isEdgeOneDomain(%q) should be false", host)
		}
	}
	if !isEdgeOneDomain("www.blablalink.com") {
		t.Errorf("www.blablalink.com should use EdgeOne discovery")
	}
	if isNikkeHost("unrelated.example.com") {
		t.Errorf("unrelated host should not be managed")
	}
}

func TestForumHostsRecordsAndClear(t *testing.T) {
	e, _, hosts := testEngine(t)
	original := strings.Join([]string{
		"43.174.32.193 www.blablalink.com",
		"101.32.174.59 api.blablalink.com",
		"43.156.86.55 rumt-sg.com",
		"43.159.190.215 na-report.playerinfinite.com",
		"43.174.12.42 nikke-jp.com",
		"127.0.0.1 localhost",
	}, "\r\n") + "\r\n"
	if err := os.WriteFile(hosts, []byte(original), 0o644); err != nil {
		t.Fatal(err)
	}
	recs := e.HostsRecords()
	want := map[string]bool{"www.blablalink.com": true, "api.blablalink.com": true, "nikke-jp.com": true, "rumt-sg.com": true, "na-report.playerinfinite.com": true}
	if len(recs) != len(want) {
		t.Fatalf("HostsRecords = %+v", recs)
	}
	for _, r := range recs {
		if !want[r.Domain] {
			t.Errorf("unexpected record %+v", r)
		}
	}
	if raw := e.HostsRawLines(); len(raw) != 5 {
		t.Errorf("HostsRawLines = %v", raw)
	}
	if _, removed := e.clearHosts(); removed != 5 {
		t.Errorf("clearHosts removed %d, want 5", removed)
	}
	raw, _ := os.ReadFile(hosts)
	if got := strings.TrimSpace(string(raw)); got != "127.0.0.1 localhost" {
		t.Errorf("hosts after clear = %q", got)
	}
}

func TestGatewayDomainAndSiblingSeeds(t *testing.T) {
	for _, d := range []string{
		"global-match.nikke-kr.com", "jp-lobby.nikke-kr.com",
		"us-match.nikke-kr.com", "hmt-lobby.nikke-kr.com",
	} {
		if !IsGatewayDomain(d) {
			t.Errorf("%s should be a gateway domain", d)
		}
	}
	for _, d := range []string{
		"cloud.nikke-kr.com", "nikke-jp.com", "www.blablalink.com",
		"global-lobby.nikke-kr.com.evil.com", "",
	} {
		if IsGatewayDomain(d) {
			t.Errorf("%s should not be a gateway domain", d)
		}
	}
	seeds := gatewaySeeds("global-match.nikke-kr.com")
	for _, want := range []string{"43.152.43.101", "43.152.186.225", "43.174.250.69"} {
		if !containsString(seeds, want) {
			t.Errorf("sibling seeds missing %s: %v", want, seeds)
		}
	}
	if got := gatewaySeeds("cloud.nikke-kr.com"); len(got) != 0 {
		t.Errorf("non-gateway sibling seeds = %v", got)
	}
	sib := gatewaySiblingSeeds("global-match.nikke-kr.com")
	if !containsString(sib, "43.152.43.101") || containsString(sib, "43.174.250.69") {
		t.Errorf("global-match sibling extras = %v", sib)
	}
	if sibJP := gatewaySiblingSeeds("jp-match.nikke-kr.com"); containsString(sibJP, "43.152.43.101") || !containsString(sibJP, "43.152.186.225") {
		t.Errorf("jp-match sibling extras = %v", sibJP)
	}
	e, _, _ := testEngine(t)
	if got := e.gatewayV6Seeds("global-match.nikke-kr.com"); !containsString(got, "240d:c010:81:2:2c00::3c") {
		t.Errorf("gateway v6 seeds missing builtin candidate: %v", got)
	}
	if got := e.gatewayV6Seeds("cloud.nikke-kr.com"); len(got) != 0 {
		t.Errorf("non-gateway v6 sibling seeds = %v", got)
	}
}

func TestCalcProbeStatsAndScore(t *testing.T) {
	st := calcProbeStats([]int{180, 190, 200, 185, 195, 210, 188, 192, 205, 1200}, 1)
	if st.Samples != 10 || st.Fails != 1 {
		t.Fatalf("samples/fails = %+v", st)
	}
	if st.MinMS != 180 || st.MaxMS != 1200 || st.AvgMS != 295 {
		t.Errorf("min/max/avg = %+v", st)
	}
	if st.P50MS != 192 || st.P95MS != 1200 || st.JitterMS != 1008 {
		t.Errorf("p50/p95/jitter = %+v", st)
	}
	if st.Spikes != 1 {
		t.Errorf("spikes = %d, want 1", st.Spikes)
	}
	if got, want := stabilityScore(st), 1200+1008+StabilitySpikeWeight+StabilityFailWeight; got != want {
		t.Errorf("score = %d, want %d", got, want)
	}
	empty := calcProbeStats(nil, 10)
	if empty.Samples != 0 || empty.Fails != 10 || stabilityScore(empty) < 1<<20 {
		t.Errorf("empty stats = %+v score=%d", empty, stabilityScore(empty))
	}
	// 稳定样本不应产生重传尖峰
	stable := calcProbeStats([]int{370, 372, 368, 375, 371}, 0)
	if stable.Spikes != 0 || stable.JitterMS > 20 {
		t.Errorf("stable stats = %+v", stable)
	}
}

func TestRankStableRows(t *testing.T) {
	i := func(v int) *int { return &v }
	rows := []*CandidateRow{
		{IP: "b", Family: 4, MS: i(370), Stats: &ProbeStats{Samples: 10, P95MS: 390, AvgMS: 372, JitterMS: 20}},
		{IP: "c", Family: 4, MS: i(190), Stats: &ProbeStats{Samples: 10, P95MS: 220, AvgMS: 195, JitterMS: 30, Spikes: 2}},
		{IP: "a", Family: 4, MS: i(200), Stats: &ProbeStats{Samples: 10, P95MS: 230, AvgMS: 202, JitterMS: 25}},
		{IP: "d", Family: 4, MS: i(150), Stats: &ProbeStats{Samples: 10, P95MS: 180, AvgMS: 155, JitterMS: 20, Fails: 1}},
		{IP: "e", Family: 4, MS: i(120), Stats: &ProbeStats{Samples: 0, Fails: 10}},
	}
	rankStableRows(rows)
	want := []string{"a", "c", "b", "d", "e"}
	got := make([]string, len(rows))
	for idx, r := range rows {
		got[idx] = r.IP
	}
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("stable ranking = %v, want %v", got, want)
	}
	// 没有 Stats 的候选回退到最小延迟，不会 panic
	fallback := []*CandidateRow{{IP: "x", MS: i(50)}, {IP: "y", MS: i(10)}}
	rankStableRows(fallback)
	if fallback[0].IP != "y" {
		t.Errorf("fallback ranking = %s first", fallback[0].IP)
	}
}

func TestStabilityProbeLocalListener(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			_ = c.Close()
		}
	}()
	addr := ln.Addr().(*net.TCPAddr)
	st := stabilityProbe("127.0.0.1", addr.Port, 3, 1, time.Second)
	if st.Samples != 3 || st.Fails != 0 {
		t.Fatalf("local probe stats = %+v", st)
	}
	if st.MinMS < 0 || st.P95MS < st.P50MS {
		t.Errorf("local probe stats invalid: %+v", st)
	}
}

func TestParallelForCtxStopsDispatch(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	var mu sync.Mutex
	ran := 0
	start := time.Now()
	parallelForCtx(ctx, 100, 4, func(i int) {
		mu.Lock()
		ran++
		mu.Unlock()
		if i == 0 {
			cancel()
		}
		<-ctx.Done()
	})
	if elapsed := time.Since(start); elapsed > time.Second {
		t.Fatalf("parallelForCtx took %v after cancel", elapsed)
	}
	if ran > 4 {
		t.Fatalf("parallelForCtx ran %d jobs after cancel, want <= workers(4)", ran)
	}
}

// TestProbeContextCancelPromptly 验证取消检测时，挂起的 TLS 握手与下载会立即中止。
func TestProbeContextCancelPromptly(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	stop := make(chan struct{})
	defer close(stop)
	// 只接受连接、不发送任何数据，模拟握手 / 响应卡住的慢节点。
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				<-stop
				_ = c.Close()
			}(c)
		}
	}()
	addr := ln.Addr().(*net.TCPAddr)
	ip := addr.IP.String()

	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(80*time.Millisecond, cancel)

	start := time.Now()
	state, _ := strictTLSCheckContext(ctx, ip, "example.com", 5*time.Second)
	if elapsed := time.Since(start); elapsed > time.Second {
		t.Errorf("strictTLSCheckContext took %v after cancel, want <= 1s", elapsed)
	}
	if state != CertFail {
		t.Errorf("strictTLSCheckContext state = %q, want %q", state, CertFail)
	}

	ctx2, cancel2 := context.WithCancel(context.Background())
	time.AfterFunc(80*time.Millisecond, cancel2)
	start = time.Now()
	if received, _ := downloadRangeContext(ctx2, ip, "example.com", "/x", 1024, 0); received != 0 {
		t.Errorf("downloadRangeContext received %d bytes, want 0", received)
	}
	if elapsed := time.Since(start); elapsed > time.Second {
		t.Errorf("downloadRangeContext took %v after cancel, want <= 1s", elapsed)
	}
}

// TestStabilityCachedContextWaiterCancel 验证等待同一 IP 稳定性采样的并发请求在取消时立即返回。
func TestStabilityCachedContextWaiterCancel(t *testing.T) {
	e, _, _ := testEngine(t)
	ip := "203.0.113.10"
	flight := &stabFlight{done: make(chan struct{})}
	e.cache.stabFlight[ip] = flight

	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(50*time.Millisecond, cancel)
	start := time.Now()
	st := e.stabilityCachedContext(ctx, ip)
	if elapsed := time.Since(start); elapsed > 500*time.Millisecond {
		t.Fatalf("stabilityCachedContext waiter took %v after cancel", elapsed)
	}
	if st.Samples != 0 {
		t.Fatalf("cancelled waiter got stats %+v, want zero", st)
	}
	close(flight.done)
}

// TestHTTPGetBytesContextCancel 验证清单 / DoH 等 HTTP 请求在取消时立即中断。
func TestHTTPGetBytesContextCancel(t *testing.T) {
	started := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case started <- struct{}{}:
		default:
		}
		<-r.Context().Done()
	}))
	defer srv.Close()

	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		<-started
		cancel()
	}()
	begin := time.Now()
	if _, err := httpGetBytesContext(ctx, srv.URL, nil, 5*time.Second, 1024); err == nil {
		t.Fatal("httpGetBytesContext should fail after cancel")
	}
	if elapsed := time.Since(begin); elapsed > time.Second {
		t.Errorf("httpGetBytesContext took %v after cancel, want <= 1s", elapsed)
	}
}

func TestRemoveV6SeedClearsCacheAndConcurrency(t *testing.T) {
	e, paths, _ := testEngine(t)
	domain := "jp-lobby.nikke-kr.com"
	ip := "240e:353:3002:c600::99"

	if err := os.WriteFile(paths.IPv6SeedsFile, []byte(ip+" "+domain+"\n"), 0o644); err != nil {
		t.Fatalf("write seeds: %v", err)
	}
	e.reloadV6Seeds()
	if got := e.v6SeedsFor(domain); len(got) != 1 || got[0] != ip {
		t.Fatalf("expected loaded seed %q, got %v", ip, got)
	}

	if err := e.RemoveV6Seed(domain, ip); err != nil {
		t.Fatalf("RemoveV6Seed failed: %v", err)
	}
	if got := e.v6SeedsFor(domain); len(got) != 0 {
		t.Fatalf("expected removed domain seed to be cleared from cache, got %v", got)
	}
	st := e.GetState()
	for _, s := range st.V6Seeds {
		if s.Domain == domain && s.IP == ip {
			t.Fatalf("GetState still returned removed v6 seed: %+v", s)
		}
	}

	// 并发读写不应触发 race 或 panic
	var wg sync.WaitGroup
	for i := 0; i < 6; i++ {
		wg.Add(2)
		go func() {
			defer wg.Done()
			for j := 0; j < 20; j++ {
				e.reloadV6Seeds()
			}
		}()
		go func() {
			defer wg.Done()
			for j := 0; j < 20; j++ {
				_ = e.v6SeedsSnapshot()
				_ = e.gatewaySiblingV6Seeds(domain)
			}
		}()
	}
	wg.Wait()
}

func TestGatewayScanIncludesUserV6Seed(t *testing.T) {
	e, paths, _ := testEngine(t)
	domain := "jp-lobby.nikke-kr.com"
	userIP := "240e:353:3002:c600::88"
	if err := os.WriteFile(paths.IPv6SeedsFile, []byte(userIP+" "+domain+"\n"), 0o644); err != nil {
		t.Fatalf("write seeds: %v", err)
	}
	e.reloadV6Seeds()

	var mu sync.Mutex
	probed := map[string]bool{}
	e.tcpProbeFn = func(_ context.Context, ip string, _ bool) *int {
		mu.Lock()
		probed[ip] = true
		mu.Unlock()
		return nil // 预检返回不通即可，只验证用户手填 IPv6 种子进入候选预检
	}

	var item Domain
	for _, d := range Domains {
		if d.Domain == domain {
			item = d
			break
		}
	}
	if item.Domain == "" {
		t.Fatalf("domain %s not found in Domains", domain)
	}
	var dlog domainLog
	_ = e.scanDomain(context.Background(), item, prepInfo{}, ScanRequest{Mode: "ipv6", Speed: false}, "ipv6", true, &dlog, nil)

	mu.Lock()
	seen := probed[userIP]
	mu.Unlock()
	if !seen {
		t.Fatalf("expected gateway scan to probe user IPv6 seed %s, probed=%v", userIP, probed)
	}
}

func TestHTTPGetBytesRejectsNon200AndValidatesEpinelConfig(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/err":
			w.WriteHeader(http.StatusBadGateway)
			_, _ = w.Write([]byte(`{"error":"upstream failed"}`))
		case "/ok":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"ResourceBaseURL":"https://cloud.nikke-kr.com/abc"}`))
		}
	}))
	defer srv.Close()

	if _, err := httpGetBytesContext(context.Background(), srv.URL+"/err", nil, 2*time.Second, 1024); err == nil {
		t.Fatal("httpGetBytesContext should reject HTTP 502 response")
	}
	body, err := httpGetBytesContext(context.Background(), srv.URL+"/ok", nil, 2*time.Second, 1024)
	if err != nil || len(body) == 0 {
		t.Fatalf("httpGetBytesContext /ok failed: err=%v len=%d", err, len(body))
	}

	if isValidEpinelConfig(map[string]any{"error": "rate limited"}) {
		t.Fatal("isValidEpinelConfig should reject error JSON without ResourceBaseURL/StaticDataMpk")
	}
	if !isValidEpinelConfig(map[string]any{"ResourceBaseURL": "https://cloud.nikke-kr.com/x"}) {
		t.Fatal("isValidEpinelConfig should accept ResourceBaseURL")
	}
	if !isValidEpinelConfig(map[string]any{"StaticDataMpk": map[string]any{"Url": "https://cloud.nikke-kr.com/y"}}) {
		t.Fatal("isValidEpinelConfig should accept StaticDataMpk")
	}
}

func TestDNSServerFailThresholdAndSemaphore(t *testing.T) {
	e, _, _ := testEngine(t)
	srv := "8.8.8.8"

	// 连续失败 2 次不应拉黑
	e.recordDNSServerResult(srv, false)
	e.recordDNSServerResult(srv, false)
	if e.cache.dnsDead[srv] {
		t.Fatal("server should not be marked dead after 2 failures")
	}
	// 成功一次后失败计数清零
	e.recordDNSServerResult(srv, true)
	e.recordDNSServerResult(srv, false)
	e.recordDNSServerResult(srv, false)
	if e.cache.dnsDead[srv] {
		t.Fatal("server failure counter should have reset after success")
	}
	// 第 3 次连续失败才拉黑
	e.recordDNSServerResult(srv, false)
	if !e.cache.dnsDead[srv] {
		t.Fatalf("server should be marked dead after %d consecutive failures", dnsDeadFailThreshold)
	}

	// 验证信号量支持 ctx 取消
	e.dnsSem = make(chan struct{}, 1)
	e.dnsSem <- struct{}{}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if e.acquireDNSSem(ctx) {
		t.Fatal("acquireDNSSem should return false when ctx is cancelled")
	}
	<-e.dnsSem
}

func TestStabilityCachedContextLeaderCancelPermitsWaiterRetry(t *testing.T) {
	e, _, _ := testEngine(t)
	ip := "203.0.113.21"
	started := make(chan struct{}, 1)
	var calls int
	var mu sync.Mutex
	e.stabProbeFn = func(ctx context.Context, targetIP string) (ProbeStats, bool) {
		mu.Lock()
		calls++
		callNo := calls
		mu.Unlock()
		if callNo == 1 {
			started <- struct{}{}
			<-ctx.Done()
			return ProbeStats{}, false
		}
		return calcProbeStats([]int{25, 28, 30}, 0), true
	}

	leaderCtx, leaderCancel := context.WithCancel(context.Background())
	leaderDone := make(chan ProbeStats, 1)
	go func() {
		leaderDone <- e.stabilityCachedContext(leaderCtx, ip)
	}()
	<-started

	waiterDone := make(chan ProbeStats, 1)
	go func() {
		waiterDone <- e.stabilityCachedContext(context.Background(), ip)
	}()
	time.Sleep(25 * time.Millisecond)
	leaderCancel()

	if got := <-leaderDone; got.Samples != 0 {
		t.Fatalf("cancelled leader got %+v, want zero", got)
	}
	got := <-waiterDone
	if got.Samples != 3 || got.MinMS != 25 {
		t.Fatalf("live waiter after leader cancel got %+v, want 3 samples / min 25ms", got)
	}
	mu.Lock()
	defer mu.Unlock()
	if calls != 2 {
		t.Fatalf("stabProbeFn calls = %d, want 2", calls)
	}
}

func TestValidateBackupPathAndChildFailureLogging(t *testing.T) {
	e, paths, _ := testEngine(t)
	if err := os.WriteFile(paths.Hosts, []byte("127.0.0.1 localhost\r\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	outside := filepath.Join(paths.Base, "evil.bak")
	if err := os.WriteFile(outside, []byte("1.2.3.4 hijacked.example\r\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	payload, _ := json.Marshal(map[string]string{"restore": outside})
	if err := os.WriteFile(paths.RestoreFile, payload, 0o644); err != nil {
		t.Fatal(err)
	}

	prev := e.logSize()
	if !e.RunChildMode([]string{"--restore", paths.RestoreFile}) {
		t.Fatal("RunChildMode should handle --restore")
	}
	if _, err := os.Stat(paths.RestoreFile); !os.IsNotExist(err) {
		t.Fatal("RunChildMode should remove temporary restore payload")
	}
	hostsRaw, err := os.ReadFile(paths.Hosts)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(hostsRaw), "hijacked.example") {
		t.Fatal("hosts must not be overwritten by backup outside BackupDir")
	}
	appended := e.readAppendedApplyLog(prev)
	if msg, failed := applyLogHasError(appended); !failed {
		t.Fatalf("expected error in appended apply log, got %v (msg=%q)", appended, msg)
	}
}

func TestApplyHostsAbortsWhenBackupFails(t *testing.T) {
	e, paths, _ := testEngine(t)
	orig := "127.0.0.1 localhost\r\n"
	if err := os.WriteFile(paths.Hosts, []byte(orig), 0o644); err != nil {
		t.Fatal(err)
	}
	// 将 BackupDir 占位成普通文件，模拟备份目录不可创建/不可写。
	if err := os.WriteFile(paths.BackupDir, []byte("blocker"), 0o644); err != nil {
		t.Fatal(err)
	}
	msgs, ok := e.applyHostsResult([][2]string{{"nikke-jp.com", "43.132.85.192"}})
	if ok {
		t.Fatalf("applyHostsResult should fail when backup fails, msgs=%v", msgs)
	}
	if _, failed := applyLogHasError(msgs); !failed {
		t.Fatalf("expected failure marker in msgs, got %v", msgs)
	}
	got, err := os.ReadFile(paths.Hosts)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != orig {
		t.Fatalf("hosts was modified despite backup failure: %q", string(got))
	}
}

func TestWaitForLogContextCancel(t *testing.T) {
	e, _, _ := testEngine(t)
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(40*time.Millisecond, cancel)
	start := time.Now()
	got, cancelled := e.waitForLogContext(ctx, 0, 5*time.Second)
	if elapsed := time.Since(start); elapsed > 500*time.Millisecond {
		t.Fatalf("waitForLogContext took %v after cancel, want <= 500ms", elapsed)
	}
	if got || !cancelled {
		t.Fatalf("waitForLogContext = (%v, %v), want (false, true)", got, cancelled)
	}
}

func TestTruncateUTF8AndBackupLogRotation(t *testing.T) {
	if got := truncate("中文错误信息截断测试", 4); got != "中文错误" {
		t.Fatalf("truncate UTF-8 = %q, want %q", got, "中文错误")
	}

	e, paths, _ := testEngine(t)
	if err := os.MkdirAll(paths.BackupDir, 0o755); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < maxHostsBackups+5; i++ {
		name := filepath.Join(paths.BackupDir, "hosts-20261231-100000-"+string(rune('a'+i/26))+string(rune('a'+i%26))+".bak")
		if err := os.WriteFile(name, []byte("127.0.0.1 localhost\r\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	e.pruneOldBackups()
	if got := len(e.Backups()); got != maxHostsBackups {
		t.Fatalf("Backups() count after prune = %d, want %d", got, maxHostsBackups)
	}

	big := strings.Repeat("log line content for rotation check\n", 9000) // > 256 KB
	if err := os.WriteFile(paths.ApplyLog, []byte(big), 0o644); err != nil {
		t.Fatal(err)
	}
	e.trimApplyLogIfNeeded()
	trimmed, err := os.ReadFile(paths.ApplyLog)
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimRight(string(trimmed), "\n"), "\n")
	if len(lines) != keepApplyLogLines {
		t.Fatalf("trimmed apply-log lines = %d, want %d", len(lines), keepApplyLogLines)
	}
}

func TestCompareSemverAndCheckUpdateFromURL(t *testing.T) {
	if compareSemver("1.5.0", "1.4.2") <= 0 {
		t.Fatal("1.5.0 should be newer than 1.4.2")
	}
	if compareSemver("1.4.2", "1.4.2") != 0 {
		t.Fatal("1.4.2 should equal 1.4.2")
	}
	if compareSemver("1.5.0-rc1", "1.5.0") >= 0 {
		t.Fatal("prerelease should be older than final release")
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"tag_name":"v1.5.0","html_url":"https://github.com/sa-yuki/nikke-hosts-studio/releases/tag/v1.5.0","published_at":"2026-12-31T00:00:00Z","body":"优化扫描与安卓体验"}`))
	}))
	defer srv.Close()

	info, err := checkUpdateFromURL(context.Background(), srv.URL, "1.4.2")
	if err != nil {
		t.Fatalf("checkUpdateFromURL failed: %v", err)
	}
	if !info.HasUpdate || info.Latest != "1.5.0" || info.Current != "1.4.2" {
		t.Fatalf("unexpected update info: %+v", info)
	}

	same, err := checkUpdateFromURL(context.Background(), srv.URL, "1.5.0")
	if err != nil {
		t.Fatalf("checkUpdateFromURL same version failed: %v", err)
	}
	if same.HasUpdate {
		t.Fatalf("expected HasUpdate=false for same version, got %+v", same)
	}
}

var _ = errors.New
