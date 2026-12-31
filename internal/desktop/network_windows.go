//go:build windows

package desktop

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/netip"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var ipv6SiteLocalPrefix = netip.MustParsePrefix("fec0::/10")

// filterUpstreamDNS filters out unusable or Windows deprecated site-local IPv6 DNS
// entries (fec0::/10) and orders IPv4 resolvers before IPv6 resolvers so dead IPv6
// upstreams do not exhaust the forwarding deadline before reaching healthy IPv4 DNS.
func filterUpstreamDNS(servers []string) []string {
	var v4, v6 []string
	seen := make(map[string]bool, len(servers))
	for _, raw := range servers {
		addr, err := netip.ParseAddr(strings.TrimSpace(raw))
		if err != nil {
			continue
		}
		addr = addr.Unmap()
		if addr.IsUnspecified() || addr.IsMulticast() {
			continue
		}
		if addr.Is6() && (ipv6SiteLocalPrefix.Contains(addr) || addr.IsLinkLocalUnicast()) {
			continue
		}
		norm := addr.String()
		if seen[norm] {
			continue
		}
		seen[norm] = true
		if addr.Is4() {
			v4 = append(v4, norm)
		} else {
			v6 = append(v6, norm)
		}
	}
	return append(v4, v6...)
}

func hasUsableIPv6DNS(servers []string) bool {
	for _, raw := range servers {
		addr, err := netip.ParseAddr(strings.TrimSpace(raw))
		if err != nil {
			continue
		}
		addr = addr.Unmap()
		if addr.Is6() && !addr.IsUnspecified() && !addr.IsMulticast() && !ipv6SiteLocalPrefix.Contains(addr) {
			return true
		}
	}
	return false
}

// parseCustomUpstreamDNS validates user-supplied upstream DNS IP addresses.
func parseCustomUpstreamDNS(raw []string, adapterIP string) ([]string, error) {
	var bind netip.Addr
	hasBind := false
	if adapterIP != "" {
		if b, err := netip.ParseAddr(strings.TrimSpace(adapterIP)); err == nil {
			bind = b.Unmap()
			hasBind = true
		}
	}
	var v4, v6 []string
	seen := make(map[string]bool, len(raw))
	for _, item := range raw {
		fields := strings.FieldsFunc(item, func(r rune) bool {
			return r == ',' || r == ';' || r == ' ' || r == '\t' || r == '\r' || r == '\n'
		})
		for _, token := range fields {
			addr, err := netip.ParseAddr(token)
			if err != nil {
				return nil, fmt.Errorf("自定义上游 DNS 无效: %s", token)
			}
			addr = addr.Unmap()
			if addr.IsUnspecified() || addr.IsMulticast() {
				return nil, fmt.Errorf("自定义上游 DNS 不可用: %s", token)
			}
			if addr.IsLoopback() || (hasBind && addr == bind) {
				return nil, fmt.Errorf("自定义上游 DNS 不能指向本机地址: %s", token)
			}
			if addr.Is6() && (ipv6SiteLocalPrefix.Contains(addr) || addr.IsLinkLocalUnicast()) {
				return nil, fmt.Errorf("自定义上游 DNS 不支持链路本地 IPv6 地址: %s", token)
			}
			norm := addr.String()
			if seen[norm] {
				continue
			}
			seen[norm] = true
			if addr.Is4() {
				v4 = append(v4, norm)
			} else {
				v6 = append(v6, norm)
			}
		}
	}
	return append(v4, v6...), nil
}

func powershell(ctx context.Context, script string) ([]byte, error) {
	return powershellWithEnv(ctx, script, nil)
}

func powershellWithEnv(ctx context.Context, script string, extraEnv map[string]string) ([]byte, error) {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return nil, err
	}
	cmd := exec.CommandContext(ctx, filepath.Join(system, "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $ErrorActionPreference='Stop'; "+script)
	if len(extraEnv) > 0 {
		env := os.Environ()
		for k, v := range extraEnv {
			env = append(env, k+"="+v)
		}
		cmd.Env = env
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	out, err := cmd.CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("%w: %s", err, strings.TrimSpace(string(out)))
	}
	return out, nil
}

