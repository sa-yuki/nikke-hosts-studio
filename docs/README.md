# 检测原理与开发指南

初次使用请看[快速开始](../README.md)或[随 ZIP 分发的使用说明](使用说明.txt)。版本差异见[变更记录](CHANGELOG.md)。

> 0.3.0 起桌面端采用 Go + Wails：检测引擎在 `internal/engine/`，界面在 `frontend/`。

## 推荐清单如何生成

1. **收集候选。** 主程序合并 hosts、内置地址、系统解析、公共 DNS（24 台 IPv4 + 21 台 IPv6，并行查询）和腾讯 DoH 的结果。它还尝试从 CloudFront 和 EdgeOne 探针域名获取动态边缘地址，全部通过目标域名证书校验。检测过程中，外部解析服务会收到相关域名查询。
2. **筛选连接。** 先用 TCP 443 预检（0.8 秒超时），再对每个地址族最快的若干候选用游戏域名执行严格 TLS 校验，检查证书链、域名和有效期。IPv4 和 IPv6 使用相同的校验条件。
3. **比较下载。** 优先用本机日志中的补包分片测速；缺少完整地址时结合补包 `ranges` 哈希、官方清单（`catalog.ndb`，NKDB 解密取 pak 名）寻找样本。通过 256KB 粗测后分别测单线程（2MB × 2 次取最好）和四线程（4 × 512KB 聚合）Range 下载。样本不确认属于当前补包时只作参考，最终按延迟 + 证书选择。
4. **按模式输出。** 自动模式为每个域名选一个地址，双栈模式每个地址族最多选一个。仅 IPv4 或仅 IPv6 模式会跳过没有对应地址的域名。切换模式后需要重新生成清单。

## 游戏版本和资源清单从哪里来

工具先向 NIKKE 官方 PC 启动器查询国际服正式版，再从客户端日志寻找 Windows 补丁目录。如果游戏版本与工具内置的记录一致，也会尝试内置目录。工具会读取官方 CDN 的 `latest-N.txt`，核对补丁版本并校验 `catalog.ndb` 文件头与偏移表。测速和下载清单共用这次校验的结果。

官方信息不足或校验失败时，工具才会尝试 GitHub 上的 EpinelPS 仓库及其镜像。仓库提供的目录也要通过官方 CDN 校验。已取得的官方游戏版本始终优先，工具会单独显示目录来源。

例如，游戏版本 `154.8.6` 对应的一次查询结果是补丁 `154.8.b19` 和清单 `latest-659.txt`。这三个编号分别来自启动器、补丁记录和清单文件名。找不到可用补丁时，工具仍可用 `StaticData.pack` 或历史文件估算 CDN 吞吐量，这些结果不参与补包速度排名。

## 本地文件

文件位于可执行文件所在目录（可用 `NIKKE_TOOL_HOME` 覆盖）。移动工具前请保留备份。

| 文件 | 用途 |
| --- | --- |
| `config.json` | 保存 IP 写入模式，环境变量 `NIKKE_TOOL_IP_MODE` 可覆盖 |
| `ipv6-seeds.txt` | 每行一个公网 IPv6 地址和一个域名，用空格分隔，可在「高级设置」添加 |
| `hosts-recommended.txt` | 最近一次生成的 hosts 推荐清单 |
| `default-check.txt` | 「地址体检」的检查结果 |
| `manifest_id.txt` | 上次通过校验的清单序号。设置 `NIKKE_TOOL_MANIFEST_ID` 可指定本次查询的序号，工具会保留原缓存 |
| `backup/*.bak` | 修改前的完整 hosts 文件 |
| `apply-log.txt` | 写入、恢复与复核记录 |

## 代码结构

| 路径 | 说明 |
| --- | --- |
| `main.go` / `app.go` | Wails 窗口配置、前端绑定方法、`--apply` / `--restore` 提权子进程入口 |
| `internal/engine/constants.go` `paths.go` | 域名、种子、DNS 列表、默认地址与本地路径 |
| `internal/engine/ip.go` `hosts.go` | IP 规范化/可用性判断、hosts 解析与原子写回、映射/种子解析 |
| `internal/engine/dns.go` | 手写 DNS 报文（UDP 53 / DoH）、并行解析、IPv6 出口探测、DNS 诊断 |
| `internal/engine/probe.go` | TCP 延迟、严格 TLS 校验、HTTP Range 下载与并发测速 |
| `internal/engine/catalog.go` `nkdb.go` | 版本/清单查询、日志扫描、测速目标选择、NKDB（AES-128-OFB + zlib）解密 |
| `internal/engine/discovery.go` | CloudFront / EdgeOne 动态边缘发现与缓存 |
| `internal/engine/scan.go` | 两段式测速、排名、写入推荐文件，事件推送（日志 / 进度 / 域名结果） |
| `internal/engine/hosts_apply.go` | 备份、按映射改写 hosts、UAC 提权（ShellExecuteW runas）、恢复 |
| `internal/engine/defaults.go` `extras.go` | 默认地址体检、状态汇总、IPv6 候选、测速路径 |
| `frontend/` | 原生 HTML/CSS/ES Modules 界面；深色 / 浅色双主题（默认跟随系统，`html[data-theme]` 切换），演示模式下可脱离 Wails 预览 |

## 测试与打包

在仓库根目录使用 Windows PowerShell、Go 1.23+ 和 Wails CLI v2：

```powershell
go test ./...
go test ./internal/engine -run TestLiveScan -v   # 真实网络冒烟测试（默认跳过）
$env:NIKKE_LIVE = "1"; go test ./internal/engine -run TestLiveScan -v
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1
```

也可以直接 `wails build -platform windows/amd64` 生成 `build\bin\nikke-hosts-studio.exe`。`build.ps1` 会先跑 `go test ./...`，再构建并在 `release/` 生成单文件 EXE、ZIP 和 `SHA256SUMS.txt`。[构建工作流](../.github/workflows/build.yml) 在主分支推送、拉取请求或手动运行时先测试再打包。推送标签时还会创建 GitHub Release。

[贡献指南](../CONTRIBUTING.md)列出修改检测和写入逻辑时的检查项。
