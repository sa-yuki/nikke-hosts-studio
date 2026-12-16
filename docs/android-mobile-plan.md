# Android 移动端技术方案

> 目标场景：**在手机上玩《胜利女神：NIKKE》国际服，用手机自己完成检测与加速**（不依赖 PC）。
> 文档基于当前仓库（Go + Wails v2 桌面版 1.0.0）现状编写，所有行号/函数名以当前代码为准。

---

## 0. 目标、边界与验收标准

### 0.1 范围

- 平台：Android 8.0+（`minSdk 26`），主 ABI `arm64-v8a`。
- 核心能力：手机当前网络（Wi-Fi / 4G / 5G）下检测 → 生成推荐 IP 清单 → 本机生效（无需 root）→ 可随时关闭/回滚。
- 非目标（本期不做）：iOS、root 写 hosts、PC 遥控、账号/云同步、自动更新。

### 0.2 验收标准（Definition of Done）

1. 在 4G/5G 与 Wi-Fi 下各完整跑通一次检测（候选收集 → TCP/TLS 校验 → 下载测速 → 推荐清单），全程无崩溃、可取消。
2. 启用加速后，目标游戏的 DNS 查询对清单内域名返回推荐 IP；未命中的域名与其他 App 的 DNS/流量不受影响。
3. 关闭加速后解析立即恢复系统默认；停止服务不残留 TUN / 通知。
4. 全程无需 root、无需电脑。

### 0.3 关键前提（必须先验证，见 §6）

**NIKKE 手游必须走系统 DNS 解析。** 如果游戏内置 DoH/DoT 或硬编码 DNS，hosts/本地 DNS 类方案在非 root 设备上全部失效，项目需要立即改道或止损。这是整个方案最大的不确定性，Phase 0 的首要任务。

---

## 1. 总体架构

```
+---------------------------------------------------------------+
|  WebView（加载 frontend/mobile.html，独立移动端界面）              |
|    mobile.html / mobile/*（复用 api.js / core/* / settings 动作） |
+-----------------------------+---------------------------------+
                              | JS Bridge（call + __nikkeEmit）
+-----------------------------v---------------------------------+
|  Kotlin 壳                                                     |
|   MainActivity   EngineBridge   RuleStore   AccelVpnService   |
|                                  DnsProxy   UpstreamDns       |
+-----------------------------+---------------------------------+
                              | gomobile bind（JSON over Go 方法）
+-----------------------------v---------------------------------+
|  Go 检测引擎（internal/engine，绝大部分原样复用）                  |
|   dns.go  probe.go  catalog.go  nkdb.go  scan.go  extras.go   |
+---------------------------------------------------------------+
```

生效链路（非 root）：

```
检测完成 → 推荐清单 entries → RuleStore(vpn-rules.json)
        → AccelVpnService 读取规则 → DnsProxy 在虚拟 DNS 上应答
        → 目标游戏把 NIKKE 域名解析到推荐 IP（只接管该 App 的 DNS 路由）
```

新增目录：

```
mobile/                  gomobile 入口包（package mobile）
android/                 Gradle 工程
  app/src/main/java/.../ MainActivity.kt, EngineBridge.kt, AccelVpnService.kt,
                         DnsProxy.kt, RuleStore.kt, UpstreamDns.kt, TunPacket.kt
  app/src/main/assets/   由构建脚本从 frontend/ 拷入
frontend/mobile.html     Android 页面入口（独立移动端界面）
frontend/mobile/         移动端样式、状态、动作与 4 个 Tab 视图 + 底部弹层
scripts/build-android.ps1
```

---

## 2. 检测引擎：复用与改造

### 2.1 现状盘点（逐文件）

