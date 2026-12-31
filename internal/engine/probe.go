package engine

import (
	"bufio"
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"net"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// ---------- TCP 延迟 ----------

func dialTCP(ip string, port int, timeout time.Duration) (net.Conn, error) {
	return dialTCPContext(context.Background(), ip, port, timeout)
}

// dialTCPContext 与 dialTCP 相同，但建连过程可被 ctx 立即取消。
func dialTCPContext(ctx context.Context, ip string, port int, timeout time.Duration) (net.Conn, error) {
	dialer := net.Dialer{Timeout: timeout}
	return dialer.DialContext(ctx, "tcp", net.JoinHostPort(ip, strconv.Itoa(port)))
}

// quickTCP 一次短超时 TCP 预检，返回毫秒；失败返回 nil。
func (e *Engine) quickTCP(ip string) *int {
	return e.quickTCPContext(context.Background(), ip)
}

// quickTCPContext 与 quickTCP 相同；ctx 取消时立即放弃且不写入缓存，
// 避免把“取消导致的失败”当成地址不可用缓存下来。
func (e *Engine) quickTCPContext(ctx context.Context, ip string) *int {
	return e.cachedTCPProbe(ctx, ip, e.cache.quick, e.cache.quickFlight, func() *int {
		if e.tcpProbeFn != nil {
			return e.tcpProbeFn(ctx, ip, false)
		}
		t0 := time.Now()
		conn, err := dialTCPContext(ctx, ip, DefaultPort, 800*time.Millisecond)
		if err != nil {
			return nil
		}
		v := int(time.Since(t0).Milliseconds())
		_ = conn.Close()
		return &v
	})
}

func (e *Engine) cachedTCPProbe(ctx context.Context, ip string, cache map[string]quickEntry, flights map[string]*tcpFlight, probe func() *int) *int {
	for ctx.Err() == nil {
		e.cache.mu.Lock()
		if c, ok := cache[ip]; ok && time.Since(c.at) < DetectCacheTTL*time.Second {
			e.cache.mu.Unlock()
			return c.ms
		}
		if f, ok := flights[ip]; ok {
			e.cache.mu.Unlock()
			select {
			case <-ctx.Done():
				return nil
			case <-f.done:
				if ctx.Err() != nil {
					return nil
				}
				if !f.cancelled {
					return f.ms
				}
				continue // 首个请求被取消；使用当前请求的 context 重试。
			}
		}
		f := &tcpFlight{done: make(chan struct{})}
		flights[ip] = f
		e.cache.mu.Unlock()

		ms := probe()
		e.cache.mu.Lock()
		f.cancelled = ctx.Err() != nil
		if !f.cancelled {
			f.ms = ms
			cache[ip] = quickEntry{at: time.Now(), ms: ms}
		}
		delete(flights, ip)
		close(f.done)
		e.cache.mu.Unlock()
		return f.ms
	}
	return nil
}

// tcpMs 测 TCP 443 建连耗时，预热 1 次后测 4 次取最优值（毫秒）。
func tcpMs(ip string, port int, rounds, warmup int, timeout time.Duration) *int {
	return tcpMsContext(context.Background(), ip, port, rounds, warmup, timeout)
}

func tcpMsContext(ctx context.Context, ip string, port int, rounds, warmup int, timeout time.Duration) *int {
	var best *int
	for i := 0; i < warmup+rounds; i++ {
		if ctx.Err() != nil {
			break
		}
		t0 := time.Now()
		conn, err := dialTCPContext(ctx, ip, port, timeout)
		if err == nil {
			dt := int(time.Since(t0).Milliseconds())
			_ = conn.Close()
			if i >= warmup && (best == nil || dt < *best) {
				v := dt
				best = &v
			}
		}
	}
	return best
}

// tcpMsCached 完整延迟测量按 IP 缓存，多个域名共用同一批边缘时只测一次。
func (e *Engine) tcpMsCached(ip string) *int {
	return e.tcpMsCachedContext(context.Background(), ip)
}

func (e *Engine) tcpMsCachedContext(ctx context.Context, ip string) *int {
	return e.cachedTCPProbe(ctx, ip, e.cache.lat, e.cache.latFlight, func() *int {
		if e.tcpProbeFn != nil {
			return e.tcpProbeFn(ctx, ip, true)
		}
		return tcpMsContext(ctx, ip, DefaultPort, LatencyRounds, LatencyWarmup, LatencyTimeoutMS*time.Millisecond)
	})
}

// ---------- 稳定性采样（联机网关） ----------

// ProbeStats 是单个候选地址多次 TCP 建连的稳定性统计。
// JitterMS 为 P95 与 P50 之差；Spikes 是明显慢于常态的重传尖峰次数
// （超过 max(2×P50, P50+300ms)），Fails 是建连失败次数。
type ProbeStats struct {
	Samples  int `json:"samples"`
	Fails    int `json:"fails"`
	MinMS    int `json:"minMs"`
	AvgMS    int `json:"avgMs"`
	P50MS    int `json:"p50Ms"`
	P95MS    int `json:"p95Ms"`
	MaxMS    int `json:"maxMs"`
	JitterMS int `json:"jitterMs"`
	Spikes   int `json:"spikes"`
}

// calcProbeStats 从成功采样与失败次数计算稳定性统计；不修改入参切片。
func calcProbeStats(samples []int, fails int) ProbeStats {
	st := ProbeStats{Samples: len(samples), Fails: fails}
	if len(samples) == 0 {
		return st
	}
	s := append([]int{}, samples...)
	sort.Ints(s)
	n := len(s)
	st.MinMS = s[0]
	st.MaxMS = s[n-1]
	sum := 0
	for _, v := range s {
		sum += v
	}
	st.AvgMS = (sum + n/2) / n
	st.P50MS = s[(n-1)/2]
	// 最近秩法计算 P95：n=10 取最大值，n=20 取第 19 个。
	idx := (95*n+99)/100 - 1
	if idx < 0 {
		idx = 0
	}
	if idx >= n {
		idx = n - 1
	}
	st.P95MS = s[idx]
	st.JitterMS = st.P95MS - st.P50MS
	threshold := 2 * st.P50MS
	if st.P50MS+300 > threshold {
		threshold = st.P50MS + 300
	}
	for _, v := range s {
		if v > threshold {
			st.Spikes++
		}
	}
	return st
}

// stabilityScore 越低越好：以 P95 延迟为基线，叠加抖动、重传尖峰与失败惩罚。
// 全部采样失败时返回极大值，排在所有可用候选之后。
func stabilityScore(st ProbeStats) int {
	if st.Samples == 0 {
		return 1 << 30
	}
	return st.P95MS + st.JitterMS + st.Spikes*StabilitySpikeWeight + st.Fails*StabilityFailWeight
}

// stabilityProbe 预热后连续建连 rounds 次，返回稳定性统计。
func stabilityProbe(ip string, port, rounds, warmup int, timeout time.Duration) ProbeStats {
	st, _ := stabilityProbeContext(context.Background(), ip, port, rounds, warmup, timeout)
	return st
}

// stabilityProbeContext 与 stabilityProbe 相同；ctx 取消时立即中止并返回 ok=false。
func stabilityProbeContext(ctx context.Context, ip string, port, rounds, warmup int, timeout time.Duration) (ProbeStats, bool) {
	samples := make([]int, 0, rounds)
	fails := 0
	for i := 0; i < warmup+rounds; i++ {
		if ctx.Err() != nil {
			return ProbeStats{}, false
		}
		t0 := time.Now()
		conn, err := dialTCPContext(ctx, ip, port, timeout)
		if err != nil {
			if ctx.Err() != nil {
				return ProbeStats{}, false
			}
			if i >= warmup {
				fails++
			}
			continue
		}
		dt := int(time.Since(t0).Milliseconds())
		_ = conn.Close()
		if i >= warmup {
			samples = append(samples, dt)
		}
	}
	return calcProbeStats(samples, fails), true
}

// stabilityCached 按 IP 缓存稳定性采样；同一 IP 的并发请求会等待首个采样完成。
func (e *Engine) stabilityCached(ip string) ProbeStats {
	return e.stabilityCachedContext(context.Background(), ip)
}

// stabilityCachedContext 与 stabilityCached 相同；ctx 取消时等待中的请求立即返回，
// 被中止的采样不会写入缓存，且其它仍在等待的活跃请求会使用自己的 context 重试。
func (e *Engine) stabilityCachedContext(ctx context.Context, ip string) ProbeStats {
	for ctx.Err() == nil {
		e.cache.mu.Lock()
		if c, ok := e.cache.stab[ip]; ok && time.Since(c.at) < DetectCacheTTL*time.Second {
			e.cache.mu.Unlock()
			return c.stats
		}
		if f, ok := e.cache.stabFlight[ip]; ok {
			e.cache.mu.Unlock()
			select {
			case <-ctx.Done():
				return ProbeStats{}
			case <-f.done:
				if ctx.Err() != nil {
					return ProbeStats{}
				}
				if !f.cancelled {
					return f.stats
				}
				continue // 首个请求被取消；使用当前请求的 context 重试。
			}
		}
		f := &stabFlight{done: make(chan struct{})}
		e.cache.stabFlight[ip] = f
		e.cache.mu.Unlock()

		var (
			st ProbeStats
			ok bool
		)
		if e.stabProbeFn != nil {
			st, ok = e.stabProbeFn(ctx, ip)
		} else {
			st, ok = stabilityProbeContext(ctx, ip, DefaultPort, StabilityProbes, StabilityWarmup, StabilityTimeoutMS*time.Millisecond)
		}
		e.cache.mu.Lock()
		f.cancelled = !ok || ctx.Err() != nil
		if !f.cancelled {
			f.stats = st
			e.cache.stab[ip] = stabEntry{at: time.Now(), stats: st}
		}
		delete(e.cache.stabFlight, ip)
		close(f.done)
		e.cache.mu.Unlock()
		return f.stats
	}
	return ProbeStats{}
}

// ---------- TLS 证书校验 ----------

// 状态常量（内部与前端共用中文文案，便于对照旧版输出）。
const (
	CertOK       = "OK"
	CertExpired  = "过期"
	CertMismatch = "域名不符"
	CertUntrust  = "不受信"
	CertFail     = "失败"
)

// StrictTLSCheck 严格校验证书链 + 域名 + 有效期。
// 返回状态（OK/过期/域名不符/不受信/失败）与说明。
func strictTLSCheck(ip, domain string, timeout time.Duration) (string, string) {
	return strictTLSCheckContext(context.Background(), ip, domain, timeout)
}

func formatCertDates(c *x509.Certificate) string {
	if c == nil {
		return ""
	}
	return fmt.Sprintf("有效期 %s ~ %s", c.NotBefore.UTC().Format("2006-01-02 15:04"), c.NotAfter.UTC().Format("2006-01-02 15:04"))
}

func classifyTLSError(ctx context.Context, ip, domain string, err error) (string, string) {
	if err == nil {
		return CertOK, ""
	}
	if ctx.Err() != nil {
		return CertFail, "已取消"
	}
	msg := strings.ToLower(err.Error())
	var cie x509.CertificateInvalidError
	if errors.As(err, &cie) && cie.Reason == x509.Expired {
		if cie.Cert != nil {
			return CertExpired, formatCertDates(cie.Cert)
		}
		return CertExpired, certDatesContext(ctx, ip, domain)
	}
	var he x509.HostnameError
	if errors.As(err, &he) {
		return CertMismatch, ""
	}
	var uae x509.UnknownAuthorityError
	if errors.As(err, &uae) {
		return CertUntrust, ""
	}
	switch {
	case strings.Contains(msg, "expired"):
		return CertExpired, certDatesContext(ctx, ip, domain)
	case strings.Contains(msg, "x509: certificate is valid for") || strings.Contains(msg, "certificate is not valid for"):
		return CertMismatch, ""
	case strings.Contains(msg, "unknown authority") || strings.Contains(msg, "not trusted"):
		return CertUntrust, ""
	case strings.Contains(msg, "timeout") || strings.Contains(msg, "i/o timeout") || strings.Contains(msg, "deadline exceeded"):
		return CertFail, "连接超时"
	case strings.Contains(msg, "no such host"):
		return CertFail, "解析失败"
	}
	return CertFail, truncate(err.Error(), 60)
}

func certResultFromChain(chain, note string) CertResult {
	switch chain {
	case CertOK:
		return CertResult{Text: "OK", State: "ok", OK: true}
	case CertExpired:
		return CertResult{Text: "过期", State: "invalid", Note: prefixNote(note)}
	case CertMismatch:
		return CertResult{Text: "不符", State: "mismatch"}
	case CertUntrust:
		return CertResult{Text: "不受信", State: "invalid"}
	default:
		return CertResult{Text: "失败", State: "fail", Note: prefixNote(note)}
	}
}

// strictTLSCheckContext 与 strictTLSCheck 相同，但 TLS 握手可被 ctx 立即取消。
func strictTLSCheckContext(ctx context.Context, ip, domain string, timeout time.Duration) (string, string) {
	dialer := &tls.Dialer{
		NetDialer: &net.Dialer{Timeout: timeout},
		Config:    &tls.Config{ServerName: domain, MinVersion: tls.VersionTLS12},
	}
	conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(ip, "443"))
	if err == nil {
		_ = conn.Close()
		return CertOK, ""
	}
	if conn != nil {
		_ = conn.Close()
	}
	return classifyTLSError(ctx, ip, domain, err)
}

