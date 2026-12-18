// 视图：高级设置（IPv6 手填候选 / cloud 测速路径 / 内置 DNS 诊断 / 环境与文件）。
import { ico, esc } from '../core/dom.js';
import { cardHeadHTML, loadingCard } from '../core/ui/components.js';

// 左侧页签 + 右侧面板：tabs = [{ id, label, icon, html }]
function tabsShell(state, tabs, cls) {
  const activeTab = tabs.find((t) => t.id === state.settingsTab) || tabs[0];
  return `<div class="page ${cls}">
    <div class="settings-tabs" role="tablist" aria-label="高级设置分类">
      ${tabs.map((t) => `<button class="settings-tab ${t.id === activeTab.id ? 'active' : ''}" data-action="settings-tab" data-tab="${t.id}" role="tab" aria-selected="${t.id === activeTab.id ? 'true' : 'false'}">${ico(t.icon, 15)} ${esc(t.label)}</button>`).join('')}
    </div>
    <div class="settings-body">${activeTab.html}</div>
  </div>`;
}

export function renderView(state) {
  const st = state.st;
  if (!st) return `<div class="page">${loadingCard()}</div>`;
  const domains = st.domains || [];
  const v6On = st.ipv6Available !== false;
  const manual = st.v6Seeds || [];
  const builtin = st.builtinV6 || [];
  const seed = state.seed;
  const speed = state.speed;
  const dns = state.dns;
  const dnsFamily = (dns.family === 6 && !v6On) ? 4 : dns.family;
  const dnsRows = dns.results[dnsFamily];

  const egressBadge = state.egress === true ? '<span class="badge ok">IPv6 出口可用</span>' : state.egress === false ? '<span class="badge bad">IPv6 出口不可用</span>' : '<span class="badge muted">出口未探测</span>';
  const egressBtn = `<button class="btn btn-ghost btn-sm" data-action="test-egress" ${state.egressBusy ? 'disabled' : ''}>${state.egressBusy ? '<span class="spinner sm"></span> 探测中…' : `${ico('wifi', 14)} 重新探测 IPv6 出口`}</button>`;

  const manualList = manual.length
    ? `<div class="seed-list">${manual.map((s) => `<div class="seed-item">
        <span class="seed-ip" title="${esc(s.ip)}">${esc(s.ip)}</span>
        <span class="seed-domain">${esc(s.domain)}</span>
        <button class="seed-del" data-action="remove-seed" data-domain="${esc(s.domain)}" data-ip="${esc(s.ip)}" title="移除这条手填候选">${ico('x', 14)}</button>
      </div>`).join('')}</div>`
    : `<div class="muted" style="font-size:12.5px">还没有手填的 IPv6 候选。主域名目前没有证书匹配的 IPv6 边缘，仍按 IPv4 检测。</div>`;

  const seedResult = seed.result ? (() => {
    const r = seed.result;
    const cls = r.usable ? 'ok' : (r.tcpOk ? 'bad' : 'warn');
    return `<div class="seed-result ${cls}">
      <div class="sr-head">${ico(r.usable ? 'checkCircle' : 'alert', 15)} ${esc(r.domain)} · <span class="mono">${esc(r.ip)}</span>
        ${r.tcpOk ? `<span class="badge ok">${r.latencyMs} ms</span>` : '<span class="badge bad">TCP 不通</span>'}
        ${r.tcpOk ? `<span class="badge ${r.usable ? 'ok' : 'bad'}">证书 ${esc(r.cert)}${r.usable ? '' : ' · 不可用'}</span>` : ''}
        ${r.added ? '<span class="badge info">已写入候选文件</span>' : ''}${r.already ? '<span class="badge muted">已存在</span>' : ''}
      </div>
      <div class="muted" style="font-size:12px">${esc(r.message || '')}${r.certNote ? ` · ${esc(r.certNote)}` : ''}</div>
    </div>`;
  })() : '';

  const speedResult = speed.result ? `<div class="seed-result ${speed.result.action === 'set' ? 'ok' : 'warn'}">
      <div class="sr-head">${ico(speed.result.action === 'set' ? 'checkCircle' : 'info', 15)} ${esc(speed.result.message || '')}</div>
      ${speed.result.path ? `<div class="muted mono" style="font-size:11.5px;word-break:break-all">${esc(speed.result.path)}</div>` : ''}
    </div>` : '';

  const dnsBody = dnsRows
    ? (dnsRows.length ? `<div class="table-wrap"><table class="tbl probe-tbl"><thead><tr><th>服务器</th><th>状态</th><th>耗时</th><th>返回地址</th></tr></thead><tbody>${dnsRows.map((p) => `<tr>
        <td class="ip-cell"${String(p.server).startsWith('http') ? ' style="white-space:normal;word-break:break-all"' : ''}>${esc(p.server)}</td>
        <td>${p.ok ? '<span class="badge ok">OK</span>' : '<span class="badge bad">超时 / 失败</span>'}</td>
        <td class="num dim">${p.ok ? `${p.ms} ms` : '—'}</td>
        <td class="ip-cell" style="font-weight:400">${p.ips?.length ? esc(p.ips.slice(0, 2).join(', ')) : '<span class="muted">无记录</span>'}</td>
      </tr>`).join('')}</tbody></table></div>` : '<div class="muted" style="font-size:12.5px">没有结果</div>')
    : (dnsFamily === 'doh'
      ? `<div class="muted" style="font-size:12.5px">用内置 DoH（RFC 8484）查询 <span class="mono">dns.alidns.com</span> 的 A 记录，检验哪些 DoH 服务器在当前网络下可用。</div>`
      : `<div class="muted" style="font-size:12.5px">用内置 ${dnsFamily === 6 ? 'IPv6' : 'IPv4'} DNS 查询 <span class="mono">dns.alidns.com</span> 的 ${dnsFamily === 6 ? 'AAAA' : 'A'} 记录，检验哪些 DNS 在当前网络下可用。</div>`);

  const kv = [
    ['数据目录', st.paths.base],
    ['hosts 文件', st.paths.hosts],
    ['推荐清单', st.paths.recommended],
    ['配置', st.paths.configFile],
    ['IPv6 候选', st.paths.ipv6SeedsFile],
    ['测速缓存', st.paths.speedCache],
    ['操作日志', st.paths.applyLog],
    ['体检报告', st.paths.defaultReport],
  ];

  const ipv6Panel = v6On
    ? `<section class="card card-pad fill-card panel">
        ${cardHeadHTML({ icon: 'globe', title: 'IPv6 手填候选', sub: '动态发现失败时作为兜底，也会和内置候选一起参与检测。只接受全局单播地址，不支持 fe80:: / fc00:: / ::1。' })}
        <div class="row wrap">
          ${egressBadge}
          ${egressBtn}
        </div>
        <div class="form-row">
          <select class="select grow" id="seed-domain">${domains.map((d) => `<option value="${esc(d.domain)}">${esc(d.domain)} · ${esc(d.role)}</option>`).join('')}</select>
        </div>
        <div class="form-row wrap">
          <input class="input mono grow" id="seed-ip" style="min-width:170px" placeholder="240e:... / 2408:..." autocomplete="off" spellcheck="false" />
          <button class="btn btn-primary" data-action="add-seed" ${seed.busy ? 'disabled' : ''}>${seed.busy ? '<span class="spinner sm"></span> 测试中…' : `${ico('plus', 15)} 测试并添加`}</button>
        </div>
        ${seedResult}
        ${manualList}
        <details class="builtin">
          <summary>${ico('layers', 14)} 内置 IPv6 兜底地址（${builtin.length} 条）</summary>
          <div class="builtin-body">${builtin.map((b) => `<div class="seed-item" style="padding:6px 10px"><span class="seed-ip">${esc(b.ip)}</span><span class="seed-domain">${esc(b.domain)}</span></div>`).join('')}</div>
        </details>
      </section>`
    : `<section class="card card-pad fill-card panel">
        ${cardHeadHTML({ icon: 'globe', title: 'IPv6 手填候选', sub: '本机没有检测到可用的 IPv6 出口，已自动禁用 IPv6 候选测试、动态 IPv6 发现与 IPv6 DNS 诊断。' })}
        <div class="row wrap">
          ${egressBadge}
          ${egressBtn}
        </div>
        <div class="muted" style="font-size:12.5px">如果稍后接入了 IPv6 网络，点击「重新探测 IPv6 出口」即可自动恢复这些功能；当前检测与写入只使用 IPv4。</div>
      </section>`;

  const speedPanel = `<section class="card card-pad fill-card panel">
        ${cardHeadHTML({ icon: 'zap', title: 'cloud 测速路径', sub: '一般不用设置。只有自动测速找不到大文件时，才需要手动填写 cloud.nikke-kr.com 上的资源路径（例如补包分片或 catalog.ndb）。' })}
        <div class="seed-result">
          <div class="sr-head">${ico('info', 15)} 当前缓存：${st.speedCache ? '<span class="badge ok">已设置</span>' : '<span class="badge muted">未设置 · 自动探测</span>'}</div>
          ${st.speedCache ? `<div class="mono path-line" style="font-size:11.5px">${esc(st.speedCache)}</div>` : '<div class="muted" style="font-size:12px">检测时会自动从游戏日志、官方清单与补包分片中寻找可用样本。</div>'}
          ${st.speedMeta?.path && st.speedCache ? `<div class="muted" style="font-size:11.5px">来源 ${esc(st.speedMeta.source || '自动')}${st.speedMeta.version ? ` · 游戏版本 ${esc(st.speedMeta.version)}` : ''}</div>` : ''}
        </div>
        <div class="form-row">
          <input class="input mono grow" id="speed-path" placeholder="/prdenv/.../chunk/xxxx.pak 或完整 URL" autocomplete="off" spellcheck="false" />
        </div>
        <div class="form-row wrap">
          <button class="btn btn-primary" data-action="set-speed" ${speed.busy ? 'disabled' : ''}>${speed.busy ? '<span class="spinner sm"></span> 验证中…' : `${ico('check', 15)} 验证并保存`}</button>
          <button class="btn btn-ghost" data-action="clear-speed" ${!st.speedCache || speed.busy ? 'disabled' : ''}>${ico('trash', 14)} 清除缓存</button>
        </div>
        ${speedResult}
      </section>`;

  const dnsPanel = `<section class="card card-pad fill-card panel">
        ${cardHeadHTML({ icon: 'wifi', title: '内置 DNS 诊断', sub: '检测时所有 DNS 查询并行进行，失败或被污染的服务器会被临时跳过。这里可以单独测试各服务器响应。' })}
        <div class="row wrap">
          <div class="dns-tabs">
            <button class="dns-tab ${dnsFamily === 4 ? 'active' : ''}" data-action="dns-tab" data-family="4">IPv4 DNS · ${st.dnsIPv4Count} 台</button>
            ${v6On ? `<button class="dns-tab ${dnsFamily === 6 ? 'active' : ''}" data-action="dns-tab" data-family="6">IPv6 DNS · ${st.dnsIPv6Count} 台</button>` : ''}
            <button class="dns-tab ${dnsFamily === 'doh' ? 'active' : ''}" data-action="dns-tab" data-family="doh">DoH · ${st.dohCount} 台</button>
          </div>
          <button class="btn btn-ghost btn-sm" data-action="test-dns" ${dns.busy ? 'disabled' : ''}>${dns.busy ? '<span class="spinner sm"></span> 查询中…' : `${ico('play', 13)} 开始测试`}</button>
          <span class="muted" style="font-size:11.5px;margin-left:auto">DoH × ${st.dohCount}（RFC 8484）</span>
        </div>
        ${dnsBody}
      </section>`;

  const filesPanel = `<section class="card card-pad fill-card panel">
        ${cardHeadHTML({ icon: 'folder', title: '环境与文件', sub: '所有数据保存在程序所在目录，移动工具前请连同 backup 与配置文件一起保留。hosts 路径可用环境变量 NIKKE_TOOL_HOSTS 覆盖。' })}
        <div class="kv-list">
          ${kv.map(([k, v]) => `<div class="kv"><span class="k">${k}</span><span class="v" title="${esc(v)}">${esc(v)}</span><button class="mini-link" data-action="copy" data-text="${esc(v)}">${ico('copy', 12)} 复制</button></div>`).join('')}
        </div>
        <div class="row wrap">
          <button class="btn btn-ghost btn-sm" data-action="open-dir">${ico('folder', 14)} 打开数据目录</button>
          <button class="btn btn-ghost btn-sm" data-action="copy" data-text="https://github.com/sa-yuki/nikke-hosts-studio">${ico('external', 14)} 项目主页</button>
          <button class="btn btn-ghost btn-sm" data-action="copy" data-text="https://github.com/beijie318/nikke-hosts-tool" title="本项目基于 beijie318/nikke-hosts-tool 的设计，使用 Go + Wails 重写">${ico('external', 14)} 设计来源</button>
          <span class="muted" style="font-size:11.5px;margin-left:auto">NIKKE Hosts Studio v${esc(st.version)} · Go + Wails</span>
        </div>
      </section>`;

  const tabs = [
    { id: 'ipv6', label: 'IPv6 候选', icon: 'globe', html: ipv6Panel },
    { id: 'speed', label: 'cloud 测速路径', icon: 'zap', html: speedPanel },
    { id: 'dns', label: '内置 DNS 诊断', icon: 'wifi', html: dnsPanel },
    { id: 'files', label: '环境与文件', icon: 'folder', html: filesPanel },
  ];
  return tabsShell(state, tabs, 'settings-page');
}
