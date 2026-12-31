package engine

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const defaultReleaseAPIURL = "https://api.github.com/repos/sa-yuki/nikke-hosts-studio/releases/latest"

// UpdateInfo 描述一次手动检查更新的结果（仅由用户点击触发，不自动后台联网）。
type UpdateInfo struct {
	Current     string `json:"current"`
	Latest      string `json:"latest"`
	HasUpdate   bool   `json:"hasUpdate"`
	ReleaseURL  string `json:"releaseUrl"`
	PublishedAt string `json:"publishedAt"`
	Notes       string `json:"notes"`
	Message     string `json:"message"`
}

// CheckUpdate 查询 GitHub Releases 最新正式版本并与当前版本比较。
func (e *Engine) CheckUpdate() (*UpdateInfo, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	return checkUpdateFromURL(ctx, defaultReleaseAPIURL, Version)
}

func checkUpdateFromURL(ctx context.Context, endpoint, currentVersion string) (*UpdateInfo, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "NIKKE-Hosts-Studio/"+currentVersion)

	client := &http.Client{Timeout: 8 * time.Second}
	defer client.CloseIdleConnections()
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("检查更新失败（无法连接 GitHub）: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("检查更新失败（HTTP %d）", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 256*1024))
	if err != nil {
		return nil, fmt.Errorf("读取版本信息失败: %w", err)
	}

	var rel struct {
		TagName     string `json:"tag_name"`
		HTMLURL     string `json:"html_url"`
		PublishedAt string `json:"published_at"`
		Body        string `json:"body"`
	}
	if err := json.Unmarshal(body, &rel); err != nil {
		return nil, fmt.Errorf("解析版本信息失败: %w", err)
	}
	latest := strings.TrimPrefix(strings.TrimSpace(rel.TagName), "v")
	if latest == "" {
		return nil, errors.New("未读取到有效版本号")
	}
	cur := strings.TrimPrefix(strings.TrimSpace(currentVersion), "v")
	hasUpdate := compareSemver(latest, cur) > 0
	releaseURL := strings.TrimSpace(rel.HTMLURL)
	if releaseURL == "" {
		releaseURL = "https://github.com/sa-yuki/nikke-hosts-studio/releases"
	}
	notes := strings.TrimSpace(rel.Body)
	if len([]rune(notes)) > 320 {
		notes = truncate(notes, 320) + "…"
	}
	msg := fmt.Sprintf("当前已是最新版本 v%s", cur)
	if hasUpdate {
		msg = fmt.Sprintf("发现新版本 v%s（当前 v%s）", latest, cur)
	}
	return &UpdateInfo{
		Current:     cur,
		Latest:      latest,
		HasUpdate:   hasUpdate,
		ReleaseURL:  releaseURL,
		PublishedAt: strings.TrimSpace(rel.PublishedAt),
		Notes:       notes,
		Message:     msg,
	}, nil
}

// compareSemver 比较两个语义化版本号（如 1.4.2 vs 1.5.0；预发布后缀低于同号正式版）。
// 返回 >0 表示 a > b，0 表示相等，<0 表示 a < b。
func compareSemver(a, b string) int {
	pa, preA := splitSemver(a)
	pb, preB := splitSemver(b)
	n := len(pa)
	if len(pb) > n {
		n = len(pb)
	}
	for i := 0; i < n; i++ {
		va, vb := 0, 0
		if i < len(pa) {
			va = pa[i]
		}
		if i < len(pb) {
			vb = pb[i]
		}
		if va != vb {
			if va > vb {
				return 1
			}
			return -1
		}
	}
	switch {
	case preA == "" && preB == "":
		return 0
	case preA == "" && preB != "":
		return 1
	case preA != "" && preB == "":
		return -1
	default:
		return strings.Compare(preA, preB)
	}
}

func splitSemver(v string) ([]int, string) {
	v = strings.TrimPrefix(strings.TrimSpace(v), "v")
	if idx := strings.IndexByte(v, '+'); idx >= 0 {
		v = v[:idx]
	}
	pre := ""
	if idx := strings.IndexByte(v, '-'); idx >= 0 {
		pre = v[idx+1:]
		v = v[:idx]
	}
	parts := strings.Split(v, ".")
	nums := make([]int, len(parts))
	for i, p := range parts {
		n, err := strconv.Atoi(strings.TrimSpace(p))
		if err == nil && n >= 0 {
			nums[i] = n
		}
	}
	return nums, pre
}
