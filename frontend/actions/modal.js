// 弹窗层：通用 openModal / closeModal + 各类确认弹窗（写入 hosts / 移动端启用加速 / 清空 / 恢复 / 补入）。
// 弹窗正文用 openModal 注入 #overlay-root；按钮仍走全局 data-action 事件委托。
import { ico, esc, fmtSize, famBadge } from '../core/dom.js';
import { MODE_LABEL } from '../core/constants.js';
import { groupByIP } from '../core/selectors.js';
import { toast } from '../core/ui/feedback.js';
import { api } from '../core/runtime.js';
import { runHostAction, runAccelAction } from './workflow.js';

// 弹窗底部「确认」回调存在 state.modalConfirm，供 modal-confirm / Escape 使用
export function openModal(store, { icon = 'info', tone = '', title = '', sub = '', body = '', confirmText = '确认', cancelText = '取消', confirmTone = 'primary', onConfirm = null, cls = '' }) {
  store.update({ modalConfirm: onConfirm });
  const root = document.getElementById('overlay-root');
  root.innerHTML = `<div class="modal-mask" data-action="modal-mask">
    <div class="modal${cls ? ` ${cls}` : ''}" role="dialog" aria-modal="true">
      <div class="modal-head">
        <div class="modal-ico ${tone}">${ico(icon, 20)}</div>
        <div style="min-width:0"><div class="modal-title">${esc(title)}</div>${sub ? `<div class="modal-sub">${esc(sub)}</div>` : ''}</div>
        <button class="modal-close" data-action="modal-close" aria-label="关闭">${ico('x', 16)}</button>
      </div>
      <div class="modal-body">${body}</div>
      <div class="modal-foot">
        ${cancelText ? `<button class="btn btn-ghost" data-action="modal-close">${esc(cancelText)}</button>` : ''}
        <button class="btn btn-${confirmTone}" data-action="modal-confirm">${esc(confirmText)}</button>
      </div>
    </div>
  </div>`;
}

export function closeModal(store) {
  store.update({ modalConfirm: null, backupPreview: null });
  const root = document.getElementById('overlay-root');
  if (root) root.innerHTML = '';
}

// 弹窗里的「服务器 → 域名」摘要列表（最多 14 组）
function entriesPreview(entries) {
  const groups = groupByIP(entries);
  const items = groups.slice(0, 14).map((g) => `<div class="confirm-group">${famBadge(g.family)}<span class="ip">${esc(g.ip)}</span><span class="confirm-domains">${g.domains.map(esc).join('、')}</span></div>`);
  if (groups.length > 14) items.push(`<div class="confirm-item muted">… 以及另外 ${groups.length - 14} 个服务器</div>`);
  return `<div class="confirm-box">${items.join('')}</div>`;
}

// 桌面端：写入推荐清单到 hosts
export function openApplyModal(store) {
  const entries = store.state.st?.entries || [];
  if (!entries.length) { toast('还没有可写入的推荐清单', 'warn'); return; }
  const doms = new Set(entries.map((e) => e.domain)).size;
  const servers = new Set(entries.map((e) => e.ip)).size;
  const body = `
    <div>将把推荐清单中的 <b class="strong">${entries.length}</b> 条地址（集中在 <b class="strong">${servers}</b> 个服务器）写入 hosts，涉及 <b class="strong">${doms}</b> 个域名：</div>
    ${entriesPreview(entries)}
    <div class="banner info">${ico('lock', 15)}<div>点击确认后会弹出 Windows「用户账户控制」，请点 <b>是</b>。写入前会自动备份整个 hosts 文件，只改动清单中列出的域名。</div></div>`;
  openModal(store, {
    icon: 'save', title: '写入推荐清单到 hosts？', sub: '需要管理员权限 · 修改前自动备份', body,
    confirmText: '确认写入 hosts', onConfirm: () => { closeModal(store); runHostAction(store, 'recommend', '正在请求管理员权限…', () => api.apply(entries), 'hosts 写入完成'); },
  });
}

// 移动端：推荐清单主按钮 → startAccel（写入规则 + 快照 + 启动 / 热加载 VPN DNS 代理）
export function openAccelModal(store) {
  const entries = store.state.st?.entries || [];
  if (!entries.length) { toast('还没有可用的推荐清单，请先运行检测', 'warn'); return; }
  const doms = new Set(entries.map((e) => e.domain)).size;
  const servers = new Set(entries.map((e) => e.ip)).size;
  const body = `
    <div>将用推荐清单中的 <b class="strong">${entries.length}</b> 条地址（集中在 <b class="strong">${servers}</b> 个服务器）加速 <b class="strong">${doms}</b> 个域名：</div>
    ${entriesPreview(entries)}
    <div class="banner info">${ico('shield', 15)}<div>首次启用会弹出系统「VPN 连接请求」，请点 <b>确定 / 允许</b>。启用后只接管规则内域名的解析（NIKKE 游戏与官方论坛），其它域名不受影响；建议先启用加速再启动游戏。</div></div>`;
  openModal(store, {
    icon: 'shield', title: '启用本地 DNS 加速？',
    sub: `写入模式 ${MODE_LABEL[store.state.st?.mode] || '自动'} · 仅接管游戏 DNS · 可随时停止`,
    body, confirmText: '确认启用加速',
    onConfirm: () => {
      closeModal(store);
      runAccelAction(store, '正在请求 VPN 授权…', () => api.startAccel(entries, store.state.st?.mode), '加速已启用');
    },
  });
}

