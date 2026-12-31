package engine

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"time"
)

type quickEntry struct {
	at time.Time
	ms *int
}

// tcpFlight 合并同一 IP 的并发 TCP 检测；取消的首个请求不影响其余请求重试。
type tcpFlight struct {
	done      chan struct{}
	ms        *int
	cancelled bool
}

type certEntry struct {
	at   time.Time
	cert CertResult
}

type discEntry struct {
	at  time.Time
	ips []string
}

type stabEntry struct {
	at    time.Time
	stats ProbeStats
}

// stabFlight 让同一 IP 的稳定性采样只执行一次，其余并发请求等待并复用结果；
// 首个请求被取消时不影响其余活跃请求重试。
type stabFlight struct {
	done      chan struct{}
	stats     ProbeStats
	cancelled bool
}

type engineCache struct {
	mu sync.Mutex
	// DNS
	dnsAll   map[string][]string
	doh      map[string][]string
	sys      map[string][]string
	dnsDead  map[string]bool
	dnsFails map[string]int
	dohDead  map[string]bool
	egress   *bool
	egressAt time.Time
	// 本地检测缓存
	quick       map[string]quickEntry
	lat         map[string]quickEntry
	quickFlight map[string]*tcpFlight
	latFlight   map[string]*tcpFlight
	cert        map[string]certEntry
	stab        map[string]stabEntry
	stabFlight  map[string]*stabFlight
	// 动态发现缓存
	cfV6   map[string]discEntry
	cfV4   map[string]discEntry
	eoV6   map[string]discEntry
	eoPool *discEntry
}

// Engine 是完整的检测引擎。所有状态都在 Engine 实例内，便于测试与嵌入。
type Engine struct {
	paths Paths

	mu     sync.Mutex
	busy   bool
	cancel context.CancelFunc
	emit   func(event string, data any)

	cache     *engineCache
	dnsSem    chan struct{}
	v6SeedsMu sync.RWMutex
	v6Seeds   map[string][]string

	// 测试钩子：为空时走真实系统调用。
	flushFn     func()
	lookupFn    func(domain string) ([]string, error)
	ipv6Fn      func() bool
	tcpProbeFn  func(context.Context, string, bool) *int
	stabProbeFn func(context.Context, string) (ProbeStats, bool)
	httpProbeFn func(context.Context, string, string) HTTPProbeResult
}

// New 以给定路径集合创建引擎；emit 可为 nil（单元测试）。
func New(paths Paths, emit func(event string, data any)) *Engine {
	if emit == nil {
		emit = func(string, any) {}
	}
	e := &Engine{
		paths:   paths,
		emit:    emit,
		dnsSem:  make(chan struct{}, dnsMaxConcurrentQueries),
		v6Seeds: map[string][]string{},
		cache: &engineCache{
			dnsAll: map[string][]string{}, doh: map[string][]string{}, sys: map[string][]string{},
			dnsDead: map[string]bool{}, dnsFails: map[string]int{}, dohDead: map[string]bool{},
			quick: map[string]quickEntry{}, lat: map[string]quickEntry{}, cert: map[string]certEntry{},
			quickFlight: map[string]*tcpFlight{}, latFlight: map[string]*tcpFlight{},
			stab: map[string]stabEntry{}, stabFlight: map[string]*stabFlight{},
			cfV6: map[string]discEntry{}, cfV4: map[string]discEntry{}, eoV6: map[string]discEntry{},
		},
	}
	e.reloadV6Seeds()
	return e
}

// Paths 返回引擎使用的路径集合（只读副本）。
func (e *Engine) Paths() Paths { return e.paths }

func (e *Engine) logf(format string, args ...any) {
	e.emit("engine:log", fmt.Sprintf(format, args...))
}

func (e *Engine) emitProgress(phase, domain string, index, total, percent int, message string) {
	e.emit("engine:progress", map[string]any{
		"phase": phase, "domain": domain, "index": index, "total": total,
		"percent": percent, "message": message,
	})
}

// Busy 报告是否有任务在运行。
func (e *Engine) Busy() bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.busy
}

// Cancel 取消当前任务（检测或提权等待）。
func (e *Engine) Cancel() {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.cancel != nil {
		e.cancel()
	}
}

// begin 占用引擎；已有任务时返回错误。
func (e *Engine) begin() (context.Context, func(), error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.busy {
		return nil, nil, errors.New("已有任务在运行")
	}
	ctx, cancel := context.WithCancel(context.Background())
	e.busy = true
	e.cancel = cancel
	done := func() {
		cancel()
		e.mu.Lock()
		e.busy, e.cancel = false, nil
		e.mu.Unlock()
	}
	return ctx, done, nil
}

// ---------- IP 写入模式配置 ----------

// LoadIPMode 读取写入模式：config.json < 环境变量 NIKKE_TOOL_IP_MODE。
// 没有可用 IPv6 出口时，需要 IPv6 的模式自动降级为仅 IPv4。
func (e *Engine) LoadIPMode() string {
	mode := "auto"
	if raw, err := os.ReadFile(e.paths.ConfigFile); err == nil {
		var cfg map[string]any
		if json.Unmarshal([]byte(strings.TrimPrefix(string(raw), "\uFEFF")), &cfg) == nil {
			if v, ok := cfg["ip_mode"].(string); ok && validIPMode(v) {
				mode = v
			}
		}
	}
	if env := strings.ToLower(strings.TrimSpace(os.Getenv("NIKKE_TOOL_IP_MODE"))); validIPMode(env) {
		mode = env
	}
	return e.effectiveIPMode(mode)
}

// normalizeIPMode 在没有 IPv6 出口时把仅 IPv6 / 双栈模式降级为仅 IPv4。
func normalizeIPMode(mode string, ipv6OK bool) string {
	if !ipv6OK && (mode == "ipv6" || mode == "both") {
		return "ipv4"
	}
	return mode
}

func (e *Engine) effectiveIPMode(mode string) string {
	return normalizeIPMode(mode, e.ipv6EgressOK())
}

func validIPMode(mode string) bool {
	for _, m := range IPModes {
		if m == mode {
			return true
		}
	}
	return false
}

// saveIPMode 保存写入模式到 config.json。
func (e *Engine) saveIPMode(mode string) bool {
	if !validIPMode(mode) {
		return false
	}
	cfg := map[string]any{}
	if raw, err := os.ReadFile(e.paths.ConfigFile); err == nil {
		var old map[string]any
		if json.Unmarshal([]byte(strings.TrimPrefix(string(raw), "\uFEFF")), &old) == nil && old != nil {
			cfg = old
		}
	}
	cfg["ip_mode"] = mode
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return false
	}
	data = append(data, '\n')
	return writeFileAtomic(e.paths.ConfigFile, data) == nil
}

// SaveIPMode 保存写入模式（供界面切换模式时调用）。
func (e *Engine) SaveIPMode(mode string) error {
	if !validIPMode(mode) {
		return errors.New("未知的 IP 模式")
	}
	if !e.ipv6EgressOK() && (mode == "ipv6" || mode == "both") {
		return errors.New("本机没有可用的 IPv6 出口，IPv6 相关功能已自动禁用")
	}
	if !e.saveIPMode(mode) {
		return errors.New("无法保存 IP 模式，请检查目录权限")
	}
	return nil
}