// certDates 取证书的生效 / 过期时间，用于报错说明。
func certDates(ip, domain string) string {
	return certDatesContext(context.Background(), ip, domain)
}

func certDatesContext(ctx context.Context, ip, domain string) string {
	dialer := &tls.Dialer{
		NetDialer: &net.Dialer{Timeout: 6 * time.Second},
		Config: &tls.Config{
			ServerName:         domain,
			InsecureSkipVerify: true,
		},
	}
	conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(ip, "443"))
	if err != nil {
		if conn != nil {
			_ = conn.Close()
		}
		return ""
	}
	defer conn.Close()
	tlsConn, ok := conn.(*tls.Conn)
	if !ok {
		return ""
	}
	certs := tlsConn.ConnectionState().PeerCertificates
	if len(certs) == 0 {
		return ""
	}
	c := certs[0]
	return fmt.Sprintf("有效期 %s ~ %s", c.NotBefore.UTC().Format("2006-01-02 15:04"), c.NotAfter.UTC().Format("2006-01-02 15:04"))
}

// CertResult 是带缓存和前端展示信息的证书校验结果。
type CertResult struct {
	Text  string `json:"text"`  // OK / 过期 / 不符 / 不受信 / 失败
	State string `json:"state"` // ok / invalid / mismatch / fail
	Note  string `json:"note"`
	OK    bool   `json:"ok"`
}