// 桌面端：一键清空 hosts 中本工具管理的记录（NIKKE 游戏与官方论坛）
export function openClearHostsModal(store) {
  const cur = store.state.st?.current || [];
  if (!cur.length) { toast('hosts 中没有 NIKKE / 官方论坛记录', 'warn'); return; }
  const doms = new Set(cur.map((c) => c.domain)).size;
  const servers = new Set(cur.map((c) => c.ip)).size;
  const rawCount = (store.state.st?.rawHostsLines || []).length;
  const rawNote = rawCount > cur.length
    ? `<div class="banner warn">${ico('terminal', 15)}<div>另有 <b>${rawCount - cur.length}</b> 行包含 NIKKE 字样但不是生效记录（例如整行注释 <code># ... nikke ...</code>），清空不会改动它们，可在「hosts 原始行」查看。</div></div>`
    : '';
  const body = `
    <div>将删除 hosts 中 <b class="strong">${cur.length}</b> 条 NIKKE / 官方论坛记录（涉及 <b class="strong">${doms}</b> 个域名、<b class="strong">${servers}</b> 个服务器 IP）：</div>
    ${entriesPreview(cur)}
    <div class="banner danger">${ico('alert', 15)}<div>只移除本工具管理的域名记录（包含 <b>nikke</b> 的域名与已登记的官方论坛相关域名），其它网站 / 系统记录保持原样；多域名行里只摘掉这些域名。清空前会自动完整备份 hosts，之后可在「备份恢复」里找回。</div></div>
    ${rawNote}`;
  openModal(store, {
    icon: 'trash', tone: 'danger', title: '一键清空 NIKKE / 官方论坛 hosts 配置？', sub: '删除通过本工具写入的 hosts 记录 · 修改前自动备份', body,
    confirmText: `确认清空 ${cur.length} 条记录`, confirmTone: 'danger',
    onConfirm: () => {
      closeModal(store);
      runHostAction(store, 'hosts', '正在请求管理员权限…', () => api.clearHosts(), 'NIKKE hosts 配置已清空', {
        waitingMessage: '请在弹出的「用户账户控制」窗口点击【是】；清空完成后会自动刷新 DNS 缓存。',
        cancelMessage: '你取消了授权，hosts 没有改动。',
        okToast: { text: '清空前的 hosts 已自动备份，可在「备份恢复」里找回', action: { label: '去备份恢复', page: 'backups' } },
      });
    },
  });
}

// 桌面端：从某份备份恢复整个 hosts
export function openRestoreModal(store, name) {
  const b = (store.state.st?.backups || []).find((x) => x.name === name);
  if (!b) { toast('备份不存在，请刷新', 'warn'); return; }
  const body = `
    <div class="confirm-box">
      <div class="confirm-item">${ico('archive', 15)}<b class="strong">${esc(b.time)}</b><span class="muted mono">${esc(b.name)}</span></div>
      <div class="confirm-item muted">大小 ${fmtSize(b.size || 0)} · 路径 ${esc(b.path || '')}</div>
    </div>
    <div class="restore-preview-row">
      <button class="link-btn" data-action="preview" data-name="${esc(b.name)}">${ico('eye', 13)} 先预览这份备份的内容与差异</button>
    </div>
    <div class="banner danger">${ico('alert', 15)}<div><b>恢复会用这份备份替换整个 hosts 文件。</b>备份之后添加或修改的其他域名记录也会一并丢失；如果还想保留，请先复制当前 hosts 文件。</div></div>`;
  openModal(store, {
    icon: 'undo', tone: 'danger', title: '恢复这份备份？', sub: '此操作会覆盖整个 hosts 文件', body,
    confirmText: '确认恢复此备份', confirmTone: 'danger',
    onConfirm: () => { closeModal(store); runHostAction(store, 'backups', '正在请求管理员权限…', () => api.restore(name), 'hosts 已恢复'); },
  });
}

// 桌面端：把地址体检发现的缺失内置记录补入 hosts
export function openMissingModal(store) {
  const missing = store.state.defaults?.missing || [];
  if (!missing.length) return;
  const body = `
    <div>体检发现 <b class="strong">${missing.length}</b> 条通过证书校验、但 hosts 中还没有的内置默认记录：</div>
    ${entriesPreview(missing)}
    <div class="banner info">${ico('lock', 15)}<div>确认后会弹出 UAC 请求管理员权限；只会新增这些条目，不会删除你现有的 hosts 记录。</div></div>`;
  openModal(store, {
    icon: 'save', title: '补入缺失的内置记录？', sub: '只新增，不删除现有记录', body, confirmText: '确认补入 hosts',
    onConfirm: () => { closeModal(store); runHostAction(store, 'defaults', '正在请求管理员权限…', () => api.applyMapping(missing), '缺失记录已补入 hosts'); },
  });
}
