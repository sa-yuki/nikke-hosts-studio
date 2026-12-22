// 全局事件委托：所有按钮 / 可点击元素通过 data-action 触发，这里把 action 分发到对应动作。
// 同时处理：扫描日志增量追加（engine:log）、进度实时刷新（engine:progress）、键盘快捷键。
import { logClass } from '../core/dom.js';
import { CORE_DOMAINS, groupedDomains } from '../core/constants.js';
import { setTheme } from '../core/theme.js';
import { winRuntime, winToggleMaximise } from '../core/icons.js';
import { toast } from '../core/ui/feedback.js';
import { api, onEvent, isMobile } from '../core/runtime.js';
import { VIEWS } from '../views/index.js';
import { refreshState, doRefresh, startScan, cancelScan, runCheckDefaults } from './workflow.js';
import { openApplyModal, openAccelModal, openClearHostsModal, openRestoreModal, openMissingModal, closeModal } from './modal.js';
import { openBackupPreview, openPreviewModal } from './preview.js';
import { addSeed, removeSeed, setSpeedPath, testDNS, testEgress, copyText } from './settings.js';

// 渲染调度器：由 app.js 在启动时注入，用于引擎事件在检测中就地触发重绘（替代原先的直接 render() 调用）
let scheduleRender = () => {};

export function setRenderScheduler(fn) {
  if (typeof fn === 'function') scheduleRender = fn;
}

export function changePage(store, page) {
  if (!VIEWS[page] || store.state.page === page) return;
  store.update({ page });
  const view = document.getElementById('view');
  if (view) view.scrollTop = 0;
}

// 检测日志增量追加到 #log-body（不重绘整页），并保持滚动到底部
export function appendLog(store, line) {
  const body = document.getElementById('log-body');
  if (!body) return;
  const empty = body.querySelector('.console-empty, .console-empty-state');
  if (empty) empty.remove();
  body.classList.remove('is-empty');
  const span = document.createElement('span');
  span.className = 'log-line ' + logClass(line);
  span.textContent = line || ' ';
  body.appendChild(span);
  const count = document.getElementById('log-count');
  if (count) count.textContent = `${store.state.log.length} 行`;
  body.scrollTop = body.scrollHeight;
}

// 进度条 / 百分比 / 进度文案 / 雷达中心数字的就地更新（不重绘整页）
export function updateLive(store) {
  const p = store.state.progress;
  const pct = Math.max(0, Math.min(100, Math.round(p.percent || 0)));
  const msg = p.message || '…';
  const bar = document.getElementById('scan-bar');
  if (bar) bar.style.width = pct + '%';
  const pctEl = document.getElementById('scan-pct');
  if (pctEl) pctEl.textContent = pct + '%';
  const msgEl = document.getElementById('scan-msg');
  if (msgEl) msgEl.textContent = msg;
  const radar = document.querySelector('.radar.is-active');
  if (radar) {
    const core = radar.querySelector('.radar-core b');
    if (core) core.innerHTML = `${pct}<small>%</small>`;
  }
}

// 引擎事件：日志 / 进度 / 单域名结果 / 目标样本信息
export function bindEngineEvents(store) {
  onEvent('engine:log', (line) => {
    const text = typeof line === 'string' ? line : String(line ?? '');
    const s = store.state;
    s.log.push(text);
    if (s.log.length > 2000) s.log.splice(0, s.log.length - 2000);
    if (s.page === 'scan' || s.page === 'defaults') appendLog(store, text);
  });
  onEvent('engine:progress', (p) => {
    if (!p) return;
    const s = store.state;
    s.progress = { ...s.progress, ...p };
    if (p.phase === 'defaults') s.defaultsProgress = { percent: p.percent || 0, message: p.message || '' };
    updateLive(store);
  });
  onEvent('engine:domain', (info) => {
    if (!info || !info.domain) return;
    const s = store.state;
    if (!s.results[info.domain]) s.resultOrder.push(info.domain);
    s.results[info.domain] = info;
    if (s.page === 'scan' && s.scanning) scheduleRender();
  });
  onEvent('engine:target', (payload) => {
    if (!payload) return;
    const s = store.state;
    s.target = payload.target || s.target;
    s.assetInfo = payload.assetInfo || s.assetInfo;
    if (s.page === 'scan' && s.scanning) scheduleRender();
  });
}

