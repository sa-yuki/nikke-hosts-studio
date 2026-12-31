package engine

import (
	"context"
	"crypto/tls"
	"fmt"
	"net/http"
	"net/http/httptrace"
	"sort"
	"strings"
	"sync"
	"time"
)

// HTTPProbeResult 记录指定路径的 HTTP 响应，不代表所有登录接口都可用。
type HTTPProbeResult struct {
	Method string `json:"method"`
	Path   string `json:"path"`
	Status int    `json:"status"`
	MS     *int   `json:"ms"`
	OK     bool   `json:"ok"`
	Note   string `json:"note"`
}

type forumProbeSpec struct {
	method         string
	path           string
	publicResource bool
	allowForbidden bool
}

// 部分源站根路径禁止列目录；只对已实测此行为的服务接受 403，不能据此断言业务接口成功。
func forumProbeFor(domain string) forumProbeSpec {
	spec := forumProbeSpec{method: http.MethodGet, path: "/"}
	switch normDomain(domain) {
	case "www.blablalink.com":
		spec.publicResource = true
	case "sg-cdn.blablalink.com":
		spec.path = "/socialmedia/avatar_2024110802.png"
		spec.publicResource = true
	case "sg-lipcommunity-cdn.levelinfinite.com":
		// 根目录禁止列目录；使用账号首页实际请求的公开图片验证资源可达性。
		spec.path = "/cms/nrft/feeds/pic/_7d8c345ca71d38fd623dbe5d032573e62454f4a5-500x500-ori_s_80_50_ori_q_80.webp"
		spec.publicResource = true
	case "sg-tools-cdn.blablalink.com":
		// 论坛实际加载的公开配置，根目录同样禁止列目录。
		spec.path = "/xx-97/b32816a11f83865b09bcf95e67ca83ae.json"
		spec.publicResource = true
	case "rumt-sg.com":
		spec.method, spec.path = http.MethodOptions, "/speed"
	case "privacyportal-apac.onetrust.com":
		// 只做页面实际回执接口的无数据跨域预检，不提交 Cookie 同意记录。
		spec.method, spec.path = http.MethodOptions, "/request/v1/consentreceipts"
	case "www.youtube.com":
		spec.path, spec.publicResource = "/iframe_api", true
	case "sg-lipcommunity.playerinfinite.com", "sg-gpts.playerinfinite.com", "sg-community.playerinfinite.com":
		spec.allowForbidden = true
	}
	return spec
}

func forumHTTPStatusOK(spec forumProbeSpec, status int) bool {
	if status >= 200 && status < 400 {
		return true
	}
	if spec.publicResource || spec.method == http.MethodOptions {
		return false
	}
	return status == http.StatusUnauthorized || status == http.StatusNotFound || status == http.StatusMethodNotAllowed || (spec.allowForbidden && status == http.StatusForbidden)
}

// forumHTTPProbeContext 固定目标 IP，以正确 Host/SNI 严格验证 TLS；不走 HTTP 代理、不跟随跳转。
func forumHTTPProbeContext(ctx context.Context, ip, domain string) HTTPProbeResult {
	domain = normDomain(domain)
	client := cloudHTTPClient(domain, ip, 3*time.Second)
	defer client.CloseIdleConnections()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	tr := client.Transport.(*http.Transport)
	tr.TLSClientConfig = &tls.Config{MinVersion: tls.VersionTLS12}
	tr.MaxResponseHeaderBytes = 64 * 1024
	return probeForumHTTPWithClient(ctx, client, "https://"+domain, forumProbeFor(domain))
}