| 文件 | 移动端处置 | 说明 |
| --- | --- | --- |
| `dns.go` `probe.go` `scan.go` `nkdb.go` `discovery.go` `ip.go` `constants.go` | ✅ 直接用 | 纯 Go 标准库；UDP/DoH、TCP 延迟、严格 TLS、HTTP Range 测速、NKDB 解密 |
| `engine.go` `extras.go` `defaults.go` | ✅ 直接用 | 状态汇总、缓存、候选种子、测速路径；`OpenDataDir` 由移动层空实现 |
| `hosts.go` | ✅ 可复用 | hosts 文本解析/生成规则；移动端只读不写，用作解析工具 |
| `hosts_apply.go`（929 行） | ⚠️ 拆文件 | 上半部分的 `Entry`/`ActionResult`/`Recommendations()`/`TailApplyLog` 可复用；`IsAdmin`/`RunChildMode`/`Apply`/`Restore`/`ClearHosts` 依赖 `golang.org/x/sys/windows`、`shell32.dll`、`ipconfig`，需隔离到 windows-only 文件 |
| `paths.go` | ⚠️ 小改 | 移动端 `BuildPaths(filesDir, "")` 显式传入沙盒目录；不再使用 `ResolveBase()` 与 `C:\Windows\...\hosts` |
| `catalog.go`（1324 行） | ⚠️ 验证 + 小改 | `gameInstallDir()`/`niikeLogDir()`/`localChunkHashes()`/`findAssetURL()` 基于 `LOCALAPPDATA`/`USERPROFILE`，Android 上环境变量为空、目录不存在，函数会自然返回空；但需**真机验证无日志时的回退链**（§6 V3）并建议在 android 构建中跳过日志扫描 |
| `main.go` / `app.go` | ❌ 桌面专用 | 保留给 Windows；移动端走 `mobile/` 包 |
| `frontend/*` | ✅ 复用核心 + 独立移动端界面 | `api.js` 三端桥、`core/*`、`actions/settings.js`、`demo.js` 直接复用；Android 入口改为独立的 `mobile.html` + `mobile/`（见 §4），桌面 `index.html` 不动 |

### 2.2 第一步改造：引擎平台分层

原则：**不引入大接口、不改函数签名**，只做「按平台编译」的拆分，保证 Windows 行为零变化、单测全绿。

1. `internal/engine/hosts_apply.go` 拆分：
   - `hosts_apply_common.go`：`ActionResult`、`Entry`、`Recommendations()`、`TailApplyLog()`、`waitForLog()` 等跨平台逻辑。
   - `hosts_apply_windows.go`（`//go:build windows`）：现有 `Apply`/`Restore`/`ClearHosts`/`PreviewBackup`/`Backups`/`RunChildMode`/`IsAdmin`/`appendApplyLog` 及 `x/sys/windows`、`shell32`、`ipconfig` 调用。
   - `hosts_apply_other.go`（`//go:build !windows`）：提供最小桩——`IsAdmin() = false`、`RunChildMode() = false`、`Apply/Restore/ClearHosts/ApplyMapping` 返回 `errors.New("当前平台不支持写入系统 hosts，请使用加速规则")`、`Backups() = []`、`PreviewBackup` 返回错误、`appendApplyLog` 写普通文件。
   - 结果：`extras.go` 的 `State` 结构无需改动，`GetState()` 在 Android 上仍可调用，只是 hosts 相关字段为空（前端在移动模式改用 §4.2 的移动状态接口）。
2. `paths.go`：`BuildPaths(base, hosts)` 保持通用；新增 `Paths.Mobile bool` 或由 `mobile` 包传入 `hosts = filepath.Join(base, "_unused_hosts")`，避免读取 Windows 路径。
3. `catalog.go`：
   - 把 `gameInstallDir`/`niikeLogDir`/`localChunkHashes`/`findAssetURL`/`collectLogFiles` 移入 `catalog_windows.go`；`catalog_other.go` 返回空值。`logPaths()` 为空时走现有回退：`fetchLatestCloudPath()` → `DefaultCloudPaths`（`findCatalogPath`，`catalog.go:887`）——**该回退链必须在真机验证**。
   - `manifestIDs` 在无日志时使用 `manifest_id.txt` 缓存 + 种子 659..662，逻辑可复用。
4. 编译检查：`GOOS=android` 交叉编译只在 gomobile 阶段做；Windows 侧继续 `go test ./...`、`go vet ./...`。

### 2.3 gomobile 封装（`mobile/` 包）

gomobile 绑定类型受限（只支持基本类型 / `[]byte` / 导出结构体 / 接口回调），因此统一走 JSON：

