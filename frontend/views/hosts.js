// 视图：当前 hosts（生效中的 NIKKE 记录与原始行）。
import { ico, esc } from '../core/dom.js';
import { recCompare, groupByIP } from '../core/selectors.js';
import { leadHTML, cardHeadHTML, leadStatHTML, actionCardHTML, loadingCard } from '../core/ui/components.js';

export function renderView(state) {
  const st = state.st;
  if (!st) return `<div class="page">${loadingCard()}</div>`;
  const cur = st.current || [];
  const v4 = cur.filter((c) => c.family === 4).length;
  const v6 = cur.filter((c) => c.family === 6).length;
  const cmp = recCompare(st);
  const recSet = new Set((st.entries || []).map((e) => e.domain + '|' + e.ip));
  const diffCount = [...cmp.values()].filter((v) => v === 'diff').length;
  const summary = !cur.length ? '尚未配置' : (diffCount ? `有 ${diffCount} 个域名与推荐不同` : (st.entries?.length ? '与推荐清单一致' : '生效中'));

  const hostGroups = groupByIP(cur).sort((a, b) => b.domains.length - a.domains.length || a.family - b.family || a.ip.localeCompare(b.ip));
  const groupedHosts = hostGroups.map((g) => {
    const rows = g.entries.map((c) => {
      const inRec = recSet.has(c.domain + '|' + c.ip);
      const recIps = (st.entries || []).filter((e) => e.domain === c.domain).map((e) => e.ip);
      let badge;
      if (!st.entries?.length) badge = '<span class="badge muted">—</span>';
      else if (inRec) badge = '<span class="badge ok">与推荐一致</span>';
      else if (recIps.length) badge = `<span class="badge warn" title="推荐：${esc(recIps.join(', '))}">建议改为 ${esc(recIps[0])}</span>`;
      else badge = '<span class="badge muted">保留记录</span>';
      return `<div class="srv-row"><span class="srv-row-domain">${esc(c.domain)}</span><span class="srv-row-side">${badge}</span></div>`;
    }).join('');
    return `<div class="srv-group">
      <div class="srv-group-head">
        <span class="badge v${g.family}">IPv${g.family}</span>
        <span class="srv-ip">${esc(g.ip)}</span>
        <span class="srv-count">${g.domains.length} 个域名</span>
      </div>
      <div class="srv-group-rows">${rows}</div>
    </div>`;
  }).join('');

  const rawHtml = (st.rawHostsLines || []).length
    ? `<div class="raw-box">${st.rawHostsLines.map((l, i) => `<div class="raw-line"><span class="raw-no">${i + 1}</span><span>${esc(l)}</span></div>`).join('')}</div>`
    : `<div class="empty"><div class="empty-ico">${ico('server', 24)}</div><b>hosts 里还没有 NIKKE / 官方论坛记录</b><p>运行一次检测并写入推荐清单后，这里会列出所有生效中的记录。</p></div>`;

  const tone = !cur.length ? 'warn' : (diffCount ? 'warn' : (st.entries?.length ? 'ok' : 'info'));
  const running = state.action?.page === 'hosts' && state.action?.status === 'running';
  const lead = leadHTML({
    tone, icon: 'server',
    title: cur.length ? 'hosts 生效中' : 'hosts 尚未配置 NIKKE / 官方论坛记录',
    sub: `hosts 位置：<span class="mono">${esc(st.paths.hosts)}</span>`,
    meta: `${leadStatHTML(cur.length, '生效记录')}${leadStatHTML(v4, 'IPv4 记录')}${leadStatHTML(v6, 'IPv6 记录')}
      <span class="badge ${tone === 'info' ? 'info' : tone}">${esc(summary)}</span>`,
    actions: `<button class="btn btn-ghost" data-action="refresh" ${running ? 'disabled' : ''}>${ico('refresh', 14)} 刷新</button>
      <button class="btn btn-ghost" data-action="nav" data-page="recommend">${ico('list', 14)} 查看推荐清单</button>
      <button class="btn btn-ghost btn-danger-soft" data-action="clear-hosts" ${!cur.length || running ? 'disabled' : ''} title="${cur.length ? '删除 hosts 中所有通过本工具写入的 NIKKE 与官方论坛记录（清空前自动备份）' : 'hosts 中没有可清空的记录'}">${ico('trash', 14)} 一键清空</button>`,
  });
  const hasAction = state.action?.page === 'hosts';

  return `<div class="page hosts-page">
    ${lead}
    ${hasAction && cur.length ? actionCardHTML(state) : ''}
    <div class="page-body hosts-body">
      <section class="card card-pad fill-card hosts-records">
        ${cardHeadHTML({ icon: 'server', title: 'NIKKE / 官方论坛生效记录', sub: '仅统计本工具管理的域名（NIKKE 游戏与官方论坛）且地址可用的行，按服务器归组' })}
        ${cur.length ? `<div class="srv-list scroll-pane">${groupedHosts}</div>` : `<div class="empty"><div class="empty-ico">${ico('server', 24)}</div><b>hosts 里还没有记录</b><p>运行一次检测并写入推荐清单后，这里会列出所有生效中的记录。</p><button class="btn btn-primary btn-sm" data-action="nav" data-page="config">${ico('target', 14)} 去检测</button></div>`}
      </section>
      <section class="card card-pad fill-card hosts-raw">
        ${cardHeadHTML({ icon: 'terminal', title: 'hosts 原始行', sub: '包含 NIKKE 或官方论坛域名的原始文本行（仅展示）' })}
        ${rawHtml}
      </section>
    </div>
  </div>`;
}
