// 主题：auto / light / dark。
// 手动偏好存 localStorage（nikke.theme），URL ?theme= 仅用于预览/截图；首屏由 index.html 内联脚本先行设置避免闪烁。
import { THEME_MODES } from './constants.js';
import { winRuntime } from './icons.js';
import { toast } from './ui/feedback.js';

const THEME_KEY = 'nikke.theme';
const media = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;

export const themeMedia = media;

export function themeQuery() {
  try {
    const q = new URLSearchParams(location.search).get('theme');
    return (q === 'light' || q === 'dark' || q === 'auto') ? q : null;
  } catch (_) { return null; }
}

export function initialThemePref() {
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
  return media && media.matches ? 'dark' : 'light';
}

// 应用到 DOM（data-theme、color-scheme、主题按钮选中态）与 Wails 原生窗口主题
export function applyTheme(store, pref, persist = false) {
  const { isDemo, isMobile } = store.env;
  if (!THEME_MODES.includes(pref)) pref = 'auto';
  store.update({ theme: pref });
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
  if (!isDemo && !isMobile) {
    try {
      const rt = winRuntime();
      if (resolved === 'dark') rt?.WindowSetDarkTheme?.();
      else rt?.WindowSetLightTheme?.();
    } catch (_) { /* ignore */ }
  }
}

export function setTheme(store, pref) {
  if (!THEME_MODES.includes(pref)) return;
  store.update({ themeForcedByQuery: false });
  applyTheme(store, pref, true);
  const label = { auto: '跟随系统', light: '浅色', dark: '深色' }[pref];
  toast(`界面主题已切换为「${label}」`, 'info', 1800);
}