```go
package mobile

type EventSink interface {
    OnEvent(event string, dataJSON string) // 在 Go goroutine 中被调用，Kotlin 侧自行切主线程
}

type Engine struct { /* 包装 *engine.Engine + mutex */ }

func NewEngine(baseDir string) *Engine
func (m *Engine) SetSink(sink EventSink)
func (m *Engine) Call(method string, reqJSON string) (string, error)
func (m *Engine) Close()
```

- `Call` 方法名与 `app.go` 绑定方法一一对应，payload/返回与桌面一致（直接 `json.Marshal` 引擎的入参/出参结构体）：
  `GetState`、`Scan`、`Cancel`、`SaveMode`、`CheckDefaults`、`AddV6Seed`、`RemoveV6Seed`、`SetSpeedPath`、`TestDNS`、`TestIPv6Egress`。
- 事件：`engine.New` 时注入 emit 函数 → `sink.OnEvent(event, json)`，事件名保持 `engine:log` / `engine:progress` 不变。
- `Scan` 是阻塞调用，由 JS Promise 等待；`Cancel` 可在另一线程调用（引擎内部已有 `mu`/`context`）。
- 构建命令（脚本固化）：

```powershell
gomobile bind -target=android/arm64 -androidapi 26 -trimpath `
  -o android/app/libs/nikkeengine.aar ./mobile
```

- 注意事项：
  - **必须保持 cgo 开启**（gomobile 默认开启）：`net.DefaultResolver` 会走 Android `netd`（bionic `getaddrinfo`），既尊重当前网络/VPN，也避免纯 Go 解析器读不到 `/etc/resolv.conf` 的问题。
  - `crypto/x509` 在 Android 上读取 `/system/etc/security/cacerts` 作为根证书池，`strictTLSCheck` 行为与桌面一致，但仍需真机确认过期/不受信/域名不符三种失败分支。
  - gomobile 对 Go 1.23 的兼容性先做最小样例验证；版本写入 `go.mod` 与 CI 脚本，不随意升级。
  - AAR 体积约 10–20 MB（arm64 单架构），只打 `arm64-v8a`。
  - gomobile 回调来自 Go 协程：Kotlin 实现 `EventSink` 时 `Handler(Looper.getMainLooper()).post { webView.evaluateJavascript(...) }`。

### 2.4 移动网络下的检测适配

| 事项 | 处理 |
| --- | --- |
| 候选来源 | 无 PC hosts/日志，但引擎本身有内置默认地址、24+21 台公共 DNS、DoH、CloudFront/EdgeOne 探针，候选充足 |
| 测速样本 | 无本地日志时依赖 `fetchLatestCloudPath` 与 `DefaultCloudPaths`；样本仍是 `cloud.nikke-kr.com` 上的大文件，测的是同一域名同一边缘节点的吞吐，逻辑成立但需实测 |
| 流量与耗时 | 完整检测含 256 KB 粗测 + 单线程 + 四线程多轮下载；**蜂窝网络默认用「快速检测」（不测速或仅粗测），完整检测前提示预计流量**（首版实测后回填数值） |
| 公共 DNS 被拦截 | 蜂窝下 UDP 53 可能被运营商劫持/拦截；引擎应优先 DoH（443），UDP 探测失败时自动退化，不阻塞流程 |
| IPv6 | 部分蜂窝为 IPv6-only / 464XLAT；`ProbeIPv6Egress`、AAAA 探测、双栈写入模式需真机验证；无 IPv6 出口时现有降级逻辑直接复用 |
| 后台限制 | 检测在前台页面进行；退后台时允许继续，但需提示用户不要锁屏（首版可不做前台服务，只弹提示） |

---

## 3. 生效层：Android 加速方案

### 3.1 方案对比

| 方案 | 是否需 root | 结论 |
| --- | --- | --- |
| **VpnService 本地 DNS 覆盖（per-app）** | 否 | ✅ 主方案 |
| root 写 `/system/etc/hosts` | 是 | 后置可选；受众小，但可复用 `hosts.go` 文本逻辑 |
| 全流量 TUN 转发 + 阻断 DoH/DoT | 否 | 仅作为 Plan B（若 Phase 0 发现游戏硬编码 DoH） |

### 3.2 核心：AccelVpnService + DnsProxy

只让**目标游戏**的**DNS 查询**进入 TUN，其余全部直连，侵入最小：

```kotlin
val builder = Builder()
    .setSession("NIKKE Hosts Studio")
    .setMtu(1500)
    .addAddress("10.111.222.1", 32)      // 虚拟本地地址
    .addDnsServer("10.111.222.2")        // 虚拟 DNS
    .addRoute("10.111.222.2", 32)        // 只把发往虚拟 DNS 的包路由进 TUN
    .setBlocking(false)
