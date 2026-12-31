package engine

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/klauspost/compress/zstd"
)

const (
	railManifestMaxRawBytes    = 8 * 1024 * 1024
	railManifestMaxPlainBytes  = 32 * 1024 * 1024
	railBundleMaxWireBytes     = 64 * 1024 * 1024
	railTEAKey                 = "3.14159265358979"
	railTEADelta        uint32 = 0x9e3779b9
)

// officialLauncherInfo 是官方启动器 GetVersion 接口返回的实时版本与仓库元数据。
type officialLauncherInfo struct {
	Version string
	Repos   []launcherRepoInfo
}

// launcherRepoInfo 描述 GetVersion 的 cos_repo_files 中的一条 CDN 仓库。
type launcherRepoInfo struct {
	CDNRoot         string
	CDNRootPath     string
	RepoType        string
	ManifestVersion int
	ManifestURLs    []string
}

// railBundleCandidate 是从官方启动器 rail_setup 清单解析出的单个大文件分片。
type railBundleCandidate struct {
	Path    string
	GroupID uint64
	Size    uint64
}

// fetchOfficialLauncherInfoContext 请求官方启动器接口，实时获取国际服 PC 正式版版本号与托管在 cloud.nikke-kr.com 的仓库清单坐标。
func fetchOfficialLauncherInfoContext(ctx context.Context, timeout time.Duration) *officialLauncherInfo {
	payload := []byte(`{"game_id":16601,"branch_id":1}`)
	client := &http.Client{Timeout: timeout}
	defer client.CloseIdleConnections()
	req, err := http.NewRequestWithContext(ctx, "POST", LauncherVersionURL, strings.NewReader(string(payload)))
	if err != nil {
		return nil
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "nikke-hosts-studio")
	req.Header.Set("Referer", "https://nikke-en.com/")
	resp, err := client.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK || resp.Request == nil || resp.Request.URL.String() != LauncherVersionURL {
		return nil
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 256*1024+1))
	if err != nil || len(body) > 256*1024 {
		return nil
	}
	return parseOfficialLauncherResponse(body)
}

// parseOfficialLauncherResponse 解析 GetVersion JSON 响应，提取正式分支版本号与 cloud.nikke-kr.com 仓库列表。
func parseOfficialLauncherResponse(body []byte) *officialLauncherInfo {
	dec := json.NewDecoder(strings.NewReader(string(body)))
	dec.UseNumber()
	var data map[string]any
	if dec.Decode(&data) != nil {
		return nil
	}
	result, _ := data["result"].(map[string]any)
	info, _ := data["version_info"].(map[string]any)
	if result == nil || info == nil {
		return nil
	}
	if fmt.Sprint(result["error_code"]) != "0" {
		return nil
	}
	if fmt.Sprint(info["game_id"]) != "16601" || fmt.Sprint(info["branch_id"]) != "1" {
		return nil
	}
	name, _ := info["version_name"].(string)
	m := cloudVersionNameRe.FindStringSubmatch(name)
	if m == nil {
		return nil
	}
	out := &officialLauncherInfo{Version: m[1]}
	if rawRepos, _ := info["cos_repo_files"].(string); strings.TrimSpace(rawRepos) != "" {
		out.Repos = parseCosRepoFiles(rawRepos)
	}
	return out
}

func parseCosRepoFiles(raw string) []launcherRepoInfo {
	var items []struct {
		CDNRoot         string `json:"cdn_root"`
		RepoType        string `json:"repository_type"`
		ManifestVersion int    `json:"manifest_version"`
		ManifestFiles   []struct {
			FileURL string `json:"file_url"`
		} `json:"manifest_files"`
	}
	if json.Unmarshal([]byte(raw), &items) != nil {
		return nil
	}
	out := make([]launcherRepoInfo, 0, len(items))
	for _, it := range items {
		root := strings.TrimRight(strings.TrimSpace(it.CDNRoot), "/")
		if !strings.HasPrefix(root, CloudOrigin+"/") {
			continue
		}
		rootPath := strings.TrimPrefix(root, CloudOrigin)
		if !isSafeCDNPath(rootPath) {
			continue
		}
		urls := make([]string, 0, len(it.ManifestFiles))
		for _, mf := range it.ManifestFiles {
			u := strings.TrimSpace(mf.FileURL)
			if isSafeCDNPath(u) {
				urls = append(urls, u)
			}
		}
		if len(urls) == 0 {
			continue
		}
		out = append(out, launcherRepoInfo{
			CDNRoot:         root,
			CDNRootPath:     rootPath,
			RepoType:        it.RepoType,
			ManifestVersion: it.ManifestVersion,
			ManifestURLs:    urls,
		})
	}
	// 优先选择 manifest_version==3 的 Game 仓库（包含大量 2~8 MB 打包分片）。
	sort.SliceStable(out, func(i, j int) bool {
		score := func(r launcherRepoInfo) int {
			s := 0
			if r.ManifestVersion == 3 {
				s += 4
			}
			if strings.EqualFold(r.RepoType, "Game") {
				s += 2
			}
			return s
		}
		return score(out[i]) > score(out[j])
	})
	return out
}

