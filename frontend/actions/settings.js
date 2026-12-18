// 动作：高级设置页的异步操作（手填 IPv6 候选、cloud 测速路径、DNS 诊断、IPv6 出口探测）与剪贴板复制。
// 表单输入（#seed-domain / #seed-ip / #speed-path）是页面里非受控的 DOM 值，提交时读取。
import { toast } from '../core/ui/feedback.js';
import { api } from '../core/runtime.js';
import { refreshState } from './workflow.js';

// 添加手填 IPv6 候选：先测试 TCP / 证书，再写入候选文件
export async function addSeed(store) {
  if (store.state.seed.busy) return;
  if (store.state.st?.ipv6Available === false) { toast('本机没有可用的 IPv6 出口，IPv6 候选功能已自动禁用', 'warn'); return; }
  const domainEl = document.getElementById('seed-domain');
  const ipEl = document.getElementById('seed-ip');
  const domain = domainEl?.value;
  const ip = (ipEl?.value || '').trim();
  if (!ip) { toast('请先填写 IPv6 地址', 'warn'); ipEl?.focus(); return; }
  store.setState((s) => { s.seed.busy = true; s.seed.result = null; });
  try {
    const res = await api.addV6Seed(domain, ip);
    store.setState((s) => { s.seed.result = res; });
    toast(res.usable ? '候选已测试，证书校验通过' : (res.tcpOk ? '候选已保存，但证书不可用' : '候选已保存，但 TCP 连不上'), res.usable ? 'ok' : 'warn');
    try { await refreshState(store, true); } catch (_) {}
  } catch (e) {
    store.setState((s) => { s.seed.result = { domain, ip, usable: false, tcpOk: false, message: String(e?.message || e) }; });
    toast(String(e?.message || e), 'error');
  } finally {
    store.setState((s) => { s.seed.busy = false; });
  }
}

export async function removeSeed(store, domain, ip) {
  try {
    await api.removeV6Seed(domain, ip);
    toast('已移除手填候选', 'ok', 2000);
    await refreshState(store, true);
  } catch (e) { toast(String(e?.message || e), 'error'); }
}

// 设置或清除 cloud 测速路径；clear = true 时提交 '0' 让引擎清空缓存
export async function setSpeedPath(store, clear = false) {
  if (store.state.speed.busy) return;
  let raw = '0';
  if (!clear) {
    const el = document.getElementById('speed-path');
    raw = (el?.value || '').trim();
    if (!raw) { toast('请输入资源路径或完整 URL', 'warn'); el?.focus(); return; }
  }
  store.setState((s) => { s.speed.busy = true; s.speed.result = null; });
  try {
    const res = await api.setSpeedPath(raw);
    store.setState((s) => { s.speed.result = res; });
    toast(res.message || '已更新测速路径', res.action === 'set' ? 'ok' : 'info');
    try { await refreshState(store, true); } catch (_) {}
  } catch (e) {
    store.setState((s) => { s.speed.result = { action: 'invalid', message: String(e?.message || e) }; });
    toast(String(e?.message || e), 'error');
  } finally {
    store.setState((s) => { s.speed.busy = false; });
  }
}

// 内置 DNS 诊断：对当前选中的地址族（4 / 6 / doh）逐台测试
export async function testDNS(store) {
  if (store.state.dns.busy) return;
  const family = store.state.dns.family;
  if (family === 6 && store.state.st?.ipv6Available === false) { toast('本机没有可用的 IPv6 出口，IPv6 DNS 诊断已自动禁用', 'warn'); return; }
  store.setState((s) => { s.dns.busy = true; });
  try {
    const rows = family === 'doh' ? await api.testDOH() : await api.testDNS(family);
    store.setState((s) => { s.dns.results[family] = rows || []; });
    const ok = (rows || []).filter((p) => p.ok).length;
    const label = family === 'doh' ? 'DoH' : `IPv${family} DNS`;
    toast(`${label} 测试完成：${ok} / ${(rows || []).length} 台可用`, 'ok');
  } catch (e) { toast('DNS 测试失败：' + (e?.message || e), 'error'); } finally {
    store.setState((s) => { s.dns.busy = false; });
  }
}

// 重新探测本机 IPv6 出口，并刷新引擎状态（ipv6Available 变化会联动禁用/恢复相关功能）
export async function testEgress(store) {
  if (store.state.egressBusy) return;
  store.update({ egressBusy: true });
  try {
    const ok = await api.testIPv6Egress();
    store.update({ egress: ok });
    try { await refreshState(store, true); } catch (_) {}
    toast(ok ? '本机 IPv6 出口可用，相关功能已启用' : '本机 IPv6 出口不可用，IPv6 相关检测与功能已自动禁用', ok ? 'ok' : 'warn');
  } catch (e) { toast('探测失败：' + (e?.message || e), 'error'); } finally {
    store.update({ egressBusy: false });
  }
}

// 复制文本到剪贴板：优先 Clipboard API，失败回退 execCommand
export async function copyText(text, okMsg = '已复制到剪贴板') {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); ta.remove();
    }
    toast(okMsg, 'ok', 1800);
  } catch (_) { toast('复制失败，请手动选择文本复制', 'warn'); }
}
