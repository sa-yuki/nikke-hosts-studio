// 动作：状态刷新、检测启停、写入 / 加速 / 恢复 / 清空等异步流程。
// 所有写入都走 store.update / store.setState；store 订阅者（render 调度器）负责重绘。
import { toast } from '../core/ui/feedback.js';
import { api, isMobile } from '../core/runtime.js';

// 从引擎拉取最新本地状态（hosts / 推荐 / 备份 / IPv6 可用性），并同步检测设置
export async function refreshState(store, silent = true) {
  try {
    const st = await api.getState();
    const first = !store.state.st;
    store.setState((s) => {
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
    });
    if (!silent) toast('本地状态已刷新', 'ok', 1800);
    return st;
  } catch (e) {
    if (!silent) toast('刷新失败：' + (e.message || e), 'error');
    throw e;
  }
}

// 顶栏刷新按钮：转圈期间禁用重复点击
export async function doRefresh(store) {
  if (store.state.refreshing) return;
  store.update({ refreshing: true });
  try { await refreshState(store, true); } catch (_) { /* toast 已提示 */ } finally {
    store.update({ refreshing: false });
  }
}

// 开始检测：清空上一轮结果 → 调用引擎 → 结果按域名索引 → 刷新状态
export async function startScan(store) {
  if (store.state.scanning) return;
  const domains = [...store.state.scanReq.domains];
  if (!domains.length) { toast('请至少选择一个检测域名', 'warn'); return; }
  store.setState((s) => {
    s.scanning = true;
    s.cancelling = false;
    s.scan = null;
    s.results = {};
    s.resultOrder = [];
    s.target = null; s.assetInfo = null;
    s.expanded = new Set();
    s.selectedServer = null;
    s.log = [];
    s.action = null;
    s.progress = { percent: 0, message: '准备开始检测…', phase: '', domain: '' };
    if (s.page !== 'scan') s.page = 'scan';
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
      if (s.demoExpand && s.demoExpand.length) { s.expanded = new Set(s.demoExpand); s.demoExpand = null; }
      s.progress = { percent: 100, message: res.message || '检测完成', phase: 'done', domain: '' };
    });
    toast(
      res.recommended
        ? (isMobile ? '检测完成，推荐清单已更新 · 可前往推荐清单启用加速' : '检测完成，推荐清单已更新 · 前往推荐清单写入 hosts')
        : '检测完成，但本轮没有可用地址',
      res.recommended ? 'ok' : 'warn',
      res.recommended ? 8000 : 4200,
      res.recommended ? { label: isMobile ? '去推荐清单启用加速' : '去推荐清单修改 hosts', page: 'recommend' } : null,
    );
    try { await refreshState(store, true); } catch (_) {}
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
      toast('检测失败：' + msg, 'error');
    }
  }
}

export async function cancelScan(store) {
  if (store?.state?.cancelling) return;
  if (store) store.update({ cancelling: true });
  toast('正在取消检测…', 'info', 2000);
  try { await api.cancel(); } catch (_) { /* ignore */ }
  // 极短时间内“开始 → 取消”时，取消请求可能早于引擎登记取消函数；仍在检测就补发几次。
  for (let i = 0; i < 4 && store?.state?.scanning; i++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    if (!store.state.scanning) break;
    try { await api.cancel(); } catch (_) { /* ignore */ }
  }
}

// 移动端：启用加速（写入规则 + 快照 + 启动 / 热加载 VPN DNS 代理）
export async function runAccelAction(store, waitingTitle, fn, okTitle) {
  store.update({
    page: 'recommend',
    action: {
      page: 'recommend', status: 'running', title: waitingTitle,
      message: '如弹出系统 VPN 授权窗口，请点击「确定 / 允许」；启用后切回游戏即可。', log: [],
    },
  });
  try {
    const res = await fn();
    if (res && res.ok) {
      const msg = res.message || '加速已启用';
      store.update({ action: { page: 'recommend', status: 'ok', title: okTitle, message: msg, log: [] } });
      toast(msg, 'ok');
    } else {
      const msg = (res && res.message) || '加速未启动';
      store.update({ action: { page: 'recommend', status: 'warn', title: '加速未启用', message: msg, log: [] } });
      toast(msg, 'warn');
    }
  } catch (e) {
    const msg = String(e?.message || e || '未知错误');
    store.update({ action: { page: 'recommend', status: 'error', title: '启用加速失败', message: msg, log: [] } });
    toast('启用加速失败：' + msg, 'error');
  }
  try { await refreshState(store, true); } catch (_) { /* 保留 action 提示即可 */ }
}

// 桌面端：写入 / 恢复 / 清空 / 补入等需要管理员权限的操作，统一把结果写入 state.action 卡片
export async function runHostAction(store, page, waitingTitle, fn, okTitle, opts = {}) {
  store.update({
    page,
    action: { page, status: 'running', title: waitingTitle, message: opts.waitingMessage || '请在弹出的「用户账户控制」窗口点击【是】；如果没有弹窗，请检查任务栏。', log: [] },
  });
  try {
    const res = await fn();
    if (res.ok) {
      const ok = opts.okMessage || res.message || '完成';
      store.update({ action: { page, status: 'ok', title: okTitle, message: ok, log: res.log || [] } });
      toast(ok, 'ok');
    } else if (res.cancelled) {
      store.update({ action: { page, status: 'cancelled', title: '已取消授权', message: res.message || opts.cancelMessage || '没有做任何修改。', log: res.log || [] } });
      toast(res.message || opts.cancelMessage || '已取消授权，没有写入', 'warn');
    } else {
      store.update({ action: { page, status: 'warn', title: '操作未完成', message: res.message || '', log: res.log || [] } });
      toast(res.message || '操作未完成', 'warn');
    }
  } catch (e) {
    const msg = String(e?.message || e || '未知错误');
    store.update({ action: { page, status: 'error', title: '操作失败', message: msg, log: [] } });
    toast('操作失败：' + msg, 'error');
  }
  try { await refreshState(store, true); } catch (_) {}
  if (store.state.action?.status === 'ok' && opts.okToast) {
    toast(opts.okToast.text, 'ok', 6000, opts.okToast.action || null);
  }
  document.querySelector('.action-card')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// 地址体检：调用引擎检查默认地址与 hosts 现有记录
export async function runCheckDefaults(store) {
  if (store.state.defaultsBusy) return;
  store.setState((s) => {
    s.defaultsBusy = true;
    s.defaults = null;
    s.defaultsProgress = { percent: 0, message: '正在体检默认地址…' };
    s.log = [];
    s.action = null;
  });
  try {
    const res = await api.checkDefaults();
    store.update({ defaults: res });
    const needScan = !!(res.bad || res.dead || res.timeout);
    toast(
      needScan ? `${res.summary || '体检完成'} · 建议重新检测后到推荐清单写入 hosts` : `${res.summary || '体检完成'} · 下一步：前往推荐清单修改 hosts`,
      'ok', 6000,
      needScan ? { label: '去检测台重新检测', page: 'scan' } : { label: '去推荐清单修改 hosts', page: 'recommend' },
    );
  } catch (e) {
    store.setState((s) => { s.log.push('错误: ' + String(e?.message || e)); });
    toast('体检失败：' + (e?.message || e), 'error');
  } finally {
    store.update({ defaultsBusy: false });
  }
}
