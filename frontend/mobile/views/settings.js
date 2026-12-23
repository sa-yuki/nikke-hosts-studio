// 视图：设置（根页 + 4 个子页：检测设置 / IPv6 候选 / cloud 测速路径 / 内置 DNS 诊断）。
// 子页是同一 Tab 内的全屏推入页面，由顶栏返回按钮退出；表单控件 id 与 actions/settings.js 复用。
import { ico, esc } from '../../core/dom.js';
import { MODE_LABEL, MODE_DESC, CORE_DOMAINS, groupedDomains } from '../../core/constants.js';
import { loadingHTML } from '../ui.js';

function rowHTML({ icon, tone = 'muted', title, sub = '', action, attrs = '', right = '' }) {
  return `<button class="m-set-row" data-action="${action}" ${attrs}>
    <span class="m-ico-box ${tone}">${ico(icon, 18)}</span>
    <span class="m-set-main"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>
    ${right || ico('chevronRight', 16, 'm-chev-r')}
  </button>`;
}

function rootView(state) {
  const st = state.st;
  const mobile = state.mobile;
  const v6On = st.ipv6Available !== false;
  const manual = st.v6Seeds || [];
  const mode = state.scanReq.mode;
  const speed = state.scanReq.speed;
  const total = (st.domains || []).length;
  const sel = state.scanReq.domains.size;
  const baseDir = mobile?.paths?.base || st.paths?.base || '—';
  const fullDevice = !!mobile?.vpn?.fullDevice;
  const vpnAvailable = mobile?.vpn?.available !== false;
  const modeStale = !!mobile?.vpn?.running && mobile.vpn.perApp !== !fullDevice;
  const themeBtn = (value, icon, label) => `<button class="m-theme-btn ${state.theme === value ? 'active' : ''}" data-action="theme" data-theme="${value}" aria-pressed="${state.theme === value ? 'true' : 'false'}">${ico(icon, 15)}<span>${esc(label)}</span></button>`;

  return `<div class="m-page m-settings-page">
    <section class="m-card m-about-hero">
      <img class="m-about-logo" src="logo.png" alt="" draggable="false">
      <div class="m-about-copy"><b>NIKKE Hosts Studio</b><span>Android · 本地 DNS 加速 · v${esc(st.version || '—')}</span></div>
    </section>

    <div class="m-sec-head"><b>检测</b></div>
    <div class="m-card m-set-list">
      ${rowHTML({ icon: 'sliders', tone: 'sky', title: '检测设置', sub: `${MODE_LABEL[mode] || '自动'}模式 · ${speed ? '完整检测' : '快速检测'} · ${sel}/${total} 域名`, action: 'open-sub', attrs: 'data-sub="config"' })}
      ${rowHTML({ icon: 'globe', tone: 'violet', title: 'IPv6 候选', sub: `${v6On ? 'IPv6 出口可用' : 'IPv6 出口不可用 · 已禁用'} · ${manual.length} 条手填`, action: 'open-sub', attrs: 'data-sub="ipv6"' })}
      ${rowHTML({ icon: 'zap', tone: 'amber', title: 'cloud 测速路径', sub: st.speedCache ? '已手动设置 · 点击修改或清除' : '自动探测补包分片与官方清单', action: 'open-sub', attrs: 'data-sub="speed"' })}
      ${rowHTML({ icon: 'wifi', tone: 'green', title: '内置 DNS 诊断', sub: `${st.dnsIPv4Count ?? 0} 台 IPv4 · ${st.dnsIPv6Count ?? 0} 台 IPv6 · DoH × ${st.dohCount ?? 0}`, action: 'open-sub', attrs: 'data-sub="dns"' })}
    </div>

    <div class="m-sec-head"><b>系统</b></div>
    <div class="m-card m-set-list">
      <div class="m-set-block">
        <div class="m-set-block-head">
          <span class="m-ico-box sky">${ico('globe', 18)}</span>
          <span class="m-set-main"><b>DNS 接管范围</b><small>${fullDevice ? '全机 DNS 模式：浏览器等 App 也可命中论坛加速规则' : '仅目标游戏：其它 App 完全不受影响'}</small></span>
        </div>
        <div class="m-theme-seg" role="group" aria-label="DNS 接管范围">
          <button class="m-theme-btn ${!fullDevice ? 'active' : ''}" data-action="dns-mode" data-full="0" ${!vpnAvailable ? 'disabled' : ''} aria-pressed="${!fullDevice ? 'true' : 'false'}">${ico('smartphone', 15)}<span>仅目标游戏</span></button>
          <button class="m-theme-btn ${fullDevice ? 'active' : ''}" data-action="dns-mode" data-full="1" ${!vpnAvailable ? 'disabled' : ''} aria-pressed="${fullDevice ? 'true' : 'false'}">${ico('globe', 15)}<span>全机 DNS</span></button>
        </div>
        <p class="m-block-desc">${ico('info', 14)} 全机模式只改写规则内域名（NIKKE 与官方论坛）的解析，其它域名照常转发系统 DNS；切换后需重新启用加速生效。${modeStale ? '<b>当前运行中的加速仍在使用旧范围，请先停止再重新启用。</b>' : ''}</p>
      </div>
      ${rowHTML({ icon: 'shield', tone: 'sky', title: '系统 VPN 设置', sub: '始终开启 VPN、私人 DNS 等系统选项', action: 'open-vpn-settings' })}
      <div class="m-set-block">
        <div class="m-set-block-head">
          <span class="m-ico-box violet">${ico('sun', 18)}</span>
          <span class="m-set-main"><b>外观主题</b><small>跟随系统，或固定浅色 / 深色</small></span>
        </div>
        <div class="m-theme-seg" role="group" aria-label="界面主题">
          ${themeBtn('auto', 'monitor', '跟随系统')}
          ${themeBtn('light', 'sun', '浅色')}
          ${themeBtn('dark', 'moon', '深色')}
        </div>
      </div>
    </div>

    <div class="m-sec-head"><b>关于</b></div>
    <div class="m-card m-set-list">
      <div class="m-set-row is-static">
        <span class="m-ico-box muted">${ico('smartphone', 18)}</span>
        <span class="m-set-main"><b>版本</b><small>Go 引擎 · gomobile + WebView</small></span>
        <span class="m-set-value mono">v${esc(st.version || '—')}</span>
      </div>
      <div class="m-set-row is-static">
        <span class="m-ico-box muted">${ico('folder', 18)}</span>
        <span class="m-set-main"><b>数据目录</b><small class="mono m-dir">${esc(baseDir)}</small></span>
        <button class="m-mini-btn" data-action="copy" data-text="${esc(baseDir)}">复制</button>
      </div>
      ${rowHTML({ icon: 'external', tone: 'muted', title: '项目主页', sub: 'github.com/sa-yuki/nikke-hosts-studio', action: 'copy', attrs: 'data-text="https://github.com/sa-yuki/nikke-hosts-studio"', right: ico('copy', 15, 'm-chev-r') })}
      ${rowHTML({ icon: 'sparkles', tone: 'muted', title: '设计来源', sub: '基于 beijie318/nikke-hosts-tool 的检测思路', action: 'copy', attrs: 'data-text="https://github.com/beijie318/nikke-hosts-tool"', right: ico('copy', 15, 'm-chev-r') })}
    </div>
    <div class="m-foot-note">${ico('lock', 13)} 本地 DNS 加速不中转任何流量，停用后立即恢复系统默认解析</div>
  </div>`;
}

