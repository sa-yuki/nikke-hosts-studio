// 视图：检测设置（写入模式 / 检测深度 / 按分组勾选域名）。
import { ico, esc, fmtKbps } from '../core/dom.js';
import { MODE_LABEL, MODE_DESC, CORE_DOMAINS, groupedDomains } from '../core/constants.js';
import { leadHTML, cardHeadHTML, actionCardHTML, loadingCard } from '../core/ui/components.js';

// 单个分组：分组头（全选/半选）+ 域名 chips
function groupHTML(g, selected, scanning) {
  const total = g.domains.length;
  const count = g.domains.filter((d) => selected.has(d.domain)).length;
  const all = count === total;
  const partial = count > 0 && !all;
  const chips = g.domains.map((d) => {
    const on = selected.has(d.domain);
    return `<button class="dchip ${on ? 'on' : ''}" data-action="toggle-domain" data-domain="${esc(d.domain)}" title="${esc(d.domain)} · ${esc(d.role)}" ${scanning ? 'locked disabled' : ''}>
        <span class="dchip-check">${ico('check', 12)}</span>
        <span class="dchip-main"><b>${esc(d.domain)}</b><span class="dchip-role">${esc(d.role)}${d.needSpeed ? ` <span class="dchip-speed">${ico('zap', 10)} 测速</span>` : ''}</span></span>
      </button>`;
  }).join('');
  return `<section class="dgroup ${g.id === 'core' ? 'dgroup-core' : ''} ${all ? 'all' : partial ? 'partial' : ''}">
      <button class="dgroup-head" data-action="toggle-region" data-group="${esc(g.id)}" aria-pressed="${all ? 'true' : 'false'}" title="${all ? '取消选择' : '选中'}${esc(g.label)}的全部域名" ${scanning ? 'disabled' : ''}>
        <span class="dgroup-check">${all ? ico('check', 11) : (partial ? '<i></i>' : '')}</span>
        <span class="dgroup-name">${esc(g.label)}</span>
        <span class="dgroup-sub">${esc(g.sub)}</span>
        <span class="dgroup-count">${count}/${total}</span>
      </button>
      <div class="domain-chips">${chips}</div>
    </section>`;
}

