// 移动端入口：组合 store、渲染调度器、全局事件委托、引擎事件与状态轮询。
// 数据流：动作 / 事件 → store.update / setState → 订阅者（batched）→ render() 整页重绘；
// 检测中的高频事件（日志 / 进度）走就地 DOM 更新，不触发整页重绘。
import { createStore, batched } from '../core/store.js';
import { createMobileState } from './state.js';
import { themeMedia, themeQuery, initialThemePref, applyTheme, setTheme } from '../core/theme.js';
import { onEvent, isDemo, isMobile } from '../core/runtime.js';
import { CORE_DOMAINS } from '../core/constants.js';
import { toast } from '../core/ui/feedback.js';
import { logClass } from '../core/dom.js';
import { renderPage } from './views/index.js';
import { renderSheet } from './views/sheets.js';
import { topbarHTML, tabbarHTML, busyHTML } from './ui.js';
import * as actions from './actions.js';
import { addSeed, removeSeed, setSpeedPath, testDNS, testEgress, copyText } from '../actions/settings.js';

const store = createStore(createMobileState({
  theme: initialThemePref(),
  themeForcedByQuery: !!themeQuery(),
}));
// 环境标记：主题应用到原生窗口 / 系统栏时需要区分桌面 / 演示 / 移动端
store.env = { isDemo, isMobile };

const $ = (id) => document.getElementById(id);
let sheetCache = null;

/* ============================================================
   Render
   ============================================================ */

function setCachedHTML(el, html) {
  if (!el) return;
  if (el.__html === html) return;
  el.innerHTML = html;
  el.__html = html;
}

function syncTopbar() {
  const scroll = $('m-scroll');
  $('m-topbar')?.classList.toggle('is-scrolled', !!scroll && scroll.scrollTop > 6);
}

function render() {
  const state = store.state;
  const key = `${state.page}|${state.subPage || ''}|${state.page === 'rules' ? state.rulesTab : ''}`;
  const animate = state.renderedKey !== key;
  state.renderedKey = key;

  // 记住正在输入的控件，重绘后恢复（避免后台状态刷新把用户输入清掉）
  const active = document.activeElement;
  const focusSnap = active && active.id && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName)
    ? { id: active.id, value: active.value, start: active.selectionStart, end: active.selectionEnd }
    : null;

  setCachedHTML($('m-topbar'), topbarHTML(state));
  setCachedHTML($('m-tabbar'), tabbarHTML(state));

  const scroll = $('m-scroll');
  const prevTop = scroll ? scroll.scrollTop : 0;
  const view = $('m-view');
  if (view) {
    view.innerHTML = renderPage(state);
    view.classList.toggle('enter', animate);
    view.classList.toggle('slide', animate && !!state.subPage);
  }
  if (scroll) scroll.scrollTop = animate ? 0 : prevTop;

  const sheetRoot = $('m-sheet-root');
  if (sheetRoot) {
    const html = renderSheet(state);
    if (html !== sheetCache) {
      sheetRoot.innerHTML = html;
      sheetCache = html;
    }
  }
  setCachedHTML($('m-busy-root'), busyHTML(state.busy));

  if (focusSnap) {
    const el = document.getElementById(focusSnap.id);
    if (el && 'value' in el) {
      if (el.value !== focusSnap.value) el.value = focusSnap.value;
      try {
        el.focus({ preventScroll: true });
        if (focusSnap.start != null && typeof el.setSelectionRange === 'function') {
          el.setSelectionRange(focusSnap.start, focusSnap.end);
        }
      } catch (_) { /* ignore */ }
    }
  }

  syncTopbar();
  const logBody = $('m-sheet-log-body');
  if (logBody) logBody.scrollTop = logBody.scrollHeight;

  // 副作用：进入规则历史分段时按需加载快照
  if (state.page === 'rules' && state.rulesTab === 'history' && !state.history.loaded && !state.history.loading) {
    actions.loadHistory(store);
  }
}

const scheduleRender = batched(render);
store.subscribe(scheduleRender);

/* ============================================================
   Live updates（扫描进度 / 日志增量，不走整页重绘）
   ============================================================ */