function configView(state) {
  const st = state.st;
  const v6On = st.ipv6Available !== false;
  const domains = st.domains || [];
  const coreCount = CORE_DOMAINS.filter((d) => domains.some((x) => x.domain === d)).length;
  const mode = state.scanReq.mode;
  const speed = state.scanReq.speed;
  const scanning = state.scanning;
  const selected = state.scanReq.domains;
  const modeDesc = (!v6On && mode === 'auto') ? '本机没有可用的 IPv6 出口，自动模式仅使用 IPv4 地址' : (MODE_DESC[mode] || '');
  const modeSub = { auto: '每个域名选最优', ipv4: '只用 IPv4 地址', ipv6: '只用 IPv6 地址', both: 'A + AAAA 各一条' };

  const modesHtml = ['auto', 'ipv4', 'ipv6', 'both'].map((m) => {
    const v6Only = m === 'ipv6' || m === 'both';
    const disabled = scanning || (!v6On && v6Only);
    return `<button class="m-mode ${mode === m ? 'active' : ''}" data-action="mode" data-mode="${m}" ${disabled ? 'disabled' : ''} aria-pressed="${mode === m ? 'true' : 'false'}">
      <b>${esc(MODE_LABEL[m])}</b>
      <small>${modeSub[m]}</small>
      <span class="m-radio" aria-hidden="true"></span>
    </button>`;
  }).join('');

  const groups = groupedDomains(domains);
  const coreGroup = groups.find((g) => g.id === 'core');
  const regionGroups = groups.filter((g) => g.id !== 'core');
  const selectedRegions = regionGroups.filter((g) => g.domains.every((d) => selected.has(d.domain))).length;

  const groupHTML = (g) => {
    const total = g.domains.length;
    const count = g.domains.filter((d) => selected.has(d.domain)).length;
    const all = count === total;
    const partial = count > 0 && !all;
    const rows = g.domains.map((d) => {
      const on = selected.has(d.domain);
      return `<button class="m-drow ${on ? 'on' : ''}" data-action="toggle-domain" data-domain="${esc(d.domain)}" aria-pressed="${on ? 'true' : 'false'}" ${scanning ? 'disabled' : ''}>
        <span class="m-check">${on ? ico('check', 12) : ''}</span>
        <span class="mono m-drow-domain">${esc(d.domain)}</span>
        <span class="m-role">${esc(d.role)}${d.needSpeed ? ' · 测速' : ''}</span>
      </button>`;
    }).join('');
    return `<section class="m-card m-dgroup ${all ? 'all' : partial ? 'partial' : ''}">
      <button class="m-dgroup-head" data-action="toggle-region" data-group="${esc(g.id)}" aria-pressed="${all ? 'true' : 'false'}" ${scanning ? 'disabled' : ''}>
        <span class="m-check">${all ? ico('check', 12) : partial ? '<i></i>' : ''}</span>
        <span class="m-dgroup-name">${esc(g.label)}</span>
        <span class="m-dgroup-sub">${esc(g.sub)}</span>
        <span class="m-dgroup-count">${count}/${total}</span>
      </button>
      <div class="m-drows">${rows}</div>
    </section>`;
  };

  return `<div class="m-page m-subpage">
    <section class="m-card m-pad">
      <div class="m-block-title">IP 写入模式 <small>切换后需要重新检测</small></div>
      <div class="m-mode-grid">${modesHtml}</div>
      <p class="m-block-desc">${ico('info', 14)} ${esc(modeDesc)}</p>
      ${!v6On ? `<p class="m-block-desc warn">${ico('alert', 14)} 未检测到可用的 IPv6 出口，IPv6 模式与相关检测已自动禁用。</p>` : ''}
    </section>

    <section class="m-card m-pad">
      <div class="m-block-title">检测深度</div>
      <div class="m-opt-list">
        <button class="m-opt ${speed ? 'active' : ''}" data-action="depth" data-speed="1" ${scanning ? 'disabled' : ''} aria-pressed="${speed ? 'true' : 'false'}">
          <span class="m-opt-ico">${ico('zap', 18)}</span>
          <span class="m-opt-txt"><b>完整检测</b><small>延迟 + 证书 + 下载测速 · 推荐，约 1 分钟</small></span>
          <span class="m-radio" aria-hidden="true"></span>
        </button>
        <button class="m-opt ${!speed ? 'active' : ''}" data-action="depth" data-speed="0" ${scanning ? 'disabled' : ''} aria-pressed="${!speed ? 'true' : 'false'}">
          <span class="m-opt-ico">${ico('pulse', 18)}</span>
          <span class="m-opt-txt"><b>快速检测</b><small>只测延迟 + 证书 · 约 30 秒，不耗测速流量</small></span>
          <span class="m-radio" aria-hidden="true"></span>
        </button>
      </div>
      <p class="m-block-desc">${ico('layers', 14)} 流程：收集候选 → 筛选连接 → 比较下载 → 生成推荐清单；下载测速只针对下载类域名。</p>
    </section>

    <div class="m-sec-head"><b>检测域名</b><span>已选 ${selected.size}/${domains.length} · ${selectedRegions}/${regionGroups.length} 个分组</span></div>
    <div class="m-quick-row">
      <button class="m-chip-btn" data-action="select-all" ${scanning ? 'disabled' : ''}>全选</button>
      <button class="m-chip-btn" data-action="select-core" ${scanning ? 'disabled' : ''}>核心与账号 ${coreCount} 项</button>
      <button class="m-chip-btn" data-action="select-none" ${scanning ? 'disabled' : ''}>清空</button>
    </div>
    ${coreGroup ? groupHTML(coreGroup) : ''}
    ${regionGroups.map(groupHTML).join('')}

    <div class="m-sticky-cta">
      ${scanning
        ? `<button class="m-btn m-btn-soft m-btn-lg m-btn-block" data-action="cancel" ${state.cancelling ? 'disabled' : ''}>${ico('stop', 15)} ${state.cancelling ? '正在取消…' : '取消检测'}</button>`
        : `<button class="m-btn m-btn-grad m-btn-lg m-btn-block" data-action="start" ${selected.size ? '' : 'disabled'}>${ico('play', 16)} ${state.scan ? '重新检测' : '开始检测'}（${selected.size} 个域名）</button>`}
      <div class="m-sticky-note">${scanning ? '检测进行中，设置暂时锁定' : `约 ${speed ? '1 分钟' : '30 秒'} · 检测完成后自动回到检测结果`}</div>
    </div>
  </div>`;
}

