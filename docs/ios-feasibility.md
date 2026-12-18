# iOS 版本可行性研究

> 评估日期：2026-12-18 · 代码基线：`main` @ `4e64691`（v1.1.0，Windows + Android 已发布）
> 范围：在现有 Go 检测引擎与移动端界面的基础上，评估新增 iOS 独立 App 的技术可行性、账号与分发门槛、工作量与风险。本文只做可行性研究，不含实现代码。

## 0. 结论摘要

| 维度 | 结论 |
| --- | --- |
| 技术可行性 | **可行，但只有一条非官方推荐路径**：`NEPacketTunnelProvider` 本地隧道 + 虚拟 DNS `/32` 路由 + `NEDNSSettings.matchDomains` 按域名接管。不能改 hosts；更干净的 `NEDNSProxyProvider` 在 iOS 上仅限受监管设备（supervised），普通用户不可用 |
| 代码复用 | **较高**：Go 引擎、`mobile/` 封装、移动端界面（`frontend/mobile*`）、桥协议与规则/DNS 报文逻辑基本可复用；需新写约 1,500–1,900 行 Swift（主 App 壳 + 隧道扩展 + 规则/日志/本地 API） |
| 开发环境 | **必须在 macOS + Xcode 上开发**；Windows 只能写 Go/前端部分。VPN 扩展在 iOS 模拟器不可运行，**必须真机调试** |
| 账号门槛 | **硬门槛**：Network Extensions 能力仅付费 Apple Developer Program（$99/年）可用，免费 Apple ID（Personal Team）不支持 → **不存在 Android APK 那样的免费侧载方案** |
| 分发 | App Store 审核风险高：Apple 明确不鼓励用 Packet Tunnel 截 DNS（TN3120）；审核指南 5.4 要求 VPN 类应用由**组织账号**提供；中国区 App Store 基本不可行。现实路径是 **TestFlight / Ad Hoc / 自编译** |
| 工作量 | 约 **20–30 人日（4–6 周）**，与 Android 版（20–25 人日）相当；不含 Apple 账号/组织资质办理与审核等待 |
| 建议 | **不要直接投入完整 App**。若确有 iOS 独立 App 需求：先确认有 Mac + 付费账号，再做 1 周 Phase 0 技术验证；通过后再做 MVP。若只是想「让 iOS 玩家也能用」，优先做**规则导出（Surge / Shadowrocket / Loon / Stash）**，1–2 天可落地 |

与 2026-12-16 初步结论（「iOS 短期不建议」）的关系：本报告确认了当时的两个判断（无法改 hosts、entitlement 与分发受限），并补上了 Android 版落地后可以复用的部分，以及唯一可行技术路径的具体边界。

---

## 1. 现有可复用资产

| 模块 | 现状 | iOS 处置 |
| --- | --- | --- |
| `internal/engine/`（约 6,200 行，18 个文件） | 纯 Go 标准库；仅 `hosts_apply_windows.go` / `catalog_windows.go` 带 `//go:build windows`，`!windows` 桩已覆盖 iOS | ✅ 直接复用；`GOOS=ios` 编译路径与 Android 相同 |
| `mobile/mobile.go`（258 行） | gomobile JSON 封装：`NewEngine(baseDir)` / `SetSink(EventSink)` / `Call(method, reqJSON)` / `Close()` | ✅ 直接复用；用 `gomobile bind -target=ios` 产出 XCFramework，仅注释里的「Android」字样需更新 |
| `frontend/mobile.html` + `frontend/mobile/`（约 2,000 行 JS + 1,700 行 CSS） | 4 Tab 移动端界面、底部弹层、安全区适配、浅/深主题 | ✅ 大部分复用；需少量平台文案/入口适配（见 §3.5） |
| `frontend/api.js` 桥协议 | `window.NikkeNative.invoke(id, method, reqJSON)`；回包 `window.__nikkeMobile.resolve / event` | ✅ 协议不变，Swift 侧用 `WKScriptMessageHandler` + `evaluateJavaScript` 实现同名对象 |
| Android 原生层（1,878 行 Kotlin） | `MainActivity` / `EngineBridge` / `MobileLocalApi` / `RuleStore` / `DnsLog` / `DnsProxy` / `AccelVpnService` / Controller | 🔁 作为行为参考用 Swift 重写；规则 JSON、DNS 报文处理、本地方法语义可逐项对照移植 |
| 构建与 CI | `.github/workflows/build.yml`（Windows + Android） | ➕ 新增 `macos-latest` 作业：gomobile 产 XCFramework + `xcodebuild` 编译检查；签名/IPA 需证书与描述文件（Secrets） |

