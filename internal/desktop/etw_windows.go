//go:build windows

package desktop

import (
	"encoding/binary"
	"fmt"
	"net/netip"
	"runtime"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var advapi = windows.NewLazySystemDLL("advapi32.dll")
var startTrace = advapi.NewProc("StartTraceW")
var controlTrace = advapi.NewProc("ControlTraceW")
var openTrace = advapi.NewProc("OpenTraceW")
var processTrace = advapi.NewProc("ProcessTrace")
var closeTrace = advapi.NewProc("CloseTrace")
var queryAllTraces = advapi.NewProc("QueryAllTracesW")

// These are the documented Windows SDK layouts, with natural pointer alignment.
// EVENT_TRACE_LOGFILEW is used only on the supported Windows amd64 build.
type wnodeHeader struct {
	BufferSize, ProviderID uint32
	HistoricalContext      uint64
	Timestamp              int64
	GUID                   windows.GUID
	ClientContext, Flags   uint32
}
type traceProperties struct {
	Wnode                                                                                         wnodeHeader
	BufferSize, MinimumBuffers, MaximumBuffers, MaximumFileSize                                   uint32
	LogFileMode, FlushTimer, EnableFlags, AgeLimit                                                uint32
	NumberOfBuffers, FreeBuffers, EventsLost, BuffersWritten, LogBuffersLost, RealTimeBuffersLost uint32
	LoggerThreadID                                                                                uintptr
	LogFileNameOffset, LoggerNameOffset                                                           uint32
}
type eventDescriptor struct {
	ID                              uint16
	Version, Channel, Level, Opcode uint8
	Task                            uint16
	Keyword                         uint64
}
type eventHeader struct {
	Size, HeaderType, Flags, EventProperty uint16
	ThreadID, ProcessID                    uint32
	Timestamp                              int64
	ProviderID                             windows.GUID
	Descriptor                             eventDescriptor
	Time                                   uint64
	ActivityID                             windows.GUID
}
type eventRecord struct {
	Header                      eventHeader
	BufferContext               uint32
	ExtendedCount, DataLength   uint16
	ExtendedData, Data, Context unsafe.Pointer
}
type legacyEvent struct {
	Header               [48]byte
	InstanceID, ParentID uint32
	ParentGUID           windows.GUID
	Data                 uintptr
	Length, Context      uint32
}
type timezoneInfo struct {
	Bias         int32
	StandardName [32]uint16
	StandardDate [8]uint16
	StandardBias int32
	DaylightName [32]uint16
	DaylightDate [8]uint16
	DaylightBias int32
}
type logfileHeader struct {
	BufferSize, Version, ProviderVersion, Processors uint32
	EndTime                                          int64
	Resolution, MaxSize, Mode, Buffers               uint32
	Instance                                         [16]byte
	LoggerName, FileName                             uintptr
	TimeZone                                         timezoneInfo
	BootTime, PerfFreq, StartTime                    int64
	Reserved, BuffersLost                            uint32
}
type traceLogfile struct {
	FileName, LoggerName           *uint16
	CurrentTime                    int64
	BuffersRead, Mode              uint32
	CurrentEvent                   legacyEvent
	Header                         logfileHeader
	BufferCallback                 uintptr
	BufferSize, Filled, EventsLost uint32
	EventCallback                  uintptr
	IsKernel                       uint32
	Context                        uintptr
}
type etwCollector struct {
	handle      uint64
	consumer    uint64
	name        []uint16
	buffer      []byte
	once        sync.Once
	done        chan error
	lost        atomic.Uint32
	unsupported atomic.Uint32
	closeErr    error
}

var tcpGUID = windows.GUID{Data1: 0x9a280ac0, Data2: 0xc8e0, Data3: 0x11d1, Data4: [8]byte{0x84, 0xe2, 0, 0xc0, 0x4f, 0xb9, 0x98, 0xa2}}
var udpGUID = windows.GUID{Data1: 0xbf3a50c5, Data2: 0xa9c9, Data3: 0x4988, Data4: [8]byte{0xa0, 0x05, 0x2d, 0xf0, 0xb7, 0xc8, 0x0f, 0x80}}

func parseReceive(guid windows.GUID, version, opcode uint8, data []byte, stamp int64) (receiveEvent, bool) {
	if guid != tcpGUID && guid != udpGUID {
		return receiveEvent{}, false
	}
	if opcode != 11 && opcode != 27 {
		return receiveEvent{}, false
	}
	// Supported modern classic TCP/IP schemas start with PID and packet size.
	if version < 1 || version > 2 {
		return receiveEvent{}, false
	}
	var remote netip.Addr
	if opcode == 11 {
		if len(data) < 20 {
			return receiveEvent{}, false
		}
		remote = netip.AddrFrom4([4]byte(data[12:16]))
	} else {
		if len(data) < 44 {
			return receiveEvent{}, false
		}
		remote = netip.AddrFrom16([16]byte(data[24:40])).Unmap()
	}
	protocol := "tcp"
	if guid == udpGUID {
		protocol = "udp"
	}
	return receiveEvent{At: time.Unix(0, (stamp-116444736000000000)*100), PID: binary.LittleEndian.Uint32(data[:4]), Bytes: binary.LittleEndian.Uint32(data[4:8]), Addr: remote, Protocol: protocol}, true
}
func startCollector(name string, callback func(receiveEvent)) (*etwCollector, error) {
	if runtime.GOARCH != "amd64" {
		return nil, fmt.Errorf("实时监测目前支持 Windows amd64")
	}
	c := &etwCollector{done: make(chan error, 1)}
	c.name, _ = windows.UTF16FromString(name)
	size := int(unsafe.Sizeof(traceProperties{}))
	c.buffer = make([]byte, size+len(c.name)*2)
	p := (*traceProperties)(unsafe.Pointer(&c.buffer[0]))
	p.Wnode.BufferSize = uint32(len(c.buffer))
	p.Wnode.GUID, _ = windows.GenerateGUID()
	p.Wnode.ClientContext = 1
	p.Wnode.Flags = 0x00020000 // WNODE_FLAG_TRACED_GUID
	p.BufferSize = 64
	p.MinimumBuffers = 16
	p.MaximumBuffers = 128
	p.LogFileMode = 0x100 | 0x02000000 // REAL_TIME | SYSTEM_LOGGER_MODE
	p.FlushTimer = 1
	p.EnableFlags = 0x00010000 // NETWORK_TCPIP
	p.LoggerNameOffset = uint32(size)
	status, _, _ := startTrace.Call(uintptr(unsafe.Pointer(&c.handle)), uintptr(unsafe.Pointer(&c.name[0])), uintptr(unsafe.Pointer(p)))
	if status != 0 {
		return nil, fmt.Errorf("启动系统网络采集失败: %w", syscall.Errno(status))
	}
	log := traceLogfile{LoggerName: &c.name[0], Mode: 0x100 | 0x10000000}
	log.EventCallback = syscall.NewCallback(func(record *eventRecord) uintptr {
		if record == nil || record.Data == nil {
			return 0
		}
		if e, ok := parseReceive(record.Header.ProviderID, record.Header.Descriptor.Version, record.Header.Descriptor.Opcode, unsafe.Slice((*byte)(record.Data), int(record.DataLength)), record.Header.Timestamp); ok {
			callback(e)
		} else if (record.Header.ProviderID == tcpGUID || record.Header.ProviderID == udpGUID) && (record.Header.Descriptor.Opcode == 11 || record.Header.Descriptor.Opcode == 27) {
			c.unsupported.Add(1)
		}
		return 0
	})
	log.BufferCallback = syscall.NewCallback(func(log *traceLogfile) uintptr {
		if log != nil {
			c.lost.Store(log.EventsLost)
		}
		return 1
	})
	consumer, _, err := openTrace.Call(uintptr(unsafe.Pointer(&log)))
	c.consumer = uint64(consumer)
	if consumer == ^uintptr(0) {
		c.close()
		return nil, fmt.Errorf("打开网络采集失败: %w", err)
	}
	go func() {
		status, _, _ := processTrace.Call(uintptr(unsafe.Pointer(&c.consumer)), 1, 0, 0)
		runtime.KeepAlive(log)
		if status != 0 && status != 1223 {
			c.done <- syscall.Errno(status)
		} else {
			c.done <- nil
		}
	}()
	return c, nil
}
func (c *etwCollector) queryLost() uint32 {
	if c.handle == 0 {
		return c.lost.Load()
	}
	buffer := append([]byte(nil), c.buffer...)
	p := (*traceProperties)(unsafe.Pointer(&buffer[0]))
	status, _, _ := controlTrace.Call(uintptr(c.handle), 0, uintptr(unsafe.Pointer(p)), 0)
	if status == 0 {
		return p.EventsLost + p.RealTimeBuffersLost
	}
	return c.lost.Load()
}
func (c *etwCollector) close() error {
	c.once.Do(func() {
		if c.handle != 0 {
			status, _, _ := controlTrace.Call(uintptr(c.handle), 0, uintptr(unsafe.Pointer(&c.buffer[0])), 1)
			if status != 0 && status != 234 && status != 4201 {
				c.closeErr = fmt.Errorf("清理网络采集失败: %w", syscall.Errno(status))
			}
		}
		if c.consumer != 0 && c.consumer != ^uint64(0) {
			closeTrace.Call(uintptr(c.consumer))
		}
	})
	return c.closeErr
}