function ipv6View(state) {
  const st = state.st;
  const v6On = st.ipv6Available !== false;
  const domains = st.domains || [];
  const manual = st.v6Seeds || [];
  const builtin = st.builtinV6 || [];
  const seed = state.seed;
  const egressBadge = state.egress === true ? '<span class="m-badge ok">出口可用</span>'
    : state.egress === false ? '<span class="m-badge bad">出口不可用</span>' : '<span class="m-badge muted">出口未探测</span>';
  const egressBtn = `<button class="m-btn m-btn-soft m-btn-sm" data-action="test-egress" ${state.egressBusy ? 'disabled' : ''}>${state.egressBusy ? '<span class="m-spinner sm"></span> 探测中…' : `${ico('wifi', 14)} 重新探测`}</button>`;

  let seedResult = '';
  if (seed.result) {
    const r = seed.result;
    const cls = r.usable ? 'ok' : (r.tcpOk ? 'bad' : 'warn');
    seedResult = `<div class="m-result-box ${cls}">
      <div class="m-result-box-head">${ico(r.usable ? 'checkCircle' : 'alert', 16)}<b class="mono">${esc(r.domain)} · ${esc(r.ip)}</b></div>
      <div class="m-result-box-badges">
        ${r.tcpOk ? `<span class="m-badge ok">${esc(r.latencyMs)} ms</span>` : '<span class="m-badge bad">TCP 不通</span>'}
        ${r.tcpOk ? `<span class="m-badge ${r.usable ? 'ok' : 'bad'}">证书 ${esc(r.cert)}${r.usable ? '' : ' · 不可用'}</span>` : ''}
        ${r.added ? '<span class="m-badge info">已写入候选文件</span>' : ''}${r.already ? '<span class="m-badge muted">已存在</span>' : ''}
      </div>
      <p>${esc(r.message || '')}${r.certNote ? ` · ${esc(r.certNote)}` : ''}</p>
    </div>`;
  }

  const manualHtml = manual.length
    ? `<div class="m-card m-seed-list">${manual.map((s) => `<div class="m-seed-row">
        <div class="m-seed-main"><span class="mono m-seed-ip">${esc(s.ip)}</span><small class="mono">${esc(s.domain)}</small></div>
        <button class="m-icon-btn danger" data-action="remove-seed" data-domain="${esc(s.domain)}" data-ip="${esc(s.ip)}" aria-label="移除这条手填候选">${ico('trash', 16)}</button>
      </div>`).join('')}</div>`
    : `<div class="m-card"><div class="m-mini-empty"><span>还没有手填的 IPv6 候选；主域名没有匹配证书的 IPv6 边缘时仍按 IPv4 检测。</span></div></div>`;

  const builtinHtml = `<section class="m-card m-raw-card">
    <button class="m-card-head m-card-head-btn" data-action="toggle-builtin" aria-expanded="${state.showBuiltin ? 'true' : 'false'}">
      <div class="m-card-title">${ico('layers', 16)} 内置 IPv6 兜底地址 <span class="m-count">${builtin.length} 条</span></div>
      ${ico('chevron', 16, `m-chev ${state.showBuiltin ? 'open' : ''}`)}
    </button>
    ${state.showBuiltin ? `<div class="m-seed-list is-plain">${builtin.map((b) => `<div class="m-seed-row"><div class="m-seed-main"><span class="mono m-seed-ip">${esc(b.ip)}</span><small class="mono">${esc(b.domain)}</small></div></div>`).join('')}</div>` : ''}
  </section>`;

  return `<div class="m-page m-subpage">
    <section class="m-card m-pad">
      <div class="m-card-head">
        <div class="m-card-title">${ico('globe', 16)} IPv6 出口</div>
        ${egressBadge}
      </div>
      <p class="m-block-desc">${v6On
        ? '当前网络具备 IPv6 出口，IPv6 候选、AAAA 解析与 IPv6 DNS 诊断均可用。'
        : '本机没有检测到可用的 IPv6 出口，已自动禁用 IPv6 候选测试、动态发现与 IPv6 DNS 诊断；接入 IPv6 网络后重新探测即可恢复，当前检测与规则只使用 IPv4。'}</p>
      <div class="m-row-end">${egressBtn}</div>
    </section>

    ${v6On ? `
    <section class="m-card m-pad">
      <div class="m-block-title">添加手填候选 <small>只接受全局单播地址，不支持 fe80:: / fc00:: / ::1</small></div>
      <label class="m-field-label" for="seed-domain">目标域名</label>
      <select class="m-select" id="seed-domain">${domains.map((d) => `<option value="${esc(d.domain)}">${esc(d.domain)} · ${esc(d.role)}</option>`).join('')}</select>
      <label class="m-field-label" for="seed-ip">IPv6 地址</label>
      <input class="m-input mono" id="seed-ip" placeholder="240e:... / 2408:..." autocomplete="off" autocapitalize="off" spellcheck="false" />
      <button class="m-btn m-btn-grad m-btn-block" data-action="add-seed" ${seed.busy ? 'disabled' : ''}>${seed.busy ? '<span class="m-spinner sm"></span> 测试中…' : `${ico('plus', 16)} 测试并添加`}</button>
      ${seedResult}
    </section>
    <div class="m-sec-head"><b>手填候选</b><span>${manual.length} 条</span></div>
    ${manualHtml}
    ${builtinHtml}` : ''}
  </div>`;
}