func ListAdapters() ([]Adapter, error) {
	return ListAdaptersWithOptions(false)
}

func ListAdaptersWithOptions(includeVirtual bool) ([]Adapter, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	// Query physical adapters by default; optionally include non-VPN virtual LAN adapters
	// such as Windows Mobile Hotspot (Microsoft Wi-Fi Direct Virtual Adapter).
	// Avoid Get-NetIPConfiguration because its NetIPConfiguration.psm1 script
	// function lets $ErrorActionPreference='Stop' turn missing MSFT_NetIPInterface
	// objects (e.g. physical NICs bound to a Hyper-V vSwitch) into terminating errors.
	adapterQuery := `Get-NetAdapter -Physical -ErrorAction SilentlyContinue`
	if includeVirtual {
		adapterQuery = `Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { (-not $_.Virtual) -or (([string]$_.InterfaceDescription + ' ' + [string]$_.Name) -notmatch '(?i)(wintun|wireguard|tailscale|zerotier|tap-windows|openvpn|clash|mihomo|sing-box|nekoray|v2ray|loopback|npcap|\bvpn\b|\btun\b)') }`
	}
	script := `$items=@(); foreach ($a in @(` + adapterQuery + ` | Where-Object Status -eq 'Up')) { try { $ips=@(Get-NetIPAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object {$_.IPAddress -notlike '169.254.*'}); if ($ips.Count -eq 0) { continue }; $private=$false; try { $private=@(Get-NetConnectionProfile -InterfaceIndex $a.ifIndex -ErrorAction SilentlyContinue | Where-Object NetworkCategory -eq 'Private').Count -gt 0 } catch {}; $dns=@(); try { $dns=@(Get-DnsClientServerAddress -InterfaceIndex $a.ifIndex -ErrorAction SilentlyContinue | ForEach-Object { $_.ServerAddresses } | Where-Object { $_ }) } catch {}; foreach ($ip in $ips) { $items+=@{id=([string]$a.InterfaceGuid)+'|'+$ip.IPAddress;index=[int]$a.ifIndex;name=[string]$a.Name;ip=[string]$ip.IPAddress;prefix=([string]$ip.IPAddress)+'/'+$ip.PrefixLength;private=$private;virtual=[bool]$a.Virtual;dns=@($dns)} } } catch { continue } }; ConvertTo-Json -Depth 5 -Compress -InputObject @($items)`
	out, err := powershell(ctx, script)
	if err != nil {
		return nil, err
	}
	adapters := []Adapter{}
	if err = json.Unmarshal(out, &adapters); err != nil {
		return nil, fmt.Errorf("读取网卡配置失败: %w", err)
	}
	for i := range adapters {
		prefix, err := netip.ParsePrefix(adapters[i].Prefix)
		if err != nil {
			return nil, fmt.Errorf("读取网卡子网失败: %w", err)
		}
		adapters[i].Prefix = prefix.Masked().String()
		adapters[i].HasIPv6DNS = hasUsableIPv6DNS(adapters[i].DNS)
		adapters[i].DNS = filterUpstreamDNS(adapters[i].DNS)
	}
	return adapters, nil
}

func getAdaptersAddressesBuffer() ([]byte, error) {
	const flags = windows.GAA_FLAG_INCLUDE_PREFIX
	size := uint32(16 * 1024)
	var (
		buf     []byte
		lastErr error
	)
	for i := 0; i < 4; i++ {
		if size == 0 {
			size = 16 * 1024
		}
		buf = make([]byte, size)
		lastErr = windows.GetAdaptersAddresses(windows.AF_UNSPEC, flags, 0, (*windows.IpAdapterAddresses)(unsafe.Pointer(&buf[0])), &size)
		if lastErr == nil {
			if len(buf) == 0 {
				return nil, errors.New("读取网卡状态失败")
			}
			return buf, nil
		}
		if !errors.Is(lastErr, windows.ERROR_BUFFER_OVERFLOW) {
			return nil, lastErr
		}
	}
	if lastErr != nil {
		return nil, lastErr
	}
	return nil, errors.New("读取网卡状态失败")
}

