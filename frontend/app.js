// NIKKE Hosts Studio · 前端主程序（原生 ES Modules，无构建步骤）
import { api, onEvent, isDemo } from './api.js';

/* ============================================================
   Icons
   ============================================================ */
const ICONS = {
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="3.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="3.5" cy="18" r="1" fill="currentColor" stroke="none"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="2"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13.5h4"/>',
  pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
  sliders: '<path d="M4 6h9M19 6h1M4 12h2M12 12h8M4 18h7M17 18h3"/><circle cx="16" cy="6" r="2.2"/><circle cx="9" cy="12" r="2.2"/><circle cx="14" cy="18" r="2.2"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.08a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.08a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z"/>',
  play: '<path d="M8 5.2v13.6L19 12 8 5.2z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.2" fill="currentColor" stroke="none"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.2M4.5 5.5V9H8M4 13a8 8 0 0 0 14.6 4.2M19.5 18.5V15H16"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="M8 12.4l2.8 2.8 5.4-5.8"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  alert: '<path d="M12 4l9 15.5H3L12 4z"/><path d="M12 10v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  zap: '<path d="M13 2.5L5 13.5h5.5L10 21.5l8-11h-5.5l.5-8z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/>',
  trash: '<path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M10 11v6M14 11v6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9.5l3 2.5-3 2.5M12.5 15H17"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  wifi: '<path d="M4 9.5a13 13 0 0 1 16 0M7.2 13a8.4 8.4 0 0 1 9.6 0M10.2 16.4a4 4 0 0 1 3.6 0M12 19.5h.01"/>',
  save: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  shutdown: '<path d="M12 3v8"/><path d="M6.5 6.5a8 8 0 1 0 11 0"/>',
  sparkles: '<path d="M12 3l1.7 5 5 1.7-5 1.7L12 16.4l-1.7-5-5-1.7 5-1.7L12 3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  shield: '<path d="M12 3l7 3v5.2c0 4.8-3 8-7 9.8-4-1.8-7-5-7-9.8V6l7-3z"/><path d="M8.6 12l2.4 2.4 4.4-5"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 12.5l9 5 9-5"/><path d="M3 17l9 5 9-5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4.2-4.2"/>',
  rocket: '<path d="M12 15l-3-3c1.5-4.5 4.5-7.5 9-9 .8 4.5-.8 8-4.5 10.5L12 15z"/><path d="M9 12l-4 1 2-4M12 15l-1 4 4-2"/><circle cx="14.5" cy="9.5" r="1.3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.5 1.5M17.1 17.1l1.5 1.5M18.6 5.4l-1.5 1.5M6.9 17.1l-1.5 1.5"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a7 7 0 1 0 10.5 10.5z"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  eye: '<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
};

function ico(name, size = 18, cls = '') {
  const d = ICONS[name] || '';
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
}

const LOGO = `<img class="brand-logo" src="logo.png" alt="" aria-hidden="true" draggable="false">`;

/* ---------- Win11 风格窗口标题栏（仅 Wails 桌面端启用，浏览器预览隐藏） ---------- */
const TB_ICONS = {
  min: '<path d="M3 8.5h10"/>',
  max: '<rect x="3.5" y="3.5" width="9" height="9" rx="1.5"/>',
  restore: '<rect x="3" y="5.5" width="7.5" height="7.5" rx="1.3"/><path d="M5.5 5.5V4a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1.5"/>',
  close: '<path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/>',
};
const tbSvg = (name) => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TB_ICONS[name]}</svg>`;
function winRuntime() {
  return (typeof window !== 'undefined' && window.runtime) ? window.runtime : null;
}
async function syncMaxBtn() {
  const btn = document.getElementById('tb-max');
  const rt = winRuntime();
  if (!btn || !rt?.WindowIsMaximised) return;
  let maxed = false;
  try { maxed = await rt.WindowIsMaximised(); } catch (_) { /* ignore */ }
  btn.innerHTML = tbSvg(maxed ? 'restore' : 'max');
  btn.title = maxed ? '向下还原' : '最大化';
  btn.setAttribute('aria-label', maxed ? '向下还原' : '最大化');
}
function winToggleMaximise() {
  winRuntime()?.WindowToggleMaximise?.();
  setTimeout(syncMaxBtn, 80);
}
function renderTitlebar() {
  if (isDemo) return;
  document.documentElement.classList.add('is-desktop');
  const el = document.getElementById('titlebar');
  if (!el) return;
  el.innerHTML = `
    <div class="tb-drag" id="tb-drag">
      <span class="tb-logo">${LOGO}</span>
      <span class="tb-title">NIKKE Hosts Studio</span>
      <span class="tb-sub">国际服 hosts 加速</span>
    </div>
    <div class="tb-actions">
      <button class="tb-btn" data-action="win-min" title="最小化" aria-label="最小化">${tbSvg('min')}</button>
      <button class="tb-btn" id="tb-max" data-action="win-max" title="最大化" aria-label="最大化">${tbSvg('max')}</button>
      <button class="tb-btn tb-close" data-action="win-close" title="关闭" aria-label="关闭">${tbSvg('close')}</button>
    </div>`;
  el.querySelector('#tb-drag')?.addEventListener('dblclick', winToggleMaximise);
  window.addEventListener('resize', syncMaxBtn);
  syncMaxBtn();
}

/* ============================================================
   Helpers
   ============================================================ */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtKbps = (k) => {
  if (k == null) return '—';
  if (k >= 1024) return `${(k / 1024).toFixed(1)} MB/s`;
  return `${k} KB/s`;
};
const fmtSize = (bytes) => (bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`);
const famBadge = (f) => `<span class="badge v${f === 6 ? 6 : 4}">IPv${f === 6 ? 6 : 4}</span>`;
const SOURCE_LABEL = { hosts: 'hosts', system_dns: '系统 DNS', seed: '内置 v4', v6seed: '手填 v6', dynamic_v6: '动态 v6', dynamic_v4: '动态 v4' };

function srcTags(sources) {
  return `<span class="src-tags">${(sources || []).map((s) => `<span class="src-tag ${s === 'hosts' ? 'hosts' : (s.startsWith('dynamic_v6') || s === 'v6seed' ? 'v6' : '')}">${esc(SOURCE_LABEL[s] || s)}</span>`).join('')}</span>`;
}
function certStateBadge(row) {
  const st = row.certState || row.cert;
  const text = row.certText || row.cert;
  if (st === 'ok' || text === 'OK') return '<span class="badge ok">证书 OK</span>';
  if (st === 'dead' || text === '不通') return '<span class="badge muted">不通</span>';
  if (st === 'timeout' || text === '超时') return '<span class="badge warn">证书超时</span>';
  if (st === 'mismatch' || text === '不符' || text === '域名不符') return `<span class="badge warn" title="${esc(row.certNote || '')}">证书不符</span>`;
  if (st === 'invalid' || st === '过期' || st === '不受信') return `<span class="badge bad" title="${esc(row.certNote || '')}">证书${esc(text === 'invalid' ? '无效' : text)}</span>`;
  return `<span class="badge bad" title="${esc(row.certNote || '')}">证书失败</span>`;
}
function latClass(ms) { if (ms == null) return 'bad'; if (ms < 50) return 'good'; if (ms < 120) return 'mid'; return ''; }
function logClass(line) {
  if (/^\s*$/.test(line)) return 'l-dim';
  if (/无可用|连不上|失败|不符|过期|不受信|错误|没有可用 IP/.test(line)) return 'l-err';
  if (/→ 选中|检测完成|已保存到|推荐 hosts 清单|通过证书校验|都正常/.test(line)) return 'l-good';
  if (/^\[\d+\/\d+\]|════/.test(line)) return 'l-title';
  if (/测速路径|参考信息|使用.*地址|官方启动器游戏版本|官方 CDN 清单/.test(line)) return 'l-accent';
  if (/注意|跳过|未找到|只找到|取消|参考样本/.test(line)) return 'l-warn';
  return '';
}

/* ============================================================
   Constants / state
   ============================================================ */
const NAV = [
  { id: 'scan', label: '检测台', sub: '扫描节点并生成推荐', icon: 'target', kicker: 'SCAN CONSOLE', title: '检测台', desc: '解析候选节点 · 校验 TLS 证书 · 实测延迟与下载吞吐' },
  { id: 'config', label: '检测设置', sub: '写入模式 · 深度 · 域名', icon: 'sliders', kicker: 'SCAN CONFIG', title: '检测设置', desc: '配置 IP 写入模式、检测深度与要探测的域名' },
  { id: 'recommend', label: '推荐清单', sub: '核对并写入 hosts', icon: 'list', kicker: 'RECOMMENDATIONS', title: '推荐清单', desc: '核对上次检测结果，一键写入系统 hosts' },
  { id: 'hosts', label: '当前 hosts', sub: '查看生效中的记录', icon: 'server', kicker: 'LIVE HOSTS', title: '当前 hosts', desc: 'hosts 文件中所有 NIKKE 相关记录与原始行' },
  { id: 'backups', label: '备份恢复', sub: '回滚到修改前', icon: 'archive', kicker: 'BACKUP & RESTORE', title: '备份与恢复', desc: '每次写入前自动备份，可随时恢复整个 hosts' },
  { id: 'defaults', label: '地址体检', sub: '检查默认与现有记录', icon: 'pulse', kicker: 'HEALTH CHECK', title: '默认地址体检', desc: '不依赖游戏日志，逐条检查延迟、证书与下载速度' },
  { id: 'settings', label: '高级设置', sub: 'IPv6 · 测速 · 诊断', icon: 'gear', kicker: 'ADVANCED', title: '高级设置', desc: 'IPv6 候选、cloud 测速路径、DNS 诊断与本地文件' },
];
const MODE_DESC = {
  auto: '每个域名在 IPv4 / IPv6 中只选实测最优的一个地址',
  ipv4: '只使用 IPv4 地址，跳过没有 IPv4 节点的域名',
  ipv6: '只使用 IPv6 地址，需要本机具备 IPv6 出口',
  both: '每个域名同时写入一行 IPv4 与一行 IPv6（Windows 通常优先走 IPv6）',
};
const MODE_LABEL = { auto: '自动', ipv4: '仅 IPv4', ipv6: '仅 IPv6', both: '双栈' };
const CORE_DOMAINS = ['nikke-jp.com', 'nikke-kr.com', 'nikke-en.com', 'cloud.nikke-kr.com', 'cos-dev.nikke-kr.com'];
const DOMAIN_GROUPS = [
  { id: 'core', label: '核心', sub: '主域名 · 资源下载' },
  { id: 'global', label: '国际服', sub: 'global 网关' },
  { id: 'jp', label: '日服', sub: 'jp 网关' },
  { id: 'us', label: '北美服', sub: 'us 网关' },
  { id: 'kr', label: '韩服', sub: 'kr 网关' },
  { id: 'sea', label: '东南亚服', sub: 'sea 网关' },
  { id: 'hmt', label: '港澳台服', sub: 'hmt 网关' },
];
const GROUP_BY_ROLE = {
  '主域名': 'core', '资源下载': 'core',
  '国际服网关': 'global', '日服网关': 'jp', '北美网关': 'us',
  '韩服网关': 'kr', '东南亚网关': 'sea', '港澳台网关': 'hmt',
};
function domainGroupId(d) {
  if (d.group) return d.group;
  if (GROUP_BY_ROLE[d.role]) return GROUP_BY_ROLE[d.role];
  const m = /^(global|jp|us|kr|sea|hmt)-/.exec(d.domain || '');
  return m ? m[1] : 'core';
}
function groupedDomains(domains) {
  const map = new Map(DOMAIN_GROUPS.map((g) => [g.id, { ...g, domains: [] }]));
  for (const d of domains || []) {
    const g = map.get(domainGroupId(d)) || map.get('core');
    g.domains.push(d);
  }
  return [...map.values()].filter((g) => g.domains.length);
}

