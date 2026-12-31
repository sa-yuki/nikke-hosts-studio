import { reactive, computed } from 'vue';
import type { DnsLogEntry, MobileState, RuleHistoryItem } from '@/shared/types';
import { api, isDemo } from '@/shared/api';
import { CORE_DOMAINS } from '@/shared/constants/domains';
import { entriesForAccel, pendingRuleCount } from '@/shared/selectors/mobile';
import { engineStore } from '@/shared/stores/engineStore';
import { pushToast } from '@/shared/composables/useToast';

export type MobilePage = 'home' | 'scan' | 'rules' | 'settings';
export type MobileSubPage = null | 'defaults' | 'ipv6' | 'speed' | 'dns';
export type MobileRulesTab = 'recommend' | 'active' | 'history';

export type MobileSheetState =
  | null
  | { type: 'scanConfig' }
  | { type: 'accel' }
  | { type: 'apply' }
  | { type: 'rollback'; id: string }
  | { type: 'candidate'; domain: string }
  | { type: 'dnslog' }
  | { type: 'scanlog'; source?: 'scan' | 'defaults' }
  | { type: 'applylog' };

export const MOBILE_SUB_TITLE: Record<Exclude<MobileSubPage, null>, string> = {
  defaults: '默认地址体检',
  ipv6: 'IPv6 出口与候选',
  speed: 'cloud 测速路径',
  dns: '内置 DNS 诊断',
};

