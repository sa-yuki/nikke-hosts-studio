// 移动端动作层：状态刷新、检测启停、加速启停 / 规则热加载 / 回滚、历史与解析日志加载、页面与弹层切换。
// 所有状态写入都走 store.update / store.setState；订阅者（app.js 的渲染调度器）负责重绘。
import { toast } from '../core/ui/feedback.js';
import { api, isDemo } from '../core/runtime.js';
import { CORE_DOMAINS, groupedDomains } from '../core/constants.js';
import { entriesForAccel } from './selectors.js';

/* ---------- 状态刷新 ---------- */

// 同时拉取引擎状态（GetState）与移动端本地状态（GetMobileState）；移动端状态失败不阻塞界面
export async function refreshAll(store, { silent = true } = {}) {
  const [stRes, mobileRes] = await Promise.allSettled([api.getState(), api.getMobileState()]);
  if (stRes.status === 'rejected' && mobileRes.status === 'rejected') {
    const msg = String(stRes.reason?.message || stRes.reason || '未知错误');
    if (!silent) toast('刷新失败：' + msg, 'error');
    throw stRes.reason;
  }
  store.setState((s) => {
    if (stRes.status === 'fulfilled') {
      const st = stRes.value || {};
      const first = !s.st;
      s.st = st;
      if (typeof st.ipv6Available === 'boolean') s.egress = st.ipv6Available;
      if (st.ipv6Available === false && s.dns.family === 6) s.dns.family = 4;
      if (first) {
        s.scanReq.mode = st.mode || 'auto';
        s.scanReq.domains = new Set((st.domains || []).map((d) => d.domain));
      } else if (!s.scanning) {
        s.scanReq.mode = st.mode || s.scanReq.mode;
      }
      if (st.ipv6Available === false && (s.scanReq.mode === 'ipv6' || s.scanReq.mode === 'both')) {
        s.scanReq.mode = 'ipv4';
      }
    }
    if (mobileRes.status === 'fulfilled') {
      s.mobile = mobileRes.value || null;
      s.mobileError = '';
    } else {
      s.mobileError = String(mobileRes.reason?.message || mobileRes.reason || '读取移动端状态失败');
    }
    s.booted = true;
  });
}

// 轻量轮询：只刷新移动端本地状态，内容没变就不触发重绘
export async function refreshMobile(store) {
  try {
    const next = await api.getMobileState();
    if (JSON.stringify(store.state.mobile) === JSON.stringify(next)) return;
    store.setState((s) => { s.mobile = next; s.mobileError = ''; });
  } catch (_) {
    // 轮询失败保持静默，等下一次手动刷新
  }
}

export async function doRefresh(store) {
  if (store.state.refreshing) return;
  store.update({ refreshing: true });
  try {
    await refreshAll(store, { silent: true });
    if (store.state.page === 'rules' && store.state.rulesTab === 'history') await loadHistory(store, true);
    toast('状态已刷新', 'ok', 1500);
  } catch (e) {
    toast('刷新失败：' + (e?.message || e), 'error');
  } finally {
    store.update({ refreshing: false });
  }
}

/* ---------- 页面与弹层 ---------- */