/* ---------- theme: auto / light / dark ---------- */
const THEME_KEY = 'nikke.theme';
const THEME_MODES = ['auto', 'light', 'dark'];
const themeMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
function themeQuery() {
  try {
    const q = new URLSearchParams(location.search).get('theme');
    return (q === 'light' || q === 'dark' || q === 'auto') ? q : null;
  } catch (_) { return null; }
}
function initialThemePref() {
  const q = themeQuery();
  if (q) return q;
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === 'light' || v === 'dark' || v === 'auto') return v;
  } catch (_) { /* ignore */ }
  return 'auto';
}
function resolveTheme(pref) {
  if (pref === 'light' || pref === 'dark') return pref;
  return themeMedia && themeMedia.matches ? 'dark' : 'light';
}
function applyTheme(pref, persist = false) {
  if (!THEME_MODES.includes(pref)) pref = 'auto';
  state.theme = pref;
  const resolved = resolveTheme(pref);
  document.documentElement.setAttribute('data-theme', resolved);
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? 'dark' : 'light');
  if (persist) { try { localStorage.setItem(THEME_KEY, pref); } catch (_) { /* ignore */ } }
  document.querySelectorAll('[data-action="theme"]').forEach((b) => {
    const on = b.dataset.theme === pref;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  // 让原生窗口（无边框时的 DWM 边框/阴影与 WebView 控件主题）跟随应用主题
  if (!isDemo) {
    try {
      const rt = winRuntime();
      if (resolved === 'dark') rt?.WindowSetDarkTheme?.();
      else rt?.WindowSetLightTheme?.();
    } catch (_) { /* ignore */ }
  }
}
function setTheme(pref) {
  if (!THEME_MODES.includes(pref)) return;
  state.themeForcedByQuery = false;
  applyTheme(pref, true);
  const label = { auto: '跟随系统', light: '浅色', dark: '深色' }[pref];
  toast(`界面主题已切换为「${label}」`, 'info', 1800);
}

const state = {
  theme: initialThemePref(),
  themeForcedByQuery: !!themeQuery(),
  page: 'scan',
  renderedPage: null,
  st: null,
  refreshing: false,
  scanning: false,
  scanReq: { mode: 'auto', speed: true, domains: new Set() },
  scan: null,
  results: {},
  resultOrder: [],
  target: null,
  assetInfo: null,
  progress: { percent: 0, message: '', phase: '', domain: '' },
  log: [],
  action: null,
  defaults: null, defaultsBusy: false, defaultsProgress: { percent: 0, message: '' },
  settingsTab: 'ipv6',
  dns: { family: 4, busy: false, results: { 4: null, 6: null, doh: null } },
  seed: { busy: false, result: null },
  speed: { busy: false, result: null },
  egress: null, egressBusy: false,
  expanded: new Set(),
  selectedServer: null,
  modalConfirm: null,
  backupPreview: null,
  previewTab: 'records',
  previewSeq: 0,
  previewBusy: null,
};

/* ============================================================
   Shell: sidebar / topbar
   ============================================================ */
function renderSidebar() {
  const st = state.st;
  const counts = { recommend: st?.entries?.length || 0, backups: st?.backups?.length || 0 };
  const items = NAV.map((n) => {
    const badge = counts[n.id] ? `<span class="nav-badge">${counts[n.id]}</span>` : '';
    return `<button class="nav-item ${state.page === n.id ? 'active' : ''}" data-action="nav" data-page="${n.id}">
      <span class="nav-ico">${ico(n.icon, 17)}</span>
      <span class="nav-txt"><b>${n.label}</b><small>${n.sub}</small></span>${badge}
    </button>`;
  }).join('');
  const admin = st?.isAdmin
    ? `<span class="admin-chip on">${ico('shield', 12)} 管理员权限</span>`
    : `<span class="admin-chip off">${ico('lock', 12)} 普通权限 · 写入需 UAC</span>`;
  document.getElementById('sidebar').innerHTML = `
    <div class="brand">${LOGO}<div class="brand-text"><strong>HOSTS <em>STUDIO</em></strong><span>NIKKE 国际服加速</span></div></div>
    <div class="nav-label">工作区</div>
    <nav class="nav">${items}</nav>
    <div class="side-foot">
      ${isDemo ? `<div class="demo-flag">${ico('sparkles', 14)} 演示模式 · 模拟数据预览</div>` : ''}
      <div class="side-card">
        <div class="side-row"><span>权限</span>${admin}</div>
        <div class="side-row" style="align-items:center"><span>版本</span><b class="mono">v${esc(st?.version || '—')}</b></div>
        <div class="side-dir"><code title="${esc(st?.paths?.base || '')}">${esc(st?.paths?.base || '')}</code>
          <button class="mini-link" data-action="open-dir" title="打开数据目录">${ico('folder', 13)} 打开</button></div>
      </div>
    </div>`;
}

function recCompare() {
  const cur = state.st?.current || [];
  const rec = state.st?.entries || [];
  const curMap = new Map();
  for (const c of cur) { if (!curMap.has(c.domain)) curMap.set(c.domain, []); curMap.get(c.domain).push(c.ip); }
  const recMap = new Map();
  for (const e of rec) { if (!recMap.has(e.domain)) recMap.set(e.domain, []); recMap.get(e.domain).push(e.ip); }
  const out = new Map();
  for (const [d, ips] of recMap) {
    const have = curMap.get(d) || [];
    if (!have.length) out.set(d, 'missing');
    else if ([...ips].sort().join(',') === [...have].sort().join(',')) out.set(d, 'same');
    else out.set(d, 'diff');
  }
  return out;
}

// 把 [{domain, ip, ...}] 按服务器 IP 归组，域名跟随服务器集中展示
function groupByIP(entries) {
  const map = new Map();
  for (const e of entries) {
    if (!e || !e.ip) continue;
    if (!map.has(e.ip)) map.set(e.ip, { ip: e.ip, family: e.family || (e.ip.includes(':') ? 6 : 4), entries: [], domains: [] });
    const g = map.get(e.ip);
    g.entries.push(e);
    if (!g.domains.includes(e.domain)) g.domains.push(e.domain);
  }
  return [...map.values()];
}

function currentIPsOf(domain) {
  return [...new Set((state.st?.current || []).filter((c) => c.domain === domain).map((c) => c.ip))];
}

// 推荐清单 / hosts 页：从最近一次检测结果里取该服务器组的实测表现
function groupLivePerf(g) {
  const rows = [];
  for (const e of g.entries) {
    const row = state.results[e.domain]?.rows?.find((r) => r.ip === e.ip);
    if (row) rows.push(row);
  }
  if (!rows.length) return '';
  const out = [];
  const ms = rows.map((r) => r.ms).filter((v) => v != null);
  if (ms.length) {
    const lo = Math.min(...ms), hi = Math.max(...ms);
    out.push(`<span class="badge muted">${lo === hi ? `${lo} ms` : `${lo}–${hi} ms`}</span>`);
  }
  const sp = rows.find((r) => r.multiKbps || r.kbps);
  if (sp && sp.multiKbps) out.push(`<span class="chip-speed">${sp.multiThreads || 4} 线程 ${fmtKbps(sp.multiKbps)}</span>`);
  if (sp && sp.kbps) out.push(`<span class="chip-speed">单线程 ${fmtKbps(sp.kbps)}</span>`);
  return out.join('');
}

function hostsStatus() {
  const st = state.st;
  if (!st) return { cls: '', text: '读取状态中…' };
  const cur = st.current || [];
  const rec = st.entries || [];
  if (!st.hostsExists) return { cls: 'warn', text: '找不到 hosts 文件' };
  if (!cur.length) return { cls: 'warn', text: 'hosts 尚未配置 NIKKE 记录' };
  if (rec.length) {
    const cmp = recCompare();
    const diff = [...cmp.values()].filter((v) => v !== 'same').length;
    if (!diff) return { cls: 'ok', text: `hosts 已与推荐同步 · ${cur.length} 条记录` };
    return { cls: 'warn', text: `hosts 与推荐有 ${diff} 个域名差异` };
  }
  return { cls: 'info', text: `hosts 生效中 · ${cur.length} 条记录` };
}

function renderTopbar() {
  const meta = NAV.find((n) => n.id === state.page) || NAV[0];
  const hs = hostsStatus();
  document.getElementById('topbar').innerHTML = `
    <div class="topbar-left">
      <div class="page-kicker">${meta.kicker}</div>
      <h1>${meta.title}</h1>
      <div class="page-sub">${meta.desc}</div>
    </div>
    <div class="top-actions">
      <span class="status-pill ${hs.cls}"><span class="dot"></span>${esc(hs.text)}</span>
      <div class="theme-switch" role="group" aria-label="界面主题">
        <button class="theme-btn ${state.theme === 'auto' ? 'active' : ''}" data-action="theme" data-theme="auto" title="主题：跟随系统" aria-label="跟随系统主题" aria-pressed="${state.theme === 'auto' ? 'true' : 'false'}">${ico('monitor', 15)}</button>
        <button class="theme-btn ${state.theme === 'light' ? 'active' : ''}" data-action="theme" data-theme="light" title="主题：浅色" aria-label="浅色主题" aria-pressed="${state.theme === 'light' ? 'true' : 'false'}">${ico('sun', 15)}</button>
        <button class="theme-btn ${state.theme === 'dark' ? 'active' : ''}" data-action="theme" data-theme="dark" title="主题：深色" aria-label="深色主题" aria-pressed="${state.theme === 'dark' ? 'true' : 'false'}">${ico('moon', 15)}</button>
      </div>
      <button class="icon-btn ${state.refreshing ? 'spinning' : ''}" data-action="refresh" title="刷新本地状态">${ico('refresh', 17)}</button>
    </div>`;
}

/* ============================================================
   Shared components（统一版式语法：Lead 导语 + Card 内容卡 + Console 日志）
   ============================================================ */

// 页面导语区：每个页面顶部唯一的「Lead」。
// tone = 'anchor' 表示渐变操作区（待执行/运行中）；其余为白底状态条（ok / warn / info / bad）。
function leadHTML({ tone = 'anchor', icon = 'info', kicker = '', title = '', sub = '', meta = '', visual = '', actions = '', foot = '', cls = '' }) {
  const toneCls = tone === 'anchor' ? 'lead-anchor' : `lead-status ${tone}`;
  return `<section class="lead ${toneCls}${cls ? ` ${cls}` : ''}">
    <div class="lead-ico">${ico(icon, 22)}</div>
    <div class="lead-copy">
      ${kicker ? `<div class="lead-kicker">${kicker}</div>` : ''}
      <h2 class="lead-title">${title}</h2>
      ${sub ? `<p class="lead-sub">${sub}</p>` : ''}
      ${meta ? `<div class="lead-meta">${meta}</div>` : ''}
    </div>
    ${visual ? `<div class="lead-visual">${visual}</div>` : ''}
    ${actions ? `<div class="lead-actions">${actions}</div>` : ''}
    ${foot ? `<div class="lead-foot">${foot}</div>` : ''}
  </section>`;
}

// 统一的卡片标题栏：图标 + 标题 + 说明 + 右侧操作
function cardHeadHTML({ icon = '', title = '', sub = '', actions = '' }) {
  return `<div class="card-head">
    <div class="card-head-main">
      ${icon ? `<span class="card-ico">${ico(icon, 16)}</span>` : ''}
      <div class="card-head-copy">
        <div class="card-title">${title}</div>
        ${sub ? `<div class="card-sub">${sub}</div>` : ''}
      </div>
    </div>
    ${actions ? `<div class="card-actions">${actions}</div>` : ''}
  </div>`;
}

// 状态条里的数字胶囊：<b>数值</b> 标签
function leadStatHTML(value, label) {
  return `<span class="lead-stat"><b>${esc(value)}</b>${esc(label)}</span>`;
}

function consoleHTML(lines, { id = 'log-body', title = 'engine · 实时日志', countId = 'log-count', cls = '', empty = '' } = {}) {
  const hasLines = !!(lines && lines.length);
  const body = hasLines
    ? lines.map((l) => `<span class="log-line ${logClass(l)}">${esc(l) || ' '}</span>`).join('')
    : (empty || '<span class="console-empty">等待任务开始…</span>');
  return `<section class="console ${cls}">
    <div class="console-head">
      <span class="console-dots"><i></i><i></i><i></i></span>
      <span class="console-title">${ico('terminal', 14)} ${esc(title)}</span>
      <div class="console-tools">
        <span class="console-count" id="${countId}">${(lines || []).length} 行</span>
        <button class="link-btn" data-action="copy-log" data-target="${id}">${ico('copy', 13)} 复制</button>
      </div>
    </div>
    <div class="console-body${hasLines ? '' : ' is-empty'}" id="${id}">${body}</div>
  </section>`;
}

function actionCardHTML() {
  const a = state.action;
  if (!a || a.page !== state.page) return '';
  const iconHtml = a.status === 'running' ? '<span class="spinner"></span>' : ico(a.status === 'ok' ? 'checkCircle' : a.status === 'error' ? 'x' : a.status === 'cancelled' ? 'x' : 'alert', 19);
  return `<div class="action-card card ${a.status}">
    <div class="action-head">
      <div class="action-ico">${iconHtml}</div>
      <div class="action-copy"><div class="action-title">${esc(a.title)}</div><div class="action-msg">${esc(a.message || '')}</div></div>
      ${a.status !== 'running' ? `<button class="icon-btn" data-action="dismiss-action" title="关闭">${ico('x', 15)}</button>` : ''}
    </div>
    ${a.log && a.log.length ? `<div class="action-log">${esc(a.log.join('\n'))}</div>` : ''}
  </div>`;
}

function radarHTML(active, percent, done) {
  const pct = Math.max(0, Math.min(100, Math.round(percent || 0)));
  const core = active ? `${pct}<small>%</small>` : (done ? '完成' : '就绪');
  const label = active ? 'SCANNING' : (done ? 'COMPLETE' : 'STANDBY');
  return `<div class="radar ${active ? 'is-active' : ''}">
    <span class="radar-ring r1"></span><span class="radar-ring r2"></span><span class="radar-ring r3"></span>
    <span class="radar-cross"></span><span class="radar-sweep"></span>
    <span class="radar-dot d1"></span><span class="radar-dot d2"></span><span class="radar-dot d3"></span><span class="radar-dot d4"></span>
    <div class="radar-core"><b>${core}</b><span>${label}</span></div>
  </div>`;
}

/* ============================================================
   View: scan
   ============================================================ */
function scanView() {
  const st = state.st;
  const v6On = st?.ipv6Available !== false;
  const domains = st?.domains || [];
  const mode = state.scanReq.mode;
  const speed = state.scanReq.speed;
  const scanning = state.scanning;
  const selected = state.scanReq.domains;
  const pct = scanning ? Math.round(state.progress.percent || 0) : 0;
  const done = !!state.scan && !scanning;
  // 检测完成后切换为「结果视图」：顶部状态条 + 服务器工作台
  if (done && state.scan) return scanResultView(state.scan);

  const msg = scanning ? (state.progress.message || '准备中…') : '准备就绪：确认检测设置后点击「开始检测」';
  const configSummary = `${MODE_LABEL[mode]} · ${speed ? '完整检测' : '快速检测'} · ${selected.size}/${domains.length} 个域名`;
  const runBtn = scanning
    ? `<button class="btn btn-lg btn-on-anchor is-danger" data-action="cancel">${ico('stop', 16)} 取消检测</button>`
    : `<button class="btn btn-lg btn-on-anchor" data-action="start" ${selected.size ? '' : 'disabled'}>${ico('play', 16)} 开始检测</button>`;

  const meta = `
    <span class="lead-chip">${ico('globe', 13)} ${domains.length} 个游戏域名</span>
    <span class="lead-chip">${ico('shield', 13)} 证书链 · 域名 · 有效期</span>
    <span class="lead-chip">${ico('zap', 13)} 真实补包分片测速</span>
    <span class="lead-chip">${ico('layers', 13)} ${v6On ? 'IPv4 / IPv6 双栈' : 'IPv4 · IPv6 已禁用'}</span>
    <span class="lead-config">${ico('sliders', 13)} 当前设置：<b>${esc(configSummary)}</b>
      <button class="lead-link" data-action="nav" data-page="config">修改检测设置 ${ico('arrowRight', 12)}</button>
    </span>`;

  const visual = `${radarHTML(scanning, state.progress.percent, done)}
    <span class="lead-visual-note">${ico(scanning ? 'wifi' : 'checkCircle', 13)} ${scanning ? '正在并行探测节点…' : '等待开始检测'}</span>`;

  const foot = `${runBtn}
    <div class="run-status">
      <div class="progress"><span class="progress-bar" id="scan-bar" style="width:${pct}%"></span></div>
      <div class="progress-txt"><b id="scan-msg">${esc(msg)}</b><span class="pct" id="scan-pct">${pct}%</span></div>
    </div>`;

  const consoleEmpty = `<div class="console-empty-state">
      <span class="ces-ico">${ico(scanning ? 'wifi' : 'terminal', 22)}</span>
      <b>${scanning ? '正在检测中…' : '检测日志会实时显示在这里'}</b>
      <span>${scanning ? '进度与日志会在上方与这里实时更新，检测完成后自动切换为结果视图。' : '确认上方「当前设置」后点击「开始检测」。检测完成后会列出推荐服务器，并引导你前往「推荐清单」写入 hosts。'}</span>
    </div>`;

  return `<div class="page scan-page">
    ${leadHTML({
      tone: 'anchor', icon: 'target', cls: 'lead-hero',
      kicker: `${ico('sparkles', 13)} NIKKE GLOBAL · CDN ROUTE OPTIMIZER`,
      title: '让每一次登录与更新，都走<em>最快的节点。</em>',
      sub: '并行查询系统 DNS、公共 DNS 与 DoH，结合 CloudFront / EdgeOne 动态边缘发现，对候选节点逐一进行 TLS 证书校验、TCP 延迟与真实补包分片测速，再生成可一键写入的 hosts 推荐清单。',
      meta, visual, foot,
    })}
    ${consoleHTML(state.log, { title: 'engine · 检测日志', cls: 'fill-console', empty: consoleEmpty })}
  </div>`;
}

/* 检测完成后的结果视图：默认不滚动，点击服务器节点展开域名与候选明细 */
function scanResultView(res) {
  const recCount = res.entries?.length || 0;
  const recDomains = new Set((res.entries || []).map((e) => e.domain)).size;
  const recServers = new Set((res.entries || []).map((e) => e.ip)).size;
  const secs = (res.durationMs / 1000).toFixed(1);
  const t = res.target;
  const speedTxt = t
    ? `${t.label || '测速样本'} · ${fmtKbps(t.kbps)}${t.reliable ? '' : '（仅参考）'}`
    : (res.speed ? (res.results.some((r) => r.triedSpeed) ? '无可用测速样本' : '未启用测速') : '快速检测未测速');
  const modeTxt = MODE_LABEL[res.mode] || res.mode;
  const { groups, unselected } = groupScanServers();
  const selectedIp = groups.some((g) => g.ip === state.selectedServer) ? state.selectedServer : (groups[0]?.ip || null);
  state.selectedServer = selectedIp;
  const selectedGroup = groups.find((g) => g.ip === selectedIp) || null;
  const serverCards = groups.map((g) => serverPickHTML(g, g.ip === selectedIp)).join('');
  const serverDetail = selectedGroup ? serverDetailHTML(selectedGroup) : '';
  const unselectedHtml = unselected.length
    ? `<details class="builtin scan-unselected-details">
        <summary>${ico('alert', 14)} 未选出节点的域名（${unselected.length} 个 · 当前模式下没有可用地址）</summary>
        <div class="builtin-body"><div class="results-grid">${unselected.map(domainCard).join('')}</div></div>
      </details>`
    : '';
  const logLines = state.log || [];
  const logHtml = `<details class="builtin scan-log-details">
      <summary>${ico('terminal', 14)} 查看检测日志（${logLines.length} 行）</summary>
      <div class="builtin-body">${logLines.length
        ? logLines.map((l) => `<div class="log-line ${logClass(l)}">${esc(l) || ' '}</div>`).join('')
        : '<div class="log-line l-dim">本次检测没有日志输出</div>'}</div>
    </details>`;

  const resMeta = res.recommended
    ? `${leadStatHTML(recCount, '条推荐')}${leadStatHTML(recDomains, '个域名')}${leadStatHTML(recServers, '个服务器')}
       <span class="lead-meta-txt">写入模式 ${esc(modeTxt)} · 耗时 ${secs} 秒 · 生成于 ${esc(res.startedAt)}</span>
       <button class="link-btn" data-action="nav" data-page="config">${ico('sliders', 13)} 修改检测设置</button>`
    : `<span class="lead-meta-txt">已检测 ${res.results.length} 个域名 · 写入模式 ${esc(modeTxt)} · 耗时 ${secs} 秒 · 生成于 ${esc(res.startedAt)}</span>
       <button class="link-btn" data-action="nav" data-page="config">${ico('sliders', 13)} 修改检测设置</button>`;
  const lead = leadHTML({
    tone: res.recommended ? 'ok' : 'warn',
    icon: res.recommended ? 'checkCircle' : 'alert',
    title: res.recommended ? '检测完成，推荐清单已生成' : '检测完成，但本轮没有可用地址',
    sub: res.recommended
      ? '下一步：前往「推荐清单」核对差异后点击「写入 hosts」。'
      : '已保留上一次的推荐文件；可以到「检测设置」切换「自动」模式或调整检测深度后重新检测。',
    actions: res.recommended
      ? `<button class="btn btn-primary" data-action="nav" data-page="recommend">${ico('list', 15)} 前往推荐清单修改 hosts ${ico('arrowRight', 14)}</button>
         <button class="btn btn-ghost" data-action="apply-recommended">${ico('save', 14)} 直接写入 hosts</button>
         <button class="btn btn-ghost" data-action="start">${ico('refresh', 14)} 重新检测</button>`
      : `<button class="btn btn-primary" data-action="nav" data-page="config">${ico('sliders', 15)} 修改检测设置</button>
         <button class="btn btn-ghost" data-action="start">${ico('refresh', 14)} 重新检测</button>`,
    foot: resMeta,
  });

  const emptyHtml = !groups.length && !unselected.length
    ? `<div class="scan-result-empty">${ico('info', 18)} 本轮没有任何域名的检测结果，请到「检测设置」调整后重新检测。</div>`
    : '';

  const workbench = groups.length ? `<section class="card card-pad fill-card srv-card">
      ${cardHeadHTML({
        icon: 'server',
        title: `推荐服务器 <span class="badge muted">${groups.length} 个节点 · ${recDomains} 个域名</span>`,
        sub: '点击左侧服务器，查看它服务的域名与候选明细',
        actions: `<span class="result-channel" title="${esc(speedTxt)}">${ico('zap', 13)} ${esc(speedTxt)}</span>`,
      })}
      <div class="srv-workbench">
        <div class="server-list scroll-pane" role="tablist" aria-label="推荐服务器">${serverCards}</div>
        ${serverDetail}
      </div>
    </section>` : '';

  return `<div class="page scan-page scan-result-page">
    ${lead}
    <div class="page-body scan-result-body">
      ${workbench}
      ${emptyHtml}
      ${unselectedHtml}
      ${logHtml}
    </div>
  </div>`;
}

/* ============================================================
   View: config (检测设置)
   ============================================================ */
function configView() {
  const st = state.st;
  if (!st) return `<div class="page">${loadingCard()}</div>`;
  const v6On = st?.ipv6Available !== false;
  const domains = st?.domains || [];
  const mode = state.scanReq.mode;
  const speed = state.scanReq.speed;
  const scanning = state.scanning;
  const selected = state.scanReq.domains;
  const downloadCount = domains.filter((d) => selected.has(d.domain) && d.needSpeed).length;

  const modeBtns = ['auto', 'ipv4', 'ipv6', 'both'].map((m) => {
    const v6Only = m === 'ipv6' || m === 'both';
    const disabled = scanning || (!v6On && v6Only);
    const tip = !v6On && v6Only ? ' title="本机没有可用的 IPv6 出口，已自动禁用"' : '';
    return `<button class="seg-btn ${mode === m ? 'active' : ''}" data-action="mode" data-mode="${m}" ${disabled ? 'disabled' : ''}${tip}>${MODE_LABEL[m]}</button>`;
  }).join('');
  const modeDesc = (!v6On && mode === 'auto') ? '本机没有可用的 IPv6 出口，自动模式仅使用 IPv4 地址' : MODE_DESC[mode];
  const groups = groupedDomains(domains);
  const regionGroups = groups.filter((g) => g.id !== 'core');
  const selectedRegions = regionGroups.filter((g) => g.domains.every((d) => selected.has(d.domain))).length;
  const groupHtmlOf = (g) => {
    const total = g.domains.length;
    const count = g.domains.filter((d) => selected.has(d.domain)).length;
    const all = count === total;
    const partial = count > 0 && !all;
    const chips = g.domains.map((d) => {
      const on = selected.has(d.domain);
      return `<button class="dchip ${on ? 'on' : ''}" data-action="toggle-domain" data-domain="${esc(d.domain)}" title="${esc(d.domain)} · ${esc(d.role)}" ${scanning ? 'locked disabled' : ''}>
        <span class="dchip-check">${ico('check', 12)}</span>
        <span class="dchip-main"><b>${esc(d.domain)}</b><span class="dchip-role">${esc(d.role)}${d.needSpeed ? ` <span class="dchip-speed">${ico('zap', 10)} 测速</span>` : ''}</span></span>
      </button>`;
    }).join('');
    return `<section class="dgroup ${g.id === 'core' ? 'dgroup-core' : ''} ${all ? 'all' : partial ? 'partial' : ''}">
      <button class="dgroup-head" data-action="toggle-region" data-group="${esc(g.id)}" aria-pressed="${all ? 'true' : 'false'}" title="${all ? '取消选择' : '选中'}${esc(g.label)}的全部域名" ${scanning ? 'disabled' : ''}>
        <span class="dgroup-check">${all ? ico('check', 11) : (partial ? '<i></i>' : '')}</span>
        <span class="dgroup-name">${esc(g.label)}</span>
        <span class="dgroup-sub">${esc(g.sub)}</span>
        <span class="dgroup-count">${count}/${total}</span>
      </button>
      <div class="domain-chips">${chips}</div>
    </section>`;
  };
  const coreGroup = groups.find((g) => g.id === 'core');
  const regionHtml = regionGroups.map(groupHtmlOf).join('');
  const groupsHtml = `${coreGroup ? groupHtmlOf(coreGroup) : ''}<div class="dgroup-grid">${regionHtml}</div>`;
  const channelText = state.target ? `${state.target.label || '可用'}` : (speed ? '自动探测补包分片' : '未启用（快速检测）');

  const runBtn = scanning
    ? `<button class="btn btn-on-anchor is-danger" data-action="cancel">${ico('stop', 16)} 取消检测</button>`
    : `<button class="btn btn-on-anchor" data-action="start" ${selected.size ? '' : 'disabled'}>${ico('play', 16)} ${state.scan ? '重新检测' : '开始检测'}</button>`;

  const lead = leadHTML({
    tone: 'anchor', icon: 'sliders',
    title: selected.size ? `已选 ${selected.size} 个域名 · ${MODE_LABEL[mode]} · ${speed ? '完整检测' : '快速检测'}` : '还没有选择检测域名',
    sub: scanning
      ? '检测正在运行，设置暂时锁定；可以取消检测，或等它完成后回到「检测台」查看结果。'
      : (selected.size
        ? '按当前设置开始检测，完成后自动跳到「检测台」并生成新的推荐清单。'
        : '请先在下方「检测域名」中至少选择一个域名，再开始检测。'),
    meta: `<span class="lead-chip">${ico('layers', 13)} ${downloadCount} 个下载域名测速</span>
      <span class="lead-chip">${ico('clock', 13)} 约 ${speed ? '1 分钟' : '30 秒'}</span>
      <span class="lead-chip">${ico('zap', 13)} 通道：${esc(channelText)}${state.target?.kbps ? ` · ${fmtKbps(state.target.kbps)}` : ''}</span>`,
    actions: `${runBtn}
      <button class="btn btn-on-anchor is-plain" data-action="nav" data-page="scan">${ico('target', 15)} 返回检测台</button>`,
  });

  const deckConfig = `<section class="card card-pad fill-card deck-config${v6On ? '' : ' has-warn'}">
    ${cardHeadHTML({ icon: 'sliders', title: '写入模式与检测深度', sub: '选择 IP 版本与检测深度' })}
    <div class="deck-block">
      <div class="deck-label">IP 写入模式 <small>切换后需要重新检测</small></div>
      <div class="seg">${modeBtns}</div>
      <div class="mode-desc">${ico('info', 14)} ${modeDesc}</div>
      ${!v6On ? `<div class="mode-desc">${ico('alert', 14)} 未检测到可用的 IPv6 出口，IPv6 模式与相关检测已自动禁用。</div>` : ''}
    </div>
    <div class="deck-block">
      <div class="deck-label">检测深度</div>
      <div class="depth-grid">
        <button class="opt-card ${speed ? 'active' : ''}" data-action="depth" data-speed="1" ${scanning ? 'disabled' : ''}>
          <span class="opt-ico">${ico('zap', 17)}</span>
          <span class="opt-txt"><strong>完整检测</strong><span>延迟 + 证书 + 下载测速 · 推荐，约 1 分钟</span></span>
        </button>
        <button class="opt-card ${!speed ? 'active' : ''}" data-action="depth" data-speed="0" ${scanning ? 'disabled' : ''}>
          <span class="opt-ico">${ico('pulse', 17)}</span>
          <span class="opt-txt"><strong>快速检测</strong><span>只测延迟 + 证书 · 约 30 秒，不消耗测速流量</span></span>
        </button>
      </div>
    </div>
    <div class="flow-card">
      <div class="flow-title">${ico('layers', 13)} 检测流程</div>
      <div class="flow-steps">
        <span class="flow-step"><i>1</i>收集候选</span>
        <span class="flow-step"><i>2</i>筛选连接</span>
        <span class="flow-step"><i>3</i>比较下载</span>
        <span class="flow-step"><i>4</i>生成清单</span>
      </div>
    </div>
    <div class="deck-hint">${ico('info', 13)} 写入模式与检测深度会用于下一次检测；下载测速只针对下载类域名。</div>
  </section>`;

  const deckDomains = `<section class="card card-pad fill-card deck-domains">
    ${cardHeadHTML({
      icon: 'globe', title: '检测域名', sub: '按区服勾选要探测的域名',
      actions: `<div class="chips-actions">
        <button class="link-btn" data-action="select-all" ${scanning ? 'disabled' : ''}>全选</button>
        <button class="link-btn" data-action="select-core" ${scanning ? 'disabled' : ''}>核心 5 项</button>
        <button class="link-btn" data-action="select-none" ${scanning ? 'disabled' : ''}>清空</button>
      </div>`,
    })}
    <div class="deck-label domain-label">按区服勾选 <small>已选 ${selectedRegions}/${regionGroups.length} 个区服 · 点击区服可整组选中或取消</small></div>
    <div class="domain-groups">${groupsHtml}</div>
    <div class="deck-hint">${ico('info', 13)} 勾选区服会同步选中该区服全部网关域名，也可单独勾选任意域名</div>
  </section>`;

  return `<div class="page config-page">
    ${actionCardHTML()}
    ${lead}
    <div class="page-body config-grid">${deckConfig}${deckDomains}</div>
  </div>`;
}

function candidateListHTML(rows, selected) {
  return rows.map((r) => {
    const isBest = selected.includes(r.ip);
    const speed = r.multiKbps
      ? `${fmtKbps(r.multiKbps)} ×${r.multiThreads || 4}${r.kbps ? `<small>单 ${fmtKbps(r.kbps)}</small>` : ''}`
      : (r.kbps ? `单线程 ${fmtKbps(r.kbps)}` : '');
    return `<div class="cand-row ${isBest ? 'best' : ''}">
      <div class="cand-main">${famBadge(r.family)}<span class="mono-ip">${esc(r.ip)}</span>${srcTags(r.sources)}</div>
      <div class="cand-stats">
        <span class="lat ${latClass(r.ms)}">${r.ms != null ? `${r.ms}ms` : '—'}</span>
        ${certStateBadge(r)}
        ${speed ? `<span class="speed-cell">${speed}</span>` : ''}
      </div>
    </div>`;
  }).join('');
}

// 把本次检测结果按“选中的服务器 IP”归组
function groupScanServers() {
  const map = new Map();
  const unselected = [];
  for (const d of state.resultOrder) {
    const res = state.results[d];
    if (!res) continue;
    const sel = res.selected || [];
    if (!sel.length) { unselected.push(res); continue; }
    for (const ip of sel) {
      if (!map.has(ip)) map.set(ip, { ip, family: ip.includes(':') ? 6 : 4, members: [] });
      const row = (res.rows || []).find((r) => r.ip === ip) || null;
      map.get(ip).members.push({ res, row });
    }
  }
  const groups = [...map.values()].map((g) => {
    const ms = g.members.map((m) => m.row?.ms).filter((v) => v != null);
    return {
      ...g,
      minMs: ms.length ? Math.min(...ms) : null,
      maxMs: ms.length ? Math.max(...ms) : null,
    };
  });
  groups.sort((a, b) => b.members.length - a.members.length || (a.minMs ?? 9999) - (b.minMs ?? 9999));
  return { groups, unselected };
}

// 服务器选择项（左列）：点击选中，右侧查看该节点服务的域名与候选明细
function serverPickHTML(g, selected) {
  const latTxt = g.minMs == null ? '' : (g.minMs === g.maxMs ? `${g.minMs}ms` : `${g.minMs}–${g.maxMs}ms`);
  const title = `${g.ip} · ${g.members.length} 个域名${latTxt ? ` · 延迟 ${latTxt}` : ''}`;
  return `<button class="srv-pick ${selected ? 'active' : ''}" data-action="select-server" data-ip="${esc(g.ip)}" role="tab" aria-selected="${selected}" title="${esc(title)}">
    <span class="badge v${g.family}">IPv${g.family}</span>
    <span class="srv-pick-ip">${esc(g.ip)}</span>
    <span class="srv-pick-meta">${g.members.length} 域名${latTxt ? ` · ${latTxt}` : ''}${ico('chevron', 14, 'srv-pick-chev')}</span>
  </button>`;
}

// 服务器详情（右列）：展示选中节点的域名列表，单个域名可再展开候选明细
function serverDetailHTML(g) {
  const latTxt = g.minMs == null ? '' : (g.minMs === g.maxMs ? `${g.minMs}ms` : `${g.minMs}–${g.maxMs}ms`);
  const doms = g.members.map(({ res, row }) => {
    const domOpen = state.expanded.has(res.domain);
    const meta = [];
    if (row && row.ms != null) meta.push(`<span class="srv-ms ${latClass(row.ms)}">${row.ms}ms</span>`);
    if (row && row.kbps) meta.push(`<span class="chip-speed">单 ${fmtKbps(row.kbps)}</span>`);
    if (row && row.multiKbps) meta.push(`<span class="chip-speed">${row.multiThreads || 4} 线程 ${fmtKbps(row.multiKbps)}</span>`);
    const rows = res.rows || [];
    return `<div class="srv-dom ${domOpen ? 'open' : ''}">
      <button class="srv-dom-head" data-action="toggle-cand" data-domain="${esc(res.domain)}" aria-expanded="${domOpen}">
        <span class="srv-dom-name">${esc(res.domain)}</span>
        <span class="role-tag">${esc(res.role)}</span>
        <span class="srv-dom-meta">${meta.join('')}${ico('chevron', 14, 'srv-chev')}</span>
      </button>
      ${rows.length ? `<div class="cand-wrap ${domOpen ? 'open' : ''}">${candidateListHTML(rows, res.selected || [])}</div>` : ''}
    </div>`;
  }).join('');
  return `<section class="srv-detail" role="tabpanel">
    <div class="srv-detail-head">
      <div class="srv-detail-title">
        <span class="badge v${g.family}">IPv${g.family}</span>
        <span class="srv-ip">${esc(g.ip)}</span>
        <span class="badge ok">推荐节点</span>
      </div>
      <div class="srv-detail-sub">
        <span>${g.members.length} 个域名${latTxt ? ` · 延迟 ${latTxt}` : ''}</span>
        <span class="srv-detail-hint">点击域名展开候选明细</span>
      </div>
    </div>
    <div class="srv-detail-body scroll-pane"><div class="srv-dom-list">${doms}</div></div>
  </section>`;
}

// 未选出节点的域名：保留原有单域名卡片（只展示失败原因与候选明细）
function domainCard(res) {
  if (!res) return '';
  const selected = res.selected || [];
  const open = state.expanded.has(res.domain);
  const rows = res.rows || [];
  const why = res.reason === '当前模式跳过'
    ? `当前模式（${MODE_LABEL[state.scan?.mode || state.scanReq.mode] || ''}）下没有可用地址，但存在通过证书校验的节点`
    : '没有可用 IP（证书全不符或连不上）';
  const stateBadge = res.reason === '当前模式跳过' ? '<span class="badge warn">当前模式跳过</span>' : '<span class="badge bad">无可用</span>';
  const head = `<div class="dres-head">
    <div style="min-width:0"><div class="dres-domain">${esc(res.domain)}</div>
      <div class="dres-role">${esc(res.role)} · 候选 ${res.totalCandidates} · 存活 ${res.aliveCandidates}</div></div>
    <span class="dres-state">${stateBadge}</span>
  </div>`;
  const selHtml = `<div class="sel-ip empty"><span class="badge warn" style="flex:none">${res.reason === '当前模式跳过' ? '已跳过' : '无可用'}</span><span class="ip">${esc(why)}</span></div>`;
  const cand = rows.length ? `<button class="cand-toggle" data-action="toggle-cand" data-domain="${esc(res.domain)}">${ico('chevron', 14)} 候选明细（${rows.length} 条）</button>
    <div class="cand-wrap ${open ? 'open' : ''}">${candidateListHTML(rows, [])}</div>` : '';
  return `<article class="dres failed">${head}${selHtml}${cand}</article>`;
}

/* ============================================================
   View: recommend
   ============================================================ */
function recommendView() {
  const st = state.st;
  if (!st) return `<div class="page">${loadingCard()}</div>`;
  const entries = st.entries || [];
  const cmp = recCompare();
  const same = [...cmp.values()].filter((v) => v === 'same').length;
  const diff = [...cmp.values()].filter((v) => v === 'diff').length;
  const missing = [...cmp.values()].filter((v) => v === 'missing').length;

  if (!entries.length && !st.hasRecommended) {
    return `<div class="page">
      ${actionCardHTML()}
      <section class="card card-pad empty-card">
        <div class="empty">
          <div class="empty-ico">${ico('list', 26)}</div>
          <b>还没有推荐清单</b>
          <p>先在「检测台」运行一次检测，工具会自动把每个域名的推荐地址保存为 hosts-recommended.txt，然后可以在这里核对并写入。</p>
          <button class="btn btn-primary" data-action="nav" data-page="config">${ico('sliders', 16)} 去检测设置开始检测</button>
        </div>
      </section>
    </div>`;
  }

  const groups = groupByIP(entries).sort((a, b) => b.domains.length - a.domains.length || a.family - b.family || a.ip.localeCompare(b.ip));
  const groupedHtml = groups.map((g) => {
    const members = g.entries.map((e) => {
      const stKey = cmp.get(e.domain);
      const statusBadge = stKey === 'same'
        ? '<span class="badge ok">已一致</span>'
        : stKey === 'diff' ? '<span class="badge warn">需更新</span>'
          : '<span class="badge muted">未写入</span>';
      let hint = '';
      if (stKey === 'diff' || stKey === 'missing') {
        const curIPs = currentIPsOf(e.domain);
        if (curIPs.length) hint = `<span class="srv-row-hint">当前 <code>${esc(curIPs.join(', '))}</code></span>`;
      }
      return `<div class="srv-row"><span class="srv-row-domain">${esc(e.domain)}</span><span class="srv-row-side">${statusBadge}${hint}</span></div>`;
    }).join('');
    const perf = groupLivePerf(g);
    return `<div class="srv-group">
      <div class="srv-group-head">
        <span class="badge v${g.family}">IPv${g.family}</span>
        <span class="srv-ip">${esc(g.ip)}</span>
        <span class="srv-count">${g.domains.length} 个域名</span>
        <span class="spacer"></span>
        ${perf}
      </div>
      <div class="srv-group-rows">${members}</div>
    </div>`;
  }).join('');

  const domainCount = new Set(entries.map((e) => e.domain)).size;
  const rawLines = (st.recommendedText || '').replace(/\n$/, '').split('\n');
  const hasAction = state.action?.page === 'recommend';
  const tone = diff ? 'warn' : (missing ? 'info' : 'ok');

  const lead = leadHTML({
    tone, icon: 'list',
    title: '推荐 hosts 清单已生成',
    sub: `生成于 ${esc(st.recommendedTime || '未知')} · 写入模式 ${esc(MODE_LABEL[st.mode] || '自动')}`,
    meta: `<span class="badge ok">已一致 ${same}</span>
      <span class="badge warn">需更新 ${diff}</span>
      <span class="badge muted">未写入 ${missing}</span>
      <button class="link-btn" data-action="nav" data-page="config">${ico('sliders', 13)} 修改设置</button>
      <span class="lead-note">${ico('shield', 13)} 写入会弹出 UAC 授权 · 自动备份 · 只改清单域名 · 刷新 DNS 并复核</span>`,
    actions: `<button class="btn btn-primary" data-action="apply-recommended" ${state.action?.status === 'running' ? 'disabled' : ''}>${ico('save', 15)} 写入 hosts</button>
      <button class="btn btn-ghost" data-action="nav" data-page="hosts">${ico('server', 14)} 查看 hosts</button>`,
  });

  return `<div class="page recommend-page">
    ${actionCardHTML()}
    ${hasAction ? '' : lead}
    <div class="page-body recommend-body">
      <section class="card card-pad fill-card recommend-list">
        ${cardHeadHTML({
          icon: 'list',
          title: '按服务器核对',
          sub: `共 ${entries.length} 条地址 / ${domainCount} 个域名 / ${groups.length} 个服务器，按服务器归组展示`,
        })}
        <div class="srv-list scroll-pane">${groupedHtml}</div>
      </section>
      ${hasAction ? '' : `<details class="builtin recommend-raw">
        <summary>${ico('terminal', 14)} 查看原始 hosts-recommended.txt（${rawLines.length} 行）</summary>
        <div class="builtin-body">${rawLines.map((l) => `<div class="raw-line"><span class="${l.startsWith('#') ? 'raw-comment' : 'raw-addr'}">${esc(l) || ' '}</span></div>`).join('')}</div>
      </details>`}
    </div>
  </div>`;
}

/* ============================================================
   View: hosts
   ============================================================ */
function hostsView() {
  const st = state.st;
  if (!st) return `<div class="page">${loadingCard()}</div>`;
  const cur = st.current || [];
  const v4 = cur.filter((c) => c.family === 4).length;
  const v6 = cur.filter((c) => c.family === 6).length;
  const cmp = recCompare();
  const recSet = new Set((st.entries || []).map((e) => e.domain + '|' + e.ip));
  const diffCount = [...cmp.values()].filter((v) => v === 'diff').length;
  const summary = !cur.length ? '尚未配置' : (diffCount ? `有 ${diffCount} 个域名与推荐不同` : (st.entries?.length ? '与推荐清单一致' : '生效中'));

  const hostGroups = groupByIP(cur).sort((a, b) => b.domains.length - a.domains.length || a.family - b.family || a.ip.localeCompare(b.ip));
  const groupedHosts = hostGroups.map((g) => {
    const rows = g.entries.map((c) => {
      const inRec = recSet.has(c.domain + '|' + c.ip);
      const recIps = (st.entries || []).filter((e) => e.domain === c.domain).map((e) => e.ip);
      let badge;
      if (!st.entries?.length) badge = '<span class="badge muted">—</span>';
      else if (inRec) badge = '<span class="badge ok">与推荐一致</span>';
      else if (recIps.length) badge = `<span class="badge warn" title="推荐：${esc(recIps.join(', '))}">建议改为 ${esc(recIps[0])}</span>`;
      else badge = '<span class="badge muted">保留记录</span>';
      return `<div class="srv-row"><span class="srv-row-domain">${esc(c.domain)}</span><span class="srv-row-side">${badge}</span></div>`;
    }).join('');
    return `<div class="srv-group">
      <div class="srv-group-head">
        <span class="badge v${g.family}">IPv${g.family}</span>
        <span class="srv-ip">${esc(g.ip)}</span>
        <span class="srv-count">${g.domains.length} 个域名</span>
      </div>
      <div class="srv-group-rows">${rows}</div>
    </div>`;
  }).join('');

  const rawHtml = (st.rawHostsLines || []).length
    ? `<div class="raw-box">${st.rawHostsLines.map((l, i) => `<div class="raw-line"><span class="raw-no">${i + 1}</span><span>${esc(l)}</span></div>`).join('')}</div>`
    : `<div class="empty"><div class="empty-ico">${ico('server', 24)}</div><b>hosts 里还没有 NIKKE 记录</b><p>运行一次检测并写入推荐清单后，这里会列出所有生效中的 NIKKE 记录。</p></div>`;

  const tone = !cur.length ? 'warn' : (diffCount ? 'warn' : (st.entries?.length ? 'ok' : 'info'));
  const running = state.action?.page === 'hosts' && state.action?.status === 'running';
  const lead = leadHTML({
    tone, icon: 'server',
    title: cur.length ? 'hosts 生效中' : 'hosts 尚未配置 NIKKE 记录',
    sub: `hosts 位置：<span class="mono">${esc(st.paths.hosts)}</span>`,
    meta: `${leadStatHTML(cur.length, '生效记录')}${leadStatHTML(v4, 'IPv4 记录')}${leadStatHTML(v6, 'IPv6 记录')}
      <span class="badge ${tone === 'info' ? 'info' : tone}">${esc(summary)}</span>`,
    actions: `<button class="btn btn-ghost" data-action="refresh" ${running ? 'disabled' : ''}>${ico('refresh', 14)} 刷新</button>
      <button class="btn btn-ghost" data-action="nav" data-page="recommend">${ico('list', 14)} 查看推荐清单</button>
      <button class="btn btn-ghost btn-danger-soft" data-action="clear-hosts" ${!cur.length || running ? 'disabled' : ''} title="${cur.length ? '删除 hosts 中所有通过本工具写入的 NIKKE 记录（清空前自动备份）' : 'hosts 中没有 NIKKE 记录'}">${ico('trash', 14)} 一键清空</button>`,
  });
  const hasAction = state.action?.page === 'hosts';

  return `<div class="page hosts-page">
    ${lead}
    ${hasAction && cur.length ? actionCardHTML() : ''}
    <div class="page-body hosts-body">
      <section class="card card-pad fill-card hosts-records">
        ${cardHeadHTML({ icon: 'server', title: 'NIKKE 生效记录', sub: '仅统计包含 nikke 且地址可用的行，按服务器归组' })}
        ${cur.length ? `<div class="srv-list scroll-pane">${groupedHosts}</div>` : `<div class="empty"><div class="empty-ico">${ico('server', 24)}</div><b>hosts 里还没有 NIKKE 记录</b><p>运行一次检测并写入推荐清单后，这里会列出所有生效中的记录。</p><button class="btn btn-primary btn-sm" data-action="nav" data-page="config">${ico('target', 14)} 去检测</button></div>`}
      </section>
      <section class="card card-pad fill-card hosts-raw">
        ${cardHeadHTML({ icon: 'terminal', title: 'hosts 原始行', sub: '包含 nikke 字样的原始文本行（仅展示）' })}
        ${rawHtml}
      </section>
    </div>
  </div>`;
}

/* ============================================================
   View: backups
   ============================================================ */
function backupsView() {
  const st = state.st;
  if (!st) return `<div class="page">${loadingCard()}</div>`;
  const backups = st.backups || [];
  const running = state.action?.status === 'running';
  const list = backups.length
    ? `<div class="bak-list scroll-pane">${backups.map((b, i) => `<div class="bak-item">
        <div class="bak-ico">${ico('archive', 18)}</div>
        <div class="bak-info"><b>${esc(b.time)} ${i === 0 ? '<span class="latest-tag">最新</span>' : ''}</b><span title="${esc(b.name)}">${esc(b.name)}</span></div>
        <div class="bak-side">
          <span class="bak-size">${fmtSize(b.size || 0)}</span>
          <div class="bak-actions">
            <button class="btn btn-ghost btn-sm" data-action="preview" data-name="${esc(b.name)}">${ico('eye', 14)} 预览</button>
            <button class="btn btn-ghost btn-sm" data-action="restore" data-name="${esc(b.name)}" ${running ? 'disabled' : ''}>${ico('undo', 14)} 恢复此备份</button>
          </div>
        </div>
      </div>`).join('')}</div>`
    : `<div class="empty"><div class="empty-ico">${ico('archive', 24)}</div><b>还没有任何备份</b><p>每次写入 hosts 之前，工具都会把原始 hosts 完整复制到 backup 目录，成功写入后这里就会出现第一份备份。</p></div>`;

  const hasAction = state.action?.page === 'backups';
  const latest = backups[0];
  const lead = leadHTML({
    tone: backups.length ? 'warn' : 'info',
    icon: backups.length ? 'alert' : 'archive',
    title: backups.length ? '恢复会替换整个 hosts 文件' : '还没有任何备份',
    sub: backups.length
      ? '可先「预览」核对历史内容与差异；恢复会替换整个 hosts 文件并自动刷新 DNS 缓存。'
      : '每次写入 hosts 之前，工具都会把原始 hosts 完整复制到 backup 目录，成功写入后这里就会出现第一份备份。',
    meta: backups.length ? `${leadStatHTML(backups.length, '份备份')}<span class="lead-meta-txt">最新备份 ${esc(latest.time)} · ${esc(fmtSize(latest.size || 0))}</span>` : '',
    actions: `<button class="btn btn-ghost" data-action="refresh">${ico('refresh', 14)} 刷新</button>`,
  });

  return `<div class="page backups-page">
    ${actionCardHTML()}
    ${hasAction ? '' : lead}
    <div class="page-body backups-body">
      <section class="card card-pad fill-card backups-list">
        ${cardHeadHTML({
          icon: 'archive',
          title: `hosts 备份 <span class="badge muted">${backups.length} 份</span>`,
          sub: `保存在 <span class="mono">${esc(st.paths.backupDir)}</span>`,
        })}
        ${list}
      </section>
      ${hasAction ? '' : consoleHTML(st.applyLogTail || [], { id: 'apply-log-body', title: 'apply-log.txt · 最近操作', cls: 'fill-console backups-console' })}
    </div>
  </div>`;
}

/* ============================================================
   View: defaults
   ============================================================ */
function defaultsView() {
  const st = state.st;
  const r = state.defaults;
  const busy = state.defaultsBusy;
  const prog = state.defaultsProgress;
  const running = state.action?.status === 'running';
  const lead = leadHTML({
    tone: 'anchor', icon: 'pulse',
    title: '按默认地址体检',
    sub: '逐条检查 hosts 现有记录与内置默认地址：TCP 443 延迟、TLS 证书链 / 域名 / 有效期；下载类域名在证书通过且有可用资源路径时额外测速。整个过程不依赖游戏日志，也不会修改 hosts。',
    meta: `<span class="lead-chip">${ico('shield', 13)} 不修改 hosts</span>
      <span class="lead-chip">${ico('layers', 13)} 不依赖游戏日志</span>`,
    actions: busy
      ? `<button class="btn btn-on-anchor" data-action="check-defaults" disabled><span class="spinner sm"></span> 体检中…</button>`
      : `<button class="btn btn-on-anchor" data-action="check-defaults">${ico('play', 16)} 开始体检</button>`,
    foot: busy
      ? `<div class="run-status"><div class="progress"><span class="progress-bar" style="width:${Math.round(prog.percent || 0)}%"></span></div><div class="progress-txt"><b id="scan-msg">${esc(prog.message || '正在体检默认地址…')}</b><span class="pct" id="scan-pct">${Math.round(prog.percent || 0)}%</span></div></div>`
      : '',
  });

  const infoCard = `<section class="card card-pad check-info">
    ${cardHeadHTML({ icon: 'list', title: '体检范围', sub: '三项检查，逐条给出结论' })}
    <div class="check-list">
      <div class="check-item"><span class="check-ico">${ico('wifi', 17)}</span><div><b>TCP 443 延迟</b><span>逐条连接默认地址与 hosts 现有记录，记录响应耗时。</span></div></div>
      <div class="check-item"><span class="check-ico">${ico('shield', 17)}</span><div><b>TLS 证书链 / 域名 / 有效期</b><span>严格校验证书链、域名匹配与有效期，异常会给出原因。</span></div></div>
      <div class="check-item"><span class="check-ico">${ico('zap', 17)}</span><div><b>下载类域名测速</b><span>证书通过且有可用资源路径时，额外测量下载吞吐。</span></div></div>
    </div>
  </section>`;

  const consoleEmpty = `<div class="console-empty-state">
      <span class="ces-ico">${ico('pulse', 22)}</span>
      <b>体检日志会实时显示在这里</b>
      <span>点击上方「开始体检」，逐条检查 hosts 现有记录与内置默认地址的延迟、证书与下载速度。</span>
    </div>`;

  if (!r) {
    return `<div class="page defaults-page">
      ${actionCardHTML()}
      ${lead}
      <div class="page-body defaults-idle-body">
        ${infoCard}
        ${consoleHTML(state.log, { title: 'engine · 体检日志', cls: 'fill-console', empty: consoleEmpty })}
      </div>
    </div>`;
  }

  const chips = `<span class="badge ok">可用 ${r.ok} 条</span><span class="badge bad">异常 ${r.bad} 条</span><span class="badge muted">连不上 ${r.dead} 条</span><span class="badge warn">取证书超时 ${r.timeout} 条</span>`;
  const missingSet = new Set((r.missing || []).map((e) => e.domain + '|' + e.ip));
  const rows = (r.rows || []).map((row) => {
    const miss = missingSet.has(row.domain + '|' + row.ip);
    return `<tr class="${miss ? 'missing' : ''}">
      <td class="domain-cell">${esc(row.domain)}</td>
      <td class="ip-cell">${esc(row.ip)}</td>
      <td><span class="badge ${row.source === '内置' ? 'info' : 'muted'}">${esc(row.source)}</span></td>
      <td class="num ${latClass(row.ms)}">${row.ms != null ? `${row.ms}ms` : '不通'}</td>
      <td>${certStateBadge(row)}</td>
      <td class="num">${row.kbps ? fmtKbps(row.kbps) : '<span class="muted">—</span>'}</td>
      <td class="dim">${miss ? '<span class="badge info">hosts 中缺失 · 可补入</span>' : esc(row.note || '')}</td>
    </tr>`;
  }).join('');
  const adviceCls = (r.bad || r.dead || r.timeout) ? 'warn' : (r.missing?.length ? 'info' : 'ok');
  const abnormal = (r.bad || 0) + (r.dead || 0) + (r.timeout || 0);
  const needRescan = abnormal > 0;
  const missingN = r.missing?.length || 0;
  const hasAction = state.action?.page === 'defaults';
  const adviceActions = needRescan
    ? `<button class="btn btn-primary btn-sm" data-action="nav" data-page="scan">${ico('refresh', 14)} 去检测台重新检测</button>
       <button class="btn btn-ghost btn-sm" data-action="nav" data-page="recommend">${ico('list', 14)} 前往推荐清单修改 hosts ${ico('arrowRight', 13)}</button>`
    : missingN
      ? `<button class="btn btn-primary btn-sm" data-action="nav" data-page="recommend">${ico('list', 14)} 前往推荐清单修改 hosts ${ico('arrowRight', 13)}</button>
         <button class="btn btn-ghost btn-sm" data-action="apply-missing" ${running ? 'disabled' : ''}>${ico('save', 14)} 补入 ${missingN} 条缺失记录</button>`
      : `<button class="btn btn-ghost btn-sm" data-action="nav" data-page="recommend">${ico('list', 14)} 查看推荐清单</button>`;

  const resLead = leadHTML({
    tone: adviceCls, icon: abnormal ? 'alert' : 'checkCircle',
    title: `${r.ok} 条可用 · ${abnormal} 条异常`,
    sub: `${esc(r.generatedAt || '')}${r.generatedAt ? ' · ' : ''}报告已保存到 default-check.txt`,
    meta: `${chips}${missingN ? `<span class="lead-meta-txt">另有 ${missingN} 条内置记录未写入 hosts</span>` : ''}`,
    actions: `${missingN ? `<button class="btn btn-primary btn-sm" data-action="apply-missing" ${running ? 'disabled' : ''}>${ico('save', 14)} 补入 ${missingN} 条缺失记录</button>` : ''}
      <button class="btn btn-ghost btn-sm" data-action="check-defaults" ${busy ? 'disabled' : ''}>${ico('refresh', 14)} 重新体检</button>`,
  });

  const adviceCard = `<div class="banner ${adviceCls} advice-card defaults-advice">
    ${ico('info', 18)}
    <div class="advice-body">
      <div class="advice-txt">${esc(r.advice || '')}</div>
      <div class="advice-actions">${adviceActions}</div>
    </div>
  </div>`;

  const tableCard = `<section class="card card-pad fill-card defaults-table-card">
    ${cardHeadHTML({ icon: 'list', title: '逐条体检明细', sub: '默认地址与 hosts 现有记录合并检查，缺失项会单独标注' })}
    <div class="table-wrap">
      <table class="tbl def-table">
        <thead><tr><th>域名</th><th>IP</th><th>来源</th><th>延迟</th><th>证书</th><th>下载速度</th><th>说明</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </section>`;

  const logLines = state.log || [];
  const logDetails = `<details class="builtin defaults-log-details">
    <summary>${ico('terminal', 14)} 查看体检日志（${logLines.length} 行）</summary>
    <div class="builtin-body">${logLines.length
      ? logLines.map((l) => `<div class="log-line ${logClass(l)}">${esc(l) || ' '}</div>`).join('')
      : '<div class="log-line l-dim">本次体检没有日志输出</div>'}</div>
  </details>`;

  return `<div class="page defaults-page has-result">
    ${actionCardHTML()}
    ${hasAction ? '' : resLead}
    ${hasAction ? '' : adviceCard}
    ${tableCard}
    ${hasAction ? '' : logDetails}
  </div>`;
}

/* ============================================================
   View: settings
   ============================================================ */
function settingsView() {
  const st = state.st;
  if (!st) return `<div class="page">${loadingCard()}</div>`;
  const domains = st.domains || [];
  const v6On = st.ipv6Available !== false;
  const manual = st.v6Seeds || [];
  const builtin = st.builtinV6 || [];
  const seed = state.seed;
  const speed = state.speed;
  const dns = state.dns;
  const dnsFamily = (dns.family === 6 && !v6On) ? 4 : dns.family;
  const dnsRows = dns.results[dnsFamily];

  const egressBadge = state.egress === true ? '<span class="badge ok">IPv6 出口可用</span>' : state.egress === false ? '<span class="badge bad">IPv6 出口不可用</span>' : '<span class="badge muted">出口未探测</span>';
  const egressBtn = `<button class="btn btn-ghost btn-sm" data-action="test-egress" ${state.egressBusy ? 'disabled' : ''}>${state.egressBusy ? '<span class="spinner sm"></span> 探测中…' : `${ico('wifi', 14)} 重新探测 IPv6 出口`}</button>`;

  const manualList = manual.length
    ? `<div class="seed-list">${manual.map((s) => `<div class="seed-item">
        <span class="seed-ip" title="${esc(s.ip)}">${esc(s.ip)}</span>
        <span class="seed-domain">${esc(s.domain)}</span>
        <button class="seed-del" data-action="remove-seed" data-domain="${esc(s.domain)}" data-ip="${esc(s.ip)}" title="移除这条手填候选">${ico('x', 14)}</button>
      </div>`).join('')}</div>`
    : `<div class="muted" style="font-size:12.5px">还没有手填的 IPv6 候选。主域名目前没有证书匹配的 IPv6 边缘，仍按 IPv4 检测。</div>`;

  const seedResult = seed.result ? (() => {
    const r = seed.result;
    const cls = r.usable ? 'ok' : (r.tcpOk ? 'bad' : 'warn');
    return `<div class="seed-result ${cls}">
      <div class="sr-head">${ico(r.usable ? 'checkCircle' : 'alert', 15)} ${esc(r.domain)} · <span class="mono">${esc(r.ip)}</span>
        ${r.tcpOk ? `<span class="badge ok">${r.latencyMs} ms</span>` : '<span class="badge bad">TCP 不通</span>'}
        ${r.tcpOk ? `<span class="badge ${r.usable ? 'ok' : 'bad'}">证书 ${esc(r.cert)}${r.usable ? '' : ' · 不可用'}</span>` : ''}
        ${r.added ? '<span class="badge info">已写入候选文件</span>' : ''}${r.already ? '<span class="badge muted">已存在</span>' : ''}
      </div>
      <div class="muted" style="font-size:12px">${esc(r.message || '')}${r.certNote ? ` · ${esc(r.certNote)}` : ''}</div>
    </div>`;
  })() : '';

  const speedResult = speed.result ? `<div class="seed-result ${speed.result.action === 'set' ? 'ok' : 'warn'}">
      <div class="sr-head">${ico(speed.result.action === 'set' ? 'checkCircle' : 'info', 15)} ${esc(speed.result.message || '')}</div>
      ${speed.result.path ? `<div class="muted mono" style="font-size:11.5px;word-break:break-all">${esc(speed.result.path)}</div>` : ''}
    </div>` : '';

  const dnsBody = dnsRows
    ? (dnsRows.length ? `<div class="table-wrap"><table class="tbl probe-tbl"><thead><tr><th>服务器</th><th>状态</th><th>耗时</th><th>返回地址</th></tr></thead><tbody>${dnsRows.map((p) => `<tr>
        <td class="ip-cell"${String(p.server).startsWith('http') ? ' style="white-space:normal;word-break:break-all"' : ''}>${esc(p.server)}</td>
        <td>${p.ok ? '<span class="badge ok">OK</span>' : '<span class="badge bad">超时 / 失败</span>'}</td>
        <td class="num dim">${p.ok ? `${p.ms} ms` : '—'}</td>
        <td class="ip-cell" style="font-weight:400">${p.ips?.length ? esc(p.ips.slice(0, 2).join(', ')) : '<span class="muted">无记录</span>'}</td>
      </tr>`).join('')}</tbody></table></div>` : '<div class="muted" style="font-size:12.5px">没有结果</div>')
    : (dnsFamily === 'doh'
      ? `<div class="muted" style="font-size:12.5px">用内置 DoH（RFC 8484）查询 <span class="mono">dns.alidns.com</span> 的 A 记录，检验哪些 DoH 服务器在当前网络下可用。</div>`
      : `<div class="muted" style="font-size:12.5px">用内置 ${dnsFamily === 6 ? 'IPv6' : 'IPv4'} DNS 查询 <span class="mono">dns.alidns.com</span> 的 ${dnsFamily === 6 ? 'AAAA' : 'A'} 记录，检验哪些 DNS 在当前网络下可用。</div>`);

  const kv = [
    ['数据目录', st.paths.base],
    ['hosts 文件', st.paths.hosts],
    ['推荐清单', st.paths.recommended],
    ['配置', st.paths.configFile],
    ['IPv6 候选', st.paths.ipv6SeedsFile],
    ['测速缓存', st.paths.speedCache],
    ['操作日志', st.paths.applyLog],
    ['体检报告', st.paths.defaultReport],
  ];

  const ipv6Panel = v6On
    ? `<section class="card card-pad fill-card panel">
        ${cardHeadHTML({ icon: 'globe', title: 'IPv6 手填候选', sub: '动态发现失败时作为兜底，也会和内置候选一起参与检测。只接受全局单播地址，不支持 fe80:: / fc00:: / ::1。' })}
        <div class="row wrap">
          ${egressBadge}
          ${egressBtn}
        </div>
        <div class="form-row">
          <select class="select grow" id="seed-domain">${domains.map((d) => `<option value="${esc(d.domain)}">${esc(d.domain)} · ${esc(d.role)}</option>`).join('')}</select>
        </div>
        <div class="form-row wrap">
          <input class="input mono grow" id="seed-ip" style="min-width:170px" placeholder="240e:... / 2408:..." autocomplete="off" spellcheck="false" />
          <button class="btn btn-primary" data-action="add-seed" ${seed.busy ? 'disabled' : ''}>${seed.busy ? '<span class="spinner sm"></span> 测试中…' : `${ico('plus', 15)} 测试并添加`}</button>
        </div>
        ${seedResult}
        ${manualList}
        <details class="builtin">
          <summary>${ico('layers', 14)} 内置 IPv6 兜底地址（${builtin.length} 条）</summary>
          <div class="builtin-body">${builtin.map((b) => `<div class="seed-item" style="padding:6px 10px"><span class="seed-ip">${esc(b.ip)}</span><span class="seed-domain">${esc(b.domain)}</span></div>`).join('')}</div>
        </details>
      </section>`
    : `<section class="card card-pad fill-card panel">
        ${cardHeadHTML({ icon: 'globe', title: 'IPv6 手填候选', sub: '本机没有检测到可用的 IPv6 出口，已自动禁用 IPv6 候选测试、动态 IPv6 发现与 IPv6 DNS 诊断。' })}
        <div class="row wrap">
          ${egressBadge}
          ${egressBtn}
        </div>
        <div class="muted" style="font-size:12.5px">如果稍后接入了 IPv6 网络，点击「重新探测 IPv6 出口」即可自动恢复这些功能；当前检测与写入只使用 IPv4。</div>
      </section>`;

  const speedPanel = `<section class="card card-pad fill-card panel">
        ${cardHeadHTML({ icon: 'zap', title: 'cloud 测速路径', sub: '一般不用设置。只有自动测速找不到大文件时，才需要手动填写 cloud.nikke-kr.com 上的资源路径（例如补包分片或 catalog.ndb）。' })}
        <div class="seed-result">
          <div class="sr-head">${ico('info', 15)} 当前缓存：${st.speedCache ? '<span class="badge ok">已设置</span>' : '<span class="badge muted">未设置 · 自动探测</span>'}</div>
          ${st.speedCache ? `<div class="mono path-line" style="font-size:11.5px">${esc(st.speedCache)}</div>` : '<div class="muted" style="font-size:12px">检测时会自动从游戏日志、官方清单与补包分片中寻找可用样本。</div>'}
          ${st.speedMeta?.path && st.speedCache ? `<div class="muted" style="font-size:11.5px">来源 ${esc(st.speedMeta.source || '自动')}${st.speedMeta.version ? ` · 游戏版本 ${esc(st.speedMeta.version)}` : ''}</div>` : ''}
        </div>
        <div class="form-row">
          <input class="input mono grow" id="speed-path" placeholder="/prdenv/.../chunk/xxxx.pak 或完整 URL" autocomplete="off" spellcheck="false" />
        </div>
        <div class="form-row wrap">
          <button class="btn btn-primary" data-action="set-speed" ${speed.busy ? 'disabled' : ''}>${speed.busy ? '<span class="spinner sm"></span> 验证中…' : `${ico('check', 15)} 验证并保存`}</button>
          <button class="btn btn-ghost" data-action="clear-speed" ${!st.speedCache || speed.busy ? 'disabled' : ''}>${ico('trash', 14)} 清除缓存</button>
        </div>
        ${speedResult}
      </section>`;

  const dnsPanel = `<section class="card card-pad fill-card panel">
        ${cardHeadHTML({ icon: 'wifi', title: '内置 DNS 诊断', sub: '检测时所有 DNS 查询并行进行，失败或被污染的服务器会被临时跳过。这里可以单独测试各服务器响应。' })}
        <div class="row wrap">
          <div class="dns-tabs">
            <button class="dns-tab ${dnsFamily === 4 ? 'active' : ''}" data-action="dns-tab" data-family="4">IPv4 DNS · ${st.dnsIPv4Count} 台</button>
            ${v6On ? `<button class="dns-tab ${dnsFamily === 6 ? 'active' : ''}" data-action="dns-tab" data-family="6">IPv6 DNS · ${st.dnsIPv6Count} 台</button>` : ''}
            <button class="dns-tab ${dnsFamily === 'doh' ? 'active' : ''}" data-action="dns-tab" data-family="doh">DoH · ${st.dohCount} 台</button>
          </div>
          <button class="btn btn-ghost btn-sm" data-action="test-dns" ${dns.busy ? 'disabled' : ''}>${dns.busy ? '<span class="spinner sm"></span> 查询中…' : `${ico('play', 13)} 开始测试`}</button>
          <span class="muted" style="font-size:11.5px;margin-left:auto">DoH × ${st.dohCount}（RFC 8484）</span>
        </div>
        ${dnsBody}
      </section>`;

  const filesPanel = `<section class="card card-pad fill-card panel">
        ${cardHeadHTML({ icon: 'folder', title: '环境与文件', sub: '所有数据保存在程序所在目录，移动工具前请连同 backup 与配置文件一起保留。hosts 路径可用环境变量 NIKKE_TOOL_HOSTS 覆盖。' })}
        <div class="kv-list">
          ${kv.map(([k, v]) => `<div class="kv"><span class="k">${k}</span><span class="v" title="${esc(v)}">${esc(v)}</span><button class="mini-link" data-action="copy" data-text="${esc(v)}">${ico('copy', 12)} 复制</button></div>`).join('')}
        </div>
        <div class="row wrap">
          <button class="btn btn-ghost btn-sm" data-action="open-dir">${ico('folder', 14)} 打开数据目录</button>
          <button class="btn btn-ghost btn-sm" data-action="copy" data-text="https://github.com/sa-yuki/nikke-hosts-studio">${ico('external', 14)} 项目主页</button>
          <button class="btn btn-ghost btn-sm" data-action="copy" data-text="https://github.com/beijie318/nikke-hosts-tool" title="本项目基于 beijie318/nikke-hosts-tool 的设计，使用 Go + Wails 重写">${ico('external', 14)} 设计来源</button>
          <span class="muted" style="font-size:11.5px;margin-left:auto">NIKKE Hosts Studio v${esc(st.version)} · Go + Wails</span>
        </div>
      </section>`;

  const tabs = [
    { id: 'ipv6', label: 'IPv6 候选', icon: 'globe', html: ipv6Panel },
    { id: 'speed', label: 'cloud 测速路径', icon: 'zap', html: speedPanel },
    { id: 'dns', label: '内置 DNS 诊断', icon: 'wifi', html: dnsPanel },
    { id: 'files', label: '环境与文件', icon: 'folder', html: filesPanel },
  ];
  const activeTab = tabs.find((t) => t.id === state.settingsTab) || tabs[0];
  return `<div class="page settings-page">
    <div class="settings-tabs" role="tablist" aria-label="高级设置分类">
      ${tabs.map((t) => `<button class="settings-tab ${t.id === activeTab.id ? 'active' : ''}" data-action="settings-tab" data-tab="${t.id}" role="tab" aria-selected="${t.id === activeTab.id ? 'true' : 'false'}">${ico(t.icon, 15)} ${esc(t.label)}</button>`).join('')}
    </div>
    <div class="settings-body">${activeTab.html}</div>
  </div>`;
}

function loadingCard() {
  return `<div class="card card-pad loading-card"><div class="empty"><span class="spinner"></span><b>正在读取本地状态…</b></div></div>`;
}

/* ============================================================
   Render
   ============================================================ */
const VIEWS = { scan: scanView, config: configView, recommend: recommendView, hosts: hostsView, backups: backupsView, defaults: defaultsView, settings: settingsView };

function render() {
  const animate = state.renderedPage !== state.page;
  state.renderedPage = state.page;
  renderSidebar();
  renderTopbar();
  const view = document.getElementById('view');
  const scroll = animate ? 0 : view.scrollTop;
  const groupScroll = document.querySelector('.domain-groups')?.scrollTop || 0;
  view.innerHTML = (VIEWS[state.page] || scanView)();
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

function updateLive() {
  const p = state.progress;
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

function appendLog(line) {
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
  if (count) count.textContent = `${state.log.length} 行`;
  body.scrollTop = body.scrollHeight;
}

/* ============================================================
   Toast / Modal
   ============================================================ */
function toast(message, tone = 'info', ms = 3400, action = null) {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast ${tone}${action ? ' has-action' : ''}`;
  const iconName = tone === 'ok' ? 'checkCircle' : tone === 'warn' ? 'alert' : tone === 'error' ? 'alert' : 'info';
  const actionHtml = action
    ? `<button class="toast-act" data-action="${esc(action.action || 'nav')}"${action.page ? ` data-page="${esc(action.page)}"` : ''}>${esc(action.label)}${ico('arrowRight', 13)}</button>`
    : '';
  el.innerHTML = `${ico(iconName, 17)}<span>${esc(message)}</span>${actionHtml}`;
  if (action) el.querySelector('.toast-act')?.addEventListener('click', () => el.remove());
  root.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, ms);
}

function openModal({ icon = 'info', tone = '', title = '', sub = '', body = '', confirmText = '确认', cancelText = '取消', confirmTone = 'primary', onConfirm = null, cls = '' }) {
  state.modalConfirm = onConfirm;
  const root = document.getElementById('overlay-root');
  root.innerHTML = `<div class="modal-mask" data-action="modal-mask">
    <div class="modal${cls ? ` ${cls}` : ''}" role="dialog" aria-modal="true">
      <div class="modal-head">
        <div class="modal-ico ${tone}">${ico(icon, 20)}</div>
        <div style="min-width:0"><div class="modal-title">${esc(title)}</div>${sub ? `<div class="modal-sub">${esc(sub)}</div>` : ''}</div>
        <button class="modal-close" data-action="modal-close" aria-label="关闭">${ico('x', 16)}</button>
      </div>
      <div class="modal-body">${body}</div>
      <div class="modal-foot">
        ${cancelText ? `<button class="btn btn-ghost" data-action="modal-close">${esc(cancelText)}</button>` : ''}
        <button class="btn btn-${confirmTone}" data-action="modal-confirm">${esc(confirmText)}</button>
      </div>
    </div>
  </div>`;
}

function closeModal() {
  state.modalConfirm = null;
  state.backupPreview = null;
  document.getElementById('overlay-root').innerHTML = '';
}

function entriesPreview(entries) {
  const groups = groupByIP(entries);
  const items = groups.slice(0, 14).map((g) => `<div class="confirm-group">${famBadge(g.family)}<span class="ip">${esc(g.ip)}</span><span class="confirm-domains">${g.domains.map(esc).join('、')}</span></div>`);
  if (groups.length > 14) items.push(`<div class="confirm-item muted">… 以及另外 ${groups.length - 14} 个服务器</div>`);
  return `<div class="confirm-box">${items.join('')}</div>`;
}

/* ---------- 历史 hosts 备份预览 ---------- */
function backupDiffHTML(diff) {
  const added = diff?.added || [];
  const removed = diff?.removed || [];
  const changed = diff?.changed || [];
  const same = diff?.same || [];
  if (!added.length && !removed.length && !changed.length) {
    return `<div class="bp-diff same">
      <span class="bp-diff-ico">${ico('checkCircle', 19)}</span>
      <div class="bp-diff-copy">
        <b>恢复后 NIKKE 记录与当前 hosts 一致</b>
        <span>备份中的 ${same.length} 个域名地址与当前完全相同；恢复仍会替换整个 hosts 文件。</span>
      </div>
    </div>`;
  }
  const rowHTML = (badgeCls, label, it, ips) => `<div class="bp-diff-row">
      <span class="badge ${badgeCls}">${label}</span>
      <span class="bp-diff-domain">${esc(it.domain)}</span>
      <span class="bp-diff-ips">${ips}</span>
    </div>`;
  const rows = [];
  for (const it of changed) {
    rows.push(rowHTML('warn', '变更', it,
      `<code>${esc((it.before || []).join(', '))}</code>${ico('arrowRight', 12)}<code>${esc((it.after || []).join(', '))}</code>`));
  }
  for (const it of added) {
    rows.push(rowHTML('ok', '新增', it, `<code>${esc((it.after || []).join(', '))}</code>`));
  }
  for (const it of removed) {
    rows.push(rowHTML('muted', '移除', it, `<code>${esc((it.before || []).join(', '))}</code>`));
  }
  const total = changed.length + added.length + removed.length;
  const footParts = [];
  if (total > 3) footParts.push(`共 ${total} 个域名有差异，可在上方列表滚动查看`);
  if (same.length) footParts.push(`其余 ${same.length} 个域名保持一致`);
  footParts.push('恢复会替换整个 hosts 文件');
  return `<div class="bp-diff">
    <div class="bp-diff-head">
      <span class="bp-diff-title">${ico('layers', 14)} 恢复后相对当前 hosts 的变化</span>
      <span class="bp-diff-chips">
        ${changed.length ? `<span class="badge warn">变更 ${changed.length}</span>` : ''}
        ${added.length ? `<span class="badge ok">新增 ${added.length}</span>` : ''}
        ${removed.length ? `<span class="badge muted">移除 ${removed.length}</span>` : ''}
      </span>
    </div>
    <div class="bp-diff-list">${rows.join('')}</div>
    <div class="bp-diff-foot">${footParts.join(' · ')}</div>
  </div>`;
}

function backupRecordsHTML(records) {
  if (!records.length) {
    return `<div class="bp-empty">${ico('server', 22)}<b>这份备份里没有 NIKKE 相关记录</b><span>恢复后当前 hosts 中的 NIKKE 记录会被移除，其它行仍按备份内容原样还原。</span></div>`;
  }
  const groups = groupByIP(records).sort((a, b) => b.domains.length - a.domains.length || a.family - b.family || a.ip.localeCompare(b.ip));
  return `<div class="srv-list bp-records">${groups.map((g) => `<div class="srv-group">
      <div class="srv-group-head">
        <span class="badge v${g.family}">IPv${g.family}</span>
        <span class="srv-ip">${esc(g.ip)}</span>
        <span class="srv-count">${g.domains.length} 个域名</span>
      </div>
      <div class="srv-group-rows">${g.entries.map((r) => `<div class="srv-row"><span class="srv-row-domain">${esc(r.domain)}</span></div>`).join('')}</div>
    </div>`).join('')}</div>`;
}

function backupRawHTML(p) {
  const lines = p.lines || [];
  if (!lines.length) {
    return `<div class="bp-empty">${ico('terminal', 22)}<b>备份文件为空</b><span>这份备份没有任何内容，恢复后 hosts 也会变成空文件。</span></div>`;
  }
  const body = lines.map((l, i) => {
    const isComment = l.trim().startsWith('#');
    const isNikke = !isComment && /nikke/i.test(l);
    return `<div class="raw-line${isNikke ? ' is-nikke' : ''}${isComment ? ' is-comment' : ''}"><span class="raw-no">${i + 1}</span><span>${esc(l) || ' '}</span></div>`;
  }).join('');
  return `<div class="bp-raw">${body}</div>
    ${p.truncated ? `<div class="bp-trunc">${ico('info', 13)} 仅预览前 ${lines.length} 行，备份共 ${p.totalLines || 0} 行</div>` : ''}`;
}

function openPreviewModal() {
  const p = state.backupPreview;
  if (!p) return;
  const tab = state.previewTab === 'raw' ? 'raw' : 'records';
  const records = p.records || [];
  const v4 = records.filter((r) => r.family !== 6).length;
  const v6 = records.filter((r) => r.family === 6).length;
  const diff = p.diff || { added: [], removed: [], changed: [], same: [] };
  const diffCount = (diff.changed?.length || 0) + (diff.added?.length || 0) + (diff.removed?.length || 0);
  const stats = `<div class="bp-stats">
    <div class="bp-stat"><span>备份大小</span><b>${fmtSize(p.size || 0)}</b></div>
    <div class="bp-stat"><span>内容行数</span><b>${p.totalLines || 0} 行</b></div>
    <div class="bp-stat"><span>NIKKE 记录</span><b>${records.length} 条${records.length ? `<small>v4 ${v4} · v6 ${v6}</small>` : ''}</b></div>
    <div class="bp-stat"><span>相对当前 hosts</span><b class="${diffCount ? 'warn' : 'ok'}">${diffCount ? `${diffCount} 个域名有差异` : '与当前一致'}</b></div>
  </div>`;
  const pathLine = `<div class="bp-path">${ico('folder', 13)}<code title="${esc(p.path || '')}">${esc(p.path || '')}</code>
    <button class="link-btn" data-action="copy" data-text="${esc(p.path || '')}">${ico('copy', 12)} 复制路径</button></div>`;
  const tabs = `<div class="bp-tabs" role="tablist" aria-label="备份预览内容">
    <button class="bp-tab ${tab === 'records' ? 'active' : ''}" data-action="preview-tab" data-tab="records" role="tab" aria-selected="${tab === 'records'}">${ico('server', 13)} NIKKE 记录 <span class="bp-tab-count">${records.length}</span></button>
    <button class="bp-tab ${tab === 'raw' ? 'active' : ''}" data-action="preview-tab" data-tab="raw" role="tab" aria-selected="${tab === 'raw'}">${ico('terminal', 13)} 原始内容 <span class="bp-tab-count">${p.totalLines || 0} 行</span></button>
  </div>`;
  const pane = tab === 'raw' ? backupRawHTML(p) : backupRecordsHTML(records);
  const body = `${stats}${pathLine}${backupDiffHTML(diff)}${tabs}<div class="bp-pane" role="tabpanel">${pane}</div>`;
  openModal({
    icon: 'eye', title: '备份预览', sub: `${p.time || ''} · ${p.name || ''}`,
    body, cls: 'modal-preview',
    cancelText: '关闭', confirmText: '恢复此备份', confirmTone: 'danger',
    onConfirm: () => { closeModal(); openRestoreModal(p.name); },
  });
}

async function openBackupPreview(name) {
  if (!name) return;
  const seq = ++state.previewSeq;
  state.previewBusy = name;
  try {
    const data = await api.previewBackup(name);
    if (seq !== state.previewSeq) return;
    state.backupPreview = data;
    state.previewTab = 'records';
    openPreviewModal();
  } catch (e) {
    if (seq === state.previewSeq) toast('预览失败：' + (e?.message || e), 'error');
  } finally {
    if (seq === state.previewSeq) state.previewBusy = null;
  }
}

/* ============================================================
   Actions
   ============================================================ */
async function refreshState(silent = true) {
  try {
    const st = await api.getState();
    const first = !state.st;
    state.st = st;
    if (typeof st.ipv6Available === 'boolean') state.egress = st.ipv6Available;
    if (st.ipv6Available === false) {
      if (state.dns.family === 6) state.dns.family = 4;
    }
    if (first) {
      state.scanReq.mode = st.mode || 'auto';
      state.scanReq.domains = new Set((st.domains || []).map((d) => d.domain));
    } else if (!state.scanning) {
      state.scanReq.mode = st.mode || state.scanReq.mode;
    }
    if (st.ipv6Available === false && (state.scanReq.mode === 'ipv6' || state.scanReq.mode === 'both')) {
      state.scanReq.mode = 'ipv4';
    }
    if (!silent) toast('本地状态已刷新', 'ok', 1800);
    return st;
  } catch (e) {
    if (!silent) toast('刷新失败：' + (e.message || e), 'error');
    throw e;
  }
}

async function doRefresh() {
  if (state.refreshing) return;
  state.refreshing = true; render();
  try { await refreshState(true); } catch (_) { /* toast 已提示 */ } finally {
    state.refreshing = false; render();
  }
}

async function startScan() {
  if (state.scanning) return;
  const domains = [...state.scanReq.domains];
  if (!domains.length) { toast('请至少选择一个检测域名', 'warn'); return; }
  state.scanning = true;
  state.scan = null;
  state.results = {};
  state.resultOrder = [];
  state.target = null; state.assetInfo = null;
  state.expanded = new Set();
  state.selectedServer = null;
  state.log = [];
  state.action = null;
  state.progress = { percent: 0, message: '准备开始检测…', phase: '', domain: '' };
  if (state.page !== 'scan') state.page = 'scan';
  render();
  try {
    const res = await api.scan({ domains, mode: state.scanReq.mode, speed: state.scanReq.speed });
    state.scan = res;
    state.results = {};
    state.resultOrder = [];
    for (const r of res.results || []) { state.results[r.domain] = r; state.resultOrder.push(r.domain); }
    state.target = res.target || state.target;
    state.assetInfo = res.assetInfo || state.assetInfo;
    state.scanReq.mode = res.mode || state.scanReq.mode;
    state.scanning = false;
    if (state.demoExpand && state.demoExpand.length) { state.expanded = new Set(state.demoExpand); state.demoExpand = null; }
    state.progress = { percent: 100, message: res.message || '检测完成', phase: 'done', domain: '' };
    toast(
      res.recommended ? '检测完成，推荐清单已更新 · 前往推荐清单写入 hosts' : '检测完成，但本轮没有可用地址',
      res.recommended ? 'ok' : 'warn',
      res.recommended ? 8000 : 4200,
      res.recommended ? { label: '去推荐清单修改 hosts', page: 'recommend' } : null,
    );
    try { await refreshState(true); } catch (_) {}
    render();
  } catch (e) {
    state.scanning = false;
    const msg = String(e?.message || e || '未知错误');
    if (msg.includes('取消')) {
      state.progress = { percent: 0, message: '检测已取消', phase: '', domain: '' };
      toast('检测已取消', 'warn');
    } else {
      state.log.push('错误: ' + msg);
      state.progress = { percent: 0, message: '检测失败：' + msg, phase: '', domain: '' };
      toast('检测失败：' + msg, 'error');
    }
    render();
  }
}

async function cancelScan() {
  try { await api.cancel(); } catch (_) { /* ignore */ }
  toast('正在取消检测…', 'info', 2000);
}

function openApplyModal() {
  const entries = state.st?.entries || [];
  if (!entries.length) { toast('还没有可写入的推荐清单', 'warn'); return; }
  const doms = new Set(entries.map((e) => e.domain)).size;
  const servers = new Set(entries.map((e) => e.ip)).size;
  const body = `
    <div>将把推荐清单中的 <b class="strong">${entries.length}</b> 条地址（集中在 <b class="strong">${servers}</b> 个服务器）写入 hosts，涉及 <b class="strong">${doms}</b> 个域名：</div>
    ${entriesPreview(entries)}
    <div class="banner info">${ico('lock', 15)}<div>点击确认后会弹出 Windows「用户账户控制」，请点 <b>是</b>。写入前会自动备份整个 hosts 文件，只改动清单中列出的域名。</div></div>`;
  openModal({
    icon: 'save', title: '写入推荐清单到 hosts？', sub: '需要管理员权限 · 修改前自动备份', body,
    confirmText: '确认写入 hosts', onConfirm: () => { closeModal(); runHostAction('recommend', '正在请求管理员权限…', () => api.apply(entries), 'hosts 写入完成'); },
  });
}

function openClearHostsModal() {
  const cur = state.st?.current || [];
  if (!cur.length) { toast('hosts 中没有 NIKKE 记录', 'warn'); return; }
  const doms = new Set(cur.map((c) => c.domain)).size;
  const servers = new Set(cur.map((c) => c.ip)).size;
  const rawCount = (state.st?.rawHostsLines || []).length;
  const rawNote = rawCount > cur.length
    ? `<div class="banner warn">${ico('terminal', 15)}<div>另有 <b>${rawCount - cur.length}</b> 行包含 nikke 字样但不是生效记录（例如整行注释 <code># ... nikke ...</code>），清空不会改动它们，可在「hosts 原始行」查看。</div></div>`
    : '';
  const body = `
    <div>将删除 hosts 中 <b class="strong">${cur.length}</b> 条 NIKKE 记录（涉及 <b class="strong">${doms}</b> 个域名、<b class="strong">${servers}</b> 个服务器 IP）：</div>
    ${entriesPreview(cur)}
    <div class="banner danger">${ico('alert', 15)}<div>只移除包含 <b>nikke</b> 的 hosts 记录，其它网站 / 系统记录保持原样；多域名行里只摘掉 NIKKE 域名。清空前会自动完整备份 hosts，之后可在「备份恢复」里找回。</div></div>
    ${rawNote}`;
  openModal({
    icon: 'trash', tone: 'danger', title: '一键清空 NIKKE hosts 配置？', sub: '删除通过本工具写入的 hosts 记录 · 修改前自动备份', body,
    confirmText: `确认清空 ${cur.length} 条记录`, confirmTone: 'danger',
    onConfirm: () => {
      closeModal();
      runHostAction('hosts', '正在请求管理员权限…', () => api.clearHosts(), 'NIKKE hosts 配置已清空', {
        waitingMessage: '请在弹出的「用户账户控制」窗口点击【是】；清空完成后会自动刷新 DNS 缓存。',
        cancelMessage: '你取消了授权，hosts 没有改动。',
        okToast: { text: '清空前的 hosts 已自动备份，可在「备份恢复」里找回', action: { label: '去备份恢复', page: 'backups' } },
      });
    },
  });
}

async function runHostAction(page, waitingTitle, fn, okTitle, opts = {}) {
  state.page = page;
  state.action = { page, status: 'running', title: waitingTitle, message: opts.waitingMessage || '请在弹出的「用户账户控制」窗口点击【是】；如果没有弹窗，请检查任务栏。', log: [] };
  render();
  try {
    const res = await fn();
    if (res.ok) {
      const ok = opts.okMessage || res.message || '完成';
      state.action = { page, status: 'ok', title: okTitle, message: ok, log: res.log || [] };
      toast(ok, 'ok');
    } else if (res.cancelled) {
      state.action = { page, status: 'cancelled', title: '已取消授权', message: res.message || opts.cancelMessage || '没有做任何修改。', log: res.log || [] };
      toast(res.message || opts.cancelMessage || '已取消授权，没有写入', 'warn');
    } else {
      state.action = { page, status: 'warn', title: '操作未完成', message: res.message || '', log: res.log || [] };
      toast(res.message || '操作未完成', 'warn');
    }
  } catch (e) {
    const msg = String(e?.message || e || '未知错误');
    state.action = { page, status: 'error', title: '操作失败', message: msg, log: [] };
    toast('操作失败：' + msg, 'error');
  }
  try { await refreshState(true); } catch (_) {}
  render();
  if (state.action?.status === 'ok' && opts.okToast) {
    toast(opts.okToast.text, 'ok', 6000, opts.okToast.action || null);
  }
  document.querySelector('.action-card')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function openRestoreModal(name) {
  const b = (state.st?.backups || []).find((x) => x.name === name);
  if (!b) { toast('备份不存在，请刷新', 'warn'); return; }
  const body = `
    <div class="confirm-box">
      <div class="confirm-item">${ico('archive', 15)}<b class="strong">${esc(b.time)}</b><span class="muted mono">${esc(b.name)}</span></div>
      <div class="confirm-item muted">大小 ${fmtSize(b.size || 0)} · 路径 ${esc(b.path || '')}</div>
    </div>
    <div class="restore-preview-row">
      <button class="link-btn" data-action="preview" data-name="${esc(b.name)}">${ico('eye', 13)} 先预览这份备份的内容与差异</button>
    </div>
    <div class="banner danger">${ico('alert', 15)}<div><b>恢复会用这份备份替换整个 hosts 文件。</b>备份之后添加或修改的其他域名记录也会一并丢失；如果还想保留，请先复制当前 hosts 文件。</div></div>`;
  openModal({
    icon: 'undo', tone: 'danger', title: '恢复这份备份？', sub: '此操作会覆盖整个 hosts 文件', body,
    confirmText: '确认恢复此备份', confirmTone: 'danger',
    onConfirm: () => { closeModal(); runHostAction('backups', '正在请求管理员权限…', () => api.restore(name), 'hosts 已恢复'); },
  });
}

async function runCheckDefaults() {
  if (state.defaultsBusy) return;
  state.defaultsBusy = true;
  state.defaults = null;
  state.defaultsProgress = { percent: 0, message: '正在体检默认地址…' };
  state.log = [];
  state.action = null;
  render();
  try {
    const res = await api.checkDefaults();
    state.defaults = res;
    const needScan = !!(res.bad || res.dead || res.timeout);
    toast(
      needScan ? `${res.summary || '体检完成'} · 建议重新检测后到推荐清单写入 hosts` : `${res.summary || '体检完成'} · 下一步：前往推荐清单修改 hosts`,
      'ok', 6000,
      needScan ? { label: '去检测台重新检测', page: 'scan' } : { label: '去推荐清单修改 hosts', page: 'recommend' },
    );
  } catch (e) {
    state.log.push('错误: ' + String(e?.message || e));
    toast('体检失败：' + (e?.message || e), 'error');
  } finally {
    state.defaultsBusy = false;
    if (state.page === 'defaults') render();
  }
}

function openMissingModal() {
  const missing = state.defaults?.missing || [];
  if (!missing.length) return;
  const body = `
    <div>体检发现 <b class="strong">${missing.length}</b> 条通过证书校验、但 hosts 中还没有的内置默认记录：</div>
    ${entriesPreview(missing)}
    <div class="banner info">${ico('lock', 15)}<div>确认后会弹出 UAC 请求管理员权限；只会新增这些条目，不会删除你现有的 hosts 记录。</div></div>`;
  openModal({
    icon: 'save', title: '补入缺失的内置记录？', sub: '只新增，不删除现有记录', body, confirmText: '确认补入 hosts',
    onConfirm: () => { closeModal(); runHostAction('defaults', '正在请求管理员权限…', () => api.applyMapping(missing), '缺失记录已补入 hosts'); },
  });
}

async function addSeed() {
  if (state.seed.busy) return;
  if (state.st?.ipv6Available === false) { toast('本机没有可用的 IPv6 出口，IPv6 候选功能已自动禁用', 'warn'); return; }
  const domainEl = document.getElementById('seed-domain');
  const ipEl = document.getElementById('seed-ip');
  const domain = domainEl?.value;
  const ip = (ipEl?.value || '').trim();
  if (!ip) { toast('请先填写 IPv6 地址', 'warn'); ipEl?.focus(); return; }
  state.seed.busy = true; state.seed.result = null;
  render();
  try {
    const res = await api.addV6Seed(domain, ip);
    state.seed.result = res;
    toast(res.usable ? '候选已测试，证书校验通过' : (res.tcpOk ? '候选已保存，但证书不可用' : '候选已保存，但 TCP 连不上'), res.usable ? 'ok' : 'warn');
    try { await refreshState(true); } catch (_) {}
  } catch (e) {
    state.seed.result = { domain, ip, usable: false, tcpOk: false, message: String(e?.message || e) };
    toast(String(e?.message || e), 'error');
  } finally {
    state.seed.busy = false; render();
  }
}

async function removeSeed(domain, ip) {
  try {
    await api.removeV6Seed(domain, ip);
    toast('已移除手填候选', 'ok', 2000);
    await refreshState(true);
  } catch (e) { toast(String(e?.message || e), 'error'); }
  render();
}

async function setSpeedPath(clear = false) {
  if (state.speed.busy) return;
  let raw = '0';
  if (!clear) {
    const el = document.getElementById('speed-path');
    raw = (el?.value || '').trim();
    if (!raw) { toast('请输入资源路径或完整 URL', 'warn'); el?.focus(); return; }
  }
  state.speed.busy = true; state.speed.result = null;
  render();
  try {
    const res = await api.setSpeedPath(raw);
    state.speed.result = res;
    toast(res.message || '已更新测速路径', res.action === 'set' ? 'ok' : 'info');
    try { await refreshState(true); } catch (_) {}
  } catch (e) {
    state.speed.result = { action: 'invalid', message: String(e?.message || e) };
    toast(String(e?.message || e), 'error');
  } finally {
    state.speed.busy = false; render();
  }
}

async function testDNS() {
  if (state.dns.busy) return;
  const family = state.dns.family;
  if (family === 6 && state.st?.ipv6Available === false) { toast('本机没有可用的 IPv6 出口，IPv6 DNS 诊断已自动禁用', 'warn'); return; }
  state.dns.busy = true;
  render();
  try {
    const rows = family === 'doh' ? await api.testDOH() : await api.testDNS(family);
    state.dns.results[family] = rows || [];
    const ok = (rows || []).filter((p) => p.ok).length;
    const label = family === 'doh' ? 'DoH' : `IPv${family} DNS`;
    toast(`${label} 测试完成：${ok} / ${(rows || []).length} 台可用`, 'ok');
  } catch (e) { toast('DNS 测试失败：' + (e?.message || e), 'error'); } finally {
    state.dns.busy = false; render();
  }
}

async function testEgress() {
  if (state.egressBusy) return;
  state.egressBusy = true; render();
  try {
    const ok = await api.testIPv6Egress();
    state.egress = ok;
    try { await refreshState(true); } catch (_) {}
    toast(ok ? '本机 IPv6 出口可用，相关功能已启用' : '本机 IPv6 出口不可用，IPv6 相关检测与功能已自动禁用', ok ? 'ok' : 'warn');
  } catch (e) { toast('探测失败：' + (e?.message || e), 'error'); } finally {
    state.egressBusy = false; render();
  }
}

async function copyText(text, okMsg = '已复制到剪贴板') {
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

/* ============================================================
   Events
   ============================================================ */
function bindEvents() {
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    switch (action) {
      case 'nav':
        changePage(el.dataset.page);
        break;
      case 'refresh':
        doRefresh();
        break;
      case 'mode':
        if (state.scanning) return;
        state.scanReq.mode = el.dataset.mode;
        render();
        try { await api.saveMode(state.scanReq.mode); await refreshState(true); } catch (err) { toast('保存模式失败：' + (err?.message || err), 'error'); }
        break;
      case 'depth':
        if (state.scanning) return;
        state.scanReq.speed = el.dataset.speed === '1';
        render();
        break;
      case 'toggle-domain': {
        if (state.scanning) return;
        const d = el.dataset.domain;
        if (state.scanReq.domains.has(d)) state.scanReq.domains.delete(d); else state.scanReq.domains.add(d);
        render();
        break;
      }
      case 'toggle-region': {
        if (state.scanning) return;
        const g = groupedDomains(state.st?.domains || []).find((x) => x.id === el.dataset.group);
        if (!g) return;
        const allOn = g.domains.every((d) => state.scanReq.domains.has(d.domain));
        for (const d of g.domains) {
          if (allOn) state.scanReq.domains.delete(d.domain);
          else state.scanReq.domains.add(d.domain);
        }
        render();
        break;
      }
      case 'select-all':
        if (state.scanning) return;
        state.scanReq.domains = new Set((state.st?.domains || []).map((d) => d.domain));
        render();
        break;
      case 'select-core':
        if (state.scanning) return;
        state.scanReq.domains = new Set(CORE_DOMAINS.filter((d) => (state.st?.domains || []).some((x) => x.domain === d)));
        render();
        break;
      case 'select-none':
        if (state.scanning) return;
        state.scanReq.domains = new Set();
        render();
        break;
      case 'start':
        startScan();
        break;
      case 'cancel':
        cancelScan();
        break;
      case 'select-server': {
        const ip = el.dataset.ip;
        if (!ip || state.selectedServer === ip) break;
        state.selectedServer = ip;
        state.expanded = new Set();
        render();
        break;
      }
      case 'toggle-cand': {
        const d = el.dataset.domain;
        if (state.expanded.has(d)) state.expanded.delete(d); else state.expanded.add(d);
        const open = state.expanded.has(d);
        const wrap = el.nextElementSibling;
        if (wrap && wrap.classList.contains('cand-wrap')) wrap.classList.toggle('open', open);
        el.closest('.srv-dom')?.classList.toggle('open', open);
        el.setAttribute('aria-expanded', open ? 'true' : 'false');
        break;
      }
      case 'apply-recommended':
        openApplyModal();
        break;
      case 'restore':
        openRestoreModal(el.dataset.name);
        break;
      case 'clear-hosts':
        openClearHostsModal();
        break;
      case 'preview':
        openBackupPreview(el.dataset.name);
        break;
      case 'preview-tab':
        if (state.backupPreview) {
          state.previewTab = el.dataset.tab === 'raw' ? 'raw' : 'records';
          openPreviewModal();
        }
        break;
      case 'dismiss-action':
        state.action = null; render();
        break;
      case 'theme':
        setTheme(el.dataset.theme);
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
        runCheckDefaults();
        break;
      case 'apply-missing':
        openMissingModal();
        break;
      case 'add-seed':
        addSeed();
        break;
      case 'remove-seed':
        removeSeed(el.dataset.domain, el.dataset.ip);
        break;
      case 'set-speed':
        setSpeedPath(false);
        break;
      case 'clear-speed':
        setSpeedPath(true);
        break;
      case 'dns-tab': {
        const fam = el.dataset.family;
        state.dns.family = fam === 'doh' ? 'doh' : (Number(fam) === 6 ? 6 : 4);
        render();
        break;
      }
      case 'settings-tab':
        state.settingsTab = el.dataset.tab || 'ipv6';
        render();
        break;
      case 'test-dns':
        testDNS();
        break;
      case 'test-egress':
        testEgress();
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
        try { await api.openDataDir(); } catch (err) { toast('打开失败：' + (err?.message || err), 'error'); }
        break;
      case 'modal-mask':
        if (e.target === el) closeModal();
        break;
      case 'modal-close':
        closeModal();
        break;
      case 'modal-confirm': {
        const fn = state.modalConfirm;
        if (typeof fn === 'function') fn();
        break;
      }
      default:
        break;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.modalConfirm) closeModal();
    if (e.key === 'Enter' && e.target instanceof HTMLElement) {
      if (e.target.id === 'seed-ip') { e.preventDefault(); addSeed(); }
      if (e.target.id === 'speed-path') { e.preventDefault(); setSpeedPath(false); }
    }
  });
}

function changePage(page) {
  if (!VIEWS[page] || state.page === page) return;
  state.page = page;
  render();
  document.getElementById('view').scrollTop = 0;
}

function bindEngineEvents() {
  onEvent('engine:log', (line) => {
    const text = typeof line === 'string' ? line : String(line ?? '');
    state.log.push(text);
    if (state.log.length > 2000) state.log.splice(0, state.log.length - 2000);
    if (state.page === 'scan' || state.page === 'defaults') appendLog(text);
  });
  onEvent('engine:progress', (p) => {
    if (!p) return;
    state.progress = { ...state.progress, ...p };
    if (p.phase === 'defaults') state.defaultsProgress = { percent: p.percent || 0, message: p.message || '' };
    updateLive();
  });
  onEvent('engine:domain', (info) => {
    if (!info || !info.domain) return;
    if (!state.results[info.domain]) state.resultOrder.push(info.domain);
    state.results[info.domain] = info;
    if (state.page === 'scan' && state.scanning) render();
  });
  onEvent('engine:target', (payload) => {
    if (!payload) return;
    state.target = payload.target || state.target;
    state.assetInfo = payload.assetInfo || state.assetInfo;
    if (state.page === 'scan' && state.scanning) render();
  });
}

/* ============================================================
   Boot
   ============================================================ */
function applyDemoQuery() {
  const q = new URLSearchParams(location.search);
  if (q.get('fast') === '1') window.__demoFast = true;
  const page = q.get('page');
  if (page && VIEWS[page]) state.page = page;
  if (q.get('speed') === '0') state.scanReq.speed = false;
  if (q.get('mode')) state.scanReq.mode = q.get('mode');
  if (q.get('core') === '1') state.scanReq.domains = new Set(CORE_DOMAINS);
  if (q.get('expand') === '1') state.demoExpand = ['cloud.nikke-kr.com', 'nikke-kr.com'];
  return q;
}

async function init() {
  renderTitlebar();
  bindEvents();
  bindEngineEvents();
  applyTheme(state.theme);
  if (themeMedia) {
    const onSystemThemeChange = () => {
      if (state.theme === 'auto' && !state.themeForcedByQuery) applyTheme('auto');
    };
    if (themeMedia.addEventListener) themeMedia.addEventListener('change', onSystemThemeChange);
    else if (themeMedia.addListener) themeMedia.addListener(onSystemThemeChange);
  }
  try { await refreshState(true); } catch (e) { toast('初始化失败：' + (e?.message || e), 'error'); }
  let q = null;
  if (isDemo) q = applyDemoQuery();
  render();
  if (isDemo && q) {
    if (q.get('autoscan') === '1') {
      setTimeout(() => startScan(), 60);
    } else if (q.get('auto') === 'defaults') {
      setTimeout(() => runCheckDefaults(), 60);
    } else if (q.get('modal') === 'apply') {
      setTimeout(() => openApplyModal(), 60);
    } else if (q.get('modal') === 'restore') {
      setTimeout(() => openRestoreModal(state.st?.backups?.[0]?.name), 60);
    } else if (q.get('modal') === 'preview') {
      setTimeout(() => openBackupPreview(state.st?.backups?.[0]?.name), 60);
    }
  }
  if (isDemo && q && q.get('scroll')) {
    setTimeout(() => { const v = document.getElementById('view'); if (v) v.scrollTop = Number(q.get('scroll')) || 0; }, q.get('autoscan') ? 1800 : 400);
  }
}

init();
