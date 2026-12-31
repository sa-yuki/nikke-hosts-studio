// Package desktop owns the optional Windows background services.
// It does not participate in the scan engine's busy/cancel lifecycle.
package desktop

import "github.com/sa-yuki/nikke-hosts-studio/internal/engine"

type Process struct {
	PID       uint32 `json:"pid"`
	ParentPID uint32 `json:"parentPid"`
	Name      string `json:"name"`
	Path      string `json:"path"`
	Created   string `json:"created"` // FILETIME exceeds JavaScript's exact integer range.
	Role      string `json:"role"`
	Candidate bool   `json:"candidate"`
}
type MonitorRequest struct {
	Processes []Process `json:"processes"`
}
type Rate struct {
	PID      uint32  `json:"pid"`
	Name     string  `json:"name"`
	Role     string  `json:"role"`
	IP       string  `json:"ip"`
	Protocol string  `json:"protocol"`
	BPS      float64 `json:"bps"`
}
type MonitorState struct {
	Running       bool      `json:"running"`
	Status        string    `json:"status"`
	Message       string    `json:"message"`
	SampledAt     int64     `json:"sampledAt"`
	TotalBPS      float64   `json:"totalBps"`
	GameBPS       float64   `json:"gameBps"`
	LauncherBPS   float64   `json:"launcherBps"`
	ConfiguredBPS float64   `json:"configuredBps"`
	OtherBPS      float64   `json:"otherBps"`
	LostEvents    uint32    `json:"lostEvents"`
	Processes     []Process `json:"processes"`
	Rates         []Rate    `json:"rates"`
}
type Adapter struct {
	ID         string   `json:"id"`
	Index      int      `json:"index"`
	Name       string   `json:"name"`
	IP         string   `json:"ip"`
	Prefix     string   `json:"prefix"`
	Private    bool     `json:"private"`
	Virtual    bool     `json:"virtual,omitempty"`
	HasIPv6DNS bool     `json:"hasIpv6Dns,omitempty"`
	DNS        []string `json:"dns"`
}
type Snapshot struct {
	ID      string         `json:"id"`
	Entries []engine.Entry `json:"entries"`
	Domains int            `json:"domains"`
}
type ClientStats struct {
	IP             string `json:"ip"`
	LastSeen       int64  `json:"lastSeen"`
	LastHit        int64  `json:"lastHit"`
	LastDomain     string `json:"lastDomain"`
	AddressAnswers uint64 `json:"addressAnswers"`
	EmptyAnswers   uint64 `json:"emptyAnswers"`
	Forwarded      uint64 `json:"forwarded"`
	Failed         uint64 `json:"failed"`
}
type DNSHitRecord struct {
	At       int64    `json:"at"`
	ClientIP string   `json:"clientIp"`
	Domain   string   `json:"domain"`
	QType    string   `json:"qtype"`
	Answers  []string `json:"answers"`
	Kind     string   `json:"kind"`
}
type SharingState struct {
	Running         bool           `json:"running"`
	Status          string         `json:"status"`
	Message         string         `json:"message"`
	Source          string         `json:"source"`
	Adapter         Adapter        `json:"adapter"`
	Upstream        []string       `json:"upstream"`
	CustomUpstream  []string       `json:"customUpstream,omitempty"`
	Snapshot        Snapshot       `json:"snapshot"`
	StartedAt       int64          `json:"startedAt"`
	AddressAnswers  uint64         `json:"addressAnswers"`
	EmptyAnswers    uint64         `json:"emptyAnswers"`
	Forwarded       uint64         `json:"forwarded"`
	CacheHits       uint64         `json:"cacheHits"`
	Failed          uint64         `json:"failed"`
	FailedUpstream  uint64         `json:"failedUpstream"`
	FailedOverload  uint64         `json:"failedOverload"`
	FailedReflected uint64         `json:"failedReflected"`
	RefusedSubnet   uint64         `json:"refusedSubnet"`
	LastRefusedIP   string         `json:"lastRefusedIp,omitempty"`
	LastRefusedAt   int64          `json:"lastRefusedAt,omitempty"`
	Clients         []ClientStats  `json:"clients"`
	RecentHits      []DNSHitRecord `json:"recentHits"`
	SourceChanged   bool           `json:"sourceChanged"`
	SourceError     string         `json:"sourceError,omitempty"`
}
type ShareOptions struct {
	Source         string `json:"source,omitempty"`
	IncludeVirtual bool   `json:"includeVirtual,omitempty"`
}
type ShareRequest struct {
	AdapterID      string   `json:"adapterId,omitempty"`
	PreviewID      string   `json:"previewId"`
	Source         string   `json:"source,omitempty"`
	CustomUpstream []string `json:"customUpstream,omitempty"`
	IncludeVirtual bool     `json:"includeVirtual,omitempty"`
}
type Preview struct {
	Source         string    `json:"source"`
	Snapshot       Snapshot  `json:"snapshot"`
	Previous       Snapshot  `json:"previous"`
	Adapters       []Adapter `json:"adapters"`
	HasRecommended bool      `json:"hasRecommended"`
}
type SharingTestResult struct {
	OK         bool     `json:"ok"`
	Domain     string   `json:"domain"`
	UDPMS      int64    `json:"udpMs"`
	TCPMS      int64    `json:"tcpMs"`
	Answers    []string `json:"answers"`
	UpstreamOK bool     `json:"upstreamOk"`
	UpstreamMS int64    `json:"upstreamMs"`
	Message    string   `json:"message"`
}
const (
	ModuleSourceHosts       = "hosts"
	ModuleSourceRecommended = "recommended"
)

