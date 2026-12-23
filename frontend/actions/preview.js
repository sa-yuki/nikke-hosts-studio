// 备份预览弹窗：历史 hosts 备份的内容（NIKKE 记录 / 原始行）、统计与相对当前的变化。
// 依赖 modal.js 的 openModal / closeModal，渲染函数只读 state。
import { ico, esc, fmtSize, famBadge } from '../core/dom.js';
import { hostsLineHasManagedHost } from '../core/constants.js';
import { groupByIP } from '../core/selectors.js';
import { toast } from '../core/ui/feedback.js';
import { api } from '../core/runtime.js';
import { openModal, closeModal, openRestoreModal } from './modal.js';


function backupDiffHTML(diff) {
  const added = diff?.added || [];
  const removed = diff?.removed || [];
  const changed = diff?.changed || [];
  const same = diff?.same || [];
  if (!added.length && !removed.length && !changed.length) {
    return `<div class="bp-diff same">
      <span class="bp-diff-ico">${ico('checkCircle', 19)}</span>
      <div class="bp-diff-copy">
        <b>恢复后 NIKKE 记录与当前 hosts 一致</b>
        <span>备份中的 ${same.length} 个域名地址与当前完全相同；恢复仍会替换整个 hosts 文件。</span>
      </div>
    </div>`;
  }
  const rowHTML = (badgeCls, label, it, ips) => `<div class="bp-diff-row">
      <span class="badge ${badgeCls}">${label}</span>
      <span class="bp-diff-domain">${esc(it.domain)}</span>
      <span class="bp-diff-ips">${ips}</span>
    </div>`;
  const rows = [];
  for (const it of changed) {
    rows.push(rowHTML('warn', '变更', it,
      `<code>${esc((it.before || []).join(', '))}</code>${ico('arrowRight', 12)}<code>${esc((it.after || []).join(', '))}</code>`));
  }
  for (const it of added) {
    rows.push(rowHTML('ok', '新增', it, `<code>${esc((it.after || []).join(', '))}</code>`));
  }
  for (const it of removed) {
    rows.push(rowHTML('muted', '移除', it, `<code>${esc((it.before || []).join(', '))}</code>`));
  }
  const total = changed.length + added.length + removed.length;
  const footParts = [];
  if (total > 3) footParts.push(`共 ${total} 个域名有差异，可在上方列表滚动查看`);
  if (same.length) footParts.push(`其余 ${same.length} 个域名保持一致`);
  footParts.push('恢复会替换整个 hosts 文件');
  return `<div class="bp-diff">
    <div class="bp-diff-head">
      <span class="bp-diff-title">${ico('layers', 14)} 恢复后相对当前 hosts 的变化</span>
      <span class="bp-diff-chips">
        ${changed.length ? `<span class="badge warn">变更 ${changed.length}</span>` : ''}
        ${added.length ? `<span class="badge ok">新增 ${added.length}</span>` : ''}
        ${removed.length ? `<span class="badge muted">移除 ${removed.length}</span>` : ''}
      </span>
    </div>
    <div class="bp-diff-list">${rows.join('')}</div>
    <div class="bp-diff-foot">${footParts.join(' · ')}</div>
  </div>`;
}

function backupRecordsHTML(records) {
  if (!records.length) {
    return `<div class="bp-empty">${ico('server', 22)}<b>这份备份里没有 NIKKE 相关记录</b><span>恢复后当前 hosts 中的 NIKKE 记录会被移除，其它行仍按备份内容原样还原。</span></div>`;
  }
  const groups = groupByIP(records).sort((a, b) => b.domains.length - a.domains.length || a.family - b.family || a.ip.localeCompare(b.ip));
  return `<div class="srv-list bp-records">${groups.map((g) => `<div class="srv-group">
      <div class="srv-group-head">
        <span class="badge v${g.family}">IPv${g.family}</span>
        <span class="srv-ip">${esc(g.ip)}</span>
        <span class="srv-count">${g.domains.length} 个域名</span>
      </div>
      <div class="srv-group-rows">${g.entries.map((r) => `<div class="srv-row"><span class="srv-row-domain">${esc(r.domain)}</span></div>`).join('')}</div>
    </div>`).join('')}</div>`;
}