// verifyLiveAdapter checks that the selected adapter is still Up with the same IPv4,
// subnet prefix, and upstream DNS list using native Win32 GetAdaptersAddresses (no PowerShell spawn).
func verifyLiveAdapter(expected Adapter) error {
	_, changed, err := checkAdapterLive(expected, true)
	if err != nil {
		return err
	}
	if changed {
		return errors.New("网卡上游 DNS 已变化")
	}
	return nil
}

// checkAdapterLive inspects the live adapter via Win32 GetAdaptersAddresses and
// returns any updated upstream DNS list separately so callers can hot-reload
// healthy upstream changes without dropping LAN clients.
func checkAdapterLive(expected Adapter, checkDNS bool) (newDNS []string, dnsChanged bool, err error) {
	buf, err := getAdaptersAddressesBuffer()
	if err != nil {
		return nil, false, err
	}
	for aa := (*windows.IpAdapterAddresses)(unsafe.Pointer(&buf[0])); aa != nil; aa = aa.Next {
		if int(aa.IfIndex) != expected.Index {
			continue
		}
		if aa.OperStatus != windows.IfOperStatusUp {
			return nil, false, errors.New("网卡已断开")
		}
		matchedAddr := false
		for ua := aa.FirstUnicastAddress; ua != nil; ua = ua.Next {
			addr, ok := sockaddrToAddr(ua.Address.Sockaddr)
			if !ok || !addr.Is4() {
				continue
			}
			prefix := netip.PrefixFrom(addr, int(ua.OnLinkPrefixLength)).Masked().String()
			if addr.String() == expected.IP && prefix == expected.Prefix {
				matchedAddr = true
				break
			}
		}
		if !matchedAddr {
			return nil, false, errors.New("网卡地址或子网已变化")
		}
		if !checkDNS {
			return nil, false, nil
		}
		var rawDNS []string
		for da := aa.FirstDnsServerAddress; da != nil; da = da.Next {
			if addr, ok := sockaddrToAddr(da.Address.Sockaddr); ok {
				rawDNS = append(rawDNS, addr.String())
			}
		}
		dnsList := filterUpstreamDNS(rawDNS)
		if strings.Join(dnsList, ",") != strings.Join(expected.DNS, ",") {
			return dnsList, true, nil
		}
		return dnsList, false, nil
	}
	return nil, false, errors.New("所选网卡已离线")
}

// verifyAdapterPrivate verifies that the adapter still belongs to a Windows Private network profile.
func verifyAdapterPrivate(ctx context.Context, ifaceIndex int) error {
	checkCtx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	out, err := powershellWithEnv(checkCtx, `$p=@(Get-NetConnectionProfile -InterfaceIndex ([int]$env:NIKKE_IF_INDEX) -ErrorAction SilentlyContinue | Where-Object NetworkCategory -eq 'Private'); if ($p.Count -gt 0) { 'private' } else { 'nonprivate' }`, map[string]string{
		"NIKKE_IF_INDEX": strconv.Itoa(ifaceIndex),
	})
	if err != nil {
		// Transient PowerShell / WMI timeout should not falsely kill an active service.
		return nil
	}
	if strings.TrimSpace(string(out)) != "private" {
		return errors.New("网络已切换为公共网络，共享已停止。请将手机恢复原 DNS")
	}
	return nil
}

func sockaddrToAddr(raw *syscall.RawSockaddrAny) (netip.Addr, bool) {
	if raw == nil {
		return netip.Addr{}, false
	}
	switch raw.Addr.Family {
	case syscall.AF_INET:
		sa := (*syscall.RawSockaddrInet4)(unsafe.Pointer(raw))
		return netip.AddrFrom4(sa.Addr), true
	case syscall.AF_INET6:
		sa := (*syscall.RawSockaddrInet6)(unsafe.Pointer(raw))
		return netip.AddrFrom16(sa.Addr).Unmap(), true
	default:
		return netip.Addr{}, false
	}
}

func verifyLiveAdapterIP(expected Adapter) error {
	_, _, err := checkAdapterLive(expected, false)
	return err
}

func selectPrivateAdapter(id string) (Adapter, error) {
	return selectPrivateAdapterWithOptions(id, false)
}