type ModuleClientArtifact struct {
	ID         string `json:"id"`
	Label      string `json:"label"`
	Category   string `json:"category"`
	Filename   string `json:"filename"`
	Content    string `json:"content"`
	FileURL    string `json:"fileUrl,omitempty"`
	InstallURL string `json:"installUrl,omitempty"`
	Hint       string `json:"hint"`
}

type ModuleShareOptions struct {
	Source             string `json:"source"`
	IncludeDirectRules bool   `json:"includeDirectRules"`
}

type ModuleSharePreview struct {
	Source             string                 `json:"source"`
	IncludeDirectRules bool                   `json:"includeDirectRules"`
	Snapshot           Snapshot               `json:"snapshot"`
	Previous           Snapshot               `json:"previous"`
	Adapters           []Adapter              `json:"adapters"`
	Artifacts          []ModuleClientArtifact `json:"artifacts"`
	DirectRuleCount    int                    `json:"directRuleCount"`
	ExcludedDirect     []string               `json:"excludedDirect"`
	HasRecommended     bool                   `json:"hasRecommended"`
}

type ModuleShareRequest struct {
	AdapterID          string `json:"adapterId"`
	PreviewID          string `json:"previewId"`
	Source             string `json:"source"`
	IncludeDirectRules bool   `json:"includeDirectRules"`
}

type ModuleShareState struct {
	Running            bool                   `json:"running"`
	Status             string                 `json:"status"`
	Message            string                 `json:"message"`
	Source             string                 `json:"source"`
	IncludeDirectRules bool                   `json:"includeDirectRules"`
	Adapter            Adapter                `json:"adapter"`
	Port               int                    `json:"port"`
	LandingURL         string                 `json:"landingUrl"`
	Artifacts          []ModuleClientArtifact `json:"artifacts"`
	Snapshot           Snapshot               `json:"snapshot"`
	DirectRuleCount    int                    `json:"directRuleCount"`
	ExcludedDirect     []string               `json:"excludedDirect"`
	StartedAt          int64                  `json:"startedAt"`
	Downloads          uint64                 `json:"downloads"`
	LastClientIP       string                 `json:"lastClientIp"`
	LastFormat         string                 `json:"lastFormat"`
	LastDownloadAt     int64                  `json:"lastDownloadAt"`
	SourceChanged      bool                   `json:"sourceChanged"`
	SourceError        string                 `json:"sourceError,omitempty"`
}

type State struct {
	Monitor     MonitorState     `json:"monitor"`
	Sharing     SharingState     `json:"sharing"`
	ModuleShare ModuleShareState `json:"moduleShare"`
}
