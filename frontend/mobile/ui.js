// 移动端共享 UI 片段：顶栏、底部 Tab、底部弹层外壳、分段控件、空状态、格式化工具。
// 全部是 (state) => HTML 字符串 的纯函数，无 DOM 依赖，可在 Node 里直接渲染做冒烟测试。
import { ico, esc } from '../core/dom.js';
import { pendingRuleCount } from './selectors.js';

export const PAGES = [
  { id: 'home', label: '加速', icon: 'shield', title: '加速' },
  { id: 'scan', label: '检测', icon: 'target', title: '检测' },
  { id: 'rules', label: '规则', icon: 'list', title: '规则' },
  { id: 'settings', label: '设置', icon: 'gear', title: '设置' },
];

export const SUB_TITLES = {
  config: '检测设置',
  ipv6: 'IPv6 候选',
  speed: 'cloud 测速路径',
  dns: '内置 DNS 诊断',
};

/* ---------- 格式化 ---------- */

// "2026-12-16 18:02:11" → "18:02"
export function shortTime(text) {
  const m = String(text || '').match(/(\d{1,2}):(\d{2})/);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : (text || '—');
}

// "2026-12-16 18:02:11" → "12-16 18:02"
export function shortDateTime(text) {
  const s = String(text || '');
  const m = s.match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (m) return `${m[2]}-${m[3]} ${m[4]}:${m[5]}`;
  return s || '—';
}

export function famOf(ip) {
  return String(ip || '').includes(':') ? 6 : 4;
}

export function ipChip(ip) {
  const fam = famOf(ip);
  return `<span class="m-ip v${fam}">${esc(ip)}</span>`;
}

export function badge(text, cls = 'muted') {
  return `<span class="m-badge ${cls}">${esc(text)}</span>`;
}

// 单条 DNS 拦截日志（首页「最近解析」与「解析日志」弹层共用）
export function dnsRowHTML(e) {
  const ips = e.ips || [];
  const bottom = [];
  if (ips.length) bottom.push(e.hit ? `→ ${ips.join(', ')}` : `上游 ${ips.join(', ')}`);
  if (e.note) bottom.push(e.note);
  return `<div class="m-dns-row">
    <span class="m-dns-time">${esc(e.at || '')}</span>
    <div class="m-dns-main">
      <div class="m-dns-top"><span class="mono m-dns-domain">${esc(e.domain || '')}</span><span class="m-qtype">${esc(e.qtype || 'A')}</span></div>
      ${bottom.length ? `<div class="m-dns-bottom">${esc(bottom.join(' · '))}</div>` : ''}
    </div>
    <span class="m-hit ${e.hit ? 'on' : ''}">${e.hit ? '命中' : '直通'}</span>
  </div>`;
}

export function modeLabel(mode) {
  return { auto: '自动', ipv4: '仅 IPv4', ipv6: '仅 IPv6', both: '双栈' }[mode] || '自动';
}

/* ---------- 顶栏 ---------- */

export function topbarHTML(state) {
  const sub = state.subPage;
  const page = PAGES.find((p) => p.id === state.page) || PAGES[0];
  const title = sub ? (SUB_TITLES[sub] || page.title) : page.title;

  let chips = '';
  if (!sub && state.page === 'scan' && state.scanning) {
    chips += `<span class="m-vpn-pill on"><i></i>检测中</span>`;
  }

  const left = sub
    ? `<button class="m-icon-btn m-back-btn" data-action="sub-back" aria-label="返回">${ico('chevronLeft', 22)}</button>`
    : `<span class="m-brand"><img src="logo.png" alt="" draggable="false"></span>`;

  return `${left}
    <div class="m-topbar-title"><b>${esc(title)}</b></div>
    <div class="m-topbar-actions">
      ${chips}
      <button class="m-icon-btn ${state.refreshing ? 'spinning' : ''}" data-action="refresh" aria-label="刷新状态">${ico('refresh', 19)}</button>
    </div>`;
}

/* ---------- 底部 Tab ---------- */

export function tabbarHTML(state) {
  const pending = pendingRuleCount(state);
  return PAGES.map((p) => {
    const active = state.page === p.id;
    const dot = p.id === 'rules' && pending > 0 ? '<i class="m-tab-dot" aria-hidden="true"></i>' : '';
    return `<button class="m-tab ${active ? 'active' : ''}" data-action="nav" data-page="${p.id}" aria-current="${active ? 'page' : 'false'}">
      <span class="m-tab-ico">${ico(p.icon, 21)}${dot}</span>
      <span class="m-tab-label">${p.label}</span>
    </button>`;
  }).join('');
}