func (e *Engine) certCheck(ip, domain string) CertResult {
	return e.certCheckContext(context.Background(), ip, domain)
}

// certCheckContext 与 certCheck 相同；ctx 取消时立即放弃且不写入缓存。
func (e *Engine) certCheckContext(ctx context.Context, ip, domain string) CertResult {
	domain = normDomain(domain)
	key := ip + "|" + domain
	now := time.Now()
	e.cache.mu.Lock()
	if c, ok := e.cache.cert[key]; ok && now.Sub(c.at) < DetectCacheTTL*time.Second {
		e.cache.mu.Unlock()
		return c.cert
	}
	e.cache.mu.Unlock()
	if ctx.Err() != nil {
		return CertResult{Text: "失败", State: "fail", Note: "已取消"}
	}
	chain, note := strictTLSCheckContext(ctx, ip, domain, 3*time.Second)
	if ctx.Err() != nil {
		return CertResult{Text: "失败", State: "fail", Note: "已取消"}
	}
	res := certResultFromChain(chain, note)
	e.cache.mu.Lock()
	e.cache.cert[key] = certEntry{at: now, cert: res}
	e.cache.mu.Unlock()
	return res
}

func prefixNote(note string) string {
	if note == "" {
		return ""
	}
	return note
}

// ---------- HTTP Range 下载测速 ----------