---

## 2. iOS 平台约束（为什么不能照搬 Android）

### 2.1 不能修改系统 hosts

iOS 应用沙盒无法写 `/etc/hosts`，非越狱设备也没有等价入口。Android 上「VpnService 本地 DNS 覆盖」的思路在 iOS 上有对应能力，但限制更多。

### 2.2 可选系统能力对比

| 能力 | iOS 可用性 | 能否按域名接管 | 结论 |
| --- | --- | --- | --- |
| `NEDNSProxyProvider`（DNS 代理扩展） | ❌ **仅受监管设备**（supervised，iOS 11+）；iOS 16+ 可按 App 配置但仍限 MDM 管理设备 | 可以，最干净 | **普通用户不可用**，排除 |
| `NEPacketTunnelProvider`（Packet Tunnel 扩展） | ✅ 普通设备可用（iOS 9+）；**per-app 模式仅限 MDM 管理设备** | 借助 `NEDNSSettings.matchDomains` 按域名分流 DNS | ✅ **唯一可行路径** |
| `NEDNSSettingsManager`（DNS 设置） | 需 DNS Settings 权限，且只能指向 DoH/DoT 服务器 | 需要自建远端 DNS 服务器返回自定义记录 | ❌ 需后端与持续成本，且非本地方案 |
| Per-App VPN | ❌ 仅 MDM 管理设备 | — | 排除 |
| `NEFilterDataProvider` 内容过滤 | ❌ 仅受监管设备 / Screen Time 场景 | — | 排除 |
| 越狱 / TrollStore 写 hosts 或任意签名 | 仅极少数设备与系统版本 | — | 不作为方案 |

依据：Apple TN3134《Network Extension provider deployment》——DNS proxy provider 在 iOS 上标注 **"supervised devices only"**；packet tunnel provider 标注 **"per-app mode requires managed device"**。

### 2.3 唯一可行路径：Packet Tunnel + 虚拟 DNS `/32` + `matchDomains`

思路与 Android 版几乎一一对应，但作用域从「按 App」改为「按域名」：

```
NEPacketTunnelNetworkSettings
  IPv4: 10.111.222.1 / 255.255.255.0
  DNS : NEDNSSettings(servers: ["10.111.222.2"])
        matchDomains = ["nikke-jp.com", "nikke-kr.com", "nikke-en.com", "blablalink.com", "playerinfinite.com", "levelinfinite.com", "intlgame.com"]   // 覆盖全部 26 个规则域名
        matchDomainsNoSearch = true
  includedRoutes = [ 10.111.222.2 / 255.255.255.255 ]                    // 只把虚拟 DNS 的 /32 路由进隧道
```

- 只有命中 `matchDomains` 的 DNS 查询会被系统发往 `10.111.222.2`，经隧道进入扩展；其它域名仍走系统默认解析，其它 App 的流量完全不经过隧道。
- 扩展内解析 DNS 报文：命中规则域名返回推荐 IP（`A` / `AAAA`；缺失地址族或 `HTTPS` / `SVCB` 等返回 NODATA，防止 `ipv4hint` 泄漏真实地址），未命中则转发上游 DNS。
- 虚拟 DNS 用 7 个父域即可覆盖全部规则域名（`nikke-jp.com`、`nikke-kr.com`、`nikke-en.com`、`blablalink.com`、`playerinfinite.com`、`levelinfinite.com`、`intlgame.com`，含 `cloud.nikke-kr.com`、`www.blablalink.com` 等子域），`matchDomains` 列表很短。
- 由于只路由虚拟 DNS 的 `/32`，扩展向上游公共 DNS 发包不会回环；普通上网流量也不受影响。这与 Android 版「只加 `10.111.222.2/32` 路由」是同一设计。

