// 视图：检测台（待机 / 扫描中）与检测结果页（按服务器归组的工作台）。
import { ico, esc, fmtKbps, famBadge, srcTags, certStateBadge, stabilityBadge, latClass, logClass } from '../core/dom.js';
import { MODE_LABEL } from '../core/constants.js';
import { groupScanServers } from '../core/selectors.js';
import { leadHTML, cardHeadHTML, leadStatHTML, consoleHTML, radarHTML } from '../core/ui/components.js';
import { isMobile } from '../core/runtime.js';

// 单域名候选明细列表：IP / 来源 / 延迟 / 证书 / 测速，选中的节点高亮
export function candidateListHTML(rows, selected) {
  return rows.map((r) => {
    const isBest = selected.includes(r.ip);
    const speed = r.multiKbps
      ? `${fmtKbps(r.multiKbps)} ×${r.multiThreads || 4}${r.kbps ? `<small>单 ${fmtKbps(r.kbps)}</small>` : ''}`
      : (r.kbps ? `单线程 ${fmtKbps(r.kbps)}` : '');
    return `<div class="cand-row ${isBest ? 'best' : ''}">
      <div class="cand-main">${famBadge(r.family)}<span class="mono-ip">${esc(r.ip)}</span>${srcTags(r.sources)}</div>
      <div class="cand-stats">
        <span class="lat ${latClass(r.ms)}">${r.ms != null ? `${r.ms}ms` : '—'}</span>
        ${certStateBadge(r)}
        ${stabilityBadge(r)}
        ${speed ? `<span class="speed-cell">${speed}</span>` : ''}
      </div>
    </div>`;
  }).join('');
}

// 服务器选择项（左列）：点击选中，右侧查看该节点服务的域名与候选明细
function serverPickHTML(g, selected) {
  const latTxt = g.minMs == null ? '' : (g.minMs === g.maxMs ? `${g.minMs}ms` : `${g.minMs}–${g.maxMs}ms`);
  const title = `${g.ip} · ${g.members.length} 个域名${latTxt ? ` · 延迟 ${latTxt}` : ''}`;
  return `<button class="srv-pick ${selected ? 'active' : ''}" data-action="select-server" data-ip="${esc(g.ip)}" role="tab" aria-selected="${selected}" title="${esc(title)}">
    <span class="badge v${g.family}">IPv${g.family}</span>
    <span class="srv-pick-ip">${esc(g.ip)}</span>
    <span class="srv-pick-meta">${g.members.length} 域名${latTxt ? ` · ${latTxt}` : ''}${ico('chevron', 14, 'srv-pick-chev')}</span>
  </button>`;
}

// 服务器详情（右列）：展示选中节点的域名列表，单个域名可再展开候选明细
function serverDetailHTML(state, g) {
  const latTxt = g.minMs == null ? '' : (g.minMs === g.maxMs ? `${g.minMs}ms` : `${g.minMs}–${g.maxMs}ms`);
  const doms = g.members.map(({ res, row }) => {
    const domOpen = state.expanded.has(res.domain);
    const meta = [];
    if (row && row.ms != null) meta.push(`<span class="srv-ms ${latClass(row.ms)}">${row.ms}ms</span>`);
    if (row && row.stats && row.stats.samples) {
      const stTxt = `P95 ${row.stats.p95Ms}ms${row.stats.spikes ? ` · 重传 ${row.stats.spikes}` : ''}`;
      meta.push(`<span class="chip-speed" title="稳定性采样 ${row.stats.samples} 次 · 抖动 ${row.stats.jitterMs}ms · 失败 ${row.stats.fails}">${esc(stTxt)}</span>`);
    }
    if (row && row.kbps) meta.push(`<span class="chip-speed">单 ${fmtKbps(row.kbps)}</span>`);
    if (row && row.multiKbps) meta.push(`<span class="chip-speed">${row.multiThreads || 4} 线程 ${fmtKbps(row.multiKbps)}</span>`);
    const rows = res.rows || [];
    return `<div class="srv-dom ${domOpen ? 'open' : ''}">
      <button class="srv-dom-head" data-action="toggle-cand" data-domain="${esc(res.domain)}" aria-expanded="${domOpen}">
        <span class="srv-dom-name">${esc(res.domain)}</span>
        <span class="role-tag">${esc(res.role)}</span>
        <span class="srv-dom-meta">${meta.join('')}${ico('chevron', 14, 'srv-chev')}</span>
      </button>
      ${rows.length ? `<div class="cand-wrap ${domOpen ? 'open' : ''}">${candidateListHTML(rows, res.selected || [])}</div>` : ''}
    </div>`;
  }).join('');
  return `<section class="srv-detail" role="tabpanel">
    <div class="srv-detail-head">
      <div class="srv-detail-title">
        <span class="badge v${g.family}">IPv${g.family}</span>
        <span class="srv-ip">${esc(g.ip)}</span>
        <span class="badge ok">推荐节点</span>
      </div>
      <div class="srv-detail-sub">
        <span>${g.members.length} 个域名${latTxt ? ` · 延迟 ${latTxt}` : ''}</span>
        <span class="srv-detail-hint">点击域名展开候选明细</span>
      </div>
    </div>
    <div class="srv-detail-body scroll-pane"><div class="srv-dom-list">${doms}</div></div>
  </section>`;
}

