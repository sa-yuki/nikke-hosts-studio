package desktop

import (
	"context"
	"fmt"
	"net"
	"sync/atomic"
	"testing"
	"time"

	"github.com/miekg/dns"
)

func testDNS(t *testing.T) *dnsService {
	t.Helper()
	s := newDNSService(context.Background(), Adapter{IP: "127.0.0.1", Prefix: "127.0.0.0/8"}, SnapshotFromText("43.174.12.42 nikke-jp.com\n"))
	if err := s.start(0); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(s.close)
	return s
}

func TestDNSIPv6TruncationAndSourceRestriction(t *testing.T) {
	s := testDNS(t)
	var hosts string
	for i := 1; i <= 48; i++ {
		hosts += fmt.Sprintf("2606:4700:4700::%x nikke-jp.com\n", i)
	}
	if err := s.reload(SnapshotFromText(hosts)); err != nil {
		t.Fatal(err)
	}
	udp := ask(t, "udp", s.tcp.Listener.Addr().String(), "nikke-jp.com.", dns.TypeAAAA)
	if !udp.Truncated {
		t.Fatal("oversized UDP response should advertise truncation")
	}
	tcp := ask(t, "tcp", s.tcp.Listener.Addr().String(), "nikke-jp.com.", dns.TypeAAAA)
	if tcp.Truncated || len(tcp.Answer) != 48 {
		t.Fatalf("TCP should return all answers %v", tcp)
	}
	s.close()
	denied := newDNSService(context.Background(), Adapter{IP: "127.0.0.1", Prefix: "192.168.1.0/24"}, SnapshotFromText("43.174.12.42 nikke-jp.com"))
	if err := denied.start(0); err != nil {
		t.Fatal(err)
	}
	defer denied.close()
	reply := ask(t, "udp", denied.tcp.Listener.Addr().String(), "nikke-jp.com.", dns.TypeA)
	if reply.Rcode != dns.RcodeRefused {
		t.Fatal("source outside the selected subnet was allowed")
	}
}

func TestDNSClassAndReflectedUpstream(t *testing.T) {
	s := testDNS(t)
	req := new(dns.Msg)
	req.SetQuestion("nikke-jp.com.", dns.TypeA)
	req.Question[0].Qclass = dns.ClassCHAOS
	reply, kind, _ := s.reply(context.Background(), req)
	if reply.Rcode != dns.RcodeRefused || kind != "failed" {
		t.Fatal("non-IN query unexpectedly served")
	}
	req.SetQuestion("ordinary.example.", dns.TypeA)
	reply, kind, _ = s.reply(context.Background(), req)
	if reply.Rcode != dns.RcodeServerFailure || kind != "failed" {
		t.Fatal("missing upstream should return failure")
	}
	// A router accidentally forwarding requests back to us cannot recurse.
	s.upstream = []string{s.tcp.Listener.Addr().String()}
	start := time.Now()
	reply = ask(t, "udp", s.tcp.Listener.Addr().String(), "ordinary.example.", dns.TypeA)
	if reply.Rcode != dns.RcodeServerFailure || time.Since(start) > time.Second {
		t.Fatal("reflected upstream did not fail promptly")
	}
}

