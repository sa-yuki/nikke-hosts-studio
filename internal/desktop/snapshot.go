package desktop

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"sort"
	"strings"

	"github.com/sa-yuki/nikke-hosts-studio/internal/engine"
)

var registeredDomains = func() map[string]bool {
	m := make(map[string]bool, len(engine.Domains))
	for _, d := range engine.Domains {
		m[d.Domain] = true
	}
	return m
}()

// SnapshotFromText deliberately uses exact registry membership, unlike the
// broader local hosts view. No aliases or comments leave the current computer.
func SnapshotFromText(text string) Snapshot {
	set := make(map[string]engine.Entry)
	for _, line := range strings.Split(text, "\n") {
		rec := engine.ParseHostsLine(line)
		if rec == nil || !engine.IPIsUsable(rec.IP) {
			continue
		}
		for _, host := range rec.Hosts {
			domain := strings.ToLower(strings.TrimSuffix(host, "."))
			if registeredDomains[domain] {
				set[domain+"|"+rec.IP] = engine.Entry{Domain: domain, IP: rec.IP, Family: engine.IPVersion(rec.IP)}
			}
		}
	}
	keys := make([]string, 0, len(set))
	for key := range set {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	out := Snapshot{Entries: make([]engine.Entry, 0, len(keys))}
	domains := make(map[string]bool)
	for _, key := range keys {
		out.Entries = append(out.Entries, set[key])
		domains[set[key].Domain] = true
	}
	out.Domains = len(domains)
	hash := sha256.Sum256([]byte(strings.Join(keys, "\n")))
	out.ID = hex.EncodeToString(hash[:])
	return out
}
func ReadSnapshot(hosts string) (Snapshot, error) {
	text, _, err := engine.ReadHostsFile(hosts)
	if err != nil {
		return Snapshot{}, err
	}
	return SnapshotFromText(text), nil
}
func validateSnapshot(s Snapshot) error {
	var text strings.Builder
	for _, entry := range s.Entries {
		text.WriteString(entry.IP + " " + entry.Domain + "\n")
	}
	valid := SnapshotFromText(text.String())
	if len(valid.Entries) == 0 {
		return errors.New("当前 hosts 没有可共享的已登记域名，请先检测并写入地址")
	}
	if s.ID != valid.ID || len(s.Entries) != len(valid.Entries) || s.Domains != valid.Domains {
		return errors.New("规则预览已失效，请重新预览")
	}
	return nil
}
