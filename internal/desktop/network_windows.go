//go:build windows

package desktop

import (
	"context"
	"crypto/sha256"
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

func powershell(ctx context.Context, script string) ([]byte, error) {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return nil, err
	}
	cmd := exec.CommandContext(ctx, filepath.Join(system, "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $ErrorActionPreference='Stop'; "+script)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	out, err := cmd.CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("%w: %s", err, strings.TrimSpace(string(out)))
	}
	return out, nil
}
func ListAdapters() ([]Adapter, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	// Query physical adapters only: VPNs are not a sharing interface.
	// Avoid Get-NetIPConfiguration because its NetIPConfiguration.psm1 script
	// function lets $ErrorActionPreference='Stop' turn missing MSFT_NetIPInterface
	// objects (e.g. physical NICs bound to a Hyper-V vSwitch) into terminating errors.
	out, err := powershell(ctx, `$items=@(); foreach ($a in @(Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Where-Object Status -eq 'Up')) { try { $ips=@(Get-NetIPAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object {$_.IPAddress -notlike '169.254.*'}); if ($ips.Count -eq 0) { continue }; $private=$false; try { $private=@(Get-NetConnectionProfile -InterfaceIndex $a.ifIndex -ErrorAction SilentlyContinue | Where-Object NetworkCategory -eq 'Private').Count -gt 0 } catch {}; $dns=@(); try { $dns=@(Get-DnsClientServerAddress -InterfaceIndex $a.ifIndex -ErrorAction SilentlyContinue | ForEach-Object { $_.ServerAddresses } | Where-Object { $_ }) } catch {}; foreach ($ip in $ips) { $items+=@{id=([string]$a.InterfaceGuid)+'|'+$ip.IPAddress;index=[int]$a.ifIndex;name=[string]$a.Name;ip=[string]$ip.IPAddress;prefix=([string]$ip.IPAddress)+'/'+$ip.PrefixLength;private=$private;dns=@($dns)} } } catch { continue } }; ConvertTo-Json -Depth 5 -Compress -InputObject @($items)`)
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
		adapters[i].DNS = filterUpstreamDNS(adapters[i].DNS)
	}
	return adapters, nil
}

// verifyLiveAdapter checks that the selected adapter is still Up with the same IPv4,
// subnet prefix, and upstream DNS list using native Win32 GetAdaptersAddresses (no PowerShell spawn).
func verifyLiveAdapter(expected Adapter) error {
	const flags = windows.GAA_FLAG_INCLUDE_PREFIX
	size := uint32(16 * 1024)
	var buf []byte
	for i := 0; i < 4; i++ {
		buf = make([]byte, size)
		err := windows.GetAdaptersAddresses(windows.AF_UNSPEC, flags, 0, (*windows.IpAdapterAddresses)(unsafe.Pointer(&buf[0])), &size)
		if err == nil {
			break
		}
		if !errors.Is(err, windows.ERROR_BUFFER_OVERFLOW) {
			return err
		}
	}
	if len(buf) == 0 {
		return errors.New("读取网卡状态失败")
	}
	for aa := (*windows.IpAdapterAddresses)(unsafe.Pointer(&buf[0])); aa != nil; aa = aa.Next {
		if int(aa.IfIndex) != expected.Index {
			continue
		}
		if aa.OperStatus != windows.IfOperStatusUp {
			return errors.New("网卡已断开")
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
			return errors.New("网卡地址或子网已变化")
		}
		var rawDNS []string
		for da := aa.FirstDnsServerAddress; da != nil; da = da.Next {
			if addr, ok := sockaddrToAddr(da.Address.Sockaddr); ok {
				rawDNS = append(rawDNS, addr.String())
			}
		}
		dnsList := filterUpstreamDNS(rawDNS)
		if strings.Join(dnsList, ",") != strings.Join(expected.DNS, ",") {
			return errors.New("网卡上游 DNS 已变化")
		}
		return nil
	}
	return errors.New("所选网卡已离线")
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
	const flags = windows.GAA_FLAG_INCLUDE_PREFIX
	size := uint32(16 * 1024)
	var buf []byte
	for i := 0; i < 4; i++ {
		buf = make([]byte, size)
		err := windows.GetAdaptersAddresses(windows.AF_UNSPEC, flags, 0, (*windows.IpAdapterAddresses)(unsafe.Pointer(&buf[0])), &size)
		if err == nil {
			break
		}
		if !errors.Is(err, windows.ERROR_BUFFER_OVERFLOW) {
			return err
		}
	}
	if len(buf) == 0 {
		return errors.New("读取网卡状态失败")
	}
	for aa := (*windows.IpAdapterAddresses)(unsafe.Pointer(&buf[0])); aa != nil; aa = aa.Next {
		if int(aa.IfIndex) != expected.Index {
			continue
		}
		if aa.OperStatus != windows.IfOperStatusUp {
			return errors.New("网卡已断开")
		}
		for ua := aa.FirstUnicastAddress; ua != nil; ua = ua.Next {
			addr, ok := sockaddrToAddr(ua.Address.Sockaddr)
			if !ok || !addr.Is4() {
				continue
			}
			prefix := netip.PrefixFrom(addr, int(ua.OnLinkPrefixLength)).Masked().String()
			if addr.String() == expected.IP && prefix == expected.Prefix {
				return nil
			}
		}
		return errors.New("网卡地址或子网已变化")
	}
	return errors.New("所选网卡已离线")
}