if (perApp) {
    builder.addAllowedApplication(targetPackage)   // 只接管游戏
} else {
    builder.addDisallowedApplication(packageName)  // 全机模式：排除自己，防止扫描流量回环
}
val tun = builder.establish()
```

要点：

- **为什么可行**：Android 会把 VPN 网络下发的 DNS 服务器用于该 VPN 覆盖的 App（含 per-app 的放行 App），于是游戏发往系统解析器的 DNS 查询被路由进 TUN；其他目的地址不在路由表内，正常直连。
- **per-app 模式天然避免自己回环**：只放行游戏后，本 App（Go 引擎、WebView、上游 DNS socket）都不走 VPN。**全机模式必须 `addDisallowedApplication(ownPackage)`**，否则引擎自己的探测和上游 DNS 查询会绕回 TUN 形成死循环。
- **DNS 应答器（Kotlin，独立类 `DnsProxy`）**：
  1. 从 TUN 读取 IP 包：解析 IPv4/IPv6 头 + UDP 头，取出 53 端口 DNS 载荷（`TunPacket.kt` 负责解析与构造回包）。TCP 53 直接回 RST（客户端会回退 UDP）。
  2. 解析 DNS 问题段（QNAME、QTYPE、QCLASS），保留事务 ID 与 EDNS 信息。
  3. **命中规则域名**（精确匹配，大小写不敏感，尾点归一化）：
     - `A` → 返回规则中的 IPv4（无则 NODATA）；
     - `AAAA` → 返回规则中的 IPv6（**无则返回 NOERROR 空应答**，避免游戏拿到运营商的真实 AAAA 走非加速路径）；
     - 其他类型（`HTTPS`/`SVCB` 等）→ 对命中域名**返回 NODATA**，因为 `HTTPS` 记录里的 `ipv4hint/ipv6hint` 可能泄漏真实 IP、绕过规则；
     - TTL 固定 60s（规则可变，且避免客户端长缓存）。
  4. **未命中域名** → 转发上游 DNS 拿回原响应后回写：上游服务器取当前底层网络的 DNS（`ConnectivityManager.getLinkProperties(activeNetwork).dnsServers`），用 `VpnService.protect()` 的 UDP socket 发送，保留原事务 ID；超时返回 SERVFAIL。
  5. 查询日志：内存环形缓冲记录最近 50 条「时间 / 域名 / 命中与否 / 返回 IP」，供「加速状态」页展示与排障（也是验证拦截是否命中的唯一可信途径，因为本 App 自身不走 VPN）。
- **规则热更新**：检测完成写入 `filesDir/vpn-rules.json`，通过 `LocalBroadcastManager` 或 Service Binder 调 `reloadRules()` 重载，不断开 VPN、不重启游戏。
- **生命周期**：
  - 页面点「启用加速」→ `VpnService.prepare()` 首次弹系统授权 → `startForegroundService` → `onStartCommand` 内 `startForeground(通知)` + `establish()`。
  - 通知常驻（「NIKKE 加速运行中 · 已接管 1 个应用」+「停止」按钮）；Android 14+ 需声明前台服务类型（`specialUse` + `PROPERTY_SPECIAL_USE_FGS_SUBTYPE`）并在 Manifest 声明。
  - 用户切网络（Wi-Fi↔蜂窝）时系统重建底层网络：TUN 不重建也没问题（虚拟 DNS 不依赖底层），但上游 DNS 列表需重新读取；`ConnectivityManager.NetworkCallback` 刷新上游即可。
  - 被杀：前台服务 + `START_STICKY`；引导用户在系统设置里为它开启「始终开启的 VPN」（第三方 App 无法代设，只能给跳转与图文指引）。
  - 系统开启 VPN 的瞬间可能触发游戏断线重连，UI 提示「请先启用加速再启动游戏」。

### 3.3 冲突与异常处理

| 场景 | 处理 |
| --- | --- |
| 系统「私人 DNS」为严格模式（DoT） | 通过 `LinkProperties.isPrivateDnsActive` / `privateDnsServerName`（Android 9+ 公开 API）检测；命中则 UI 明确提示并给出跳转网络设置入口（无法直达“私人 DNS”子页时跳 `ACTION_WIRELESS_SETTINGS`）。严格模式下我们的 DNS 会被绕过 |
| 私人 DNS 自动模式 | 理论上仍用 VPN 下发的明文 DNS（无主机名），需真机确认；若同样被 DoT 接管，则与严格模式同样引导关闭 |
| 目标游戏未安装 / 包名不符 | 维护候选包名列表（**国际服包名待真机确认**，通过 `PackageManager` + `<queries>` 声明检测）；都找不到时提供「全机 DNS 模式」开关（排除自身） |
| 同时开着其他 VPN | `VpnService.prepare` 会提示「已有 VPN 连接」；Android 只允许一个 VPN 生效，提示用户先断开 |
| 通知权限被拒（Android 13+） | 降级：仍可建立 VPN，但前台服务通知不可见；引导开启 |

### 3.4 root 方案（可选，后置）

- 复用 `hosts.go` / `scan.go` 的清单文本生成；通过 `su -c` 写入 `/system/etc/hosts`（或 Magisk 模块目录）并清理 DNS 缓存。
- 价值有限（root 设备少），本期不做，仅保留架构位置。

### 3.5 Plan B：全流量 TUN 转发（仅在 V2 验证失败时启动）

若手游硬编码 DoH 或绕过系统 DNS：把游戏**全部流量**路由进 TUN，DnsProxy 仍做 DNS 覆盖，同时阻断发往公共 DoH/DoT 端口的连接，其他 TCP/UDP 流用 `protect()` socket 用户态转发。工作量约翻倍、耗电与性能风险高，**只有 Phase 0 的 V2 不通过才做**。

---

## 4. 移动端界面（独立一套）

### 4.1 Bridge 协议

`frontend/api.js` 保持三端适配（Wails > Android `window.NikkeNative` > 演示模式），移动端协议不变：

```js
// window.NikkeNative 由 Android 通过 addJavascriptInterface 注入
// mobile.call(method, argsJSON) -> Promise<string(JSON)>
// mobile.onEvent 通过 WebView.evaluateJavascript 调用 window.__nikkeMobile(event, dataJSON)
```

- 方法分发：`EngineBridge.invoke(method, json)` 内先查 Kotlin 本地方法（`GetMobileState` / `StartAccel` / `StopAccel` / `ApplyRules` / `GetRuleHistory` / `RollbackRules` / `GetDnsLog` / `OpenVpnSettings`），其余转给 Go `Engine.Call`。
- 主题与系统栏：前端切换浅 / 深主题时调用 `NikkeNative.setSystemBars(dark)`，原生侧同步状态栏 / 导航栏图标深浅与 WebView 底色（Android 15 强制 edge-to-edge，内容会延伸到系统栏下方）。
- 系统返回键：`MainActivity.onBackPressed` 调 `window.__nikkeBack()`，页面按「关闭弹层 → 退出子页 → 回到加速 Tab」处理，返回 `false` 时原生退出。
- 安全：仅通过 `LocalAssetClient` 拦截 `https://appassets.androidplatform.net/...` 并映射到 APK 内 `assets/frontend/...` 的本地资源（也解决 ES Modules 在 `file://` 下无法加载的问题）；关闭 `setAllowFileAccess`、`setAllowContentAccess`；不加载任何远程内容；`@JavascriptInterface` 只暴露上述方法。