// readHTTPRange 严格验证 HTTP Range 响应，返回实际完整收到的字节数与耗时。
// start 为请求起始偏移，length 为请求长度。非 206、Content-Range 不符、
// Content-Length 不符、超时或响应不完整一律返回 0。
func readHTTPRange(conn net.Conn, start, length int64, timeoutCap time.Duration) (int64, time.Duration) {
	t0 := time.Now()
	deadline := t0.Add(timeoutCap)
	_ = conn.SetDeadline(deadline)
	fail := func() (int64, time.Duration) { return 0, time.Since(t0) }
	br := bufio.NewReaderSize(conn, 64*1024)
	statusLine, err := readLineLimited(br, 8192)
	if err != nil {
		return fail()
	}
	parts := strings.Fields(statusLine)
	if len(parts) < 2 || parts[1] != "206" {
		return fail()
	}
	headers := map[string]string{}
	for {
		line, err := readLineLimited(br, 8192)
		if err != nil {
			return fail()
		}
		if line == "" {
			break
		}
		if i := strings.IndexByte(line, ':'); i > 0 {
			headers[strings.ToLower(strings.TrimSpace(line[:i]))] = strings.TrimSpace(line[i+1:])
		}
	}
	expectedRange := fmt.Sprintf("bytes %d-%d/", start, start+length-1)
	if !strings.HasPrefix(strings.ToLower(headers["content-range"]), strings.ToLower(expectedRange)) {
		return fail()
	}
	cl, err := strconv.ParseInt(headers["content-length"], 10, 64)
	if err != nil || cl != length {
		return fail()
	}
	buf := make([]byte, 32*1024)
	var got int64
	for got < length {
		want := int64(len(buf))
		if length-got < want {
			want = length - got
		}
		n, rerr := br.Read(buf[:want])
		got += int64(n)
		if rerr != nil {
			if got == length {
				break
			}
			return fail()
		}
	}
	elapsed := time.Since(t0)
	if elapsed <= 0 {
		elapsed = time.Microsecond
	}
	return got, elapsed
}

