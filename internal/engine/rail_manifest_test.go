package engine

import (
	"encoding/binary"
	"strings"
	"testing"

	"github.com/klauspost/compress/zstd"
)

func teaEncryptBlock16(v0, v1 uint32, k [4]uint32) (uint32, uint32) {
	var sum uint32
	for i := 0; i < 16; i++ {
		sum += railTEADelta
		v0 += ((v1 << 4) + k[0]) ^ (v1 + sum) ^ ((v1 >> 5) + k[1])
		v1 += ((v0 << 4) + k[2]) ^ (v0 + sum) ^ ((v0 >> 5) + k[3])
	}
	return v0, v1
}

func qqteaEncryptForTest(plain, key []byte) []byte {
	k := [4]uint32{
		binary.BigEndian.Uint32(key[0:4]),
		binary.BigEndian.Uint32(key[4:8]),
		binary.BigEndian.Uint32(key[8:12]),
		binary.BigEndian.Uint32(key[12:16]),
	}
	padLen := (len(plain) + 10) % 8
	if padLen != 0 {
		padLen = 8 - padLen
	}
	buf := make([]byte, 0, 1+padLen+2+len(plain)+7)
	buf = append(buf, byte(0xA0|padLen))
	for i := 0; i < padLen+2; i++ {
		buf = append(buf, byte(0x11+i))
	}
	buf = append(buf, plain...)
	buf = append(buf, 0, 0, 0, 0, 0, 0, 0)

	out := make([]byte, len(buf))
	var prePlain0, prePlain1 uint32
	var preCrypt0, preCrypt1 uint32
	for off := 0; off < len(buf); off += 8 {
		p0 := binary.BigEndian.Uint32(buf[off : off+4])
		p1 := binary.BigEndian.Uint32(buf[off+4 : off+8])
		x0 := p0 ^ preCrypt0
		x1 := p1 ^ preCrypt1
		c0, c1 := teaEncryptBlock16(x0, x1, k)
		c0 ^= prePlain0
		c1 ^= prePlain1
		binary.BigEndian.PutUint32(out[off:off+4], c0)
		binary.BigEndian.PutUint32(out[off+4:off+8], c1)
		prePlain0, prePlain1 = x0, x1
		preCrypt0, preCrypt1 = c0, c1
	}
	return out
}

func appendProtoVarint(dst []byte, v uint64) []byte {
	for v >= 0x80 {
		dst = append(dst, byte(v)|0x80)
		v >>= 7
	}
	return append(dst, byte(v))
}

func appendProtoVarintField(dst []byte, fieldNum uint32, v uint64) []byte {
	dst = appendProtoVarint(dst, uint64(fieldNum)<<3)
	return appendProtoVarint(dst, v)
}

func appendProtoBytesField(dst []byte, fieldNum uint32, val []byte) []byte {
	dst = appendProtoVarint(dst, (uint64(fieldNum)<<3)|2)
	dst = appendProtoVarint(dst, uint64(len(val)))
	return append(dst, val...)
}

func TestQQTEARoundTripAndErrors(t *testing.T) {
	key := []byte(railTEAKey)
	for _, msg := range []string{"", "a", "hello nikke", "0123456789abcdef0123456789"} {
		ct := qqteaEncryptForTest([]byte(msg), key)
		got, err := qqteaDecrypt(ct, key)
		if err != nil {
			t.Fatalf("decrypt(%q) failed: %v", msg, err)
		}
		if string(got) != msg {
			t.Fatalf("decrypt(%q) = %q", msg, string(got))
		}
	}
	// 损坏尾字节必须失败
	ct := qqteaEncryptForTest([]byte("payload"), key)
	ct[len(ct)-1] ^= 0xff
	if _, err := qqteaDecrypt(ct, key); err == nil {
		t.Fatal("corrupted ciphertext should fail trailer check")
	}
	if _, err := qqteaDecrypt([]byte("short"), key); err == nil {
		t.Fatal("short ciphertext should fail")
	}
}

