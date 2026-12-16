// 视图：加速（首页）—— 本地 DNS 加速开关、状态概览、最近解析与生效规则预览。
import { ico, esc } from '../../core/dom.js';
import { MODE_LABEL } from '../../core/constants.js';
import { entriesForAccel, dnsStats } from '../selectors.js';
import { shortTime, shortDateTime, ipChip, dnsRowHTML, loadingHTML } from '../ui.js';

function heroHTML(ctx) {
  const { running, canStart, vpn, rules, hasRules, hasEntries, entries, historyCount } = ctx;
  const domainCount = hasRules ? rules.ruleCount : new Set(entries.map((e) => e.domain)).size;
  const ipCount = hasRules ? rules.ipCount : entries.length;
  const targetNote = vpn.perApp === false ? '全机 DNS 模式（已排除本应用）' : '仅作用于目标游戏';

  let sub;
  if (running) sub = `已接管 ${domainCount} 个 NIKKE 域名 · ${targetNote}`;
  else if (vpn.available === false) sub = 'VPN 加速服务尚未接入，暂时无法开启';
  else if (hasRules) sub = `已有 ${domainCount} 个域名的规则就绪，点击即可开启加速`;
  else if (hasEntries) sub = '推荐节点已就绪，启用后仅接管游戏的 DNS 解析';
  else sub = '先检测当前网络，生成推荐节点后再启用加速';

  const stateText = running ? '运行中' : (vpn.available === false ? '服务未接入' : '未开启');
  const title = running ? '加速运行中'
    : (vpn.available === false ? '加速服务未接入' : (canStart ? '点击开启加速' : '还没有加速规则'));
  const powerAction = running ? 'accel-stop' : (canStart ? 'accel-open' : 'nav');
  const powerAttr = (!running && !canStart) ? ' data-page="scan"' : '';

  const primary = running
    ? `<button class="m-btn m-btn-hero-glass m-btn-lg m-btn-block" data-action="accel-stop">${ico('stop', 16)} 停止加速</button>`
    : canStart
      ? `<button class="m-btn m-btn-grad m-btn-lg m-btn-block" data-action="accel-open">${ico('shield', 17)} 启用加速</button>`
      : `<button class="m-btn m-btn-grad m-btn-lg m-btn-block" data-action="nav" data-page="scan">${ico('target', 17)} 去检测网络</button>`;

  return `<section class="m-hero ${running ? 'is-on' : 'is-off'}">
    <div class="m-hero-glow" aria-hidden="true"></div>
    <div class="m-hero-top">
      <span class="m-hero-kicker"><i class="m-live-dot"></i> 本地 DNS 加速</span>
      <span class="m-hero-state">${esc(stateText)}</span>
    </div>
    <div class="m-hero-center">
      <button class="m-power ${running ? 'on' : ''}" data-action="${powerAction}"${powerAttr} aria-label="${running ? '停止加速' : '启用加速'}">
        <span class="m-power-ring r1" aria-hidden="true"></span>
        <span class="m-power-ring r2" aria-hidden="true"></span>
        <span class="m-power-core">${ico('power', 36)}</span>
      </button>
      <div class="m-hero-title">${esc(title)}</div>
      <p class="m-hero-sub">${esc(sub)}</p>
    </div>
    <div class="m-hero-stats">
      <div class="m-hstat"><b>${domainCount}</b><span>域名规则</span></div>
      <div class="m-hstat"><b>${ipCount}</b><span>解析地址</span></div>
      <div class="m-hstat"><b>${running ? esc(shortTime(vpn.startedAt)) : historyCount}</b><span>${running ? '启用时间' : '历史快照'}</span></div>
    </div>
    <div class="m-hero-actions">${primary}</div>
  </section>`;
}

function bannersHTML(ctx) {
  const { vpn } = ctx;
  const out = [];
  if (vpn.available === false) {
    out.push(`<div class="m-banner warn">${ico('alert', 17)}<div><b>VPN 加速服务尚未接入</b><span>当前安装包未启用本地 VPN 服务；检测、推荐清单与规则管理仍可正常使用。</span></div></div>`);
  }
  if (vpn.message) {
    out.push(`<div class="m-banner ${vpn.running ? 'info' : 'warn'}">${ico('info', 17)}<div><b>加速提示</b><span>${esc(vpn.message)}</span></div></div>`);
  }
  return out.join('');
}

function tilesHTML(ctx) {
  const { mobile, rules, hasRules } = ctx;
  const stats = dnsStats(mobile?.dnsLog || []);
  const historyCount = mobile?.historyCount ?? 0;
  return `<div class="m-tiles">
    <button class="m-tile" data-action="open-dnslog">
      <span class="m-tile-ico green">${ico('zap', 17)}</span>
      <b>${stats.total ? `${stats.hits}<small>/${stats.total}</small>` : '0'}</b>
      <span>解析命中</span>
    </button>
    <button class="m-tile" data-action="open-rules" data-tab="active">
      <span class="m-tile-ico sky">${ico('shield', 17)}</span>
      <b>${hasRules ? rules.ruleCount : 0}</b>
      <span>生效域名</span>
    </button>
    <button class="m-tile" data-action="open-rules" data-tab="history">
      <span class="m-tile-ico violet">${ico('history', 17)}</span>
      <b>${historyCount}</b>
      <span>历史快照</span>
    </button>
  </div>`;
}

