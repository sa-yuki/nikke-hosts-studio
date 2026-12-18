// 外壳：侧边导航栏与顶栏（页面标题、hosts 状态胶囊、主题切换、刷新按钮）。
// 纯渲染函数：入参 state，返回 HTML 字符串。
import { ico, LOGO } from './icons.js';
import { esc } from './dom.js';
import { NAV } from './constants.js';
import { hostsStatus } from './selectors.js';
import { isDemo } from './runtime.js';

export function renderSidebar(state) {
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

export function renderTopbar(state) {
  const meta = NAV.find((n) => n.id === state.page) || NAV[0];
  const hs = hostsStatus(state.st);
  const themeBtn = (mode, icon, title, label) => `<button class="theme-btn ${state.theme === mode ? 'active' : ''}" data-action="theme" data-theme="${mode}" title="主题：${title}" aria-label="${label}" aria-pressed="${state.theme === mode ? 'true' : 'false'}">${ico(icon, 15)}</button>`;
  document.getElementById('topbar').innerHTML = `
    <div class="topbar-left">
      <div class="page-kicker">${meta.kicker}</div>
      <h1>${meta.title}</h1>
      <div class="page-sub">${meta.desc}</div>
    </div>
    <div class="top-actions">
      <span class="status-pill ${hs.cls}"><span class="dot"></span>${esc(hs.text)}</span>
      <div class="theme-switch" role="group" aria-label="界面主题">
        ${themeBtn('auto', 'monitor', '跟随系统', '跟随系统主题')}
        ${themeBtn('light', 'sun', '浅色', '浅色主题')}
        ${themeBtn('dark', 'moon', '深色', '深色主题')}
      </div>
      <button class="icon-btn ${state.refreshing ? 'spinning' : ''}" data-action="refresh" title="刷新本地状态">${ico('refresh', 17)}</button>
    </div>`;
}