func readLineLimited(br *bufio.Reader, limit int) (string, error) {
	line, err := br.ReadString('\n')
	if err != nil {
		return "", err
	}
	if len(line) > limit {
		return "", errors.New("line too long")
	}
	line = strings.TrimSuffix(line, "\n")
	line = strings.TrimSuffix(line, "\r")
	return line, nil
}

// downloadRange 返回实际完整下载字节数和耗时；不完整响应一律失败。
func downloadRange(ip, domain, path string, maxBytes int64, start int64) (int64, time.Duration) {
	return downloadRangeContext(context.Background(), ip, domain, path, maxBytes, start)
}

// downloadRangeContext 与 downloadRange 相同；ctx 取消时立即关闭连接中止下载。
func downloadRangeContext(ctx context.Context, ip, domain, path string, maxBytes int64, start int64) (int64, time.Duration) {
	if ctx.Err() != nil {
		return 0, 0
	}
	dialer := &net.Dialer{Timeout: 6 * time.Second}
	raw, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(ip, "443"))
	if err != nil {
		return 0, 0
	}
	conn := tls.Client(raw, &tls.Config{ServerName: domain, MinVersion: tls.VersionTLS12})
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	defer stop()
	defer conn.Close()
	if err := conn.SetDeadline(time.Now().Add(6 * time.Second)); err != nil {
		return 0, 0
	}
	if err := conn.Handshake(); err != nil {
		return 0, 0
	}
	if ctx.Err() != nil {
		return 0, 0
	}
	req := fmt.Sprintf("GET %s HTTP/1.1\r\nHost: %s\r\nRange: bytes=%d-%d\r\n"+
		"User-Agent: Mozilla/5.0\r\nAccept: */*\r\nConnection: close\r\n\r\n",
		path, domain, start, start+maxBytes-1)
	if _, err := conn.Write([]byte(req)); err != nil {
		return 0, 0
	}
	received, elapsed := readHTTPRange(conn, start, maxBytes, SpeedTimeCap*time.Second)
	if ctx.Err() != nil {
		return 0, 0
	}
	return received, elapsed
}

