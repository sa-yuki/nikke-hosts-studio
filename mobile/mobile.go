// Package mobile 是 NIKKE Hosts Studio 检测引擎的 gomobile 封装，供 Android App 调用。
//
// 设计约定：
//   - 只暴露 gomobile bind 支持的类型（string / bool / 导出接口），请求与响应统一用 JSON 字符串，
//     方法名与桌面端 app.go 的绑定方法保持一致，前端可复用同一个 api.js 适配层；
//   - 不包含任何 Windows 专属逻辑：不写系统 hosts，不弹 UAC。移动端让推荐生效由平台层
//     （Android VpnService 本地 DNS 覆盖）负责；
//   - 构建：gomobile bind -target=android/arm64 -androidapi 26 -o app/libs/nikkeengine.aar ./mobile
package mobile

import (
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"sync"

	"github.com/sa-yuki/nikke-hosts-studio/internal/engine"
)

// EventSink 接收引擎推送的事件（engine:log / engine:progress）。
// 回调在 Go 协程中触发；Android 侧需自行切回主线程后再操作 WebView。
type EventSink interface {
	OnEvent(event string, dataJSON string)
}

var (
	// errHostsUnsupported 写入 / 备份 / 恢复系统 hosts 只在 Windows 可用。
	errHostsUnsupported = errors.New("移动端不支持直接写入系统 hosts，请使用加速规则")
	errOpenDataDir      = errors.New("移动端不支持在文件管理器中打开数据目录")
)

// Engine 包装一个检测引擎实例，生命周期与 App 进程一致。
type Engine struct {
	core *engine.Engine

	mu   sync.RWMutex
	sink EventSink
}

// NewEngine 以应用私有数据目录（如 Android 的 filesDir）创建引擎。
// baseDir 为空时退回引擎默认可写目录探测（本地测试用）。
func NewEngine(baseDir string) *Engine {
	base := strings.TrimSpace(baseDir)
	if base == "" {
		base = engine.ResolveBase()
	}
	// 非 Windows 平台不读写系统 hosts，这里给一个占位路径，hosts 相关状态字段保持为空。
	paths := engine.BuildPaths(base, filepath.Join(base, "hosts.unused"))
	e := &Engine{}
	e.core = engine.New(paths, func(event string, data any) {
		e.emit(event, data)
	})
	return e
}

func (e *Engine) emit(event string, data any) {
	e.mu.RLock()
	sink := e.sink
	e.mu.RUnlock()
	if sink == nil {
		return
	}
	payload, err := json.Marshal(data)
	if err != nil {
		payload, _ = json.Marshal(fmt.Sprint(data))
	}
	sink.OnEvent(event, string(payload))
}

// SetSink 设置事件接收器；传 nil 可取消接收。
func (e *Engine) SetSink(sink EventSink) {
	e.mu.Lock()
	e.sink = sink
	e.mu.Unlock()
}

// Close 取消正在运行的检测并解除事件接收。
func (e *Engine) Close() {
	e.core.Cancel()
	e.SetSink(nil)
}

