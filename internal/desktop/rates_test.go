package desktop

import (
	"testing"
	"time"
)

func TestRateAttributionAndIdleWindow(t *testing.T) {
	start := time.Unix(1000, 0)
	w := newRateWindow(start)
	w.setProcesses([]Process{{PID: 7, Name: "game", Role: "game"}, {PID: 8, Name: "launcher", Role: "launcher"}})
	for i := int64(1); i <= 3; i++ {
		w.add(receiveEvent{At: start.Add(time.Duration(i) * time.Second), PID: 7, IP: "43.174.12.42", Protocol: "tcp", Bytes: 1048576})
		w.add(receiveEvent{At: start.Add(time.Duration(i) * time.Second), PID: 8, IP: "8.8.8.8", Protocol: "tcp", Bytes: 524288})
		w.add(receiveEvent{At: start.Add(time.Duration(i) * time.Second), PID: 9, IP: "43.174.12.42", Protocol: "tcp", Bytes: 1048576})
	}
	frame := w.frame(start.Add(5*time.Second), 0)
	classifyRates(&frame, map[string]bool{"43.174.12.42": true})
	if frame.TotalBPS != 1572864 || frame.ConfiguredBPS != 1048576 || frame.OtherBPS != 524288 {
		t.Fatalf("incorrect totals %#v", frame)
	}
	if len(frame.Rates) != 2 {
		t.Fatalf("unrelated process counted: %#v", frame)
	}
	// The next window is healthy and idle.
	frame = w.frame(start.Add(9*time.Second), 0)
	if frame.TotalBPS != 0 || frame.Status != "running" {
		t.Fatalf("idle window %#v", frame)
	}
	frame = w.frame(start.Add(10*time.Second), 1)
	if frame.Status != "partial" {
		t.Fatal("lost events must not appear healthy")
	}
	w.setProcesses(nil)
	if w.frame(start.Add(11*time.Second), 1).Status != "no_process" {
		t.Fatal("missing process must not be idle")
	}
}
func TestPIDReuseExcludesOldBuckets(t *testing.T) {
	start := time.Unix(1000, 0)
	w := newRateWindow(start)
	w.setProcesses([]Process{{PID: 7, Created: "10"}})
	w.add(receiveEvent{At: start.Add(time.Second), PID: 7, IP: "43.174.12.42", Protocol: "tcp", Bytes: 100})
	w.setProcesses([]Process{{PID: 7, Created: "20"}})
	if w.frame(start.Add(5*time.Second), 0).TotalBPS != 0 {
		t.Fatal("reused PID inherited earlier traffic")
	}
}