### 2.4 Apple 的官方态度（重要风险）

- **TN3120**（Expected use cases for Network Extension packet tunnel providers）明确写道：*"Do not use a packet tunnel provider to intercept all DNS traffic on the system."* 同一段也提到 *"For small sets of DNS traffic inside your isolated network, this is reasonable."*，并推荐改用 `NEDNSProxyProvider` 或 DNS Settings API——而前者在 iOS 上仅限受监管设备。
- Apple DTS 工程师 Quinn 在开发者论坛（thread 111062）回复「只想让 DNS 走隧道」时直言：*"Packet tunnel providers were designed to implement actual VPN, not for capturing DNS traffic"*，并说明 packet tunnel 的 split tunnel 基于 IP 路由而非协议，无法做出严格的「仅 DNS 隧道」；iOS 也没有获取系统 DNS 配置的良好公开 API。
- 实践层面：App Store 上存在使用本地 Packet Tunnel 做 DNS 的同类应用（AdGuard Pro、1.1.1.1、Surge、Shadowrocket 等），**但卖家均为公司主体**，且它们提供的是通用 DNS / 代理功能，不是针对单一游戏的域名改写。2026 年 12 月本地回环类 VPN 工具 LocalDevVPN 被 App Store 全球下架，说明 Apple 对「非典型 VPN 用途」的本地隧道应用审查在收紧。

**结论**：技术上能跑通，但属于「灰色用法」，**上架审核与后续下架风险显著高于 Android**；不能把 App Store 当作唯一分发渠道。

---

## 3. 技术方案（若立项）

### 3.1 总体架构

```
┌────────────────────────────── iPhone ───────────────────────────────┐
│ 主 App（Swift + WKWebView）                                          │
│   frontend/mobile.html + mobile/*  ← 复用现有移动端界面               │
│   window.NikkeNative.invoke ──► Swift Bridge ──► Go XCFramework      │
│        （WKScriptMessageHandler）    │            （mobile/ 包，      │
│                                      │              含检测引擎）       │
│                                      ▼                               │
│                            App Group 共享容器                        │
│                     vpn-rules.json / rule-history/ / dns-log / apply-log │
│                                      │                               │
│ Packet Tunnel Extension（Swift-only，不链接 Go）                     │
│   NEPacketTunnelProvider                                            │
│   虚拟 DNS 10.111.222.2/32 + matchDomains（7 个父域）                 │
│   读规则 → 命中返回推荐 IP；未命中 → 上游 DNS 转发 → 写 DNS 日志       │
└──────────────────────────────────────────────────────────────────────┘
```

关键设计取舍：

1. **Go 引擎只放主 App，扩展保持纯 Swift**。Network Extension 进程内存上限很紧（经验值约 15 MB 量级，随系统/机型浮动），把 Go 运行时 + 引擎塞进扩展容易触发 jetsam；检测在主 App 前台完成，扩展只做轻量的规则读取与 DNS 报文处理。
2. **规则与日志通过 App Group 共享**：主 App 写 `vpn-rules.json`，扩展读；扩展把 DNS 命中日志写入共享文件，主 App 轮询展示。热更新规则可通过 `NETunnelProviderSession.sendProviderMessage` 通知扩展重载，无需断开隧道（退化方案：重启隧道）。
3. **主 App 退后台会被挂起**：检测约 1 分钟，必须提示用户「检测期间保持本页在前台、不要锁屏/切到游戏」；Android 靠前台服务保活，iOS 没有对等能力（`beginBackgroundTask` 只有约 30 秒）。加速本身由系统托管的扩展持续运行，主 App 可退后台。
4. **上游 DNS**：因为 `matchDomains` 只放行 NIKKE 域名，扩展需要转发的只是「NIKKE 父域下未在规则里的子域」等少量查询，直接用内置公共 DNS 兜底即可；可用 `libresolv` 的 `res_ninit` 尝试读取系统 DNS 作为首选，失败回退到内置列表（`223.5.5.5` / `119.29.29.29` / `8.8.8.8` / `1.1.1.1`）。虚拟 DNS 只路由 `/32`，上游查询不会回环。
5. **IPv6**：首版建议同时配置虚拟 IPv6 DNS（如 `fd00::2/128`）并在扩展里处理 IPv6/UDP DNS 报文；否则在 IPv6-only 蜂窝网络（无 CLAT 时）可能收不到查询。至少需要在真机上验证「仅 IPv4 虚拟 DNS 在 IPv6-only 蜂窝下是否可用」。
6. **主 App 生命周期与扫描**：加速开启时，主 App 引擎直接向公共 DNS IP 发 UDP 查询（不经过隧道 `/32` 路由），不会回环；`net.DefaultResolver` 对 NIKKE 域名的系统解析会走虚拟 DNS，扫描期间需确认候选收集逻辑不受影响（影响很小，但要测）。

