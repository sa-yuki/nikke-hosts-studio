package main

import (
	"context"
	"os/exec"
	"sync/atomic"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"github.com/sa-yuki/nikke-hosts-studio/internal/desktop"
	"github.com/sa-yuki/nikke-hosts-studio/internal/engine"
)

// App 暴露给前端的绑定方法集合。
type App struct {
	ctx       context.Context
	engine    *engine.Engine
	desktop   *desktop.Controller
	allowQuit atomic.Bool
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
}

// GetState 返回当前 hosts、推荐清单、备份、候选与配置等完整本地状态。
func (a *App) GetState() engine.State {
	return a.engine.GetState()
}

// Scan 执行一次检测（可取消），进度与日志通过 engine:* 事件推送。
func (a *App) Scan(req engine.ScanRequest) (*engine.ScanResult, error) {
	return a.engine.Scan(req)
}

// Cancel 取消正在运行的检测或等待中的提权操作。
func (a *App) Cancel() {
	a.engine.Cancel()
}

// SaveMode 保存 IP 版本写入模式。
func (a *App) SaveMode(mode string) error {
	return a.engine.SaveIPMode(mode)
}

// Apply 把推荐清单写入 hosts（必要时弹出 UAC）。
func (a *App) Apply(entries []engine.Entry) (*engine.ActionResult, error) {
	return a.engine.Apply(entries)
}

// PreviewBackup 预览指定历史备份的 hosts 内容与相对当前 hosts 的变化。
func (a *App) PreviewBackup(backupName string) (*engine.BackupPreview, error) {
	return a.engine.PreviewBackup(backupName)
}

// Restore 从指定备份恢复 hosts（必要时弹出 UAC）。
func (a *App) Restore(backupName string) (*engine.ActionResult, error) {
	return a.engine.Restore(backupName)
}

// ClearHosts 一键清空 hosts 中所有 NIKKE 相关记录（清空前自动备份，必要时弹出 UAC）。
func (a *App) ClearHosts() (*engine.ActionResult, error) {
	return a.engine.ClearHosts()
}

// CheckDefaults 对 hosts 现有记录与内置默认地址做体检。
func (a *App) CheckDefaults() (*engine.DefaultCheckResult, error) {
	return a.engine.CheckDefaults()
}

// ApplyMapping 把指定映射写入 hosts（体检后补入缺失项）。
func (a *App) ApplyMapping(entries []engine.Entry) (*engine.ActionResult, error) {
	return a.engine.ApplyMapping(entries)
}

// AddV6Seed 追加手填 IPv6 候选并立即测试。
func (a *App) AddV6Seed(domain, ip string) (*engine.SeedTestResult, error) {
	return a.engine.AddV6Seed(domain, ip)
}

// RemoveV6Seed 删除一条手填 IPv6 候选。
func (a *App) RemoveV6Seed(domain, ip string) error {
	return a.engine.RemoveV6Seed(domain, ip)
}

// SetSpeedPath 设置或清除 cloud 测速路径缓存（"0" 表示清除）。
func (a *App) SetSpeedPath(raw string) (*engine.SpeedPathResult, error) {
	return a.engine.SetSpeedPath(raw)
}

// TestDNS 测试内置公共 DNS 的响应（family: 4 / 6）。
func (a *App) TestDNS(family int) []engine.DNSProbe {
	return a.engine.TestDNS(family)
}

// TestDOH 测试内置 DoH 服务器的响应。
func (a *App) TestDOH() []engine.DNSProbe {
	return a.engine.TestDOH()
}

// TestIPv6Egress 重新探测本机是否有可用的 IPv6 出口。
func (a *App) TestIPv6Egress() bool {
	return a.engine.ProbeIPv6Egress()
}

// CheckUpdate 手动检查 GitHub Releases 是否有新版本。
func (a *App) CheckUpdate() (*engine.UpdateInfo, error) {
	return a.engine.CheckUpdate()
}

// OpenDataDir 在资源管理器中打开程序数据目录。
func (a *App) OpenDataDir() {
	_ = exec.Command("explorer", a.engine.Paths().Base).Start()
}

func (a *App) GetDesktopState() desktop.State                { return a.desktop.State() }
func (a *App) GetProcesses() ([]desktop.Process, error)      { return desktop.ListProcesses() }
func (a *App) StartMonitor(req desktop.MonitorRequest) error { return a.desktop.StartMonitor(req) }
func (a *App) StopMonitor() error                            { return a.desktop.StopMonitor() }
func (a *App) PreviewSharing(req desktop.ShareOptions) (desktop.Preview, error) {
	return a.desktop.PreviewSharing(req)
}
func (a *App) StartSharing(req desktop.ShareRequest) error { return a.desktop.StartSharing(req) }
func (a *App) UpdateSharing(req desktop.ShareRequest) error {
	return a.desktop.UpdateSharing(req)
}
func (a *App) TestSharing() (desktop.SharingTestResult, error) {
	return a.desktop.TestSharing()
}
func (a *App) StopSharing() error { return a.desktop.StopSharing() }
func (a *App) ForceQuit() {
	a.allowQuit.Store(true)
	if a.ctx != nil {
		runtime.Quit(a.ctx)
	}
}
func (a *App) PreviewModuleShare(req desktop.ModuleShareOptions) (desktop.ModuleSharePreview, error) {
	return a.desktop.PreviewModuleShare(req)
}
func (a *App) StartModuleShare(req desktop.ModuleShareRequest) error {
	return a.desktop.StartModuleShare(req)
}
func (a *App) UpdateModuleShare(req desktop.ModuleShareRequest) error {
	return a.desktop.UpdateModuleShare(req)
}
func (a *App) StopModuleShare() error { return a.desktop.StopModuleShare() }
