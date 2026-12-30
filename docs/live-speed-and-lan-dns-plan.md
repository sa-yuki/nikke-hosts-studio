# Windows 实时下载速度与局域网 DNS 共享规划

2026-12-29 · 基于 v1.3.1（d8c5e79）和当前工作区。首版代码已实现并生成 Windows 预览包，本地测试通过，真实游戏与手机实机验收待完成。

## 首版范围

| 用户要做什么 | 推荐方案 |
| --- | --- |
| 电脑更新时查看游戏和启动器实际下载有多快 | 在「当前 hosts」显示进程总速和各远端 IP 的接收速率。使用 Windows 事件跟踪（ETW），手动开启，必要时授权。拒绝授权后原功能照常使用 |
| 手机免装 App 使用加速地址 | 手机手动设置当前 Wi-Fi 的 DNS，电脑在线时提供解析。手机直连服务器，电脑只显示 DNS 命中 |
| 确认手机使用哪些地址 | 默认从「当前 hosts」生成规则快照，首次共享和后续更新都先预览确认 |

两项功能可独立启停和发布。首版不采集手机下载速度，不中转游戏流量，不自动改路由器或修改现有检测排序。**电脑睡眠、退出、关机或 IP 改变时，手动指向它的手机可能连普通网站也无法解析。** 手机恢复步骤应在设置前就能保存并离线查看。

## Windows 实时接收速率

[当前 hosts](../frontend/views/hosts.js) 已按 IP 分组，[地址体检](../internal/engine/defaults.go) 和检测台已有主动测速。建议加实时总览和 IP 行内读数，分别显示游戏、启动器、合计及最近 60 秒趋势。总量分为已配置 IP 和其他目标，未匹配 hosts 的 CDN 也纳入总量。同一 IP 对应多个域名时只计一次，显示关联域名，不能确定哪个域名产生了流量。主动测速、延迟和稳定性保留在原入口，标明时间和来源。

| 方案 | 比较 |
| --- | --- |
| ETW 网络事件 | 首选。接收事件含关联进程、端点和大小，有 TCP/UDP 和 IPv4/IPv6 事件。需验证归属、方向及计量覆盖 |
| TCP 连接表与 EStats | 可用来对照 TCP 字节差值。扩展统计默认关闭且有权限要求，轮询易漏短连接，不覆盖 UDP |
| 网卡总速或通用进程 I/O | 无法同时区分游戏进程、远端 IP 和网络流量 |
| 定时下载测速样本 | 会与游戏争带宽，只保留在主动检测中 |

普通权限界面按需启动本机采集助手和独立命名的实时 ETW 会话，权限不足时请求 UAC。用接收事件载荷中的 PID、端点和大小，核对事件版本、地址族及接收方向，排除不同类型的发送、重传和 Copy 事件。用 [安装路径线索](../internal/engine/catalog_windows.go) 提示候选进程，以路径、PID 和创建时间确认实例，允许手动纠正并处理重启与 PID 复用。原型须实测真实下载子进程。系统服务代下载、代理及 UDP 无法可靠计量时，明确说明覆盖范围。

采集端立即过滤，只经本机限定且验证对端的通道向界面传递聚合值。不保存 ETL、报文内容或其他应用的连接记录。停止、退出或父进程失联时释放自有会话。每秒刷新，用最近 3 秒完整窗口内的接收字节除以实际秒数和 1,048,576，显示 MiB/s。接收速率可能包含协议开销及进程其他请求，与文件写速和补丁进度有差异。区分采集中、健康空闲、无进程、授权拒绝和丢事件。只有健康的完整窗口内没有接收才显示 0。

## 局域网 DNS 共享

| 方案 | 比较 |
| --- | --- |
| Windows LAN DNS | 首版采用。iPhone 和支持手动配置的 Android 无需安装 App。逐台设置，依赖电脑在线 |
| Android 导入规则 | 可复用现有 DNS VPN，电脑关机后也能用。依赖 App，留作后续 |
| 路由器下发 DNS | 可覆盖多台设备，依赖路由器权限和兼容性，影响范围更大 |
| 代理或 VPN 中转 | 可观察经过中转的流量，需要改变接入方式，超出首版范围 |

1. 在桌面选择可信的专用网络网卡。预览域名、A/AAAA 地址和规则差异。确认后显示局域网 IPv4、共享状态、规则版本和手机设置指引。
2. iPhone 在当前 Wi-Fi 详情里设置手动 DNS。Android 路径因机型而异，部分设备切换为静态 IP 才能填 DNS。先保存原 DNS、地址和网关。需要静态地址时，确认地址已保留或可安全使用。
3. 手机发起一次新查询。桌面显示来源 IP、最近命中时间、返回映射次数。规则命中但无该记录类型、普通转发和失败分别统计。不保留普通查询的域名。命中只说明 DNS 处理了查询，不能证明应用新建连接或下载提速。
4. 没有命中时检查访客网隔离、防火墙、缓存、系统 VPN、Android 自定义私人 DNS、应用自带加密 DNS 和 IPv6 下发的其他解析器。公共 DNS 不作为并列备用，否则客户端可能绕过共享。记录实机兼容限制。
5. 停止前提醒恢复手机原 DNS，原用 DHCP 的 Android 恢复 DHCP，一并恢复改过的私人 DNS。电脑离线后仍可在手机端操作。电脑地址常变时提示在路由器保留地址。

