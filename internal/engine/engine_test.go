package engine

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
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

var _ = errors.New
