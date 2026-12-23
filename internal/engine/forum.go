package engine

import (
	"context"
	"crypto/tls"
	"fmt"
	"net/http"
	"sort"
	"strings"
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