function updateLive() {
  const p = store.state.progress || {};
  const pct = Math.max(0, Math.min(100, Math.round(p.percent || 0)));
  const bar = $('m-scan-bar');
  if (bar) bar.style.width = pct + '%';
  const pctEl = $('m-scan-pct');
  if (pctEl) pctEl.textContent = pct + '%';
  const msgEl = $('m-scan-msg');
  if (msgEl) msgEl.textContent = p.message || '…';
  const countEl = $('m-scan-count');
  if (countEl) countEl.textContent = p.total ? `${p.index || 0} / ${p.total}` : '';
  const core = document.querySelector('.m-radar.is-active .m-radar-core b');
  if (core) core.innerHTML = `${pct}<small>%</small>`;
}

function appendLogLine(text) {
  const hasText = !!String(text || '').trim();
  const preview = $('m-log-preview');
  if (preview && hasText) {
    const empty = preview.querySelector('.m-log-empty');
    if (empty) empty.remove();
    preview.classList.remove('is-empty');
    const el = document.createElement('div');
    el.className = 'm-log-line ' + logClass(text);
    el.textContent = text || ' ';
    preview.appendChild(el);
    while (preview.children.length > 4) preview.removeChild(preview.firstElementChild);
  }
  const count = $('m-log-count');
  if (count) count.textContent = `${store.state.log.length} 行`;
  const body = $('m-sheet-log-body');
  if (body) {
    const empty = body.querySelector('.m-log-empty');
    if (empty) empty.remove();
    const el = document.createElement('div');
    el.className = 'm-log-line ' + logClass(text);
    el.textContent = text || ' ';
    body.appendChild(el);
    body.scrollTop = body.scrollHeight;
    const sub = $('m-sheet-log-sub');
    if (sub) sub.textContent = `${store.state.log.length} 行 · 实时`;
    sheetCache = null;
  }
}

function bindEngineEvents() {
  onEvent('engine:log', (line) => {
    const text = typeof line === 'string' ? line : String(line ?? '');
    const s = store.state;
    s.log.push(text);
    if (s.log.length > 2000) s.log.splice(0, s.log.length - 2000);
    appendLogLine(text);
  });
  onEvent('engine:progress', (p) => {
    if (!p) return;
    const s = store.state;
    s.progress = { ...s.progress, ...p };
    updateLive();
  });
  onEvent('engine:domain', (info) => {
    if (!info || !info.domain) return;
    const s = store.state;
    if (!s.results[info.domain]) s.resultOrder.push(info.domain);
    s.results[info.domain] = info;
  });
  onEvent('engine:target', (payload) => {
    if (!payload) return;
    const s = store.state;
    s.target = payload.target || s.target;
    s.assetInfo = payload.assetInfo || s.assetInfo;
  });
}

/* ============================================================
   System bars / theme
   ============================================================ */

function syncSystemBars() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  try { window.NikkeNative?.setSystemBars?.(dark); } catch (_) { /* 旧版壳没有该方法 */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#0a0b10' : '#f4f5f9');
}

/* ============================================================
   Events
   ============================================================ */