// 未选出节点的域名：保留原有单域名卡片（只展示失败原因与候选明细）
function domainCard(state, res) {
  if (!res) return '';
  const open = state.expanded.has(res.domain);
  const rows = res.rows || [];
  const why = res.reason === '当前模式跳过'
    ? `当前模式（${MODE_LABEL[state.scan?.mode || state.scanReq.mode] || ''}）下没有可用地址，但存在通过证书校验的节点`
    : '没有可用 IP（证书全不符或连不上）';
  const stateBadge = res.reason === '当前模式跳过' ? '<span class="badge warn">当前模式跳过</span>' : '<span class="badge bad">无可用</span>';
  const head = `<div class="dres-head">
    <div style="min-width:0"><div class="dres-domain">${esc(res.domain)}</div>
      <div class="dres-role">${esc(res.role)} · 候选 ${res.totalCandidates} · 存活 ${res.aliveCandidates}</div></div>
    <span class="dres-state">${stateBadge}</span>
  </div>`;
  const selHtml = `<div class="sel-ip empty"><span class="badge warn" style="flex:none">${res.reason === '当前模式跳过' ? '已跳过' : '无可用'}</span><span class="ip">${esc(why)}</span></div>`;
  const cand = rows.length ? `<button class="cand-toggle" data-action="toggle-cand" data-domain="${esc(res.domain)}">${ico('chevron', 14)} 候选明细（${rows.length} 条）</button>
    <div class="cand-wrap ${open ? 'open' : ''}">${candidateListHTML(rows, [])}</div>` : '';
  return `<article class="dres failed">${head}${selHtml}${cand}</article>`;
}

