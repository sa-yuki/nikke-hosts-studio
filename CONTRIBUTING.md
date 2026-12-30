# 贡献指南

## 报告问题

提 issue 时请附上：

1. 你所在的界面（检测台 / 推荐清单 / 当前 hosts / 备份恢复 / 地址体检 / 高级设置）以及选择的 IP 模式与检测深度
2. 相关的界面日志或程序目录下 `apply-log.txt` 的片段，隐去用户名、账号、凭据和无关的 hosts 记录
3. 如果是登录失败，附上游戏日志的关键行：

```
%USERPROFILE%\AppData\LocalLow\com.proximabeta\NIKKE\Player.log
```

搜 `TlsException` / `Handshake failed` / `verify result`，把这几行贴出来。

## 改代码

### 先装预提交钩子（一次即可）

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-hooks.ps1
```

之后每次 `git commit` 都会自动检查：密钥泄露、超大文件、文件名大小写冲突。
检查不通过会阻止提交，用 `git commit --no-verify` 可临时跳过（不推荐）。

### 项目结构（Go + Wails）

- `internal/engine/`：纯 Go 检测引擎（DNS/DoH、TLS、Range 测速、NKDB 解密、扫描、hosts 写入与提权、体检）。修改检测逻辑改这里，并在 `internal/engine/engine_test.go` 补测试。
  - 平台分层：Windows 专属代码放 `hosts_apply_windows.go`（UAC、`ipconfig`）与 `catalog_windows.go`（游戏日志 / 安装目录路径）；非 Windows 由 `hosts_apply_other.go`、`catalog_other.go` 提供同名桩（写 hosts 返回明确错误、日志扫描返回空，检测走云端清单回退）。
  - 改动后除 Windows 全量构建外，请确认 `GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build ./internal/engine ./mobile` 仍可通过。
- `internal/desktop/`：Windows 专属实时下载速率监测（ETW）与局域网 DNS 共享服务（带非 Windows 编译桩）。
- `mobile/`：Android 端 gomobile 封装包，只暴露 `NewEngine(baseDir)`、`SetSink(EventSink)`、`Call(method, JSON)`、`Close()`，方法名与 `app.go` 对齐，不包含 hosts 写入逻辑。构建：`gomobile bind -target=android/arm64 -androidapi 26 -javapkg=com.sayuki.nikkehosts -o android/app/libs/nikkeengine.aar ./mobile`。
- `android/`：最小 WebView 壳（`MainActivity.kt` 本地资产服务 + VPN 授权回调、`EngineBridge.kt` JSON 桥分发、`MobileLocalApi.kt` 移动端本地方法），与 `frontend/src/shared/api/bridge.js` 的 `window.NikkeNative` / `window.__nikkeMobile` 协议一一对应。本地方法（`GetMobileState`、`StartAccel`、`StopAccel`、`ApplyRules`、`GetRuleHistory`、`RollbackRules`、`GetDnsLog`、`OpenVpnSettings`、`SetDnsMode`）由 Kotlin 直接处理，规则/历史/日志存在 `RuleStore.kt`（`vpn-rules.json`、`rule-history/`、`apply-log.txt`）。加速层：`AccelVpnController.kt`（授权 + 启停 + 状态）→ `AccelVpnService.kt`（VpnService 建 TUN，只路由虚拟 DNS `10.111.222.2/32`，per-app 优先、否则全机并排除自身）→ `DnsProxy.kt`（TUN IPv4/UDP DNS：命中域名 A/AAAA 返回推荐 IP、缺失族与 HTTPS/SVCB 等返回 NODATA；未命中转发底层 DNS；日志写 `DnsLog.kt` 的 `sharedDnsLog`）。改桥协议时两边与 `scripts/mobile-bridge.test.mjs` 需同步更新（`node --test scripts/mobile-bridge.test.mjs`）。
- `app.go` / `main.go`：Wails 绑定方法、事件转发与 `--apply` / `--restore` 提权子进程入口。
- `frontend/`：**Vue 3 + TypeScript + Vite + Tailwind CSS v4** 界面（需要 Node.js 22+，构建产物输出至 `frontend/dist/` 并内嵌进 exe / APK）；`src/shared/api/demo.js` 与 `network-demo.js` 让页面脱离 Wails 也能用模拟数据预览。`src/desktop/` 为桌面端工作台，`src/mobile/` 为 Android 移动端界面，`src/shared/` 放三端桥（`api/bridge.js` 保持纯 ESM 无 DOM 依赖以兼容 `scripts/mobile-bridge.test.mjs`）、共享 stores、selectors、设计 Token 与基础组件。
- `scripts/`：预提交钩子（纯 Shell）、安装脚本、Android 构建脚本及桥契约/域名覆盖测试。

改完请自测：

```powershell
npm --prefix frontend run typecheck
npm --prefix frontend test
node --test scripts/forum-coverage.test.mjs scripts/level-infinite-pass.test.mjs scripts/mobile-bridge.test.mjs scripts/mobile-ui.test.mjs scripts/network-ui.test.mjs
go build ./...
go test ./...
go vet ./...
# 真实网络冒烟（可选，约 1 分钟，会测速但不改系统 hosts）
$env:NIKKE_LIVE = "1"; go test ./internal/engine -run TestLiveScan -v
# 界面预览（演示模式：/ 为桌面端，/mobile.html 为移动端）
npm --prefix frontend run dev
```

### 四条硬性要求

1. **证书必须做严格校验**，不能只比对 SAN。
   只比对 SAN 会放行过期证书，导致游戏登录失败。
   相关函数：`strictTLSCheck()`（`internal/engine/probe.go`）。IPv4 / IPv6 使用同一套校验，不能因为地址族放行。

2. **下载域名必须测吞吐**，不能只看延迟。
   延迟低的节点下载可能慢一个数量级。相关函数：`downloadOnce()` / `downloadKbps()` / `downloadMulti()`。

3. **改 hosts 前必须备份**，且只改文件里列出的域名。
   相关函数：`applyHosts()`（`internal/engine/hosts_apply.go`）。

4. **换地址族时要清理旧行。**
   写入映射后，同一域名下不在目标集合里的地址（尤其是另一族的旧 AAAA）必须删除，
   否则 Windows 会优先走旧的 IPv6，导致「写入成功但没生效」。
   相关函数：`applyHosts()`，测试在 `internal/engine/engine_test.go`。

打包前跑一遍：

```powershell
powershell -ExecutionPolicy Bypass -File build.ps1
```

## 提交 PR

- 一个 PR 做一件事，别把重构和新功能混在一起
- 说明「改了什么」和「怎么验证的」
- 涉及新域名或新 IP 段的，附上实测数据（延迟 / 证书有效期 / 吞吐）
