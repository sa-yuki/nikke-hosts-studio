import { reactive, computed } from 'vue';
import type {
  ActionBannerState,
  ActionResult,
  BackupPreview,
  DesktopState,
  HostEntry,
  ModuleClientArtifact,
  ModuleClientID,
  ModuleSharePreview,
  ModuleShareSource,
  ProcessInfo,
  SharePreview,
  SharingTestResult,
} from '@/shared/types';
import { api, isMobile } from '@/shared/api';
import { CORE_DOMAINS } from '@/shared/constants/domains';
import { RATE_STATES } from '@/shared/selectors/network';
import { engineStore } from '@/shared/stores/engineStore';
import { pushToast } from '@/shared/composables/useToast';

export type DesktopPage = 'scan' | 'hosts' | 'network' | 'diagnostics' | 'settings';
export type HostsTab = 'recommend' | 'active' | 'backups';
export type NetworkTab = 'monitor' | 'sharing';
export type SharingMode = 'module' | 'dns';
export type DiagnosticsTab = 'defaults' | 'dns' | 'ipv6';

export type DesktopModalState =
  | null
  | { type: 'apply' }
  | { type: 'clearHosts' }
  | { type: 'restore'; name: string }
  | { type: 'backupPreview'; data: BackupPreview; tab: 'records' | 'raw' }
  | { type: 'applyMissing' }
  | { type: 'monitorProcess'; processes: ProcessInfo[] }
  | { type: 'sharingPreview'; preview: SharePreview; running: boolean }
  | { type: 'stopSharing' }
  | { type: 'confirmCloseApp' }
  | { type: 'moduleSharePreview'; preview: ModuleSharePreview; running: boolean };

const MODULE_CLIENT_KEY = 'nikke.moduleClientId';
const VALID_MODULE_CLIENTS: ReadonlySet<string> = new Set([
  'shadowrocket',
  'stash',
  'clash-profile',
  'clash-override',
  'surge',
  'loon',
  'egern',
]);

function readSavedModuleClient(): ModuleClientID {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(MODULE_CLIENT_KEY) : null;
    if (raw && VALID_MODULE_CLIENTS.has(raw)) return raw as ModuleClientID;
  } catch { /* ignore */ }
  return 'shadowrocket';
}

export const DESKTOP_NAV: Array<{
  group: 'core' | 'tools';
  id: DesktopPage;
  label: string;
  sub: string;
  icon: 'target' | 'server' | 'pulse' | 'wifi' | 'gear';
  title: string;
  desc: string;
}> = [
  { group: 'core', id: 'scan', label: '优选检测', sub: '扫描节点 · 抽屉调参', icon: 'target', title: '优选检测', desc: '并行解析 DNS 与 DoH · 校验 TLS 证书 · 实测延迟与下载吞吐' },
  { group: 'core', id: 'hosts', label: '规则与 hosts', sub: '推荐核对 · 生效 · 备份', icon: 'server', title: '规则与 hosts', desc: '核对推荐差异、查看生效 hosts 记录与历史备份恢复' },
  { group: 'tools', id: 'network', label: '监测与共享', sub: '实时网速 · 手机共享', icon: 'pulse', title: '监测与共享', desc: '观察游戏/启动器实时接收速度，并将加速规则共享给 iOS 代理软件或局域网设备' },
  { group: 'tools', id: 'diagnostics', label: '网络诊断', sub: '地址体检 · DNS · IPv6', icon: 'wifi', title: '网络诊断', desc: '默认地址体检、内置 DNS/DoH 连通性测试与 IPv6 出口/候选管理' },
  { group: 'tools', id: 'settings', label: '系统设置', sub: '测速路径 · 主题 · 目录', icon: 'gear', title: '系统设置', desc: 'cloud 测速路径缓存、界面主题、本地数据文件与关于' },
];