func selectPrivateAdapterWithOptions(id string, includeVirtual bool) (Adapter, error) {
	adapters, err := ListAdaptersWithOptions(includeVirtual)
	if err != nil {
		return Adapter{}, err
	}
	for _, a := range adapters {
		if a.ID == id {
			if !a.Private {
				return Adapter{}, errors.New("请先在 Windows 中将可信的家庭网络设为专用网络")
			}
			addr, err := netip.ParseAddr(a.IP)
			if err != nil || !addr.Is4() || addr.IsLoopback() || addr.IsUnspecified() || addr.IsMulticast() {
				return Adapter{}, errors.New("所选网卡地址无效")
			}
			prefix, err := netip.ParsePrefix(a.Prefix)
			if err != nil || !prefix.Contains(addr) || prefix.Bits() == 0 {
				return Adapter{}, errors.New("所选网卡子网无效")
			}
			return a, nil
		}
	}
	return Adapter{}, errors.New("所选网卡已离线或地址已变化，请刷新")
}

func selectAdapter(id string) (Adapter, error) {
	return selectAdapterWithOptions(id, false, false)
}

func selectAdapterWithOptions(id string, includeVirtual bool, hasCustomUpstream bool) (Adapter, error) {
	a, err := selectPrivateAdapterWithOptions(id, includeVirtual)
	if err != nil {
		return Adapter{}, err
	}
	if !hasCustomUpstream && len(a.DNS) == 0 {
		return Adapter{}, errors.New("此网卡没有上游 DNS，请配置自定义上游 DNS")
	}
	return a, nil
}

func addFirewall(ctx context.Context, adapter Adapter, name string) (func() error, error) {
	exe, err := os.Executable()
	if err != nil {
		return nil, err
	}
	cleanup := func() error {
		stop, finish := context.WithTimeout(context.Background(), 8*time.Second)
		defer finish()
		_, err := powershellWithEnv(stop, `Get-NetFirewallRule -Name ($env:NIKKE_FW_NAME + '-*') -ErrorAction SilentlyContinue | Remove-NetFirewallRule`, map[string]string{
			"NIKKE_FW_NAME": name,
		})
		return err
	}
	script := `foreach ($proto in @('UDP','TCP')) { New-NetFirewallRule -Name ($env:NIKKE_FW_NAME + '-' + $proto) -DisplayName 'NIKKE Hosts Studio LAN DNS' -Direction Inbound -Action Allow -Program $env:NIKKE_FW_EXE -Profile Private -Protocol $proto -LocalPort 53 -LocalAddress $env:NIKKE_FW_IP -RemoteAddress $env:NIKKE_FW_PREFIX -InterfaceAlias $env:NIKKE_FW_IFACE | Out-Null }`
	if _, err = powershellWithEnv(ctx, script, map[string]string{
		"NIKKE_FW_NAME":   name,
		"NIKKE_FW_EXE":    exe,
		"NIKKE_FW_IP":     adapter.IP,
		"NIKKE_FW_PREFIX": adapter.Prefix,
		"NIKKE_FW_IFACE":  adapter.Name,
	}); err != nil {
		err = errors.Join(err, cleanup())
		return nil, fmt.Errorf("设置局域网防火墙失败: %w", err)
	}
	return cleanup, nil
}

func addModuleFirewall(ctx context.Context, adapter Adapter, port int, name string) (func() error, error) {
	if port <= 0 || port > 65535 {
		return nil, errors.New("无效分发端口")
	}
	exe, err := os.Executable()
	if err != nil {
		return nil, err
	}
	cleanup := func() error {
		stop, finish := context.WithTimeout(context.Background(), 8*time.Second)
		defer finish()
		_, err := powershellWithEnv(stop, `Get-NetFirewallRule -Name ($env:NIKKE_FW_NAME + '-*') -ErrorAction SilentlyContinue | Remove-NetFirewallRule`, map[string]string{
			"NIKKE_FW_NAME": name,
		})
		return err
	}
	script := `New-NetFirewallRule -Name ($env:NIKKE_FW_NAME + '-TCP') -DisplayName 'NIKKE Hosts Studio LAN Module' -Direction Inbound -Action Allow -Program $env:NIKKE_FW_EXE -Profile Private -Protocol TCP -LocalPort $env:NIKKE_FW_PORT -LocalAddress $env:NIKKE_FW_IP -RemoteAddress $env:NIKKE_FW_PREFIX -InterfaceAlias $env:NIKKE_FW_IFACE | Out-Null`
	if _, err = powershellWithEnv(ctx, script, map[string]string{
		"NIKKE_FW_NAME":   name,
		"NIKKE_FW_EXE":    exe,
		"NIKKE_FW_PORT":   strconv.Itoa(port),
		"NIKKE_FW_IP":     adapter.IP,
		"NIKKE_FW_PREFIX": adapter.Prefix,
		"NIKKE_FW_IFACE":  adapter.Name,
	}); err != nil {
		err = errors.Join(err, cleanup())
		return nil, fmt.Errorf("设置局域网分发防火墙失败: %w", err)
	}
	return cleanup, nil
}