// downloadOnce 完整 Range 下载的 KB/s；失败返回 nil。
func downloadOnce(ip, domain, path string, maxBytes int64) *int {
	return downloadOnceContext(context.Background(), ip, domain, path, maxBytes)
}

func downloadOnceContext(ctx context.Context, ip, domain, path string, maxBytes int64) *int {
	received, elapsed := downloadRangeContext(ctx, ip, domain, path, maxBytes, 0)
	if ctx.Err() != nil || received != maxBytes || elapsed <= 0 {
		return nil
	}
	v := int(float64(received) / elapsed.Seconds() / 1024)
	if v <= 0 {
		v = 1
	}
	return &v
}

// downloadKbps 采样取最好值（SpeedSamples 次），返回 (最好KB/s, 全部采样)。
func downloadKbps(ip, domain, path string) (*int, []int) {
	return downloadKbpsContext(context.Background(), ip, domain, path)
}

func downloadKbpsContext(ctx context.Context, ip, domain, path string) (*int, []int) {
	if path == "" {
		return nil, []int{}
	}
	samples := []int{}
	var best *int
	for i := 0; i < SpeedSamples; i++ {
		if ctx.Err() != nil {
			break
		}
		if v := downloadOnceContext(ctx, ip, domain, path, SpeedBytes); v != nil {
			samples = append(samples, *v)
			if best == nil || *v > *best {
				b := *v
				best = &b
			}
		}
		if i+1 < SpeedSamples {
			timer := time.NewTimer(250 * time.Millisecond)
			select {
			case <-timer.C:
			case <-ctx.Done():
				timer.Stop()
				return best, samples
			}
		}
	}
	return best, samples
}

var multiContentRangeRe = regexp.MustCompile(`^bytes ([0-9]+)-([0-9]+)/([0-9]+)$`)

// downloadMulti 多连接并发时间窗口测速，排除 TCP/TLS 握手耗时，返回聚合 KB/s 与实际成功传输的线程数。
func downloadMulti(ip, domain, path string, threads int, bytesEach int64) (*int, int) {
	return downloadMultiContext(context.Background(), ip, domain, path, threads, bytesEach)
}

func downloadMultiContext(ctx context.Context, ip, domain, path string, threads int, _ int64) (*int, int) {
	if path == "" || threads <= 0 || ctx.Err() != nil {
		return nil, 0
	}
	tlsCfg := &tls.Config{ServerName: domain, MinVersion: tls.VersionTLS12}
	return downloadMultiAddrContext(
		ctx,
		net.JoinHostPort(ip, "443"),
		domain,
		path,
		threads,
		SpeedMultiWindowMS*time.Millisecond,
		SpeedMultiMaxBytes,
		SpeedMultiMinBytes,
		SpeedBytes,
		tlsCfg,
	)
}

