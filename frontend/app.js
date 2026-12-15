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
};

function ico(name, size = 18, cls = '') {
  const d = ICONS[name] || '';
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
}

const LOGO = `<svg class="brand-logo" viewBox="0 0 48 48" aria-hidden="true">
  <defs><linearGradient id="blg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#60a5fa"/><stop offset=".55" stop-color="#3b82f6"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs>
  <path class="logo-bg" d="M24 2.6l18.2 10.5v21.8L24 45.4 5.8 34.9V13.1L24 2.6z" stroke="url(#blg)" stroke-width="1.6"/>
  <path d="M16.5 32V16l15 16V16" fill="none" stroke="#ffffff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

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
  { id: 'recommend', label: '推荐清单', sub: '核对并写入 hosts', icon: 'list', kicker: 'RECOMMENDATIONS', title: '推荐清单', desc: '核对上次检测结果，一键写入系统 hosts' },
  { id: 'hosts', label: '当前 hosts', sub: '查看生效中的记录', icon: 'server', kicker: 'LIVE HOSTS', title: '当前 hosts', desc: 'hosts 文件中所有 NIKKE 相关记录与原始行' },
  { id: 'backups', label: '备份恢复', sub: '回滚到修改前', icon: 'archive', kicker: 'BACKUP & RESTORE', title: '备份与恢复', desc: '每次写入前自动备份，可随时恢复整个 hosts' },
  { id: 'defaults', label: '地址体检', sub: '检查默认与现有记录', icon: 'pulse', kicker: 'HEALTH CHECK', title: '默认地址体检', desc: '不依赖游戏日志，逐条检查延迟、证书与下载速度' },
  { id: 'settings', label: '高级设置', sub: 'IPv6 · 测速 · 诊断', icon: 'sliders', kicker: 'ADVANCED', title: '高级设置', desc: 'IPv6 候选、cloud 测速路径、DNS 诊断与本地文件' },
];
const MODE_DESC = {
  auto: '每个域名在 IPv4 / IPv6 中只选实测最优的一个地址写入',
  ipv4: '只使用 IPv4 地址，跳过没有 IPv4 节点的域名',
  ipv6: '只使用 IPv6 地址，需要本机具备 IPv6 出口',
  both: '每个域名同时写入一行 IPv4 与一行 IPv6（Windows 通常优先走 IPv6）',
};
const MODE_LABEL = { auto: '自动', ipv4: '仅 IPv4', ipv6: '仅 IPv6', both: '双栈' };
const CORE_DOMAINS = ['nikke-jp.com', 'nikke-kr.com', 'nikke-en.com', 'cloud.nikke-kr.com', 'cos-dev.nikke-kr.com'];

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
  dns: { family: 4, busy: false, results: { 4: null, 6: null } },
  seed: { busy: false, result: null },
  speed: { busy: false, result: null },
  egress: null, egressBusy: false,
  expanded: new Set(),
  modalConfirm: null,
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
   Shared components
   ============================================================ */
function consoleHTML(lines, { id = 'log-body', title = 'engine · 实时日志', tall = false, countId = 'log-count', cls = 'bento-w4' } = {}) {
  const body = lines && lines.length
    ? lines.map((l) => `<span class="log-line ${logClass(l)}">${esc(l) || ' '}</span>`).join('')
    : '<span class="console-empty">等待任务开始…</span>';
  return `<section class="console bento-cell ${cls}">
    <div class="console-head">
      <span class="console-dots"><i></i><i></i><i></i></span>
      <span class="console-title">${ico('terminal', 14)} ${esc(title)}</span>
      <div class="console-tools">
        <span class="console-count" id="${countId}">${(lines || []).length} 行</span>
        <button class="link-btn" data-action="copy-log" data-target="${id}">${ico('copy', 13)} 复制</button>
      </div>
    </div>
    <div class="console-body ${tall ? 'tall' : ''}" id="${id}">${body}</div>
  </section>`;
}

function actionCardHTML() {
  const a = state.action;
  if (!a || a.page !== state.page) return '';
  const iconHtml = a.status === 'running' ? '<span class="spinner"></span>' : ico(a.status === 'ok' ? 'checkCircle' : a.status === 'error' ? 'x' : a.status === 'cancelled' ? 'x' : 'alert', 19);
  return `<div class="action-card bento-cell bento-w4 ${a.status}">
    <div class="action-head">
      <div class="action-ico">${iconHtml}</div>
      <div style="min-width:0"><div class="action-title">${esc(a.title)}</div><div class="action-msg">${esc(a.message || '')}</div></div>
      <div class="spacer"></div>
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
  const domains = st?.domains || [];
  const mode = state.scanReq.mode;
  const speed = state.scanReq.speed;
  const scanning = state.scanning;
  const selected = state.scanReq.domains;
  const downloadCount = domains.filter((d) => selected.has(d.domain) && d.needSpeed).length;
  const pct = scanning ? Math.round(state.progress.percent || 0) : (state.scan ? 100 : 0);
  const done = !!state.scan && !scanning;
  let msg;
  if (scanning) msg = state.progress.message || '准备中…';
  else if (state.scan) msg = `${state.scan.message} · 耗时 ${(state.scan.durationMs / 1000).toFixed(1)} 秒 · 生成于 ${state.scan.startedAt}`;
  else msg = '准备就绪：选择写入模式与检测深度，然后开始检测';

  const modeBtns = ['auto', 'ipv4', 'ipv6', 'both'].map((m) => `<button class="seg-btn ${mode === m ? 'active' : ''}" data-action="mode" data-mode="${m}" ${scanning ? 'disabled' : ''}>${MODE_LABEL[m]}</button>`).join('');
  const chips = domains.map((d) => {
    const on = selected.has(d.domain);
    return `<button class="dchip ${on ? 'on' : ''}" data-action="toggle-domain" data-domain="${esc(d.domain)}" ${scanning ? 'locked disabled' : ''}>
      <span class="dchip-check">${ico('check', 12)}</span>
      <span class="dchip-main"><b>${esc(d.domain)}</b><span class="dchip-role">${esc(d.role)}${d.needSpeed ? ` <span class="dchip-speed">${ico('zap', 10)} 测速</span>` : ''}</span></span>
    </button>`;
  }).join('');

  const channelText = state.target ? `${state.target.label || '可用'}` : (speed ? '自动探测补包分片' : '未启用（快速检测）');

  const hero = `<section class="card bento-cell anchor hero bento-w2 bento-h2">
    <div class="hero-copy">
      <div class="eyebrow">${ico('sparkles', 13)} NIKKE GLOBAL · CDN ROUTE OPTIMIZER</div>
      <h1>让每一次登录与更新，<br/>都走<em>最快的节点</em>。</h1>
      <p>并行查询系统 DNS、公共 DNS 与 DoH，结合 CloudFront / EdgeOne 动态边缘发现，对候选节点逐一进行 TLS 证书校验、TCP 延迟与真实补包分片测速，再生成可一键写入的 hosts 推荐清单。</p>
      <div class="hero-tags">
        <span class="hero-tag">${ico('globe', 13)} ${domains.length} 个游戏域名</span>
        <span class="hero-tag">${ico('shield', 13)} 证书链 · 域名 · 有效期</span>
        <span class="hero-tag">${ico('zap', 13)} 真实补包分片测速</span>
        <span class="hero-tag">${ico('layers', 13)} IPv4 / IPv6 双栈</span>
      </div>
    </div>
    <div class="hero-side">
      ${radarHTML(scanning, state.progress.percent, done)}
      <span class="hero-side-note">${ico(scanning ? 'wifi' : 'checkCircle', 13)} ${scanning ? '正在并行探测节点…' : (done ? '本次检测已完成' : '等待开始检测')}</span>
    </div>
  </section>`;

  const deckConfig = `<section class="card bento-cell deck-config bento-w2">
    <div class="bento-head">
      <div>
        <div class="cell-kicker">${ico('sliders', 14)} 检测设置</div>
        <h2 class="cell-title">写入模式与检测深度</h2>
      </div>
    </div>
    <div class="deck-block">
      <div class="deck-label">IP 写入模式 <small>切换后需要重新检测</small></div>
      <div class="seg">${modeBtns}</div>
      <div class="mode-desc">${ico('info', 14)} ${MODE_DESC[mode]}</div>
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
    <div class="deck-block">
      <div class="deck-label">本次计划</div>
      <div class="plan-card">
        <div class="legend">
          <div class="li">${ico('layers', 14)} <span>已选 <b class="strong">${selected.size}</b> / ${domains.length} 个域名，其中 ${downloadCount} 个会做下载测速</span></div>
          <div class="li">${ico('globe', 14)} <span>写入模式：<b class="strong">${MODE_LABEL[mode]}</b> · 预计 ${speed ? '约 1 分钟' : '约 30 秒'}</span></div>
          <div class="li">${ico('zap', 14)} <span>测速通道：<b class="strong">${esc(channelText)}</b>${state.target?.kbps ? ` · 实测 ${fmtKbps(state.target.kbps)}` : ''}</span></div>
        </div>
      </div>
    </div>
  </section>`;

  const deckDomains = `<section class="card bento-cell deck-domains bento-w2">
    <div class="bento-head">
      <div>
        <div class="cell-kicker">${ico('globe', 14)} 检测域名</div>
        <h2 class="cell-title">选择要探测的域名</h2>
      </div>
      <div class="chips-actions">
        <button class="link-btn" data-action="select-all" ${scanning ? 'disabled' : ''}>全选</button>
        <button class="link-btn" data-action="select-core" ${scanning ? 'disabled' : ''}>核心 5 项</button>
        <button class="link-btn" data-action="select-none" ${scanning ? 'disabled' : ''}>清空</button>
      </div>
    </div>
    <div class="domain-chips">${chips}</div>
    <div class="run-row">
      ${scanning
        ? `<button class="btn btn-danger btn-lg" data-action="cancel">${ico('stop', 16)} 取消检测</button>`
        : `<button class="btn btn-primary btn-lg" data-action="start" ${selected.size ? '' : 'disabled'}>${ico('play', 16)} ${state.scan ? '重新检测' : '开始检测'}</button>`}
      <div class="run-status">
        <div class="progress"><span class="progress-bar" id="scan-bar" style="width:${pct}%"></span></div>
        <div class="progress-txt"><b id="scan-msg">${esc(msg)}</b><span class="pct" id="scan-pct">${pct}%</span></div>
      </div>
    </div>
  </section>`;

  let statsHtml = '';
  let resultsHtml = '';
  const res = state.scan;
  if (res && state.resultOrder.length) {
    const recCount = res.entries?.length || 0;
    const recDomains = new Set((res.entries || []).map((e) => e.domain)).size;
    const secs = (res.durationMs / 1000).toFixed(1);
    const t = res.target;
    const channelVal = t ? '已就绪' : (res.results.some((r) => r.triedSpeed) ? '无样本' : '未启用');
    const channelSub = t ? `${t.label || '测速样本'} · ${fmtKbps(t.kbps)}${t.reliable ? '' : '（仅参考）'}` : (res.speed ? 'cloud 按延迟 + 证书选择' : '快速模式只测延迟与证书');
    statsHtml = `<div class="stats-row">
      <div class="stat bento-cell accent"><div class="stat-label">${ico('list', 13)} 推荐条目</div><div class="stat-value">${recCount}<small>条 / ${recDomains} 域名</small></div><div class="stat-sub">${res.recommended ? `已保存 · 分布在 ${new Set((res.entries || []).map((e) => e.ip)).size} 个服务器` : '没有可写入的地址'}</div></div>
      <div class="stat bento-cell"><div class="stat-label">${ico('target', 13)} 已检测域名</div><div class="stat-value">${res.results.length}<small>个</small></div><div class="stat-sub">写入模式：${MODE_LABEL[res.mode] || res.mode}</div></div>
      <div class="stat bento-cell"><div class="stat-label">${ico('clock', 13)} 扫描耗时</div><div class="stat-value">${secs}<small>秒</small></div><div class="stat-sub">完成于 ${esc(res.startedAt)}</div></div>
      <div class="stat bento-cell"><div class="stat-label">${ico('zap', 13)} 测速通道</div><div class="stat-value" style="font-size:22px">${channelVal}</div><div class="stat-sub" title="${esc(channelSub)}">${esc(channelSub)}</div></div>
    </div>`;
    const callout = res.recommended
      ? `<div class="callout-row">
          <button class="btn btn-primary" data-action="apply-recommended">${ico('save', 16)} 写入 hosts</button>
          <button class="btn btn-ghost" data-action="nav" data-page="recommend">${ico('list', 16)} 查看推荐清单</button>
          <span class="spacer"></span>
          <span class="muted callout-note">写入只改动清单中的域名，并会自动备份整个 hosts</span>
        </div>`
      : `<div class="banner warn bento-cell bento-w4">${ico('alert', 18)}<div><b>本轮没有可用地址（模式：${MODE_LABEL[res.mode] || res.mode}）</b>，已保留上一次的推荐文件。可以切换到「自动」模式或重新检测。</div></div>`;
    const { groups, unselected } = groupScanServers();
    const serverCards = groups.map(serverCardHTML).join('');
    const unselectedHtml = unselected.length
      ? `<div class="section-title"><h2>${ico('alert', 17)} 未选出节点的域名</h2><span class="hint">${unselected.length} 个域名在当前模式下没有可用地址</span></div>
         <div class="results-grid">${unselected.map(domainCard).join('')}</div>`
      : '';
    resultsHtml = `<div class="bento-zone bento-w4 results-zone">
      ${callout}
      <div class="section-title"><h2>${ico('server', 17)} 推荐服务器</h2><span class="hint">${groups.length} 个服务器节点服务 ${recDomains} 个域名 · 同一 IP 的域名放在一起，点击域名展开候选明细</span></div>
      <div class="results-grid">${serverCards}</div>
      ${unselectedHtml}
    </div>`;
  }

  return `<div class="page bento">
    ${hero}
    ${consoleHTML(state.log, { title: 'engine · 检测日志', tall: false, cls: 'bento-w2 bento-h2' })}
    ${deckConfig}
    ${deckDomains}
    ${statsHtml}
    ${resultsHtml}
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

// 服务器卡片：一个 IP 一张卡，下面挂它服务的所有域名（每个域名可单独展开候选明细）
function serverCardHTML(g) {
  const latTxt = g.minMs == null ? '' : (g.minMs === g.maxMs ? `${g.minMs}ms` : `${g.minMs}–${g.maxMs}ms`);
  const doms = g.members.map(({ res, row }) => {
    const open = state.expanded.has(res.domain);
    const meta = [];
    if (row && row.ms != null) meta.push(`<span class="srv-ms ${latClass(row.ms)}">${row.ms}ms</span>`);
    if (row && row.kbps) meta.push(`<span class="chip-speed">单 ${fmtKbps(row.kbps)}</span>`);
    if (row && row.multiKbps) meta.push(`<span class="chip-speed">${row.multiThreads || 4} 线程 ${fmtKbps(row.multiKbps)}</span>`);
    const rows = res.rows || [];
    return `<div class="srv-dom ${open ? 'open' : ''}">
      <button class="srv-dom-head" data-action="toggle-cand" data-domain="${esc(res.domain)}" aria-expanded="${open}">
        <span class="srv-dom-name">${esc(res.domain)}</span>
        <span class="role-tag">${esc(res.role)}</span>
        <span class="srv-dom-meta">${meta.join('')}${ico('chevron', 14, 'srv-chev')}</span>
      </button>
      ${rows.length ? `<div class="cand-wrap ${open ? 'open' : ''}">${candidateListHTML(rows, res.selected || [])}</div>` : ''}
    </div>`;
  }).join('');
  return `<article class="dres selected srv-card">
    <div class="dres-head">
      <div style="min-width:0">
        <div class="srv-ip-line"><span class="badge v${g.family}">IPv${g.family}</span><span class="srv-ip">${esc(g.ip)}</span></div>
        <div class="dres-role">服务器节点 · 服务 ${g.members.length} 个域名${latTxt ? ` · 延迟 ${latTxt}` : ''}</div>
      </div>
      <span class="dres-state"><span class="badge ok">推荐节点</span></span>
    </div>
    <div class="srv-dom-list">${doms}</div>
  </article>`;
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
    return `<div class="page bento">
      ${actionCardHTML()}
      <section class="card bento-cell bento-w4 empty-card">
        <div class="empty">
          <div class="empty-ico">${ico('list', 26)}</div>
          <b>还没有推荐清单</b>
          <p>先在「检测台」运行一次检测，工具会自动把每个域名的推荐地址保存为 hosts-recommended.txt，然后可以在这里核对并写入。</p>
          <button class="btn btn-primary" data-action="nav" data-page="scan">${ico('target', 16)} 去检测台开始检测</button>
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

  return `<div class="page bento">
    ${actionCardHTML()}
    <div class="bento-zone bento-w3 stack">
      <section class="card bento-cell recommend-list">
        <div class="card-head">
          <div>
            <div class="card-title">${ico('list', 18, 'ct-ico')} 推荐 hosts 清单</div>
            <div class="card-sub">生成于 ${esc(st.recommendedTime || '未知')} · 共 ${entries.length} 条地址 / ${domainCount} 个域名 / ${groups.length} 个服务器 · ${esc(st.modeLabel || '')}</div>
          </div>
          <div class="row">
            <button class="btn btn-primary" data-action="apply-recommended" ${state.action?.status === 'running' ? 'disabled' : ''}>${ico('save', 16)} 写入 hosts</button>
          </div>
        </div>
        <div class="srv-list">${groupedHtml}</div>
      </section>
      <details class="builtin bento-cell">
        <summary>${ico('terminal', 14)} 查看原始 hosts-recommended.txt</summary>
        <div class="builtin-body">${rawLines.map((l) => `<div class="raw-line"><span class="${l.startsWith('#') ? 'raw-comment' : 'raw-addr'}">${esc(l) || ' '}</span></div>`).join('')}</div>
      </details>
    </div>
    <div class="bento-zone bento-w1 stack side-stack">
      <section class="card bento-cell">
        <div class="card-title" style="margin-bottom:16px">${ico('shield', 17, 'ct-ico')} 写入前请知悉</div>
        <div class="steps">
          <div class="step"><span class="step-num">1</span><div class="step-txt"><b>弹出 UAC 授权</b>：点击写入后 Windows 会询问管理员权限，请选择「是」。</div></div>
          <div class="step"><span class="step-num">2</span><div class="step-txt"><b>自动备份</b>：修改前把整个 hosts 文件复制到 backup 目录，随时可恢复。</div></div>
          <div class="step"><span class="step-num">3</span><div class="step-txt"><b>只改清单域名</b>：替换或清理目标域名的旧记录，其它记录、注释与对齐方式原样保留。</div></div>
          <div class="step"><span class="step-num">4</span><div class="step-txt"><b>刷新并复核</b>：写入后自动执行 ipconfig /flushdns，并按 hosts 重新解析确认生效。</div></div>
        </div>
      </section>
      <section class="card bento-cell">
        <div class="card-title" style="margin-bottom:14px">${ico('pulse', 17, 'ct-ico')} 与当前 hosts 对比</div>
        <div class="row wrap" style="gap:8px">
          <span class="badge ok">已一致 ${same} 个域名</span>
          <span class="badge warn">需更新 ${diff} 个域名</span>
          <span class="badge muted">未写入 ${missing} 个域名</span>
        </div>
        <p class="muted" style="font-size:12px;margin-top:14px;line-height:1.7">写入会以这份清单为准更新目标域名，清单以外的 hosts 记录不会被改动。检测后如果切换过 IP 模式，请重新检测以生成对应清单。</p>
        <div class="row wrap" style="margin-top:16px;gap:10px">
          <button class="btn btn-ghost btn-sm" data-action="nav" data-page="hosts">${ico('server', 14)} 查看当前 hosts</button>
          <button class="btn btn-ghost btn-sm" data-action="nav" data-page="scan">${ico('refresh', 14)} 重新检测</button>
        </div>
      </section>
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
    : `<div class="empty" style="padding:30px"><div class="empty-ico">${ico('server', 24)}</div><b>hosts 里还没有 NIKKE 记录</b><p>运行一次检测并写入推荐清单后，这里会列出所有生效中的 NIKKE 记录。</p></div>`;

  return `<div class="page bento">
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-label">${ico('server', 13)} 生效记录</div><div class="stat-value">${cur.length}<small>条</small></div><div class="stat-sub">仅统计包含 nikke 且地址可用的行</div></div>
      <div class="stat-card"><div class="stat-label">${ico('globe', 13)} IPv4 记录</div><div class="stat-value">${v4}<small>条</small></div><div class="stat-sub">A 记录</div></div>
      <div class="stat-card"><div class="stat-label">${ico('layers', 13)} IPv6 记录</div><div class="stat-value">${v6}<small>条</small></div><div class="stat-sub">AAAA 记录 · Windows 通常优先使用</div></div>
      <div class="stat-card"><div class="stat-label">${ico('pulse', 13)} 同步状态</div><div class="stat-value stat-value-text">${esc(summary)}</div><div class="stat-sub">${st.entries?.length ? '与 hosts-recommended.txt 对比' : '尚无推荐清单可供对比'}</div></div>
    </div>
    <section class="card bento-cell hosts-records bento-w2">
      <div class="card-head">
        <div><div class="card-title">${ico('server', 18, 'ct-ico')} NIKKE 生效记录</div><div class="card-sub">hosts 位置：<span class="mono" style="user-select:text">${esc(st.paths.hosts)}</span></div></div>
        <button class="btn btn-ghost btn-sm" data-action="refresh">${ico('refresh', 14)} 刷新</button>
      </div>
      ${cur.length ? `<div class="srv-list">${groupedHosts}</div>` : `<div class="empty" style="padding:34px"><div class="empty-ico">${ico('server', 24)}</div><b>hosts 里还没有 NIKKE 记录</b><p>运行一次检测并写入推荐清单后，这里会列出所有生效中的记录。</p><button class="btn btn-primary btn-sm" data-action="nav" data-page="scan">${ico('target', 14)} 去检测</button></div>`}
    </section>
    <section class="card bento-cell hosts-raw bento-w2">
      <div class="card-head">
        <div><div class="card-title">${ico('terminal', 17, 'ct-ico')} hosts 原始行</div><div class="card-sub">包含 nikke 字样的原始文本行（未写入任何内容，仅展示）</div></div>
      </div>
      ${rawHtml}
    </section>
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
    ? `<div class="bak-list">${backups.map((b, i) => `<div class="bak-item">
        <div class="bak-ico">${ico('archive', 18)}</div>
        <div class="bak-info"><b>${esc(b.time)} ${i === 0 ? '<span class="latest-tag">最新</span>' : ''}</b><span title="${esc(b.name)}">${esc(b.name)}</span></div>
        <div class="bak-side">
          <span class="bak-size">${fmtSize(b.size || 0)}</span>
          <button class="btn btn-ghost btn-sm" data-action="restore" data-name="${esc(b.name)}" ${running ? 'disabled' : ''}>${ico('undo', 14)} 恢复此备份</button>
        </div>
      </div>`).join('')}</div>`
    : `<div class="empty"><div class="empty-ico">${ico('archive', 24)}</div><b>还没有任何备份</b><p>每次写入 hosts 之前，工具都会把原始 hosts 完整复制到 backup 目录，成功写入后这里就会出现第一份备份。</p></div>`;

  return `<div class="page bento">
    ${actionCardHTML()}
    <section class="card bento-cell backups-list bento-w3">
      <div class="card-head">
        <div><div class="card-title">${ico('archive', 18, 'ct-ico')} hosts 备份 <span class="badge muted">${backups.length} 份</span></div><div class="card-sub">保存在 <span class="mono" style="user-select:text">${esc(st.paths.backupDir)}</span></div></div>
        <button class="btn btn-ghost btn-sm" data-action="refresh">${ico('refresh', 14)} 刷新</button>
      </div>
      ${list}
    </section>
    <div class="banner warn bento-cell bento-w1 backup-warn">${ico('alert', 22)}<div><b>恢复会替换整个 hosts 文件。</b>如果之后还改过其他域名，请先保存这些改动；恢复成功后会自动刷新 DNS 缓存，并记录到 apply-log.txt。</div></div>
    ${consoleHTML(st.applyLogTail || [], { id: 'apply-log-body', title: 'apply-log.txt · 最近操作', tall: true, cls: 'bento-w4' })}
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
  const cta = `<section class="card bento-cell anchor default-cta bento-w2">
    <div class="anchor-ico">${ico('pulse', 24)}</div>
    <div class="default-cta-copy">
      <div class="cell-kicker on-anchor">${ico('shield', 13)} HEALTH CHECK</div>
      <h2>按默认地址体检</h2>
      <p>逐条检查 hosts 现有记录与内置默认地址：TCP 443 延迟、TLS 证书链 / 域名 / 有效期；下载类域名在证书通过且有可用资源路径时额外测速。整个过程不依赖游戏日志，也不会修改 hosts。</p>
    </div>
    <div class="default-cta-foot">
      <button class="btn btn-on-anchor" data-action="check-defaults" ${busy ? 'disabled' : ''}>${busy ? `<span class="spinner sm"></span> 体检中…` : `${ico('play', 16)} 开始体检`}</button>
      ${busy
        ? `<div class="run-status"><div class="progress on-anchor-progress"><span class="progress-bar" style="width:${Math.round(prog.percent || 0)}%"></span></div><div class="progress-txt"><b id="scan-msg">${esc(prog.message || '正在体检默认地址…')}</b><span class="pct" id="scan-pct">${Math.round(prog.percent || 0)}%</span></div></div>`
        : `<span class="anchor-note">${ico('checkCircle', 14)} 不修改 hosts · 不依赖游戏日志</span>`}
    </div>
  </section>`;

  const infoCard = `<section class="card bento-cell check-info bento-w2">
    <div class="bento-head">
      <div>
        <div class="cell-kicker">${ico('list', 14)} 体检范围</div>
        <h2 class="cell-title">三项检查，逐条给出结论</h2>
      </div>
    </div>
    <div class="check-list">
      <div class="check-item"><span class="check-ico">${ico('wifi', 18)}</span><div><b>TCP 443 延迟</b><span>逐条连接默认地址与 hosts 现有记录，记录响应耗时。</span></div></div>
      <div class="check-item"><span class="check-ico">${ico('shield', 18)}</span><div><b>TLS 证书链 / 域名 / 有效期</b><span>严格校验证书链、域名匹配与有效期，异常会给出原因。</span></div></div>
      <div class="check-item"><span class="check-ico">${ico('zap', 18)}</span><div><b>下载类域名测速</b><span>证书通过且有可用资源路径时，额外测量下载吞吐。</span></div></div>
    </div>
  </section>`;

  let resultHtml = '';
  if (r) {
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
    const adviceCls = (r.bad || r.dead) ? 'warn' : (r.missing?.length ? 'info' : 'ok');
    const abnormal = (r.bad || 0) + (r.dead || 0) + (r.timeout || 0);
    resultHtml = `<section class="card bento-cell summary-card bento-w2">
        <div class="bento-head">
          <div>
            <div class="cell-kicker">${ico('pulse', 14)} 体检结果</div>
            <h2 class="cell-title">${r.ok} 条可用 · ${abnormal} 条异常</h2>
          </div>
          <span class="summary-time">${esc(r.generatedAt || '')}</span>
        </div>
        <div class="def-summary">${chips}</div>
        <div class="summary-txt">报告已保存到 default-check.txt</div>
        ${r.missing?.length ? `<div class="callout-row"><button class="btn btn-primary" data-action="apply-missing" ${running ? 'disabled' : ''}>${ico('save', 16)} 把 ${r.missing.length} 条通过检查的内置记录写入 hosts</button><span class="muted callout-note">只会新增缺失记录，不会删除现有条目</span></div>` : ''}
      </section>
      <div class="banner ${adviceCls} bento-cell bento-w2 advice-card">${ico('info', 20)}<div>${esc(r.advice || '')}</div></div>
      <section class="card bento-cell bento-w4 defaults-table-card">
        <div class="card-head">
          <div><div class="card-title">${ico('list', 17, 'ct-ico')} 逐条体检明细</div><div class="card-sub">默认地址与 hosts 现有记录合并检查，缺失项会单独标注</div></div>
        </div>
        <div class="table-wrap">
          <table class="tbl def-table">
            <thead><tr><th>域名</th><th>IP</th><th>来源</th><th>延迟</th><th>证书</th><th>下载速度</th><th>说明</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </section>`;
  }
  return `<div class="page bento">
    ${actionCardHTML()}
    ${cta}
    ${infoCard}
    ${resultHtml}
    ${consoleHTML(state.log, { title: 'engine · 体检日志', cls: 'bento-w4' })}
  </div>`;
}

/* ============================================================
   View: settings
   ============================================================ */
function settingsView() {
  const st = state.st;
  if (!st) return `<div class="page">${loadingCard()}</div>`;
  const domains = st.domains || [];
  const manual = st.v6Seeds || [];
  const builtin = st.builtinV6 || [];
  const seed = state.seed;
  const speed = state.speed;
  const dns = state.dns;
  const dnsRows = dns.results[dns.family];

  const egressBadge = state.egress === true ? '<span class="badge ok">IPv6 出口可用</span>' : state.egress === false ? '<span class="badge bad">IPv6 出口不可用</span>' : '<span class="badge muted">出口未探测</span>';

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
    ? (dnsRows.length ? `<div class="table-wrap" style="max-height:280px"><table class="tbl probe-tbl"><thead><tr><th>服务器</th><th>状态</th><th>耗时</th><th>返回地址</th></tr></thead><tbody>${dnsRows.map((p) => `<tr>
        <td class="ip-cell">${esc(p.server)}</td>
        <td>${p.ok ? '<span class="badge ok">OK</span>' : '<span class="badge bad">超时 / 失败</span>'}</td>
        <td class="num dim">${p.ok ? `${p.ms} ms` : '—'}</td>
        <td class="ip-cell" style="font-weight:400">${p.ips?.length ? esc(p.ips.slice(0, 2).join(', ')) : '<span class="muted">无记录</span>'}</td>
      </tr>`).join('')}</tbody></table></div>` : '<div class="muted" style="font-size:12.5px">没有结果</div>')
    : `<div class="muted" style="font-size:12.5px">用内置 ${dns.family === 6 ? 'IPv6' : 'IPv4'} DNS 查询 <span class="mono">dns.alidns.com</span> 的 ${dns.family === 6 ? 'AAAA' : 'A'} 记录，检验哪些 DNS 在当前网络下可用。</div>`;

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

  return `<div class="page bento">
    <div class="settings-grid">
      <section class="panel bento-cell">
        <div class="panel-head">
          <div class="panel-ico violet">${ico('globe', 18)}</div>
          <div style="flex:1;min-width:0"><div class="panel-title">IPv6 手填候选</div><div class="panel-sub">动态发现失败时作为兜底，也会和内置候选一起参与检测。只接受全局单播地址，不支持 fe80:: / fc00:: / ::1。</div></div>
        </div>
        <div class="row wrap">
          ${egressBadge}
          <button class="btn btn-ghost btn-sm" data-action="test-egress" ${state.egressBusy ? 'disabled' : ''}>${state.egressBusy ? '<span class="spinner sm"></span> 探测中…' : `${ico('wifi', 14)} 探测 IPv6 出口`}</button>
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
      </section>

      <section class="panel bento-cell">
        <div class="panel-head">
          <div class="panel-ico">${ico('zap', 18)}</div>
          <div style="flex:1;min-width:0"><div class="panel-title">cloud 测速路径</div><div class="panel-sub">一般不用设置。只有自动测速找不到大文件时，才需要手动填写 cloud.nikke-kr.com 上的资源路径（例如补包分片或 catalog.ndb）。</div></div>
        </div>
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
      </section>

      <section class="panel bento-cell">
        <div class="panel-head">
          <div class="panel-ico green">${ico('wifi', 18)}</div>
          <div style="flex:1;min-width:0"><div class="panel-title">内置 DNS 诊断</div><div class="panel-sub">检测时所有 DNS 查询并行进行，失败或被污染的服务器会被临时跳过。这里可以单独测试各服务器响应。</div></div>
        </div>
        <div class="row wrap">
          <div class="dns-tabs">
            <button class="dns-tab ${dns.family === 4 ? 'active' : ''}" data-action="dns-tab" data-family="4">IPv4 DNS · ${st.dnsIPv4Count} 台</button>
            <button class="dns-tab ${dns.family === 6 ? 'active' : ''}" data-action="dns-tab" data-family="6">IPv6 DNS · ${st.dnsIPv6Count} 台</button>
          </div>
          <button class="btn btn-ghost btn-sm" data-action="test-dns" ${dns.busy ? 'disabled' : ''}>${dns.busy ? '<span class="spinner sm"></span> 查询中…' : `${ico('play', 13)} 开始测试`}</button>
          <span class="muted" style="font-size:11.5px;margin-left:auto">DoH × ${st.dohCount}（doh.pub）</span>
        </div>
        ${dnsBody}
      </section>

      <section class="panel bento-cell">
        <div class="panel-head">
          <div class="panel-ico pink">${ico('folder', 18)}</div>
          <div style="flex:1;min-width:0"><div class="panel-title">环境与文件</div><div class="panel-sub">所有数据保存在程序所在目录，移动工具前请连同 backup 与配置文件一起保留。hosts 路径可用环境变量 NIKKE_TOOL_HOSTS 覆盖。</div></div>
        </div>
        <div class="kv-list">
          ${kv.map(([k, v]) => `<div class="kv"><span class="k">${k}</span><span class="v" title="${esc(v)}">${esc(v)}</span><button class="mini-link" data-action="copy" data-text="${esc(v)}">${ico('copy', 12)} 复制</button></div>`).join('')}
        </div>
        <div class="row wrap">
          <button class="btn btn-ghost btn-sm" data-action="open-dir">${ico('folder', 14)} 打开数据目录</button>
          <button class="btn btn-ghost btn-sm" data-action="copy" data-text="https://github.com/sa-yuki/nikke-hosts-studio">${ico('external', 14)} 项目主页</button>
          <span class="muted" style="font-size:11.5px;margin-left:auto">NIKKE Hosts Studio v${esc(st.version)} · Go + Wails</span>
        </div>
      </section>
    </div>
  </div>`;
}

function loadingCard() {
  return `<div class="card bento-cell bento-w4 loading-card"><div class="empty"><span class="spinner"></span><b>正在读取本地状态…</b></div></div>`;
}

/* ============================================================
   Render
   ============================================================ */
const VIEWS = { scan: scanView, recommend: recommendView, hosts: hostsView, backups: backupsView, defaults: defaultsView, settings: settingsView };

function render() {
  const animate = state.renderedPage !== state.page;
  state.renderedPage = state.page;
  renderSidebar();
  renderTopbar();
  const view = document.getElementById('view');
  const scroll = animate ? 0 : view.scrollTop;
  view.innerHTML = (VIEWS[state.page] || scanView)();
  view.firstElementChild?.classList.toggle('enter', animate);
  view.scrollTop = scroll;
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
  const empty = body.querySelector('.console-empty');
  if (empty) empty.remove();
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
function toast(message, tone = 'info', ms = 3400) {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast ${tone}`;
  const iconName = tone === 'ok' ? 'checkCircle' : tone === 'warn' ? 'alert' : tone === 'error' ? 'alert' : 'info';
  el.innerHTML = `${ico(iconName, 17)}<span>${esc(message)}</span>`;
  root.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, ms);
}