func verifyAdapterDNS(a Adapter) error {
	return verifyAdapterDNSWithUpstream(a, nil)
}

func verifyAdapterDNSWithUpstream(a Adapter, customUpstream []string) error {
	bind, err := netip.ParseAddr(a.IP)
	if err != nil || !bind.Is4() || bind.IsLoopback() || bind.IsUnspecified() || bind.IsMulticast() {
		return errors.New("所选网卡地址无效")
	}
	prefix, err := netip.ParsePrefix(a.Prefix)
	if err != nil || !prefix.Contains(bind) || prefix.Bits() == 0 {
		return errors.New("所选网卡子网无效")
	}
	if a.Index <= 0 {
		return errors.New("无效网卡索引 " + strconv.Itoa(a.Index))
	}
	targets := a.DNS
	if len(customUpstream) > 0 {
		parsed, err := parseCustomUpstreamDNS(customUpstream, a.IP)
		if err != nil {
			return err
		}
		targets = parsed
	}
	if len(targets) == 0 {
		return errors.New("没有可用的上游 DNS，请配置自定义上游 DNS")
	}
	for _, address := range targets {
		upstream, err := netip.ParseAddr(address)
		if err != nil || upstream.IsUnspecified() || upstream.IsMulticast() {
			return errors.New("网卡上游 DNS 地址无效")
		}
		if upstream.Unmap() == bind || upstream.IsLoopback() {
			return errors.New("上游 DNS 指向本机，请恢复网卡 DNS 或配置自定义上游 DNS 以避免解析回环")
		}
	}
	return nil
}

// Scope ownership to this executable and bind rules to the helper PID. A later
// session repairs orphaned rules only when that exact executable is no longer
// running at the recorded PID.
func firewallOwner(exe string) string {
	hash := sha256.Sum256([]byte(strings.ToLower(filepath.Clean(exe))))
	return "NikkeHostsStudio-LAN-" + hex.EncodeToString(hash[:8]) + "-"
}

func cleanupStaleFirewall(ctx context.Context) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	prefix := firewallOwner(exe)
	script := `$prefix=$env:NIKKE_FW_PREFIX; $exe=$env:NIKKE_FW_EXE; foreach ($rule in @(Get-NetFirewallRule -Name ($prefix+'*') -ErrorAction SilentlyContinue)) { if (-not $rule.Name.StartsWith($prefix)) { continue }; $rest=$rule.Name.Substring($prefix.Length); $pidText=$rest.Split('-')[0]; $parsedPid=0; if (-not [int]::TryParse($pidText, [ref]$parsedPid) -or $parsedPid -le 0) { continue }; $owner=Get-Process -Id $parsedPid -ErrorAction SilentlyContinue; if (!$owner -or $owner.Path -ne $exe) { $rule | Remove-NetFirewallRule } }`
	_, err = powershellWithEnv(ctx, script, map[string]string{
		"NIKKE_FW_PREFIX": prefix,
		"NIKKE_FW_EXE":    exe,
	})
	return err
}

