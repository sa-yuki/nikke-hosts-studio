//go:build windows

package desktop

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"net"
	"os"
	"sync"
	"time"

	"github.com/sa-yuki/nikke-hosts-studio/internal/engine"
)

type fileSnapCache struct {
	mu    sync.Mutex
	valid bool
	mod   time.Time
	size  int64
	snap  Snapshot
	ips   map[string]bool
}

func (fc *fileSnapCache) read(path string) (Snapshot, map[string]bool, error) {
	info, err := os.Stat(path)
	if err != nil {
		return Snapshot{}, nil, err
	}
	mod, size := info.ModTime(), info.Size()
	fc.mu.Lock()
	if fc.valid && fc.size == size && fc.mod.Equal(mod) {
		snap, ips := fc.snap, fc.ips
		fc.mu.Unlock()
		return snap, ips, nil
	}
	fc.mu.Unlock()

	snap, err := ReadSnapshot(path)
	if err != nil {
		return Snapshot{}, nil, err
	}
	ips := make(map[string]bool, len(snap.Entries))
	for _, entry := range snap.Entries {
		ips[entry.IP] = true
	}
	fc.mu.Lock()
	fc.valid = true
	fc.mod = mod
	fc.size = size
	fc.snap = snap
	fc.ips = ips
	fc.mu.Unlock()
	return snap, ips, nil
}

type Controller struct {
	hosts             string
	recommended       string
	mu                sync.Mutex
	monitor           MonitorState
	sharing           SharingState
	moduleShare       ModuleShareState
	monitorJob        *helperJob
	sharingJob        *helperJob
	moduleJob         *helperJob
	monitorCancel     context.CancelFunc
	sharingCancel     context.CancelFunc
	moduleCancel      context.CancelFunc
	monitorGeneration uint64
	sharingGeneration uint64
	moduleGeneration  uint64
	closed            bool
	hostsCache        fileSnapCache
	recCache          fileSnapCache
}

func (c *Controller) cachedSnapshot() (Snapshot, map[string]bool, error) {
	return c.hostsCache.read(c.hosts)
}

func (c *Controller) cachedSourceSnapshot(source string) (Snapshot, error) {
	if source == ModuleSourceRecommended {
		if c.recommended == "" {
			return Snapshot{}, errors.New("未配置推荐清单路径")
		}
		snap, _, err := c.recCache.read(c.recommended)
		return snap, err
	}
	snap, _, err := c.hostsCache.read(c.hosts)
	return snap, err
}

func (c *Controller) readSourceSnapshot(source string) (Snapshot, error) {
	norm, err := NormalizeModuleSource(source)
	if err != nil {
		return Snapshot{}, err
	}
	if norm == ModuleSourceRecommended {
		if c.recommended == "" {
			return Snapshot{}, errors.New("还没有可用的推荐清单，请先运行优选检测")
		}
		snap, err := ReadSnapshot(c.recommended)
		if err != nil {
			if errors.Is(err, os.ErrNotExist) {
				return Snapshot{}, errors.New("还没有可用的推荐清单，请先运行优选检测")
			}
			return Snapshot{}, err
		}
		if len(snap.Entries) == 0 {
			return Snapshot{}, errors.New("推荐清单中没有可共享的已登记域名，请先运行优选检测")
		}
		return snap, nil
	}
	snap, err := ReadSnapshot(c.hosts)
	if err != nil {
		return Snapshot{}, err
	}
	if err = validateSnapshot(snap); err != nil {
		return Snapshot{}, err
	}
	return snap, nil
}

func (c *Controller) hasRecommendedFile() bool {
	if c.recommended == "" {
		return false
	}
	snap, err := c.cachedSourceSnapshot(ModuleSourceRecommended)
	return err == nil && len(snap.Entries) > 0
}

