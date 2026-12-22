// 视图：检测（待机 / 扫描中 / 结果）。移动端改为单列：配置条 + 渐变扫描 Hero + 实时日志预览；
// 结果页用「服务器手风琴 + 候选明细弹层」替代桌面端的左右分栏工作台。
import { ico, esc, fmtKbps, latClass, logClass } from '../../core/dom.js';
import { MODE_LABEL } from '../../core/constants.js';
import { groupScanServers } from '../../core/selectors.js';
import { radarHTML, loadingHTML } from '../ui.js';

function configBarHTML(state) {
  const st = state.st;
  const mode = state.scanReq.mode;
  const speed = state.scanReq.speed;
  const total = (st?.domains || []).length;
  const sel = state.scanReq.domains.size;
  return `<button class="m-card m-configbar" data-action="open-sub" data-sub="config">
    <span class="m-ico-box sky">${ico('sliders', 18)}</span>
    <span class="m-configbar-main">
      <b>${esc(MODE_LABEL[mode] || '自动')}模式 · ${speed ? '完整检测' : '快速检测'}</b>
      <small>已选 ${sel}/${total} 个域名${speed ? ' · 含下载测速' : ' · 不消耗测速流量'}</small>
    </span>
    <span class="m-configbar-go">调整 ${ico('chevronRight', 15)}</span>
  </button>`;
}

function logPreviewHTML(state) {
  const lines = state.log || [];
  const tail = lines.filter((l) => String(l || '').trim()).slice(-4);
  const empty = !tail.length;
  return `<section class="m-card m-logcard">
    <div class="m-card-head">
      <div class="m-card-title">${ico('terminal', 16)} 实时日志 <span class="m-count" id="m-log-count">${lines.length} 行</span></div>
      <button class="m-link" data-action="open-log">展开 ${ico('chevronRight', 13)}</button>
    </div>
    <div class="m-log-preview ${empty ? 'is-empty' : ''}" id="m-log-preview">${empty
      ? `<div class="m-log-empty">${ico(state.scanning ? 'wifi' : 'terminal', 18)}<span>${state.scanning ? '正在检测中，日志会实时滚动显示' : '检测日志会实时显示在这里'}</span></div>`
      : tail.map((l) => `<div class="m-log-line ${logClass(l)}">${esc(l) || ' '}</div>`).join('')}</div>
  </section>`;
}

function idleView(state) {
  const st = state.st;
  const domains = st?.domains || [];
  const v6On = st?.ipv6Available !== false;
  const sel = state.scanReq.domains.size;
  const speed = state.scanReq.speed;
  const chips = [
    ['globe', `${domains.length} 个加速域名`],
    ['shield', 'TLS 证书校验'],
    ['zap', '真实补包测速'],
    ['layers', v6On ? 'IPv4 / IPv6 双栈' : 'IPv4 · IPv6 已禁用'],
  ];
  return `<div class="m-page m-scan-page">
    ${configBarHTML(state)}
    <section class="m-hero m-hero-scan">
      <div class="m-hero-glow" aria-hidden="true"></div>
      <div class="m-scan-kicker">${ico('sparkles', 13)} NIKKE GLOBAL · CDN ROUTE OPTIMIZER</div>
      <h2 class="m-scan-title">让每一次登录与更新，<br>都走<em>最快的节点。</em></h2>
      <p class="m-scan-sub">并行查询系统 DNS、公共 DNS 与 DoH，逐一校验 TLS 证书、延迟与真实下载吞吐，生成推荐节点。</p>
      <div class="m-scan-visual">${radarHTML(false, 0, false, 168)}</div>
      <div class="m-scan-chips">${chips.map(([icon, text]) => `<span class="m-chip-ghost">${ico(icon, 12)} ${esc(text)}</span>`).join('')}</div>
      <button class="m-btn m-btn-hero-white m-btn-lg m-btn-block" data-action="start" ${sel ? '' : 'disabled'}>${ico('play', 16)} 开始检测</button>
      <div class="m-scan-foot">预计 ${speed ? '约 1 分钟' : '约 30 秒'} · 检测期间请保持屏幕常亮</div>
    </section>
    ${logPreviewHTML(state)}
  </div>`;
}