// 检测完成后的结果视图：默认不滚动，点击服务器节点展开域名与候选明细
function scanResultView(state) {
  const res = state.scan;
  const recCount = res.entries?.length || 0;
  const recDomains = new Set((res.entries || []).map((e) => e.domain)).size;
  const recServers = new Set((res.entries || []).map((e) => e.ip)).size;
  const secs = (res.durationMs / 1000).toFixed(1);
  const t = res.target;
  const speedTxt = t
    ? `${t.label || '测速样本'} · ${fmtKbps(t.kbps)}${t.reliable ? '' : '（仅参考）'}`
    : (res.speed ? (res.results.some((r) => r.triedSpeed) ? '无可用测速样本' : '未启用测速') : '快速检测未测速');
  const modeTxt = MODE_LABEL[res.mode] || res.mode;
  const { groups, unselected } = groupScanServers(state);
  const selectedIp = groups.some((g) => g.ip === state.selectedServer) ? state.selectedServer : (groups[0]?.ip || null);
  state.selectedServer = selectedIp;
  const selectedGroup = groups.find((g) => g.ip === selectedIp) || null;
  const serverCards = groups.map((g) => serverPickHTML(g, g.ip === selectedIp)).join('');
  const serverDetail = selectedGroup ? serverDetailHTML(state, selectedGroup) : '';
  const unselectedHtml = unselected.length
    ? `<details class="builtin scan-unselected-details">
        <summary>${ico('alert', 14)} 未选出节点的域名（${unselected.length} 个 · 当前模式下没有可用地址）</summary>
        <div class="builtin-body"><div class="results-grid">${unselected.map((r) => domainCard(state, r)).join('')}</div></div>
      </details>`
    : '';
  const logLines = state.log || [];
  const logHtml = `<details class="builtin scan-log-details">
      <summary>${ico('terminal', 14)} 查看检测日志（${logLines.length} 行）</summary>
      <div class="builtin-body">${logLines.length
        ? logLines.map((l) => `<div class="log-line ${logClass(l)}">${esc(l) || ' '}</div>`).join('')
        : '<div class="log-line l-dim">本次检测没有日志输出</div>'}</div>
    </details>`;

  const resMeta = res.recommended
    ? `${leadStatHTML(recCount, '条推荐')}${leadStatHTML(recDomains, '个域名')}${leadStatHTML(recServers, '个服务器')}
       <span class="lead-meta-txt">写入模式 ${esc(modeTxt)} · 耗时 ${secs} 秒 · 生成于 ${esc(res.startedAt)}</span>
       <button class="link-btn" data-action="nav" data-page="config">${ico('sliders', 13)} 修改检测设置</button>`
    : `<span class="lead-meta-txt">已检测 ${res.results.length} 个域名 · 写入模式 ${esc(modeTxt)} · 耗时 ${secs} 秒 · 生成于 ${esc(res.startedAt)}</span>
       <button class="link-btn" data-action="nav" data-page="config">${ico('sliders', 13)} 修改检测设置</button>`;
  const lead = leadHTML({
    tone: res.recommended ? 'ok' : 'warn',
    icon: res.recommended ? 'checkCircle' : 'alert',
    title: res.recommended ? '检测完成，推荐清单已生成' : '检测完成，但本轮没有可用地址',
    sub: res.recommended
      ? (isMobile ? '下一步：前往「推荐清单」核对差异后点击「启用加速」。' : '下一步：前往「推荐清单」核对差异后点击「写入 hosts」。')
      : '已保留上一次的推荐文件；可以到「检测设置」切换「自动」模式或调整检测深度后重新检测。',
    actions: res.recommended
      ? `<button class="btn btn-primary" data-action="nav" data-page="recommend">${ico('list', 15)} ${isMobile ? '前往推荐清单启用加速' : '前往推荐清单修改 hosts'} ${ico('arrowRight', 14)}</button>
         <button class="btn btn-ghost" data-action="apply-recommended">${isMobile ? `${ico('shield', 14)} 启用加速` : `${ico('save', 14)} 直接写入 hosts`}</button>
         <button class="btn btn-ghost" data-action="start">${ico('refresh', 14)} 重新检测</button>`
      : `<button class="btn btn-primary" data-action="nav" data-page="config">${ico('sliders', 15)} 修改检测设置</button>
         <button class="btn btn-ghost" data-action="start">${ico('refresh', 14)} 重新检测</button>`,
    foot: resMeta,
  });

  const emptyHtml = !groups.length && !unselected.length
    ? `<div class="scan-result-empty">${ico('info', 18)} 本轮没有任何域名的检测结果，请到「检测设置」调整后重新检测。</div>`
    : '';

  const workbench = groups.length ? `<section class="card card-pad fill-card srv-card">
      ${cardHeadHTML({
        icon: 'server',
        title: `推荐服务器 <span class="badge muted">${groups.length} 个节点 · ${recDomains} 个域名</span>`,
        sub: '点击左侧服务器，查看它服务的域名与候选明细',
        actions: `<span class="result-channel" title="${esc(speedTxt)}">${ico('zap', 13)} ${esc(speedTxt)}</span>`,
      })}
      <div class="srv-workbench">
        <div class="server-list scroll-pane" role="tablist" aria-label="推荐服务器">${serverCards}</div>
        ${serverDetail}
      </div>
    </section>` : '';

  return `<div class="page scan-page scan-result-page">
    ${lead}
    <div class="page-body scan-result-body">
      ${workbench}
      ${emptyHtml}
      ${unselectedHtml}
      ${logHtml}
    </div>
  </div>`;
}