### 4.2 页面映射（桌面 → 移动）

桌面端 `index.html` 的三栏工作台不在手机加载；Android 入口是 `frontend/mobile.html` + `frontend/mobile/`（独立设计系统 `mobile/style.css`，不引入桌面 `style.css`），复用 `core/*`（store / 图标 / 格式化 / 选择器 / 主题）与 `actions/settings.js`。

| 桌面页面 | 移动端 | 说明 |
| --- | --- | --- |
| 检测台 | **检测** Tab | 顶部配置条 + 渐变扫描 Hero（雷达 / 进度 / 当前阶段）+ 实时日志预览（可展开全屏日志）；结果按「服务器手风琴」展示，点域名弹出候选明细底部弹层 |
| 检测设置 | 检测子页（检测 / 设置均可进入） | 写入模式 2×2 选项、检测深度选项卡、按区服分组的域名勾选列表，底部固定「开始检测」 |
| 推荐清单 | **规则** Tab · 推荐清单 | 按服务器核对并对比生效规则（已生效 / 可更新 / 未生效）；底部固定「应用并启用加速」或「更新生效规则（热加载）」 |
| 当前 hosts | **规则** Tab · 生效规则 | 数据来自 `GetMobileState.rules`：每个域名 → 解析地址、TTL、生成时间与运行状态 |
| 备份恢复 | **规则** Tab · 规则历史 | 规则快照列表（`GetRuleHistory`）+ 一键回滚（`RollbackRules`）+ 操作记录（`apply-log.txt`） |
| 地址体检 | 未提供 | Android 无系统 hosts 记录，语义不适用，避免误导文案 |
| 高级设置 | **设置** Tab（含 4 个子页） | 检测设置、IPv6 候选、cloud 测速路径、内置 DNS 诊断、系统 VPN 设置、外观主题、数据目录与版本 |
| —（新增） | **加速** Tab（首页） | 大号电源键一键启停；运行状态 Hero（已接管域名 / 地址 / 启用时间）、解析命中统计、最近 DNS 拦截记录（命中 / 直通）与生效规则预览 |