// downloadMultiAddrContext 使用多条并发 Keep-Alive 连接在固定纯传输时间窗口内流式测速：
//   - 每条线程先完成 TCP + TLS 握手与首个 206 响应头校验，不把握手耗时计入吞吐；
//   - 首个线程拿到 206 响应头时启动 window 计时，所有线程并行持续读取并在到达 EOF 时复用同一连接继续拉取；
//   - 窗口结束或累计接收达到 maxTotalBytes 时立即中止，按纯传输耗时计算聚合 KB/s。
func downloadMultiAddrContext(
	ctx context.Context,
	addr, domain, path string,
	threads int,
	window time.Duration,
	maxTotalBytes, minValidBytes, minFileBytes int64,
	tlsCfg *tls.Config,
) (*int, int) {
	if path == "" || threads <= 0 || window <= 0 || ctx.Err() != nil {
		return nil, 0
	}
	windowCtx, windowCancel := context.WithCancel(ctx)
	defer windowCancel()

	var (
		startOnce   sync.Once
		startMu     sync.Mutex
		startedAt   time.Time
		windowTimer *time.Timer
		totalBytes  atomic.Int64
		okThreads   atomic.Int32
	)
	startWindow := func() {
		startOnce.Do(func() {
			startMu.Lock()
			startedAt = time.Now()
			windowTimer = time.AfterFunc(window, windowCancel)
			startMu.Unlock()
		})
	}
	defer func() {
		startMu.Lock()
		t := windowTimer
		startMu.Unlock()
		if t != nil {
			t.Stop()
		}
	}()

	step := minFileBytes / int64(threads)
	if step < 0 {
		step = 0
	}

	var wg sync.WaitGroup
	for i := 0; i < threads; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			if windowCtx.Err() != nil {
				return
			}
			dialer := &net.Dialer{Timeout: 5 * time.Second}
			raw, err := dialer.DialContext(windowCtx, "tcp", addr)
			if err != nil {
				return
			}
			conn := tls.Client(raw, tlsCfg.Clone())
			stop := context.AfterFunc(windowCtx, func() { _ = conn.Close() })
			defer func() {
				stop()
				_ = conn.Close()
			}()
			_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
			if err := conn.Handshake(); err != nil {
				return
			}
			if windowCtx.Err() != nil {
				return
			}
			br := bufio.NewReaderSize(conn, 64*1024)
			buf := make([]byte, 32*1024)
			counted := false
			reqStart := int64(idx) * step

			for windowCtx.Err() == nil {
				_ = conn.SetDeadline(time.Now().Add(window + 4*time.Second))
				req := fmt.Sprintf("GET %s HTTP/1.1\r\nHost: %s\r\nRange: bytes=%d-\r\n"+
					"User-Agent: Mozilla/5.0\r\nAccept: */*\r\nConnection: keep-alive\r\n\r\n",
					path, domain, reqStart)
				if _, err := conn.Write([]byte(req)); err != nil {
					return
				}
				statusLine, err := readLineLimited(br, 8192)
				if err != nil {
					return
				}
				parts := strings.Fields(statusLine)
				if len(parts) < 2 || parts[1] != "206" {
					return
				}
				headers := map[string]string{}
				for {
					line, err := readLineLimited(br, 8192)
					if err != nil {
						return
					}
					if line == "" {
						break
					}
					if j := strings.IndexByte(line, ':'); j > 0 {
						headers[strings.ToLower(strings.TrimSpace(line[:j]))] = strings.TrimSpace(line[j+1:])
					}
				}
				m := multiContentRangeRe.FindStringSubmatch(strings.ToLower(headers["content-range"]))
				if m == nil {
					return
				}
				gotStart, e1 := strconv.ParseInt(m[1], 10, 64)
				gotEnd, e2 := strconv.ParseInt(m[2], 10, 64)
				gotTotal, e3 := strconv.ParseInt(m[3], 10, 64)
				cl, e4 := strconv.ParseInt(headers["content-length"], 10, 64)
				if e1 != nil || e2 != nil || e3 != nil || e4 != nil ||
					gotStart != reqStart || gotEnd < gotStart || gotTotal < minFileBytes || cl != gotEnd-gotStart+1 {
					return
				}

				// 首个有效 206 响应头到达后才开始计纯传输窗口（排除 TCP/TLS 握手耗时）。
				startWindow()

				var got int64
				for got < cl {
					want := int64(len(buf))
					if cl-got < want {
						want = cl - got
					}
					n, rerr := br.Read(buf[:want])
					if n > 0 {
						got += int64(n)
						if !counted {
							counted = true
							okThreads.Add(1)
						}
						if maxTotalBytes > 0 && totalBytes.Add(int64(n)) >= maxTotalBytes {
							windowCancel()
							return
						}
					}
					if rerr != nil {
						return
					}
				}
				if strings.EqualFold(headers["connection"], "close") {
					return
				}
				// 在较快宽带上若提前下完整个文件，复用已预热的同一连接从头续拉直到时间窗口结束。
				reqStart = 0
			}
		}(i)
	}
	wg.Wait()
	if ctx.Err() != nil {
		return nil, 0
	}
	received := totalBytes.Load()
	ok := int(okThreads.Load())
	startMu.Lock()
	t0 := startedAt
	startMu.Unlock()
	if ok == 0 || t0.IsZero() || received < minValidBytes {
		return nil, 0
	}
	elapsed := time.Since(t0).Seconds()
	if elapsed < 0.05 {
		elapsed = 0.05
	}
	v := int(float64(received) / elapsed / 1024)
	if v <= 0 {
		v = 1
	}
	return &v, ok
}