function backupRawHTML(p) {
  const lines = p.lines || [];
  if (!lines.length) {
    return `<div class="bp-empty">${ico('terminal', 22)}<b>备份文件为空</b><span>这份备份没有任何内容，恢复后 hosts 也会变成空文件。</span></div>`;
  }
  const body = lines.map((l, i) => {
    const isComment = l.trim().startsWith('#');
    const isNikke = !isComment && hostsLineHasManagedHost(l);
    return `<div class="raw-line${isNikke ? ' is-nikke' : ''}${isComment ? ' is-comment' : ''}"><span class="raw-no">${i + 1}</span><span>${esc(l) || ' '}</span></div>`;
  }).join('');
  return `<div class="bp-raw">${body}</div>
    ${p.truncated ? `<div class="bp-trunc">${ico('info', 13)} 仅预览前 ${lines.length} 行，备份共 ${p.totalLines || 0} 行</div>` : ''}`;
}

export function openPreviewModal(store) {
  const p = store.state.backupPreview;
  if (!p) return;
  const tab = store.state.previewTab === 'raw' ? 'raw' : 'records';
  const records = p.records || [];
  const v4 = records.filter((r) => r.family !== 6).length;
  const v6 = records.filter((r) => r.family === 6).length;
  const diff = p.diff || { added: [], removed: [], changed: [], same: [] };
  const diffCount = (diff.changed?.length || 0) + (diff.added?.length || 0) + (diff.removed?.length || 0);
  const stats = `<div class="bp-stats">
    <div class="bp-stat"><span>备份大小</span><b>${fmtSize(p.size || 0)}</b></div>
    <div class="bp-stat"><span>内容行数</span><b>${p.totalLines || 0} 行</b></div>
    <div class="bp-stat"><span>NIKKE 记录</span><b>${records.length} 条${records.length ? `<small>v4 ${v4} · v6 ${v6}</small>` : ''}</b></div>
    <div class="bp-stat"><span>相对当前 hosts</span><b class="${diffCount ? 'warn' : 'ok'}">${diffCount ? `${diffCount} 个域名有差异` : '与当前一致'}</b></div>
  </div>`;
  const pathLine = `<div class="bp-path">${ico('folder', 13)}<code title="${esc(p.path || '')}">${esc(p.path || '')}</code>
    <button class="link-btn" data-action="copy" data-text="${esc(p.path || '')}">${ico('copy', 12)} 复制路径</button></div>`;
  const tabs = `<div class="bp-tabs" role="tablist" aria-label="备份预览内容">
    <button class="bp-tab ${tab === 'records' ? 'active' : ''}" data-action="preview-tab" data-tab="records" role="tab" aria-selected="${tab === 'records'}">${ico('server', 13)} NIKKE 记录 <span class="bp-tab-count">${records.length}</span></button>
    <button class="bp-tab ${tab === 'raw' ? 'active' : ''}" data-action="preview-tab" data-tab="raw" role="tab" aria-selected="${tab === 'raw'}">${ico('terminal', 13)} 原始内容 <span class="bp-tab-count">${p.totalLines || 0} 行</span></button>
  </div>`;
  const pane = tab === 'raw' ? backupRawHTML(p) : backupRecordsHTML(records);
  const body = `${stats}${pathLine}${backupDiffHTML(diff)}${tabs}<div class="bp-pane" role="tabpanel">${pane}</div>`;
  openModal(store, {
    icon: 'eye', title: '备份预览', sub: `${p.time || ''} · ${p.name || ''}`,
    body, cls: 'modal-preview',
    cancelText: '关闭', confirmText: '恢复此备份', confirmTone: 'danger',
    onConfirm: () => { closeModal(store); openRestoreModal(store, p.name); },
  });
}

export async function openBackupPreview(store, name) {
  if (!name) return;
  const seq = ++store.state.previewSeq;
  store.update({ previewBusy: name });
  try {
    const data = await api.previewBackup(name);
    if (seq !== store.state.previewSeq) return;
    store.update({ backupPreview: data, previewTab: 'records' });
    openPreviewModal(store);
  } catch (e) {
    if (seq === store.state.previewSeq) toast('预览失败：' + (e?.message || e), 'error');
  } finally {
    if (seq === store.state.previewSeq) store.update({ previewBusy: null });
  }
}
