// 移动端视图注册表：页面 id → 渲染函数 (state) => HTML 字符串。
import { renderView as home } from './home.js';
import { renderView as scan } from './scan.js';
import { renderView as rules } from './rules.js';
import { renderView as settings } from './settings.js';

export const VIEWS = { home, scan, rules, settings };

export function renderPage(state) {
  return (VIEWS[state.page] || home)(state);
}