### 3.2 与 Android 版的行为差异

| 项 | Android 版 | iOS 版 |
| --- | --- | --- |
| 作用域 | per-app（只放行游戏包）；找不到包名才全机 | **只能全设备生效**；靠 `matchDomains` 把影响限制在 NIKKE 游戏与官方论坛域名的 DNS |
| 生效方式 | `VpnService` + TUN 虚拟 DNS `/32` | `NEPacketTunnelProvider` + 虚拟 DNS `/32` + `matchDomains` |
| 授权 | `VpnService.prepare` 弹窗 | `NETunnelProviderManager` 保存配置后首次 `startVPNTunnel` 弹「允许 VPN 配置」 |
| 后台保活 | 前台服务 + 常驻通知 | 系统托管扩展；状态栏显示 VPN 图标，无需通知 |
| 规则热更新 | 进程内直接重载 | `sendProviderMessage` 通知扩展重载（或重启隧道） |
| 系统「私人 DNS」/ 加密 DNS | 严格模式会绕过，需检测提示 | 系统 DNS 配置 / iCloud 私人中继 / 其它 VPN 可能冲突，需检测并提示；iOS 同时只允许一个 VPN |
| 检测时后台 | 可继续（前台服务） | **切后台即挂起**，必须前台完成 |
| DNS 日志 | 进程内共享内存 | App Group 文件 / 共享 UserDefaults，主 App 轮询 |
| 目标游戏探测 | `PackageManager` 查包名 | 无需探测（不按 App 分流）；可在 UI 提示「先启用加速再启动游戏」 |
| 返回键 / 系统栏 | `onBackPressed` + `setSystemBars` | 无硬件返回键；`setSystemBars` 改为设置状态栏样式（或保留为空操作） |

### 3.3 主 App 侧（Swift）

- **WKWebView 加载本地资源**：用 `WKURLSchemeHandler` 提供自定义 scheme（如 `nikke://app/mobile.html`），从 Bundle 读取 `frontend/`，返回正确 MIME（ES Modules 需要 `text/javascript`）；或退而求其次用本地 127.0.0.1 静态服务（增加监听端口，不优先）。需验证 `file://` 下 ES Modules 的 CORS 问题不在自定义 scheme 上复现。
- **桥接**：注入 `window.NikkeNative = { invoke(id, method, reqJSON) { webkit.messageHandlers.nikke.postMessage(...) }, setSystemBars(dark) { ... } }`；原生在后台队列调用 `Engine.Call`（`Scan` 阻塞期间 `Cancel` 必须能并发执行，照搬 Android 的 cached 线程池设计）；回包与事件用 `evaluateJavaScript` 调 `window.__nikkeMobile.resolve/event`，注意 JS 字符串安全转义（可用 `callAsyncJavaScript` 或 `JSONSerialization` 生成字面量）。
- **本地方法（Swift 实现）**：`GetMobileState` / `StartAccel` / `StopAccel` / `ApplyRules` / `GetRuleHistory` / `RollbackRules` / `GetDnsLog` / `OpenVpnSettings`，语义对齐 `MobileLocalApi.kt`；`RuleStore`、`DnsLog`、`apply-log`、规则快照（保留 10 份）按现有 JSON 格式实现。
- **`OpenVpnSettings`**：iOS 不能直接跳到 VPN 子页，打开 `UIApplication.openSettingsURLString`（本 App 设置页）或引导用户到「设置 → VPN 与设备管理」；文案改为 iOS 说法。
- **平台标识**：移动端界面里写死了「Android · 本地 DNS 加速」「私人 DNS」「始终开启 VPN」等文案，建议桥新增 `Platform` 字段或在注入脚本里加 `window.__nikkePlatform = 'ios'`，前端按平台切换文案与设置入口。