export function createMobileStore() {
  const state = reactive({
    page: 'home' as MobilePage,
    subPage: null as MobileSubPage,
    rulesTab: 'recommend' as MobileRulesTab,
    booted: false,
    mobile: null as MobileState | null,
    mobileError: '',
    openServer: null as string | null,
    showRaw: false,
    history: {
      loading: false,
      loaded: false,
      list: [] as RuleHistoryItem[],
      max: 10,
    },
    dnsLogFull: null as DnsLogEntry[] | null,
    sheet: null as MobileSheetState,
    busy: null as { title: string; message: string } | null,
  });

  const pendingRules = computed(() => pendingRuleCount(engineStore.state.st, state.mobile));

  async function refreshAll(silent = true) {
    const [stRes, mobRes] = await Promise.allSettled([
      api.getState(),
      api.getMobileState ? api.getMobileState() : Promise.resolve(null),
    ]);
    if (stRes.status === 'rejected' && mobRes.status === 'rejected') {
      const msg = String(stRes.reason?.message || stRes.reason || '未知错误');
      if (!silent) pushToast('刷新失败：' + msg, 'error');
      throw stRes.reason;
    }
    if (stRes.status === 'fulfilled' && stRes.value) {
      engineStore.applyEngineState(stRes.value);
    }
    if (mobRes.status === 'fulfilled') {
      state.mobile = mobRes.value || null;
      state.mobileError = '';
    } else {
      state.mobileError = String(mobRes.reason?.message || mobRes.reason || '读取移动端状态失败');
    }
    state.booted = true;
  }

  function mobileStateSignature(m: MobileState | null): string {
    if (!m) return '';
    const v = m.vpn;
    const r = m.rules;
    const dns = m.dnsLog || [];
    const lastDns = dns.length ? dns[dns.length - 1] : null;
    const tail = m.applyLogTail || [];
    const lastTail = tail.length ? tail[tail.length - 1] : '';
    return [
      v?.running ? 1 : 0,
      v?.available ? 1 : 0,
      v?.perApp ? 1 : 0,
      v?.fullDevice ? 1 : 0,
      v?.privateDnsActive ? 1 : 0,
      v?.privateDnsServer || '',
      v?.ignoringBatteryOptimizations === false ? 0 : 1,
      v?.targetPackage || '',
      v?.startedAt || '',
      v?.message || '',
      r?.present ? 1 : 0,
      r?.mode || '',
      r?.generatedAt || '',
      r?.ruleCount || 0,
      r?.ipCount || 0,
      m.historyCount || 0,
      dns.length,
      lastDns ? `${lastDns.at}|${lastDns.domain}|${lastDns.qtype}|${lastDns.hit ? 1 : 0}|${lastDns.note || ''}` : '',
      tail.length,
      lastTail,
    ].join('\u001f');
  }

  let mobileRefreshSeq = 0;
  async function refreshMobile() {
    if (!api.getMobileState) return;
    const seq = ++mobileRefreshSeq;
    try {
      const next = await api.getMobileState();
      if (seq !== mobileRefreshSeq) return;
      if (mobileStateSignature(state.mobile) === mobileStateSignature(next)) return;
      state.mobile = next;
      state.mobileError = '';
    } catch { /* silent during polling */ }
  }

  async function doRefresh() {
    if (engineStore.state.refreshing) return;
    engineStore.state.refreshing = true;
    try {
      await refreshAll(true);
      if (state.page === 'rules' && state.rulesTab === 'history') await loadHistory(true);
      pushToast('状态已刷新', 'ok', 1500);
    } catch (e) {
      pushToast('刷新失败：' + (e instanceof Error ? e.message : String(e)), 'error');
    } finally {
      engineStore.state.refreshing = false;
    }
  }

  function navTo(page: MobilePage) {
    if (state.page === page && !state.subPage) {
      document.getElementById('m-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
      state.sheet = null;
    } else {
      state.page = page;
      state.subPage = null;
      state.sheet = null;
    }
    if (page === 'home' || page === 'rules') refreshMobile();
    if (page === 'rules' && state.rulesTab === 'history') loadHistory();
  }

  function openRules(tab: MobileRulesTab = 'recommend') {
    state.page = 'rules';
    state.subPage = null;
    state.sheet = null;
    state.rulesTab = tab;
    if (tab === 'history') loadHistory();
    refreshMobile();
  }

  function setRulesTab(tab: MobileRulesTab) {
    state.rulesTab = tab;
    if (tab === 'history') loadHistory();
  }

  function setSubPage(sub: MobileSubPage) {
    state.subPage = sub;
    state.sheet = null;
  }

  function openSheet(sheet: MobileSheetState) {
    state.sheet = sheet;
  }

  function closeSheet() {
    state.sheet = null;
  }

  function openAccelSheet() {
    const entries = entriesForAccel(engineStore.state.st, state.mobile);
    if (!entries.length) {
      pushToast('还没有可用的推荐清单，请先运行检测', 'warn');
      return;
    }
    state.sheet = { type: 'accel' };
  }

  function openDnsLog() {
    state.sheet = { type: 'dnslog' };
    state.dnsLogFull = null;
    loadDnsLogFull();
  }

  async function loadHistory(force = false) {
    if (!api.getRuleHistory) return;
    if (state.history.loading) return;
    if (state.history.loaded && !force) return;
    state.history.loading = true;
    try {
      const res = await api.getRuleHistory();
      state.history = {
        loading: false,
        loaded: true,
        list: res?.history || [],
        max: res?.max || 10,
      };
    } catch (e) {
      state.history.loading = false;
      state.history.loaded = true;
      pushToast('读取规则历史失败：' + (e instanceof Error ? e.message : String(e)), 'error');
    }
  }

  let dnsLogSeq = 0;
  async function loadDnsLogFull() {
    if (!api.getDnsLog) return;
    const seq = ++dnsLogSeq;
    try {
      const res = await api.getDnsLog();
      if (seq !== dnsLogSeq) return;
      state.dnsLogFull = res?.entries || [];
    } catch (e) {
      if (seq !== dnsLogSeq) return;
      state.dnsLogFull = [];
      pushToast('读取解析日志失败：' + (e instanceof Error ? e.message : String(e)), 'error');
    }
  }

  async function startScan() {
    state.sheet = null;
    state.subPage = null;
    state.page = 'scan';
    state.openServer = null;
    state.showRaw = false;
    return engineStore.startScan({
      completeMessage: (res) =>
        res.recommended ? '检测完成，推荐清单已更新' : '检测完成，但本轮没有可用地址',
      onCompleteToastAction: (res) =>
        res.recommended ? { label: '去规则页启用', onClick: () => openRules('recommend') } : null,
      afterRefresh: async () => { await refreshMobile(); },
    });
  }

  async function runAccelAction(saveOnly = false) {
    if (state.busy) return;
    const entries = entriesForAccel(engineStore.state.st, state.mobile);
    if (!entries.length) {
      pushToast('还没有可用的规则条目，请先运行检测', 'warn');
      return;
    }
    const mode = engineStore.state.st?.mode || engineStore.state.scanReq.mode || 'auto';
    state.sheet = null;
    state.busy = saveOnly
      ? { title: '正在保存规则…', message: '写入规则文件并生成历史快照' }
      : { title: '正在请求 VPN 授权…', message: '如弹出系统 VPN 授权窗口，请点击「确定 / 允许」' };
    let succeeded = false;
    try {
      const res = saveOnly
        ? await api.applyRules?.(entries, mode)
        : await api.startAccel?.(entries, mode);
      if (saveOnly) {
        if (res?.ok) {
          succeeded = true;
          pushToast(`${res.message || '规则已更新'}${res.reload ? ` · ${res.reload}` : ''}`, 'ok', 4200);
        } else {
          pushToast(res?.message || '规则未更新', 'warn', 4200);
        }
      } else if (res?.ok || (res && 'started' in res && res.started)) {
        succeeded = true;
        pushToast(res.message || '加速已启用', 'ok', 3400);
      } else {
        pushToast(res?.message || '加速未启动', 'warn', 4200);
      }
      if (succeeded) {
        state.history.loaded = false;
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e || '未知错误');
      pushToast((saveOnly ? '更新规则失败：' : '启用加速失败：') + msg, 'error', 4600);
    } finally {
      state.busy = null;
      try { await refreshAll(true); } catch { /* ignore */ }
      if (succeeded && state.page === 'rules' && state.rulesTab === 'history') {
        await loadHistory(true);
      }
    }
  }

  async function stopAccel() {
    if (state.busy || !api.stopAccel) return;
    state.busy = { title: '正在停止加速…', message: '' };
    try {
      const res = await api.stopAccel();
      pushToast(res?.message || '已停止加速', 'ok', 2200);
    } catch (e) {
      pushToast('停止失败：' + (e instanceof Error ? e.message : String(e)), 'error', 4200);
    } finally {
      state.busy = null;
      try { await refreshAll(true); } catch { /* ignore */ }
    }
  }

  async function rollback(id: string) {
    if (!id || state.busy || !api.rollbackRules) return;
    state.sheet = null;
    state.busy = { title: '正在回滚规则…', message: '如加速运行中会热加载新规则' };
    try {
      const res = await api.rollbackRules(id);
      pushToast(`${res?.message || '已回滚'}${res?.reload ? ` · ${res.reload}` : ''}`, 'ok', 3600);
      state.history.loaded = false;
      await loadHistory(true);
    } catch (e) {
      pushToast('回滚失败：' + (e instanceof Error ? e.message : String(e)), 'error', 4200);
    } finally {
      state.busy = null;
      try { await refreshAll(true); } catch { /* ignore */ }
    }
  }

  async function setDnsMode(fullDevice: boolean) {
    if (!api.setDnsMode) return;
    if (!!state.mobile?.vpn?.fullDevice === fullDevice) return;
    try {
      const res = await api.setDnsMode(fullDevice);
      if (res?.state) state.mobile = res.state;
      else await refreshMobile();
      pushToast(res?.message || (fullDevice ? '已切换为全机 DNS 模式' : '已切换为仅目标游戏'), 'ok', 3600);
    } catch (e) {
      pushToast('切换 DNS 接管范围失败：' + (e instanceof Error ? e.message : String(e)), 'error', 4200);
    }
  }

  async function openVpnSettings() {
    if (isDemo) {
      pushToast('演示模式：真机上会打开系统 VPN 设置', 'info', 2400);
      return;
    }
    try {
      await api.openVpnSettings?.();
    } catch (e) {
      pushToast('打开系统设置失败：' + (e instanceof Error ? e.message : String(e)), 'error');
    }
  }

  // Android hardware back handler priority: busy -> sheet/drawer -> subPage -> non-home tab -> exit
  function handleHardwareBack(): boolean {
    if (state.busy) return true;
    if (state.sheet) {
      closeSheet();
      return true;
    }
    if (state.subPage) {
      setSubPage(null);
      return true;
    }
    if (state.page !== 'home') {
      navTo('home');
      return true;
    }
    return false;
  }

  function startPolling(): () => void {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (engineStore.state.scanning || state.busy || state.sheet || engineStore.state.refreshing) return;
      const watching = state.page === 'home' || (state.page === 'rules' && state.rulesTab !== 'history');
      if (!watching || !state.mobile?.vpn?.running) return;
      refreshMobile();
    }, 4000);
    return () => clearInterval(timer);
  }

  function applyDemoQuery(): URLSearchParams | null {
    if (typeof location === 'undefined') return null;
    const q = new URLSearchParams(location.search);
    if (q.get('fast') === '1') (window as unknown as { __demoFast?: boolean }).__demoFast = true;
    const page = q.get('page');
    if (page === 'home' || page === 'scan' || page === 'rules' || page === 'settings') state.page = page;
    const sub = q.get('sub');
    if (sub === 'config') {
      state.page = 'scan';
      state.sheet = { type: 'scanConfig' };
    } else if (sub === 'defaults' || sub === 'ipv6' || sub === 'speed' || sub === 'dns') {
      state.page = 'settings';
      state.subPage = sub;
    }
    const rtab = q.get('rtab');
    if (rtab === 'recommend' || rtab === 'active' || rtab === 'history') state.rulesTab = rtab;
    if (q.get('speed') === '0') engineStore.state.scanReq.speed = false;
    const mode = q.get('mode');
    if (mode === 'auto' || mode === 'ipv4' || mode === 'ipv6' || mode === 'both') engineStore.state.scanReq.mode = mode;
    if (q.get('core') === '1') engineStore.state.scanReq.domains = new Set(CORE_DOMAINS);
    return q;
  }

  return {
    state,
    pendingRules,
    refreshAll,
    refreshMobile,
    doRefresh,
    navTo,
    openRules,
    setRulesTab,
    setSubPage,
    openSheet,
    closeSheet,
    openAccelSheet,
    openDnsLog,
    loadHistory,
    loadDnsLogFull,
    startScan,
    runAccelAction,
    stopAccel,
    rollback,
    setDnsMode,
    openVpnSettings,
    handleHardwareBack,
    startPolling,
    applyDemoQuery,
  };
}

export const mobileStore = createMobileStore();
