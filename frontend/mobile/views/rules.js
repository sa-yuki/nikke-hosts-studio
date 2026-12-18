// 视图：规则（推荐清单 / 生效规则 / 规则历史）。移动端把桌面端的「推荐清单 + 当前 hosts + 备份恢复」
// 合并为一个页面，用分段控件切换；推荐清单底部固定主操作按钮（启用加速 / 热加载更新规则）。
import { ico, esc } from '../../core/dom.js';
import { MODE_LABEL } from '../../core/constants.js';
import { groupByIP } from '../../core/selectors.js';
import { rulesCompare, serverPerf } from '../selectors.js';
import { segmentedHTML, shortDateTime, ipChip, emptyHTML, loadingHTML } from '../ui.js';

function statusBadge(status) {
  if (status === 'same') return '<span class="m-badge ok">已生效</span>';
  if (status === 'diff') return '<span class="m-badge warn">可更新</span>';
  return '<span class="m-badge muted">未生效</span>';
}

function recommendHTML(state) {
  const st = state.st;
  const mobile = state.mobile;
  const entries = st?.entries || [];
  const running = !!mobile?.vpn?.running;
  const rules = mobile?.rules;

  if (!entries.length) {
    return `<div class="m-card">${emptyHTML('list', '还没有推荐清单',
      '先在「检测」页运行一次检测，工具会为每个域名生成推荐解析地址；核对后即可在这里启用本地 DNS 加速。',
      `<button class="m-btn m-btn-grad" data-action="nav" data-page="scan">${ico('target', 16)} 去检测</button>`)}</div>`;
  }

  const cmp = rulesCompare(st, mobile);
  const groups = groupByIP(entries).sort((a, b) => b.domains.length - a.domains.length || a.family - b.family || a.ip.localeCompare(b.ip));

  const groupsHtml = groups.map((g) => {
    const perf = serverPerf(state, g);
    const perfHtml = [
      perf.msRange ? `<span class="m-perf-chip">${esc(perf.msRange)}</span>` : '',
      perf.speedText ? `<span class="m-perf-chip violet">${ico('zap', 11)} ${esc(perf.speedText)}</span>` : '',
    ].join('');
    const rows = g.entries.map((e) => `<div class="m-rrow">
      <span class="mono m-rrow-domain">${esc(e.domain)}</span>
      ${statusBadge(cmp.status.get(e.domain) || 'missing')}
    </div>`).join('');
    return `<article class="m-card m-rgroup">
      <div class="m-rgroup-head">
        <span class="m-fam v${g.family}">IPv${g.family}</span>
        <b class="mono m-rgroup-ip">${esc(g.ip)}</b>
        <span class="m-rgroup-count">${g.domains.length} 个域名</span>
      </div>
      ${perfHtml ? `<div class="m-rgroup-perf">${perfHtml}</div>` : ''}
      <div class="m-rgroup-rows">${rows}</div>
    </article>`;
  }).join('');

  const rawLines = (st.recommendedText || '').replace(/\n$/, '').split('\n');
  const rawHtml = `<section class="m-card m-raw-card">
    <button class="m-card-head m-card-head-btn" data-action="toggle-raw" aria-expanded="${state.showRaw ? 'true' : 'false'}">
      <div class="m-card-title">${ico('terminal', 16)} 原始推荐清单 <span class="m-count">${rawLines.length} 行</span></div>
      ${ico('chevron', 16, `m-chev ${state.showRaw ? 'open' : ''}`)}
    </button>
    ${state.showRaw ? `<pre class="m-raw">${rawLines.map((l) => `<span class="m-raw-line ${l.trim().startsWith('#') ? 'is-comment' : 'is-addr'}">${esc(l) || ' '}</span>`).join('\n')}</pre>` : ''}
  </section>`;

  const badgeCls = cmp.pending === 0 ? 'ok' : (rules?.present ? 'warn' : 'muted');
  const badgeText = cmp.pending === 0 ? '已与生效规则一致' : (rules?.present ? `${cmp.pending} 个域名可更新` : '尚未应用');

  const lead = `<section class="m-card m-rules-lead">
    <div class="m-card-head">
      <div class="m-card-title">${ico('list', 16)} 推荐清单</div>
      <span class="m-badge ${badgeCls}">${esc(badgeText)}</span>
    </div>
    <div class="m-meta-line">生成于 ${esc(shortDateTime(st.recommendedTime))} · ${esc(MODE_LABEL[st.mode] || '自动')}模式</div>
    <div class="m-stat-row">
      <div><b>${entries.length}</b><span>条地址</span></div>
      <div><b>${cmp.total}</b><span>个域名</span></div>
      <div><b>${groups.length}</b><span>个服务器</span></div>
      <div><b>${cmp.same}</b><span>已生效</span></div>
    </div>
  </section>`;

  const cta = `<div class="m-sticky-cta">
    ${running
      ? `<button class="m-btn m-btn-grad m-btn-lg m-btn-block" data-action="apply-open">${ico('refresh', 16)} ${cmp.pending ? `更新生效规则（${cmp.pending} 个域名有变化）` : '重新应用当前规则'}</button>
         <div class="m-sticky-note">${ico('zap', 12)} 热加载 · 不断开 VPN，无需重启游戏</div>`
      : `<button class="m-btn m-btn-grad m-btn-lg m-btn-block" data-action="accel-open">${ico('shield', 16)} 应用并启用加速</button>
         <div class="m-sticky-note">${ico('info', 12)} 写入规则并启动本地 DNS 加速 · 可随时停止</div>`}
  </div>`;

  return `${lead}
    <div class="m-sec-head"><b>按服务器核对</b><span>${entries.length} 条地址 · ${cmp.total} 个域名</span></div>
    ${groupsHtml}
    ${rawHtml}
    ${cta}`;
}