### 3.4 扩展侧（Swift，Packet Tunnel）

- `NEPacketTunnelProvider` 子类：`startTunnel` 里构造上述 `NEPacketTunnelNetworkSettings` 并 `setTunnelNetworkSettings`；启动 `packetFlow.readPackets` 循环，解析 IPv4/IPv6 + UDP 53，按 `DnsProxy.kt` 的规则处理（A/AAAA 返回规则 IP、缺失族与 HTTPS/SVCB 返回 NODATA、未命中转发上游、TTL 60s），`writePackets` 回包；每次查询写共享 DNS 日志（环形 50 条）。
- `NETunnelProviderManager`（主 App 侧）：加载/创建配置（`NETunnelProviderProtocol`，`providerBundleIdentifier` 指向扩展，`providerConfiguration` 可带规则版本/域列表），`saveToPreferences`，首次 `startVPNTunnel` 由系统弹授权；监听 `NEVPNStatusDidChange` 同步状态；停止用 `session.stopVPNTunnel()`。
- `handleAppMessage`：接收主 App 的「重载规则」消息，重新读 App Group 里的 `vpn-rules.json`。
- 内存控制：扩展内不引入第三方库、不链接 Go；DNS 报文用固定缓冲区解析，避免每包大量分配。

### 3.5 前端改动点（预估）

| 位置 | 改动 |
| --- | --- |
| `frontend/api.js` | 不需要改协议；`isMobile` 判定继续基于 `window.NikkeNative.invoke` 存在 |
| `frontend/mobile/views/settings.js` | 「Android · 本地 DNS 加速」→ 按平台显示；「系统 VPN 设置」说明改为 iOS 的「设置 → VPN 与设备管理」；「私人 DNS」改为 iOS 相关提示 |
| `frontend/mobile/actions.js` | `openVpnSettings` 文案；`StartAccel` 等待授权提示改为 iOS 的「允许 VPN 配置」 |
| `frontend/mobile/app.js` | `setSystemBars` 在 iOS 可保留（Swift 侧实现或空操作）；`__nikkeBack` 在 iOS 不会被调用，保留无害 |
| `frontend/mobile/style.css` | 已用 `env(safe-area-inset-*)`，WKWebView 下继续生效；需真机看底部安全区与键盘（本项目基本无输入框） |

### 3.6 构建与 CI

- `gomobile bind -target=ios -iosversion=16.0 -o ios/Frameworks/NikkeEngine.xcframework ./mobile`（需 macOS + Xcode；gomobile 文档明确 Apple 平台必须在 macOS 上执行，默认最低 iOS 13，可用 `-iosversion` 调整）。
- Xcode 工程：建议用 XcodeGen（`project.yml`）生成 `.xcodeproj`，避免在仓库里维护巨大的 pbxproj；两个 target：主 App + Packet Tunnel Extension；两者都开 Network Extensions（Packet Tunnel）与 App Groups。
- CI：在现有 workflow 增加 `ios` 作业（`macos-latest`）：Go 1.24 + gomobile（沿用现有锁定版本）+ XcodeGen + `xcodebuild -sdk iphonesimulator build` 做编译检查；**模拟器不能运行隧道**，功能验证只能真机。签名 IPA / TestFlight 上传需把证书、描述文件、App Store Connect API Key 放入 Secrets，建议做成手动触发或 tag 触发的可选作业。
- 本机是 Windows：Go/前端部分可在本地开发测试；Swift/Xcode 部分必须换到 Mac（或云 Mac），这是实际协作成本。

---

## 4. 分发与账号（硬门槛）