function scanningView(state) {
  const p = state.progress || {};
  const pct = Math.max(0, Math.min(100, Math.round(p.percent || 0)));
  const msg = p.message || '准备中…';
  const count = p.total ? `${p.index || 0} / ${p.total}` : '';
  return `<div class="m-page m-scan-page">
    <section class="m-hero m-hero-scan is-scanning">
      <div class="m-hero-glow" aria-hidden="true"></div>
      <div class="m-scan-kicker"><i class="m-live-dot"></i> 正在检测当前网络</div>
      <div class="m-scan-visual">${radarHTML(true, pct, false, 176)}</div>
      <div class="m-scan-msg" id="m-scan-msg">${esc(msg)}</div>
      <div class="m-scan-progress">
        <div class="m-progress"><span id="m-scan-bar" style="width:${pct}%"></span></div>
        <div class="m-scan-progress-meta"><span id="m-scan-count">${esc(count)}</span><b id="m-scan-pct">${pct}%</b></div>
      </div>
      <button class="m-btn m-btn-hero-danger m-btn-lg m-btn-block" data-action="cancel" ${state.cancelling ? 'disabled' : ''}>${ico('stop', 15)} ${state.cancelling ? '正在取消…' : '取消检测'}</button>
      <div class="m-scan-foot">检测期间请保持屏幕常亮；切到后台可能会被系统暂停</div>
    </section>
    ${logPreviewHTML(state)}
  </div>`;
}

function serverCardHTML(g, open) {
  const latTxt = g.minMs == null ? '' : (g.minMs === g.maxMs ? `${g.minMs} ms` : `${g.minMs}–${g.maxMs} ms`);
  const rows = g.members.map(({ res, row }) => {
    const meta = [];
    if (row && row.ms != null) meta.push(`<span class="m-ms ${latClass(row.ms)}">${row.ms} ms</span>`);
    if (row && row.stats && row.stats.samples) meta.push(`<span class="m-speed">P95 ${row.stats.p95Ms} ms${row.stats.spikes ? ` · 重传 ${row.stats.spikes}` : ''}</span>`);
    if (row && row.multiKbps) meta.push(`<span class="m-speed">${row.multiThreads || 4} 线程 ${fmtKbps(row.multiKbps)}</span>`);
    else if (row && row.kbps) meta.push(`<span class="m-speed">单线程 ${fmtKbps(row.kbps)}</span>`);
    return `<button class="m-dom-row" data-action="open-candidates" data-domain="${esc(res.domain)}">
      <span class="m-dom-main">
        <b class="mono">${esc(res.domain)}</b>
        <small><span class="m-role-inline">${esc(res.role)}</span>${meta.join('')}</small>
      </span>
      ${ico('chevronRight', 16, 'm-chev-r')}
    </button>`;
  }).join('');
  return `<article class="m-card m-srv ${open ? 'open' : ''}">
    <button class="m-srv-head" data-action="toggle-server" data-ip="${esc(g.ip)}" aria-expanded="${open ? 'true' : 'false'}">
      <span class="m-fam v${g.family}">IPv${g.family}</span>
      <span class="m-srv-main"><b class="mono">${esc(g.ip)}</b><small>${g.members.length} 个域名${latTxt ? ` · ${latTxt}` : ''}</small></span>
      ${ico('chevron', 18, 'm-chev')}
    </button>
    ${open ? `<div class="m-srv-body">${rows}</div>` : ''}
  </article>`;
}

