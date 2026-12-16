// 视图：备份恢复（hosts 历史备份列表 + apply-log.txt 最近操作）。
import { ico, esc, fmtSize } from '../core/dom.js';
import { leadHTML, cardHeadHTML, leadStatHTML, consoleHTML, actionCardHTML, loadingCard } from '../core/ui/components.js';

export function renderView(state) {
  const st = state.st;
  if (!st) return `<div class="page">${loadingCard()}</div>`;
  const backups = st.backups || [];
  const running = state.action?.status === 'running';
  const list = backups.length
    ? `<div class="bak-list scroll-pane">${backups.map((b, i) => `<div class="bak-item">
        <div class="bak-ico">${ico('archive', 18)}</div>
        <div class="bak-info"><b>${esc(b.time)} ${i === 0 ? '<span class="latest-tag">最新</span>' : ''}</b><span title="${esc(b.name)}">${esc(b.name)}</span></div>
        <div class="bak-side">
          <span class="bak-size">${fmtSize(b.size || 0)}</span>
          <div class="bak-actions">
            <button class="btn btn-ghost btn-sm" data-action="preview" data-name="${esc(b.name)}">${ico('eye', 14)} 预览</button>
            <button class="btn btn-ghost btn-sm" data-action="restore" data-name="${esc(b.name)}" ${running ? 'disabled' : ''}>${ico('undo', 14)} 恢复此备份</button>
          </div>
        </div>
      </div>`).join('')}</div>`
    : `<div class="empty"><div class="empty-ico">${ico('archive', 24)}</div><b>还没有任何备份</b><p>每次写入 hosts 之前，工具都会把原始 hosts 完整复制到 backup 目录，成功写入后这里就会出现第一份备份。</p></div>`;
  const hasAction = state.action?.page === 'backups';
  const latest = backups[0];
  const lead = leadHTML({
    tone: backups.length ? 'warn' : 'info',
    icon: backups.length ? 'alert' : 'archive',
    title: backups.length ? '恢复会替换整个 hosts 文件' : '还没有任何备份',
    sub: backups.length
      ? '可先「预览」核对历史内容与差异；恢复会替换整个 hosts 文件并自动刷新 DNS 缓存。'
      : '每次写入 hosts 之前，工具都会把原始 hosts 完整复制到 backup 目录，成功写入后这里就会出现第一份备份。',
    meta: backups.length ? `${leadStatHTML(backups.length, '份备份')}<span class="lead-meta-txt">最新备份 ${esc(latest.time)} · ${esc(fmtSize(latest.size || 0))}</span>` : '',
    actions: `<button class="btn btn-ghost" data-action="refresh">${ico('refresh', 14)} 刷新</button>`,
  });

  return `<div class="page backups-page">
    ${actionCardHTML(state)}
    ${hasAction ? '' : lead}
    <div class="page-body backups-body">
      <section class="card card-pad fill-card backups-list">
        ${cardHeadHTML({
          icon: 'archive',
          title: `hosts 备份 <span class="badge muted">${backups.length} 份</span>`,
          sub: `保存在 <span class="mono">${esc(st.paths.backupDir)}</span>`,
        })}
        ${list}
      </section>
      ${hasAction ? '' : consoleHTML(st.applyLogTail || [], { id: 'apply-log-body', title: 'apply-log.txt · 最近操作', cls: 'fill-console backups-console' })}
    </div>
  </div>`;
}