func TestDNSLocalEDNSResponse(t *testing.T) {
	s := testDNS(t)
	req := new(dns.Msg)
	req.SetQuestion("nikke-jp.com.", dns.TypeA)
	req.SetEdns0(4096, true)
	reply, kind, _ := s.reply(context.Background(), req)
	if kind != "address" || reply.IsEdns0() == nil || reply.IsEdns0().UDPSize() != 1232 || !reply.IsEdns0().Do() || reply.AuthenticatedData {
		t.Fatalf("local EDNS response %v", reply)
	}
	req.IsEdns0().SetVersion(1)
	reply, kind, _ = s.reply(context.Background(), req)
	if kind != "failed" || reply.Rcode != dns.RcodeBadVers || reply.IsEdns0().Version() != 0 {
		t.Fatalf("unknown EDNS version %v", reply)
	}
}
func ask(t *testing.T, network, address, name string, qtype uint16) *dns.Msg {
	t.Helper()
	req := new(dns.Msg)
	req.SetQuestion(name, qtype)
	client := dns.Client{Net: network, Timeout: time.Second}
	reply, _, err := client.Exchange(req, address)
	if err != nil {
		t.Fatal(err)
	}
	return reply
}
func TestDNSBothTransportsAndSnapshotReload(t *testing.T) {
	s := testDNS(t)
	addr := s.tcp.Listener.Addr().String()
	for _, network := range []string{"udp", "tcp"} {
		reply := ask(t, network, addr, "nikke-jp.com.", dns.TypeA)
		if reply.Rcode != dns.RcodeSuccess || len(reply.Answer) != 1 {
			t.Fatalf("%s reply %v", network, reply)
		}
		reply = ask(t, network, addr, "nikke-jp.com.", dns.TypeAAAA)
		if reply.Rcode != dns.RcodeSuccess || len(reply.Answer) != 0 {
			t.Fatal("missing family must be empty NOERROR")
		}
		reply = ask(t, network, addr, "nikke-jp.com.", dns.TypeHTTPS)
		if len(reply.Answer) != 0 {
			t.Fatal("HTTPS hints must not bypass pinned mappings")
		}
	}
	if err := s.reload(SnapshotFromText("43.174.12.43 nikke-jp.com\n")); err != nil {
		t.Fatal(err)
	}
	reply := ask(t, "udp", addr, "nikke-jp.com.", dns.TypeA)
	if reply.Answer[0].(*dns.A).A.String() != "43.174.12.43" {
		t.Fatal("reload did not publish snapshot")
	}
	if err := s.reload(SnapshotFromText("")); err == nil {
		t.Fatal("empty snapshot accepted")
	}
	reply = ask(t, "udp", addr, "nikke-jp.com.", dns.TypeA)
	if reply.Answer[0].(*dns.A).A.String() != "43.174.12.43" {
		t.Fatal("invalid reload changed active rules")
	}
}
func TestDNSForwardingTCPFallbackAndNoHistory(t *testing.T) {
	s := testDNS(t)
	udpHandler := dns.HandlerFunc(func(w dns.ResponseWriter, q *dns.Msg) {
		r := new(dns.Msg)
		r.SetReply(q)
		r.Truncated = true
		_ = w.WriteMsg(r)
	})
	tcpHandler := dns.HandlerFunc(func(w dns.ResponseWriter, q *dns.Msg) {
		r := new(dns.Msg)
		r.SetReply(q)
		r.Rcode = dns.RcodeNameError
		_ = w.WriteMsg(r)
	})
	tcp, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	udp, err := net.ListenPacket("udp4", tcp.Addr().String())
	if err != nil {
		tcp.Close()
		t.Fatal(err)
	}
	ready := make(chan struct{}, 2)
	tcpServer := &dns.Server{Listener: tcp, Handler: tcpHandler, NotifyStartedFunc: func() { ready <- struct{}{} }}
	udpServer := &dns.Server{PacketConn: udp, Handler: udpHandler, NotifyStartedFunc: func() { ready <- struct{}{} }}
	go tcpServer.ActivateAndServe()
	go udpServer.ActivateAndServe()
	for i := 0; i < 2; i++ {
		select {
		case <-ready:
		case <-time.After(time.Second):
			t.Fatal("upstream test server did not start")
		}
	}
	t.Cleanup(func() { tcpServer.Shutdown(); udpServer.Shutdown(); tcp.Close(); udp.Close() })
	s.upstream = []string{tcp.Addr().String()}
	reply := ask(t, "udp", s.tcp.Listener.Addr().String(), "ordinary.example.", dns.TypeA)
	if reply.Rcode != dns.RcodeNameError {
		t.Fatalf("NXDOMAIN not preserved %v", reply)
	}
	// Handler updates run immediately after response send; wait for the accounting.
	deadline := time.Now().Add(time.Second)
	for s.state().Forwarded == 0 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	state := s.state()
	if state.Forwarded != 1 || len(state.Clients) != 1 || state.Clients[0].LastDomain != "" {
		t.Fatalf("ordinary browsing history leaked: %#v", state)
	}
}
func TestDNSFailedStartReleasesTCP(t *testing.T) {
	reserved, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	udp, err := net.ListenPacket("udp4", reserved.Addr().String())
	if err != nil {
		reserved.Close()
		t.Fatal(err)
	}
	reserved.Close()
	defer udp.Close()
	s := newDNSService(context.Background(), Adapter{IP: "127.0.0.1", Prefix: "127.0.0.0/8"}, SnapshotFromText("43.174.12.42 nikke-jp.com"))
	port := udp.LocalAddr().(*net.UDPAddr).Port
	if s.start(port) == nil {
		t.Fatal("UDP conflict should fail startup")
	}
	listener, err := net.Listen("tcp4", udp.LocalAddr().String())
	if err != nil {
		t.Fatalf("TCP leaked after startup failure: %v", err)
	}
	listener.Close()
	s.close()
}