function dnsCardHTML(ctx) {
  const { mobile, running } = ctx;
  const all = mobile?.dnsLog || [];
  const list = all.slice(-5).reverse();
  const stats = dnsStats(all);
  return `<section class="m-card">
    <div class="m-card-head">
      <div class="m-card-title">${ico('wifi', 16)} 最近解析${stats.total ? ` <span class="m-count">命中 ${stats.hits}/${stats.total}</span>` : ''}</div>
      ${all.length ? `<button class="m-link" data-action="open-dnslog">全部 ${ico('chevronRight', 13)}</button>` : ''}
    </div>
    ${list.length
      ? `<div class="m-dns-list">${list.map(dnsRowHTML).join('')}</div>`
      : `<div class="m-mini-empty">${ico('wifi', 18)}<span>${running ? '等待游戏发起 DNS 查询，命中记录会显示在这里' : '启用加速并启动游戏后，这里会显示 DNS 拦截记录'}</span></div>`}
  </section>`;
}

function rulesCardHTML(ctx) {
  const { rules } = ctx;
  const list = (rules.rules || []).slice(0, 4);
  return `<section class="m-card">
    <div class="m-card-head">
      <div class="m-card-title">${ico('layers', 16)} 生效规则 <span class="m-count">${rules.ruleCount} 个域名 · ${rules.ipCount} 条地址</span></div>
      <button class="m-link" data-action="open-rules" data-tab="active">管理 ${ico('chevronRight', 13)}</button>
    </div>
    <div class="m-rule-mini">
      ${list.map((r) => `<div class="m-rule-mini-row">
        <span class="mono m-rule-mini-domain">${esc(r.domain)}</span>
        <span class="m-rule-mini-ips">${(r.ips || []).map(ipChip).join('')}</span>
      </div>`).join('')}
    </div>
    ${rules.ruleCount > list.length ? `<button class="m-more-row" data-action="open-rules" data-tab="active">查看全部 ${rules.ruleCount} 条规则 ${ico('chevronRight', 14)}</button>` : ''}
  </section>`;
}

function stepsCardHTML() {
  const steps = [
    ['target', '检测当前网络', '并行查询 DNS 与 DoH，校验证书、延迟与下载吞吐'],
    ['list', '核对推荐节点', '按服务器查看每个域名选中的解析地址'],
    ['shield', '启用本地加速', '只接管目标游戏的 DNS 解析，可随时停止'],
  ];
  return `<section class="m-card m-steps">
    <div class="m-card-title">三步开始加速</div>
    ${steps.map(([, title, desc], i) => `<div class="m-step">
      <span class="m-step-no">${i + 1}</span>
      <div class="m-step-copy"><b>${esc(title)}</b><span>${esc(desc)}</span></div>
    </div>`).join('')}
  </section>`;
}

export function renderView(state) {
  const { st, mobile } = state;
  if (!st && !mobile) return loadingHTML();
  const vpn = mobile?.vpn || { running: false, available: true, perApp: true, targetPackage: null, startedAt: null, message: '' };
  const rules = mobile?.rules || { present: false, mode: '', generatedAt: '', ruleCount: 0, ipCount: 0, rules: [] };
  const entries = st?.entries || [];
  const running = !!vpn.running;
  const hasRules = !!rules.present && rules.ruleCount > 0;
  const hasEntries = entries.length > 0;
  const accelEntries = entriesForAccel(st, mobile);
  const canStart = vpn.available !== false && accelEntries.length > 0;
  const ctx = {
    vpn, rules, entries, running, hasRules, hasEntries, canStart,
    mobile, st, historyCount: mobile?.historyCount ?? 0,
  };

  return `<div class="m-page m-home">
    ${heroHTML(ctx)}
    ${bannersHTML(ctx)}
    ${tilesHTML(ctx)}
    ${state.mobileError ? `<div class="m-banner warn">${ico('alert', 17)}<div><b>读取加速状态失败</b><span>${esc(state.mobileError)}</span></div></div>` : ''}
    ${dnsCardHTML(ctx)}
    ${hasRules ? rulesCardHTML(ctx) : stepsCardHTML()}
    <div class="m-foot-note">${ico('lock', 13)} 本地 DNS 加速不中转任何流量${hasRules ? ` · 模式 ${esc(MODE_LABEL[rules.mode] || '自动')} · 生成于 ${esc(shortDateTime(rules.generatedAt))}` : ''}</div>
  </div>`;
}