// Call 按方法名调用引擎，reqJSON 与返回值均为 JSON 字符串。
//
// 支持的方法（与桌面端绑定一致）：
//   - GetState
//   - Scan            {"domains":[...],"mode":"auto|ipv4|ipv6|both","speed":true}
//   - Cancel
//   - SaveMode        {"mode":"auto|ipv4|ipv6|both"} 或直接传字符串 "auto"
//   - CheckDefaults
//   - AddV6Seed       {"domain":"...","ip":"..."}
//   - RemoveV6Seed    {"domain":"...","ip":"..."}
//   - SetSpeedPath    {"path":"..."}（"0" 表示清除）
//   - TestDNS         {"family":4|6}
//   - TestDOH         无参数，测试内置 DoH 端点
//   - TestIPv6Egress  返回 {"ipv6":true|false}
//   - Version
func (e *Engine) Call(method string, reqJSON string) (string, error) {
	switch method {
	case "Version":
		return marshalJSON(map[string]string{"version": engine.Version})

	case "GetState":
		return marshalJSON(e.core.GetState())

	case "Scan":
		var req engine.ScanRequest
		if err := decodeRequest(reqJSON, &req); err != nil {
			return "", fmt.Errorf("Scan 参数无效: %w", err)
		}
		res, err := e.core.Scan(req)
		if err != nil {
			return "", err
		}
		return marshalJSON(res)

	case "Cancel":
		e.core.Cancel()
		return "{}", nil

	case "SaveMode":
		mode, err := decodeStringField(reqJSON, "mode")
		if err != nil {
			return "", err
		}
		if err := e.core.SaveIPMode(mode); err != nil {
			return "", err
		}
		return "{}", nil

	case "CheckDefaults":
		res, err := e.core.CheckDefaults()
		if err != nil {
			return "", err
		}
		return marshalJSON(res)

	case "AddV6Seed":
		var p struct {
			Domain string `json:"domain"`
			IP     string `json:"ip"`
		}
		if err := decodeRequest(reqJSON, &p); err != nil {
			return "", fmt.Errorf("AddV6Seed 参数无效: %w", err)
		}
		res, err := e.core.AddV6Seed(p.Domain, p.IP)
		if err != nil {
			return "", err
		}
		return marshalJSON(res)

	case "RemoveV6Seed":
		var p struct {
			Domain string `json:"domain"`
			IP     string `json:"ip"`
		}
		if err := decodeRequest(reqJSON, &p); err != nil {
			return "", fmt.Errorf("RemoveV6Seed 参数无效: %w", err)
		}
		if err := e.core.RemoveV6Seed(p.Domain, p.IP); err != nil {
			return "", err
		}
		return "{}", nil

	case "SetSpeedPath":
		path, err := decodeStringField(reqJSON, "path")
		if err != nil {
			var alt struct {
				Raw string `json:"raw"`
			}
			if json.Unmarshal([]byte(reqJSON), &alt) != nil || strings.TrimSpace(alt.Raw) == "" {
				return "", err
			}
			path = alt.Raw
		}
		res, err := e.core.SetSpeedPath(path)
		if err != nil {
			return "", err
		}
		return marshalJSON(res)

	case "TestDNS":
		var p struct {
			Family int `json:"family"`
		}
		if err := decodeRequest(reqJSON, &p); err != nil {
			return "", fmt.Errorf("TestDNS 参数无效: %w", err)
		}
		if p.Family != 4 && p.Family != 6 {
			return "", errors.New("TestDNS 的 family 需为 4 或 6")
		}
		return marshalJSON(e.core.TestDNS(p.Family))

	case "TestDOH":
		return marshalJSON(e.core.TestDOH())

	case "TestIPv6Egress":
		return marshalJSON(map[string]bool{"ipv6": e.core.ProbeIPv6Egress()})

	case "CheckUpdate":
		info, err := e.core.CheckUpdate()
		if err != nil {
			return "", err
		}
		return marshalJSON(info)

	// 以下为桌面端专属能力：移动端走「规则 + 加速」，明确拒绝而不是静默失败。
	case "Apply", "Restore", "ClearHosts", "PreviewBackup", "ApplyMapping":
		return "", errHostsUnsupported
	case "OpenDataDir":
		return "", errOpenDataDir

	default:
		return "", fmt.Errorf("未知方法: %s", method)
	}
}

func marshalJSON(v any) (string, error) {
	b, err := json.Marshal(v)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

func decodeRequest(reqJSON string, v any) error {
	if strings.TrimSpace(reqJSON) == "" {
		return errors.New("缺少参数")
	}
	return json.Unmarshal([]byte(reqJSON), v)
}

// decodeStringField 解析 {"<key>":"value"}，同时兼容直接传 JSON 字符串 "value"。
func decodeStringField(reqJSON, key string) (string, error) {
	raw := strings.TrimSpace(reqJSON)
	if raw == "" {
		return "", fmt.Errorf("缺少 %s", key)
	}
	var direct string
	if json.Unmarshal([]byte(raw), &direct) == nil {
		if strings.TrimSpace(direct) == "" {
			return "", fmt.Errorf("缺少 %s", key)
		}
		return direct, nil
	}
	var obj map[string]json.RawMessage
	if err := json.Unmarshal([]byte(raw), &obj); err != nil {
		return "", fmt.Errorf("参数不是有效 JSON: %w", err)
	}
	field, ok := obj[key]
	if !ok {
		return "", fmt.Errorf("缺少 %s", key)
	}
	var val string
	if err := json.Unmarshal(field, &val); err != nil {
		return "", fmt.Errorf("%s 需为字符串", key)
	}
	val = strings.TrimSpace(val)
	if val == "" {
		return "", fmt.Errorf("缺少 %s", key)
	}
	return val, nil
}
