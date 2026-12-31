//go:build windows

package desktop

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	winio "github.com/Microsoft/go-winio"
	"golang.org/x/sys/windows"
)

type command struct {
	Kind               string    `json:"kind"`
	Processes          []Process `json:"processes,omitempty"`
	Adapter            Adapter   `json:"adapter,omitempty"`
	Snapshot           Snapshot  `json:"snapshot,omitempty"`
	Source             string    `json:"source,omitempty"`
	CustomUpstream     []string  `json:"customUpstream,omitempty"`
	UpdateUpstream     bool      `json:"updateUpstream,omitempty"`
	IncludeVirtual     bool      `json:"includeVirtual,omitempty"`
	IncludeDirectRules bool      `json:"includeDirectRules,omitempty"`
}
type response struct {
	Error   string            `json:"error,omitempty"`
	Monitor *MonitorState     `json:"monitor,omitempty"`
	Sharing *SharingState     `json:"sharing,omitempty"`
	Module  *ModuleShareState `json:"module,omitempty"`
}
type helperJob struct {
	conn     net.Conn
	listener net.Listener
	process  windows.Handle
	pid      uint32
	mu       sync.Mutex
	done     chan struct{}
	once     sync.Once
	closeErr error
}
type shellExecuteInfo struct {
	Size, Mask                        uint32
	Window                            uintptr
	Verb, File, Parameters, Directory *uint16
	Show                              int32
	Instance                          uintptr
	IDList                            uintptr
	Class                             *uint16
	ClassKey                          uintptr
	HotKey                            uint32
	Icon                              uintptr
	Process                           windows.Handle
}