const CLICK = {
  nav: (s, el) => actions.navTo(s, el.dataset.page),
  'open-rules': (s, el) => actions.openRules(s, el.dataset.tab || 'recommend'),
  'open-sub': (s, el) => actions.setSubPage(s, el.dataset.sub),
  'sub-back': (s) => actions.setSubPage(s, null),
  refresh: (s) => actions.doRefresh(s),
  theme: (s, el) => { setTheme(s, el.dataset.theme); syncSystemBars(); },

  'accel-open': (s) => actions.openAccelSheet(s),
  'accel-confirm': (s) => actions.runAccelAction(s, { saveOnly: false }),
  'rules-save-only': (s) => actions.runAccelAction(s, { saveOnly: true }),
  'accel-stop': (s) => actions.stopAccel(s),
  'apply-open': (s) => s.update({ sheet: { type: 'apply' } }),
  'apply-confirm': (s) => actions.runAccelAction(s, { saveOnly: true }),
  'rollback-open': (s, el) => s.update({ sheet: { type: 'rollback', id: el.dataset.id } }),
  'rollback-confirm': (s, el) => actions.rollback(s, el.dataset.id),

  'rules-tab': (s, el) => actions.setRulesTab(s, el.dataset.tab),
  'toggle-raw': (s) => s.update({ showRaw: !s.state.showRaw }),
  'toggle-server': (s, el) => s.update({ openServer: el.dataset.ip }),
  'open-candidates': (s, el) => s.update({ sheet: { type: 'candidate', domain: el.dataset.domain } }),
  'open-dnslog': (s) => { s.update({ sheet: { type: 'dnslog' }, dnsLogFull: null }); actions.loadDnsLogFull(s); },
  'dnslog-refresh': (s) => { s.update({ dnsLogFull: null }); actions.loadDnsLogFull(s); },
  'open-log': (s) => s.update({ sheet: { type: 'scanlog' } }),
  'open-applylog': (s) => s.update({ sheet: { type: 'applylog' } }),
  'sheet-close': (s) => actions.closeSheet(s),
  'sheet-mask': (s, el, e) => { if (e.target === el) actions.closeSheet(s); },

  start: (s) => actions.startScan(s),
  cancel: (s) => actions.cancelScan(s),
  mode: (s, el) => actions.saveMode(s, el.dataset.mode),
  depth: (s, el) => actions.setDepth(s, el.dataset.speed === '1'),
  'toggle-domain': (s, el) => actions.toggleDomain(s, el.dataset.domain),
  'toggle-region': (s, el) => actions.toggleRegion(s, el.dataset.group),
  'select-all': (s) => actions.selectDomains(s, 'all'),
  'select-core': (s) => actions.selectDomains(s, 'core'),
  'select-none': (s) => actions.selectDomains(s, 'none'),

  'toggle-builtin': (s) => s.update({ showBuiltin: !s.state.showBuiltin }),
  'add-seed': (s) => addSeed(s),
  'remove-seed': (s, el) => removeSeed(s, el.dataset.domain, el.dataset.ip),
  'set-speed': (s) => setSpeedPath(s, false),
  'clear-speed': (s) => setSpeedPath(s, true),
  'dns-tab': (s, el) => {
    const fam = el.dataset.family;
    s.state.dns.family = fam === 'doh' ? 'doh' : (Number(fam) === 6 ? 6 : 4);
    s.update({ dns: s.state.dns });
  },
  'test-dns': (s) => testDNS(s),
  'test-egress': (s) => testEgress(s),
  'open-vpn-settings': (s) => actions.openVpnSettings(s),
  'dns-mode': (s, el) => actions.setDnsMode(s, el.dataset.full === '1'),

  copy: (s, el) => { if (el.dataset.text) copyText(el.dataset.text); },
  'copy-log': (s, el) => {
    const body = document.getElementById(el.dataset.target);
    if (body) copyText(body.innerText || body.textContent || '', '日志已复制');
  },
};

function handleClick(e) {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const fn = CLICK[el.dataset.action];
  if (fn) fn(store, el, e);
}

function handleKeydown(e) {
  if (e.key === 'Escape' && store.state.sheet) actions.closeSheet(store);
  if (e.key === 'Enter' && e.target instanceof HTMLElement) {
    if (e.target.id === 'seed-ip') { e.preventDefault(); addSeed(store); }
    if (e.target.id === 'speed-path') { e.preventDefault(); setSpeedPath(store, false); }
  }
}

/* ============================================================
   Demo preview（浏览器里直接打开 mobile.html 时的查询参数）
   ============================================================ */

function applyDemoQuery() {
  if (!isDemo) return null;
  const q = new URLSearchParams(location.search);
  if (q.get('fast') === '1') window.__demoFast = true;
  const state = store.state;
  const page = q.get('page');
  if (page && ['home', 'scan', 'rules', 'settings'].includes(page)) state.page = page;
  const sub = q.get('sub');
  if (sub && ['config', 'ipv6', 'speed', 'dns'].includes(sub)) state.subPage = sub;
  const rtab = q.get('rtab');
  if (rtab && ['recommend', 'active', 'history'].includes(rtab)) state.rulesTab = rtab;
  if (q.get('speed') === '0') state.scanReq.speed = false;
  if (q.get('mode')) state.scanReq.mode = q.get('mode');
  if (q.get('core') === '1') state.scanReq.domains = new Set(CORE_DOMAINS);
  return q;
}