function speedView(state) {
  const st = state.st;
  const speed = state.speed;
  const res = speed.result;
  const resHtml = res ? `<div class="m-result-box ${res.action === 'set' ? 'ok' : 'warn'}">
    <div class="m-result-box-head">${ico(res.action === 'set' ? 'checkCircle' : 'info', 16)}<b>${esc(res.message || '')}</b></div>
    ${res.path ? `<code class="m-result-path">${esc(res.path)}</code>` : ''}
  </div>` : '';

  return `<div class="m-page m-subpage">
    <section class="m-card m-pad">
      <div class="m-card-head">
        <div class="m-card-title">${ico('zap', 16)} 当前测速缓存</div>
        <span class="m-badge ${st.speedCache ? 'ok' : 'muted'}">${st.speedCache ? '已设置' : '自动探测'}</span>
      </div>
      ${st.speedCache
        ? `<code class="m-result-path">${esc(st.speedCache)}</code>`
        : '<p class="m-block-desc">一般不用设置。只有自动测速找不到大文件时，才需要手动填写 cloud.nikke-kr.com 上的资源路径（补包分片或 catalog.ndb）。</p>'}
      ${st.speedMeta?.path && st.speedCache ? `<div class="m-meta-line">来源 ${esc(st.speedMeta.source || '自动')}${st.speedMeta.version ? ` · 游戏版本 ${esc(st.speedMeta.version)}` : ''}</div>` : ''}
    </section>

    <section class="m-card m-pad">
      <div class="m-block-title">手动设置路径</div>
      <input class="m-input mono" id="speed-path" placeholder="/prdenv/.../chunk/xxxx.pak 或完整 URL" autocomplete="off" autocapitalize="off" spellcheck="false" />
      <div class="m-btn-row">
        <button class="m-btn m-btn-grad grow" data-action="set-speed" ${speed.busy ? 'disabled' : ''}>${speed.busy ? '<span class="m-spinner sm"></span> 验证中…' : `${ico('check', 16)} 验证并保存`}</button>
        <button class="m-btn m-btn-soft" data-action="clear-speed" ${!st.speedCache || speed.busy ? 'disabled' : ''}>${ico('trash', 15)} 清除</button>
      </div>
      ${resHtml}
    </section>
  </div>`;
}