### 4.3 移动端界面约定

- 布局：单列触控，页面左右 16px 留白、卡片圆角 18px、可点区域不小于 40px；`viewport-fit=cover`，顶栏 / 底部 Tab 分别用 `env(safe-area-inset-top/bottom)` 避让状态栏与手势条。
- 底部 4 Tab：加速 / 检测 / 规则 / 设置；推荐清单与生效规则不一致时「规则」Tab 显示提示点。
- 弹层：统一底部弹层组件（启用加速确认、更新规则、回滚、候选明细、解析日志、检测日志、操作记录），遮罩点击 / 关闭按钮 / 系统返回键关闭。
- 主题：沿用 `data-theme` + `core/theme.js`，浅 / 深两套语义令牌（蓝 → 紫品牌渐变 + 绿 / 琥珀 / 红状态色），`meta[name=theme-color]` 与原生系统栏联动。
- 数据刷新：进入首页 / 规则页、手动刷新、加速操作后都会重新拉取 `GetMobileState`；加速运行中且前台停留首页 / 规则页时每 4 秒轻量轮询一次（内容不变不重绘）。
- 检测中高频事件（日志 / 进度）只做就地 DOM 更新，不触发整页重绘；结果页在扫描完成后自动切换展示。

### 4.4 Demo 模式

`frontend/demo.js` 为移动端本地方法提供了模拟实现（`GetMobileState` / `StartAccel` / `StopAccel` / `ApplyRules` / `GetRuleHistory` / `RollbackRules` / `GetDnsLog` / `OpenVpnSettings`），浏览器直接打开 `frontend/mobile.html` 即可离线预览：`?vpn=1` 初始运行中、`?page=rules&rtab=history` 直达规则历史、`?autoscan=1` 自动检测、`?sheet=accel` 打开弹层、`?theme=dark` 深色主题。界面渲染冒烟测试见 `scripts/mobile-ui.test.mjs`。

---

## 5. 数据与接口

### 5.1 新增本地文件（均在 App 私有 `filesDir`）