func New(hosts, recommended string) *Controller {
	return &Controller{
		hosts:       hosts,
		recommended: recommended,
		monitor:     MonitorState{Status: "stopped", Rates: []Rate{}, Processes: []Process{}},
		sharing:     SharingState{Status: "stopped", Source: ModuleSourceHosts, Upstream: []string{}, Clients: []ClientStats{}, RecentHits: []DNSHitRecord{}, Snapshot: Snapshot{Entries: []engine.Entry{}}},
		moduleShare: ModuleShareState{Status: "stopped", Source: ModuleSourceHosts, IncludeDirectRules: true, Artifacts: []ModuleClientArtifact{}, ExcludedDirect: []string{}, Snapshot: Snapshot{Entries: []engine.Entry{}}},
	}
}
func (c *Controller) IsSharingRunning() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.sharing.Running || c.sharing.Status == "starting"
}
func (c *Controller) State() State {
	c.mu.Lock()
	monitor, sharing, mod := c.monitor, c.sharing, c.moduleShare
	monitor.Rates = append([]Rate{}, monitor.Rates...)
	monitor.Processes = append([]Process{}, monitor.Processes...)
	sharing.Upstream = append([]string{}, sharing.Upstream...)
	sharing.CustomUpstream = append([]string{}, sharing.CustomUpstream...)
	sharing.Clients = append([]ClientStats{}, sharing.Clients...)
	sharing.RecentHits = append([]DNSHitRecord{}, sharing.RecentHits...)
	sharing.Snapshot.Entries = append([]engine.Entry{}, sharing.Snapshot.Entries...)
	mod.Artifacts = append([]ModuleClientArtifact{}, mod.Artifacts...)
	mod.ExcludedDirect = append([]string{}, mod.ExcludedDirect...)
	mod.Snapshot.Entries = append([]engine.Entry{}, mod.Snapshot.Entries...)
	c.mu.Unlock()
	if monitor.Running && monitor.SampledAt > 0 && time.Now().UnixMilli()-monitor.SampledAt > 7000 {
		monitor.Status = "stale"
		monitor.Message = "本机采集尚未返回新窗口，读数已过期"
	}
	if monitor.Running {
		if _, ips, err := c.cachedSnapshot(); err == nil {
			classifyRates(&monitor, ips)
		} else {
			monitor.OtherBPS = monitor.TotalBPS
			if monitor.Status == "running" || monitor.Status == "partial" {
				monitor.Status = "partial"
			}
			if monitor.Message != "" {
				monitor.Message += "；"
			}
			monitor.Message += "无法读取当前 hosts，流量暂归入其他目标"
		}
	}
	if sharing.Running {
		src := sharing.Source
		if src == "" {
			src = ModuleSourceHosts
		}
		if snapshot, err := c.cachedSourceSnapshot(src); err == nil {
			sharing.SourceChanged = snapshot.ID != sharing.Snapshot.ID
		} else {
			sharing.SourceError = "无法读取当前规则源，继续使用已确认规则"
		}
	}
	if mod.Running {
		if snapshot, err := c.cachedSourceSnapshot(mod.Source); err == nil {
			mod.SourceChanged = snapshot.ID != mod.Snapshot.ID
		} else {
			mod.SourceError = "无法读取当前规则源，继续分发已确认版本"
		}
	}
	return State{Monitor: monitor, Sharing: sharing, ModuleShare: mod}
}
func (c *Controller) StartMonitor(req MonitorRequest) error {
	processes, err := validateProcesses(req.Processes)
	if err != nil {
		return err
	}
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return errors.New("程序正在关闭")
	}
	if c.monitorJob != nil || c.monitor.Status == "starting" || c.monitor.Status == "stopping" {
		c.mu.Unlock()
		return errors.New("实时监测已开启")
	}
	c.monitorGeneration++
	generation := c.monitorGeneration
	ctx, cancel := context.WithCancel(context.Background())
	c.monitorCancel = cancel
	c.monitor = MonitorState{Status: "starting", Message: "等待本机采集助手，必要时请确认管理员授权", Rates: []Rate{}, Processes: processes}
	c.mu.Unlock()
	job, scanner, reply, err := startHelper(ctx, command{Kind: "monitor", Processes: processes})
	c.mu.Lock()
	if generation != c.monitorGeneration || ctx.Err() != nil {
		c.mu.Unlock()
		if job != nil {
			job.close()
		}
		return errors.New("监测启动已取消")
	}
	if err != nil {
		c.monitor.Status = "error"
		c.monitor.Message = err.Error()
		c.monitorCancel = nil
		c.mu.Unlock()
		cancel()
		return err
	}
	if reply.Monitor == nil {
		c.monitor.Status = "error"
		c.monitor.Message = "采集助手返回无效状态"
		c.mu.Unlock()
		cancel()
		job.close()
		return errors.New("采集助手返回无效状态")
	}
	c.monitor = *reply.Monitor
	c.monitorJob = job
	c.mu.Unlock()
	go c.readJob(job, scanner, generation, "monitor")
	return nil
}
func (c *Controller) StopMonitor() error {
	c.mu.Lock()
	if c.monitor.Status == "stopping" {
		c.mu.Unlock()
		return errors.New("监测正在停止，请稍后")
	}
	c.monitorGeneration++
	generation := c.monitorGeneration
	job, cancel := c.monitorJob, c.monitorCancel
	c.monitorCancel = nil
	c.monitor.Running = false
	c.monitor.Status = "stopping"
	c.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	var err error
	if job != nil {
		err = job.close()
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if generation == c.monitorGeneration {
		c.monitorJob = nil
		c.monitor = MonitorState{Status: "stopped", Rates: []Rate{}, Processes: []Process{}}
		if err != nil {
			c.monitor.Status = "error"
			c.monitor.Message = err.Error()
		}
	}
	return err
}
func sameStringSlice(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func (c *Controller) PreviewSharing(opts ShareOptions) (Preview, error) {
	source, err := NormalizeModuleSource(opts.Source)
	if err != nil {
		return Preview{}, err
	}
	snapshot, err := c.readSourceSnapshot(source)
	if err != nil {
		return Preview{}, err
	}
	adapters, err := ListAdaptersWithOptions(opts.IncludeVirtual)
	if err != nil {
		return Preview{}, err
	}
	c.mu.Lock()
	previous := c.sharing.Snapshot
	c.mu.Unlock()
	return Preview{
		Source:         source,
		Snapshot:       snapshot,
		Previous:       previous,
		Adapters:       adapters,
		HasRecommended: c.hasRecommendedFile(),
	}, nil
}
func (c *Controller) StartSharing(req ShareRequest) error {
	source, err := NormalizeModuleSource(req.Source)
	if err != nil {
		return err
	}
	snapshot, err := c.readSourceSnapshot(source)
	if err != nil {
		return err
	}
	if snapshot.ID != req.PreviewID {
		return errors.New("规则内容已改变，请重新预览后确认")
	}
	customUpstream, err := parseCustomUpstreamDNS(req.CustomUpstream, "")
	if err != nil {
		return err
	}
	adapter, err := selectAdapterWithOptions(req.AdapterID, req.IncludeVirtual, len(customUpstream) > 0)
	if err != nil {
		return err
	}
	if err = verifyAdapterDNSWithUpstream(adapter, customUpstream); err != nil {
		return err
	}
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return errors.New("程序正在关闭")
	}
	if c.sharingJob != nil || c.sharing.Status == "starting" || c.sharing.Status == "stopping" {
		c.mu.Unlock()
		return errors.New("共享已开启，请预览更新规则")
	}
	c.sharingGeneration++
	generation := c.sharingGeneration
	ctx, cancel := context.WithCancel(context.Background())
	c.sharingCancel = cancel
	c.sharing = SharingState{
		Status:         "starting",
		Message:        "正在开启 DNS 与局域网防火墙，必要时请确认管理员授权",
		Source:         source,
		Upstream:       append([]string{}, customUpstream...),
		CustomUpstream: append([]string{}, customUpstream...),
		Clients:        []ClientStats{},
		RecentHits:     []DNSHitRecord{},
		Snapshot:       snapshot,
		Adapter:        adapter,
	}
	c.mu.Unlock()
	job, scanner, reply, err := startHelper(ctx, command{
		Kind:           "sharing",
		Adapter:        adapter,
		Snapshot:       snapshot,
		Source:         source,
		CustomUpstream: customUpstream,
		IncludeVirtual: req.IncludeVirtual,
	})
	c.mu.Lock()
	if generation != c.sharingGeneration || ctx.Err() != nil {
		c.mu.Unlock()
		if job != nil {
			job.close()
		}
		return errors.New("共享启动已取消")
	}
	if err != nil {
		c.sharing.Status = "error"
		c.sharing.Message = err.Error()
		c.sharingCancel = nil
		c.mu.Unlock()
		cancel()
		return err
	}
	if reply.Sharing == nil {
		c.sharing.Status = "error"
		c.sharing.Message = "共享助手返回无效状态"
		c.mu.Unlock()
		cancel()
		job.close()
		return errors.New("共享助手返回无效状态")
	}
	c.sharing = *reply.Sharing
	c.sharingJob = job
	c.mu.Unlock()
	go c.readJob(job, scanner, generation, "sharing")
	return nil
}
func (c *Controller) UpdateSharing(req ShareRequest) error {
	c.mu.Lock()
	job := c.sharingJob
	generation := c.sharingGeneration
	running := c.sharing.Running
	currentAdapter := c.sharing.Adapter
	currentSource := c.sharing.Source
	c.mu.Unlock()
	if req.Source == "" && currentSource != "" {
		req.Source = currentSource
	}
	source, err := NormalizeModuleSource(req.Source)
	if err != nil {
		return err
	}
	snapshot, err := c.readSourceSnapshot(source)
	if err != nil {
		return err
	}
	if snapshot.ID != req.PreviewID {
		return errors.New("规则内容已改变，请重新预览后确认")
	}
	if job == nil || !running {
		return errors.New("局域网共享未运行")
	}
	parsedUpstream, err := parseCustomUpstreamDNS(req.CustomUpstream, currentAdapter.IP)
	if err != nil {
		return err
	}
	if err = verifyAdapterDNSWithUpstream(currentAdapter, parsedUpstream); err != nil {
		return err
	}
	if err = job.send(command{
		Kind:           "reload",
		Snapshot:       snapshot,
		Source:         source,
		CustomUpstream: parsedUpstream,
		UpdateUpstream: true,
	}); err != nil {
		return err
	}
	deadline := time.NewTimer(5 * time.Second)
	defer deadline.Stop()
	poll := time.NewTicker(25 * time.Millisecond)
	defer poll.Stop()
	for {
		select {
		case <-deadline.C:
			return errors.New("规则更新确认超时，请查看共享版本")
		case <-poll.C:
			c.mu.Lock()
			stopped := c.sharingJob != job || c.sharingGeneration != generation
			applied := c.sharing.Snapshot.ID == snapshot.ID &&
				(c.sharing.Source == "" || c.sharing.Source == source) &&
				sameStringSlice(c.sharing.CustomUpstream, parsedUpstream)
			c.mu.Unlock()
			if stopped {
				return errors.New("更新期间共享已停止，请恢复手机原 DNS")
			}
			if applied {
				return nil
			}
		}
	}
}
func (c *Controller) TestSharing() (SharingTestResult, error) {
	c.mu.Lock()
	running := c.sharing.Running
	adapter := c.sharing.Adapter
	snap := c.sharing.Snapshot
	c.mu.Unlock()
	if !running || adapter.IP == "" {
		return SharingTestResult{}, errors.New("局域网 DNS 尚未运行")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return runLiveDNSSelfTest(ctx, net.JoinHostPort(adapter.IP, "53"), snap), nil
}
func (c *Controller) StopSharing() error {
	c.mu.Lock()
	if c.sharing.Status == "stopping" {
		c.mu.Unlock()
		return errors.New("共享正在停止，请稍后")
	}
	c.sharingGeneration++
	generation := c.sharingGeneration
	job, cancel := c.sharingJob, c.sharingCancel
	c.sharingCancel = nil
	c.sharing.Running = false
	c.sharing.Status = "stopping"
	c.sharing.Message = "共享正在停止，请将手机 Wi-Fi DNS 恢复原设置"
	c.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	var err error
	if job != nil {
		err = job.close()
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if generation == c.sharingGeneration {
		c.sharingJob = nil
		c.sharing.Status = "stopped"
		c.sharing.Message = "共享已停止，请将手机 Wi-Fi DNS 恢复原设置"
		if err != nil {
			c.sharing.Status = "error"
			c.sharing.Message = err.Error() + "。请恢复手机 DNS"
		}
	}
	return err
}

func (c *Controller) PreviewModuleShare(req ModuleShareOptions) (ModuleSharePreview, error) {
	source, err := NormalizeModuleSource(req.Source)
	if err != nil {
		return ModuleSharePreview{}, err
	}
	snapshot, err := c.readSourceSnapshot(source)
	if err != nil {
		return ModuleSharePreview{}, err
	}
	adapters, err := ListAdapters()
	if err != nil {
		return ModuleSharePreview{}, err
	}
	artifacts, directCount, excluded := BuildModuleArtifacts(snapshot, source, req.IncludeDirectRules)
	c.mu.Lock()
	previous := c.moduleShare.Snapshot
	c.mu.Unlock()
	return ModuleSharePreview{
		Source:             source,
		IncludeDirectRules: req.IncludeDirectRules,
		Snapshot:           snapshot,
		Previous:           previous,
		Adapters:           adapters,
		Artifacts:          artifacts,
		DirectRuleCount:    directCount,
		ExcludedDirect:     excluded,
		HasRecommended:     c.hasRecommendedFile(),
	}, nil
}

func (c *Controller) StartModuleShare(req ModuleShareRequest) error {
	source, err := NormalizeModuleSource(req.Source)
	if err != nil {
		return err
	}
	snapshot, err := c.readSourceSnapshot(source)
	if err != nil {
		return err
	}
	if snapshot.ID != req.PreviewID {
		return errors.New("规则内容已改变，请重新预览后确认")
	}
	adapter, err := selectPrivateAdapter(req.AdapterID)
	if err != nil {
		return err
	}
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return errors.New("程序正在关闭")
	}
	if c.moduleJob != nil || c.moduleShare.Status == "starting" || c.moduleShare.Status == "stopping" {
		c.mu.Unlock()
		return errors.New("模块扫码分发已开启，请预览更新规则")
	}
	c.moduleGeneration++
	generation := c.moduleGeneration
	ctx, cancel := context.WithCancel(context.Background())
	c.moduleCancel = cancel
	c.moduleShare = ModuleShareState{
		Status:             "starting",
		Message:            "正在开启局域网扫码分发与防火墙放行，必要时请确认管理员授权",
		Source:             source,
		IncludeDirectRules: req.IncludeDirectRules,
		Snapshot:           snapshot,
		Adapter:            adapter,
		Artifacts:          []ModuleClientArtifact{},
		ExcludedDirect:     []string{},
	}
	c.mu.Unlock()
	job, scanner, reply, err := startHelper(ctx, command{
		Kind:               "module",
		Adapter:            adapter,
		Snapshot:           snapshot,
		Source:             source,
		IncludeDirectRules: req.IncludeDirectRules,
	})
	c.mu.Lock()
	if generation != c.moduleGeneration || ctx.Err() != nil {
		c.mu.Unlock()
		if job != nil {
			job.close()
		}
		return errors.New("模块分发启动已取消")
	}
	if err != nil {
		c.moduleShare.Status = "error"
		c.moduleShare.Message = err.Error()
		c.moduleCancel = nil
		c.mu.Unlock()
		cancel()
		return err
	}
	if reply.Module == nil {
		c.moduleShare.Status = "error"
		c.moduleShare.Message = "分发助手返回无效状态"
		c.mu.Unlock()
		cancel()
		job.close()
		return errors.New("分发助手返回无效状态")
	}
	c.moduleShare = *reply.Module
	c.moduleJob = job
	c.mu.Unlock()
	go c.readJob(job, scanner, generation, "module")
	return nil
}

func (c *Controller) UpdateModuleShare(req ModuleShareRequest) error {
	source, err := NormalizeModuleSource(req.Source)
	if err != nil {
		return err
	}
	snapshot, err := c.readSourceSnapshot(source)
	if err != nil {
		return err
	}
	if snapshot.ID != req.PreviewID {
		return errors.New("规则内容已改变，请重新预览后确认")
	}
	c.mu.Lock()
	job := c.moduleJob
	generation := c.moduleGeneration
	running := c.moduleShare.Running
	c.mu.Unlock()
	if job == nil || !running {
		return errors.New("模块扫码分发未运行")
	}
	if err = job.send(command{
		Kind:               "reload",
		Snapshot:           snapshot,
		Source:             source,
		IncludeDirectRules: req.IncludeDirectRules,
	}); err != nil {
		return err
	}
	deadline := time.NewTimer(5 * time.Second)
	defer deadline.Stop()
	poll := time.NewTicker(25 * time.Millisecond)
	defer poll.Stop()
	for {
		select {
		case <-deadline.C:
			return errors.New("规则更新确认超时，请查看分发版本")
		case <-poll.C:
			c.mu.Lock()
			stopped := c.moduleJob != job || c.moduleGeneration != generation
			applied := c.moduleShare.Snapshot.ID == snapshot.ID &&
				c.moduleShare.Source == source &&
				c.moduleShare.IncludeDirectRules == req.IncludeDirectRules
			c.mu.Unlock()
			if stopped {
				return errors.New("更新期间模块分发已停止")
			}
			if applied {
				return nil
			}
		}
	}
}

func (c *Controller) StopModuleShare() error {
	c.mu.Lock()
	if c.moduleShare.Status == "stopping" {
		c.mu.Unlock()
		return errors.New("模块分发正在停止，请稍后")
	}
	c.moduleGeneration++
	generation := c.moduleGeneration
	job, cancel := c.moduleJob, c.moduleCancel
	c.moduleCancel = nil
	c.moduleShare.Running = false
	c.moduleShare.Status = "stopping"
	c.moduleShare.Message = "正在停止局域网模块分发并清理临时防火墙规则"
	c.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	var err error
	if job != nil {
		err = job.close()
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if generation == c.moduleGeneration {
		c.moduleJob = nil
		c.moduleShare.Status = "stopped"
		c.moduleShare.Port = 0
		c.moduleShare.LandingURL = ""
		c.moduleShare.Message = "模块分发已停止（已导入的手机不受影响）"
		if err != nil {
			c.moduleShare.Status = "error"
			c.moduleShare.Message = err.Error()
		}
	}
	return err
}

func (c *Controller) readJob(job *helperJob, scanner *bufio.Scanner, generation uint64, kind string) {
	defer close(job.done)
	message := "本机助手已结束"
	for {
		_ = job.conn.SetReadDeadline(time.Now().Add(10 * time.Second))
		if !scanner.Scan() {
			if err := scanner.Err(); err != nil && !errors.Is(err, net.ErrClosed) {
				message = "本机助手连接已结束: " + err.Error()
			}
			break
		}
		var reply response
		if json.Unmarshal(scanner.Bytes(), &reply) != nil {
			message = "本机助手返回无效数据"
			break
		}
		if reply.Error != "" {
			message = reply.Error
			break
		}
		c.mu.Lock()
		switch kind {
		case "monitor":
			if generation == c.monitorGeneration && reply.Monitor != nil {
				c.monitor = *reply.Monitor
			}
		case "sharing":
			if generation == c.sharingGeneration && reply.Sharing != nil {
				c.sharing = *reply.Sharing
			}
		case "module":
			if generation == c.moduleGeneration && reply.Module != nil {
				c.moduleShare = *reply.Module
			}
		}
		c.mu.Unlock()
	}
	if err := job.close(); err != nil {
		message = message + "；" + err.Error()
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	switch kind {
	case "monitor":
		if generation == c.monitorGeneration {
			c.monitor.Running = false
			c.monitor.Status = "error"
			c.monitor.Message = message
			c.monitorJob = nil
		}
	case "sharing":
		if generation == c.sharingGeneration {
			c.sharing.Running = false
			c.sharing.Status = "error"
			c.sharing.Message = message + "。请恢复手机原 DNS"
			c.sharingJob = nil
		}
	case "module":
		if generation == c.moduleGeneration {
			c.moduleShare.Running = false
			c.moduleShare.Status = "error"
			c.moduleShare.Port = 0
			c.moduleShare.LandingURL = ""
			c.moduleShare.Message = message
			c.moduleJob = nil
		}
	}
}
func (c *Controller) Close() {
	c.mu.Lock()
	c.closed = true
	monitor, sharing, mod := c.monitorJob, c.sharingJob, c.moduleJob
	c.mu.Unlock()
	c.StopMonitor()
	c.StopSharing()
	c.StopModuleShare()
	// Stop may already be in progress on a Wails method goroutine. The retained
	// job's once also waits for that cleanup before the desktop exits.
	if monitor != nil {
		_ = monitor.close()
	}
	if sharing != nil {
		_ = sharing.close()
	}
	if mod != nil {
		_ = mod.close()
	}
}
