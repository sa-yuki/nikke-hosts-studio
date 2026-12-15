# NIKKE Hosts Studio

在 Windows 上比较《胜利女神：NIKKE》国际服 CDN 节点的连接延迟、TLS 证书和真实下载速度，按域名生成 hosts 推荐清单。**检测引擎与界面全部用 Go + Wails 实现，单个 exe 即可运行，无需额外运行时。**

| 深色主题 · 检测台 | 浅色主题 · 检测台 |
| --- | --- |
| ![深色主题检测台](docs/screenshots/scan.png) | ![浅色主题检测台](docs/screenshots/light-scan.png) |

> 更多截图 —— 深色：[检测结果与候选明细](docs/screenshots/results.png) · [推荐清单](docs/screenshots/recommend.png) · [备份恢复](docs/screenshots/backups.png) · [高级设置](docs/screenshots/settings.png)
> 浅色：[检测结果](docs/screenshots/light-results.png) · [推荐清单](docs/screenshots/light-recommend.png) · [备份恢复](docs/screenshots/light-backups.png) · [地址体检](docs/screenshots/light-defaults.png) · [高级设置](docs/screenshots/light-settings.png)

## 功能一览

| 页面 | 能做什么 |
| --- | --- |
| **检测台** | 选择 IP 写入模式（自动 / 仅 IPv4 / 仅 IPv6 / 双栈）、检测深度（完整含下载测速 / 快速）与域名，实时查看雷达进度和引擎日志；结果按**服务器**归组——同一个 IP 只出现一次，下面列出它服务的所有域名，点击域名可展开候选明细（延迟、证书、单线程与四线程速度） |
| **推荐清单** | 按服务器分组核对上次生成的 hosts 清单，逐域名对比当前 hosts（已一致 / 需更新 / 未写入 + 当前旧 IP），一键写入并查看写入日志 |
| **当前 hosts** | 按服务器分组查看生效中的 NIKKE 记录、IPv4 / IPv6 数量、与推荐清单的差异，以及 hosts 原始行 |
| **备份恢复** | 每次写入前自动备份整个 hosts；按时间线选择备份恢复，附带 apply-log.txt 操作记录 |
| **地址体检** | 不依赖游戏日志，逐条检查 hosts 现有记录与内置默认地址的延迟、证书与速度；可把通过检查的缺失项补入 hosts |
| **高级设置** | 添加 / 测试 / 移除手填 IPv6 候选、探测 IPv6 出口、设置 cloud 测速路径、测试内置 IPv4 / IPv6 DNS、查看本地文件位置 |

界面提供**深色 / 浅色两套主题**（墨黑 + 霓虹绯红 / 暖白 + 绯红），默认「跟随系统」——随 Windows 的浅色或深色模式自动切换；也可以在右上角手动固定为浅色或深色，选择会保存在本地。

## 第一次使用

1. 在 [Releases](https://github.com/sa-yuki/nikke-hosts-studio/releases) 下载 `nikke-hosts-studio.exe`（或完整解压 `nikke-hosts-studio.zip`），放到可写目录双击运行。
2. 在「检测台」选择 **完整检测**（首次推荐，约 1 分钟；测速会消耗流量，只想检查连接和证书可选快速检测），点击 **开始检测**。
3. 检测完成后展开结果核对每个域名的推荐 IP；确认无误后点 **写入 hosts**，在 Windows 弹出的「用户账户控制」窗口选择 **是**。
4. 到「当前 hosts」确认记录生效，重启游戏验证。若登录或下载变差，到「备份恢复」选择修改前的备份还原。

> **恢复会替换整个 hosts 文件。** 如果之后还改过其他域名，请先保存这些改动。卸载前先恢复，再删除工具目录和备份。

## 如何判断结果

- **证书先过关。** 每个候选都做严格 TLS 校验（信任链、域名、有效期）。延迟低但证书不符或过期的地址不会进入推荐。
- **下载看吞吐。** 优先用本机日志里的补包分片测速，缺少时从官方清单（`catalog.ndb` 解密）和补包 ranges 中寻找样本。四线程总速度优先，单线程速度次之；样本不属于当前补包时只作参考，最终按延迟 + 证书选择。
- **动态边缘发现。** `cloud.nikke-kr.com` 通过 CloudFront 探针域名发现当前 IPv4 / IPv6 边缘，其它域名通过 EdgeOne 探针发现 IPv6 候选，全部要通过目标域名的证书校验。
- **同一服务器集中展示。** 多个域名常共用同一台 CDN 边缘节点（例如三个主域名共享一个 IP、各服网关共享一个 IP）；检测结果、推荐清单与当前 hosts 都按服务器 IP 归组，便于一眼看清“哪台服务器服务哪些域名”。
- **写入只改清单域名。** 自动备份整个 hosts 文件后，替换 / 清理目标域名的旧记录（含另一地址族的旧行），保留其它域名、注释与对齐；写入后自动 `ipconfig /flushdns` 并复核解析。

固定 IP 会改变本机访问对应域名的方式。换网络或遇到 CDN 调整后建议重新检测。游戏可能从其他资源域名下载，单个节点测速无法代表整个更新过程。

## 本地文件

数据保存在程序（exe）所在目录，也可以用环境变量 `NIKKE_TOOL_HOME` 指定。移动工具前请连同配置与 backup 一起保留。

| 文件 | 用途 |
| --- | --- |
| `config.json` | 保存 IP 写入模式；环境变量 `NIKKE_TOOL_IP_MODE` 可覆盖 |
| `hosts-recommended.txt` | 最近一次生成的 hosts 推荐清单 |
| `backup/*.bak` | 每次写入前的完整 hosts 备份 |
| `apply-log.txt` | 写入、恢复与复核记录 |
| `ipv6-seeds.txt` | 手填 IPv6 候选（每行 `IP 域名`） |
| `default-check.txt` | 默认地址体检报告 |
| `manifest_id.txt` / `catalog.ndb` | 官方清单序号缓存与按需下载的解密源 |
| `speed_path.txt` / `speed_path_meta.json` | 手动指定的测速路径及其来源 |

## 从源码构建

需要 Windows、Go 1.23+、[Wails CLI v2](https://wails.io)（`go install github.com/wailsapp/wails/v2/cmd/wails@v2.11.0`）和 WebView2 运行时（Windows 10/11 自带）。

```powershell
git clone https://github.com/sa-yuki/nikke-hosts-studio.git
cd nikke-hosts-studio
go test ./...
wails build -platform windows/amd64
# 产物：build\bin\nikke-hosts-studio.exe
```

也可以直接运行 `powershell -ExecutionPolicy Bypass -File .\build.ps1`，脚本会自动跑测试、构建并把 exe / zip / SHA256SUMS 放到 `release\`。

界面预览：用任意静态文件服务器打开 `frontend/`（例如 `npx serve frontend` 或 VS Code Live Server），不带 Wails 时会自动进入**演示模式**，用模拟数据驱动全部页面。

### 项目结构

```
main.go / app.go         Wails 启动入口、绑定方法、提权子进程模式
internal/engine/         纯 Go 检测引擎（DNS/DoH、TLS、测速、NKDB、扫描、hosts、体检）
frontend/                原生 HTML/CSS/ES Modules 界面（无构建步骤，内嵌进 exe）
assets/                  应用图标
scripts/                 预提交钩子与安装脚本
docs/                    使用说明、原理、变更记录
```

[操作与排错](docs/使用说明.txt) · [检测原理与构建](docs/README.md) · [变更记录](docs/CHANGELOG.md) · [贡献指南](CONTRIBUTING.md) · [MIT 许可证](LICENSE)
