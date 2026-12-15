package engine

import (
	"bytes"
	"compress/zlib"
	"crypto/aes"
	"crypto/cipher"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"regexp"
	"sort"
	"strings"
)

// NKDB（NIKKE Database）清单解密：纯 Go 标准库实现。
//
// 文件格式（NKDB v1，全部大端）：
//
//	偏移 0  : 魔数 "NKDB"
//	偏移 4  : 版本 uint32 = 1
//	偏移 8  : 16 字节 AES-128 密钥（明文，每文件不同）
//	偏移 24 : segment_size uint32（通常 65536）
//	偏移 28 : segment_count uint32
//	偏移 32 : 偏移表 segment_count+1 项，每项 4 或 5 字节
//	其后    : 数据区，每段先 AES-128-OFB 解密，再 zlib 解压
//
// 每段 IV = 小端 int32(index) + 小端 int32(offset) + 8 个零字节。

var pakNameRe = regexp.MustCompile(`[a-f0-9]{32}\.pak`)

type nkdbHeader struct {
	version      uint32
	key          []byte
	segmentSize  uint32
	segmentCount uint32
	nbytes       int
	segments     [][3]uint64 // offset, length, index
}

func parseNKDBHeader(data []byte) (*nkdbHeader, error) {
	if len(data) < 32 {
		return nil, errors.New("数据太短，不是 NKDB 文件")
	}
	if string(data[0:4]) != "NKDB" {
		return nil, fmt.Errorf("魔数不是 NKDB（实际 %q）", data[0:4])
	}
	version := binary.BigEndian.Uint32(data[4:8])
	if version != 1 {
		return nil, fmt.Errorf("NKDB 版本 %d != 1（格式变了，先确认客户端）", version)
	}
	h := &nkdbHeader{
		version:      version,
		key:          append([]byte{}, data[8:24]...),
		segmentSize:  binary.BigEndian.Uint32(data[24:28]),
		segmentCount: binary.BigEndian.Uint32(data[28:32]),
	}
	if uint64(h.segmentSize)*uint64(h.segmentCount) > 0xFFFFFFFF {
		h.nbytes = 5
	} else {
		h.nbytes = 4
	}
	pos := 32
	readOff := func() (uint64, error) {
		if pos+h.nbytes > len(data) {
			return 0, errors.New("NKDB 偏移表越界")
		}
		var v uint64
		for i := 0; i < h.nbytes; i++ {
			v = v<<8 | uint64(data[pos+i])
		}
		pos += h.nbytes
		return v, nil
	}
	cur, err := readOff()
	if err != nil {
		return nil, err
	}
	if h.segmentCount > 1<<20 {
		return nil, errors.New("NKDB 段数异常")
	}
	h.segments = make([][3]uint64, 0, h.segmentCount)
	for i := uint32(0); i < h.segmentCount; i++ {
		nxt, err := readOff()
		if err != nil {
			return nil, err
		}
		if nxt < cur {
			return nil, errors.New("NKDB 偏移表无效")
		}
		h.segments = append(h.segments, [3]uint64{cur, nxt - cur, uint64(i)})
		cur = nxt
	}
	return h, nil
}

func decryptNKDB(data []byte, maxSegments int) ([]byte, *nkdbHeader, error) {
	h, err := parseNKDBHeader(data)
	if err != nil {
		return nil, nil, err
	}
	block, err := aes.NewCipher(h.key)
	if err != nil {
		return nil, nil, err
	}
	segs := h.segments
	if maxSegments > 0 && len(segs) > maxSegments {
		segs = segs[:maxSegments]
	}
	var out bytes.Buffer
	iv := make([]byte, aes.BlockSize)
	for _, seg := range segs {
		offset, length, index := seg[0], seg[1], seg[2]
		if offset+length > uint64(len(data)) {
			return nil, nil, errors.New("NKDB 段越界")
		}
		for i := range iv {
			iv[i] = 0
		}
		binary.LittleEndian.PutUint32(iv[0:4], uint32(index))
		binary.LittleEndian.PutUint32(iv[4:8], uint32(offset))
		dec := make([]byte, length)
		cipher.NewOFB(block, iv).XORKeyStream(dec, data[offset:offset+length])
		zr, err := zlib.NewReader(bytes.NewReader(dec))
		if err != nil {
			return nil, nil, fmt.Errorf("NKDB 段 %d 解压失败: %w", index, err)
		}
		plain, rerr := io.ReadAll(zr)
		_ = zr.Close()
		if rerr != nil {
			return nil, nil, fmt.Errorf("NKDB 段 %d 解压失败: %w", index, rerr)
		}
		out.Write(plain)
	}
	return out.Bytes(), h, nil
}

// NkdbPakNames 从 NKDB 数据里提取资源包名（<32hex>.pak）。
// 先解前 maxSegments 段；没找到时最多扩大到 64 段再找一次。
func NkdbPakNames(data []byte, maxSegments int) ([]string, error) {
	if maxSegments <= 0 {
		maxSegments = 5
	}
	plain, header, err := decryptNKDB(data, maxSegments)
	if err != nil {
		return nil, err
	}
	names := extractPakNames(plain)
	if len(names) == 0 && header != nil && int(header.segmentCount) > maxSegments {
		more := maxSegments + 59
		if more > int(header.segmentCount) {
			more = int(header.segmentCount)
		}
		if plain2, _, err2 := decryptNKDB(data, more); err2 == nil {
			names = extractPakNames(plain2)
		}
	}
	return names, nil
}

func extractPakNames(plain []byte) []string {
	set := map[string]bool{}
	for _, m := range pakNameRe.FindAll(plain, -1) {
		set[strings.ToLower(string(m))] = true
	}
	names := make([]string, 0, len(set))
	for n := range set {
		names = append(names, n)
	}
	sort.Strings(names)
	return names
}

// NkdbPakNamesFile 从磁盘上的 NKDB 文件提取 pak 名。
func NkdbPakNamesFile(path string) ([]string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return NkdbPakNames(data, 5)
}