export function renderView(state) {
  const st = state.st;
  const v6On = st?.ipv6Available !== false;
  const domains = st?.domains || [];
  const mode = state.scanReq.mode;
  const speed = state.scanReq.speed;
  const scanning = state.scanning;
  const selected = state.scanReq.domains;
  const pct = scanning ? Math.round(state.progress.percent || 0) : 0;
  const done = !!state.scan && !scanning;
  // 检测完成后切换为「结果视图」：顶部状态条 + 服务器工作台
  if (done && state.scan) return scanResultView(state);

  const msg = scanning ? (state.progress.message || '准备中…') : '准备就绪：确认检测设置后点击「开始检测」';
  const configSummary = `${MODE_LABEL[mode]} · ${speed ? '完整检测' : '快速检测'} · ${selected.size}/${domains.length} 个域名`;
  const runBtn = scanning
    ? `<button class="btn btn-lg btn-on-anchor is-danger" data-action="cancel" ${state.cancelling ? 'disabled' : ''}>${ico('stop', 16)} ${state.cancelling ? '正在取消…' : '取消检测'}</button>`
    : `<button class="btn btn-lg btn-on-anchor" data-action="start" ${selected.size ? '' : 'disabled'}>${ico('play', 16)} 开始检测</button>`;

  const meta = `
    <span class="lead-chip">${ico('globe', 13)} ${domains.length} 个加速域名</span>
    <span class="lead-chip">${ico('shield', 13)} 证书链 · 域名 · 有效期</span>
    <span class="lead-chip">${ico('zap', 13)} 真实补包分片测速</span>
    <span class="lead-chip">${ico('layers', 13)} ${v6On ? 'IPv4 / IPv6 双栈' : 'IPv4 · IPv6 已禁用'}</span>
    <span class="lead-config">${ico('sliders', 13)} 当前设置：<b>${esc(configSummary)}</b>
      <button class="lead-link" data-action="nav" data-page="config">修改检测设置 ${ico('arrowRight', 12)}</button>
    </span>`;

  const visual = `${radarHTML(scanning, state.progress.percent, done)}
    <span class="lead-visual-note">${ico(scanning ? 'wifi' : 'checkCircle', 13)} ${scanning ? '正在并行探测节点…' : '等待开始检测'}</span>`;

  const foot = `${runBtn}
    <div class="run-status">
      <div class="progress"><span class="progress-bar" id="scan-bar" style="width:${pct}%"></span></div>
      <div class="progress-txt"><b id="scan-msg">${esc(msg)}</b><span class="pct" id="scan-pct">${pct}%</span></div>
    </div>`;

  const consoleEmpty = `<div class="console-empty-state">
      <span class="ces-ico">${ico(scanning ? 'wifi' : 'terminal', 22)}</span>
      <b>${scanning ? '正在检测中…' : '检测日志会实时显示在这里'}</b>
      <span>${scanning ? '进度与日志会在上方与这里实时更新，检测完成后自动切换为结果视图。' : '确认上方「当前设置」后点击「开始检测」。检测完成后会列出推荐服务器，并引导你前往「推荐清单」写入 hosts。'}</span>
    </div>`;

  return `<div class="page scan-page">
    ${leadHTML({
      tone: 'anchor', icon: 'target', cls: 'lead-hero',
      kicker: `${ico('sparkles', 13)} NIKKE GLOBAL · CDN ROUTE OPTIMIZER`,
      title: '让每一次登录与更新，都走<em>最快的节点。</em>',
      sub: '并行查询系统 DNS、公共 DNS 与 DoH，结合 CloudFront / EdgeOne 动态边缘发现，对候选节点逐一进行 TLS 证书校验、TCP 延迟与真实补包分片测速，再生成可一键写入的 hosts 推荐清单。',
      meta, visual, foot,
    })}
    ${consoleHTML(state.log, { title: 'engine · 检测日志', cls: 'fill-console', empty: consoleEmpty })}
  </div>`;
}