// diagnosePort53Conflict inspects Windows TCP/UDP tables via iphlpapi.dll to identify
// which process is already bound to port 53 on the target IP or 0.0.0.0.
func diagnosePort53Conflict(targetIP string) string {
	pid := findPort53OwnerPID(targetIP)
	if pid == 0 {
		return ""
	}
	if p, err := processInfo(pid); err == nil && p.Name != "" {
		lower := strings.ToLower(p.Name)
		extra := ""
		if lower == "svchost.exe" {
			extra = "（可能为 Windows 移动热点 / ICS 共享服务 SharedAccess）"
		}
		return fmt.Sprintf("占用进程: %s (PID %d)%s", p.Name, pid, extra)
	}
	return fmt.Sprintf("占用进程 PID %d", pid)
}

type mibTCPRowOwnerPID struct {
	State      uint32
	LocalAddr  uint32
	LocalPort  uint32
	RemoteAddr uint32
	RemotePort uint32
	OwningPid  uint32
}

type mibUDPRowOwnerPID struct {
	LocalAddr uint32
	LocalPort uint32
	OwningPid uint32
}

func ipMatchesPort53(rawAddr uint32, targetIP string) bool {
	if rawAddr == 0 {
		return true // 0.0.0.0 wildcard
	}
	var b [4]byte
	binary.LittleEndian.PutUint32(b[:], rawAddr)
	return netip.AddrFrom4(b).String() == targetIP
}

func networkPort(raw uint32) uint16 {
	return uint16((raw&0xFF)<<8 | (raw>>8)&0xFF)
}

func findPort53OwnerPID(targetIP string) uint32 {
	iphlpapi := windows.NewLazySystemDLL("iphlpapi.dll")
	getTCP := iphlpapi.NewProc("GetExtendedTcpTable")
	getUDP := iphlpapi.NewProc("GetExtendedUdpTable")
	const (
		afInet                  = 2
		tcpTableOwnerPIDListner = 3
		udpTableOwnerPID        = 1
	)
	if pid := scanTCPPort53(getTCP, afInet, tcpTableOwnerPIDListner, targetIP); pid != 0 {
		return pid
	}
	return scanUDPPort53(getUDP, afInet, udpTableOwnerPID, targetIP)
}

func scanTCPPort53(proc *windows.LazyProc, af, class uint32, targetIP string) uint32 {
	var size uint32
	r, _, _ := proc.Call(0, uintptr(unsafe.Pointer(&size)), 0, uintptr(af), uintptr(class), 0)
	if r != uintptr(windows.ERROR_INSUFFICIENT_BUFFER) || size < 4 {
		return 0
	}
	buf := make([]byte, size)
	r, _, _ = proc.Call(uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size)), 0, uintptr(af), uintptr(class), 0)
	if r != 0 {
		return 0
	}
	count := binary.LittleEndian.Uint32(buf[:4])
	rowSize := unsafe.Sizeof(mibTCPRowOwnerPID{})
	for i := uint32(0); i < count; i++ {
		off := 4 + uintptr(i)*rowSize
		if off+rowSize > uintptr(len(buf)) {
			break
		}
		row := (*mibTCPRowOwnerPID)(unsafe.Pointer(&buf[off]))
		if networkPort(row.LocalPort) == 53 && ipMatchesPort53(row.LocalAddr, targetIP) {
			return row.OwningPid
		}
	}
	return 0
}

func scanUDPPort53(proc *windows.LazyProc, af, class uint32, targetIP string) uint32 {
	var size uint32
	r, _, _ := proc.Call(0, uintptr(unsafe.Pointer(&size)), 0, uintptr(af), uintptr(class), 0)
	if r != uintptr(windows.ERROR_INSUFFICIENT_BUFFER) || size < 4 {
		return 0
	}
	buf := make([]byte, size)
	r, _, _ = proc.Call(uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size)), 0, uintptr(af), uintptr(class), 0)
	if r != 0 {
		return 0
	}
	count := binary.LittleEndian.Uint32(buf[:4])
	rowSize := unsafe.Sizeof(mibUDPRowOwnerPID{})
	for i := uint32(0); i < count; i++ {
		off := 4 + uintptr(i)*rowSize
		if off+rowSize > uintptr(len(buf)) {
			break
		}
		row := (*mibUDPRowOwnerPID)(unsafe.Pointer(&buf[off]))
		if networkPort(row.LocalPort) == 53 && ipMatchesPort53(row.LocalAddr, targetIP) {
			return row.OwningPid
		}
	}
	return 0
}
