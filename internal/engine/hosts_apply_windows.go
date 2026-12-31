//go:build windows

package engine

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// ---------- ShellExecuteW 提权 ----------

var (
	shell32           = syscall.NewLazyDLL("shell32.dll")
	procShellExecuteW = shell32.NewProc("ShellExecuteW")
)

// shellExecuteRunAs 以管理员身份启动 exe，返回 ShellExecuteW 的返回值。
func shellExecuteRunAs(exe, params string) uintptr {
	verb, _ := syscall.UTF16PtrFromString("runas")
	file, _ := syscall.UTF16PtrFromString(exe)
	p, _ := syscall.UTF16PtrFromString(params)
	r, _, _ := procShellExecuteW.Call(0,
		uintptr(unsafe.Pointer(verb)),
		uintptr(unsafe.Pointer(file)),
		uintptr(unsafe.Pointer(p)),
		0, 1)
	return r
}

// IsAdmin 当前进程是否已具备管理员权限。
func IsAdmin() bool {
	return windows.GetCurrentProcessToken().IsElevated()
}

// runElevated 以管理员身份重新启动本程序执行参数。
func (e *Engine) runElevated(args []string) (uintptr, error) {
	exe, err := os.Executable()
	if err != nil {
		return 0, err
	}
	quoted := make([]string, len(args))
	for i, a := range args {
		quoted[i] = syscall.EscapeArg(a)
	}
	return shellExecuteRunAs(exe, strings.Join(quoted, " ")), nil
}

// flushDNS 刷新 Windows DNS 解析缓存（使用绝对系统路径，避免 PATH/当前目录劫持）。
func flushDNS() {
	ipconfigPath := ""
	if sysDir, err := windows.GetSystemDirectory(); err == nil && sysDir != "" {
		ipconfigPath = filepath.Join(sysDir, "ipconfig.exe")
	} else if sysRoot := os.Getenv("SystemRoot"); sysRoot != "" {
		ipconfigPath = filepath.Join(sysRoot, "System32", "ipconfig.exe")
	} else {
		ipconfigPath = "ipconfig.exe"
	}
	cmd := exec.Command(ipconfigPath, "/flushdns")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	_ = cmd.Run()
}