async function openDemoSheet(name) {
  if (name === 'accel') { actions.openAccelSheet(store); return; }
  if (name === 'apply') { store.update({ sheet: { type: 'apply' } }); return; }
  if (name === 'rollback') {
    if (!store.state.history.loaded) await actions.loadHistory(store, true);
    const list = store.state.history.list || [];
    const rules = store.state.mobile?.rules;
    const item = list.find((h) => !(rules?.present && h.generatedAt === rules.generatedAt && h.ruleCount === rules.ruleCount)) || list[0];
    if (item) store.update({ sheet: { type: 'rollback', id: item.id } });
    return;
  }
  if (name === 'candidate') {
    const domain = store.state.resultOrder?.[0] || store.state.st?.domains?.[0]?.domain;
    if (domain) store.update({ sheet: { type: 'candidate', domain } });
    return;
  }
  if (name === 'dnslog') { store.update({ sheet: { type: 'dnslog' }, dnsLogFull: null }); actions.loadDnsLogFull(store); return; }
  if (name === 'scanlog') { store.update({ sheet: { type: 'scanlog' } }); return; }
  if (name === 'applylog') { store.update({ sheet: { type: 'applylog' } }); return; }
}

function runDemoAuto(q) {
  const sheet = q.get('sheet');
  if (q.get('autoscan') === '1') {
    setTimeout(async () => {
      await actions.startScan(store);
      if (sheet) await openDemoSheet(sheet);
    }, 60);
    return;
  }
  if (sheet) setTimeout(() => { openDemoSheet(sheet); }, 80);
}

/* ============================================================
   Polling（仅在前台、加速运行中、首页 / 规则页时轻量刷新）
   ============================================================ */

function startPolling() {
  setInterval(() => {
    const s = store.state;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (s.scanning || s.busy || s.sheet || s.refreshing) return;
    const watching = s.page === 'home' || (s.page === 'rules' && s.rulesTab !== 'history');
    if (!watching || !s.mobile?.vpn?.running) return;
    actions.refreshMobile(store);
  }, 4000);
}

/* ============================================================
   Android 系统返回键：优先关闭弹层 → 退出子页 → 回到「加速」Tab；都处理不了返回 false 让原生退出
   ============================================================ */
window.__nikkeBack = () => {
  const s = store.state;
  if (s.busy) return true;
  if (s.sheet) { actions.closeSheet(store); return true; }
  if (s.subPage) { actions.setSubPage(store, null); return true; }
  if (s.page !== 'home') { actions.navTo(store, 'home'); return true; }
  return false;
};

/* ============================================================
   Boot
   ============================================================ */

async function init() {
  document.addEventListener('click', handleClick);
  document.addEventListener('keydown', handleKeydown);
  bindEngineEvents();

  applyTheme(store, store.state.theme);
  syncSystemBars();
  if (themeMedia) {
    const onSystemThemeChange = () => {
      const s = store.state;
      if (s.theme === 'auto' && !s.themeForcedByQuery) { applyTheme(store, 'auto'); syncSystemBars(); }
    };
    if (themeMedia.addEventListener) themeMedia.addEventListener('change', onSystemThemeChange);
    else if (themeMedia.addListener) themeMedia.addListener(onSystemThemeChange);
  }

  $('m-scroll')?.addEventListener('scroll', syncTopbar, { passive: true });

  try { await actions.refreshAll(store, { silent: true }); }
  catch (e) { toast('初始化失败：' + (e?.message || e), 'error'); }

  const q = applyDemoQuery();
  render();
  startPolling();
  if (isDemo && q) runDemoAuto(q);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const s = store.state;
    if (s.page === 'home' || s.page === 'rules') actions.refreshMobile(store);
  });
}

init();
