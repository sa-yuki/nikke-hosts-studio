package desktop

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/miekg/dns"
)

const (
	dnsMaxUDPSize      = 1232
	dnsMinCacheTTL     = 5 * time.Second
	dnsMaxCacheTTL     = 300 * time.Second
	dnsDefaultNegTTL   = 30 * time.Second
	dnsMaxCacheEntries = 1024
	dnsMaxRecentHits   = 40
	dnsUpstreamCoolOff = 15 * time.Second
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

type upstreamEndpoint struct {
	addr          string
	host          string
	port          string
	fails         int
	cooldownUntil time.Time
}

type dnsCacheEntry struct {
	msg       *dns.Msg
	storedAt  time.Time
	expiresAt time.Time
}

type dnsFlight struct {
	done chan struct{}
	msg  *dns.Msg
	kind string
}

type dnsService struct {
	ctx           context.Context
	cancel        context.CancelFunc
	snapshot      atomic.Pointer[dnsSnapshot]
	adapter       Adapter
	adapterPrefix netip.Prefix
	prefixValid   bool

	upMu           sync.Mutex
	upstreams      []*upstreamEndpoint
	upstream       []string // host:port list kept in sync for tests and stats
	upstreamIPs    []string
	customUpstream []string

	cacheMu sync.Mutex
	cache   map[string]dnsCacheEntry

	flightMu sync.Mutex
	flights  map[string]*dnsFlight

	mu         sync.Mutex
	stats      SharingState
	slots      chan struct{}
	tcp        *dns.Server
	udp        *dns.Server
	listenPort int
	probing    atomic.Bool
	done       chan error

	forwarding        sync.Map // exact id|qtype|domain in-flight upstream queries
	forwardingDomMu   sync.Mutex
	forwardingDomains map[string]int // qtype|domain refcount for router-rewritten ID loop detection
}

func newDNSService(ctx context.Context, adapter Adapter, snapshot Snapshot) *dnsService {
	return newDNSServiceWithOptions(ctx, adapter, snapshot, ModuleSourceHosts, nil)
}

func newDNSServiceWithOptions(ctx context.Context, adapter Adapter, snapshot Snapshot, source string, customUpstream []string) *dnsService {
	ctx, cancel := context.WithCancel(ctx)
	prefix, err := netip.ParsePrefix(adapter.Prefix)
	if source == "" {
		source = ModuleSourceHosts
	}
	s := &dnsService{
		ctx:               ctx,
		cancel:            cancel,
		adapter:           adapter,
		adapterPrefix:     prefix,
		prefixValid:       err == nil,
		cache:             make(map[string]dnsCacheEntry, 128),
		flights:           make(map[string]*dnsFlight),
		slots:             make(chan struct{}, 64),
		done:              make(chan error, 2),
		forwardingDomains: make(map[string]int),
	}
	s.snapshot.Store(buildDNSSnapshot(snapshot))
	effective := adapter.DNS
	if len(customUpstream) > 0 {
		s.customUpstream = append([]string{}, customUpstream...)
		effective = customUpstream
	}
	s.stats = SharingState{
		Running:        true,
		Status:         "running",
		Source:         source,
		Adapter:        adapter,
		CustomUpstream: append([]string{}, s.customUpstream...),
		Snapshot:       snapshot,
		StartedAt:      time.Now().UnixMilli(),
		Clients:        []ClientStats{},
		RecentHits:     []DNSHitRecord{},
	}
	s.setUpstreams(effective)
	return s
}

func (s *dnsService) setUpstreams(servers []string) {
	eps := make([]*upstreamEndpoint, 0, len(servers))
	addrs := make([]string, 0, len(servers))
	ips := make([]string, 0, len(servers))
	for _, raw := range servers {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		host, port, err := net.SplitHostPort(trimmed)
		addr := trimmed
		if err != nil {
			host = trimmed
			port = "53"
			addr = net.JoinHostPort(host, port)
		}
		eps = append(eps, &upstreamEndpoint{addr: addr, host: host, port: port})
		addrs = append(addrs, addr)
		ips = append(ips, host)
	}
	s.upMu.Lock()
	s.upstreams = eps
	s.upstream = addrs
	s.upstreamIPs = ips
	s.upMu.Unlock()

	s.mu.Lock()
	s.stats.Upstream = append([]string{}, ips...)
	s.mu.Unlock()
}

func (s *dnsService) syncManualUpstreamsLocked() {
	if len(s.upstream) == len(s.upstreams) {
		same := true
		for i := range s.upstream {
			if s.upstreams[i].addr != s.upstream[i] {
				same = false
				break
			}
		}
		if same {
			return
		}
	}
	eps := make([]*upstreamEndpoint, 0, len(s.upstream))
	ips := make([]string, 0, len(s.upstream))
	for _, addr := range s.upstream {
		host, port, err := net.SplitHostPort(addr)
		if err != nil {
			host = addr
			port = "53"
			addr = net.JoinHostPort(host, port)
		}
		eps = append(eps, &upstreamEndpoint{addr: addr, host: host, port: port})
		ips = append(ips, host)
	}
	s.upstreams = eps
	s.upstreamIPs = ips
}

func (s *dnsService) orderedUpstreams(now time.Time) []*upstreamEndpoint {
	s.upMu.Lock()
	defer s.upMu.Unlock()
	s.syncManualUpstreamsLocked()
	healthy := make([]*upstreamEndpoint, 0, len(s.upstreams))
	cooled := make([]*upstreamEndpoint, 0, len(s.upstreams))
	for _, ep := range s.upstreams {
		if ep.cooldownUntil.IsZero() || !now.Before(ep.cooldownUntil) {
			healthy = append(healthy, ep)
		} else {
			cooled = append(cooled, ep)
		}
	}
	return append(healthy, cooled...)
}

func (s *dnsService) markUpstreamOK(ep *upstreamEndpoint) {
	s.upMu.Lock()
	ep.fails = 0
	ep.cooldownUntil = time.Time{}
	s.upMu.Unlock()
}

func (s *dnsService) markUpstreamFail(ep *upstreamEndpoint, now time.Time) {
	s.upMu.Lock()
	ep.fails++
	if ep.fails >= 2 {
		ep.cooldownUntil = now.Add(dnsUpstreamCoolOff)
	}
	s.upMu.Unlock()
}

func (s *dnsService) upstreamSourceFlags(host string) (isUpstream bool, isSelfUpstream bool) {
	s.upMu.Lock()
	defer s.upMu.Unlock()
	s.syncManualUpstreamsLocked()
	listenPort := strconv.Itoa(s.listenPort)
	for _, ep := range s.upstreams {
		if host == ep.host {
			isUpstream = true
			if ep.host == s.adapter.IP && (s.listenPort == 0 || ep.port == listenPort) {
				isSelfUpstream = true
			}
		}
	}
	return isUpstream, isSelfUpstream
}

func (s *dnsService) isReflected(host string, req *dns.Msg) bool {
	if len(req.Question) != 1 {
		return false
	}
	q := req.Question[0]
	domain := dns.CanonicalName(q.Name)
	isUpstream, isSelfUpstream := s.upstreamSourceFlags(host)
	isAdapterIP := host == s.adapter.IP
	if !isUpstream && !isAdapterIP {
		return false
	}
	exactKey := fmt.Sprintf("%d|%d|%s", req.Id, q.Qtype, domain)
	if _, reflected := s.forwarding.Load(exactKey); reflected {
		return true
	}
	// Router / dnsmasq loops typically rewrite Transaction IDs while keeping
	// the source IP equal to the upstream server (or self when upstream points at our own listen port).
	if (isUpstream && !isAdapterIP) || isSelfUpstream {
		domKey := fmt.Sprintf("%d|%s", q.Qtype, domain)
		s.forwardingDomMu.Lock()
		inFlight := s.forwardingDomains[domKey] > 0
		s.forwardingDomMu.Unlock()
		if inFlight {
			return true
		}
	}
	return false
}

func applyClientEDNS(req, res *dns.Msg) {
	if opt := req.IsEdns0(); opt != nil {
		size := opt.UDPSize()
		if size < 512 {
			size = 512
		}
		if size > dnsMaxUDPSize {
			size = dnsMaxUDPSize
		}
		if resOpt := res.IsEdns0(); resOpt != nil {
			resOpt.SetUDPSize(size)
			if opt.Do() {
				resOpt.SetDo()
			}
		} else {
			res.SetEdns0(size, opt.Do())
		}
	} else {
		// Strip OPT records when the client did not advertise EDNS0.
		if len(res.Extra) > 0 {
			filtered := res.Extra[:0]
			for _, rr := range res.Extra {
				if rr.Header().Rrtype != dns.TypeOPT {
					filtered = append(filtered, rr)
				}
			}
			res.Extra = filtered
		}
	}
}

func clampUpstreamEDNS(req *dns.Msg) {
	if opt := req.IsEdns0(); opt != nil {
		size := opt.UDPSize()
		if size < 512 {
			size = 512
		}
		if size > dnsMaxUDPSize {
			size = dnsMaxUDPSize
		}
		opt.SetUDPSize(size)
	}
}

func cacheKeyFor(req *dns.Msg, q dns.Question, domain string) (string, bool) {
	if req.Opcode != dns.OpcodeQuery || len(req.Question) != 1 || q.Qclass != dns.ClassINET || !req.RecursionDesired {
		return "", false
	}
	doBit := false
	if opt := req.IsEdns0(); opt != nil {
		doBit = opt.Do()
	}
	return fmt.Sprintf("%d|%s|%t", q.Qtype, domain, doBit), true
}

func computeCacheTTL(msg *dns.Msg) time.Duration {
	if msg == nil || msg.Truncated {
		return 0
	}
	if msg.Rcode != dns.RcodeSuccess && msg.Rcode != dns.RcodeNameError {
		return 0
	}
	minTTL := uint32(0)
	found := false
	consider := func(rrs []dns.RR) {
		for _, rr := range rrs {
			hdr := rr.Header()
			if hdr == nil || hdr.Rrtype == dns.TypeOPT {
				continue
			}
			if !found || hdr.Ttl < minTTL {
				minTTL = hdr.Ttl
				found = true
			}
		}
	}
	consider(msg.Answer)
	if !found {
		consider(msg.Ns)
	}
	var ttl time.Duration
	if found {
		ttl = time.Duration(minTTL) * time.Second
	} else {
		ttl = dnsDefaultNegTTL
	}
	if ttl < dnsMinCacheTTL {
		ttl = dnsMinCacheTTL
	}
	if ttl > dnsMaxCacheTTL {
		ttl = dnsMaxCacheTTL
	}
	return ttl
}

func (s *dnsService) cacheGet(key string, req *dns.Msg) (*dns.Msg, bool) {
	now := time.Now()
	s.cacheMu.Lock()
	entry, ok := s.cache[key]
	if ok && !now.Before(entry.expiresAt) {
		delete(s.cache, key)
		ok = false
	}
	s.cacheMu.Unlock()
	if !ok {
		return nil, false
	}
	elapsed := uint32(now.Sub(entry.storedAt) / time.Second)
	cloned := entry.msg.Copy()
	cloned.Id = req.Id
	cloned.Compress = true
	decrement := func(rrs []dns.RR) {
		for _, rr := range rrs {
			hdr := rr.Header()
			if hdr == nil || hdr.Rrtype == dns.TypeOPT {
				continue
			}
			if hdr.Ttl > elapsed+1 {
				hdr.Ttl -= elapsed
			} else {
				hdr.Ttl = 1
			}
		}
	}
	decrement(cloned.Answer)
	decrement(cloned.Ns)
	decrement(cloned.Extra)
	applyClientEDNS(req, cloned)
	return cloned, true
}

func (s *dnsService) cachePut(key string, msg *dns.Msg) {
	ttl := computeCacheTTL(msg)
	if ttl <= 0 {
		return
	}
	now := time.Now()
	stored := msg.Copy()
	stored.Compress = true
	s.cacheMu.Lock()
	defer s.cacheMu.Unlock()
	if len(s.cache) >= dnsMaxCacheEntries {
		for k, e := range s.cache {
			if !now.Before(e.expiresAt) {
				delete(s.cache, k)
			}
		}
		if len(s.cache) >= dnsMaxCacheEntries {
			var oldestKey string
			var oldestTime time.Time
			for k, e := range s.cache {
				if oldestKey == "" || e.storedAt.Before(oldestTime) {
					oldestKey = k
					oldestTime = e.storedAt
				}
			}
			if oldestKey != "" {
				delete(s.cache, oldestKey)
			}
		}
	}
	s.cache[key] = dnsCacheEntry{
		msg:       stored,
		storedAt:  now,
		expiresAt: now.Add(ttl),
	}
}

func (s *dnsService) clearCache() {
	s.cacheMu.Lock()
	clear(s.cache)
	s.cacheMu.Unlock()
}

// replyLocal handles validation and pinned local mappings without consuming upstream slots.
func (s *dnsService) replyLocal(req *dns.Msg) (res *dns.Msg, kind string, domain string, answers []string, handled bool) {
	res = new(dns.Msg)
	res.SetReply(req)
	res.RecursionAvailable = true
	res.Compress = true
	if opt := req.IsEdns0(); opt != nil {
		size := opt.UDPSize()
		if size < 512 {
			size = 512
		}
		if size > dnsMaxUDPSize {
			size = dnsMaxUDPSize
		}
		res.SetEdns0(size, opt.Do())
		if opt.Version() != 0 {
			res.Rcode = dns.RcodeBadVers
			return res, "failed", "", nil, true
		}
	}
	if req.Opcode != dns.OpcodeQuery || len(req.Question) != 1 {
		res.Rcode = dns.RcodeFormatError
		return res, "failed", "", nil, true
	}
	q := req.Question[0]
	if q.Qclass != dns.ClassINET {
		res.Rcode = dns.RcodeRefused
		return res, "failed", "", nil, true
	}
	snapshot := s.snapshot.Load()
	domain = dns.CanonicalName(q.Name)
	if rec, matched := snapshot.records[domain]; matched {
		h := dns.RR_Header{Name: q.Name, Rrtype: q.Qtype, Class: dns.ClassINET, Ttl: 60}
		if q.Qtype == dns.TypeA {
			for _, ip := range rec.v4 {
				res.Answer = append(res.Answer, &dns.A{Hdr: h, A: ip})
				answers = append(answers, ip.String())
			}
		} else if q.Qtype == dns.TypeAAAA {
			for _, ip := range rec.v6 {
				res.Answer = append(res.Answer, &dns.AAAA{Hdr: h, AAAA: ip})
				answers = append(answers, ip.String())
			}
		}
		// Every other RR type on a pinned hostname has no upstream address hints.
		if len(res.Answer) == 0 {
			return res, "empty", domain, nil, true
		}
		return res, "address", domain, answers, true
	}
	return nil, "", domain, nil, false
}

func (s *dnsService) exchangeUpstream(ctx context.Context, req *dns.Msg, q dns.Question, domain string) (*dns.Msg, string) {
	now := time.Now()
	endpoints := s.orderedUpstreams(now)
	domKey := fmt.Sprintf("%d|%s", q.Qtype, domain)
	s.forwardingDomMu.Lock()
	s.forwardingDomains[domKey]++
	s.forwardingDomMu.Unlock()
	defer func() {
		s.forwardingDomMu.Lock()
		if s.forwardingDomains[domKey] <= 1 {
			delete(s.forwardingDomains, domKey)
		} else {
			s.forwardingDomains[domKey]--
		}
		s.forwardingDomMu.Unlock()
	}()

	for _, ep := range endpoints {
		client := dns.Client{Net: "udp", Timeout: 1200 * time.Millisecond, UDPSize: dnsMaxUDPSize}
		copyReq := req.Copy()
		clampUpstreamEDNS(copyReq)
		var key string
		for {
			copyReq.Id = dns.Id()
			key = fmt.Sprintf("%d|%d|%s", copyReq.Id, q.Qtype, domain)
			if _, exists := s.forwarding.LoadOrStore(key, true); !exists {
				break
			}
		}
		up, _, err := client.ExchangeContext(ctx, copyReq, ep.addr)
		if err == nil && up != nil && up.Truncated {
			client.Net = "tcp"
			up, _, err = client.ExchangeContext(ctx, copyReq, ep.addr)
		}
		s.forwarding.Delete(key)
		if err != nil || up == nil || !sameQuestion(copyReq, up) {
			s.markUpstreamFail(ep, time.Now())
			continue
		}
		if up.Rcode == dns.RcodeServerFailure || up.Rcode == dns.RcodeRefused {
			s.markUpstreamFail(ep, time.Now())
			continue
		}
		s.markUpstreamOK(ep)
		up.Id = req.Id
		up.Compress = true
		applyClientEDNS(req, up)
		return up, "forward"
	}
	res := new(dns.Msg)
	res.SetReply(req)
	res.RecursionAvailable = true
	res.Compress = true
	res.Rcode = dns.RcodeServerFailure
	applyClientEDNS(req, res)
	return res, "failed_upstream"
}

func (s *dnsService) forwardWithFlight(ctx context.Context, req *dns.Msg, q dns.Question, domain string) (*dns.Msg, string) {
	cacheKey, cacheable := cacheKeyFor(req, q, domain)
	if cacheable {
		if hit, ok := s.cacheGet(cacheKey, req); ok {
			return hit, "cache"
		}
		s.flightMu.Lock()
		if f, exists := s.flights[cacheKey]; exists {
			s.flightMu.Unlock()
			select {
			case <-f.done:
				if f.msg != nil {
					cloned := f.msg.Copy()
					cloned.Id = req.Id
					cloned.Compress = true
					applyClientEDNS(req, cloned)
					return cloned, f.kind
				}
			case <-ctx.Done():
				res := new(dns.Msg)
				res.SetReply(req)
				res.RecursionAvailable = true
				res.Compress = true
				res.Rcode = dns.RcodeServerFailure
				applyClientEDNS(req, res)
				return res, "failed_upstream"
			}
		} else {
			f = &dnsFlight{done: make(chan struct{})}
			s.flights[cacheKey] = f
			s.flightMu.Unlock()

			msg, kind := s.exchangeUpstream(ctx, req, q, domain)
			if kind == "forward" {
				s.cachePut(cacheKey, msg)
			}
			f.msg = msg.Copy()
			f.kind = kind
			s.flightMu.Lock()
			delete(s.flights, cacheKey)
			s.flightMu.Unlock()
			close(f.done)
			return msg, kind
		}
	}
	return s.exchangeUpstream(ctx, req, q, domain)
}

func (s *dnsService) reply(ctx context.Context, req *dns.Msg) (*dns.Msg, string, string) {
	if res, kind, domain, _, handled := s.replyLocal(req); handled {
		return res, kind, domain
	}
	q := req.Question[0]
	domain := dns.CanonicalName(q.Name)
	res, kind := s.forwardWithFlight(ctx, req, q, domain)
	if kind == "cache" {
		return res, "forward", ""
	}
	if strings.HasPrefix(kind, "failed") {
		return res, "failed", ""
	}
	return res, kind, ""
}

func sameQuestion(a, b *dns.Msg) bool {
	if len(a.Question) != 1 || len(b.Question) != 1 || !b.Response {
		return false
	}
	aq, bq := a.Question[0], b.Question[0]
	return a.Id == b.Id && aq.Qtype == bq.Qtype && aq.Qclass == bq.Qclass && dns.CanonicalName(aq.Name) == dns.CanonicalName(bq.Name)
}

func (s *dnsService) writeResponse(w dns.ResponseWriter, req, res *dns.Msg) error {
	res.Compress = true
	if _, tcp := w.RemoteAddr().(*net.TCPAddr); !tcp {
		size := uint16(512)
		if opt := req.IsEdns0(); opt != nil {
			size = opt.UDPSize()
			if size > dnsMaxUDPSize {
				size = dnsMaxUDPSize
			}
			if size < 512 {
				size = 512
			}
		}
		res.Truncate(int(size))
	}
	return w.WriteMsg(res)
}

func (s *dnsService) ServeDNS(w dns.ResponseWriter, req *dns.Msg) {
	host, _, err := net.SplitHostPort(w.RemoteAddr().String())
	addr, err2 := netip.ParseAddr(host)
	if err != nil || err2 != nil || !s.prefixValid || !s.adapterPrefix.Contains(addr.Unmap()) {
		res := new(dns.Msg)
		res.SetRcode(req, dns.RcodeRefused)
		res.Compress = true
		_ = w.WriteMsg(res)
		if err2 == nil {
			s.recordRefused(addr.Unmap().String())
		} else {
			s.recordRefused(host)
		}
		return
	}
	clientIP := addr.Unmap().String()

	// Fast path: validation + pinned registered NIKKE domains never contend on upstream slots.
	if res, kind, domain, answers, handled := s.replyLocal(req); handled {
		qtype := uint16(0)
		if len(req.Question) == 1 {
			qtype = req.Question[0].Qtype
		}
		if err = s.writeResponse(w, req, res); err != nil {
			kind = "failed"
		}
		if !s.probing.Load() {
			s.count(clientIP, kind, domain, qtype, answers)
		}
		return
	}

	if s.isReflected(host, req) {
		res := new(dns.Msg)
		res.SetRcode(req, dns.RcodeServerFailure)
		applyClientEDNS(req, res)
		_ = s.writeResponse(w, req, res)
		s.count(clientIP, "failed_reflected", "", 0, nil)
		return
	}

	q := req.Question[0]
	domain := dns.CanonicalName(q.Name)

	// Fast path: upstream cache hit does not consume an upstream forwarding slot.
	if cacheKey, cacheable := cacheKeyFor(req, q, domain); cacheable {
		if hit, ok := s.cacheGet(cacheKey, req); ok {
			kind := "cache"
			if err = s.writeResponse(w, req, hit); err != nil {
				kind = "failed"
			}
			s.count(clientIP, kind, "", 0, nil)
			return
		}
	}

	var res *dns.Msg
	kind := "failed_overload"
	select {
	case s.slots <- struct{}{}:
		ctx, cancel := context.WithTimeout(s.ctx, 2500*time.Millisecond)
		res, kind = s.forwardWithFlight(ctx, req, q, domain)
		cancel()
		<-s.slots
	default:
		res = new(dns.Msg)
		res.SetRcode(req, dns.RcodeServerFailure)
		applyClientEDNS(req, res)
	}
	if err = s.writeResponse(w, req, res); err != nil {
		kind = "failed"
	}
	s.count(clientIP, kind, "", 0, nil)
}

func (s *dnsService) recordRefused(ip string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.stats.RefusedSubnet++
	s.stats.LastRefusedIP = ip
	s.stats.LastRefusedAt = time.Now().UnixMilli()
}

func (s *dnsService) count(ip, kind, domain string, qtype uint16, answers []string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now().UnixMilli()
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
	c.LastSeen = now
	if domain != "" && (kind == "address" || kind == "empty") {
		c.LastDomain = domain
		c.LastHit = now
		hit := DNSHitRecord{
			At:       now,
			ClientIP: ip,
			Domain:   strings.TrimSuffix(domain, "."),
			QType:    dns.TypeToString[qtype],
			Answers:  append([]string{}, answers...),
			Kind:     kind,
		}
		if hit.QType == "" {
			hit.QType = fmt.Sprintf("TYPE%d", qtype)
		}
		s.stats.RecentHits = append([]DNSHitRecord{hit}, s.stats.RecentHits...)
		if len(s.stats.RecentHits) > dnsMaxRecentHits {
			s.stats.RecentHits = s.stats.RecentHits[:dnsMaxRecentHits]
		}
	}
	switch kind {
	case "address":
		s.stats.AddressAnswers++
		c.AddressAnswers++
	case "empty":
		s.stats.EmptyAnswers++
		c.EmptyAnswers++
	case "cache":
		s.stats.Forwarded++
		s.stats.CacheHits++
		c.Forwarded++
	case "forward":
		s.stats.Forwarded++
		c.Forwarded++
	case "failed_upstream":
		s.stats.Failed++
		s.stats.FailedUpstream++
		c.Failed++
	case "failed_overload":
		s.stats.Failed++
		s.stats.FailedOverload++
		c.Failed++
	case "failed_reflected":
		s.stats.Failed++
		s.stats.FailedReflected++
		c.Failed++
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
	state.Upstream = append([]string{}, s.stats.Upstream...)
	state.CustomUpstream = append([]string{}, s.stats.CustomUpstream...)
	state.Clients = append([]ClientStats{}, state.Clients...)
	state.RecentHits = append([]DNSHitRecord{}, state.RecentHits...)
	sort.Slice(state.Clients, func(i, j int) bool { return state.Clients[i].LastSeen > state.Clients[j].LastSeen })
	return state
}

func (s *dnsService) reload(snapshot Snapshot) error {
	return s.reloadWithOptions(snapshot, "", nil, false)
}

func (s *dnsService) reloadWithOptions(snapshot Snapshot, source string, customUpstream []string, updateUpstream bool) error {
	if err := validateSnapshot(snapshot); err != nil {
		return err
	}
	s.snapshot.Store(buildDNSSnapshot(snapshot))
	if source != "" {
		s.mu.Lock()
		s.stats.Source = source
		s.mu.Unlock()
	}
	if updateUpstream {
		s.upMu.Lock()
		s.customUpstream = append([]string{}, customUpstream...)
		s.upMu.Unlock()
		s.mu.Lock()
		s.stats.CustomUpstream = append([]string{}, customUpstream...)
		s.mu.Unlock()
		if len(customUpstream) > 0 {
			s.setUpstreams(customUpstream)
		} else {
			s.setUpstreams(s.adapter.DNS)
		}
		s.clearCache()
	}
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
	if ta, ok := tcp.Addr().(*net.TCPAddr); ok {
		s.upMu.Lock()
		s.listenPort = ta.Port
		s.upMu.Unlock()
	}
	ready := make(chan struct{}, 2)
	handler := dns.HandlerFunc(s.ServeDNS)
	s.tcp = &dns.Server{Listener: &limitedListener{Listener: tcp, permits: make(chan struct{}, 32)}, Handler: handler, ReadTimeout: 3 * time.Second, WriteTimeout: 3 * time.Second, IdleTimeout: func() time.Duration { return 3 * time.Second }, MaxTCPQueries: 16, NotifyStartedFunc: func() { ready <- struct{}{} }}
	s.udp = &dns.Server{PacketConn: udp, Handler: handler, UDPSize: dnsMaxUDPSize, NotifyStartedFunc: func() { ready <- struct{}{} }}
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

var upstreamProbeDomains = []string{"example.com.", "qq.com.", "cloudflare.com."}

func (s *dnsService) probeUpstream(ctx context.Context) error {
	for _, probeDomain := range upstreamProbeDomains {
		req := new(dns.Msg)
		req.SetQuestion(probeDomain, dns.TypeA)
		probe, cancel := context.WithTimeout(ctx, 2500*time.Millisecond)
		res, kind, _ := s.reply(probe, req)
		cancel()
		if kind == "forward" && res != nil && (res.Rcode == dns.RcodeSuccess || res.Rcode == dns.RcodeNameError) {
			return nil
		}
	}
	return errors.New("上游 DNS 无法解析普通域名，请检查网络或配置自定义上游 DNS")
}

// probeSelf sends a real UDP + TCP query to the active local listener to prove
// sockets are accepting requests end-to-end before reporting ready.
func (s *dnsService) probeSelf(ctx context.Context) error {
	if s.tcp == nil || s.tcp.Listener == nil {
		return errors.New("DNS 监听尚未就绪")
	}
	s.probing.Store(true)
	defer s.probing.Store(false)
	addr := s.tcp.Listener.Addr().String()
	snap := s.snapshot.Load()
	probeDomain := "example.com."
	qtype := dns.TypeA
	if snap != nil && len(snap.raw.Entries) > 0 {
		probeDomain = dns.CanonicalName(snap.raw.Entries[0].Domain)
		if snap.raw.Entries[0].Family == 6 {
			qtype = dns.TypeAAAA
		}
	}
	for _, network := range []string{"udp", "tcp"} {
		req := new(dns.Msg)
		req.SetQuestion(probeDomain, qtype)
		client := dns.Client{Net: network, Timeout: 1500 * time.Millisecond}
		probeCtx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
		res, _, err := client.ExchangeContext(probeCtx, req, addr)
		cancel()
		if err != nil || res == nil || res.Rcode != dns.RcodeSuccess {
			return fmt.Errorf("DNS %s 本机自检未通过，请检查防火墙或端口冲突", strings.ToUpper(network))
		}
	}
	return nil
}

// runLiveDNSSelfTest queries an already-running LAN DNS server from the desktop process.
func runLiveDNSSelfTest(ctx context.Context, addr string, snap Snapshot) SharingTestResult {
	probeDomain := "nikke-jp.com"
	qtype := dns.TypeA
	if len(snap.Entries) > 0 {
		probeDomain = snap.Entries[0].Domain
		if snap.Entries[0].Family == 6 {
			qtype = dns.TypeAAAA
		}
	}
	out := SharingTestResult{Domain: probeDomain, Answers: []string{}}
	req := new(dns.Msg)
	req.SetQuestion(dns.CanonicalName(probeDomain), qtype)

	udpClient := dns.Client{Net: "udp", Timeout: 2 * time.Second}
	t0 := time.Now()
	udpRes, _, udpErr := udpClient.ExchangeContext(ctx, req, addr)
	out.UDPMS = time.Since(t0).Milliseconds()
	if udpErr != nil || udpRes == nil || udpRes.Rcode != dns.RcodeSuccess {
		out.Message = fmt.Sprintf("UDP 自检失败: %v", errOrRcode(udpErr, udpRes))
		return out
	}
	for _, rr := range udpRes.Answer {
		switch v := rr.(type) {
		case *dns.A:
			out.Answers = append(out.Answers, v.A.String())
		case *dns.AAAA:
			out.Answers = append(out.Answers, v.AAAA.String())
		}
	}

	tcpClient := dns.Client{Net: "tcp", Timeout: 2 * time.Second}
	t1 := time.Now()
	tcpRes, _, tcpErr := tcpClient.ExchangeContext(ctx, req, addr)
	out.TCPMS = time.Since(t1).Milliseconds()
	if tcpErr != nil || tcpRes == nil || tcpRes.Rcode != dns.RcodeSuccess {
		out.Message = fmt.Sprintf("TCP 自检失败: %v", errOrRcode(tcpErr, tcpRes))
		return out
	}

	upReq := new(dns.Msg)
	upReq.SetQuestion("example.com.", dns.TypeA)
	t2 := time.Now()
	upRes, _, upErr := udpClient.ExchangeContext(ctx, upReq, addr)
	out.UpstreamMS = time.Since(t2).Milliseconds()
	out.UpstreamOK = upErr == nil && upRes != nil && (upRes.Rcode == dns.RcodeSuccess || upRes.Rcode == dns.RcodeNameError)

	out.OK = len(out.Answers) > 0 && out.UpstreamOK
	if out.OK {
		out.Message = fmt.Sprintf("UDP %dms / TCP %dms 命中 %s（上游转发 %dms 正常）", out.UDPMS, out.TCPMS, strings.Join(out.Answers, ", "), out.UpstreamMS)
	} else if len(out.Answers) == 0 {
		out.Message = "监听正常，但测试域名未返回预期映射"
	} else {
		out.Message = fmt.Sprintf("本地映射正常（UDP %dms / TCP %dms），但上游转发异常", out.UDPMS, out.TCPMS)
	}
	return out
}

func errOrRcode(err error, msg *dns.Msg) string {
	if err != nil {
		return err.Error()
	}
	if msg == nil {
		return "空响应"
	}
	return dns.RcodeToString[msg.Rcode]
}
