//go:build windows

package desktop

import (
	"encoding/binary"
	"errors"
	"net"
	"net/netip"
	"os"
	"sync"
	"syscall"
	"testing"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

func TestETWLayoutsAndReceiveOnly(t *testing.T) {
	if unsafe.Sizeof(traceProperties{}) != 120 || unsafe.Sizeof(eventHeader{}) != 80 || unsafe.Sizeof(eventRecord{}) != 112 || unsafe.Offsetof(traceLogfile{}.EventCallback) != 424 {
		t.Fatalf("Windows SDK layout mismatch properties=%d header=%d record=%d logfile=%d callback=%d", unsafe.Sizeof(traceProperties{}), unsafe.Sizeof(eventHeader{}), unsafe.Sizeof(eventRecord{}), unsafe.Sizeof(traceLogfile{}), unsafe.Offsetof(traceLogfile{}.EventCallback))
	}
	data := make([]byte, 32)
	binary.LittleEndian.PutUint32(data, 42)
	binary.LittleEndian.PutUint32(data[4:], 1024)
	copy(data[8:], []byte{192, 168, 1, 2})
	copy(data[12:], []byte{43, 174, 12, 42})
	stamp := int64(116444736000000000) + time.Now().UnixNano()/100
	e, ok := parseReceive(tcpGUID, 2, 11, data, stamp)
	if !ok || e.PID != 42 || e.Addr != netip.MustParseAddr("43.174.12.42") || e.Bytes != 1024 || e.Protocol != "tcp" {
		t.Fatalf("bad receive %#v %v", e, ok)
	}
	for _, opcode := range []uint8{10, 14, 18, 26, 30, 34} {
		if _, ok := parseReceive(tcpGUID, 2, opcode, data, stamp); ok {
			t.Fatalf("counted opcode %d", opcode)
		}
	}
}

// Explicit local transfer verification for an elevated test run. Normal tests
// neither request elevation nor open a listener on the LAN.
func TestElevatedETWLocalReceive(t *testing.T) {
	if !windows.GetCurrentProcessToken().IsElevated() {
		t.Skip("requires an already elevated test process")
	}
	p, err := processInfo(uint32(os.Getpid()))
	if err != nil {
		t.Fatal(err)
	}
	p.Role = "game"
	window := newRateWindow(time.Now())
	window.setProcesses([]Process{p})
	var mu sync.Mutex
	var received uint64
	guid, _ := windows.GenerateGUID()
	collector, err := startCollector("NikkeHostsStudio-test-"+guid.String(), func(e receiveEvent) {
		window.add(e)
		if e.PID == p.PID && e.Addr == netip.MustParseAddr("127.0.0.1") && e.Protocol == "tcp" {
			mu.Lock()
			received += uint64(e.Bytes)
			mu.Unlock()
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	defer collector.close()
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		chunk := make([]byte, 65536)
		for i := 0; i < 48; i++ {
			if _, err = conn.Write(chunk); err != nil {
				return
			}
			time.Sleep(70 * time.Millisecond)
		}
	}()
	conn, err := net.Dial("tcp4", listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(8 * time.Second))
	buf := make([]byte, 65536)
	var actual uint64
	for {
		n, err := conn.Read(buf)
		actual += uint64(n)
		if err != nil {
			break
		}
	}
	deadline := time.Now().Add(4 * time.Second)
	for time.Now().Before(deadline) {
		mu.Lock()
		count := received
		mu.Unlock()
		if count >= actual {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	mu.Lock()
	count := received
	mu.Unlock()
	if actual != 48*65536 || count < actual*85/100 || count > actual*115/100 {
		t.Fatalf("receive calibration actual=%d events=%d", actual, count)
	}
	if collector.unsupported.Load() != 0 || collector.queryLost() != 0 {
		t.Fatal("incomplete local trace")
	}
	t.Logf("local receive actual=%d ETW=%d", actual, count)
}

func TestUnprivilegedETWReturnsPermissionError(t *testing.T) {
	if windows.GetCurrentProcessToken().IsElevated() {
		t.Skip("non-elevated error path only")
	}
	guid, err := windows.GenerateGUID()
	if err != nil {
		t.Fatal(err)
	}
	c, err := startCollector("NikkeHostsStudio-test-"+guid.String(), func(receiveEvent) {})
	if err == nil {
		c.close()
		t.Fatal("unprivileged kernel collection unexpectedly succeeded")
	}
	if !errors.Is(err, syscall.Errno(5)) && !errors.Is(err, syscall.Errno(1314)) {
		t.Fatalf("unexpected permission error %v", err)
	}
}