func launchHelper(pipe string) (windows.Handle, uint32, error) {
	exe, err := os.Executable()
	if err != nil {
		return 0, 0, err
	}
	verb := "open"
	if !windows.GetCurrentProcessToken().IsElevated() {
		verb = "runas"
	}
	arguments := []string{"--desktop-helper", pipe, strconv.Itoa(os.Getpid())}
	quoted := []string{}
	for _, a := range arguments {
		quoted = append(quoted, syscall.EscapeArg(a))
	}
	info := shellExecuteInfo{Mask: 0x40 | 0x400, Show: 0} // NOCLOSEPROCESS | FLAG_NO_UI
	info.Size = uint32(unsafe.Sizeof(info))
	info.Verb, _ = windows.UTF16PtrFromString(verb)
	info.File, _ = windows.UTF16PtrFromString(exe)
	info.Parameters, _ = windows.UTF16PtrFromString(strings.Join(quoted, " "))
	proc := windows.NewLazySystemDLL("shell32.dll").NewProc("ShellExecuteExW")
	ok, _, err := proc.Call(uintptr(unsafe.Pointer(&info)))
	if ok == 0 {
		if errors.Is(err, windows.ERROR_CANCELLED) {
			return 0, 0, errors.New("已取消管理员授权，功能未开启")
		}
		return 0, 0, fmt.Errorf("启动本机助手失败: %w", err)
	}
	pid, err := windows.GetProcessId(info.Process)
	if err != nil {
		windows.CloseHandle(info.Process)
		return 0, 0, err
	}
	_ = windows.SetHandleInformation(info.Process, windows.HANDLE_FLAG_INHERIT, 0)
	return info.Process, pid, nil
}
func startHelper(ctx context.Context, first command) (*helperJob, *bufio.Scanner, response, error) {
	guid, err := windows.GenerateGUID()
	if err != nil {
		return nil, nil, response{}, err
	}
	pipe := `\\.\pipe\NikkeHostsStudio-` + guid.String()
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return nil, nil, response{}, err
	}
	listener, err := winio.ListenPipe(pipe, &winio.PipeConfig{SecurityDescriptor: "D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GA;;;" + user.User.Sid.String() + ")", InputBufferSize: 65536, OutputBufferSize: 65536})
	if err != nil {
		return nil, nil, response{}, err
	}
	job := &helperJob{listener: listener, done: make(chan struct{})}
	handle, pid, err := launchHelper(pipe)
	if err != nil {
		listener.Close()
		return nil, nil, response{}, err
	}
	job.process = handle
	job.pid = pid
	type accepted struct {
		conn net.Conn
		err  error
	}
	startup, finishStartup := context.WithTimeout(ctx, 15*time.Second)
	defer finishStartup()
	result := make(chan accepted)
	go func() {
		for {
			conn, err := listener.Accept()
			if err == nil && checkPipePeer(conn, pid, false) != nil {
				conn.Close()
				continue
			}
			select {
			case result <- accepted{conn, err}:
			case <-startup.Done():
				if conn != nil {
					conn.Close()
				}
			}
			return
		}
	}()
	var conn net.Conn
	select {
	case a := <-result:
		conn, err = a.conn, a.err
	case <-startup.Done():
		err = errors.New("本机助手连接超时")
	}
	if err != nil {
		job.close()
		return nil, nil, response{}, err
	}
	job.conn = conn
	stopOnCancel := context.AfterFunc(ctx, func() { conn.Close() })
	defer stopOnCancel()
	if err = checkPipePeer(conn, pid, false); err != nil {
		job.close()
		return nil, nil, response{}, err
	}
	listener.Close()
	_ = conn.SetDeadline(time.Now().Add(45 * time.Second))
	if err = job.send(first); err != nil {
		job.close()
		return nil, nil, response{}, err
	}
	scanner := bufio.NewScanner(conn)
	scanner.Buffer(make([]byte, 65536), 2*1024*1024)
	if !scanner.Scan() {
		job.close()
		return nil, nil, response{}, fmt.Errorf("助手未返回就绪状态: %v", scanner.Err())
	}
	var reply response
	if err = json.Unmarshal(scanner.Bytes(), &reply); err != nil {
		job.close()
		return nil, nil, response{}, err
	}
	if reply.Error != "" {
		job.close()
		return nil, nil, response{}, errors.New(reply.Error)
	}
	_ = conn.SetDeadline(time.Time{})
	return job, scanner, reply, nil
}
func checkPipePeer(conn net.Conn, want uint32, server bool) error {
	fd, ok := conn.(interface{ Fd() uintptr })
	if !ok {
		return errors.New("无法验证本机通信")
	}
	var pid uint32
	var err error
	if server {
		err = windows.GetNamedPipeServerProcessId(windows.Handle(fd.Fd()), &pid)
	} else {
		err = windows.GetNamedPipeClientProcessId(windows.Handle(fd.Fd()), &pid)
	}
	if err != nil || pid != want {
		return errors.New("本机助手身份验证失败")
	}
	exe, _ := os.Executable()
	p, err := processInfo(pid)
	if err != nil || !strings.EqualFold(filepath.Clean(exe), filepath.Clean(p.Path)) {
		return errors.New("本机助手程序不匹配")
	}
	return nil
}
func (j *helperJob) send(c command) error {
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.conn == nil {
		return errors.New("本机助手未连接")
	}
	_ = j.conn.SetWriteDeadline(time.Now().Add(3 * time.Second))
	return json.NewEncoder(j.conn).Encode(c)
}
func (j *helperJob) close() error {
	j.once.Do(func() {
		if j.conn != nil {
			_ = j.send(command{Kind: "stop"})
		}
		if j.listener != nil {
			_ = j.listener.Close()
		}
		if j.process != 0 {
			result, err := windows.WaitForSingleObject(j.process, 20000)
			if err != nil {
				j.closeErr = err
			} else if result == uint32(windows.WAIT_TIMEOUT) {
				j.closeErr = errors.New("本机助手仍在清理资源，请稍后检查状态")
			} else {
				var exitCode uint32
				if err := windows.GetExitCodeProcess(j.process, &exitCode); err != nil {
					j.closeErr = err
				} else if exitCode != 0 {
					j.closeErr = errors.New("本机助手报告清理或运行错误，请查看功能状态")
				}
			}
			if result == uint32(windows.WAIT_TIMEOUT) {
				handle := j.process
				go func() { windows.WaitForSingleObject(handle, windows.INFINITE); windows.CloseHandle(handle) }()
			} else {
				windows.CloseHandle(j.process)
			}
		}
		if j.conn != nil {
			_ = j.conn.Close()
		}
	})
	return j.closeErr
}