| 方式 | 账号要求 | 费用 | 限制 | 适用 |
| --- | --- | --- | --- | --- |
| **App Store** | 付费 Apple Developer Program；审核指南 5.4 要求 VPN 类应用由**组织账号**提供（需 D-U-N-S、合法实体） | $99/年 | 审核风险高（TN3120 / 本地 DNS 隧道）；5.4 还要求在购买/使用前明示数据收集并承诺不向第三方出售/披露；中国区基本不可行（VPN 类限制 + ICP 备案） | 面向海外区公开分发，投入与不确定性最大 |
| **TestFlight** | 付费 ADP（个人账号即可用于开发与测试分发） | $99/年 | 构建 90 天过期；内部测试员最多 100 人（免审），外部测试员最多 10,000 人（首个构建需 Beta 审核） | 社区测试 / 小范围分发，**最现实的路径** |
| **Ad Hoc** | 付费 ADP | $99/年 | 每种设备类型每年最多 100 台，需收集 UDID；描述文件 1 年有效 | 类似 Android 侧载，但设备数硬限制 |
| 免费 Apple ID 自签（AltStore / Sideloadly 等） | 免费 Personal Team | 0 | **不支持 Network Extensions 能力**（Apple 能力表：该能力仅 ADP / ADEP 勾选，免费账号为空） | ❌ 不可用 |
| 开源自编译 | 用户需 Mac + Xcode + 付费 ADP | $99/年 + Mac | 门槛高，只适合开发者 | 备选 |
| 企业签名 / 共享证书 | 违规使用企业证书 | — | 易被吊销，且 5.4 明确违规应用会被移除并可能封号 | ❌ 不建议 |
| TrollStore / 越狱 | 特定系统版本 | 0 | 受众极小、系统版本受限、安全风险 | ❌ 不作为方案 |

补充：

- 付费账号分个人与组织：**开发、TestFlight、Ad Hoc 用个人付费账号即可**；只有上架 App Store 且被归入 5.4 的 VPN 类应用时才需要组织账号。组织账号办理需要时间（数天到数周），建议提前确认主体资质。
- 中国区 App Store：Apple 已清理 VPN 类应用，且新上架需 ICP 备案；本项目面向 NIKKE 国际服，目标用户通常持有海外 Apple ID，因此 **不要以中国区上架为目标**。
- 欧盟替代分发（AltStore PAL 等）同样要求 Apple 公证与开发者会员资格，不能绕开付费与 entitlement 门槛。

---

## 5. 工作量估算

| 阶段 | 内容 | 估算 |
| --- | --- | --- |
| P0 | 前置条件：付费账号 + Mac + 真机；最小 Xcode 工程（主 App + 隧道扩展）；虚拟 DNS + `matchDomains` 验证；真机确认游戏走系统 DNS、其他 App 不受影响、Wi-Fi/蜂窝/IPv6-only 可用 | 5–7 天（**go/no-go**） |
| M1 | `gomobile bind -target=ios` 产 XCFramework；Swift WKWebView 壳 + 桥 + 本地资源 scheme；RuleStore/DnsLog/MobileLocalApi 移植；界面跑通（不依赖 VPN） | 4–5 天 |
| M2 | Packet Tunnel 扩展 + Swift DNS 代理（IPv4/IPv6、NODATA、上游转发、日志）；NETunnelProviderManager 启停/授权/状态；App Group 共享；热重载 | 6–8 天 |
| M3 | 前端平台文案/入口适配；主题与状态栏；真机交互联调 | 2–3 天 |
| M4 | 真机矩阵（iOS 版本、Wi-Fi/5G、IPv6-only、网络切换、与其他 VPN/私人中继冲突）；TestFlight/Ad Hoc 打包与文档 | 3–5 天 |
| 合计 | | **20–30 人日（4–6 周）** |

不含：Apple 账号注册/组织资质办理、App Store 审核等待与可能的反复沟通。相比 Android 版（20–25 人日），新增成本主要在 Xcode 工程/签名/扩展调试与真机验证。

---

## 6. Phase 0 验证清单（先做，不通过就止损）

前置：付费 Apple Developer 账号（个人即可）、Mac + Xcode、一台真机 iPhone（建议 iOS 16+，另找一台 iOS 26/27 设备）。