export function navTo(store, page) {
  if (!page) return;
  const s = store.state;
  if (s.page === page && !s.subPage) {
    if (typeof document !== 'undefined') {
      document.getElementById('m-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
    }
    store.update({ sheet: null });
  } else {
    store.update({ page, subPage: null, sheet: null });
  }
  if (page === 'home' || page === 'rules') refreshMobile(store);
  if (page === 'rules' && store.state.rulesTab === 'history') loadHistory(store);
}

export function openRules(store, tab = 'recommend') {
  store.update({ page: 'rules', subPage: null, sheet: null, rulesTab: tab || 'recommend' });
  if (tab === 'history') loadHistory(store);
  refreshMobile(store);
}

export function setSubPage(store, sub) {
  store.update({ subPage: sub || null, sheet: null });
}

export function setRulesTab(store, tab) {
  const next = tab || 'recommend';
  store.update({ rulesTab: next });
  if (next === 'history') loadHistory(store);
}

export function openSheet(store, sheet) {
  store.update({ sheet });
}

export function closeSheet(store) {
  if (store.state.sheet) store.update({ sheet: null });
}

export function openAccelSheet(store) {
  const entries = entriesForAccel(store.state.st, store.state.mobile);
  if (!entries.length) { toast('还没有可用的推荐清单，请先运行检测', 'warn'); return; }
  store.update({ sheet: { type: 'accel' } });
}

/* ---------- 规则历史 / 解析日志 ---------- */

export async function loadHistory(store, force = false) {
  const h = store.state.history;
  if (h.loading) return;
  if (h.loaded && !force) return;
  store.update({ history: { ...h, loading: true } });
  try {
    const res = await api.getRuleHistory();
    store.update({ history: { loading: false, loaded: true, list: res?.history || [], max: res?.max || 10 } });
  } catch (e) {
    // 失败也标记 loaded，避免渲染副作用反复重试；下拉刷新 / 刷新按钮可强制重载
    store.update({ history: { ...store.state.history, loading: false, loaded: true } });
    toast('读取规则历史失败：' + (e?.message || e), 'error');
  }
}

export async function loadDnsLogFull(store) {
  try {
    const res = await api.getDnsLog();
    store.update({ dnsLogFull: res?.entries || [] });
  } catch (e) {
    store.update({ dnsLogFull: [] });
    toast('读取解析日志失败：' + (e?.message || e), 'error');
  }
}

/* ---------- 检测 ---------- */

export async function startScan(store) {
  const s0 = store.state;
  if (s0.scanning) return;
  const domains = [...s0.scanReq.domains];
  if (!domains.length) { toast('请至少选择一个检测域名', 'warn'); return; }
  store.setState((s) => {
    s.scanning = true;
    s.cancelling = false;
    s.scan = null;
    s.results = {};
    s.resultOrder = [];
    s.target = null;
    s.assetInfo = null;
    s.openServer = null;
    s.log = [];
    s.sheet = null;
    s.subPage = null;
    s.page = 'scan';
    s.showRaw = false;
    s.progress = { percent: 0, message: '准备开始检测…', phase: '', domain: '' };
  });
  try {
    const res = await api.scan({ domains, mode: store.state.scanReq.mode, speed: store.state.scanReq.speed });
    store.setState((s) => {
      s.scan = res;
      s.results = {};
      s.resultOrder = [];
      for (const r of res.results || []) { s.results[r.domain] = r; s.resultOrder.push(r.domain); }
      s.target = res.target || s.target;
      s.assetInfo = res.assetInfo || s.assetInfo;
      s.scanReq.mode = res.mode || s.scanReq.mode;
      s.scanning = false;
      s.cancelling = false;
      s.openServer = null;
      s.page = 'scan';
      s.subPage = null;
      s.progress = { percent: 100, message: res.message || '检测完成', phase: 'done', domain: '' };
    });
    toast(
      res.recommended ? '检测完成，推荐清单已更新' : '检测完成，但本轮没有可用地址',
      res.recommended ? 'ok' : 'warn',
      res.recommended ? 5600 : 4200,
      res.recommended ? { label: '去规则页启用', page: 'rules' } : null,
    );
    try { await refreshAll(store, { silent: true }); } catch (_) { /* 保留结果视图即可 */ }
  } catch (e) {
    const msg = String(e?.message || e || '未知错误');
    if (msg.includes('取消')) {
      store.setState((s) => {
        s.scanning = false;
        s.cancelling = false;
        s.progress = { percent: 0, message: '检测已取消', phase: '', domain: '' };
      });
      toast('检测已取消', 'warn');
    } else {
      store.setState((s) => {
        s.scanning = false;
        s.cancelling = false;
        s.log.push('错误: ' + msg);
        s.progress = { percent: 0, message: '检测失败：' + msg, phase: '', domain: '' };
      });
      toast('检测失败：' + msg, 'error', 4600);
    }
  }
}

export async function cancelScan(store) {
  if (store?.state?.cancelling) return;
  if (store) store.update({ cancelling: true });
  toast('正在取消检测…', 'info', 1800);
  try { await api.cancel(); } catch (_) { /* ignore */ }
  // 极短时间内“开始 → 取消”时，取消请求可能早于引擎登记取消函数；仍在检测就补发几次。
  for (let i = 0; i < 4 && store?.state?.scanning; i++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    if (!store.state.scanning) break;
    try { await api.cancel(); } catch (_) { /* ignore */ }
  }
}

/* ---------- 加速启停 / 规则应用 / 回滚 ---------- */

// saveOnly=true：只写入规则并生成快照（ApplyRules）；false：写入规则并启动 VPN（StartAccel）
export async function runAccelAction(store, { saveOnly = false } = {}) {
  const s = store.state;
  if (s.busy) return;
  const entries = entriesForAccel(s.st, s.mobile);
  if (!entries.length) { toast('还没有可用的规则条目，请先运行检测', 'warn'); return; }
  const mode = s.st?.mode || s.scanReq.mode || 'auto';
  store.update({
    sheet: null,
    busy: saveOnly
      ? { title: '正在保存规则…', message: '写入规则文件并生成历史快照' }
      : { title: '正在请求 VPN 授权…', message: '如弹出系统 VPN 授权窗口，请点击「确定 / 允许」' },
  });
  try {
    const res = saveOnly ? await api.applyRules(entries, mode) : await api.startAccel(entries, mode);
    if (saveOnly) {
      if (res?.ok) toast(`${res.message || '规则已更新'}${res.reload ? ` · ${res.reload}` : ''}`, 'ok', 4200);
      else toast(res?.message || '规则未更新', 'warn', 4200);
    } else if (res?.ok || res?.started) {
      toast(res.message || '加速已启用', 'ok', 3400);
    } else {
      toast(res?.message || '加速未启动', 'warn', 4200);
    }
  } catch (e) {
    const msg = String(e?.message || e || '未知错误');
    toast((saveOnly ? '更新规则失败：' : '启用加速失败：') + msg, 'error', 4600);
  } finally {
    store.update({ busy: null });
    try { await refreshAll(store, { silent: true }); } catch (_) { /* ignore */ }
  }
}

export async function stopAccel(store) {
  if (store.state.busy) return;
  store.update({ busy: { title: '正在停止加速…', message: '' } });
  try {
    const res = await api.stopAccel();
    toast(res?.message || '已停止加速', 'ok', 2200);
  } catch (e) {
    toast('停止失败：' + String(e?.message || e), 'error', 4200);
  } finally {
    store.update({ busy: null });
    try { await refreshAll(store, { silent: true }); } catch (_) { /* ignore */ }
  }
}

export async function rollback(store, id) {
  if (!id || store.state.busy) return;
  store.update({ sheet: null, busy: { title: '正在回滚规则…', message: '如加速运行中会热加载新规则' } });
  try {
    const res = await api.rollbackRules(id);
    toast(`${res?.message || '已回滚'}${res?.reload ? ` · ${res.reload}` : ''}`, 'ok', 3600);
    store.update({ history: { ...store.state.history, loaded: false } });
    await loadHistory(store, true);
  } catch (e) {
    toast('回滚失败：' + String(e?.message || e), 'error', 4200);
  } finally {
    store.update({ busy: null });
    try { await refreshAll(store, { silent: true }); } catch (_) { /* ignore */ }
  }
}

/* ---------- 检测设置 ---------- */

export function saveMode(store, mode) {
  const s = store.state;
  if (s.scanning || !mode || s.scanReq.mode === mode) return;
  s.scanReq.mode = mode;
  store.update({ scanReq: s.scanReq });
  (async () => {
    try {
      await api.saveMode(mode);
      await refreshAll(store, { silent: true });
    } catch (err) {
      toast('保存模式失败：' + (err?.message || err), 'error');
    }
  })();
}

export function setDepth(store, speed) {
  const s = store.state;
  if (s.scanning) return;
  s.scanReq.speed = !!speed;
  store.update({ scanReq: s.scanReq });
}

export function toggleDomain(store, domain) {
  const s = store.state;
  if (s.scanning || !domain) return;
  if (s.scanReq.domains.has(domain)) s.scanReq.domains.delete(domain);
  else s.scanReq.domains.add(domain);
  store.update({ scanReq: s.scanReq });
}

export function toggleRegion(store, groupId) {
  const s = store.state;
  if (s.scanning || !groupId) return;
  const g = groupedDomains(s.st?.domains || []).find((x) => x.id === groupId);
  if (!g) return;
  const allOn = g.domains.every((d) => s.scanReq.domains.has(d.domain));
  for (const d of g.domains) {
    if (allOn) s.scanReq.domains.delete(d.domain);
    else s.scanReq.domains.add(d.domain);
  }
  store.update({ scanReq: s.scanReq });
}

export function selectDomains(store, kind) {
  const s = store.state;
  if (s.scanning) return;
  const all = (s.st?.domains || []).map((d) => d.domain);
  if (kind === 'all') s.scanReq.domains = new Set(all);
  else if (kind === 'core') s.scanReq.domains = new Set(CORE_DOMAINS.filter((d) => all.includes(d)));
  else s.scanReq.domains = new Set();
  store.update({ scanReq: s.scanReq });
}

/* ---------- 系统设置 ---------- */

// 切换 DNS 接管范围：false=仅目标游戏（per-app），true=全机 DNS 模式（排除本应用）；下次启用加速生效
export async function setDnsMode(store, fullDevice) {
  const vpn = store.state.mobile?.vpn || {};
  if (!!vpn.fullDevice === !!fullDevice) return;
  try {
    const res = await api.setDnsMode(!!fullDevice);
    if (res?.state) store.setState((s) => { s.mobile = res.state; });
    else await refreshMobile(store);
    toast(res?.message || (fullDevice ? '已切换为全机 DNS 模式' : '已切换为仅目标游戏'), 'ok', 3600);
  } catch (e) {
    toast('切换 DNS 接管范围失败：' + String(e?.message || e), 'error', 4200);
  }
}

export async function openVpnSettings(store) {
  if (isDemo) { toast('演示模式：真机上会打开系统 VPN 设置', 'info', 2400); return; }
  try {
    await api.openVpnSettings();
  } catch (e) {
    toast('打开系统设置失败：' + (e?.message || e), 'error');
  }
}
