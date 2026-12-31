# NIKKE Hosts Studio

Windows 上的《胜利女神：NIKKE》国际服、[Level Infinite Pass 账号入口](https://pass.levelinfinite.com/)及官方论坛（[blablalink.com](https://www.blablalink.com)）hosts 加速工作台：自动收集游戏、账号与官方论坛各域名的 CDN 候选节点，逐一检测 TCP 延迟、严格 TLS 证书与真实下载吞吐，生成按域名给出的 hosts 推荐清单，并可一键备份、写入与恢复。

检测引擎与界面全部使用 **Go + Wails** 实现，前端资源内嵌在可执行文件中，单个 `exe` 即可运行，无需安装额外运行时。

> 设计来源：本项目基于 [beijie318/nikke-hosts-tool](https://github.com/beijie318/nikke-hosts-tool) 的设计与检测思路，使用 Go + Wails 重写为图形化工作台；版本查询的部分备用数据源与 NKDB 清单格式参考了 [EpinelPS/EpinelPS](https://github.com/EpinelPS/EpinelPS)。详见[设计来源与致谢](#设计来源与致谢)。

## 功能一览

| 页面 | 能做什么 |
| --- | --- |
| 优选检测 | 查看雷达进度、引擎日志与检测结果，随时开始 / 取消检测；右上角抽屉可配置 IP 写入模式（自动 / 仅 IPv4 / 仅 IPv6 / 双栈）、检测深度（完整含下载测速 / 快速）与按「核心 / 官方论坛 / 国际服 / 日服 / 北美服 / 韩服 / 东南亚服 / 港澳台服」分组勾选的目标域名。结果按**服务器**归组，同一 IP 只出现一次，点击域名可展开全部候选的延迟、证书、测速明细（联机网关候选额外显示 P95 / 抖动 / 重传等稳定性指标） |
| 规则与 hosts | 集成「推荐清单 / 生效 hosts / 备份恢复」三视图：按服务器核对推荐差异并一键写入、查看生效记录与 hosts 原始行并支持**一键清空**（清空前置完整备份、只移除本工具管理的域名、完成后刷新 DNS 缓存）、预览历史备份差异并按时间线恢复，附带 `apply-log.txt` 操作记录 |
| 监测与共享 | 「游戏实时接收速度」按进程监测游戏 / 启动器的实时接收速率、各远端 IP 流量与 60 秒趋势；「共享给手机」支持 **iOS 代理模块**（Shadowrocket / Stash / Clash / Surge / Loon / Egern 扫码或导出直连模块，导入后可关电脑）与**局域网 DNS**（免 App 备选） |
| 网络诊断 | 集成「默认地址体检 / 内置 DNS 与 DoH 诊断 / IPv6 出口与候选」：不依赖游戏日志检查 hosts 现有记录与内置默认地址并补入缺失项，测试内置 IPv4 / IPv6 / DoH 连通性，探测 IPv6 出口及管理手填 IPv6 候选 |
| 系统设置 | 设置 cloud 测速路径缓存、切换浅色 / 深色 / 跟随系统主题、查看本地数据文件与快速打开程序数据目录 |

> 启动时会探测本机 IPv6 出口；没有可用的 IPv6 环境时，会自动禁用 IPv6 写入模式、AAAA / IPv6 DNS 检测、IPv6 候选与动态发现、IPv6 诊断与 IPv6 体检，仅使用 IPv4。接入 IPv6 网络后可在「网络诊断 → IPv6 出口与候选」点击「重新探测 IPv6 出口」恢复。

Level Infinite Pass 账号入口及相关页面依赖默认参与检测。点击「优选检测 → 调整参数 → 核心与账号 26 项」可一次选中 5 个游戏核心域名和 21 个账号相关域名；共用的图片、登录 SDK 和性能上报域名会一并选中。账号相关域名按各自的候选地址检测延迟和 TLS 证书，生成推荐清单后可写入 hosts。

以下清单来自实际页面请求和生产登录 / 客服 SDK，覆盖首页、商城、奖励、支持及账号页面的相关依赖：

| 用途 | 域名 |
| --- | --- |
| 页面与账号接口 | `pass.levelinfinite.com`、`api-pass.levelinfinite.com`、`content.levelinfinite.com`、`sg-act.playerinfinite.com`、`account.levelinfinite.com`、`li-sg.intlgame.com` |
| 共用组件与图片 | `common-web.intlgame.com`、`sg-lipcommunity.playerinfinite.com`、`sg-lipcommunity-cdn.levelinfinite.com` |
| Cookie 配置与定位 | `cdn-apac.onetrust.com`、`geolocation.onetrust.com` |
| 验证码 | `global.captcha.gtimg.com`、`sg.captcha.qcloud.com` |
| 链接、监控与统计 | `openapi.smartlink.intlgame.com`、`cdn-go.cn`、`sg-dr.intlgame.com`、`rumt-sg.com`、`www.google-analytics.com`、`www.googletagmanager.com` |
| 客服 | `cdn.aihelp.net`、`iegg.aihelp.net` |

「官方论坛」分组包含 20 个 blablalink 相关域名：原有主站、API、图片、静态资源和上报服务，加上实际登录组件使用的 `aws-na.intlgame.com`、`aws-na-dr.intlgame.com`、`sg.intlgame.com`、`sg-dr.intlgame.com`、`global.captcha.gtimg.com`，以及 Cookie 服务 `cdn-apac.onetrust.com`、`geolocation.onetrust.com`、`privacyportal-apac.onetrust.com`。共用域名可同时出现在「核心」和「官方论坛」分组，点击任一分组即可选中，最终检测与写入按域名去重。

嵌入视频的 `www.youtube.com` 也已登记，但不提供未经验证的固定 IP：检测只使用当时的解析结果，要求 TLS 证书和 `/iframe_api` 资源均可用。当前网络下播放器请求失败时会跳过该域名，保留原记录；论坛 DNS 加速不保证第三方视频能够播放。

界面使用 **Vue 3 + TypeScript + Vite + Tailwind CSS v4** 构建（构建产物内嵌至可执行文件与 APK）；提供深色 / 浅色两套主题（含日志终端同步切换），默认跟随系统偏好，也可在顶栏手动切换。

> 以上为 Windows 桌面端（`frontend/index.html`）的页面。Android 版使用独立的一套移动端界面（`frontend/mobile.html`），详见 [Android 移动端](#android-移动端)。

## 界面预览

以下截图来自浏览器演示模式（模拟数据），展示各页面的真实布局。

**优选检测（浅色）** — 扫描完成后按服务器归组，同一 IP 只显示一次，点击域名可展开全部候选的延迟 / 证书 / 测速明细：

![优选检测（浅色）](docs/screenshots/scan.png)

**优选检测（深色）** — 同一界面的深色主题：

![优选检测（深色）](docs/screenshots/scan-dark.png)

**检测参数抽屉** — 写入模式、检测深度与按区服分组的域名勾选：

![检测参数抽屉](docs/screenshots/config.png)

**规则与 hosts（推荐清单）** — 按服务器核对生成的 hosts 清单，逐域名显示与当前 hosts 的差异：

![规则与 hosts（推荐清单）](docs/screenshots/recommend.png)

| 生效 hosts | 备份恢复 |
| --- | --- |
| ![生效 hosts](docs/screenshots/hosts.png) | ![备份恢复](docs/screenshots/backups.png) |

| 实时下载速率监测 | 手机共享（iOS 代理模块扫码） |
| --- | --- |
| ![实时下载速率监测](docs/screenshots/network-monitor.png) | ![手机共享（iOS 代理模块扫码）](docs/screenshots/network-share.png) |

| 网络诊断（默认地址体检） | 系统设置 |
| --- | --- |
| ![网络诊断（默认地址体检）](docs/screenshots/defaults.png) | ![系统设置](docs/screenshots/settings.png) |

## 检测与推荐逻辑

1. **收集候选**：合并 hosts 现有记录、内置地址、系统解析、公共 DNS（50 台 IPv4 + 41 台 IPv6 并行查询）与 DoH（doh.pub / 223.5.5.5）结果；并通过 CloudFront / EdgeOne 探针域名发现当前动态边缘地址，所有候选都要通过目标域名的证书校验。联机网关域名（`*-lobby.nikke-kr.com` / `*-match.nikke-kr.com`）还会合并同族所有区服的种子候选，由严格 TLS 校验筛掉证书不符的地址。
2. **筛选连接**：TCP 443 预检后，对每个地址族最快的若干候选执行严格 TLS 校验（信任链、域名、有效期），区分过期 / 不符 / 不受信 / 超时；IPv4 与 IPv6 使用同一套标准。
3. **比较下载**：下载域名必须实测吞吐。优先使用本机游戏日志中的补包分片，缺少时结合补包 `ranges` 与本地已有的官方清单（`catalog.ndb`，NKDB 解密）寻找样本（不会为了枚举分片名联网下载整个清单），依次进行 256 KB 粗测、单线程 2 MB 测速与四线程聚合测速；样本不确认属于当前补包时仅作参考。官方清单与测速样本优先通过该域名实测最快的候选地址获取。
4. **联机网关稳定性**：通过证书校验的 `*-lobby` / `*-match` 候选会预热 1 次后连续建连 10 次，统计最小 / 平均 / P95 延迟、抖动（P95 − P50）、重传尖峰（超过 max(2×P50, P50+300 ms)）与失败次数；排序按稳定性得分（P95 + 抖动 + 重传×80 + 失败×500）从低到高，而不是只看 4 次握手的最小值，检测台会展示每个候选的 P95 / 抖动 / 重传指标。
5. **论坛 HTTP 检测**：官方论坛候选在严格 TLS 校验后，使用固定 IP、正确 Host/SNI 检测指定页面 / 资源 / 服务路径，按 HTTP 响应耗时优先排序，失败节点不参与推荐。部分服务根路径正常返回 401 / 403 / 404 / 405，此时只确认 HTTP 服务有响应，不代表已验证所有登录接口。论坛分组还包含 `rumt-sg.com` 性能上报和 `na-report.playerinfinite.com` 统计上报；性能上报使用无数据的跨域预检，不发送统计数据。
6. **按模式输出**：「自动」为每个域名选一个实测最优地址；「双栈」每个地址族最多选一个；仅 IPv4 / 仅 IPv6 只准备、检测对应地址族，跳过没有对应地址的域名。快速检测复用 TCP 预检延迟，省去非网关节点的重复完整采样；论坛域名始终以 HTTP 响应耗时为排序依据（TCP 延迟作次关键字，完整检测下也不再额外做完整 TCP 采样）；联机网关仍保留稳定性检测。

写入 hosts 时遵循四条约束：严格校验证书、下载域名测吞吐、写入前完整备份、切换地址族时清理旧行。写入只改动清单中的域名，保留其它记录、注释与对齐，完成后自动执行 `ipconfig /flushdns` 并复核解析；需要管理员权限时会重新启动自身并弹出 UAC 确认。

> 账号 / 论坛共用及第三方依赖（如统计、验证码、Cookie、客服与视频域名）也会被识别为本工具管理的记录。如果 hosts 中原本存在你自建的映射（例如用这些域名屏蔽统计或视频），写入推荐会覆盖对应行，「一键清空」也会移除这些记录；操作前请先核对推荐清单和备份，必要时先还原或手动保留自建记录。

## 快速开始

1. 从 [Releases](https://github.com/sa-yuki/nikke-hosts-studio/releases) 下载 `nikke-hosts-studio.exe`（或完整解压 `nikke-hosts-studio.zip`），放到可写目录后运行。系统需要 WebView2 运行时，Windows 10 / 11 一般已自带。
2. 在「检测设置」中保持默认的「自动」模式与「完整检测」（约 1 分钟；按流量计费的网络可先选「快速检测」），点击「开始检测」。
3. 核对结果后点击「写入 hosts」，在 Windows 弹出的「用户账户控制」窗口选择「是」。
4. 到「当前 hosts」确认记录生效，再重启游戏验证。若登录或下载变差，到「备份恢复」还原写入前的备份。

> 恢复会替换整个 hosts 文件。如果之后还改过其它域名，请先保存这些改动。删除程序不会撤销系统改动，请先恢复再卸载。

换网络或遇到 CDN 调整后建议重新检测。固定 IP 只影响本机对相应域名的解析，单个节点测速也不代表整个更新过程。

## Android 移动端

Android 版使用独立的移动端界面（`frontend/mobile.html` + `frontend/src/mobile/`），不再把桌面端的三栏工作台压进手机屏幕：底部 4 个 Tab、单列触控布局、底部弹层，适配 Android 15 的 edge-to-edge 与安全区。检测引擎与桌面端完全共用，生效方式由写入 hosts 改为**本地 VPN 的 DNS 覆盖**——只接管规则内域名（NIKKE 游戏、账号平台与官方论坛）的解析，不中转其它流量。

| 加速 | 检测 | 规则 |
| --- | --- | --- |
| ![移动端加速](docs/screenshots/mobile-home.png) | ![移动端检测](docs/screenshots/mobile-scan.png) | ![移动端规则](docs/screenshots/mobile-rules.png) |

| 检测结果 | 规则历史 | 设置 |
| --- | --- | --- |
| ![移动端检测结果](docs/screenshots/mobile-scan-result.png) | ![移动端规则历史](docs/screenshots/mobile-rules-history.png) | ![移动端设置](docs/screenshots/mobile-settings.png) |

| 启用加速确认 | 深色主题 |
| --- | --- |
| ![移动端启用加速弹层](docs/screenshots/mobile-sheet-accel.png) | ![移动端深色主题](docs/screenshots/mobile-home-dark.png) |

- **加速**：大号电源键一键启停；运行中显示已接管域名数、解析地址数、启用时间；下方是解析命中统计、最近 DNS 拦截记录（命中 / 直通）与生效规则预览。
- **检测**：顶部配置条直达检测设置；渐变扫描 Hero 显示雷达进度、当前阶段与实时日志预览（可展开完整日志）；完成后按服务器手风琴展示推荐节点，点域名弹出候选明细（延迟 / 证书 / 测速）。
- **规则**：分段切换「推荐清单 / 生效规则 / 规则历史」。推荐清单按服务器核对并对比生效规则，底部固定主按钮「应用并启用加速」或「更新生效规则（热加载）」；历史快照可一键回滚，并保留操作记录。
- **设置**：检测设置（写入模式 / 检测深度 / 按分组勾选域名）、IPv6 候选、cloud 测速路径、内置 DNS 诊断、DNS 接管范围（仅目标游戏 / 全机 DNS）、系统 VPN 设置、浅色 / 深色主题与数据目录。
- **全机 DNS 模式**：默认仅接管目标游戏（per-app），其它 App 不受影响；如需让浏览器等 App 也命中账号与论坛等加速规则，在「设置 → DNS 接管范围」切换为「全机 DNS」，再停止并重新启用加速。全机模式只改写规则内域名（NIKKE 游戏、账号平台与官方论坛）的解析，其它域名照常转发系统 DNS，并自动排除本应用避免回环；找不到目标游戏时也会自动使用全机模式。

在 Android 浏览器中使用账号加速时，选择「核心与账号」完成检测、应用整组推荐规则，并使用「全机 DNS」模式。切换 DNS 接管范围后需停止并重新开启加速。

浏览器里也可以直接预览移动端界面：运行 `npm --prefix frontend run dev` 后打开 `/mobile.html` 即进入演示模式（URL 加 `vpn=1` 预览加速运行中状态，`page=rules&rtab=history` 直达规则历史，`autoscan=1` 自动跑一次检测，`sheet=accel` 直接打开确认弹层）。前端单测与域名覆盖冒烟测试：`npm --prefix frontend test` 与 `node --test scripts/forum-coverage.test.mjs scripts/level-infinite-pass.test.mjs scripts/mobile-bridge.test.mjs scripts/mobile-ui.test.mjs scripts/network-ui.test.mjs`。

## Windows 实时速度与手机共享

在「监测与共享」开启「实时监测」，选择实际下载的游戏、启动器及下载子进程，必要时确认 Windows 管理员授权。界面每秒显示接收速率、各远端 IP 的流量和最近 60 秒趋势。进程的其他请求和协议开销也可能计入，读数与游戏补丁进度或磁盘写入速度有差异。多个域名共用 IP 时只显示关联信息。未运行、采样中、丢事件和采集失败分别显示状态，原检测台的主动测速保留。

「共享给手机」提供两种方式（与实时监测相互独立）：

- **iOS 代理模块（推荐）**：针对手机已装 **Shadowrocket（小火箭）、Stash、Clash Mi / Mihomo、Surge、Loon、Egern** 的 iOS 用户。支持从「当前 hosts」或「最近推荐清单」（免改电脑 hosts）生成标准模块 / 覆写文件（`.sgmodule` / `.stoverride` / `.yaml` / `.plugin`），默认附带 `DIRECT` 直连规则并自动排除 YouTube / Google 统计等第三方域名。离线复制原文或保存文件无需管理员权限；开启局域网扫码分发后在专用网络临时高位端口提供所有客户端格式与通用 Safari 引导页（同子网 + 随机令牌防护，退出自动清理防火墙）。手机扫码导入后即可停止分发或关闭电脑，**不会断网**，外出使用 5G 同样有效；Clash / Mihomo 同时提供「独立直连配置」（无订阅直接可用）与「覆写片段」（合并已有订阅）。
- **局域网 DNS（免 App 备选）**：从当前 hosts 筛选已登记域名。选择可信的 Windows 专用网络网卡，预览并确认后启动本地 DNS。手机连接同一网络并手动填写显示的 DNS 地址，可查看映射命中、空答案、普通转发和失败。写入、清空或恢复电脑 hosts 后，需再次预览确认才更新共享规则。手机下载直接连接服务器，电脑只提供 DNS；部分 Android 机型需静态 IP 才能修改 Wi-Fi DNS，私人 DNS、加密 DNS、VPN 和路由器 IPv6 DNS 可能绕过共享。电脑退出、睡眠、关机或换 IP 后，手机可能无法解析普通网站，请提前保存原设置并在停止前恢复。

本版本已完成本地协议、多客户端格式生成、HTTP 子网/令牌守卫、身份与速率归属测试。真实游戏下载进程和 iPhone/Android 与路由器的兼容情况仍需实机验证。技术方案见 [规划](docs/live-speed-and-lan-dns-plan.md)。

## 本地数据文件

所有运行数据默认保存在程序所在目录（便携模式），可用环境变量 `NIKKE_TOOL_HOME` 指定。移动程序时请连同数据一起保留。

| 文件 | 用途 |
| --- | --- |
| `config.json` | 保存 IP 写入模式 |
| `hosts-recommended.txt` | 最近一次生成的 hosts 推荐清单 |
| `backup/*.bak` | 每次写入前的完整 hosts 备份 |
| `apply-log.txt` | 写入、清空、恢复与复核记录 |
| `ipv6-seeds.txt` | 手填 IPv6 候选（每行 `IP 域名`） |
| `default-check.txt` | 地址体检报告 |
| `manifest_id.txt` / `catalog.ndb` | 官方清单序号缓存与按需下载的解密清单 |
| `speed_path.txt` / `speed_path_meta.json` | 手动指定的测速路径及其来源 |

环境变量（一般不需要）：

| 变量 | 作用 |
| --- | --- |
| `NIKKE_TOOL_HOME` | 指定数据目录 |
| `NIKKE_TOOL_HOSTS` | 指定 hosts 文件路径（测试用） |
| `NIKKE_TOOL_IP_MODE` | 覆盖写入模式：`auto` / `ipv4` / `ipv6` / `both` |
| `NIKKE_TOOL_MANIFEST_ID` | 强制指定本次查询的官方清单序号 |

## 从源码构建

需要 Windows、Go 1.24+、Node.js 22+、Wails CLI v2 与 WebView2 运行时。

```powershell
git clone https://github.com/sa-yuki/nikke-hosts-studio.git
cd nikke-hosts-studio
npm --prefix frontend ci
npm --prefix frontend run build
go test ./...
wails build -platform windows/amd64
# 产物：build\bin\nikke-hosts-studio.exe
```

也可以直接运行打包脚本，它会自动检查 Wails CLI、跑测试并产出发布文件：

```powershell
powershell -ExecutionPolicy Bypass -File .\build.ps1
# 产物：release\nikke-hosts-studio.exe、nikke-hosts-studio.zip、SHA256SUMS.txt
```

真实网络冒烟测试默认跳过，设置 `NIKKE_LIVE=1` 后运行（会测速，但不会修改系统 hosts）：

```powershell
$env:NIKKE_LIVE = "1"; go test ./internal/engine -run TestLiveScan -v
```

界面预览：运行 `npm --prefix frontend run dev`（或先 `build` 再 `preview`），脱离 Wails 时会自动进入演示模式，用模拟数据驱动全部页面（`/` 为桌面端，`/mobile.html` 为移动端）。

移动端链路：Android 端加载构建后的 `frontend/dist/mobile.html`，前端通过 `window.NikkeNative.invoke(requestId, method, reqJSON)` 调用 `mobile.Engine.Call`（或 Kotlin 本地方法 `GetMobileState / StartAccel / StopAccel / ApplyRules / GetRuleHistory / RollbackRules / GetDnsLog / OpenVpnSettings / SetDnsMode`），原生侧用 `window.__nikkeMobile.resolve / event` 回包与推送事件；`window.__nikkeBack` 处理系统返回键，`NikkeNative.setSystemBars` 同步状态栏图标深浅。契约与界面测试无需 Android 环境：`npm --prefix frontend test` 及 `node --test scripts/forum-coverage.test.mjs scripts/level-infinite-pass.test.mjs scripts/mobile-bridge.test.mjs scripts/mobile-ui.test.mjs scripts/network-ui.test.mjs`；构建 Android 壳（需 Android SDK / NDK、Gradle、JDK 17+）：`powershell -ExecutionPolicy Bypass -File scripts\build-android.ps1`。

GitHub Actions 在 `main` 推送、PR 与 tag 上同时产出 Windows 与 Android 包：Android 作业先用 gomobile 生成 `nikkeengine.aar`，再打 `arm64-v8a` Debug APK（`app-debug.apk`），产物见 Actions Artifacts；打 tag 时 APK 与校验和会附到 Release。

### 项目结构

```
main.go / app.go         Wails 启动入口、前端绑定方法、--apply / --restore 提权子进程入口
internal/engine/         纯 Go 检测引擎
  dns.go                 DNS 报文（UDP / DoH）、并行解析、IPv6 出口探测
  probe.go               TCP 延迟、严格 TLS 校验、HTTP Range 测速
  catalog.go / nkdb.go   版本与清单查询、日志扫描、NKDB 解密、测速样本选择
  discovery.go           CloudFront / EdgeOne 动态边缘发现与缓存
  scan.go                扫描流程、排名与推荐文件生成
  hosts.go / hosts_apply.go  hosts 解析、备份、改写与恢复流程（公共部分）
  hosts_apply_windows.go     UAC 提权、ipconfig 刷新（Windows 专属）
  hosts_apply_other.go       非 Windows 桩：写入流程返回明确错误，由平台加速层接管
  catalog_windows.go / catalog_other.go  游戏日志扫描（Windows）/ 空实现（Android 等走云端清单回退）
  defaults.go / extras.go    地址体检、状态汇总、IPv6 候选、测速路径
internal/desktop/        Windows 实时下载速度监测（ETW）与局域网 DNS 共享服务
mobile/                  Android gomobile 封装（JSON 调用 + 事件回调，不含 Windows 逻辑）
android/                 Android 最小 WebView 壳（MainActivity + EngineBridge，加载构建后的 mobile.html 并接 mobile/）
frontend/                Vue 3 + TypeScript + Vite + Tailwind CSS v4 界面（构建产物 frontend/dist/ 内嵌进 exe / APK）
  index.html / mobile.html   桌面端与移动端双入口
  src/desktop/               桌面端工作台（DesktopApp、desktopStore、视图、弹窗、外壳与 Vitest 测试）
  src/mobile/                Android 移动端界面（4 Tab 视图、子页面、底部弹层、mobileStore 与 Vitest 测试）
  src/shared/                共享层（三端桥 api/bridge.js、演示数据、domains 常量、selectors、stores、通用组件与 composables）
  src/styles/                共享设计 Token（tokens.css）、基础样式（base.css）与桌面/移动样式
assets/                  应用图标
scripts/                 预提交钩子与安装脚本、Android 构建脚本、桥契约与域名覆盖测试
```

## 设计来源与致谢

本项目的设计基于 [beijie318/nikke-hosts-tool](https://github.com/beijie318/nikke-hosts-tool)（MIT License，Copyright (c) 2026 nikke-hosts-tool contributors）。

原项目以 Python 命令行工具的形式，验证并总结了「严格校验证书、下载域名实测吞吐、写入前完整备份、切换地址族清理旧行」等核心做法，以及证书过期、`cloud.nikke-kr.com` 不可删除、延迟低不等于下载快等多条实测结论。本项目沿用其设计思路，使用 Go + Wails 重写为带界面的桌面工作台，并扩展了双栈 / IPv6、动态边缘发现、区服分组与地址体检等能力。

版本查询与官方清单解析部分参考了 [EpinelPS/EpinelPS](https://github.com/EpinelPS/EpinelPS)（AGPL-3.0，Copyright (c) EpinelPS contributors）：项目从中借鉴了游戏版本备用数据源（`gameconfig.json` 的坐标）与 NKDB 清单的公开文件格式说明。本项目的 NKDB 解析与解密代码使用 Go 标准库独立编写，未复制其源代码；相关实现仅用于读取官方公开清单以挑选测速样本，不构成对 EpinelPS 程序的修改、衍生或分发。EpinelPS 的 AGPL-3.0 仅作用于其自身代码，不传染本项目。

感谢以上项目作者及所有贡献者。

[贡献指南](CONTRIBUTING.md) · [MIT 许可证](LICENSE)