func TestExtractRailBundleCandidates(t *testing.T) {
	packEntry := func(uncomp, comp, groupID uint64) []byte {
		var b []byte
		b = appendProtoVarintField(b, 1, uncomp)
		b = appendProtoVarintField(b, 2, comp)
		b = appendProtoVarintField(b, 3, groupID)
		return b
	}
	var inner []byte
	inner = appendProtoVarintField(inner, 1, 48)
	inner = appendProtoBytesField(inner, 14, packEntry(1500000, 1200000, 0x1122334455667788)) // < 2MB，应被过滤
	inner = appendProtoBytesField(inner, 14, packEntry(5000000, 3145728, 0x0102030405060708)) // 3MB
	inner = appendProtoBytesField(inner, 14, packEntry(8500000, 8453152, 0x4a14bc8fe0f546c8)) // 8.45MB，最大

	enc, err := zstd.NewWriter(nil)
	if err != nil {
		t.Fatal(err)
	}
	defer enc.Close()
	compressed := enc.EncodeAll(inner, nil)

	var header []byte
	header = appendProtoVarintField(header, 1, 3)
	header = appendProtoVarintField(header, 2, uint64(len(inner)))
	header = appendProtoVarintField(header, 3, uint64(len(compressed)))
	header = appendProtoVarintField(header, 4, 3)

	var outer []byte
	outer = appendProtoBytesField(outer, 1, header)
	outer = appendProtoBytesField(outer, 2, compressed)

	rawManifest := qqteaEncryptForTest(outer, []byte(railTEAKey))

	cands, err := extractRailBundleCandidates(rawManifest, "/PC/prod/rid.48-r.02587", uint64(SpeedBytes), 3)
	if err != nil {
		t.Fatalf("extractRailBundleCandidates failed: %v", err)
	}
	if len(cands) != 2 {
		t.Fatalf("got %d candidates, want 2: %+v", len(cands), cands)
	}
	wantFirst := "/PC/prod/rid.48-r.02587/bundles/4a/4a14bc8fe0f546c80080fc20.bundle"
	if cands[0].Path != wantFirst || cands[0].Size != 8453152 {
		t.Fatalf("first candidate = %+v, want %s (8453152)", cands[0], wantFirst)
	}
	wantSecond := "/PC/prod/rid.48-r.02587/bundles/01/010203040506070800300000.bundle"
	if cands[1].Path != wantSecond || cands[1].Size != 3145728 {
		t.Fatalf("second candidate = %+v, want %s (3145728)", cands[1], wantSecond)
	}

	if _, err := extractRailBundleCandidates(rawManifest, "/../evil", uint64(SpeedBytes), 3); err == nil {
		t.Fatal("unsafe cdnRootPath should be rejected")
	}
}

func TestParseOfficialLauncherResponse(t *testing.T) {
	raw := `{
		"result": {"error_code": 0, "error_message": "success"},
		"version_info": {
			"game_id": "16601",
			"branch_id": "1",
			"version_name": "NIKKE.PC_Offcial_GL_155.6.11",
			"cos_repo_files": "[{\"cdn_root\":\"https://cloud.nikke-kr.com/PC/prod/rid.49-r.e7db5\",\"repository_type\":\"DependPkg\",\"manifest_version\":2,\"manifest_files\":[{\"file_url\":\"/manifestv2/49_1.manifest\"}]},{\"cdn_root\":\"https://cloud.nikke-kr.com/PC/prod/rid.48-r.02587\",\"repository_type\":\"Game\",\"manifest_version\":3,\"manifest_files\":[{\"file_url\":\"/manifestv2/48_2.manifest\"}]},{\"cdn_root\":\"https://evil.example/PC/prod/x\",\"repository_type\":\"Game\",\"manifest_version\":3,\"manifest_files\":[{\"file_url\":\"/manifestv2/bad.manifest\"}]}]"
		}
	}`
	info := parseOfficialLauncherResponse([]byte(raw))
	if info == nil || info.Version != "155.6.11" {
		t.Fatalf("unexpected launcher info: %+v", info)
	}
	if len(info.Repos) != 2 {
		t.Fatalf("expected 2 allowed cloud.nikke-kr.com repos, got %+v", info.Repos)
	}
	// manifest_version=3 的 Game 仓库应排在最前
	if info.Repos[0].RepoType != "Game" || info.Repos[0].CDNRootPath != "/PC/prod/rid.48-r.02587" ||
		len(info.Repos[0].ManifestURLs) != 1 || info.Repos[0].ManifestURLs[0] != "/manifestv2/48_2.manifest" {
		t.Fatalf("first repo wrong: %+v", info.Repos[0])
	}
	if strings.Contains(info.Repos[1].CDNRoot, "evil.example") {
		t.Fatalf("non-cloud CDN root should be filtered out")
	}
}
