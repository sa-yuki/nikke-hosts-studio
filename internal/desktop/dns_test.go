package desktop

import (
	"context"
	"fmt"
	"net"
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