func selectPrivateAdapter(id string) (Adapter, error) {
	adapters, err := ListAdapters()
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
	adapters, err := ListAdapters()
	if err != nil {
		return Adapter{}, err
	}
	for _, a := range adapters {
		if a.ID == id {
			if !a.Private {
				return Adapter{}, errors.New("请先在 Windows 中将可信的家庭网络设为专用网络")
			}
			if len(a.DNS) == 0 {
				return Adapter{}, errors.New("此网卡没有上游 DNS")
			}
			return a, nil
		}
	}
	return Adapter{}, errors.New("所选网卡已离线或地址已变化，请刷新")
}
func addFirewall(ctx context.Context, adapter Adapter, name string) (func() error, error) {
	exe, err := os.Executable()
	if err != nil {
		return nil, err
	}
	quote := func(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }
	cleanup := func() error {
		stop, finish := context.WithTimeout(context.Background(), 8*time.Second)
		defer finish()
		_, err := powershell(stop, "Get-NetFirewallRule -Name "+quote(name+"-*")+" -ErrorAction SilentlyContinue | Remove-NetFirewallRule")
		return err
	}
	script := "foreach ($proto in @('UDP','TCP')) { New-NetFirewallRule -Name (" + quote(name+"-") + "+$proto) -DisplayName 'NIKKE Hosts Studio LAN DNS' -Direction Inbound -Action Allow -Program " + quote(exe) + " -Profile Private -Protocol $proto -LocalPort 53 -LocalAddress " + quote(adapter.IP) + " -RemoteAddress " + quote(adapter.Prefix) + " -InterfaceAlias " + quote(adapter.Name) + " | Out-Null }"
	if _, err = powershell(ctx, script); err != nil {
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
	quote := func(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }
	cleanup := func() error {
		stop, finish := context.WithTimeout(context.Background(), 8*time.Second)
		defer finish()
		_, err := powershell(stop, "Get-NetFirewallRule -Name "+quote(name+"-*")+" -ErrorAction SilentlyContinue | Remove-NetFirewallRule")
		return err
	}
	script := "New-NetFirewallRule -Name " + quote(name+"-TCP") + " -DisplayName 'NIKKE Hosts Studio LAN Module' -Direction Inbound -Action Allow -Program " + quote(exe) + " -Profile Private -Protocol TCP -LocalPort " + strconv.Itoa(port) + " -LocalAddress " + quote(adapter.IP) + " -RemoteAddress " + quote(adapter.Prefix) + " -InterfaceAlias " + quote(adapter.Name) + " | Out-Null"
	if _, err = powershell(ctx, script); err != nil {
		err = errors.Join(err, cleanup())
		return nil, fmt.Errorf("设置局域网分发防火墙失败: %w", err)
	}
	return cleanup, nil
}
func verifyAdapterDNS(a Adapter) error {
	bind, err := netip.ParseAddr(a.IP)
	if err != nil || !bind.Is4() || bind.IsLoopback() || bind.IsUnspecified() || bind.IsMulticast() {
		return errors.New("所选网卡地址无效")
	}
	prefix, err := netip.ParsePrefix(a.Prefix)
	if err != nil || !prefix.Contains(bind) || prefix.Bits() == 0 {
		return errors.New("所选网卡子网无效")
	}
	for _, address := range a.DNS {
		upstream, err := netip.ParseAddr(address)
		if err != nil || upstream.IsUnspecified() || upstream.IsMulticast() {
			return errors.New("网卡上游 DNS 地址无效")
		}
		if upstream.Unmap() == bind || upstream.IsLoopback() {
			return errors.New("上游 DNS 指向本机，请先恢复网卡 DNS 以避免解析回环")
		}
	}
	if a.Index <= 0 {
		return errors.New("无效网卡索引 " + strconv.Itoa(a.Index))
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
	script := "$prefix='" + prefix + "'; $exe='" + strings.ReplaceAll(exe, "'", "''") + "'; foreach ($rule in @(Get-NetFirewallRule -Name ($prefix+'*') -ErrorAction SilentlyContinue)) { $rest=$rule.Name.Substring($prefix.Length); $pidText=$rest.Split('-')[0]; $owner=Get-Process -Id ([int]$pidText) -ErrorAction SilentlyContinue; if (!$owner -or $owner.Path -ne $exe) { $rule | Remove-NetFirewallRule } }"
	_, err = powershell(ctx, script)
	return err
}