func isSafeCDNPath(p string) bool {
	if !strings.HasPrefix(p, "/") || len(p) > 512 {
		return false
	}
	if strings.Contains(p, "..") || strings.ContainsAny(p, " \t\r\n?#\\") {
		return false
	}
	return true
}

// ---------- 标准 16 轮 QQTEA 解密 ----------

func teaDecryptBlock16(v0, v1 uint32, k [4]uint32) (uint32, uint32) {
	sum := railTEADelta
	sum <<= 4
	for i := 0; i < 16; i++ {
		v1 -= ((v0 << 4) + k[2]) ^ (v0 + sum) ^ ((v0 >> 5) + k[3])
		v0 -= ((v1 << 4) + k[0]) ^ (v1 + sum) ^ ((v1 >> 5) + k[1])
		sum -= railTEADelta
	}
	return v0, v1
}

// qqteaDecrypt 解密标准 16 轮 QQTEA 密文并校验 7 字节零尾。
func qqteaDecrypt(data, key []byte) ([]byte, error) {
	if len(key) != 16 {
		return nil, errors.New("qqtea: invalid key length")
	}
	if len(data) < 16 || len(data)%8 != 0 {
		return nil, errors.New("qqtea: invalid ciphertext length")
	}
	k := [4]uint32{
		binary.BigEndian.Uint32(key[0:4]),
		binary.BigEndian.Uint32(key[4:8]),
		binary.BigEndian.Uint32(key[8:12]),
		binary.BigEndian.Uint32(key[12:16]),
	}
	out := make([]byte, len(data))
	var prePlain0, prePlain1 uint32
	var preCrypt0, preCrypt1 uint32
	for off := 0; off < len(data); off += 8 {
		c0 := binary.BigEndian.Uint32(data[off : off+4])
		c1 := binary.BigEndian.Uint32(data[off+4 : off+8])
		d0, d1 := teaDecryptBlock16(c0^prePlain0, c1^prePlain1, k)
		binary.BigEndian.PutUint32(out[off:off+4], d0^preCrypt0)
		binary.BigEndian.PutUint32(out[off+4:off+8], d1^preCrypt1)
		prePlain0, prePlain1 = d0, d1
		preCrypt0, preCrypt1 = c0, c1
	}
	padLen := int(out[0] & 0x07)
	start := padLen + 3
	end := len(out) - 7
	if start > end {
		return nil, errors.New("qqtea: invalid padding")
	}
	for i := end; i < len(out); i++ {
		if out[i] != 0 {
			return nil, errors.New("qqtea: trailer check failed")
		}
	}
	return out[start:end], nil
}

// ---------- 极简 Protobuf 线格式遍历 ----------

func readProtoVarint(buf []byte) (uint64, int, error) {
	var val uint64
	for i := 0; i < len(buf) && i < 10; i++ {
		b := buf[i]
		if i == 9 && b > 1 {
			return 0, 0, errors.New("protobuf: varint overflow")
		}
		val |= uint64(b&0x7f) << (7 * uint(i))
		if b&0x80 == 0 {
			return val, i + 1, nil
		}
	}
	return 0, 0, errors.New("protobuf: truncated varint")
}

