//go:build !windows

package engine

import "errors"

// errHostsUnsupported 表示当前平台不能直接改写系统 hosts。
// 移动端 / 非 Windows 平台通过平台层（如 Android 的 VpnService 本地 DNS）让推荐结果生效。
var errHostsUnsupported = errors.New("当前平台不支持写入系统 hosts，请使用加速规则")

// IsAdmin 非 Windows 平台没有管理员提权概念。
func IsAdmin() bool { return false }

// runElevated 非 Windows 平台不支持提权子进程写入流程。
// 上层 Apply / Restore / ClearHosts / ApplyMapping 会把这个错误原样返回给调用方。
func (e *Engine) runElevated(args []string) (uintptr, error) {
	return 0, errHostsUnsupported
}

// flushDNS 非 Windows 平台没有 ipconfig，刷新缓存由平台层自行处理。
func flushDNS() {}