function dnsView(state) {
  const st = state.st;
  const dns = state.dns;
  const v6On = st.ipv6Available !== false;
  const family = (dns.family === 6 && !v6On) ? 4 : dns.family;
  const rows = dns.results[family];

  let body;
  if (rows) {
    body = rows.length
      ? `<div class="m-dns-res-list">${rows.map((p) => `<div class="m-dns-res ${p.ok ? 'ok' : 'bad'}">
          <div class="m-dns-res-top"><span class="mono m-dns-res-ip"${String(p.server).startsWith('http') ? ' style="word-break:break-all"' : ''}>${esc(p.server)}</span><span class="m-badge ${p.ok ? 'ok' : 'bad'}">${p.ok ? 'OK' : '超时 / 失败'}</span></div>
          <div class="m-dns-res-sub"><span>${p.ok ? `${esc(p.ms)} ms` : '无响应'}</span><span class="mono">${p.ips?.length ? esc(p.ips.slice(0, 2).join(', ')) : '无记录'}</span></div>
        </div>`).join('')}</div>`
      : '<div class="m-mini-empty"><span>没有结果</span></div>';
  } else if (family === 'doh') {
    body = '<div class="m-mini-empty"><span>用内置 DoH（RFC 8484）查询 <span class="mono">dns.alidns.com</span> 的 A 记录，检验哪些 DoH 服务器在当前网络下可用。</span></div>';
  } else {
    body = `<div class="m-mini-empty"><span>用内置 ${family === 6 ? 'IPv6' : 'IPv4'} DNS 查询 <span class="mono">dns.alidns.com</span> 的 ${family === 6 ? 'AAAA' : 'A'} 记录，检验哪些 DNS 在当前网络下可用。</span></div>`;
  }
  const familyLabel = family === 'doh' ? 'DoH' : `IPv${family} DNS`;

  return `<div class="m-page m-subpage">
    <section class="m-card m-pad">
      <div class="m-card-head">
        <div class="m-card-title">${ico('wifi', 16)} 内置 DNS 诊断</div>
        <span class="m-count">DoH × ${st.dohCount ?? 0}（RFC 8484）</span>
      </div>
      <p class="m-block-desc">检测时所有 DNS 查询并行进行，失败或被污染的服务器会被临时跳过。这里可以单独测试各服务器响应。</p>
      <div class="m-seg m-seg-sm">
        <button class="m-seg-btn ${family === 4 ? 'active' : ''}" data-action="dns-tab" data-family="4">IPv4 DNS · ${st.dnsIPv4Count ?? 0} 台</button>
        ${v6On ? `<button class="m-seg-btn ${family === 6 ? 'active' : ''}" data-action="dns-tab" data-family="6">IPv6 DNS · ${st.dnsIPv6Count ?? 0} 台</button>` : ''}
        <button class="m-seg-btn ${family === 'doh' ? 'active' : ''}" data-action="dns-tab" data-family="doh">DoH · ${st.dohCount ?? 0} 台</button>
      </div>
      <button class="m-btn m-btn-grad m-btn-block" data-action="test-dns" ${dns.busy ? 'disabled' : ''}>${dns.busy ? '<span class="m-spinner sm"></span> 查询中…' : `${ico('play', 15)} 开始测试 ${familyLabel}`}</button>
    </section>
    <section class="m-card m-pad">
      <div class="m-block-title">测试结果 <small>${rows ? `${rows.filter((r) => r.ok).length}/${rows.length} 台可用` : '尚未测试'}</small></div>
      ${body}
    </section>
  </div>`;
}

export function renderView(state) {
  if (!state.st) return loadingHTML();
  if (state.subPage === 'config') return configView(state);
  if (state.subPage === 'ipv6') return ipv6View(state);
  if (state.subPage === 'speed') return speedView(state);
  if (state.subPage === 'dns') return dnsView(state);
  return rootView(state);
}