func startMockUDPUpstream(t *testing.T, handler dns.HandlerFunc) string {
	t.Helper()
	udp, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ready := make(chan struct{}, 1)
	srv := &dns.Server{PacketConn: udp, Handler: handler, NotifyStartedFunc: func() { ready <- struct{}{} }}
	go srv.ActivateAndServe()
	select {
	case <-ready:
	case <-time.After(time.Second):
		t.Fatal("mock upstream did not start")
	}
	t.Cleanup(func() { srv.Shutdown(); udp.Close() })
	return udp.LocalAddr().String()
}

func TestDNSLocalFastPathNotBlockedBySaturatedSlots(t *testing.T) {
	s := testDNS(t)
	addr := s.tcp.Listener.Addr().String()
	// Saturate all 64 upstream forwarding slots.
	for i := 0; i < cap(s.slots); i++ {
		s.slots <- struct{}{}
	}
	defer func() {
		for i := 0; i < cap(s.slots); i++ {
			<-s.slots
		}
	}()

	// Local pinned rule must still succeed immediately via fast path.
	reply := ask(t, "udp", addr, "nikke-jp.com.", dns.TypeA)
	if reply.Rcode != dns.RcodeSuccess || len(reply.Answer) != 1 || reply.Answer[0].(*dns.A).A.String() != "43.174.12.42" {
		t.Fatalf("local fast path blocked by saturated slots: %v", reply)
	}

	// Uncached ordinary query should fail fast with SERVFAIL and record overload.
	overloaded := ask(t, "udp", addr, "ordinary.example.", dns.TypeA)
	if overloaded.Rcode != dns.RcodeServerFailure {
		t.Fatalf("expected SERVFAIL when slots saturated, got %v", overloaded)
	}
	deadline := time.Now().Add(time.Second)
	for (s.state().FailedOverload == 0 || len(s.state().RecentHits) == 0) && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	st := s.state()
	if st.FailedOverload != 1 {
		t.Fatalf("expected FailedOverload=1, got %#v", st)
	}
	if len(st.RecentHits) != 1 || st.RecentHits[0].Domain != "nikke-jp.com" || st.RecentHits[0].QType != "A" {
		t.Fatalf("expected pinned hit in RecentHits, got %#v", st.RecentHits)
	}
}

func TestDNSUpstreamEDNSClampAndCompress(t *testing.T) {
	s := testDNS(t)
	var seenUDPSize uint16
	upAddr := startMockUDPUpstream(t, func(w dns.ResponseWriter, q *dns.Msg) {
		if opt := q.IsEdns0(); opt != nil {
			seenUDPSize = opt.UDPSize()
		}
		r := new(dns.Msg)
		r.SetReply(q)
		r.Answer = append(r.Answer, &dns.A{
			Hdr: dns.RR_Header{Name: q.Question[0].Name, Rrtype: dns.TypeA, Class: dns.ClassINET, Ttl: 120},
			A:   net.ParseIP("93.184.216.34").To4(),
		})
		_ = w.WriteMsg(r)
	})
	s.setUpstreams([]string{upAddr})

	req := new(dns.Msg)
	req.SetQuestion("edns-clamp.example.", dns.TypeA)
	req.SetEdns0(4096, false)
	reply, kind, _ := s.reply(context.Background(), req)
	if kind != "forward" || reply.Rcode != dns.RcodeSuccess {
		t.Fatalf("unexpected reply kind=%s msg=%v", kind, reply)
	}
	if seenUDPSize == 0 || seenUDPSize > dnsMaxUDPSize {
		t.Fatalf("upstream EDNS0 UDPSize not clamped: got %d", seenUDPSize)
	}
	if !reply.Compress {
		t.Fatal("expected Compress=true on reply")
	}
}

