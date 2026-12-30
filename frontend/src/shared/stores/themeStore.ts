import { ref, computed } from 'vue';
import type { ThemeMode } from '../types';
import { isDemo, isMobile } from '../api';

const STORAGE_KEY = 'nikke.theme';

export function themeQuery(): ThemeMode | null {
  if (typeof location === 'undefined') return null;
  try {
    const q = new URLSearchParams(location.search).get('theme');
    return q === 'light' || q === 'dark' || q === 'auto' ? q : null;
  } catch {
    return null;
  }
}

export function initialThemePref(): ThemeMode {
  const q = themeQuery();
  if (q) return q;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
  } catch {
    /* ignore */
  }
  return 'auto';
}

const themeMedia =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

const pref = ref<ThemeMode>(initialThemePref());
const systemDark = ref<boolean>(!!themeMedia?.matches);
let initialized = false;
let onApplyHook: ((isDark: boolean) => void) | null = null;

export const effectiveDark = computed<boolean>(() => {
  if (pref.value === 'dark') return true;
  if (pref.value === 'light') return false;
  return systemDark.value;
});

function syncDomAndNative() {
  const dark = effectiveDark.value;
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0d0f14' : '#f6f7f9');
  }
  if (!isDemo && !isMobile && typeof window !== 'undefined') {
    const rt = (window as unknown as { runtime?: Record<string, (...args: unknown[]) => void> }).runtime;
    try {
      if (dark) {
        rt?.WindowSetDarkTheme?.();
        rt?.WindowSetBackgroundColour?.(13, 15, 20, 255);
      } else {
        rt?.WindowSetLightTheme?.();
        rt?.WindowSetBackgroundColour?.(246, 247, 249, 255);
      }
    } catch {
      /* ignore */
    }
  }
  if (isMobile && typeof window !== 'undefined') {
    try {
      (window as unknown as { NikkeNative?: { setSystemBars?: (d: boolean) => void } }).NikkeNative?.setSystemBars?.(dark);
    } catch {
      /* ignore */
    }
  }
  onApplyHook?.(dark);
}

export function setTheme(mode: ThemeMode) {
  if (mode !== 'light' && mode !== 'dark' && mode !== 'auto') return;
  pref.value = mode;
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* ignore */
  }
  syncDomAndNative();
}

export function initTheme(hook?: (isDark: boolean) => void) {
  if (hook) onApplyHook = hook;
  syncDomAndNative();
  if (initialized || !themeMedia) return;
  initialized = true;
  const onChange = (e: MediaQueryListEvent) => {
    systemDark.value = e.matches;
    if (pref.value === 'auto') syncDomAndNative();
  };
  if (themeMedia.addEventListener) themeMedia.addEventListener('change', onChange);
  else if (themeMedia.addListener) themeMedia.addListener(onChange);
}

export function useThemeStore() {
  return {
    pref,
    effectiveDark,
    setTheme,
    initTheme,
  };
}
