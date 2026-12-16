// 底部弹层：启用加速确认 / 更新规则 / 回滚快照 / 候选明细 / 解析日志 / 检测日志 / 操作记录。
// 纯渲染函数，由 app.js 注入 #m-sheet-root；关闭与确认通过 data-action 事件委托。
import { ico, esc, logClass } from '../../core/dom.js';
import { MODE_LABEL } from '../../core/constants.js';
import { candidateListHTML } from '../../views/scan.js';
import { sheetShellHTML, serverPreviewHTML, shortDateTime, dnsRowHTML, famOf } from '../ui.js';
import { rulesCompare, dnsStats, entriesForAccel } from '../selectors.js';

function accelSheet(state) {
  const entries = entriesForAccel(state.st, state.mobile);
  const doms = new Set(entries.map((e) => e.domain)).size;
  const servers = new Set(entries.map((e) => e.ip)).size;
  const mode = MODE_LABEL[state.st?.mode || state.scanReq.mode] || '自动';
  const body = `<p class="m-sheet-lead">将用推荐清单中的 <b>${entries.length}</b> 条地址（集中在 <b>${servers}</b> 个服务器）加速 <b>${doms}</b> 个 NIKKE 域名：</p>
    ${serverPreviewHTML(entries)}
    <div class="m-banner info">${ico('shield', 17)}<div><b>首次启用会弹出系统「VPN 连接请求」</b><span>请点「确定 / 允许」。启用后只接管目标游戏的 NIKKE 域名解析，其它应用与其它域名不受影响；建议先启用加速再启动游戏。</span></div></div>`;
  const foot = `<button class="m-btn m-btn-grad m-btn-lg m-btn-block" data-action="accel-confirm">${ico('shield', 17)} 确认启用加速</button>
    <button class="m-btn m-btn-ghost m-btn-block" data-action="rules-save-only">${ico('save', 16)} 仅保存规则，暂不启用</button>`;
  return sheetShellHTML({
    icon: 'shield', tone: 'sky',
    title: '启用本地 DNS 加速？',
    sub: `写入模式 ${mode} · 仅接管游戏 DNS · 可随时停止`,
    body, foot,
  });
}

function applySheet(state) {
  const entries = state.st?.entries || [];
  const doms = new Set(entries.map((e) => e.domain)).size;
  const servers = new Set(entries.map((e) => e.ip)).size;
  const cmp = rulesCompare(state.st, state.mobile);
  const diffLine = cmp.pending
    ? `<b>${cmp.pending}</b> 个域名的解析地址会发生变化（新增 ${cmp.missing} · 更新 ${cmp.diff}），其余 <b>${cmp.same}</b> 个保持不变。`
    : `推荐清单与当前生效规则完全一致（<b>${cmp.total}</b> 个域名），重新应用会生成一份新的规则快照。`;
  const body = `<p class="m-sheet-lead">将把推荐清单中的 <b>${entries.length}</b> 条地址（集中在 <b>${servers}</b> 个服务器）热加载到运行中的加速服务：</p>
    <div class="m-note-box">${ico('info', 15)}<span>${diffLine}</span></div>
    ${serverPreviewHTML(entries)}
    <div class="m-banner info">${ico('zap', 17)}<div><b>热加载，不断开 VPN</b><span>规则会立即生效，游戏无需重启；当前连接不会被打断，新发起的 DNS 查询直接使用新规则。</span></div></div>`;
  const foot = `<button class="m-btn m-btn-grad m-btn-lg m-btn-block" data-action="apply-confirm">${ico('refresh', 17)} 确认更新规则</button>
    <button class="m-btn m-btn-ghost m-btn-block" data-action="sheet-close">取消</button>`;
  return sheetShellHTML({
    icon: 'refresh', tone: 'violet',
    title: '更新生效规则？',
    sub: `写入模式 ${MODE_LABEL[state.st?.mode] || '自动'} · 涉及 ${doms} 个域名 · 热加载`,
    body, foot,
  });
}

function rollbackSheet(state, id) {
  const item = (state.history?.list || []).find((h) => h.id === id);
  const body = `<div class="m-confirm-box">
      <div class="m-confirm-row"><span>快照 ID</span><code class="mono">${esc(id)}</code></div>
      ${item ? `<div class="m-confirm-row"><span>保存时间</span><b>${esc(item.savedAt || item.generatedAt || '—')}</b></div>
        <div class="m-confirm-row"><span>规则内容</span><b>${Number(item.ruleCount) || 0} 个域名 / ${Number(item.ipCount) || 0} 条地址</b></div>
        <div class="m-confirm-row"><span>写入模式</span><b>${esc(MODE_LABEL[item.mode] || item.mode || '自动')}</b></div>` : ''}
    </div>
    <div class="m-banner warn">${ico('alert', 17)}<div><b>将立即替换当前生效规则</b><span>如果加速正在运行，新规则会热加载，不会断开 VPN；历史快照本身不会被删除。</span></div></div>`;
  const foot = `<button class="m-btn m-btn-grad m-btn-lg m-btn-block" data-action="rollback-confirm" data-id="${esc(id)}">${ico('undo', 17)} 确认回滚</button>
    <button class="m-btn m-btn-ghost m-btn-block" data-action="sheet-close">取消</button>`;
  return sheetShellHTML({ icon: 'undo', tone: 'violet', title: '回滚到这份快照？', sub: '用历史快照替换当前生效规则', body, foot });
}