/* ---------- 通用块 ---------- */

export function segmentedHTML(action, current, items) {
  return `<div class="m-seg" role="tablist">
    ${items.map(([id, label, count]) => `<button class="m-seg-btn ${current === id ? 'active' : ''}" data-action="${action}" data-tab="${id}" role="tab" aria-selected="${current === id ? 'true' : 'false'}">${esc(label)}${count != null ? `<span class="m-seg-count">${esc(count)}</span>` : ''}</button>`).join('')}
  </div>`;
}

export function emptyHTML(icon, title, text = '', action = '') {
  return `<div class="m-empty">
    <span class="m-empty-ico">${ico(icon, 26)}</span>
    <b>${esc(title)}</b>
    ${text ? `<p>${text}</p>` : ''}
    ${action || ''}
  </div>`;
}

export function loadingHTML(text = '正在读取本地状态…') {
  return `<div class="m-loading"><span class="m-spinner"></span><b>${esc(text)}</b></div>`;
}

export function radarHTML(active, percent, done, size = 176) {
  const pct = Math.max(0, Math.min(100, Math.round(percent || 0)));
  const core = active ? `${pct}<small>%</small>` : (done ? '完成' : '就绪');
  const label = active ? 'SCANNING' : (done ? 'COMPLETE' : 'STANDBY');
  return `<div class="m-radar ${active ? 'is-active' : ''}" style="--radar-size:${size}px" aria-hidden="true">
    <span class="m-radar-ring r1"></span><span class="m-radar-ring r2"></span><span class="m-radar-ring r3"></span>
    <span class="m-radar-cross"></span><span class="m-radar-sweep"></span>
    <span class="m-radar-dot d1"></span><span class="m-radar-dot d2"></span><span class="m-radar-dot d3"></span><span class="m-radar-dot d4"></span>
    <div class="m-radar-core"><b>${core}</b><span>${label}</span></div>
  </div>`;
}

export function busyHTML(busy) {
  if (!busy) return '';
  return `<div class="m-busy" role="status" aria-live="assertive">
    <div class="m-busy-card">
      <span class="m-spinner lg"></span>
      <b>${esc(busy.title || '处理中…')}</b>
      ${busy.message ? `<span>${esc(busy.message)}</span>` : ''}
    </div>
  </div>`;
}

// 底部弹层外壳：统一抓手、标题区、可滚动正文与底部按钮区
export function sheetShellHTML({ icon = '', tone = '', title = '', sub = '', subId = '', body = '', foot = '', cls = '', extraHead = '' }) {
  return `<div class="m-sheet-mask" data-action="sheet-mask">
    <section class="m-sheet ${cls}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="m-sheet-grab"></div>
      <header class="m-sheet-head">
        ${icon ? `<span class="m-sheet-ico ${tone}">${ico(icon, 20)}</span>` : ''}
        <div class="m-sheet-copy"><b>${esc(title)}</b>${sub ? `<span${subId ? ` id="${subId}"` : ''}>${esc(sub)}</span>` : ''}</div>
        ${extraHead}
        <button class="m-sheet-close" data-action="sheet-close" aria-label="关闭">${ico('x', 18)}</button>
      </header>
      <div class="m-sheet-body">${body}</div>
      ${foot ? `<footer class="m-sheet-foot">${foot}</footer>` : ''}
    </section>
  </div>`;
}

// 弹层里的「服务器 → 域名」摘要（最多 10 组，其余折叠成一行提示）
export function serverPreviewHTML(entries, limit = 10) {
  const map = new Map();
  for (const e of entries || []) {
    if (!e || !e.ip) continue;
    if (!map.has(e.ip)) map.set(e.ip, { ip: e.ip, family: famOf(e.ip), domains: [] });
    const g = map.get(e.ip);
    if (!g.domains.includes(e.domain)) g.domains.push(e.domain);
  }
  const groups = [...map.values()].sort((a, b) => b.domains.length - a.domains.length || a.family - b.family || a.ip.localeCompare(b.ip));
  const rows = groups.slice(0, limit).map((g) => `<div class="m-pv-row">
      <span class="m-fam v${g.family}">IPv${g.family}</span>
      <span class="mono m-pv-ip">${esc(g.ip)}</span>
      <span class="m-pv-doms">${esc(g.domains.join('、'))}</span>
    </div>`).join('');
  const more = groups.length > limit ? `<div class="m-pv-more">… 以及另外 ${groups.length - limit} 个服务器</div>` : '';
  return `<div class="m-preview-box">${rows}${more}</div>`;
}