function resultView(state) {
  const res = state.scan;
  const { groups, unselected } = groupScanServers(state);
  const openIp = groups.some((g) => g.ip === state.openServer) ? state.openServer : (groups[0]?.ip || null);
  state.openServer = openIp;

  const entries = res.entries || [];
  const recCount = entries.length;
  const recDomains = new Set(entries.map((e) => e.domain)).size;
  const recServers = new Set(entries.map((e) => e.ip)).size;
  const secs = ((res.durationMs || 0) / 1000).toFixed(1);
  const t = res.target;
  const speedTxt = t
    ? `${t.label || '测速样本'} ${fmtKbps(t.kbps)}${t.reliable === false ? '（仅参考）' : ''}`
    : (res.speed ? (res.results.some((r) => r.triedSpeed) ? '无可用测速样本' : '未启用测速') : '快速检测未测速');
  const modeTxt = MODE_LABEL[res.mode] || res.mode || '自动';
  const logLines = state.log || [];

  const leadActions = res.recommended
    ? `<button class="m-btn m-btn-grad m-btn-lg" data-action="open-rules" data-tab="recommend">${ico('list', 16)} 查看规则并启用</button>
       <button class="m-btn m-btn-soft m-btn-lg" data-action="start">${ico('refresh', 16)} 重新检测</button>`
    : `<button class="m-btn m-btn-grad m-btn-lg" data-action="open-sub" data-sub="config">${ico('sliders', 16)} 修改检测设置</button>
       <button class="m-btn m-btn-soft m-btn-lg" data-action="start">${ico('refresh', 16)} 重新检测</button>`;

  const serversHtml = groups.length
    ? `<div class="m-sec-head"><b>推荐服务器</b><span>${groups.length} 个节点 · ${recDomains} 个域名</span></div>
       <div class="m-srv-list">${groups.map((g) => serverCardHTML(g, g.ip === openIp)).join('')}</div>`
    : '';

  const unselectedHtml = unselected.length
    ? `<div class="m-sec-head"><b>未选出节点的域名</b><span>${unselected.length} 个 · 当前模式下无可用地址</span></div>
       <div class="m-card m-plain-list">
         ${unselected.map((r) => `<button class="m-dom-row" data-action="open-candidates" data-domain="${esc(r.domain)}">
           <span class="m-dom-main">
             <b class="mono">${esc(r.domain)}</b>
             <small><span class="m-role-inline">${esc(r.role)}</span>候选 ${r.totalCandidates} · 存活 ${r.aliveCandidates}</small>
           </span>
           <span class="m-badge ${r.reason === '当前模式跳过' ? 'warn' : 'bad'}">${r.reason === '当前模式跳过' ? '模式跳过' : '无可用'}</span>
         </button>`).join('')}
       </div>`
    : '';

  const emptyHtml = !groups.length && !unselected.length
    ? `<div class="m-card"><div class="m-empty"><span class="m-empty-ico">${ico('info', 24)}</span><b>本轮没有任何域名的检测结果</b><p>请调整检测设置后重新检测。</p></div></div>`
    : '';

  return `<div class="m-page m-scan-page">
    ${configBarHTML(state)}
    <section class="m-card m-result-lead ${res.recommended ? 'ok' : 'warn'}">
      <div class="m-result-head">
        <span class="m-result-ico">${ico(res.recommended ? 'checkCircle' : 'alert', 22)}</span>
        <div class="m-result-copy">
          <b>${res.recommended ? '检测完成，推荐清单已生成' : '检测完成，但本轮没有可用地址'}</b>
          <span>${res.recommended ? '到「规则」页核对推荐节点，然后启用本地 DNS 加速。' : '已保留上一次的推荐；可切换「自动」模式或调整检测深度后重试。'}</span>
        </div>
      </div>
      ${res.recommended
        ? `<div class="m-stat-row">
             <div><b>${recCount}</b><span>条推荐</span></div>
             <div><b>${recDomains}</b><span>个域名</span></div>
             <div><b>${recServers}</b><span>个服务器</span></div>
             <div><b>${secs}s</b><span>耗时</span></div>
           </div>`
        : ''}
      <div class="m-result-meta">${ico('zap', 13)} <span>写入模式 ${esc(modeTxt)} · ${esc(speedTxt)} · 生成于 ${esc(res.startedAt || '—')}</span></div>
      <div class="m-result-actions">${leadActions}</div>
    </section>
    ${serversHtml}
    ${emptyHtml}
    ${unselectedHtml}
    <button class="m-card m-row-btn" data-action="open-log">
      <span class="m-ico-box muted">${ico('terminal', 17)}</span>
      <span class="m-row-btn-main"><b>检测日志</b><small>${logLines.length} 行 · 查看完整输出</small></span>
      ${ico('chevronRight', 16, 'm-chev-r')}
    </button>
  </div>`;
}

export function renderView(state) {
  if (!state.st) return loadingHTML();
  if (state.scanning) return scanningView(state);
  if (state.scan) return resultView(state);
  return idleView(state);
}