// forumCertAndHTTPProbeContext 在单次严格 TLS 连接内同时完成证书校验与论坛 HTTP 探测，
// 避免论坛域名对每个存活候选建立两次重复 TLS 握手，同时保持证书状态与 HTTP 结果清晰分离。
func (e *Engine) forumCertAndHTTPProbeContext(ctx context.Context, ip, domain string) (CertResult, *HTTPProbeResult) {
	domain = normDomain(domain)
	key := ip + "|" + domain
	now := time.Now()
	e.cache.mu.Lock()
	if c, ok := e.cache.cert[key]; ok && now.Sub(c.at) < DetectCacheTTL*time.Second && !c.cert.OK {
		e.cache.mu.Unlock()
		return c.cert, nil
	}
	e.cache.mu.Unlock()
	if ctx.Err() != nil {
		return CertResult{Text: "失败", State: "fail", Note: "已取消"}, nil
	}

	client := cloudHTTPClient(domain, ip, 3*time.Second)
	defer client.CloseIdleConnections()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	tr := client.Transport.(*http.Transport)
	tr.TLSClientConfig = &tls.Config{ServerName: domain, MinVersion: tls.VersionTLS12}
	tr.MaxResponseHeaderBytes = 64 * 1024

	var (
		mu       sync.Mutex
		tlsDone  bool
		tlsErr   error
		tlsValid bool
	)
	trace := &httptrace.ClientTrace{
		TLSHandshakeDone: func(_ tls.ConnectionState, err error) {
			mu.Lock()
			tlsDone = true
			tlsErr = err
			tlsValid = err == nil
			mu.Unlock()
		},
	}
	traceCtx := httptrace.WithClientTrace(ctx, trace)
	httpRes := probeForumHTTPWithClient(traceCtx, client, "https://"+domain, forumProbeFor(domain))
	if ctx.Err() != nil {
		return CertResult{Text: "失败", State: "fail", Note: "已取消"}, nil
	}

	mu.Lock()
	done, tErr, valid := tlsDone, tlsErr, tlsValid
	mu.Unlock()

	var cert CertResult
	var outHTTP *HTTPProbeResult
	switch {
	case valid:
		cert = CertResult{Text: "OK", State: "ok", OK: true}
		outHTTP = &httpRes
	case done && tErr != nil:
		chain, note := classifyTLSError(ctx, ip, domain, tErr)
		cert = certResultFromChain(chain, note)
	default:
		// 未完成 TLS 握手（例如建连超时/被重置），归类到证书/建连失败并跳过 HTTP 结果。
		chain, note := classifyTLSError(ctx, ip, domain, fmt.Errorf("%s", httpRes.Note))
		cert = certResultFromChain(chain, note)
	}

	if ctx.Err() == nil {
		e.cache.mu.Lock()
		e.cache.cert[key] = certEntry{at: time.Now(), cert: cert}
		e.cache.mu.Unlock()
	}
	return cert, outHTTP
}

func probeForumHTTPWithClient(ctx context.Context, client *http.Client, origin string, spec forumProbeSpec) HTTPProbeResult {
	result := HTTPProbeResult{Method: spec.method, Path: spec.path}
	req, err := http.NewRequestWithContext(ctx, spec.method, origin+spec.path, nil)
	if err != nil {
		result.Note = err.Error()
		return result
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 NIKKE-Hosts-Studio/"+Version)
	if spec.method == http.MethodOptions {
		req.Header.Set("Origin", "https://www.blablalink.com")
		req.Header.Set("Access-Control-Request-Method", http.MethodPost)
		req.Header.Set("Access-Control-Request-Headers", "content-type")
	}
	start := time.Now()
	resp, err := client.Do(req)
	if err != nil {
		result.Note = err.Error()
		return result
	}
	defer resp.Body.Close() // 不下载整个页面/图片；耗时统计到响应头。
	ms := int(time.Since(start).Milliseconds())
	result.MS, result.Status = &ms, resp.StatusCode
	result.OK = forumHTTPStatusOK(spec, resp.StatusCode)
	if resp.StatusCode >= 300 && resp.StatusCode < 400 {
		location, err := resp.Location()
		if err != nil || !strings.EqualFold(location.Host, req.URL.Host) {
			result.OK = false
			result.Note = "跳转到其它服务或无有效跳转地址"
		}
	}
	if result.OK && spec.method == http.MethodOptions {
		allowedOrigin := resp.Header.Get("Access-Control-Allow-Origin")
		if allowedOrigin != "*" && allowedOrigin != "https://www.blablalink.com" {
			result.OK = false
			result.Note = "上报接口未允许论坛来源的跨域预检"
		}
	}
	if result.OK && (resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusMethodNotAllowed) {
		result.Note = "仅确认 HTTP 服务响应；根路径限制不代表业务接口失败"
	}
	if !result.OK && result.Note == "" {
		result.Note = fmt.Sprintf("HTTP %d，探测路径不可用", resp.StatusCode)
	}
	return result
}

func rankForumRows(rows []*CandidateRow) {
	// 只有通过 HTTP 探测的候选才能进入排序；同等响应耗时再比较 TCP。
	sort.SliceStable(rows, func(i, j int) bool {
		a, b := rows[i].HTTP, rows[j].HTTP
		if a != nil && a.MS != nil && b != nil && b.MS != nil && *a.MS != *b.MS {
			return *a.MS < *b.MS
		}
		return msOf(rows[i]) < msOf(rows[j])
	})
}