// RunHelper executes only a verified local helper request, before Wails starts.
func RunHelper(args []string) bool {
	if len(args) < 2 || args[1] != "--desktop-helper" {
		return false
	}
	if len(args) != 4 {
		return true
	}
	if !strings.HasPrefix(args[2], `\\.\pipe\NikkeHostsStudio-`) {
		return true
	}
	parent, err := strconv.ParseUint(args[3], 10, 32)
	if err != nil {
		return true
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	conn, err := winio.DialPipeContext(ctx, args[2])
	cancel()
	if err != nil {
		return true
	}
	defer conn.Close()
	if checkPipePeer(conn, uint32(parent), true) != nil {
		return true
	}
	_ = conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	scanner := bufio.NewScanner(conn)
	scanner.Buffer(make([]byte, 65536), 2*1024*1024)
	if !scanner.Scan() {
		return true
	}
	var first command
	if json.Unmarshal(scanner.Bytes(), &first) != nil {
		return true
	}
	// Only the verified desktop executable issues these fixed operations.
	_ = conn.SetDeadline(time.Time{})
	ctx, cancel = context.WithCancel(context.Background())
	defer cancel()
	commands := make(chan command, 1)
	go func() {
		defer cancel()
		for scanner.Scan() {
			var c command
			if json.Unmarshal(scanner.Bytes(), &c) != nil {
				return
			}
			if c.Kind == "stop" {
				return
			}
			// Coalesce pending reload commands so a queued reload never blocks reading "stop".
			select {
			case commands <- c:
			default:
				select {
				case <-commands:
				default:
				}
				select {
				case commands <- c:
				case <-ctx.Done():
					return
				}
			}
		}
	}()
	var mu sync.Mutex
	send := func(r response) error {
		mu.Lock()
		defer mu.Unlock()
		_ = conn.SetWriteDeadline(time.Now().Add(3 * time.Second))
		err := json.NewEncoder(conn).Encode(r)
		if err != nil {
			cancel()
		}
		return err
	}
	if first.Kind == "monitor" {
		err = runMonitorHelper(ctx, first, send)
	} else if first.Kind == "sharing" {
		err = runSharingHelper(ctx, first, commands, send)
	} else if first.Kind == "module" {
		err = runModuleHelper(ctx, first, commands, send)
	} else {
		err = errors.New("未知助手操作")
	}
	if err != nil {
		_ = send(response{Error: err.Error()})
		// Ensure stop callers can observe cleanup failures even without the
		// background reader, which may already have been canceled.
		conn.Close()
		os.Exit(1)
	}
	return true
}
func runMonitorHelper(ctx context.Context, first command, send func(response) error) (resultErr error) {
	selected, err := validateProcesses(first.Processes)
	if err != nil {
		return err
	}
	window := newRateWindow(time.Now())
	window.setProcesses(selected)
	exe, _ := os.Executable()
	if err = cleanupStaleTraces(exe); err != nil {
		return err
	}
	guid, _ := windows.GenerateGUID()
	collector, err := startCollector(traceOwner(exe)+strconv.Itoa(os.Getpid())+"-"+guid.String(), window.add)
	if err != nil {
		return err
	}
	defer func() { resultErr = errors.Join(resultErr, collector.close()) }()
	state := window.frame(time.Now(), 0)
	if err = send(response{Monitor: &state}); err != nil {
		return err
	}
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case err := <-collector.done:
			if err == nil {
				err = errors.New("系统网络采集已结束")
			}
			return err
		case now := <-ticker.C:
			current, err := currentProcesses(selected)
			if err != nil {
				return fmt.Errorf("读取进程状态失败: %w", err)
			}
			window.setProcesses(current)
			state = window.frame(now, collector.queryLost())
			if collector.unsupported.Load() > 0 && (state.Status == "running" || state.Status == "partial") {
				state.Status = "partial"
				state.Message = "遇到未支持的网络事件版本，本次读数可能不完整"
			}
			if err = send(response{Monitor: &state}); err != nil {
				return err
			}
		}
	}
}
func runSharingHelper(ctx context.Context, first command, commands <-chan command, send func(response) error) (resultErr error) {
	if err := validateSnapshot(first.Snapshot); err != nil {
		return err
	}
	source, err := NormalizeModuleSource(first.Source)
	if err != nil {
		source = ModuleSourceHosts
	}
	customUpstream, err := parseCustomUpstreamDNS(first.CustomUpstream, first.Adapter.IP)
	if err != nil {
		return err
	}
	a, err := selectAdapterWithOptions(first.Adapter.ID, first.IncludeVirtual, len(customUpstream) > 0)
	if err != nil {
		return err
	}
	if a.IP != first.Adapter.IP || a.Prefix != first.Adapter.Prefix {
		return errors.New("网络地址已改变，请重新预览")
	}
	if err = verifyAdapterDNSWithUpstream(a, customUpstream); err != nil {
		return err
	}
	server := newDNSServiceWithOptions(ctx, a, first.Snapshot, source, customUpstream)
	defer server.close()
	if err = server.start(53); err != nil {
		if owner := diagnosePort53Conflict(a.IP); owner != "" {
			return fmt.Errorf("%w（%s，请关闭冲突服务或修改其监听端口）", err, owner)
		}
		return err
	}
	firewallCtx, finishFirewall := context.WithTimeout(ctx, 12*time.Second)
	defer finishFirewall()
	if err = cleanupStaleFirewall(firewallCtx); err != nil {
		return fmt.Errorf("清理旧共享规则失败: %w", err)
	}
	guid, _ := windows.GenerateGUID()
	exe, _ := os.Executable()
	cleanup, err := addFirewall(firewallCtx, a, firewallOwner(exe)+strconv.Itoa(os.Getpid())+"-"+guid.String())
	if err != nil {
		return err
	}
	defer func() {
		server.close()
		if err := cleanup(); err != nil {
			resultErr = errors.Join(resultErr, fmt.Errorf("共享防火墙清理失败: %w", err))
		}
	}()
	// Prove local UDP/TCP sockets and ordinary upstream DNS both work before directing phones at this server.
	if err = server.probeSelf(ctx); err != nil {
		return err
	}
	if err = server.probeUpstream(ctx); err != nil {
		return err
	}
	state := server.state()
	if err = send(response{Sharing: &state}); err != nil {
		return err
	}
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	frames := 0
	lastTick := time.Now()
	profileErr := make(chan error, 1)
	profileCheckBusy := false
	for {
		select {
		case <-ctx.Done():
			return nil
		case err := <-server.done:
			return fmt.Errorf("DNS 监听已结束: %v", err)
		case err := <-profileErr:
			profileCheckBusy = false
			if err != nil {
				return err
			}
		case c := <-commands:
			if c.Kind == "reload" {
				nextSource := c.Source
				if nextSource != "" {
					if norm, normErr := NormalizeModuleSource(nextSource); normErr == nil {
						nextSource = norm
					}
				}
				var nextUpstream []string
				if c.UpdateUpstream {
					parsed, parseErr := parseCustomUpstreamDNS(c.CustomUpstream, a.IP)
					if parseErr != nil {
						return parseErr
					}
					if verifyErr := verifyAdapterDNSWithUpstream(a, parsed); verifyErr != nil {
						return verifyErr
					}
					nextUpstream = parsed
					customUpstream = parsed
				}
				if err = server.reloadWithOptions(c.Snapshot, nextSource, nextUpstream, c.UpdateUpstream); err != nil {
					return err
				}
				state = server.state()
				if err = send(response{Sharing: &state}); err != nil {
					return err
				}
			}
		case now := <-ticker.C:
			// Check both monotonic elapsed time and wall-clock jump (Windows S3/hibernate pauses monotonic time).
			if now.Sub(lastTick) > 15*time.Second || now.Round(0).Sub(lastTick.Round(0)) > 15*time.Second {
				return errors.New("系统睡眠或长时间暂停后，共享已停止，请恢复手机 DNS 后重新开启")
			}
			lastTick = now
			frames++
			if frames%5 == 0 {
				newDNS, dnsChanged, err := checkAdapterLive(a, len(customUpstream) == 0)
				if err != nil {
					return errors.New("网络配置已变化，共享已停止。请将手机恢复原 DNS")
				}
				if dnsChanged && len(customUpstream) == 0 {
					updated := a
					updated.DNS = newDNS
					if err := verifyAdapterDNSWithUpstream(updated, nil); err != nil {
						return errors.New("网卡上游 DNS 已变化且不可用，共享已停止。请将手机恢复原 DNS")
					}
					a.DNS = newDNS
					server.adapter.DNS = newDNS
					server.setUpstreams(newDNS)
					server.clearCache()
				}
			}
			if frames%15 == 0 && !profileCheckBusy {
				profileCheckBusy = true
				go func(idx int) {
					profileErr <- verifyAdapterPrivate(ctx, idx)
				}(a.Index)
			}
			state = server.state()
			if err = send(response{Sharing: &state}); err != nil {
				return err
			}
		}
	}
}
func runModuleHelper(ctx context.Context, first command, commands <-chan command, send func(response) error) (resultErr error) {
	if err := validateSnapshot(first.Snapshot); err != nil {
		return err
	}
	source, err := NormalizeModuleSource(first.Source)
	if err != nil {
		return err
	}
	a, err := selectPrivateAdapter(first.Adapter.ID)
	if err != nil {
		return err
	}
	if a.IP != first.Adapter.IP || a.Prefix != first.Adapter.Prefix {
		return errors.New("网络地址已改变，请重新预览")
	}
	server, err := newModuleHTTPService(a, first.Snapshot, source, first.IncludeDirectRules)
	if err != nil {
		return err
	}
	defer server.close()
	if err = server.start(0); err != nil {
		return err
	}
	firewallCtx, finishFirewall := context.WithTimeout(ctx, 12*time.Second)
	defer finishFirewall()
	if err = cleanupStaleFirewall(firewallCtx); err != nil {
		return fmt.Errorf("清理旧共享规则失败: %w", err)
	}
	guid, _ := windows.GenerateGUID()
	exe, _ := os.Executable()
	cleanup, err := addModuleFirewall(firewallCtx, a, server.port, firewallOwner(exe)+strconv.Itoa(os.Getpid())+"-"+guid.String())
	if err != nil {
		return err
	}
	defer func() {
		server.close()
		if err := cleanup(); err != nil {
			resultErr = errors.Join(resultErr, fmt.Errorf("模块分发防火墙清理失败: %w", err))
		}
	}()
	state := server.state()
	if err = send(response{Module: &state}); err != nil {
		return err
	}
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	frames := 0
	lastTick := time.Now()
	for {
		select {
		case <-ctx.Done():
			return nil
		case err := <-server.done:
			if err == nil {
				return errors.New("局域网模块分发监听已结束")
			}
			return fmt.Errorf("局域网模块分发监听已结束: %v", err)
		case c := <-commands:
			if c.Kind == "reload" {
				if err = server.reload(c.Snapshot, c.Source, c.IncludeDirectRules); err != nil {
					return err
				}
				state = server.state()
				if err = send(response{Module: &state}); err != nil {
					return err
				}
			}
		case now := <-ticker.C:
			if now.Sub(lastTick) > 15*time.Second || now.Round(0).Sub(lastTick.Round(0)) > 15*time.Second {
				return errors.New("系统睡眠或长时间暂停后，局域网模块分发已停止（已导入的手机不受影响）")
			}
			lastTick = now
			frames++
			if frames%5 == 0 {
				if err := verifyLiveAdapterIP(a); err != nil {
					return errors.New("网络配置已变化，局域网模块分发已停止（已导入的手机不受影响）")
				}
			}
			state = server.state()
			if err = send(response{Module: &state}); err != nil {
				return err
			}
		}
	}
}
