// 前端入口：组合 store、渲染调度器、全局事件与启动流程。
//
// 模块结构（轻量重构后）：
//   core/    常量、图标、DOM 辅助、选择器、store、初始 state、主题、外壳、反馈、通用组件
//   views/   7 个页面视图，均为 (state) => HTML 字符串 的纯渲染函数
//   actions/ 异步动作（workflow / settings）、弹窗层（modal / preview）、全局事件委托（events）
// 数据流：动作或事件 → store.update / store.setState → 订阅者（batched）→ render() 整页重绘。
// 检测进行中的高频事件（日志 / 进度 / 单域名结果）走就地 DOM 更新，不走整页重绘。
import { createStore, batched } from './core/store.js';
import { createInitialState } from './core/state.js';
import { CORE_DOMAINS } from './core/constants.js';
import { themeMedia, themeQuery, initialThemePref, applyTheme } from './core/theme.js';
import { renderTitlebar } from './core/icons.js';
import { renderSidebar, renderTopbar } from './core/shell.js';
import { VIEWS, renderPage } from './views/index.js';
import { toast } from './core/ui/feedback.js';
import { isDemo, isMobile } from './core/runtime.js';
import { refreshState, startScan, runCheckDefaults } from './actions/workflow.js';
import { bindEvents, bindEngineEvents, setRenderScheduler } from './actions/events.js';
import { openApplyModal, openRestoreModal } from './actions/modal.js';
import { openBackupPreview } from './actions/preview.js';

const store = createStore(createInitialState({
  theme: initialThemePref(),
  themeForcedByQuery: !!themeQuery(),
}));
// 环境标记：主题应用到原生窗口时需要区分桌面 / 演示 / 移动端
store.env = { isDemo, isMobile };

/* ============================================================
   Render
   ============================================================ */
function render() {
  const state = store.state;
  const animate = state.renderedPage !== state.page;
  state.renderedPage = state.page;
  renderSidebar(state);
  renderTopbar(state);
  const view = document.getElementById('view');
  const scroll = animate ? 0 : view.scrollTop;
  const groupScroll = document.querySelector('.domain-groups')?.scrollTop || 0;
  view.innerHTML = renderPage(state);
  view.firstElementChild?.classList.toggle('enter', animate);
  view.scrollTop = scroll;
  const nextGroups = document.querySelector('.domain-groups');
  if (nextGroups && groupScroll) nextGroups.scrollTop = groupScroll;
  scrollLogsBottom();
}

function scrollLogsBottom() {
  for (const id of ['log-body', 'apply-log-body']) {
    const el = document.getElementById(id);
    if (el) el.scrollTop = el.scrollHeight;
  }
}

// store 每次变更 → 微任务合并 → 整页重绘（同一轮事件循环里的多次 update 只重绘一次）
const scheduleRender = batched(render);
setRenderScheduler(scheduleRender);
store.subscribe(scheduleRender);

/* ============================================================
   Boot
   ============================================================ */
function applyDemoQuery() {
  const q = new URLSearchParams(location.search);
  if (q.get('fast') === '1') window.__demoFast = true;
  const state = store.state;
  const page = q.get('page');
  if (page && VIEWS[page]) state.page = page;
  if (q.get('speed') === '0') state.scanReq.speed = false;
  if (q.get('mode')) state.scanReq.mode = q.get('mode');
  if (q.get('core') === '1') state.scanReq.domains = new Set(CORE_DOMAINS);
  if (q.get('expand') === '1') state.demoExpand = ['cloud.nikke-kr.com', 'nikke-kr.com'];
  return q;
}

async function init() {
  renderTitlebar({ isDemo, isMobile });
  bindEvents(store);
  bindEngineEvents(store);
  applyTheme(store, store.state.theme);
  if (themeMedia) {
    const onSystemThemeChange = () => {
      const s = store.state;
      if (s.theme === 'auto' && !s.themeForcedByQuery) applyTheme(store, 'auto');
    };
    if (themeMedia.addEventListener) themeMedia.addEventListener('change', onSystemThemeChange);
    else if (themeMedia.addListener) themeMedia.addListener(onSystemThemeChange);
  }
  try { await refreshState(store, true); } catch (e) { toast('初始化失败：' + (e?.message || e), 'error'); }
  let q = null;
  if (isDemo) q = applyDemoQuery();
  render();
  if (isDemo && q) {
    if (q.get('autoscan') === '1') {
      setTimeout(() => startScan(store), 60);
    } else if (q.get('auto') === 'defaults') {
      setTimeout(() => runCheckDefaults(store), 60);
    } else if (q.get('modal') === 'apply') {
      setTimeout(() => openApplyModal(store), 60);
    } else if (q.get('modal') === 'restore') {
      setTimeout(() => openRestoreModal(store, store.state.st?.backups?.[0]?.name), 60);
    } else if (q.get('modal') === 'preview') {
      setTimeout(() => openBackupPreview(store, store.state.st?.backups?.[0]?.name), 60);
    }
  }
  if (isDemo && q && q.get('scroll')) {
    setTimeout(() => { const v = document.getElementById('view'); if (v) v.scrollTop = Number(q.get('scroll')) || 0; }, q.get('autoscan') ? 1800 : 400);
  }
}

init();