// 点击事件 → action 分发
function handleClick(store, e) {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  const s = store.state;
  switch (action) {
    case 'nav':
      changePage(store, el.dataset.page);
      break;
    case 'refresh':
      doRefresh(store);
      break;
    case 'mode':
      if (s.scanning) return;
      s.scanReq.mode = el.dataset.mode;
      store.update({ scanReq: s.scanReq });
      (async () => {
        try { await api.saveMode(store.state.scanReq.mode); await refreshState(store, true); } catch (err) { toast('保存模式失败：' + (err?.message || err), 'error'); }
      })();
      break;
    case 'depth':
      if (s.scanning) return;
      s.scanReq.speed = el.dataset.speed === '1';
      store.update({ scanReq: s.scanReq });
      break;
    case 'toggle-domain': {
      if (s.scanning) return;
      const d = el.dataset.domain;
      if (s.scanReq.domains.has(d)) s.scanReq.domains.delete(d); else s.scanReq.domains.add(d);
      store.update({ scanReq: s.scanReq });
      break;
    }
    case 'toggle-region': {
      if (s.scanning) return;
      const g = groupedDomains(s.st?.domains || []).find((x) => x.id === el.dataset.group);
      if (!g) return;
      const allOn = g.domains.every((d) => s.scanReq.domains.has(d.domain));
      for (const d of g.domains) {
        if (allOn) s.scanReq.domains.delete(d.domain);
        else s.scanReq.domains.add(d.domain);
      }
      store.update({ scanReq: s.scanReq });
      break;
    }
    case 'select-all':
      if (s.scanning) return;
      s.scanReq.domains = new Set((s.st?.domains || []).map((d) => d.domain));
      store.update({ scanReq: s.scanReq });
      break;
    case 'select-core':
      if (s.scanning) return;
      s.scanReq.domains = new Set(CORE_DOMAINS.filter((d) => (s.st?.domains || []).some((x) => x.domain === d)));
      store.update({ scanReq: s.scanReq });
      break;
    case 'select-none':
      if (s.scanning) return;
      s.scanReq.domains = new Set();
      store.update({ scanReq: s.scanReq });
      break;
    case 'start':
      startScan(store);
      break;
    case 'cancel':
      cancelScan(store);
      break;
    case 'select-server': {
      const ip = el.dataset.ip;
      if (!ip || s.selectedServer === ip) break;
      s.selectedServer = ip;
      s.expanded = new Set();
      store.update({ selectedServer: ip, expanded: s.expanded });
      break;
    }
    case 'toggle-cand': {
      const d = el.dataset.domain;
      if (s.expanded.has(d)) s.expanded.delete(d); else s.expanded.add(d);
      const open = s.expanded.has(d);
      const wrap = el.nextElementSibling;
      if (wrap && wrap.classList.contains('cand-wrap')) wrap.classList.toggle('open', open);
      el.closest('.srv-dom')?.classList.toggle('open', open);
      el.setAttribute('aria-expanded', open ? 'true' : 'false');
      break;
    }
    case 'apply-recommended':
      if (isMobile) openAccelModal(store); else openApplyModal(store);
      break;
    case 'restore':
      openRestoreModal(store, el.dataset.name);
      break;
    case 'clear-hosts':
      openClearHostsModal(store);
      break;
    case 'preview':
      openBackupPreview(store, el.dataset.name);
      break;
    case 'preview-tab':
      if (s.backupPreview) {
        s.previewTab = el.dataset.tab === 'raw' ? 'raw' : 'records';
        openPreviewModal(store);
      }
      break;
    case 'dismiss-action':
      store.update({ action: null });
      break;
    case 'theme':
      setTheme(store, el.dataset.theme);
      break;
    case 'win-min':
      winRuntime()?.WindowMinimise?.();
      break;
    case 'win-max':
      winToggleMaximise();
      break;
    case 'win-close':
      winRuntime()?.Quit?.();
      break;
    case 'check-defaults':
      runCheckDefaults(store);
      break;
    case 'apply-missing':
      openMissingModal(store);
      break;
    case 'add-seed':
      addSeed(store);
      break;
    case 'remove-seed':
      removeSeed(store, el.dataset.domain, el.dataset.ip);
      break;
    case 'set-speed':
      setSpeedPath(store, false);
      break;
    case 'clear-speed':
      setSpeedPath(store, true);
      break;
    case 'dns-tab': {
      const fam = el.dataset.family;
      s.dns.family = fam === 'doh' ? 'doh' : (Number(fam) === 6 ? 6 : 4);
      store.update({ dns: s.dns });
      break;
    }
    case 'settings-tab':
      store.update({ settingsTab: el.dataset.tab || 'ipv6' });
      break;
    case 'test-dns':
      testDNS(store);
      break;
    case 'test-egress':
      testEgress(store);
      break;
    case 'copy': {
      const text = el.dataset.text;
      if (text) copyText(text);
      break;
    }
    case 'copy-log': {
      const body = document.getElementById(el.dataset.target);
      if (body) copyText(body.innerText || body.textContent || '', '日志已复制');
      break;
    }
    case 'open-dir':
      (async () => {
        try { await api.openDataDir(); } catch (err) { toast('打开失败：' + (err?.message || err), 'error'); }
      })();
      break;
    case 'modal-mask':
      if (e.target === el) closeModal(store);
      break;
    case 'modal-close':
      closeModal(store);
      break;
    case 'modal-confirm': {
      const fn = s.modalConfirm;
      if (typeof fn === 'function') fn();
      break;
    }
    default:
      break;
  }
}

// 键盘：Escape 关闭弹窗；在表单输入框里回车提交
function handleKeydown(store, e) {
  if (e.key === 'Escape' && store.state.modalConfirm) closeModal(store);
  if (e.key === 'Enter' && e.target instanceof HTMLElement) {
    if (e.target.id === 'seed-ip') { e.preventDefault(); addSeed(store); }
    if (e.target.id === 'speed-path') { e.preventDefault(); setSpeedPath(store, false); }
  }
}

export function bindEvents(store) {
  document.addEventListener('click', (e) => handleClick(store, e));
  document.addEventListener('keydown', (e) => handleKeydown(store, e));
}
