package mobile

import (
	"encoding/json"
	"strings"
	"sync"
	"testing"
)

type recordSink struct {
	mu     sync.Mutex
	events []string
	data   []string
}

func (r *recordSink) OnEvent(event string, dataJSON string) {
	r.mu.Lock()
	r.events = append(r.events, event)
	r.data = append(r.data, dataJSON)
	r.mu.Unlock()
}

func TestCallVersionAndUnknown(t *testing.T) {
	e := NewEngine(t.TempDir())
	defer e.Close()

	out, err := e.Call("Version", "")
	if err != nil {
		t.Fatalf("Version: %v", err)
	}
	var v struct {
		Version string `json:"version"`
	}
	if err := json.Unmarshal([]byte(out), &v); err != nil || v.Version == "" {
		t.Fatalf("unexpected version payload: %q (%v)", out, err)
	}

	if _, err := e.Call("NoSuchMethod", "{}"); err == nil {
		t.Fatal("unknown method should fail")
	}
}

func TestHostsMethodsRejectedOnMobile(t *testing.T) {
	e := NewEngine(t.TempDir())
	defer e.Close()

	for _, method := range []string{"Apply", "Restore", "ClearHosts", "PreviewBackup", "ApplyMapping"} {
		if _, err := e.Call(method, "{}"); err == nil || !strings.Contains(err.Error(), "加速规则") {
			t.Errorf("%s should be rejected with guidance, got %v", method, err)
		}
	}
	if _, err := e.Call("OpenDataDir", ""); err == nil {
		t.Error("OpenDataDir should be rejected on mobile")
	}
}

func TestSaveModeValidation(t *testing.T) {
	e := NewEngine(t.TempDir())
	defer e.Close()

	if _, err := e.Call("SaveMode", `{"mode":"bogus"}`); err == nil {
		t.Error("invalid mode should fail")
	}
	if _, err := e.Call("SaveMode", ``); err == nil {
		t.Error("empty payload should fail")
	}
	if _, err := e.Call("SaveMode", `{"mode":123}`); err == nil {
		t.Error("non-string mode should fail")
	}
}

func TestDecodeStringField(t *testing.T) {
	cases := []struct {
		in   string
		want string
		ok   bool
	}{
		{`{"mode":"auto"}`, "auto", true},
		{`"auto"`, "auto", true},
		{`{"mode":" ipv6 "}`, "ipv6", true},
		{`{"mode":""}`, "", false},
		{`{"other":"auto"}`, "", false},
		{`""`, "", false},
		{`{bad`, "", false},
	}
	for _, c := range cases {
		got, err := decodeStringField(c.in, "mode")
		if c.ok && (err != nil || got != c.want) {
			t.Errorf("decodeStringField(%q) = %q, %v; want %q", c.in, got, err, c.want)
		}
		if !c.ok && err == nil {
			t.Errorf("decodeStringField(%q) should fail, got %q", c.in, got)
		}
	}
}

func TestScanAndParamsValidation(t *testing.T) {
	e := NewEngine(t.TempDir())
	defer e.Close()

	if _, err := e.Call("Scan", `{bad`); err == nil {
		t.Error("malformed Scan payload should fail")
	}
	if _, err := e.Call("Scan", ""); err == nil {
		t.Error("empty Scan payload should fail")
	}
	if _, err := e.Call("TestDNS", `{"family":5}`); err == nil {
		t.Error("TestDNS family must be 4 or 6")
	}
	if _, err := e.Call("RemoveV6Seed", `{"domain":"nikke-jp.com"}`); err == nil {
		t.Error("RemoveV6Seed without ip should fail")
	}
}

func TestCancel(t *testing.T) {
	e := NewEngine(t.TempDir())
	defer e.Close()

	out, err := e.Call("Cancel", "")
	if err != nil || out != "{}" {
		t.Fatalf("Cancel = %q, %v; want {} nil", out, err)
	}
}

func TestNewEngineUsesBaseDir(t *testing.T) {
	dir := t.TempDir()
	e := NewEngine(dir)
	defer e.Close()

	p := e.core.Paths()
	if p.Base != dir {
		t.Errorf("base = %q; want %q", p.Base, dir)
	}
	if !strings.HasPrefix(p.Recommended, dir) || !strings.HasPrefix(p.ConfigFile, dir) {
		t.Errorf("paths should live under base dir: %+v", p)
	}
	if p.Hosts == "" || !strings.HasPrefix(p.Hosts, dir) {
		t.Errorf("hosts placeholder should stay inside base dir, got %q", p.Hosts)
	}
}

func TestEventSinkAndClose(t *testing.T) {
	e := NewEngine(t.TempDir())
	sink := &recordSink{}
	e.SetSink(sink)

	e.emit("engine:log", "hello")
	e.emit("engine:progress", map[string]any{"percent": 42})

	sink.mu.Lock()
	defer sink.mu.Unlock()
	if len(sink.events) != 2 || sink.events[0] != "engine:log" || sink.events[1] != "engine:progress" {
		t.Fatalf("unexpected events: %v", sink.events)
	}
	if sink.data[0] != `"hello"` {
		t.Errorf("string payload should be valid JSON, got %q", sink.data[0])
	}
	var progress map[string]any
	if err := json.Unmarshal([]byte(sink.data[1]), &progress); err != nil || progress["percent"] != float64(42) {
		t.Errorf("progress payload = %q (%v)", sink.data[1], err)
	}

	// Close 后不再回调。
	sink.mu.Unlock()
	e.Close()
	sink.mu.Lock()
	before := len(sink.events)
	e.emit("engine:log", "after-close")
	if len(sink.events) != before {
		t.Errorf("emit after Close should be dropped")
	}
}

func TestEventSinkNilSafe(t *testing.T) {
	e := NewEngine(t.TempDir())
	defer e.Close()
	e.emit("engine:log", "no sink") // 不应 panic
}
