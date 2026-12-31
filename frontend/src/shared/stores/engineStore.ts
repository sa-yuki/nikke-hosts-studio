import { reactive, ref, shallowRef, triggerRef } from 'vue';
import type {
  DNSProbe,
  DefaultCheckResult,
  DnsFamily,
  DomainScanResult,
  EngineState,
  IPMode,
  ScanProgress,
  ScanResult,
  SeedTestResult,
  SpeedPathResult,
  SpeedTarget,
} from '../types';
import { CORE_DOMAINS, groupedDomains } from '../constants/domains';
import { api, onEvent } from '../api';
import { pushToast, type ToastAction } from '../composables/useToast';
import { logClass } from '../utils/format';

const MAX_LOG_LINES = 2000;

export interface LogEntry {
  id: number;
  text: string;
  cls: string;
}

export interface EngineStore {
  st: EngineState | null;
  refreshing: boolean;
  scanning: boolean;
  cancelling: boolean;
  scanReq: {
    mode: IPMode;
    speed: boolean;
    domains: Set<string>;
  };
  scan: ScanResult | null;
  results: Record<string, DomainScanResult>;
  resultOrder: string[];
  target: SpeedTarget | null;
  assetInfo: Record<string, unknown> | null;
  progress: ScanProgress;
  defaults: DefaultCheckResult | null;
  defaultsBusy: boolean;
  defaultsProgress: ScanProgress;
  dns: {
    family: DnsFamily;
    busy: boolean;
    results: Record<DnsFamily, DNSProbe[] | null>;
  };
  seed: {
    busy: boolean;
    result: SeedTestResult | null;
  };
  speed: {
    busy: boolean;
    result: SpeedPathResult | null;
  };
  egress: boolean | null;
  egressBusy: boolean;
  logLines: ReturnType<typeof shallowRef<string[]>>;
  demoExpand: string[] | null;
}

export type LogTarget = 'scan' | 'defaults';

