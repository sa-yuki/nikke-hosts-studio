//go:build windows

package desktop

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

func traceOwner(exe string) string {
	return strings.Replace(firewallOwner(exe), "NikkeHostsStudio-LAN-", "NikkeHostsStudio-ETW-", 1)
}
func cleanupStaleTraces(exe string) error {
	var buffers [][]byte
	var pointers []*traceProperties
	var count uint32
	for capacity := 128; capacity <= 1024; capacity *= 2 {
		buffers = make([][]byte, capacity)
		pointers = make([]*traceProperties, capacity)
		for i := range buffers {
			buffers[i] = make([]byte, int(unsafe.Sizeof(traceProperties{}))+2048)
			p := (*traceProperties)(unsafe.Pointer(&buffers[i][0]))
			p.Wnode.BufferSize = uint32(len(buffers[i]))
			p.LoggerNameOffset = uint32(unsafe.Sizeof(traceProperties{}))
			pointers[i] = p
		}
		status, _, _ := queryAllTraces.Call(uintptr(unsafe.Pointer(&pointers[0])), uintptr(capacity), uintptr(unsafe.Pointer(&count)))
		if status == 0 {
			break
		}
		if status == 234 && capacity < 1024 { // ERROR_MORE_DATA
			continue
		}
		return fmt.Errorf("读取系统采集会话失败: %w", syscall.Errno(status))
	}
	cleanExe := filepath.Clean(exe)
	prefix := traceOwner(exe)
	for i := uint32(0); i < count && int(i) < len(pointers); i++ {
		p := pointers[i]
		offset := int(p.LoggerNameOffset)
		if offset <= 0 || offset >= len(buffers[i])-2 {
			continue
		}
		name := windows.UTF16ToString(unsafe.Slice((*uint16)(unsafe.Pointer(&buffers[i][offset])), (len(buffers[i])-offset)/2))
		if !strings.HasPrefix(name, prefix) {
			continue
		}
		parts := strings.SplitN(strings.TrimPrefix(name, prefix), "-", 2)
		pid, err := strconv.ParseUint(parts[0], 10, 32)
		if err != nil || pid == uint64(os.Getpid()) {
			continue
		}
		live := false
		if proc, err := processInfo(uint32(pid)); err == nil {
			// Only treat a live PID as owner if it is still the same executable (guard against PID reuse).
			live = strings.EqualFold(filepath.Clean(proc.Path), cleanExe)
		} else if !errors.Is(err, windows.ERROR_INVALID_PARAMETER) {
			// Access denied or transient failure: fall back to exit-code check conservatively.
			h, openErr := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
			if openErr == nil {
				var code uint32
				queryErr := windows.GetExitCodeProcess(h, &code)
				windows.CloseHandle(h)
				live = queryErr != nil || code == 259
			} else if !errors.Is(openErr, windows.ERROR_INVALID_PARAMETER) {
				live = true
			}
		}
		if live {
			continue
		}
		utf16, err := windows.UTF16PtrFromString(name)
		if err != nil {
			continue
		}
		result, _, _ := controlTrace.Call(0, uintptr(unsafe.Pointer(utf16)), uintptr(unsafe.Pointer(p)), 1)
		if result != 0 && result != 234 && result != 4201 {
			return fmt.Errorf("清理旧网络采集失败: %w", syscall.Errno(result))
		}
	}
	return nil
}
