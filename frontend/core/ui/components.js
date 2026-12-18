// 共享组件（统一版式语法：Lead 导语 + Card 内容卡 + Console 日志）。
// 所有函数返回 HTML 字符串，无 DOM 依赖，可在 Node 里做快照测试。
import { ico } from '../icons.js';
import { esc, logClass } from '../dom.js';

// 页面导语区：每个页面顶部唯一的「Lead」。
// tone = 'anchor' 表示渐变操作区（待执行/运行中）；其余为白底状态条（ok / warn / info / bad）。
export function leadHTML({ tone = 'anchor', icon = 'info', kicker = '', title = '', sub = '', meta = '', visual = '', actions = '', foot = '', cls = '' }) {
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
export function cardHeadHTML({ icon = '', title = '', sub = '', actions = '' }) {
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
export function leadStatHTML(value, label) {
  return `<span class="lead-stat"><b>${esc(value)}</b>${esc(label)}</span>`;
}

export function consoleHTML(lines, { id = 'log-body', title = 'engine · 实时日志', countId = 'log-count', cls = '', empty = '' } = {}) {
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

// 写入 / 恢复 / 清空等长操作的结果卡片：只渲染在当前页且存在 action 时
export function actionCardHTML(state) {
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

export function radarHTML(active, percent, done) {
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

export function loadingCard() {
  return `<div class="card card-pad loading-card"><div class="empty"><span class="spinner"></span><b>正在读取本地状态…</b></div></div>`;
}