// pathWorksIPs 验证资源路径支持 Range，且返回精确的 1KB 分段。
// preferred 非空时先按给定顺序尝试（最快的地址在前），都失败后再回退到解析出的其它地址。
func (e *Engine) pathWorksIPs(path, host string, preferred []string) bool {
	return e.pathWorksIPsContext(context.Background(), path, host, preferred)
}

func (e *Engine) pathWorksIPsContext(ctx context.Context, path, host string, preferred []string) bool {
	if host == "" {
		host = "cloud.nikke-kr.com"
	}
	try := func(ips []string) bool {
		for _, ip := range ips {
			if ctx.Err() != nil {
				return false
			}
			dialer := &net.Dialer{Timeout: 6 * time.Second}
			raw, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(ip, "443"))
			if err != nil {
				continue
			}
			conn := tls.Client(raw, &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12})
			stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
			_ = conn.SetDeadline(time.Now().Add(6 * time.Second))
			if err := conn.Handshake(); err != nil {
				stop()
				_ = conn.Close()
				continue
			}
			req := fmt.Sprintf("GET %s HTTP/1.1\r\nHost: %s\r\nRange: bytes=0-1023\r\n"+
				"User-Agent: Mozilla/5.0\r\nAccept: */*\r\nConnection: close\r\n\r\n", path, host)
			_, werr := conn.Write([]byte(req))
			var received int64
			if werr == nil {
				received, _ = readHTTPRange(conn, 0, 1024, 6*time.Second)
			}
			stop()
			_ = conn.Close()
			if ctx.Err() != nil {
				return false
			}
			if received == 1024 {
				return true
			}
		}
		return false
	}
	if try(preferred) {
		return true
	}
	if ctx.Err() != nil {
		return false
	}
	extra := []string{}
	for _, ip := range preferIPv4(e.resolveIPsContext(ctx, host, 0)) {
		if !containsString(preferred, ip) {
			extra = append(extra, ip)
		}
	}
	if ctx.Err() != nil {
		return false
	}
	return try(extra)
}

// pathWorks 验证资源路径支持 Range，且返回精确的 1KB 分段。
func (e *Engine) pathWorks(path, host string) bool {
	return e.pathWorksIPs(path, host, nil)
}

// downloadHostIPs 在 host 的地址里找一个能下载的；preferred 非空时先按给定顺序尝试
// （最快的地址在前），都失败后再回退到解析出的其它地址。
func (e *Engine) downloadHostIPs(host, path string, preferred []string) (string, *int) {
	return e.downloadHostIPsContext(context.Background(), host, path, preferred)
}

func (e *Engine) downloadHostIPsContext(ctx context.Context, host, path string, preferred []string) (string, *int) {
	try := func(ips []string) (string, *int) {
		for _, ip := range ips {
			if ctx.Err() != nil {
				return "", nil
			}
			if kbps := downloadOnceContext(ctx, ip, host, path, SpeedBytes); kbps != nil {
				return ip, kbps
			}
		}
		return "", nil
	}
	if ip, kbps := try(preferred); kbps != nil {
		return ip, kbps
	}
	if ctx.Err() != nil {
		return "", nil
	}
	extra := []string{}
	for _, ip := range preferIPv4(e.resolveIPsContext(ctx, host, 0)) {
		if !containsString(preferred, ip) {
			extra = append(extra, ip)
		}
	}
	if ctx.Err() != nil {
		return "", nil
	}
	return try(extra)
}

// downloadHost 在 host 解析出的所有地址里找一个能下载的（IPv4 优先）。
func (e *Engine) downloadHost(host, path string) (string, *int) {
	return e.downloadHostIPs(host, path, nil)
}