| 文件 | 用途 |
| --- | --- |
| `config.json` | 现有 IP 模式；新增 `target_pkg`、`per_app`（是否仅接管游戏）由移动层维护 |
| `hosts-recommended.txt` | 复用：最近一次推荐清单原文 |
| `vpn-rules.json` | **生效规则**：`{"version":1,"generatedAt":"...","mode":"auto","rules":[{"domain":"nikke-jp.com","ips":["43.132.85.192"],"ttl":60}]}` |
| `rule-history/<ts>.json` | 规则快照，供「规则历史」回滚（保留最近 10 份） |
| `apply-log.txt` | 复用：移动端记录「启用/停用/更新规则」，供状态页尾部展示 |
| `manifest_id.txt` / `catalog.ndb` / `speed_path.txt` | 复用引擎缓存 |

### 5.2 移动端新增接口（Kotlin 本地实现）

| 方法 | 说明 |
| --- | --- |
| `GetMobileState()` | VPN 运行状态、当前规则、拦截日志、目标应用、权限状态（通知/私人 DNS） |
| `StartAccel(rulesJSON)` | 写入规则 + 快照 + 启动 VPN（首次触发系统授权，返回是否已授权） |
| `StopAccel()` | 停止 VPN |
| `ApplyRules(rulesJSON)` | 热更新规则（VPN 已运行时不断开） |
| `GetRuleHistory()` / `RollbackRules(id)` | 历史快照列表 / 回滚并热更新 |
| `GetDnsLog()` | 最近拦截日志 |
| `OpenVpnSettings()` | 跳系统 VPN 设置（引导「始终开启」） |

---

## 6. Phase 0 真机验证清单（先做，不通过就止损）

建议产出：一个最小测试 APK（gomobile 包 + 一个按钮跑 `Scan` + 打印日志）与一份抓包记录。3–5 天内完成。

| 编号 | 验证内容 | 方法 | 通过标准 | 不通过时 |
| --- | --- | --- | --- | --- |
| V1 | 国际服手游包名、实际访问域名 | 真机安装游戏，PCAPdroid（不启用本工具）抓 DNS 与 TLS SNI；核对 `constants.go` 的 `Domains` | 包名确认；访问域名与清单基本一致（差异域名记入待补清单） | 补域名；若域名体系完全不同则重估 |
| V2 | 游戏是否只用系统 DNS | 同上抓包：看是否有 853 端口、443 上 `application/dns-message` 特征、硬编码 8.8.8.8 等 | 只有明文 UDP/TCP 53 到系统解析器 | 触发 §3.5 Plan B 评估，或暂停项目 |
| V3 | 手机网络下检测全链路 | 最小测试 APK 在 Wi-Fi、4G/5G 各跑一次完整 Scan | 返回推荐清单；无日志时 `fetchLatestCloudPath`/`DefaultCloudPaths` 能拿到测速样本；记录耗时与流量 | 补样本回退策略（如内置候选路径） |
| V4 | per-app DNS 拦截生效 | 最小 VpnService demo 写死假规则（如 `nikke-jp.com → 127.0.0.1`），看 DnsProxy 日志是否命中查询、游戏是否拿到假 IP、其他 App 是否不受影响 | 目标游戏查询命中；其他 App 正常；开 VPN 后游戏重连正常 | 调整路由/DNS 配置；仍不行则评估全流量方案 |
| V5 | 蜂窝与 IPv6 | IPv6-only / 464XLAT 网络下探测 IPv6 出口、AAAA 下发；公共 DNS 53 被拦时 DoH 是否兜底；私人 DNS 开关两种模式行为 | 双栈/仅 IPv4 均能给出可用推荐；DoH 兜底成功；私人 DNS 检测准确 | 调整默认模式与提示文案 |
| V6 | 游戏内实际体验 | 启用加速前后各进一次游戏，看登录/下载耗时与稳定性 | 对问题网络有可见改善或不劣化 | 如实记录，作为文案与默认策略依据 |

> 结论口径：V2 通过是项目继续的**硬门槛**；V4 不通过时先尝试修正配置，再决定是否启动 Plan B。

---

## 7. 里程碑（单人估算）

