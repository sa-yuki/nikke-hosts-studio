// 视图：地址体检（不依赖游戏日志，检查 hosts 现有记录与内置默认地址）。
import { ico, esc, fmtKbps, certStateBadge, latClass, logClass } from '../core/dom.js';
import { leadHTML, cardHeadHTML, consoleHTML, actionCardHTML } from '../core/ui/components.js';

export function renderView(state) {
  const r = state.defaults;
  const busy = state.defaultsBusy;
  const prog = state.defaultsProgress;
  const running = state.action?.status === 'running';
  const lead = leadHTML({
    tone: 'anchor', icon: 'pulse',
    title: '按默认地址体检',
    sub: '逐条检查 hosts 现有记录与内置默认地址：TCP 443 延迟、TLS 证书链 / 域名 / 有效期；下载类域名在证书通过且有可用资源路径时额外测速。整个过程不依赖游戏日志，也不会修改 hosts。',
    meta: `<span class="lead-chip">${ico('shield', 13)} 不修改 hosts</span>
      <span class="lead-chip">${ico('layers', 13)} 不依赖游戏日志</span>`,
    actions: busy
      ? `<button class="btn btn-on-anchor" data-action="check-defaults" disabled><span class="spinner sm"></span> 体检中…</button>`
      : `<button class="btn btn-on-anchor" data-action="check-defaults">${ico('play', 16)} 开始体检</button>`,
    foot: busy
      ? `<div class="run-status"><div class="progress"><span class="progress-bar" style="width:${Math.round(prog.percent || 0)}%"></span></div><div class="progress-txt"><b id="scan-msg">${esc(prog.message || '正在体检默认地址…')}</b><span class="pct" id="scan-pct">${Math.round(prog.percent || 0)}%</span></div></div>`
      : '',
  });

  const infoCard = `<section class="card card-pad check-info">
    ${cardHeadHTML({ icon: 'list', title: '体检范围', sub: '三项检查，逐条给出结论' })}
    <div class="check-list">
      <div class="check-item"><span class="check-ico">${ico('wifi', 17)}</span><div><b>TCP 443 延迟</b><span>逐条连接默认地址与 hosts 现有记录，记录响应耗时。</span></div></div>
      <div class="check-item"><span class="check-ico">${ico('shield', 17)}</span><div><b>TLS 证书链 / 域名 / 有效期</b><span>严格校验证书链、域名匹配与有效期，异常会给出原因。</span></div></div>
      <div class="check-item"><span class="check-ico">${ico('zap', 17)}</span><div><b>下载类域名测速</b><span>证书通过且有可用资源路径时，额外测量下载吞吐。</span></div></div>
    </div>
  </section>`;

  const consoleEmpty = `<div class="console-empty-state">
      <span class="ces-ico">${ico('pulse', 22)}</span>
      <b>体检日志会实时显示在这里</b>
      <span>点击上方「开始体检」，逐条检查 hosts 现有记录与内置默认地址的延迟、证书与下载速度。</span>
    </div>`;

  if (!r) {
    return `<div class="page defaults-page">
      ${actionCardHTML(state)}
      ${lead}
      <div class="page-body defaults-idle-body">
        ${infoCard}
        ${consoleHTML(state.log, { title: 'engine · 体检日志', cls: 'fill-console', empty: consoleEmpty })}
      </div>
    </div>`;
  }

  const chips = `<span class="badge ok">可用 ${r.ok} 条</span><span class="badge bad">异常 ${r.bad} 条</span><span class="badge muted">连不上 ${r.dead} 条</span><span class="badge warn">取证书超时 ${r.timeout} 条</span>`;
  const missingSet = new Set((r.missing || []).map((e) => e.domain + '|' + e.ip));
  const rows = (r.rows || []).map((row) => {
    const miss = missingSet.has(row.domain + '|' + row.ip);
    return `<tr class="${miss ? 'missing' : ''}">
      <td class="domain-cell">${esc(row.domain)}</td>
      <td class="ip-cell">${esc(row.ip)}</td>
      <td><span class="badge ${row.source === '内置' ? 'info' : 'muted'}">${esc(row.source)}</span></td>
      <td class="num ${latClass(row.ms)}">${row.ms != null ? `${row.ms}ms` : '不通'}</td>
      <td>${certStateBadge(row)}</td>
      <td class="num">${row.kbps ? fmtKbps(row.kbps) : '<span class="muted">—</span>'}</td>
      <td class="dim">${miss ? '<span class="badge info">hosts 中缺失 · 可补入</span>' : esc(row.note || '')}</td>
    </tr>`;
  }).join('');
  const adviceCls = (r.bad || r.dead || r.timeout) ? 'warn' : (r.missing?.length ? 'info' : 'ok');
  const abnormal = (r.bad || 0) + (r.dead || 0) + (r.timeout || 0);
  const needRescan = abnormal > 0;
  const missingN = r.missing?.length || 0;
  const hasAction = state.action?.page === 'defaults';
  const adviceActions = needRescan
    ? `<button class="btn btn-primary btn-sm" data-action="nav" data-page="scan">${ico('refresh', 14)} 去检测台重新检测</button>
       <button class="btn btn-ghost btn-sm" data-action="nav" data-page="recommend">${ico('list', 14)} 前往推荐清单修改 hosts ${ico('arrowRight', 13)}</button>`
    : missingN
      ? `<button class="btn btn-primary btn-sm" data-action="nav" data-page="recommend">${ico('list', 14)} 前往推荐清单修改 hosts ${ico('arrowRight', 13)}</button>
         <button class="btn btn-ghost btn-sm" data-action="apply-missing" ${running ? 'disabled' : ''}>${ico('save', 14)} 补入 ${missingN} 条缺失记录</button>`
      : `<button class="btn btn-ghost btn-sm" data-action="nav" data-page="recommend">${ico('list', 14)} 查看推荐清单</button>`;

  const resLead = leadHTML({
    tone: adviceCls, icon: abnormal ? 'alert' : 'checkCircle',
    title: `${r.ok} 条可用 · ${abnormal} 条异常`,
    sub: `${esc(r.generatedAt || '')}${r.generatedAt ? ' · ' : ''}报告已保存到 default-check.txt`,
    meta: `${chips}${missingN ? `<span class="lead-meta-txt">另有 ${missingN} 条内置记录未写入 hosts</span>` : ''}`,
    actions: `${missingN ? `<button class="btn btn-primary btn-sm" data-action="apply-missing" ${running ? 'disabled' : ''}>${ico('save', 14)} 补入 ${missingN} 条缺失记录</button>` : ''}
      <button class="btn btn-ghost btn-sm" data-action="check-defaults" ${busy ? 'disabled' : ''}>${ico('refresh', 14)} 重新体检</button>`,
  });

  const adviceCard = `<div class="banner ${adviceCls} advice-card defaults-advice">
    ${ico('info', 18)}
    <div class="advice-body">
      <div class="advice-txt">${esc(r.advice || '')}</div>
      <div class="advice-actions">${adviceActions}</div>
    </div>
  </div>`;

  const tableCard = `<section class="card card-pad fill-card defaults-table-card">
    ${cardHeadHTML({ icon: 'list', title: '逐条体检明细', sub: '默认地址与 hosts 现有记录合并检查，缺失项会单独标注' })}
    <div class="table-wrap">
      <table class="tbl def-table">
        <thead><tr><th>域名</th><th>IP</th><th>来源</th><th>延迟</th><th>证书</th><th>下载速度</th><th>说明</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </section>`;

  const logLines = state.log || [];
  const logDetails = `<details class="builtin defaults-log-details">
    <summary>${ico('terminal', 14)} 查看体检日志（${logLines.length} 行）</summary>
    <div class="builtin-body">${logLines.length
      ? logLines.map((l) => `<div class="log-line ${logClass(l)}">${esc(l) || ' '}</div>`).join('')
      : '<div class="log-line l-dim">本次体检没有日志输出</div>'}</div>
  </details>`;

  return `<div class="page defaults-page has-result">
    ${actionCardHTML(state)}
    ${hasAction ? '' : resLead}
    ${hasAction ? '' : adviceCard}
    ${tableCard}
    ${hasAction ? '' : logDetails}
  </div>`;
}