| 编号 | 验证内容 | 方法 | 通过标准 | 不通过时 |
| --- | --- | --- | --- | --- |
| V1 | 隧道能建立且只接管目标域名 | 最小扩展配置 `matchDomains = ["nikke-jp.com","nikke-kr.com","nikke-en.com","blablalink.com","playerinfinite.com","levelinfinite.com","intlgame.com"]` + 虚拟 DNS `/32`；用测试域名 / 系统工具查询；查看扩展日志 | 仅目标域名查询进入扩展；Safari 访问其它站点不经过扩展；停止 VPN 后解析恢复 | 调整 `matchDomains` / 路由；仍不行则评估「全 DNS」是否可接受（风险更高） |
| V2 | NIKKE iOS 端走系统 DNS | 开启隧道并打开游戏，观察扩展日志是否收到游戏域名查询；必要时临时 `matchDomains = [""]` 观察全部 DNS，或 Mac + `rvictl` 抓包 | 日志中出现 `global-lobby` / `cloud` 等目标域名查询，且无 443 DoH / 853 DoT / 硬编码 DNS 特征 | 游戏硬编码 DoH/DNS → 本方案失效，止损（或评估全流量隧道，工作量和风险大幅上升） |
| V3 | 规则生效且游戏可用 | 写入真实推荐 IP 规则，启动游戏登录 + 下载；对比启用前后 | 域名解析为推荐 IP；登录/下载正常或不劣化；其它 App 正常 | 排查 `matchDomains`、NODATA（HTTPS/SVCB）、IPv6 查询、TTL 缓存 |
| V4 | IPv6-only 蜂窝 | 关闭 Wi-Fi，仅用蜂窝（优先找 IPv6-only / 464XLAT 网络）；观察 A/AAAA 查询与回包 | 能收到查询并返回可用结果；必要时启用虚拟 IPv6 DNS | 增加 IPv6 虚拟 DNS + 报文处理；确认蜂窝下上游 DNS 可达 |
| V5 | 网络切换与稳定性 | Wi-Fi ↔ 5G 切换、锁屏、切后台、长时间运行、重启手机 | 隧道保持或自动恢复；扩展不被系统因内存杀掉；游戏重连正常 | 精简扩展内存；处理 `sleep/wake` 与路径变化通知 |
| V6 | 冲突场景 | 同时开启其它 VPN、iCloud 私人中继、系统 DNS 描述文件；检查授权弹窗与失败提示 | 明确提示冲突原因，不静默失败；关闭冲突项后可用 | 补充检测与引导文案 |
| V7 | 分发路径验证 | 用 TestFlight 内测分发一次；确认安装、授权、更新流程 | 内测用户可安装并完成 V3 | 评估 Ad Hoc / 自编译；重新评估是否值得做 |

> 建议把 V1–V4 压缩成一个 3–5 天的 spike：写死规则 + 日志，不接 Go 引擎和完整界面，先证明「能接管、游戏认、能生效」。

---

## 7. 风险与对策

| 风险 | 概率/影响 | 对策 |
| --- | --- | --- |
| 游戏 iOS 端不走系统 DNS（DoH/硬编码） | 中 / 致命 | Phase 0 V2 首先验证；Android 已按同一假设上线，但 iOS 端需单独确认 |
| App Store 审核拒绝或后续下架（TN3120 / 5.4） | 高 / 高 | 不把 App Store 作为唯一渠道；先 TestFlight / Ad Hoc；若要上架，准备组织账号、隐私政策、数据声明页与审核说明（强调仅改写目标游戏域名的 DNS、不中转流量、不收集用户数据） |
| 免费账号无法使用 Network Extensions | 确定 / 高 | 付费 ADP（$99/年）；提前确认是否愿意承担 |
| 无 Mac 无法开发调试 | 确定 / 高 | 准备 Mac 或云 Mac；CI 只能做编译检查，隧道功能必须真机调试 |
| 扩展内存限制导致被杀 | 中 / 中 | 扩展纯 Swift、不链接 Go；固定缓冲区解析；避免日志无限增长 |
| IPv6-only 蜂窝不可用 / 上游 DNS 不可达 | 中 / 中 | 虚拟 IPv6 DNS + 公共 DNS 兜底；`res_ninit` 失败回退；真机矩阵覆盖 |
| 与其它 VPN / 私人中继 / DNS 配置冲突 | 中 / 低 | 启动前检测并提示；iOS 同时只允许一个 VPN |
| 主 App 退后台导致检测中断 | 中 / 低 | UI 明确提示「检测期间保持前台」；不承诺后台检测 |
| gomobile 与 Go 1.24 / 新 Xcode 兼容性 | 低 / 低 | 沿用现有锁定版本；在 macOS CI 先跑通最小构建 |