| 阶段 | 内容 | 工期 |
| --- | --- | --- |
| M0 | Phase 0 真机验证（V1–V5） | 3–5 天 |
| M1 | 引擎平台分层 + `mobile/` 包 + 最小 APK 能检测、事件到位 | 4–5 天 |
| M2 | `AccelVpnService` + `DnsProxy` + `RuleStore` + 启停/热更新/通知 | 5–7 天 |
| M3 | 前端响应式 + `api.js` 移动 Bridge + 全部页面打通 | 5–7 天 |
| M4 | 规则历史/拦截日志/自检/引导页/权限与私人 DNS 提示/edge-to-edge | 3–5 天 |
| M5 | 真机矩阵（Android 10/12/14、国产 ROM 各一）、签名打包、发布脚本 | 3–4 天 |

合计约 **4–5 周（20–25 人日）**，不含意外与商店审核时间。

---

## 8. 测试与验收

- **Go 侧**：`go build ./...`、`go test ./...`、`go vet ./...` 保持绿（Windows 行为零回归）；新增 `hosts_apply_other.go` 的编译期验证（gomobile 构建即覆盖）。
- **前端测试**：`node --test scripts/mobile-bridge.test.mjs scripts/mobile-ui.test.mjs` —— 桥契约 + 移动端视图在待机 / 扫描中 / 结果 / 弹层等状态下的渲染冒烟 + 演示 API 契约。
- **Kotlin 单测**：`DnsProxy`/`TunPacket` 的报文解析与应答构造（A/AAAA/NODATA/未命中转发/截断位处理），用固定抓包字节做 fixtures。
- **手工验收用例**：
  1. 冷启 → 检测 → 启用加速 → 状态页出现命中日志 → 开游戏正常登录。
  2. 关闭加速 → 状态页显示已停止 → 系统解析恢复。
  3. 已启用状态下重新检测并「应用新规则」→ 不断 VPN、游戏不重启。
  4. 规则历史回滚到上一版 → 生效。
  5. 私人 DNS 严格模式 → 给出明确提示，不静默失败。
  6. 开飞行模式再恢复 → 状态页不卡死，上游 DNS 刷新。
  7. 重启手机 + 已设「始终开启 VPN」→ 开机后服务自动恢复且规则为最近一次（若系统支持）。
  8. 卸载/停用后确认无残留（无 hosts 改动、无常驻服务）。

---

## 9. 风险与对策

| 风险 | 概率/影响 | 对策 |
| --- | --- | --- |
| 手游硬编码 DoH/DNS 绕过系统解析 | 中 / 致命 | Phase 0 V2 首先验证；失败则评估全流量方案或止损 |
| 私人 DNS（DoT）严格模式绕过 | 中 / 高 | `LinkProperties` 检测 + 明确引导关闭；自动模式真机确认 |
| 无日志时测速样本回退不稳定 | 中 / 中 | Phase 0 V3 验证；必要时内置候选样本路径列表 |
| 国产 ROM 杀后台/限制 VPN | 中 / 中 | 前台服务 + 电池优化白名单引导 + 「始终开启 VPN」系统设置指引 |
| gomobile 与 Go 1.23 兼容、包体偏大 | 低 / 低 | 先做最小样例；锁定 Go/gomobile 版本；单 ABI |
| 分发：Google Play 对 VPN 类审核严格、国内商店对 VPN 类应用有资质门槛 | 高 / 中 | 首版走 GitHub Releases 侧载；如要上架，提前准备隐私政策与「仅 DNS 解析、不中转流量」的说明，并自行确认目标分发地区合规要求 |
| 系统只允许一个 VPN，与用户已有代理冲突 | 中 / 低 | 启动前检测并提示先断开其他 VPN |

---

## 10. 开放决策点

1. 是否同时提供「全机 DNS 模式」（不选目标应用，接管全机 DNS 但排除自身）？建议做，作为找不到游戏包名时的兜底。
2. 目标游戏包名/渠道差异（国际服是否统一包名）——V1 确认后写入常量表。
3. 最低系统版本是否坚持 Android 8.0（`minSdk 26`）；若需覆盖更老设备，需额外兼容 WebView 版本与前台服务差异。