function activeHTML(state) {
  const rules = state.mobile?.rules;
  const running = !!state.mobile?.vpn?.running;
  if (!rules?.present) {
    return `<div class="m-card">${emptyHTML('shield', '还没有生效规则',
      '在「推荐清单」里应用规则后，这里会列出每个域名对应的解析地址；启用加速后由本地 VPN 的 DNS 代理应答。',
      `<button class="m-btn m-btn-grad" data-action="rules-tab" data-tab="recommend">${ico('list', 16)} 查看推荐清单</button>`)}</div>`;
  }
  const rows = (rules.rules || []).map((r) => `<div class="m-rule-row">
    <span class="mono m-rule-domain">${esc(r.domain)}</span>
    <span class="m-rule-ips">${(r.ips || []).map(ipChip).join('')}</span>
  </div>`).join('');

  return `<section class="m-card m-rules-lead">
      <div class="m-card-head">
        <div class="m-card-title">${ico('shield', 16)} 生效规则</div>
        <span class="m-badge ${running ? 'ok' : 'muted'}"><i class="m-dot"></i>${running ? '加速运行中' : '加速未开启'}</span>
      </div>
      <div class="m-meta-line">生成于 ${esc(shortDateTime(rules.generatedAt))} · ${esc(MODE_LABEL[rules.mode] || '自动')}模式</div>
      <div class="m-stat-row">
        <div><b>${rules.ruleCount}</b><span>个域名</span></div>
        <div><b>${rules.ipCount}</b><span>条地址</span></div>
        <div><b>60s</b><span>规则 TTL</span></div>
        <div><b>${state.mobile?.historyCount ?? 0}</b><span>历史快照</span></div>
      </div>
      ${!running ? `<div class="m-inline-tip">${ico('info', 14)} 规则已保存；回到「加速」页启用后生效</div>` : ''}
    </section>
    <div class="m-sec-head"><b>域名 → 解析地址</b><span>${rules.ruleCount} 条规则</span></div>
    <div class="m-card m-rule-list">${rows}</div>
    <button class="m-card m-row-btn" data-action="rules-tab" data-tab="history">
      <span class="m-ico-box violet">${ico('history', 17)}</span>
      <span class="m-row-btn-main"><b>规则历史</b><small>查看历史快照，可随时回滚</small></span>
      ${ico('chevronRight', 16, 'm-chev-r')}
    </button>`;
}

function historyHTML(state) {
  const h = state.history || { loading: false, loaded: false, list: [] };
  const rules = state.mobile?.rules;
  const log = state.mobile?.applyLogTail || [];

  let listHtml;
  if (h.loading && !h.list.length) {
    listHtml = `<div class="m-card m-skeleton">
      ${[0, 1, 2].map(() => `<div class="m-sk-row"><span class="m-sk m-sk-ico"></span><div class="m-sk-col"><span class="m-sk m-sk-line w60"></span><span class="m-sk m-sk-line w40"></span></div></div>`).join('')}
    </div>`;
  } else if (!h.list.length) {
    listHtml = `<div class="m-card">${emptyHTML('history', '还没有规则快照',
      `每次应用规则时都会自动保存一份快照（最多保留 ${h.max || 10} 份），可随时回滚到之前的规则。`, '')}</div>`;
  } else {
    listHtml = `<div class="m-card m-hist-list">${h.list.map((it) => {
      const isCurrent = !!rules?.present && it.generatedAt === rules.generatedAt
        && it.ruleCount === rules.ruleCount && (it.mode || '') === (rules.mode || '');
      return `<div class="m-hist-row">
        <span class="m-ico-box violet">${ico('history', 18)}</span>
        <div class="m-hist-main">
          <b>${esc(it.savedAt || it.generatedAt || it.id)}${isCurrent ? ' <span class="m-badge ok">当前生效</span>' : ''}</b>
          <small>${esc(MODE_LABEL[it.mode] || it.mode || '自动')}模式 · ${Number(it.ruleCount) || 0} 个域名 / ${Number(it.ipCount) || 0} 条地址</small>
          <code>${esc(it.id)}</code>
        </div>
        ${isCurrent ? '' : `<button class="m-btn m-btn-soft m-btn-sm" data-action="rollback-open" data-id="${esc(it.id)}">回滚</button>`}
      </div>`;
    }).join('')}</div>`;
  }

  const logCard = `<section class="m-card m-logcard">
    <div class="m-card-head">
      <div class="m-card-title">${ico('terminal', 16)} 操作记录 <span class="m-count">${log.length} 行</span></div>
      ${log.length ? `<button class="m-link" data-action="open-applylog">全部 ${ico('chevronRight', 13)}</button>` : ''}
    </div>
    ${log.length
      ? `<div class="m-log-preview is-static">${log.slice(-6).map((l) => `<div class="m-log-line">${esc(l) || ' '}</div>`).join('')}</div>`
      : '<div class="m-mini-empty"><span>启用、更新或回滚规则后，这里会记录操作</span></div>'}
  </section>`;

  return `${listHtml}${logCard}`;
}

export function renderView(state) {
  if (!state.st && !state.mobile) return loadingHTML();
  const tab = state.rulesTab || 'recommend';
  return `<div class="m-page m-rules-page">
    ${segmentedHTML('rules-tab', tab, [['recommend', '推荐清单'], ['active', '生效规则'], ['history', '规则历史']])}
    ${tab === 'active' ? activeHTML(state) : tab === 'history' ? historyHTML(state) : recommendHTML(state)}
  </div>`;
}
