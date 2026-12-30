package desktop

import (
	"testing"
)

func TestSnapshotExactRegistryAndCanonicalVersion(t *testing.T) {
	a := SnapshotFromText("# private notes\n43.174.12.42 NIKKE-JP.COM. private.example custom-nikke.test\n43.174.12.42 nikke-jp.com\n10.0.0.2 nikke-kr.com\n198.18.1.1 cloud.nikke-kr.com\n")
	if len(a.Entries) != 1 || a.Entries[0].Domain != "nikke-jp.com" || a.Domains != 1 {
		t.Fatalf("unexpected snapshot %#v", a)
	}
	b := SnapshotFromText("43.174.12.42 nikke-jp.com # changed comment\n")
	if a.ID != b.ID {
		t.Fatal("format changes must not invalidate reviewed mappings")
	}
	b.Entries[0].IP = "43.174.12.43"
	if validateSnapshot(b) == nil {
		t.Fatal("changed entries cannot retain an old preview ID")
	}
	if validateSnapshot(SnapshotFromText("")) == nil {
		t.Fatal("empty mappings should not replace an active snapshot")
	}
}