---

## 8. 建议与替代方案

### 8.1 推荐路线（按目标选择）

1. **目标只是「让 iOS 玩家用上推荐 IP」** → 先做 **替代方案 A（规则导出）**，1–2 天，零账号成本；同时收集需求，再决定是否做 App。
2. **目标是「自己 + 小圈子用 iOS App」**，且已有 Mac、愿意付 $99/年 → 先做 1 周 Phase 0 spike；通过后按 §5 做 MVP，用 **TestFlight 内测** 分发（个人付费账号即可）。
3. **目标是「像 Android 一样公开免费下载」** → iOS 没有对等方案（无免费侧载、需付费账号、审核与 5.4 限制）；**不建议**按当前形态投入，除非愿意走组织账号 + App Store 审核且接受不确定性。

### 8.2 替代方案 A：规则导出（轻量、可立即落地）

在现有桌面/Android 端「推荐清单」增加「导出 iOS 规则」，生成 Surge / Shadowrocket / Loon / Stash 等支持本地 hosts 映射的规则 App 可用的配置片段（如 `nikke-jp.com = 43.132.85.192`），用户在这些 App 中导入启用即可。优点：不需要 Apple 开发者账号、不改 iOS 原生代码；缺点：依赖用户已购买第三方代理 App，且这些 App 的本地映射对 `HTTPS` / `SVCB` 记录的处理需要实测。作为过渡方案性价比最高。

### 8.3 替代方案 B：手机遥控 PC 版

手机浏览器打开 PC 端提供的局域网页面，检测与写 hosts 仍在 PC 完成，手机只做展示与触发。工作量最小，但需要 PC 常开，不满足「手机独立加速」。

### 8.4 不建议的方案

- 免费 Apple ID 侧载：Network Extensions 能力不支持，直接不可行。
- 企业证书 / 共享签名分发：违反 Apple 条款，易吊销封号。
- 越狱 / TrollStore：受众极小、系统版本受限，不应作为正式方案。
- 自建远端 DoH 服务器 + DNS Settings：需要服务器、证书、持续运维与隐私说明，且仍需 entitlement，收益不如本地隧道。

---

## 9. 开放决策点

1. 是否愿意承担 $99/年 Apple Developer Program 费用与一台 Mac 的开发成本？
2. 分发目标：仅自用 / TestFlight 小圈子 / 公开 App Store（若公开，是否具备组织账号主体）？
3. 最低 iOS 版本：建议 iOS 16+（覆盖 NEDNSSettings 与现代 WKWebView API；需确认目标用户设备分布）。
4. 是否接受「全设备 VPN 配置 + VPN 图标」的形态（无法像 Android 那样只接管游戏 App）？
5. 替代方案 A（规则导出）是否先做，作为 iOS 需求的验证与过渡？

---

## 10. 参考

- Apple TN3134: Network Extension provider deployment — https://developer.apple.com/documentation/technotes/tn3134-network-extension-provider-deployment
- Apple TN3120: Expected use cases for Network Extension packet tunnel providers — https://developer.apple.com/documentation/technotes/tn3120-expected-use-cases-for-network-extension-packet-tunnel-providers
- Apple Developer Documentation: DNS proxy provider — https://developer.apple.com/documentation/networkextension/dns-proxy-provider
- Apple Developer Documentation: NEDNSSettings（`matchDomains`） — https://developer.apple.com/documentation/networkextension/nednssettings
- Apple Developer Forums thread 111062（VPN Split tunnel / DNS-only 讨论） — https://developer.apple.com/forums/thread/111062
- App Store Review Guidelines（5.4 VPN Apps） — https://developer.apple.com/app-store/review/guidelines/
- Apple Developer Account Help: Supported capabilities (iOS) — https://developer.apple.com/help/account/reference/supported-capabilities-ios
- gomobile command documentation（`bind -target=ios` 产 XCFramework，需 macOS + Xcode） — https://pkg.go.dev/golang.org/x/mobile/cmd/gomobile
