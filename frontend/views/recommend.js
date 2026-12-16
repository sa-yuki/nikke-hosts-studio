// 视图：推荐清单（按服务器核对推荐地址与当前 hosts 的差异）。
import { ico, esc } from '../core/dom.js';
import { MODE_LABEL } from '../core/constants.js';
import { recCompare, groupByIP, currentIPsOf, groupLivePerf } from '../core/selectors.js';
import { leadHTML, cardHeadHTML, actionCardHTML, loadingCard } from '../core/ui/components.js';
import { isMobile } from '../core/runtime.js';

export function renderView(state) {
  const st = state.st;
  if (!st) return `<div class="page">${loadingCard()}</div>`;
  const entries = st.entries || [];
  const cmp = recCompare(st);
  const same = [...cmp.values()].filter((v) => v === 'same').length;
  const diff = [...cmp.values()].filter((v) => v === 'diff').length;
  const missing = [...cmp.values()].filter((v) => v === 'missing').length;

  if (!entries.length && !st.hasRecommended) {
    return `<div class="page">
      ${actionCardHTML(state)}
      <section class="card card-pad empty-card">
        <div class="empty">
          <div class="empty-ico">${ico('list', 26)}</div>
          <b>还没有推荐清单</b>
          <p>先在「检测台」运行一次检测，工具会自动为每个域名生成推荐地址清单，然后可以在这里核对并${isMobile ? '启用加速' : '写入 hosts'}。</p>
          <button class="btn btn-primary" data-action="nav" data-page="config">${ico('sliders', 16)} 去检测设置开始检测</button>
        </div>
      </section>
    </div>`;
  }

  const groups = groupByIP(entries).sort((a, b) => b.domains.length - a.domains.length || a.family - b.family || a.ip.localeCompare(b.ip));
  const groupedHtml = groups.map((g) => {
    const members = g.entries.map((e) => {
      const stKey = cmp.get(e.domain);
      const statusBadge = stKey === 'same'
        ? '<span class="badge ok">已一致</span>'
        : stKey === 'diff' ? '<span class="badge warn">需更新</span>'
          : '<span class="badge muted">未写入</span>';
      let hint = '';
      if (stKey === 'diff' || stKey === 'missing') {
        const curIPs = currentIPsOf(st, e.domain);
        if (curIPs.length) hint = `<span class="srv-row-hint">当前 <code>${esc(curIPs.join(', '))}</code></span>`;
      }
      return `<div class="srv-row"><span class="srv-row-domain">${esc(e.domain)}</span><span class="srv-row-side">${statusBadge}${hint}</span></div>`;
    }).join('');
    const perf = groupLivePerf(state, g);
    return `<div class="srv-group">
      <div class="srv-group-head">
        <span class="badge v${g.family}">IPv${g.family}</span>
        <span class="srv-ip">${esc(g.ip)}</span>
        <span class="srv-count">${g.domains.length} 个域名</span>
        <span class="spacer"></span>
        ${perf}
      </div>
      <div class="srv-group-rows">${members}</div>
    </div>`;
  }).join('');

  const domainCount = new Set(entries.map((e) => e.domain)).size;
  const rawLines = (st.recommendedText || '').replace(/\n$/, '').split('\n');
  const hasAction = state.action?.page === 'recommend';
  const tone = diff ? 'warn' : (missing ? 'info' : 'ok');

  const lead = leadHTML({
    tone, icon: 'list',
    title: '推荐 hosts 清单已生成',
    sub: `生成于 ${esc(st.recommendedTime || '未知')} · 写入模式 ${esc(MODE_LABEL[st.mode] || '自动')}`,
    meta: `<span class="badge ok">已一致 ${same}</span>
      <span class="badge warn">需更新 ${diff}</span>
      <span class="badge muted">未写入 ${missing}</span>
      <button class="link-btn" data-action="nav" data-page="config">${ico('sliders', 13)} 修改设置</button>
      <span class="lead-note">${isMobile
        ? `${ico('shield', 13)} 启用后仅接管游戏的 DNS 解析 · 会请求一次 VPN 授权 · 可随时停止`
        : `${ico('shield', 13)} 写入会弹出 UAC 授权 · 自动备份 · 只改清单域名 · 刷新 DNS 并复核`}</span>`,
    actions: `<button class="btn btn-primary" data-action="apply-recommended" ${state.action?.status === 'running' ? 'disabled' : ''}>${isMobile ? `${ico('shield', 15)} 启用加速` : `${ico('save', 15)} 写入 hosts`}</button>
      <button class="btn btn-ghost" data-action="nav" data-page="${isMobile ? 'config' : 'hosts'}">${isMobile ? `${ico('sliders', 14)} 修改设置` : `${ico('server', 14)} 查看 hosts`}</button>`,
  });

  return `<div class="page recommend-page">
    ${actionCardHTML(state)}
    ${hasAction ? '' : lead}
    <div class="page-body recommend-body">
      <section class="card card-pad fill-card recommend-list">
        ${cardHeadHTML({
          icon: 'list',
          title: '按服务器核对',
          sub: `共 ${entries.length} 条地址 / ${domainCount} 个域名 / ${groups.length} 个服务器，按服务器归组展示`,
        })}
        <div class="srv-list scroll-pane">${groupedHtml}</div>
      </section>
      ${hasAction ? '' : `<details class="builtin recommend-raw">
        <summary>${ico('terminal', 14)} 查看原始 hosts-recommended.txt（${rawLines.length} 行）</summary>
        <div class="builtin-body">${rawLines.map((l) => `<div class="raw-line"><span class="${l.startsWith('#') ? 'raw-comment' : 'raw-addr'}">${esc(l) || ' '}</span></div>`).join('')}</div>
      </details>`}
    </div>
  </div>`;
}