export function createDesktopStore() {
  const state = reactive({
    page: 'scan' as DesktopPage,
    hostsTab: 'recommend' as HostsTab,
    networkTab: 'monitor' as NetworkTab,
    sharingMode: 'module' as SharingMode,
    moduleClientId: readSavedModuleClient(),
    moduleSource: 'hosts' as ModuleShareSource,
    moduleIncludeDirect: true,
    moduleQrMode: 'client' as 'client' | 'landing',
    modulePreview: null as ModuleSharePreview | null,
    modulePreviewError: '',
    modulePreviewLoading: false,
    diagnosticsTab: 'defaults' as DiagnosticsTab,
    scanConfigOpen: false,
    selectedServer: null as string | null,
    expandedDomains: new Set<string>(),
    action: null as ActionBannerState | null,
    desktop: null as DesktopState | null,
    desktopError: '',
    monitorBusy: false,
    monitorStopping: false,
    sharingBusy: false,
    sharingStopping: false,
    sharingSource: 'hosts' as ModuleShareSource,
    sharingIncludeVirtual: false,
    sharingCustomUpstream: '',
    sharingTestBusy: false,
    sharingTestResult: null as SharingTestResult | null,
    moduleBusy: false,
    moduleStopping: false,
    monitorHistory: [] as Array<{ at: number; bps: number }>,
    desktopSample: 0,
    modal: null as DesktopModalState,
    previewBusy: null as string | null,
    previewSeq: 0,
  });

  const monitorRunning = computed(() => !!state.desktop?.monitor?.running);
  const sharingRunning = computed(() => !!state.desktop?.sharing?.running);
  const moduleRunning = computed(() => !!state.desktop?.moduleShare?.running);
  const anyServiceRunning = computed(() => monitorRunning.value || sharingRunning.value || moduleRunning.value);

  function setModuleClientId(id: ModuleClientID) {
    state.moduleClientId = id;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(MODULE_CLIENT_KEY, id);
    } catch { /* ignore */ }
  }

  function navTo(page: DesktopPage, sub?: { hostsTab?: HostsTab; networkTab?: NetworkTab; diagnosticsTab?: DiagnosticsTab; openConfig?: boolean }) {
    state.page = page;
    if (sub?.hostsTab) state.hostsTab = sub.hostsTab;
    if (sub?.networkTab) state.networkTab = sub.networkTab;
    if (sub?.diagnosticsTab) state.diagnosticsTab = sub.diagnosticsTab;
    if (sub?.openConfig !== undefined) state.scanConfigOpen = sub.openConfig;
  }

  function toggleExpandedDomain(domain: string) {
    const next = new Set(state.expandedDomains);
    if (next.has(domain)) next.delete(domain);
    else next.add(domain);
    state.expandedDomains = next;
  }

  function closeModal() {
    state.modal = null;
  }

  async function doRefresh() {
    if (engineStore.state.refreshing) return;
    engineStore.state.refreshing = true;
    try {
      await engineStore.refreshState(true);
      await refreshDesktop();
      if (state.page === 'network' && state.networkTab === 'sharing') {
        await loadModulePreview(true);
      }
      pushToast('状态已刷新', 'ok', 1600);
    } catch (e) {
      pushToast('刷新失败：' + (e instanceof Error ? e.message : String(e)), 'error');
    } finally {
      engineStore.state.refreshing = false;
    }
  }

  async function runScan() {
    state.scanConfigOpen = false;
    state.selectedServer = null;
    state.expandedDomains = new Set();
    state.action = null;
    state.page = 'scan';
    const res = await engineStore.startScan({
      completeMessage: (r) =>
        r.recommended
          ? '检测完成，推荐清单已更新 · 可前往「规则与 hosts」核对写入'
          : '检测完成，但本轮没有可用地址',
      onCompleteToastAction: (r) =>
        r.recommended
          ? { label: '去规则页写入 hosts', onClick: () => navTo('hosts', { hostsTab: 'recommend' }) }
          : null,
    });
    if (res && engineStore.state.demoExpand?.length) {
      state.expandedDomains = new Set(engineStore.state.demoExpand);
      engineStore.state.demoExpand = null;
    }
    return res;
  }

  async function runHostAction(
    targetPage: DesktopPage,
    waitingTitle: string,
    fn: () => Promise<ActionResult>,
    okTitle: string,
    opts: {
      hostsTab?: HostsTab;
      waitingMessage?: string;
      okMessage?: string;
      cancelMessage?: string;
      okToast?: { text: string; action?: { label: string; onClick: () => void } };
    } = {},
  ) {
    if (state.action?.status === 'running') {
      pushToast('已有 hosts 操作正在进行，请稍候', 'warn');
      return;
    }
    state.page = targetPage;
    if (opts.hostsTab) state.hostsTab = opts.hostsTab;
    state.action = {
      page: targetPage,
      status: 'running',
      title: waitingTitle,
      message: opts.waitingMessage || '请在弹出的「用户账户控制」窗口点击【是】；如果没有弹窗，请检查任务栏。',
      log: [],
    };
    try {
      const res = await fn();
      if (res.ok) {
        const msg = opts.okMessage || res.message || '完成';
        state.action = { page: targetPage, status: 'ok', title: okTitle, message: msg, log: res.log || [] };
        pushToast(msg, 'ok');
      } else if (res.cancelled) {
        const msg = res.message || opts.cancelMessage || '没有做任何修改。';
        state.action = { page: targetPage, status: 'cancelled', title: '已取消授权', message: msg, log: res.log || [] };
        pushToast(msg, 'warn');
      } else {
        state.action = { page: targetPage, status: 'warn', title: '操作未完成', message: res.message || '', log: res.log || [] };
        pushToast(res.message || '操作未完成', 'warn');
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e || '未知错误');
      state.action = { page: targetPage, status: 'error', title: '操作失败', message: msg, log: [] };
      pushToast('操作失败：' + msg, 'error');
    }
    try {
      await engineStore.refreshState(true);
      await refreshDesktop();
    } catch { /* ignore */ }
    if (state.action?.status === 'ok' && opts.okToast) {
      pushToast(opts.okToast.text, 'ok', 6000, opts.okToast.action || null);
    }
  }

  function openApplyModal() {
    const entries = engineStore.state.st?.entries || [];
    if (!entries.length) {
      pushToast('还没有可写入的推荐清单', 'warn');
      return;
    }
    state.modal = { type: 'apply' };
  }

  async function confirmApplyHosts() {
    const entries = engineStore.state.st?.entries || [];
    closeModal();
    await runHostAction('hosts', '正在请求管理员权限…', () => api.apply(entries), 'hosts 写入完成', {
      hostsTab: 'recommend',
    });
  }

  function openClearHostsModal() {
    const cur = engineStore.state.st?.current || [];
    if (!cur.length) {
      pushToast('hosts 中没有 NIKKE / 官方论坛记录', 'warn');
      return;
    }
    state.modal = { type: 'clearHosts' };
  }

  async function confirmClearHosts() {
    closeModal();
    await runHostAction('hosts', '正在请求管理员权限…', () => api.clearHosts(), 'NIKKE hosts 配置已清空', {
      hostsTab: 'active',
      waitingMessage: '请在弹出的「用户账户控制」窗口点击【是】；清空完成后会自动刷新 DNS 缓存。',
      cancelMessage: '你取消了授权，hosts 没有改动。',
      okToast: {
        text: '清空前的 hosts 已自动备份，可在「备份恢复」里找回',
        action: { label: '查看备份恢复', onClick: () => navTo('hosts', { hostsTab: 'backups' }) },
      },
    });
  }

  async function openBackupPreview(name: string) {
    if (!name) return;
    const seq = ++state.previewSeq;
    state.previewBusy = name;
    try {
      const data = await api.previewBackup(name);
      if (seq !== state.previewSeq) return;
      state.modal = { type: 'backupPreview', data, tab: 'records' };
    } catch (e) {
      if (seq === state.previewSeq) {
        pushToast('预览失败：' + (e instanceof Error ? e.message : String(e)), 'error');
      }
    } finally {
      if (seq === state.previewSeq) state.previewBusy = null;
    }
  }

  function openRestoreModal(name: string) {
    const exists = (engineStore.state.st?.backups || []).some((b) => b.name === name);
    if (!exists) {
      pushToast('备份不存在，请刷新', 'warn');
      return;
    }
    state.modal = { type: 'restore', name };
  }

  async function confirmRestore(name: string) {
    closeModal();
    await runHostAction('hosts', '正在请求管理员权限…', () => api.restore(name), 'hosts 已恢复', {
      hostsTab: 'backups',
    });
  }

  function openMissingModal() {
    if (!engineStore.state.defaults?.missing?.length) return;
    state.modal = { type: 'applyMissing' };
  }

  async function confirmApplyMissing(entries: HostEntry[]) {
    closeModal();
    await runHostAction('diagnostics', '正在请求管理员权限…', () => api.applyMapping(entries), '缺失记录已补入 hosts');
    if (state.action?.status === 'ok' && engineStore.state.defaults?.missing?.length) {
      const applied = new Set(entries.map((e) => `${e.domain}|${e.ip}`));
      engineStore.state.defaults = {
        ...engineStore.state.defaults,
        missing: engineStore.state.defaults.missing.filter((m) => !applied.has(`${m.domain}|${m.ip}`)),
      };
    }
  }

  async function runCheckDefaults() {
    state.action = null;
    await engineStore.runCheckDefaults({
      completeMessage: (res) => {
        const abnormal = !!(res.bad || res.dead || res.timeout);
        return abnormal
          ? `${res.summary || '体检完成'} · 建议重新检测后写入 hosts`
          : `${res.summary || '体检完成'} · 可前往「规则与 hosts」核对`;
      },
      onCompleteToastAction: (res) => {
        const abnormal = !!(res.bad || res.dead || res.timeout);
        return abnormal
          ? { label: '去优选检测', onClick: () => navTo('scan') }
          : { label: '去规则与 hosts', onClick: () => navTo('hosts', { hostsTab: 'recommend' }) };
      },
    });
  }

  // ---- Desktop background services (Real-time Monitor & LAN Sharing) ----
  let desktopRefreshSeq = 0;
  async function refreshDesktop() {
    if (isMobile || !api.getDesktopState) return;
    const seq = ++desktopRefreshSeq;
    try {
      const desktop = await api.getDesktopState();
      if (seq !== desktopRefreshSeq) return;
      state.desktop = desktop;
      state.desktopError = '';
      const m = desktop.monitor;
      if (m?.sampledAt && m.sampledAt !== state.desktopSample) {
        state.desktopSample = m.sampledAt;
        const bps = RATE_STATES.has(m.status) ? (m.totalBps || 0) : 0;
        state.monitorHistory = [...state.monitorHistory.slice(-59), { at: m.sampledAt, bps }];
      }
    } catch (e) {
      if (seq !== desktopRefreshSeq) return;
      state.desktopError = e instanceof Error ? e.message : String(e);
      if (state.desktop?.monitor) {
        state.desktop = {
          ...state.desktop,
          monitor: {
            ...state.desktop.monitor,
            status: 'stale',
            message: '无法刷新采样，本次读数已过期',
            rates: [],
            totalBps: null,
            gameBps: null,
            launcherBps: null,
            configuredBps: null,
            otherBps: null,
          },
        };
      }
    }
  }

  function startDesktopPolling(): () => void {
    if (isMobile) return () => {};
    let pending = false;
    let slowTick = 0;
    const tick = async () => {
      if (pending) return;
      pending = true;
      try { await refreshDesktop(); } finally { pending = false; }
    };
    const needsFastPoll = () => state.page === 'network' || monitorRunning.value;
    const needsSlowPoll = () => sharingRunning.value || moduleRunning.value;
    const shouldPoll = () => needsFastPoll() || needsSlowPoll();
    tick();
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (needsFastPoll()) {
        slowTick = 0;
        tick();
      } else if (needsSlowPoll()) {
        slowTick = (slowTick + 1) % 3;
        if (slowTick === 0) tick();
      }
    }, 1000);
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden && shouldPoll()) tick();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    return () => {
      clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }

  async function openMonitorConfig() {
    if (!api.getProcesses) return;
    try {
      const processes = await api.getProcesses();
      state.modal = { type: 'monitorProcess', processes };
    } catch (e) {
      pushToast(e instanceof Error ? e.message : String(e), 'error');
    }
  }

  async function startMonitor(selected: ProcessInfo[]) {
    if (!api.startMonitor || state.monitorBusy) return;
    if (!selected.length) {
      pushToast('请选择游戏或启动器进程', 'warn');
      return;
    }
    state.monitorBusy = true;
    closeModal();
    state.monitorHistory = [];
    state.desktopSample = 0;
    try {
      await api.startMonitor({ processes: selected });
      pushToast('实时监测已开启', 'ok');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : String(e), 'error', 6500);
    } finally {
      state.monitorBusy = false;
      await refreshDesktop();
    }
  }

  async function stopMonitor() {
    if (!api.stopMonitor || state.monitorStopping) return;
    state.monitorStopping = true;
    try {
      await api.stopMonitor();
      await refreshDesktop();
      pushToast('实时监测已停止', 'ok');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      state.monitorStopping = false;
    }
  }

  async function openSharingPreview(opts?: { source?: ModuleShareSource; includeVirtual?: boolean }) {
    if (!api.previewSharing || state.sharingBusy) return;
    if (opts?.source) state.sharingSource = opts.source;
    else if (sharingRunning.value && state.desktop?.sharing?.source) {
      state.sharingSource = state.desktop.sharing.source;
    }
    if (opts?.includeVirtual !== undefined) state.sharingIncludeVirtual = opts.includeVirtual;
    if (sharingRunning.value && state.desktop?.sharing?.customUpstream && opts === undefined) {
      state.sharingCustomUpstream = state.desktop.sharing.customUpstream.join(', ');
    }
    state.sharingBusy = true;
    try {
      const preview = await api.previewSharing({
        source: state.sharingSource,
        includeVirtual: state.sharingIncludeVirtual,
      });
      if (preview.source) state.sharingSource = preview.source;
      state.modal = { type: 'sharingPreview', preview, running: sharingRunning.value };
    } catch (e) {
      pushToast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      state.sharingBusy = false;
    }
  }

  function parseUpstreamInput(raw: string): string[] {
    return raw
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  async function confirmSharing(
    adapterId: string,
    previewId: string,
    running: boolean,
    opts?: { source?: ModuleShareSource; customUpstreamText?: string; includeVirtual?: boolean },
  ) {
    if (state.sharingBusy) return;
    state.sharingBusy = true;
    const source = opts?.source || state.sharingSource || 'hosts';
    const includeVirtual = opts?.includeVirtual ?? state.sharingIncludeVirtual;
    const customUpstreamText = opts?.customUpstreamText ?? state.sharingCustomUpstream;
    state.sharingCustomUpstream = customUpstreamText;
    const customUpstream = parseUpstreamInput(customUpstreamText);
    closeModal();
    state.sharingTestResult = null;
    try {
      if (running) {
        await api.updateSharing?.({
          previewId,
          source,
          customUpstream,
          includeVirtual,
        });
        pushToast('已确认规则更新', 'ok');
      } else {
        await api.startSharing?.({
          adapterId,
          previewId,
          source,
          customUpstream,
          includeVirtual,
        });
        pushToast('局域网 DNS 已开启，请按指引设置手机', 'ok');
      }
    } catch (e) {
      pushToast(e instanceof Error ? e.message : String(e), 'error', 6500);
    } finally {
      state.sharingBusy = false;
      await refreshDesktop();
    }
  }

  async function runSharingSelfTest() {
    if (!api.testSharing || state.sharingTestBusy) return;
    state.sharingTestBusy = true;
    try {
      const res = await api.testSharing();
      state.sharingTestResult = res;
      pushToast(res.message || (res.ok ? '连通性自测通过' : '连通性自测未通过'), res.ok ? 'ok' : 'warn', 5000);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      state.sharingTestResult = null;
      pushToast('连通性自测失败：' + msg, 'error');
    } finally {
      state.sharingTestBusy = false;
      await refreshDesktop();
    }
  }

  function requestStopSharing() {
    if (state.sharingStopping) return;
    const s = state.desktop?.sharing;
    if (!s?.running && s?.status !== 'starting' && !state.sharingBusy) {
      api.stopSharing?.().then(() => refreshDesktop()).catch((e) => pushToast(String(e?.message || e), 'error'));
      return;
    }
    state.modal = { type: 'stopSharing' };
  }

  async function confirmStopSharing() {
    if (!api.stopSharing || state.sharingStopping) return;
    state.sharingStopping = true;
    state.sharingTestResult = null;
    closeModal();
    try {
      await api.stopSharing();
      await refreshDesktop();
      pushToast('共享已停止，请确认手机 DNS 已恢复', 'ok');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      state.sharingStopping = false;
    }
  }

  function requestCloseApp() {
    const s = state.desktop?.sharing;
    if (s?.running || s?.status === 'starting') {
      state.modal = { type: 'confirmCloseApp' };
      return;
    }
    const rt = typeof window !== 'undefined' ? window.runtime : null;
    rt?.Quit?.();
  }

  async function confirmForceQuit() {
    closeModal();
    try {
      if (sharingRunning.value && api.stopSharing) {
        await api.stopSharing();
      }
    } catch { /* ignore and proceed to quit */ }
    if (api.forceQuit) {
      await api.forceQuit();
      return;
    }
    const rt = typeof window !== 'undefined' ? window.runtime : null;
    rt?.Quit?.();
  }

  let modulePreviewSeq = 0;
  async function loadModulePreview(silent = false) {
    if (isMobile || !api.previewModuleShare) return null;
    const seq = ++modulePreviewSeq;
    state.modulePreviewLoading = true;
    try {
      const preview = await api.previewModuleShare({
        source: state.moduleSource,
        includeDirectRules: state.moduleIncludeDirect,
      });
      if (seq !== modulePreviewSeq) return null;
      state.modulePreview = preview;
      state.modulePreviewError = '';
      return preview;
    } catch (e) {
      if (seq !== modulePreviewSeq) return null;
      const msg = e instanceof Error ? e.message : String(e);
      state.modulePreview = null;
      state.modulePreviewError = msg;
      if (!silent) pushToast(msg, 'warn');
      return null;
    } finally {
      if (seq === modulePreviewSeq) state.modulePreviewLoading = false;
    }
  }

  async function openModuleSharePreview() {
    if (!api.previewModuleShare || state.moduleBusy) return;
    const seq = ++modulePreviewSeq;
    state.moduleBusy = true;
    try {
      const preview = await api.previewModuleShare({
        source: state.moduleSource,
        includeDirectRules: state.moduleIncludeDirect,
      });
      if (seq !== modulePreviewSeq) return;
      state.modulePreview = preview;
      state.modulePreviewError = '';
      state.modal = { type: 'moduleSharePreview', preview, running: moduleRunning.value };
    } catch (e) {
      if (seq !== modulePreviewSeq) return;
      pushToast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      state.moduleBusy = false;
    }
  }

  async function confirmModuleShare(adapterId: string, preview: ModuleSharePreview, running: boolean) {
    if (state.moduleBusy) return;
    state.moduleBusy = true;
    closeModal();
    try {
      const req = {
        adapterId,
        previewId: preview.snapshot.id,
        source: preview.source,
        includeDirectRules: preview.includeDirectRules,
      };
      if (running) {
        await api.updateModuleShare?.(req);
        pushToast('已更新分发模块，手机可重新扫码或刷新模块', 'ok');
      } else {
        await api.startModuleShare?.(req);
        pushToast('扫码分发已开启，手机扫码导入后可随时关闭电脑', 'ok');
      }
    } catch (e) {
      pushToast(e instanceof Error ? e.message : String(e), 'error', 6500);
    } finally {
      state.moduleBusy = false;
      await refreshDesktop();
    }
  }

  async function stopModuleShare() {
    if (!api.stopModuleShare || state.moduleStopping) return;
    state.moduleStopping = true;
    try {
      await api.stopModuleShare();
      await refreshDesktop();
      pushToast('模块分发已停止（已导入的手机不受影响）', 'ok');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      state.moduleStopping = false;
    }
  }

  function downloadModuleFile(artifact: ModuleClientArtifact | null | undefined) {
    if (!artifact?.content) {
      pushToast('当前没有可导出的模块内容', 'warn');
      return;
    }
    try {
      const blob = new Blob([artifact.content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = artifact.filename || 'nikke-hosts.sgmodule';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      pushToast(`已导出 ${artifact.filename}`, 'ok');
    } catch (e) {
      pushToast('导出文件失败：' + (e instanceof Error ? e.message : String(e)), 'error');
    }
  }

  function applyDemoQuery(): URLSearchParams | null {
    if (typeof location === 'undefined') return null;
    const q = new URLSearchParams(location.search);
    if (q.get('fast') === '1') (window as unknown as { __demoFast?: boolean }).__demoFast = true;
    const page = q.get('page');
    if (page === 'scan') state.page = 'scan';
    else if (page === 'config') { state.page = 'scan'; state.scanConfigOpen = true; }
    else if (page === 'recommend') { state.page = 'hosts'; state.hostsTab = 'recommend'; }
    else if (page === 'hosts') { state.page = 'hosts'; state.hostsTab = 'active'; }
    else if (page === 'backups') { state.page = 'hosts'; state.hostsTab = 'backups'; }
    else if (page === 'network') {
      state.page = 'network';
      const ntab = q.get('ntab');
      if (ntab === 'sharing' || ntab === 'monitor') state.networkTab = ntab;
      const smode = q.get('smode');
      if (smode === 'module' || smode === 'dns') state.sharingMode = smode;
    } else if (page === 'defaults' || page === 'diagnostics') {
      state.page = 'diagnostics';
      const dtab = q.get('dtab');
      if (dtab === 'defaults' || dtab === 'dns' || dtab === 'ipv6') state.diagnosticsTab = dtab;
    } else if (page === 'settings') {
      state.page = 'settings';
    }
    const htab = q.get('htab');
    if (htab === 'recommend' || htab === 'active' || htab === 'backups') state.hostsTab = htab;
    if (q.get('speed') === '0') engineStore.state.scanReq.speed = false;
    const mode = q.get('mode');
    if (mode === 'auto' || mode === 'ipv4' || mode === 'ipv6' || mode === 'both') engineStore.state.scanReq.mode = mode;
    if (q.get('core') === '1') engineStore.state.scanReq.domains = new Set(CORE_DOMAINS);
    if (q.get('expand') === '1') engineStore.state.demoExpand = ['cloud.nikke-kr.com', 'nikke-kr.com'];
    return q;
  }

  return {
    state,
    monitorRunning,
    sharingRunning,
    moduleRunning,
    anyServiceRunning,
    navTo,
    setModuleClientId,
    toggleExpandedDomain,
    closeModal,
    doRefresh,
    runScan,
    runCheckDefaults,
    openApplyModal,
    confirmApplyHosts,
    openClearHostsModal,
    confirmClearHosts,
    openBackupPreview,
    openRestoreModal,
    confirmRestore,
    openMissingModal,
    confirmApplyMissing,
    refreshDesktop,
    startDesktopPolling,
    openMonitorConfig,
    startMonitor,
    stopMonitor,
    openSharingPreview,
    confirmSharing,
    runSharingSelfTest,
    requestStopSharing,
    confirmStopSharing,
    requestCloseApp,
    confirmForceQuit,
    loadModulePreview,
    openModuleSharePreview,
    confirmModuleShare,
    stopModuleShare,
    downloadModuleFile,
    applyDemoQuery,
  };
}

export const desktopStore = createDesktopStore();
