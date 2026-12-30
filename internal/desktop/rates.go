package desktop

import (
	"net/netip"
	"sort"
	"strconv"
	"sync"
	"time"
)

type receiveEvent struct {
	At       time.Time
	PID      uint32
	Addr     netip.Addr
	IP       string // fallback for tests that construct events with string IPs
	Protocol string
	Bytes    uint32
}
type monitoredProcess struct {
	Process
	createdInt int64
}
type rateKey struct {
	pid      uint32
	created  string
	addr     netip.Addr
	protocol string
}
type rateBucket struct {
	second int64
	bytes  map[rateKey]uint64
}

// A bounded ring retains totals rather than individual network events.
type rateWindow struct {
	mu        sync.Mutex
	start     time.Time
	processes map[uint32]monitoredProcess
	buckets   [8]rateBucket
	lastLost  uint32
	lostAt    time.Time
}

func newRateWindow(start time.Time) *rateWindow {
	return &rateWindow{start: start, processes: make(map[uint32]monitoredProcess)}
}
func (r *rateWindow) setProcesses(list []Process) {
	r.mu.Lock()
	defer r.mu.Unlock()
	next := make(map[uint32]monitoredProcess, len(list))
	for _, p := range list {
		created, _ := strconv.ParseInt(p.Created, 10, 64)
		next[p.PID] = monitoredProcess{Process: p, createdInt: created}
	}
	r.processes = next
}
func (r *rateWindow) add(e receiveEvent) {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, ok := r.processes[e.PID]
	if !ok || e.Bytes == 0 || e.At.Before(r.start) {
		return
	}
	if p.createdInt != 0 && e.At.UnixNano()/100+116444736000000000 < p.createdInt {
		return
	}
	addr := e.Addr
	if !addr.IsValid() {
		parsed, err := netip.ParseAddr(e.IP)
		if err != nil {
			return
		}
		addr = parsed
	}
	addr = addr.Unmap()
	second := e.At.Unix()
	slot := int(second % int64(len(r.buckets)))
	if slot < 0 {
		return
	}
	bucket := &r.buckets[slot]
	if bucket.second != second {
		// Do not overwrite a newer bucket with an event delayed by an entire ring.
		if bucket.second > second {
			return
		}
		bucket.second = second
		bucket.bytes = make(map[rateKey]uint64)
	}
	key := rateKey{p.PID, p.Created, addr, e.Protocol}
	if _, exists := bucket.bytes[key]; !exists && len(bucket.bytes) >= 1024 {
		r.lostAt = time.Now()
		return
	}
	bucket.bytes[key] += uint64(e.Bytes)
}
func (r *rateWindow) frame(now time.Time, lost uint32) MonitorState {
	r.mu.Lock()
	defer r.mu.Unlock()
	state := MonitorState{Running: true, Status: "running", SampledAt: now.UnixMilli(), Processes: []Process{}, Rates: []Rate{}, LostEvents: lost}
	if lost != r.lastLost {
		r.lastLost = lost
		r.lostAt = now
	}
	if !r.lostAt.IsZero() && now.Sub(r.lostAt) < 5*time.Second {
		state.Status = "partial"
		state.Message = "采集丢失了事件，本次读数可能偏低"
	}
	for _, p := range r.processes {
		state.Processes = append(state.Processes, p.Process)
	}
	sort.Slice(state.Processes, func(i, j int) bool { return state.Processes[i].PID < state.Processes[j].PID })
	if len(state.Processes) == 0 {
		state.Status = "no_process"
		state.Message = "选定的进程当前未运行，等待相同程序重新启动"
		return state
	}
	// Leave one second for the real-time ETW buffer to arrive. Never count an
	// incomplete current second as a healthy zero.
	end := now.Unix() - 1
	begin := end - 3
	if begin < r.start.Unix()+1 {
		begin = r.start.Unix() + 1
	}
	if end <= begin {
		state.Status = "warming"
		state.Message = "正在收集完整采样窗口"
		return state
	}
	totals := make(map[rateKey]uint64)
	for _, bucket := range r.buckets {
		if bucket.second < begin || bucket.second >= end {
			continue
		}
		for key, n := range bucket.bytes {
			totals[key] += n
		}
	}
	seconds := float64(end - begin)
	for key, n := range totals {
		p, ok := r.processes[key.pid]
		if !ok || p.Created != key.created {
			continue
		}
		bps := float64(n) / seconds
		state.Rates = append(state.Rates, Rate{PID: p.PID, Name: p.Name, Role: p.Role, IP: key.addr.String(), Protocol: key.protocol, BPS: bps})
		state.TotalBPS += bps
		if p.Role == "launcher" {
			state.LauncherBPS += bps
		} else {
			state.GameBPS += bps
		}
	}
	sort.Slice(state.Rates, func(i, j int) bool {
		if state.Rates[i].BPS != state.Rates[j].BPS {
			return state.Rates[i].BPS > state.Rates[j].BPS
		}
		if state.Rates[i].IP != state.Rates[j].IP {
			return state.Rates[i].IP < state.Rates[j].IP
		}
		return state.Rates[i].PID < state.Rates[j].PID
	})
	return state
}
func classifyRates(state *MonitorState, entries map[string]bool) {
	state.ConfiguredBPS = 0
	state.OtherBPS = 0
	for _, r := range state.Rates {
		if entries[r.IP] {
			state.ConfiguredBPS += r.BPS
		} else {
			state.OtherBPS += r.BPS
		}
	}
}
