// 移动端状态派生：把引擎推荐清单（st.entries）与生效规则（mobile.rules）对齐比较。
// 纯函数、只读 state，无 DOM 依赖，可在 Node 里做渲染冒烟测试。
import { fmtKbps } from '../core/dom.js';

// 推荐清单 vs 生效规则：返回每个域名的状态（same / diff / missing）与计数
export function rulesCompare(st, mobile) {
  const entries = st?.entries || [];
  const rules = mobile?.rules?.rules || [];
  const activeBy = new Map();
  for (const r of rules) activeBy.set(r.domain, [...(r.ips || [])].sort().join(','));
  const recBy = new Map();
  for (const e of entries) {
    if (!e || !e.domain || !e.ip) continue;
    if (!recBy.has(e.domain)) recBy.set(e.domain, new Set());
    recBy.get(e.domain).add(e.ip);
  }
  const status = new Map();
  let same = 0;
  let diff = 0;
  let missing = 0;
  for (const [domain, set] of recBy) {
    const rec = [...set].sort().join(',');
    if (!activeBy.has(domain)) { status.set(domain, 'missing'); missing++; }
    else if (activeBy.get(domain) === rec) { status.set(domain, 'same'); same++; }
    else { status.set(domain, 'diff'); diff++; }
  }
  return { status, same, diff, missing, pending: diff + missing, total: recBy.size };
}

// 生效规则（domain → ips）拍平成 Entry 列表，供没有推荐清单时直接启用加速
export function entriesFromRules(rules) {
  const list = rules?.rules || [];
  const out = [];
  for (const r of list) {
    for (const ip of r.ips || []) out.push({ domain: r.domain, ip, family: String(ip).includes(':') ? 6 : 4 });
  }
  return out;
}

// 启用加速 / 更新规则时提交给本地接口的条目：优先用推荐清单，没有则退回当前生效规则
export function entriesForAccel(st, mobile) {
  if (st?.entries?.length) return st.entries;
  return entriesFromRules(mobile?.rules);
}

// 顶栏 / 规则 Tab 角标用：推荐清单里与生效规则不一致的域名数量
export function pendingRuleCount(state) {
  const st = state.st;
  if (!st?.entries?.length) return 0;
  return rulesCompare(st, state.mobile).pending;
}

// 某台推荐服务器的实测表现（从最近一次检测结果里取）
export function serverPerf(state, g) {
  const rows = [];
  for (const e of g.entries || []) {
    const row = state.results?.[e.domain]?.rows?.find((r) => r.ip === e.ip);
    if (row) rows.push(row);
  }
  if (!rows.length) return { msRange: '', multiKbps: 0, multiThreads: 4, kbps: 0 };
  const ms = rows.map((r) => r.ms).filter((v) => v != null);
  const msRange = ms.length ? (Math.min(...ms) === Math.max(...ms) ? `${ms[0]} ms` : `${Math.min(...ms)}–${Math.max(...ms)} ms`) : '';
  const sp = rows.find((r) => r.multiKbps || r.kbps);
  return {
    msRange,
    multiKbps: sp?.multiKbps || 0,
    multiThreads: sp?.multiThreads || 4,
    kbps: sp?.kbps || 0,
    speedText: sp?.multiKbps ? `${sp.multiThreads || 4} 线程 ${fmtKbps(sp.multiKbps)}` : (sp?.kbps ? `单线程 ${fmtKbps(sp.kbps)}` : ''),
  };
}

// 解析日志里的命中统计
export function dnsStats(entries) {
  const list = entries || [];
  const hits = list.filter((e) => e && e.hit).length;
  return { total: list.length, hits, misses: list.length - hits };
}