function openModal({ icon = 'info', tone = '', title = '', sub = '', body = '', confirmText = '确认', cancelText = '取消', confirmTone = 'primary', onConfirm = null }) {
  state.modalConfirm = onConfirm;
  const root = document.getElementById('overlay-root');
  root.innerHTML = `<div class="modal-mask" data-action="modal-mask">
    <div class="modal" role="dialog" aria-modal="true">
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
  document.getElementById('overlay-root').innerHTML = '';
}

function entriesPreview(entries) {
  const groups = groupByIP(entries);
  const items = groups.slice(0, 14).map((g) => `<div class="confirm-group">${famBadge(g.family)}<span class="ip">${esc(g.ip)}</span><span class="confirm-domains">${g.domains.map(esc).join('、')}</span></div>`);
  if (groups.length > 14) items.push(`<div class="confirm-item muted">… 以及另外 ${groups.length - 14} 个服务器</div>`);
  return `<div class="confirm-box">${items.join('')}</div>`;
}

/* ============================================================
   Actions
   ============================================================ */
async function refreshState(silent = true) {
  try {
    const st = await api.getState();
    const first = !state.st;
    state.st = st;
    if (first) {
      state.scanReq.mode = st.mode || 'auto';
      state.scanReq.domains = new Set((st.domains || []).map((d) => d.domain));
    } else if (!state.scanning) {
      state.scanReq.mode = st.mode || state.scanReq.mode;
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
    toast(res.recommended ? '检测完成，推荐清单已更新' : '检测完成，但本轮没有可用地址', res.recommended ? 'ok' : 'warn');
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

async function runHostAction(page, waitingTitle, fn, okTitle) {
  state.page = page;
  state.action = { page, status: 'running', title: waitingTitle, message: '请在弹出的「用户账户控制」窗口点击【是】；如果没有弹窗，请检查任务栏。', log: [] };
  render();
  try {
    const res = await fn();
    if (res.ok) {
      state.action = { page, status: 'ok', title: okTitle, message: res.message || '完成', log: res.log || [] };
      toast(res.message || okTitle, 'ok');
    } else if (res.cancelled) {
      state.action = { page, status: 'cancelled', title: '已取消授权', message: res.message || '没有做任何修改。', log: res.log || [] };
      toast(res.message || '已取消授权，没有写入', 'warn');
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
    toast(res.summary || '体检完成', 'ok');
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
  state.dns.busy = true;
  render();
  try {
    const rows = await api.testDNS(family);
    state.dns.results[family] = rows || [];
    const ok = (rows || []).filter((p) => p.ok).length;
    toast(`IPv${family} DNS 测试完成：${ok} / ${(rows || []).length} 台可用`, 'ok');
  } catch (e) { toast('DNS 测试失败：' + (e?.message || e), 'error'); } finally {
    state.dns.busy = false; render();
  }
}

async function testEgress() {
  if (state.egressBusy) return;
  state.egressBusy = true; render();
  try {
    state.egress = await api.testIPv6Egress();
    toast(state.egress ? '本机 IPv6 出口可用' : '本机 IPv6 出口不可用（不影响 IPv4 检测）', state.egress ? 'ok' : 'warn');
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
      case 'dismiss-action':
        state.action = null; render();
        break;
      case 'theme':
        setTheme(el.dataset.theme);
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
      case 'dns-tab':
        state.dns.family = Number(el.dataset.family) === 6 ? 6 : 4;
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
    }
  }
  if (isDemo && q && q.get('scroll')) {
    setTimeout(() => { const v = document.getElementById('view'); if (v) v.scrollTop = Number(q.get('scroll')) || 0; }, q.get('autoscan') ? 1800 : 400);
  }
}

init();