function candidateSheet(state, domain) {
  const res = state.results?.[domain];
  if (!res) {
    return sheetShellHTML({ icon: 'search', title: domain || '候选明细', body: '<div class="m-mini-empty"><span>没有该域名的检测结果，请重新检测。</span></div>' });
  }
  const rows = res.rows || [];
  const selected = res.selected || [];
  const why = res.reason === '当前模式跳过'
    ? `当前模式（${MODE_LABEL[state.scan?.mode || state.scanReq.mode] || ''}）下没有可用地址，但存在通过证书校验的节点`
    : '没有可用 IP（证书全不符或连不上）';
  const pick = selected.length
    ? `<div class="m-pick-box ok"><span class="m-pick-label">${ico('checkCircle', 14)} 已选节点</span><div class="m-pick-ips">${selected.map((ip) => `<span class="m-ip v${famOf(ip)}">${esc(ip)}</span>`).join('')}</div></div>`
    : `<div class="m-pick-box warn"><span class="m-pick-label">${ico('alert', 14)} ${res.reason === '当前模式跳过' ? '当前模式跳过' : '无可用'}</span><p>${esc(why)}</p></div>`;
  const body = `${pick}
    <div class="m-seg-title">全部候选 <span class="m-count">${rows.length} 条 · 存活 ${res.aliveCandidates ?? rows.length}</span></div>
    <div class="m-cand-list">${candidateListHTML(rows, selected)}</div>`;
  const foot = `<button class="m-btn m-btn-ghost m-btn-block" data-action="sheet-close">关闭</button>`;
  return sheetShellHTML({
    icon: 'search', tone: 'sky',
    title: domain || '候选明细',
    sub: `${res.role || ''} · 候选 ${res.totalCandidates ?? rows.length} · 存活 ${res.aliveCandidates ?? rows.length}`,
    body, foot,
  });
}

function dnslogSheet(state) {
  const entries = state.dnsLogFull;
  const stats = dnsStats(entries || []);
  let body;
  if (entries === null) {
    body = `<div class="m-sheet-loading"><span class="m-spinner"></span><span>正在读取解析日志…</span></div>`;
  } else if (!entries.length) {
    body = `<div class="m-mini-empty is-lg">${ico('wifi', 22)}<span>还没有 DNS 拦截记录。启用加速并启动游戏后，这里会显示每一次域名查询是否命中规则。</span></div>`;
  } else {
    body = `<div class="m-dns-list is-full">${[...entries].reverse().map(dnsRowHTML).join('')}</div>`;
  }
  const foot = `<button class="m-btn m-btn-soft m-btn-block" data-action="dnslog-refresh">${ico('refresh', 15)} 刷新日志</button>`;
  return sheetShellHTML({
    icon: 'wifi', tone: 'green',
    title: '解析日志',
    sub: entries ? `最近 ${stats.total} 条 · 命中 ${stats.hits} 条 · 直通 ${stats.misses} 条` : '读取中…',
    body, foot, cls: 'm-sheet-tall',
  });
}

function scanlogSheet(state) {
  const lines = state.log || [];
  const body = `<div class="m-log-body" id="m-sheet-log-body">${lines.length
    ? lines.map((l) => `<div class="m-log-line ${logClass(l)}">${esc(l) || ' '}</div>`).join('')
    : '<div class="m-log-empty">本次检测还没有日志输出</div>'}</div>`;
  const foot = `<div class="m-btn-row">
      <button class="m-btn m-btn-soft grow" data-action="copy-log" data-target="m-sheet-log-body">${ico('copy', 15)} 复制全部</button>
      <button class="m-btn m-btn-ghost grow" data-action="sheet-close">关闭</button>
    </div>`;
  return sheetShellHTML({ icon: 'terminal', tone: 'sky', title: '检测日志', sub: `${lines.length} 行 · 实时`, subId: 'm-sheet-log-sub', body, foot, cls: 'm-sheet-tall' });
}

function applylogSheet(state) {
  const lines = state.mobile?.applyLogTail || [];
  const body = `<div class="m-log-body" id="m-sheet-log-body">${lines.length
    ? lines.map((l) => `<div class="m-log-line">${esc(l) || ' '}</div>`).join('')
    : '<div class="m-log-empty">还没有操作记录</div>'}</div>`;
  const foot = `<div class="m-btn-row">
      <button class="m-btn m-btn-soft grow" data-action="copy-log" data-target="m-sheet-log-body">${ico('copy', 15)} 复制全部</button>
      <button class="m-btn m-btn-ghost grow" data-action="sheet-close">关闭</button>
    </div>`;
  return sheetShellHTML({ icon: 'terminal', tone: 'violet', title: '操作记录', sub: `${lines.length} 行 · apply-log.txt`, body, foot, cls: 'm-sheet-tall' });
}

export function renderSheet(state) {
  const s = state.sheet;
  if (!s) return '';
  switch (s.type) {
    case 'accel': return accelSheet(state);
    case 'apply': return applySheet(state);
    case 'rollback': return rollbackSheet(state, s.id);
    case 'candidate': return candidateSheet(state, s.domain);
    case 'dnslog': return dnslogSheet(state);
    case 'scanlog': return scanlogSheet(state);
    case 'applylog': return applylogSheet(state);
    default: return '';
  }
}