func walkProtoFields(buf []byte, fn func(fieldNum uint32, wireType uint8, varint uint64, bytesVal []byte) error) error {
	pos := 0
	for pos < len(buf) {
		tag, n, err := readProtoVarint(buf[pos:])
		if err != nil {
			return err
		}
		pos += n
		fieldNum := uint32(tag >> 3)
		wireType := uint8(tag & 0x7)
		if fieldNum == 0 {
			return errors.New("protobuf: zero field number")
		}
		switch wireType {
		case 0:
			v, m, err := readProtoVarint(buf[pos:])
			if err != nil {
				return err
			}
			pos += m
			if err := fn(fieldNum, wireType, v, nil); err != nil {
				return err
			}
		case 1:
			if pos+8 > len(buf) {
				return errors.New("protobuf: truncated 64-bit field")
			}
			pos += 8
		case 2:
			length, m, err := readProtoVarint(buf[pos:])
			if err != nil {
				return err
			}
			pos += m
			if length > uint64(len(buf)-pos) {
				return errors.New("protobuf: truncated length-delimited field")
			}
			val := buf[pos : pos+int(length)]
			pos += int(length)
			if err := fn(fieldNum, wireType, 0, val); err != nil {
				return err
			}
		case 5:
			if pos+4 > len(buf) {
				return errors.New("protobuf: truncated 32-bit field")
			}
			pos += 4
		default:
			return fmt.Errorf("protobuf: unsupported wire type %d", wireType)
		}
	}
	return nil
}

// ---------- rail_setup 清单分片解析 ----------

// extractRailBundleCandidates 解密并解压官方启动器 rail_setup manifestv2 清单，
// 提取体积 >= minBytes 的 .bundle 打包分片路径，按体积降序返回最多 limit 条。
func extractRailBundleCandidates(manifestRaw []byte, cdnRootPath string, minBytes uint64, limit int) ([]railBundleCandidate, error) {
	if !isSafeCDNPath(cdnRootPath) {
		return nil, errors.New("rail manifest: invalid cdn root path")
	}
	if len(manifestRaw) == 0 || len(manifestRaw) > railManifestMaxRawBytes {
		return nil, errors.New("rail manifest: invalid raw size")
	}
	outerBytes, err := qqteaDecrypt(manifestRaw, []byte(railTEAKey))
	if err != nil {
		return nil, err
	}
	var compressedBody []byte
	var declaredPlainSize uint64
	err = walkProtoFields(outerBytes, func(fieldNum uint32, wireType uint8, _ uint64, b []byte) error {
		if fieldNum == 1 && wireType == 2 {
			_ = walkProtoFields(b, func(subNum uint32, subWT uint8, v uint64, _ []byte) error {
				if subNum == 2 && subWT == 0 {
					declaredPlainSize = v
				}
				return nil
			})
		} else if fieldNum == 2 && wireType == 2 {
			compressedBody = b
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if len(compressedBody) == 0 {
		return nil, errors.New("rail manifest: missing compressed payload")
	}
	if declaredPlainSize > railManifestMaxPlainBytes {
		return nil, errors.New("rail manifest: declared payload too large")
	}
	dec, err := zstd.NewReader(nil, zstd.WithDecoderMaxMemory(railManifestMaxPlainBytes))
	if err != nil {
		return nil, err
	}
	defer dec.Close()
	innerBytes, err := dec.DecodeAll(compressedBody, nil)
	if err != nil {
		return nil, err
	}
	if len(innerBytes) > railManifestMaxPlainBytes {
		return nil, errors.New("rail manifest: decompressed payload too large")
	}

	cands := []railBundleCandidate{}
	seen := map[string]bool{}
	err = walkProtoFields(innerBytes, func(fieldNum uint32, wireType uint8, _ uint64, b []byte) error {
		if fieldNum != 14 || wireType != 2 {
			return nil
		}
		var compSize, groupID uint64
		if subErr := walkProtoFields(b, func(subNum uint32, subWT uint8, v uint64, _ []byte) error {
			if subWT != 0 {
				return nil
			}
			switch subNum {
			case 2:
				compSize = v
			case 3:
				groupID = v
			}
			return nil
		}); subErr != nil {
			return nil // 忽略单个畸形条目
		}
		if groupID == 0 || compSize < minBytes || compSize > railBundleMaxWireBytes || compSize > 0xffffffff {
			return nil
		}
		path := fmt.Sprintf("%s/bundles/%02x/%016x%08x.bundle", cdnRootPath, groupID>>56, groupID, compSize)
		if seen[path] {
			return nil
		}
		seen[path] = true
		cands = append(cands, railBundleCandidate{
			Path:    path,
			GroupID: groupID,
			Size:    compSize,
		})
		return nil
	})
	if err != nil {
		return nil, err
	}
	if len(cands) == 0 {
		return nil, errors.New("rail manifest: no bundle candidates matching min size")
	}
	sort.SliceStable(cands, func(i, j int) bool {
		if cands[i].Size != cands[j].Size {
			return cands[i].Size > cands[j].Size
		}
		return cands[i].GroupID < cands[j].GroupID
	})
	if limit > 0 && len(cands) > limit {
		cands = cands[:limit]
	}
	return cands, nil
}