export function renderView(state) {
  const st = state.st;
  if (!st) return `<div class="page">${loadingCard()}</div>`;
  const v6On = st?.ipv6Available !== false;
  const domains = st?.domains || [];
  const coreCount = CORE_DOMAINS.filter((d) => domains.some((x) => x.domain === d)).length;
  const mode = state.scanReq.mode;
  const speed = state.scanReq.speed;
  const scanning = state.scanning;
  const selected = state.scanReq.domains;
  const downloadCount = domains.filter((d) => selected.has(d.domain) && d.needSpeed).length;

  const modeBtns = ['auto', 'ipv4', 'ipv6', 'both'].map((m) => {
    const v6Only = m === 'ipv6' || m === 'both';
    const disabled = scanning || (!v6On && v6Only);
    const tip = !v6On && v6Only ? ' title="本机没有可用的 IPv6 出口，已自动禁用"' : '';
    return `<button class="seg-btn ${mode === m ? 'active' : ''}" data-action="mode" data-mode="${m}" ${disabled ? 'disabled' : ''}${tip}>${MODE_LABEL[m]}</button>`;
  }).join('');
  const modeDesc = (!v6On && mode === 'auto') ? '本机没有可用的 IPv6 出口，自动模式仅使用 IPv4 地址' : MODE_DESC[mode];
  const groups = groupedDomains(domains);
  const regionGroups = groups.filter((g) => g.id !== 'core');
  const selectedRegions = regionGroups.filter((g) => g.domains.every((d) => selected.has(d.domain))).length;
  const coreGroup = groups.find((g) => g.id === 'core');
  const regionHtml = regionGroups.map((g) => groupHTML(g, selected, scanning)).join('');
  const groupsHtml = `${coreGroup ? groupHTML(coreGroup, selected, scanning) : ''}<div class="dgroup-grid">${regionHtml}</div>`;
  const channelText = state.target ? `${state.target.label || '可用'}` : (speed ? '自动探测补包分片' : '未启用（快速检测）');

  const runBtn = scanning
    ? `<button class="btn btn-on-anchor is-danger" data-action="cancel" ${state.cancelling ? 'disabled' : ''}>${ico('stop', 16)} ${state.cancelling ? '正在取消…' : '取消检测'}</button>`
    : `<button class="btn btn-on-anchor" data-action="start" ${selected.size ? '' : 'disabled'}>${ico('play', 16)} ${state.scan ? '重新检测' : '开始检测'}</button>`;

  const lead = leadHTML({
    tone: 'anchor', icon: 'sliders',
    title: selected.size ? `已选 ${selected.size} 个域名 · ${MODE_LABEL[mode]} · ${speed ? '完整检测' : '快速检测'}` : '还没有选择检测域名',
    sub: scanning
      ? '检测正在运行，设置暂时锁定；可以取消检测，或等它完成后回到「检测台」查看结果。'
      : (selected.size
        ? '按当前设置开始检测，完成后自动跳到「检测台」并生成新的推荐清单。'
        : '请先在下方「检测域名」中至少选择一个域名，再开始检测。'),
    meta: `<span class="lead-chip">${ico('layers', 13)} ${downloadCount} 个下载域名测速</span>
      <span class="lead-chip">${ico('clock', 13)} 约 ${speed ? '1 分钟' : '30 秒'}</span>
      <span class="lead-chip">${ico('zap', 13)} 通道：${esc(channelText)}${state.target?.kbps ? ` · ${fmtKbps(state.target.kbps)}` : ''}</span>`,
    actions: `${runBtn}
      <button class="btn btn-on-anchor is-plain" data-action="nav" data-page="scan">${ico('target', 15)} 返回检测台</button>`,
  });

  const deckConfig = `<section class="card card-pad fill-card deck-config${v6On ? '' : ' has-warn'}">
    ${cardHeadHTML({ icon: 'sliders', title: '写入模式与检测深度', sub: '选择 IP 版本与检测深度' })}
    <div class="deck-block">
      <div class="deck-label">IP 写入模式 <small>切换后需要重新检测</small></div>
      <div class="seg">${modeBtns}</div>
      <div class="mode-desc">${ico('info', 14)} ${modeDesc}</div>
      ${!v6On ? `<div class="mode-desc">${ico('alert', 14)} 未检测到可用的 IPv6 出口，IPv6 模式与相关检测已自动禁用。</div>` : ''}
    </div>
    <div class="deck-block">
      <div class="deck-label">检测深度</div>
      <div class="depth-grid">
        <button class="opt-card ${speed ? 'active' : ''}" data-action="depth" data-speed="1" ${scanning ? 'disabled' : ''}>
          <span class="opt-ico">${ico('zap', 17)}</span>
          <span class="opt-txt"><strong>完整检测</strong><span>延迟 + 证书 + 下载测速 · 推荐，约 1 分钟</span></span>
        </button>
        <button class="opt-card ${!speed ? 'active' : ''}" data-action="depth" data-speed="0" ${scanning ? 'disabled' : ''}>
          <span class="opt-ico">${ico('pulse', 17)}</span>
          <span class="opt-txt"><strong>快速检测</strong><span>只测延迟 + 证书 · 约 30 秒，不消耗测速流量</span></span>
        </button>
      </div>
    </div>
    <div class="flow-card">
      <div class="flow-title">${ico('layers', 13)} 检测流程</div>
      <div class="flow-steps">
        <span class="flow-step"><i>1</i>收集候选</span>
        <span class="flow-step"><i>2</i>筛选连接</span>
        <span class="flow-step"><i>3</i>比较下载</span>
        <span class="flow-step"><i>4</i>生成清单</span>
      </div>
    </div>
    <div class="deck-hint">${ico('info', 13)} 写入模式与检测深度会用于下一次检测；下载测速只针对下载类域名。</div>
  </section>`;

  const deckDomains = `<section class="card card-pad fill-card deck-domains">
    ${cardHeadHTML({
      icon: 'globe', title: '检测域名', sub: '按分组勾选要探测的域名',
      actions: `<div class="chips-actions">
        <button class="link-btn" data-action="select-all" ${scanning ? 'disabled' : ''}>全选</button>
        <button class="link-btn" data-action="select-core" ${scanning ? 'disabled' : ''}>核心与账号 ${coreCount} 项</button>
        <button class="link-btn" data-action="select-none" ${scanning ? 'disabled' : ''}>清空</button>
      </div>`,
    })}
    <div class="deck-label domain-label">按分组勾选 <small>已选 ${selectedRegions}/${regionGroups.length} 个分组 · 点击分组可整组选中或取消</small></div>
    <div class="domain-groups">${groupsHtml}</div>
    <div class="deck-hint">${ico('info', 13)} 勾选分组会同步选中该分组全部域名（含官方论坛相关域名），也可单独勾选任意域名</div>
  </section>`;

  return `<div class="page config-page">
    ${actionCardHTML(state)}
    ${lead}
    <div class="page-body config-grid">${deckConfig}${deckDomains}</div>
  </div>`;
}
