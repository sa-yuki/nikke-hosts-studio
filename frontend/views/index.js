// 视图注册表：页面 id → 渲染函数 (state) => HTML 字符串。
import { renderView as scan } from './scan.js';
import { renderView as config } from './config.js';
import { renderView as recommend } from './recommend.js';
import { renderView as hosts } from './hosts.js';
import { renderView as backups } from './backups.js';
import { renderView as defaults } from './defaults.js';
import { renderView as settings } from './settings.js';

export const VIEWS = { scan, config, recommend, hosts, backups, defaults, settings };

export function renderPage(state) {
  return (VIEWS[state.page] || scan)(state);
}
