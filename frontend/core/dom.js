// 通用工具：HTML 转义、数值格式化、状态徽标与日志着色。
// 纯函数、无 DOM 依赖，可在 Node 测试里直接导入。
import { ico } from './icons.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const fmtKbps = (k) => {
  if (k == null) return '—';
  if (k >= 1024) return `${(k / 1024).toFixed(1)} MB/s`;
  return `${k} KB/s`;
};

export const fmtSize = (bytes) => (bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`);

export const famBadge = (f) => `<span class="badge v${f === 6 ? 6 : 4}">IPv${f === 6 ? 6 : 4}</span>`;

export const SOURCE_LABEL = { hosts: 'hosts', system_dns: '系统 DNS', seed: '内置 v4', sibling: '同族', v6seed: '手填 v6', dynamic_v6: '动态 v6', dynamic_v4: '动态 v4' };

// 联机网关候选的稳定性徽标（仅 row.stats 存在时渲染）
export function stabilityBadge(row) {
  const s = row && row.stats;
  if (!s || !s.samples) return '';
  const warn = (s.spikes || 0) > 0 || (s.fails || 0) > 0;
  const parts = [`P95 ${s.p95Ms}ms`];
  if (s.jitterMs) parts.push(`抖动 ${s.jitterMs}ms`);
  if (s.spikes) parts.push(`重传 ${s.spikes}`);
  if (s.fails) parts.push(`失败 ${s.fails}`);
  const title = `稳定性采样 ${s.samples} 次${s.fails ? ` · 失败 ${s.fails}` : ''} · 最小 ${s.minMs}ms · 平均 ${s.avgMs}ms · P95 ${s.p95Ms}ms · 最大 ${s.maxMs}ms · 抖动 ${s.jitterMs}ms · 重传尖峰 ${s.spikes}`;
  return `<span class="badge ${warn ? 'warn' : 'muted'}" title="${esc(title)}">${esc(parts.join(' · '))}</span>`;
}

export function srcTags(sources) {
  return `<span class="src-tags">${(sources || []).map((s) => `<span class="src-tag ${s === 'hosts' ? 'hosts' : (s.startsWith('dynamic_v6') || s === 'v6seed' ? 'v6' : '')}">${esc(SOURCE_LABEL[s] || s)}</span>`).join('')}</span>`;
}

export function certStateBadge(row) {
  const st = row.certState || row.cert;
  const text = row.certText || row.cert;
  if (st === 'ok' || text === 'OK') return '<span class="badge ok">证书 OK</span>';
  if (st === 'dead' || text === '不通') return '<span class="badge muted">不通</span>';
  if (st === 'timeout' || text === '超时') return '<span class="badge warn">证书超时</span>';
  if (st === 'mismatch' || text === '不符' || text === '域名不符') return `<span class="badge warn" title="${esc(row.certNote || '')}">证书不符</span>`;
  if (st === 'invalid' || text === '过期' || text === '不受信') return `<span class="badge bad" title="${esc(row.certNote || '')}">证书${esc(text === 'invalid' ? '无效' : text)}</span>`;
  return `<span class="badge bad" title="${esc(row.certNote || '')}">证书失败</span>`;
}

export function latClass(ms) { if (ms == null) return 'bad'; if (ms < 50) return 'good'; if (ms < 120) return 'mid'; return ''; }

// 引擎日志按关键字着色：错误 / 成功 / 阶段标题 / 参考信息 / 提示
export function logClass(line) {
  if (/^\s*$/.test(line)) return 'l-dim';
  if (/无可用|连不上|失败|不符|过期|不受信|错误|没有可用 IP/.test(line)) return 'l-err';
  if (/→ 选中|检测完成|已保存到|推荐 hosts 清单|通过证书校验|都正常/.test(line)) return 'l-good';
  if (/^\[\d+\/\d+\]|════/.test(line)) return 'l-title';
  if (/测速路径|参考信息|使用.*地址|官方启动器游戏版本|官方 CDN 清单/.test(line)) return 'l-accent';
  if (/注意|跳过|未找到|只找到|取消|参考样本/.test(line)) return 'l-warn';
  return '';
}

// 单条日志行（内联日志详情用）
export function logLinesHTML(lines, emptyText = '') {
  if (!lines || !lines.length) return `<div class="log-line l-dim">${esc(emptyText)}</div>`;
  return lines.map((l) => `<div class="log-line ${logClass(l)}">${esc(l) || ' '}</div>`).join('');
}

export { ico };
