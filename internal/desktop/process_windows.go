//go:build windows

package desktop

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

func processInfo(pid uint32) (Process, error) {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return Process{}, err
	}
	defer windows.CloseHandle(h)
	var stackBuf [512]uint16
	buf := stackBuf[:]
	var size uint32
	for {
		size = uint32(len(buf))
		err = windows.QueryFullProcessImageName(h, 0, &buf[0], &size)
		if err == nil {
			break
		}
		if err != windows.ERROR_INSUFFICIENT_BUFFER || len(buf) >= 32768 {
			return Process{}, err
		}
		nextLen := len(buf) * 2
		if nextLen > 32768 {
			nextLen = 32768
		}
		buf = make([]uint16, nextLen)
	}
	var created, exited, kernel, user windows.Filetime
	if err = windows.GetProcessTimes(h, &created, &exited, &kernel, &user); err != nil {
		return Process{}, err
	}
	path := windows.UTF16ToString(buf[:size])
	stamp := int64(uint64(created.HighDateTime)<<32 | uint64(created.LowDateTime))
	return Process{PID: pid, Path: path, Name: filepath.Base(path), Created: strconv.FormatInt(stamp, 10)}, nil
}
func ListProcesses() ([]Process, error) {
	exe, _ := os.Executable()
	handle, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil, err
	}
	defer windows.CloseHandle(handle)
	entry := windows.ProcessEntry32{Size: uint32(unsafe.Sizeof(windows.ProcessEntry32{}))}
	if err = windows.Process32First(handle, &entry); err != nil {
		return nil, err
	}
	out := []Process{}
	for {
		if entry.ProcessID != uint32(os.Getpid()) {
			if p, err := processInfo(entry.ProcessID); err == nil && !strings.EqualFold(p.Path, exe) {
				p.ParentPID = entry.ParentProcessID
				lower := strings.ToLower(p.Path)
				p.Candidate = strings.Contains(lower, "nikke") || strings.Contains(lower, "miniloader")
				p.Role = "game"
				if strings.Contains(lower, "launcher") || strings.Contains(lower, "miniloader") {
					p.Role = "launcher"
				}
				out = append(out, p)
			}
		}
		if err := windows.Process32Next(handle, &entry); err != nil {
			if err != windows.ERROR_NO_MORE_FILES {
				return nil, err
			}
			break
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Candidate != out[j].Candidate {
			return out[i].Candidate
		}
		if out[i].Name != out[j].Name {
			return out[i].Name < out[j].Name
		}
		return out[i].PID < out[j].PID
	})
	return out, nil
}
func validateProcesses(list []Process) ([]Process, error) {
	exe, _ := os.Executable()
	if len(list) == 0 || len(list) > 64 {
		return nil, fmt.Errorf("请选择 1–64 个游戏或启动器进程")
	}
	result := []Process{}
	seen := map[uint32]bool{}
	for _, requested := range list {
		if seen[requested.PID] {
			continue
		}
		seen[requested.PID] = true
		p, err := processInfo(requested.PID)
		if err != nil || strings.EqualFold(p.Path, exe) || p.Created != requested.Created || !strings.EqualFold(p.Path, requested.Path) {
			return nil, fmt.Errorf("进程 %d 已结束或已更换，请刷新进程列表", requested.PID)
		}
		p.Role = requested.Role
		if p.Role != "game" && p.Role != "launcher" {
			return nil, fmt.Errorf("请选择游戏或启动器角色")
		}
		result = append(result, p)
	}
	return result, nil
}
func currentProcesses(selected []Process) ([]Process, error) {
	if len(selected) == 0 {
		return []Process{}, nil
	}
	wantNames := make(map[string]bool, len(selected))
	for _, target := range selected {
		name := target.Name
		if name == "" {
			name = filepath.Base(target.Path)
		}
		wantNames[strings.ToLower(name)] = true
	}
	exe, _ := os.Executable()
	selfPID := uint32(os.Getpid())
	handle, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil, err
	}
	defer windows.CloseHandle(handle)
	entry := windows.ProcessEntry32{Size: uint32(unsafe.Sizeof(windows.ProcessEntry32{}))}
	if err = windows.Process32First(handle, &entry); err != nil {
		return nil, err
	}
	out := make([]Process, 0, len(selected))
	for {
		if entry.ProcessID != selfPID {
			exeName := strings.ToLower(windows.UTF16ToString(entry.ExeFile[:]))
			if wantNames[exeName] {
				if p, err := processInfo(entry.ProcessID); err == nil && !strings.EqualFold(p.Path, exe) {
					p.ParentPID = entry.ParentProcessID
					for _, target := range selected {
						if strings.EqualFold(target.Path, p.Path) {
							p.Role = target.Role
							out = append(out, p)
							break
						}
					}
				}
			}
		}
		if err := windows.Process32Next(handle, &entry); err != nil {
			if err != windows.ERROR_NO_MORE_FILES {
				return nil, err
			}
			break
		}
	}
	return out, nil
}