export function createEngineStore() {
  const logLines = shallowRef<string[]>([]);
  const logEntries = shallowRef<LogEntry[]>([]);
  const logSeq = ref(0);
  const defaultsLogLines = shallowRef<string[]>([]);
  const defaultsLogEntries = shallowRef<LogEntry[]>([]);
  const defaultsLogSeq = ref(0);
  let nextLogId = 1;
  let scanLogFlushScheduled = false;
  let defaultsLogFlushScheduled = false;

  const state = reactive({
    st: null as EngineState | null,
    refreshing: false,
    scanning: false,
    cancelling: false,
    scanReq: {
      mode: 'auto' as IPMode,
      speed: true,
      domains: new Set<string>(),
    },
    scan: null as ScanResult | null,
    results: {} as Record<string, DomainScanResult>,
    resultOrder: [] as string[],
    target: null as SpeedTarget | null,
    assetInfo: null as Record<string, unknown> | null,
    progress: { percent: 0, message: '', phase: '', domain: '' } as ScanProgress,
    defaults: null as DefaultCheckResult | null,
    defaultsBusy: false,
    defaultsProgress: { percent: 0, message: '' } as ScanProgress,
    dns: {
      family: 4 as DnsFamily,
      busy: false,
      results: { 4: null, 6: null, doh: null } as Record<DnsFamily, DNSProbe[] | null>,
    },
    seed: {
      busy: false,
      result: null as SeedTestResult | null,
    },
    speed: {
      busy: false,
      result: null as SpeedPathResult | null,
    },
    egress: null as boolean | null,
    egressBusy: false,
    demoExpand: null as string[] | null,
  });

  function pushLog(line: string, target: LogTarget = 'scan') {
    const isDefaults = target === 'defaults';
    const targetRef = isDefaults ? defaultsLogLines : logLines;
    const entryRef = isDefaults ? defaultsLogEntries : logEntries;
    const seqRef = isDefaults ? defaultsLogSeq : logSeq;
    const arr = targetRef.value;
    const entries = entryRef.value;
    arr.push(line);
    entries.push({ id: nextLogId++, text: line, cls: logClass(line) });
    if (arr.length > MAX_LOG_LINES) {
      const drop = arr.length - MAX_LOG_LINES;
      arr.splice(0, drop);
      entries.splice(0, drop);
    }
    if (isDefaults) {
      if (!defaultsLogFlushScheduled) {
        defaultsLogFlushScheduled = true;
        queueMicrotask(() => {
          defaultsLogFlushScheduled = false;
          seqRef.value++;
          triggerRef(targetRef);
          triggerRef(entryRef);
        });
      }
    } else if (!scanLogFlushScheduled) {
      scanLogFlushScheduled = true;
      queueMicrotask(() => {
        scanLogFlushScheduled = false;
        seqRef.value++;
        triggerRef(targetRef);
        triggerRef(entryRef);
      });
    }
  }

  function clearLogs(target: LogTarget = 'scan') {
    if (target === 'defaults') {
      defaultsLogLines.value = [];
      defaultsLogEntries.value = [];
      defaultsLogSeq.value++;
    } else {
      logLines.value = [];
      logEntries.value = [];
      logSeq.value++;
    }
  }

  function applyEngineState(st: EngineState) {
    const first = !state.st;
    state.st = st;
    if (typeof st.ipv6Available === 'boolean') state.egress = st.ipv6Available;
    if (st.ipv6Available === false && state.dns.family === 6) state.dns.family = 4;
    if (first) {
      state.scanReq.mode = st.mode || 'auto';
      state.scanReq.domains = new Set((st.domains || []).map((d) => d.domain));
    } else if (!state.scanning) {
      state.scanReq.mode = st.mode || state.scanReq.mode;
    }
    if (st.ipv6Available === false && (state.scanReq.mode === 'ipv6' || state.scanReq.mode === 'both')) {
      state.scanReq.mode = 'ipv4';
    }
  }

  async function refreshState(silent = true): Promise<EngineState> {
    try {
      const st = await api.getState();
      applyEngineState(st);
      if (!silent) pushToast('本地状态已刷新', 'ok', 1800);
      return st;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!silent) pushToast('刷新失败：' + msg, 'error');
      throw e;
    }
  }

  async function saveMode(mode: IPMode) {
    if (state.scanning || state.scanReq.mode === mode) return;
    const prev = state.scanReq.mode;
    state.scanReq.mode = mode;
    try {
      await api.saveMode(mode);
      await refreshState(true);
    } catch (e) {
      state.scanReq.mode = prev;
      const msg = e instanceof Error ? e.message : String(e);
      pushToast('保存模式失败：' + msg, 'error');
    }
  }

  function setDepth(speed: boolean) {
    if (state.scanning) return;
    state.scanReq.speed = speed;
  }

  function toggleDomain(domain: string) {
    if (state.scanning || !domain) return;
    const next = new Set(state.scanReq.domains);
    if (next.has(domain)) next.delete(domain);
    else next.add(domain);
    state.scanReq.domains = next;
  }

  function toggleRegion(groupId: string) {
    if (state.scanning || !groupId) return;
    const g = groupedDomains(state.st?.domains || []).find((x) => x.id === groupId);
    if (!g) return;
    const next = new Set(state.scanReq.domains);
    const allOn = g.domains.every((d) => next.has(d.domain));
    for (const d of g.domains) {
      if (allOn) next.delete(d.domain);
      else next.add(d.domain);
    }
    state.scanReq.domains = next;
  }

  function selectDomains(kind: 'all' | 'core' | 'none') {
    if (state.scanning) return;
    const all = (state.st?.domains || []).map((d) => d.domain);
    if (kind === 'all') state.scanReq.domains = new Set(all);
    else if (kind === 'core') state.scanReq.domains = new Set(CORE_DOMAINS.filter((d) => all.includes(d)));
    else state.scanReq.domains = new Set();
  }

  async function startScan(opts?: {
    onBeforeStart?: () => void;
    onCompleteToastAction?: (res: ScanResult) => ToastAction | null;
    completeMessage?: (res: ScanResult) => string;
    afterRefresh?: () => Promise<void>;
  }): Promise<ScanResult | null> {
    if (state.scanning) return null;
    if (state.defaultsBusy) {
      pushToast('正在执行地址体检，请等待完成后再开始检测', 'warn');
      return null;
    }
    const domains = [...state.scanReq.domains];
    if (!domains.length) {
      pushToast('请至少选择一个检测域名', 'warn');
      return null;
    }
    state.scanning = true;
    state.cancelling = false;
    state.scan = null;
    state.results = {};
    state.resultOrder = [];
    state.target = null;
    state.assetInfo = null;
    state.progress = { percent: 0, message: '准备开始检测…', phase: '', domain: '' };
    clearLogs();
    opts?.onBeforeStart?.();

    try {
      const res = await api.scan({
        domains,
        mode: state.scanReq.mode,
        speed: state.scanReq.speed,
      });
      const nextResults: Record<string, DomainScanResult> = {};
      const nextOrder: string[] = [];
      for (const r of res.results || []) {
        nextResults[r.domain] = r;
        nextOrder.push(r.domain);
      }
      state.scan = res;
      state.results = nextResults;
      state.resultOrder = nextOrder;
      state.target = res.target || state.target;
      state.assetInfo = res.assetInfo || state.assetInfo;
      state.scanReq.mode = res.mode || state.scanReq.mode;
      state.scanning = false;
      state.cancelling = false;
      state.progress = { percent: 100, message: res.message || '检测完成', phase: 'done', domain: '' };

      const msg = opts?.completeMessage
        ? opts.completeMessage(res)
        : (res.recommended ? '检测完成，推荐清单已更新' : '检测完成，但本轮没有可用地址');
      const action = opts?.onCompleteToastAction ? opts.onCompleteToastAction(res) : null;
      pushToast(msg, res.recommended ? 'ok' : 'warn', res.recommended ? 6500 : 4200, action);
      try {
        await refreshState(true);
        await opts?.afterRefresh?.();
      } catch {
        /* keep result view */
      }
      return res;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e || '未知错误');
      state.scanning = false;
      state.cancelling = false;
      if (msg.includes('取消')) {
        state.progress = { percent: 0, message: '检测已取消', phase: '', domain: '' };
        pushToast('检测已取消', 'warn');
      } else {
        pushLog('错误: ' + msg);
        state.progress = { percent: 0, message: '检测失败：' + msg, phase: '', domain: '' };
        pushToast('检测失败：' + msg, 'error', 4600);
      }
      return null;
    }
  }

  async function cancelScan() {
    if (state.cancelling) return;
    state.cancelling = true;
    pushToast('正在取消检测…', 'info', 2000);
    try { await api.cancel(); } catch { /* ignore */ }
    for (let i = 0; i < 4 && state.scanning; i++) {
      await new Promise((r) => setTimeout(r, 200));
      if (!state.scanning) break;
      try { await api.cancel(); } catch { /* ignore */ }
    }
  }

  async function runCheckDefaults(opts?: {
    onCompleteToastAction?: (res: DefaultCheckResult) => ToastAction | null;
    completeMessage?: (res: DefaultCheckResult) => string;
  }): Promise<DefaultCheckResult | null> {
    if (state.defaultsBusy) return null;
    if (state.scanning) {
      pushToast('正在执行节点检测，请等待完成后再开始体检', 'warn');
      return null;
    }
    state.defaultsBusy = true;
    state.defaults = null;
    state.defaultsProgress = { percent: 0, message: '正在体检默认地址…' };
    clearLogs('defaults');
    try {
      const res = await api.checkDefaults();
      state.defaults = res;
      const msg = opts?.completeMessage
        ? opts.completeMessage(res)
        : (res.summary || '体检完成');
      const action = opts?.onCompleteToastAction ? opts.onCompleteToastAction(res) : null;
      pushToast(msg, 'ok', 6000, action);
      return res;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      pushLog('错误: ' + msg, 'defaults');
      pushToast('体检失败：' + msg, 'error');
      return null;
    } finally {
      state.defaultsBusy = false;
    }
  }

  async function addSeed(domain: string, rawIp: string): Promise<SeedTestResult | null> {
    if (state.seed.busy) return null;
    if (state.st?.ipv6Available === false) {
      pushToast('本机没有可用的 IPv6 出口，IPv6 候选功能已自动禁用', 'warn');
      return null;
    }
    const ip = rawIp.trim();
    if (!ip) {
      pushToast('请先填写 IPv6 地址', 'warn');
      return null;
    }
    state.seed.busy = true;
    state.seed.result = null;
    try {
      const res = await api.addV6Seed(domain, ip);
      state.seed.result = res;
      pushToast(
        res.usable ? '候选已测试，证书校验通过' : (res.tcpOk ? '候选已保存，但证书不可用' : '候选已保存，但 TCP 连不上'),
        res.usable ? 'ok' : 'warn',
      );
      try { await refreshState(true); } catch { /* ignore */ }
      return res;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      state.seed.result = { domain, ip, usable: false, tcpOk: false, message: msg };
      pushToast(msg, 'error');
      return null;
    } finally {
      state.seed.busy = false;
    }
  }

  async function removeSeed(domain: string, ip: string) {
    try {
      await api.removeV6Seed(domain, ip);
      pushToast('已移除手填候选', 'ok', 2000);
      await refreshState(true);
    } catch (e) {
      pushToast(e instanceof Error ? e.message : String(e), 'error');
    }
  }

  async function setSpeedPath(rawInput: string, clear = false): Promise<SpeedPathResult | null> {
    if (state.speed.busy) return null;
    const raw = clear ? '0' : rawInput.trim();
    if (!raw) {
      pushToast('请输入资源路径或完整 URL', 'warn');
      return null;
    }
    state.speed.busy = true;
    state.speed.result = null;
    try {
      const res = await api.setSpeedPath(raw);
      state.speed.result = res;
      pushToast(res.message || '已更新测速路径', res.action === 'set' ? 'ok' : 'info');
      try { await refreshState(true); } catch { /* ignore */ }
      return res;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      state.speed.result = { action: 'invalid', message: msg };
      pushToast(msg, 'error');
      return null;
    } finally {
      state.speed.busy = false;
    }
  }

  async function testDNS() {
    if (state.dns.busy) return;
    const family = state.dns.family;
    if (family === 6 && state.st?.ipv6Available === false) {
      pushToast('本机没有可用的 IPv6 出口，IPv6 DNS 诊断已自动禁用', 'warn');
      return;
    }
    state.dns.busy = true;
    try {
      const rows = family === 'doh' ? await api.testDOH() : await api.testDNS(family);
      state.dns.results[family] = rows || [];
      const ok = (rows || []).filter((p) => p.ok).length;
      const label = family === 'doh' ? 'DoH' : `IPv${family} DNS`;
      pushToast(`${label} 测试完成：${ok} / ${(rows || []).length} 台可用`, 'ok');
    } catch (e) {
      pushToast('DNS 测试失败：' + (e instanceof Error ? e.message : String(e)), 'error');
    } finally {
      state.dns.busy = false;
    }
  }

  async function testEgress() {
    if (state.egressBusy) return;
    state.egressBusy = true;
    try {
      const ok = await api.testIPv6Egress();
      state.egress = ok;
      try { await refreshState(true); } catch { /* ignore */ }
      pushToast(
        ok ? '本机 IPv6 出口可用，相关功能已启用' : '本机 IPv6 出口不可用，IPv6 相关检测与功能已自动禁用',
        ok ? 'ok' : 'warn',
      );
    } catch (e) {
      pushToast('探测失败：' + (e instanceof Error ? e.message : String(e)), 'error');
    } finally {
      state.egressBusy = false;
    }
  }

  function bindEngineEvents(): () => void {
    const offs = [
      onEvent<string>('engine:log', (line) => {
        pushLog(typeof line === 'string' ? line : String(line ?? ''), state.defaultsBusy ? 'defaults' : 'scan');
      }),
      onEvent<Partial<ScanProgress>>('engine:progress', (p) => {
        if (!p) return;
        if (state.defaultsBusy) {
          state.defaultsProgress = { ...state.defaultsProgress, ...p };
        } else {
          state.progress = { ...state.progress, ...p };
        }
      }),
      onEvent<DomainScanResult>('engine:domain', (info) => {
        if (!info || !info.domain) return;
        if (!state.results[info.domain]) state.resultOrder.push(info.domain);
        state.results[info.domain] = info;
      }),
      onEvent<{ target?: SpeedTarget; assetInfo?: Record<string, unknown> }>('engine:target', (payload) => {
        if (!payload) return;
        if (payload.target) state.target = payload.target;
        if (payload.assetInfo) state.assetInfo = payload.assetInfo;
      }),
    ];
    return () => { for (const off of offs) off(); };
  }

  return {
    state,
    logLines,
    logEntries,
    logSeq,
    defaultsLogLines,
    defaultsLogEntries,
    defaultsLogSeq,
    pushLog,
    clearLogs,
    applyEngineState,
    refreshState,
    saveMode,
    setDepth,
    toggleDomain,
    toggleRegion,
    selectDomains,
    startScan,
    cancelScan,
    runCheckDefaults,
    addSeed,
    removeSeed,
    setSpeedPath,
    testDNS,
    testEgress,
    bindEngineEvents,
  };
}

export const engineStore = createEngineStore();