func TestDNSReflectedLoopWithRewrittenID(t *testing.T) {
	s := testDNS(t)
	selfAddr := s.tcp.Listener.Addr().String()
	// Simulate a forwarding router on a distinct LAN IP (127.0.0.2) that rewrites
	// the DNS transaction ID and loops back to us.
	udp, err := net.ListenPacket("udp4", "127.0.0.2:0")
	if err != nil {
		t.Fatalf("failed to bind loopback router IP 127.0.0.2: %v", err)
	}
	ready := make(chan struct{}, 1)
	loopSrv := &dns.Server{
		PacketConn: udp,
		Handler: dns.HandlerFunc(func(w dns.ResponseWriter, q *dns.Msg) {
			fwd := q.Copy()
			fwd.Id = q.Id ^ 0x55AA // rewritten transaction ID
			dialer := &net.Dialer{
				LocalAddr: &net.UDPAddr{IP: net.ParseIP("127.0.0.2")},
				Timeout:   time.Second,
			}
			conn, err := dialer.Dial("udp4", selfAddr)
			if err != nil {
				r := new(dns.Msg)
				r.SetRcode(q, dns.RcodeServerFailure)
				_ = w.WriteMsg(r)
				return
			}
			defer conn.Close()
			dc := &dns.Conn{Conn: conn}
			_ = dc.SetDeadline(time.Now().Add(time.Second))
			if err := dc.WriteMsg(fwd); err != nil {
				r := new(dns.Msg)
				r.SetRcode(q, dns.RcodeServerFailure)
				_ = w.WriteMsg(r)
				return
			}
			res, err := dc.ReadMsg()
			if err != nil {
				r := new(dns.Msg)
				r.SetRcode(q, dns.RcodeServerFailure)
				_ = w.WriteMsg(r)
				return
			}
			res.Id = q.Id
			_ = w.WriteMsg(res)
		}),
		NotifyStartedFunc: func() { ready <- struct{}{} },
	}
	go loopSrv.ActivateAndServe()
	select {
	case <-ready:
	case <-time.After(time.Second):
		t.Fatal("loop router did not start")
	}
	t.Cleanup(func() { loopSrv.Shutdown(); udp.Close() })

	s.setUpstreams([]string{udp.LocalAddr().String()})
	start := time.Now()
	reply := ask(t, "udp", selfAddr, "loop-rewrite.example.", dns.TypeA)
	if reply.Rcode != dns.RcodeServerFailure || time.Since(start) > time.Second {
		t.Fatalf("router rewritten-ID loop did not fail fast: rcode=%v elapsed=%v", reply.Rcode, time.Since(start))
	}
	deadline := time.Now().Add(time.Second)
	for s.state().FailedReflected == 0 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	if s.state().FailedReflected == 0 {
		t.Fatalf("expected FailedReflected > 0, got %#v", s.state())
	}
}