复用 [hosts 解析](../internal/engine/hosts.go) 与 [IP 校验](../internal/engine/ip.go)，并用 [项目域名表](../internal/engine/constants.go) 做精确筛选，因为当前 hosts 还会收录名称含 nikke 的自定义域名。规范化去重，不发布原始文本、注释或未登记别名。确认时校验预览版本，发布独立快照。电脑写入、恢复、清空 hosts 后提示差异，用户确认再原子替换。取消、读取失败或空清单都不静默覆盖现有规则。

只在所选专用网络的 IPv4 监听 UDP/TCP 53，允许返回 A 和 AAAA。规则缺少对应地址族及直接查询匹配域名的 HTTPS/SVCB 时返回空答案，避免地址提示绕过规则。未匹配查询转发网卡上游，保留普通解析及响应语义，处理截断与 TCP 回退。拒绝把本机监听地址作为上游，设置超时和有界并发，建议共享 TTL 60 秒。DNSSEC、别名链和应用自己的解析路径列入实测限制。

防火墙和程序均限所选网卡与子网。公共网络不启动，双传输监听及自检通过才显示可用。网卡地址或网络类别变化时停止并提示。失败、关闭与异常恢复只清理本功能创建的规则和资源，不改系统 DNS。现有 [dns.go](../internal/engine/dns.go) 面向节点发现。建议评估 miekg/dns 做通用转发。项目声明 Go 1.23，CI 使用 1.24。已查阅 v1.1.68 声明 Go 1.23，v1.1.74 声明 Go 1.26。先验证受维护版本、依赖审计和 Windows/Android 构建，再定版本或单独评审工具链升级。

## 开发顺序与验收

| 阶段 | 交付与通过条件 |
| --- | --- |
| 两项原型 | Windows 10/11 用受控下载和真实更新确认进程、覆盖、计量误差与授权清理。iPhone 和 Android 实测命中、普通解析、关电脑后恢复 |
| 实时监测 | 受控下载稳定区间建议先以长期均值误差不超过 15% 为原型目标。并发与 IP 复用不重复计数，无关应用同 IP 不纳入，暂停后回零，丢事件和权限拒绝正确显示 |
| LAN 共享 | 验证快照更新、两种 DNS 传输、双栈答案、上游失败、端口冲突、网络变化和停机恢复。各至少一台 iPhone 和 Android，记录型号和兼容限制 |
| 联合回归 | 检测取消、监测停止、共享停止相互独立。手机 DNS 不计入游戏速度。退出后没有自有监听或采集会话残留 |

开发期间使用回环地址和临时端口测试 DNS，本机助手通过命名管道验证对端。未修改系统 hosts/DNS 或批准 UAC，未运行游戏更新。真实下载归属、流量误差、管理员采集与防火墙以及不同手机和路由器的行为待实测。Android 移动引擎交叉编译通过，当前机器缺少 SDK/NDK，未构建新 APK。

## 参考资料与开发清单

- Microsoft [TCP/IP 事件](https://learn.microsoft.com/en-us/windows/win32/etw/tcpip)、[UDP/IP 事件](https://learn.microsoft.com/en-us/windows/win32/etw/udpip)、[系统 ETW 会话](https://learn.microsoft.com/en-us/windows/win32/etw/configuring-and-starting-a-systemtraceprovider-session)、[StartTrace 权限](https://learn.microsoft.com/en-us/windows/win32/api/evntrace/nf-evntrace-starttracew)、[EStats](https://learn.microsoft.com/en-us/windows/win32/api/iphlpapi/nf-iphlpapi-setpertcpconnectionestats)、[防火墙规则](https://learn.microsoft.com/en-us/powershell/module/netsecurity/new-netfirewallrule)
- Google [手动配置 DNS](https://developers.google.com/speed/public-dns/docs/using)、[Android 私人 DNS](https://support.google.com/android/answer/9654714)，Cloudflare [Android Wi-Fi DNS](https://developers.cloudflare.com/1.1.1.1/setup/android/)
- [RFC 7766](https://www.rfc-editor.org/rfc/rfc7766)、[RFC 5625](https://www.rfc-editor.org/rfc/rfc5625)、[RFC 9460](https://www.rfc-editor.org/rfc/rfc9460)、[RFC 5358](https://www.rfc-editor.org/rfc/rfc5358)、[miekg/dns API](https://pkg.go.dev/github.com/miekg/dns)、[模块兼容版本](https://proxy.golang.org/github.com/miekg/dns/@v/v1.1.68.mod)、[新版模块](https://proxy.golang.org/github.com/miekg/dns/@v/v1.1.74.mod)
- Trellis [总任务](../.trellis/tasks/12-29-address-lan/prd.md)、[实时速度清单](../.trellis/tasks/12-29-address-speed/implement.md)、[LAN 共享清单](../.trellis/tasks/12-29-lan-share/implement.md)
