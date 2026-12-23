package engine

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// probeWaitContext signals that a request reached the shared-flight select.
// This lets cancellation tests exercise waiting, rather than canceling before entry.
type probeWaitContext struct {
	context.Context
	waited chan struct{}
	once   sync.Once
}

func (c *probeWaitContext) Done() <-chan struct{} {
	c.once.Do(func() { close(c.waited) })
	return c.Context.Done()
}

func waitForProbeWait(t *testing.T, ctx *probeWaitContext) {
	t.Helper()
	select {
	case <-ctx.waited:
	case <-time.After(time.Second):
		t.Fatal("request did not enter the shared-flight wait")
	}
}

func TestTCPSharedProbeAndCancelledWaiter(t *testing.T) {
	for _, full := range []bool{false, true} {
		t.Run(map[bool]string{false: "quick", true: "latency"}[full], func(t *testing.T) {
			e, _, _ := testEngine(t)
			started, release := make(chan struct{}), make(chan struct{})
			defer func() {
				select {
				case <-release:
				default:
					close(release)
				}
			}()
			var calls atomic.Int32
			e.tcpProbeFn = func(context.Context, string, bool) *int {
				if calls.Add(1) == 1 {
					close(started)
				}
				<-release
				v := 42
				return &v
			}
			probe := e.quickTCPContext
			if full {
				probe = e.tcpMsCachedContext
			}
			leader := make(chan *int, 1)
			go func() { leader <- probe(context.Background(), "1.1.1.1") }()
			<-started
			waiterCtx, cancel := context.WithCancel(context.Background())
			waiter := &probeWaitContext{Context: waiterCtx, waited: make(chan struct{})}
			cancelled := make(chan *int, 1)
			go func() { cancelled <- probe(waiter, "1.1.1.1") }()
			waitForProbeWait(t, waiter)
			cancel()
			select {
			case got := <-cancelled:
				if got != nil {
					t.Errorf("cancelled waiter got %v", *got)
				}
			case <-time.After(time.Second):
				t.Fatal("cancelled waiter did not return")
			}
			const n = 12
			results := make(chan *int, n)
			waiters := make([]*probeWaitContext, n)
			for i := 0; i < n; i++ {
				ctx := &probeWaitContext{Context: context.Background(), waited: make(chan struct{})}
				waiters[i] = ctx
				go func() { results <- probe(ctx, "1.1.1.1") }()
			}
			for _, waiter := range waiters {
				waitForProbeWait(t, waiter)
			}
			close(release)
			if got := <-leader; got == nil || *got != 42 {
				t.Fatalf("leader = %v", got)
			}
			for i := 0; i < n; i++ {
				if got := <-results; got == nil || *got != 42 {
					t.Fatalf("shared result = %v", got)
				}
			}
			if got := calls.Load(); got != 1 {
				t.Errorf("shared probe executed %d times, want 1", got)
			}
		})
	}
}

func TestTCPCancelledLeaderDoesNotPoisonCache(t *testing.T) {
	for _, full := range []bool{false, true} {
		t.Run(map[bool]string{false: "quick", true: "latency"}[full], func(t *testing.T) {
			e, _, _ := testEngine(t)
			started := make(chan struct{})
			var calls atomic.Int32
			e.tcpProbeFn = func(ctx context.Context, _ string, _ bool) *int {
				if calls.Add(1) == 1 {
					close(started)
					<-ctx.Done()
					return nil
				}
				v := 71
				return &v
			}
			probe := e.quickTCPContext
			if full {
				probe = e.tcpMsCachedContext
			}
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			leader, survivor := make(chan *int, 1), make(chan *int, 1)
			go func() { leader <- probe(ctx, "1.1.1.1") }()
			<-started
			waiter := &probeWaitContext{Context: context.Background(), waited: make(chan struct{})}
			go func() { survivor <- probe(waiter, "1.1.1.1") }()
			waitForProbeWait(t, waiter)
			cancel()
			if got := <-leader; got != nil {
				t.Errorf("cancelled leader = %v", got)
			}
			select {
			case got := <-survivor:
				if got == nil || *got != 71 {
					t.Fatalf("surviving waiter = %v", got)
				}
			case <-time.After(time.Second):
				t.Fatal("waiter did not retry cancelled leader")
			}
			if got := probe(context.Background(), "1.1.1.1"); got == nil || *got != 71 || calls.Load() != 2 {
				t.Fatalf("cancel poisoned cache: got=%v calls=%d", got, calls.Load())
			}
		})
	}
}

func TestPrepareDomainHonorsRequestedFamilies(t *testing.T) {
	for _, mode := range []string{"ipv4", "ipv6", "both", "auto"} {
		t.Run(mode, func(t *testing.T) {
			e, _, _ := testEngine(t)
			domain := "api.blablalink.com"
			v4, v6 := "1.1.1.1", "2606:4700:4700::1111"
			e.cache.dnsAll[dnsCacheKey(domain, 1)] = []string{v4}
			e.cache.dnsAll[dnsCacheKey(domain, 28)] = []string{v6}
			e.cache.sys[dnsCacheKey(domain, 4)] = []string{v4}
			e.cache.sys[dnsCacheKey(domain, 6)] = []string{v6}
			want4, want6 := scanFamilies(mode, true)
			p := e.prepareDomain(context.Background(), domain, want4, want6)
			if (len(p.dns4) > 0) != want4 || (len(p.sys4) > 0) != want4 || (len(p.dns6) > 0) != want6 || (len(p.sys6) > 0) != want6 {
				t.Fatalf("%s prepared unwanted family: %+v", mode, p)
			}
		})
	}
}

func TestScanDomainQuickModeAndFamilyFiltering(t *testing.T) {
	for _, speed := range []bool{false, true} {
		for _, mode := range []string{"ipv4", "ipv6"} {
			t.Run(mode+map[bool]string{false: "/quick", true: "/full"}[speed], func(t *testing.T) {
				e, _, _ := testEngine(t)
				item := Domain{Domain: "scan.example.com", Group: DomainGroupCore}
				v4, v6 := "1.1.1.1", "2606:4700:4700::1111"
				var quick, full atomic.Int32
				e.tcpProbeFn = func(_ context.Context, _ string, detailed bool) *int {
					if detailed {
						full.Add(1)
					} else {
						quick.Add(1)
					}
					v := 29
					return &v
				}
				for _, ip := range []string{v4, v6} {
					e.cache.cert[ip+"|"+item.Domain] = certEntry{at: time.Now(), cert: CertResult{OK: true, State: "ok", Text: "OK"}}
				}
				p := prepInfo{dns4: []string{v4}, dns6: []string{v6}, dynV4: []string{v4}, dynV6: []string{v6}}
				var log domainLog
				out := e.scanDomain(context.Background(), item, p, ScanRequest{Speed: speed}, mode, true, &log, func(string, string) {})
				if out.err != nil || out.info.TotalCandidates != 1 || len(out.info.Selected) != 1 {
					t.Fatalf("unexpected result: %+v", out)
				}
				wantIP := v4
				if mode == "ipv6" {
					wantIP = v6
				}
				if out.info.Selected[0] != wantIP || quick.Load() != 1 || (full.Load() > 0) != speed {
					t.Errorf("selected=%v quick=%d full=%d speed=%v", out.info.Selected, quick.Load(), full.Load(), speed)
				}
			})
		}
	}
}
