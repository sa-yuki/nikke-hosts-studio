package desktop

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"sort"
	"strconv"
	"sync"
	"sync/atomic"
	"time"

	"github.com/miekg/dns"
)

type pinnedRecord struct {
	v4 []net.IP
	v6 []net.IP
}

type dnsSnapshot struct {
	raw     Snapshot
	records map[string]pinnedRecord
}

func buildDNSSnapshot(snapshot Snapshot) *dnsSnapshot {
	records := make(map[string]pinnedRecord, snapshot.Domains)
	for _, entry := range snapshot.Entries {
		canon := dns.CanonicalName(entry.Domain)
		rec := records[canon]
		ip, err := netip.ParseAddr(entry.IP)
		if err == nil {
			ip = ip.Unmap()
			if ip.Is4() {
				rec.v4 = append(rec.v4, net.IP(ip.AsSlice()))
			} else if ip.Is6() {
				rec.v6 = append(rec.v6, net.IP(ip.AsSlice()))
			}
		}
		records[canon] = rec
	}
	return &dnsSnapshot{raw: snapshot, records: records}
}

type dnsService struct {
	ctx           context.Context
	cancel        context.CancelFunc
	snapshot      atomic.Pointer[dnsSnapshot]
	adapter       Adapter
	adapterPrefix netip.Prefix
	prefixValid   bool
	upstream      []string
	mu            sync.Mutex
	stats         SharingState
	slots         chan struct{}
	tcp           *dns.Server
	udp           *dns.Server
	done          chan error
	forwarding    sync.Map // upstream request identities, used to reject a reflected query
}

