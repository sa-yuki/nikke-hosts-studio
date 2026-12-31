package com.sayuki.nikkehosts

/** VPN 加速服务的运行状态快照（返回给 GetMobileState / StartAccel 等）。 */
data class VpnState(
    val running: Boolean,
    val available: Boolean,
    val targetPackage: String? = null,
    val perApp: Boolean = true,
    val startedAt: String? = null,
    val message: String = "",
    /** 用户是否选择了「全机 DNS 模式」（接管全机 DNS，排除本应用自身）；下次启用加速时生效。 */
    val fullDevice: Boolean = false,
)

/**
 * VPN 加速控制接口：真实实现为 AccelVpnController（启动 AccelVpnService + DnsProxy）。
 *
 * 未注入（null）时：
 *   - GetMobileState 返回 vpn.available=false / running=false；
 *   - StartAccel 抛 LocalApiException("VPN 加速服务尚未接入")；
 *   - StopAccel 幂等返回「加速未运行」。
 */
interface VpnController {
    /** 预先请求系统 VPN 授权；未授权或用户取消时抛异常。默认空实现以兼容测试桩。 */
    fun ensureConsent() {}

    /** 写入规则后启动 VPN 并返回状态。 */
    fun start(): VpnState

    /** 停止 VPN 并返回状态。 */
    fun stop(): VpnState

    /** 查询当前状态。 */
    fun state(): VpnState

    /** 规则变更后的热加载；未运行时无需动作。 */
    fun reload(): VpnState = state()

    /** 切换 DNS 接管范围：fullDevice=true 为全机 DNS 模式，false 为仅目标游戏；下次启动加速生效。 */
    fun setFullDevice(fullDevice: Boolean): VpnState = state()
}
