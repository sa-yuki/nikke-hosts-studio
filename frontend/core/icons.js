// 内联 SVG 图标集：所有图标统一 24×24 视口、1.8 描边、currentColor，由 ico() 包裹输出。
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
  chevronLeft: '<path d="M15 6l-6 6 6 6"/>',
  chevronRight: '<path d="M9 6l6 6-6 6"/>',
  power: '<path d="M12 3v8"/><path d="M7.4 6.8a7 7 0 1 0 9.2 0"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.5V8H7"/><path d="M12 8v4.2l2.8 1.7"/>',
  smartphone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>',
};

export function ico(name, size = 18, cls = '') {
  const d = ICONS[name] || '';
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
}

// 品牌 Logo（frontend/logo.png，与 index.html 同目录）
export const LOGO = `<img class="brand-logo" src="logo.png" alt="" aria-hidden="true" draggable="false">`;

/* ---------- Win11 风格窗口标题栏（仅 Wails 桌面端启用，浏览器预览与移动端隐藏） ---------- */
const TB_ICONS = {
  min: '<path d="M3 8.5h10"/>',
  max: '<rect x="3.5" y="3.5" width="9" height="9" rx="1.5"/>',
  restore: '<rect x="3" y="5.5" width="7.5" height="7.5" rx="1.3"/><path d="M5.5 5.5V4a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1.5"/>',
  close: '<path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/>',
};
const tbSvg = (name) => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TB_ICONS[name]}</svg>`;

export function winRuntime() {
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

export function winToggleMaximise() {
  winRuntime()?.WindowToggleMaximise?.();
  setTimeout(syncMaxBtn, 80);
}

// 桌面端才绘制自绘标题栏；演示模式与移动端直接返回，保留原生标题栏 / 系统状态栏
export function renderTitlebar({ isDemo, isMobile }) {
  if (isDemo || isMobile) return;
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