func TestDNSCacheSingleflightAndPrivacy(t *testing.T) {
	s := testDNS(t)
	var calls atomic.Int64
	upAddr := startMockUDPUpstream(t, func(w dns.ResponseWriter, q *dns.Msg) {
		calls.Add(1)
		time.Sleep(60 * time.Millisecond)
		r := new(dns.Msg)
		r.SetReply(q)
		r.Answer = append(r.Answer, &dns.A{
			Hdr: dns.RR_Header{Name: q.Question[0].Name, Rrtype: dns.TypeA, Class: dns.ClassINET, Ttl: 120},
			A:   net.ParseIP("93.184.216.34").To4(),
		})
		_ = w.WriteMsg(r)
	})
	s.setUpstreams([]string{upAddr})
	addr := s.tcp.Listener.Addr().String()

	// Fire 5 concurrent identical queries -> singleflight deduplicates to 1 upstream call.
	errCh := make(chan error, 5)
	for i := 0; i < 5; i++ {
		go func() {
			req := new(dns.Msg)
			req.SetQuestion("cache-sf.example.", dns.TypeA)
			client := dns.Client{Net: "udp", Timeout: time.Second}
			res, _, err := client.Exchange(req, addr)
			if err != nil {
				errCh <- err
				return
			}
			if res.Rcode != dns.RcodeSuccess || len(res.Answer) != 1 {
				errCh <- fmt.Errorf("unexpected reply %v", res)
				return
			}
			errCh <- nil
		}()
	}
	for i := 0; i < 5; i++ {
		if err := <-errCh; err != nil {
			t.Fatal(err)
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("expected singleflight to coalesce 5 concurrent queries to 1 upstream call, got %d", calls.Load())
	}

	// Follow-up query must hit cache without calling upstream again.
	res := ask(t, "udp", addr, "cache-sf.example.", dns.TypeA)
	if res.Rcode != dns.RcodeSuccess || calls.Load() != 1 {
		t.Fatalf("expected cache hit without new upstream call: calls=%d res=%v", calls.Load(), res)
	}
	deadline := time.Now().Add(time.Second)
	for s.state().CacheHits == 0 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	st := s.state()
	if st.CacheHits == 0 {
		t.Fatalf("expected CacheHits > 0, got %#v", st)
	}
	if len(st.RecentHits) != 0 {
		t.Fatalf("ordinary forwarded domain leaked into RecentHits: %#v", st.RecentHits)
	}
}

func TestDNSUpstreamCooldownDemotion(t *testing.T) {
	s := testDNS(t)
	var deadCalls atomic.Int64
	dead := startMockUDPUpstream(t, func(w dns.ResponseWriter, q *dns.Msg) {
		deadCalls.Add(1)
		r := new(dns.Msg)
		r.SetRcode(q, dns.RcodeServerFailure)
		_ = w.WriteMsg(r)
	})
	healthy := startMockUDPUpstream(t, func(w dns.ResponseWriter, q *dns.Msg) {
		r := new(dns.Msg)
		r.SetReply(q)
		r.Answer = append(r.Answer, &dns.A{
			Hdr: dns.RR_Header{Name: q.Question[0].Name, Rrtype: dns.TypeA, Class: dns.ClassINET, Ttl: 60},
			A:   net.ParseIP("1.1.1.1").To4(),
		})
		_ = w.WriteMsg(r)
	})
	s.setUpstreams([]string{dead, healthy})
	addr := s.tcp.Listener.Addr().String()

	// First 2 distinct queries hit dead upstream and trigger cooldown (fails >= 2).
	_ = ask(t, "udp", addr, "fail1.example.", dns.TypeA)
	_ = ask(t, "udp", addr, "fail2.example.", dns.TypeA)
	before := deadCalls.Load()
	// Third query should skip cooled-down dead upstream and go directly to healthy.
	res := ask(t, "udp", addr, "fail3.example.", dns.TypeA)
	if res.Rcode != dns.RcodeSuccess || deadCalls.Load() != before {
		t.Fatalf("expected cooled-down primary upstream to be skipped: deadCalls %d -> %d, res=%v", before, deadCalls.Load(), res)
	}
}

func TestDNSSubnetRefusalRecordedAndProbeSelfClean(t *testing.T) {
	s := testDNS(t)
	if err := s.probeSelf(context.Background()); err != nil {
		t.Fatalf("probeSelf failed: %v", err)
	}
	st := s.state()
	if st.AddressAnswers != 0 || len(st.Clients) != 0 || len(st.RecentHits) != 0 {
		t.Fatalf("probeSelf polluted stats: %#v", st)
	}

	denied := newDNSService(context.Background(), Adapter{IP: "127.0.0.1", Prefix: "192.168.1.0/24"}, SnapshotFromText("43.174.12.42 nikke-jp.com"))
	if err := denied.start(0); err != nil {
		t.Fatal(err)
	}
	defer denied.close()
	reply := ask(t, "udp", denied.tcp.Listener.Addr().String(), "nikke-jp.com.", dns.TypeA)
	if reply.Rcode != dns.RcodeRefused {
		t.Fatalf("expected REFUSED, got %v", reply)
	}
	deadline := time.Now().Add(time.Second)
	for denied.state().RefusedSubnet == 0 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	ds := denied.state()
	if ds.RefusedSubnet != 1 || ds.LastRefusedIP != "127.0.0.1" {
		t.Fatalf("expected refused subnet count recorded, got %#v", ds)
	}
}
