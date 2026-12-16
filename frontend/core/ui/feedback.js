// 反馈层：右下角 Toast 提示。纯 DOM 操作，无业务依赖。
import { ico } from '../icons.js';
import { esc } from '../dom.js';

// tone: info / ok / warn / error；action 可选 { label, action, page }，点击后按 data-action 走全局事件委托
export function toast(message, tone = 'info', ms = 3400, action = null) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${tone}${action ? ' has-action' : ''}`;
  const iconName = tone === 'ok' ? 'checkCircle' : tone === 'warn' ? 'alert' : tone === 'error' ? 'alert' : 'info';
  const actionHtml = action
    ? `<button class="toast-act" data-action="${esc(action.action || 'nav')}"${action.page ? ` data-page="${esc(action.page)}"` : ''}>${esc(action.label)}${ico('arrowRight', 13)}</button>`
    : '';
  el.innerHTML = `${ico(iconName, 17)}<span>${esc(message)}</span>${actionHtml}`;
  if (action) el.querySelector('.toast-act')?.addEventListener('click', () => el.remove());
  root.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, ms);
}
