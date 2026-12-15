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
- `app.go` / `main.go`：Wails 绑定方法、事件转发与 `--apply` / `--restore` 提权子进程入口。
- `frontend/`：原生 HTML/CSS/ES Modules 界面，无构建步骤；`frontend/demo.js` 让页面脱离 Wails 也能用模拟数据预览。
- `scripts/`：预提交钩子（纯 Shell）与安装脚本。

改完请自测：

```powershell
go build ./...
go test ./...
go vet ./...
# 真实网络冒烟（可选，约 1 分钟，会测速但不改系统 hosts）
$env:NIKKE_LIVE = "1"; go test ./internal/engine -run TestLiveScan -v
# 界面预览（演示模式，任选一种静态服务器）
npx serve frontend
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