func newDNSService(ctx context.Context, adapter Adapter, snapshot Snapshot) *dnsService {
	ctx, cancel := context.WithCancel(ctx)
	prefix, err := netip.ParsePrefix(adapter.Prefix)
	s := &dnsService{
		ctx:           ctx,
		cancel:        cancel,
		adapter:       adapter,
		adapterPrefix: prefix,
		prefixValid:   err == nil,
		slots:         make(chan struct{}, 64),
		done:          make(chan error, 2),
	}
	s.snapshot.Store(buildDNSSnapshot(snapshot))
	s.stats = SharingState{Running: true, Status: "running", Adapter: adapter, Snapshot: snapshot, StartedAt: time.Now().UnixMilli(), Clients: []ClientStats{}}
	for _, ip := range adapter.DNS {
		s.upstream = append(s.upstream, net.JoinHostPort(ip, "53"))
	}
	return s
}
func (s *dnsService) reply(ctx context.Context, req *dns.Msg) (*dns.Msg, string, string) {
	res := new(dns.Msg)
	res.SetReply(req)
	res.RecursionAvailable = true
	if opt := req.IsEdns0(); opt != nil {
		size := opt.UDPSize()
		if size < 512 {
			size = 512
		}
		if size > 1232 {
			size = 1232
		}
		res.SetEdns0(size, opt.Do())
		if opt.Version() != 0 {
			res.Rcode = dns.RcodeBadVers
			return res, "failed", ""
		}
	}
	if req.Opcode != dns.OpcodeQuery || len(req.Question) != 1 {
		res.Rcode = dns.RcodeFormatError
		return res, "failed", ""
	}
	q := req.Question[0]
	if q.Qclass != dns.ClassINET {
		res.Rcode = dns.RcodeRefused
		return res, "failed", ""
	}
	snapshot := s.snapshot.Load()
	domain := dns.CanonicalName(q.Name)
	if rec, matched := snapshot.records[domain]; matched {
		h := dns.RR_Header{Name: q.Name, Rrtype: q.Qtype, Class: dns.ClassINET, Ttl: 60}
		if q.Qtype == dns.TypeA {
			for _, ip := range rec.v4 {
				res.Answer = append(res.Answer, &dns.A{Hdr: h, A: ip})
			}
		} else if q.Qtype == dns.TypeAAAA {
			for _, ip := range rec.v6 {
				res.Answer = append(res.Answer, &dns.AAAA{Hdr: h, AAAA: ip})
			}
		}
		// Every other RR type on a pinned hostname has no upstream address hints.
		if len(res.Answer) == 0 {
			return res, "empty", domain
		}
		return res, "address", domain
	}
	for _, upstream := range s.upstream {
		client := dns.Client{Net: "udp", Timeout: 1200 * time.Millisecond, UDPSize: 1232}
		copyReq := req.Copy()
		var key string
		for {
			copyReq.Id = dns.Id()
			key = fmt.Sprintf("%d|%d|%s", copyReq.Id, q.Qtype, domain)
			if _, exists := s.forwarding.LoadOrStore(key, true); !exists {
				break
			}
		}
		up, _, err := client.ExchangeContext(ctx, copyReq, upstream)
		if err == nil && up != nil && up.Truncated {
			client.Net = "tcp"
			up, _, err = client.ExchangeContext(ctx, copyReq, upstream)
		}
		s.forwarding.Delete(key)
		if err != nil || up == nil || !sameQuestion(copyReq, up) {
			continue
		}
		if up.Rcode == dns.RcodeServerFailure || up.Rcode == dns.RcodeRefused {
			continue
		}
		up.Id = req.Id
		return up, "forward", ""
	}
	res.Rcode = dns.RcodeServerFailure
	return res, "failed", ""
}
func sameQuestion(a, b *dns.Msg) bool {
	if len(a.Question) != 1 || len(b.Question) != 1 || !b.Response {
		return false
	}
	aq, bq := a.Question[0], b.Question[0]
	return a.Id == b.Id && aq.Qtype == bq.Qtype && aq.Qclass == bq.Qclass && dns.CanonicalName(aq.Name) == dns.CanonicalName(bq.Name)
}
func (s *dnsService) ServeDNS(w dns.ResponseWriter, req *dns.Msg) {
	host, _, err := net.SplitHostPort(w.RemoteAddr().String())
	addr, err2 := netip.ParseAddr(host)
	if err != nil || err2 != nil || !s.prefixValid || !s.adapterPrefix.Contains(addr.Unmap()) {
		res := new(dns.Msg)
		res.SetRcode(req, dns.RcodeRefused)
		_ = w.WriteMsg(res)
		return
	}
	if len(req.Question) == 1 {
		q := req.Question[0]
		key := fmt.Sprintf("%d|%d|%s", req.Id, q.Qtype, dns.CanonicalName(q.Name))
		upstreamSource := host == s.adapter.IP
		for _, upstream := range s.upstream {
			upstreamIP, _, err := net.SplitHostPort(upstream)
			if err == nil && host == upstreamIP {
				upstreamSource = true
				break
			}
		}
		if _, reflected := s.forwarding.Load(key); reflected && upstreamSource {
			res := new(dns.Msg)
			res.SetRcode(req, dns.RcodeServerFailure)
			_ = w.WriteMsg(res)
			s.count(addr.Unmap().String(), "failed", "")
			return
		}
	}
	var res *dns.Msg
	kind, domain := "failed", ""
	select {
	case s.slots <- struct{}{}:
		ctx, cancel := context.WithTimeout(s.ctx, 2500*time.Millisecond)
		res, kind, domain = s.reply(ctx, req)
		cancel()
		<-s.slots
	default:
		res = new(dns.Msg)
		res.SetRcode(req, dns.RcodeServerFailure)
	}
	if _, tcp := w.RemoteAddr().(*net.TCPAddr); !tcp {
		size := uint16(512)
		if opt := req.IsEdns0(); opt != nil {
			size = opt.UDPSize()
			if size > 1232 {
				size = 1232
			}
			if size < 512 {
				size = 512
			}
		}
		res.Truncate(int(size))
	}
	if err = w.WriteMsg(res); err != nil {
		kind = "failed"
	}
	s.count(addr.Unmap().String(), kind, domain)
}
func (s *dnsService) count(ip, kind, domain string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	i := -1
	for idx, c := range s.stats.Clients {
		if c.IP == ip {
			i = idx
			break
		}
	}
	if i < 0 {
		if len(s.stats.Clients) >= 64 { // bounded last-seen clients, global counters are retained
			oldest := 0
			for j, c := range s.stats.Clients {
				if c.LastSeen < s.stats.Clients[oldest].LastSeen {
					oldest = j
				}
			}
			s.stats.Clients = append(s.stats.Clients[:oldest], s.stats.Clients[oldest+1:]...)
		}
		s.stats.Clients = append(s.stats.Clients, ClientStats{IP: ip})
		i = len(s.stats.Clients) - 1
	}
	c := &s.stats.Clients[i]
	c.LastSeen = time.Now().UnixMilli()
	if domain != "" && (kind == "address" || kind == "empty") {
		c.LastDomain = domain
		c.LastHit = c.LastSeen
	}
	switch kind {
	case "address":
		s.stats.AddressAnswers++
		c.AddressAnswers++
	case "empty":
		s.stats.EmptyAnswers++
		c.EmptyAnswers++
	case "forward":
		s.stats.Forwarded++
		c.Forwarded++
	default:
		s.stats.Failed++
		c.Failed++
	}
}
func (s *dnsService) state() SharingState {
	s.mu.Lock()
	defer s.mu.Unlock()
	state := s.stats
	state.Snapshot = s.snapshot.Load().raw
	state.Clients = append([]ClientStats{}, state.Clients...)
	sort.Slice(state.Clients, func(i, j int) bool { return state.Clients[i].LastSeen > state.Clients[j].LastSeen })
	return state
}
func (s *dnsService) reload(snapshot Snapshot) error {
	if err := validateSnapshot(snapshot); err != nil {
		return err
	}
	s.snapshot.Store(buildDNSSnapshot(snapshot))
	return nil
}
func (s *dnsService) start(port int) error {
	if port < 0 || port > 65535 {
		return errors.New("无效 DNS 端口")
	}
	address := net.JoinHostPort(s.adapter.IP, strconv.Itoa(port))
	tcp, err := net.Listen("tcp4", address)
	if err != nil {
		return fmt.Errorf("DNS TCP 端口不可用: %w", err)
	}
	udp, err := net.ListenPacket("udp4", tcp.Addr().String())
	if err != nil {
		tcp.Close()
		return fmt.Errorf("DNS UDP 端口不可用: %w", err)
	}
	ready := make(chan struct{}, 2)
	handler := dns.HandlerFunc(s.ServeDNS)
	s.tcp = &dns.Server{Listener: &limitedListener{Listener: tcp, permits: make(chan struct{}, 32)}, Handler: handler, ReadTimeout: 3 * time.Second, WriteTimeout: 3 * time.Second, IdleTimeout: func() time.Duration { return 3 * time.Second }, MaxTCPQueries: 16, NotifyStartedFunc: func() { ready <- struct{}{} }}
	s.udp = &dns.Server{PacketConn: udp, Handler: handler, UDPSize: 1232, NotifyStartedFunc: func() { ready <- struct{}{} }}
	go func() { s.done <- s.tcp.ActivateAndServe() }()
	go func() { s.done <- s.udp.ActivateAndServe() }()
	for i := 0; i < 2; i++ {
		select {
		case <-ready:
		case err := <-s.done:
			s.close()
			return fmt.Errorf("DNS 监听启动失败: %v", err)
		case <-time.After(3 * time.Second):
			s.close()
			return errors.New("DNS 监听启动超时")
		}
	}
	return nil
}
func (s *dnsService) close() {
	s.cancel()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if s.tcp != nil {
		_ = s.tcp.ShutdownContext(ctx)
		if s.tcp.Listener != nil {
			_ = s.tcp.Listener.Close()
		}
	}
	if s.udp != nil {
		_ = s.udp.ShutdownContext(ctx)
		if s.udp.PacketConn != nil {
			_ = s.udp.PacketConn.Close()
		}
	}
}
func (s *dnsService) probeUpstream(ctx context.Context) error {
	req := new(dns.Msg)
	req.SetQuestion("example.com.", dns.TypeA)
	probe, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	res, kind, _ := s.reply(probe, req)
	if kind != "forward" || res.Rcode != dns.RcodeSuccess {
		return errors.New("网卡上游 DNS 无法解析普通域名，请先检查网络")
	}
	return nil
}
