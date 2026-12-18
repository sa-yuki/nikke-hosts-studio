// 状态派生与数据整形：把引擎返回的 hosts / 推荐 / 检测结果整理成视图直接可用的结构。
// 只读 state，不改 state，无 DOM 依赖。
import { fmtKbps } from './dom.js';

// 推荐清单（st.entries）与当前 hosts（st.current）逐域名对比：same / diff / missing
export function recCompare(st) {
  const cur = st?.current || [];
  const rec = st?.entries || [];
  const curMap = new Map();
  for (const c of cur) { if (!curMap.has(c.domain)) curMap.set(c.domain, []); curMap.get(c.domain).push(c.ip); }
  const recMap = new Map();
  for (const e of rec) { if (!recMap.has(e.domain)) recMap.set(e.domain, []); recMap.get(e.domain).push(e.ip); }
  const out = new Map();
  for (const [d, ips] of recMap) {
    const have = curMap.get(d) || [];
    if (!have.length) out.set(d, 'missing');
    else if ([...ips].sort().join(',') === [...have].sort().join(',')) out.set(d, 'same');
    else out.set(d, 'diff');
  }
  return out;
}

// 把 [{domain, ip, ...}] 按服务器 IP 归组，域名跟随服务器集中展示
export function groupByIP(entries) {
  const map = new Map();
  for (const e of entries) {
    if (!e || !e.ip) continue;
    if (!map.has(e.ip)) map.set(e.ip, { ip: e.ip, family: e.family || (e.ip.includes(':') ? 6 : 4), entries: [], domains: [] });
    const g = map.get(e.ip);
    g.entries.push(e);
    if (!g.domains.includes(e.domain)) g.domains.push(e.domain);
  }
  return [...map.values()];
}

export function currentIPsOf(st, domain) {
  return [...new Set((st?.current || []).filter((c) => c.domain === domain).map((c) => c.ip))];
}

// 推荐清单 / hosts 页：从最近一次检测结果里取该服务器组的实测表现
export function groupLivePerf(state, g) {
  const rows = [];
  for (const e of g.entries) {
    const row = state.results[e.domain]?.rows?.find((r) => r.ip === e.ip);
    if (row) rows.push(row);
  }
  if (!rows.length) return '';
  const out = [];
  const ms = rows.map((r) => r.ms).filter((v) => v != null);
  if (ms.length) {
    const lo = Math.min(...ms), hi = Math.max(...ms);
    out.push(`<span class="badge muted">${lo === hi ? `${lo} ms` : `${lo}–${hi} ms`}</span>`);
  }
  const sp = rows.find((r) => r.multiKbps || r.kbps);
  if (sp && sp.multiKbps) out.push(`<span class="chip-speed">${sp.multiThreads || 4} 线程 ${fmtKbps(sp.multiKbps)}</span>`);
  if (sp && sp.kbps) out.push(`<span class="chip-speed">单线程 ${fmtKbps(sp.kbps)}</span>`);
  return out.join('');
}

// 顶栏状态胶囊：hosts 是否与推荐同步
export function hostsStatus(st) {
  if (!st) return { cls: '', text: '读取状态中…' };
  const cur = st.current || [];
  const rec = st.entries || [];
  if (!st.hostsExists) return { cls: 'warn', text: '找不到 hosts 文件' };
  if (!cur.length) return { cls: 'warn', text: 'hosts 尚未配置 NIKKE 记录' };
  if (rec.length) {
    const cmp = recCompare(st);
    const diff = [...cmp.values()].filter((v) => v !== 'same').length;
    if (!diff) return { cls: 'ok', text: `hosts 已与推荐同步 · ${cur.length} 条记录` };
    return { cls: 'warn', text: `hosts 与推荐有 ${diff} 个域名差异` };
  }
  return { cls: 'info', text: `hosts 生效中 · ${cur.length} 条记录` };
}

// 把本次检测结果按“选中的服务器 IP”归组；没有选出节点的域名单独放进 unselected
export function groupScanServers(state) {
  const map = new Map();
  const unselected = [];
  for (const d of state.resultOrder) {
    const res = state.results[d];
    if (!res) continue;
    const sel = res.selected || [];
    if (!sel.length) { unselected.push(res); continue; }
    for (const ip of sel) {
      if (!map.has(ip)) map.set(ip, { ip, family: ip.includes(':') ? 6 : 4, members: [] });
      const row = (res.rows || []).find((r) => r.ip === ip) || null;
      map.get(ip).members.push({ res, row });
    }
  }
  const groups = [...map.values()].map((g) => {
    const ms = g.members.map((m) => m.row?.ms).filter((v) => v != null);
    return {
      ...g,
      minMs: ms.length ? Math.min(...ms) : null,
      maxMs: ms.length ? Math.max(...ms) : null,
    };
  });
  groups.sort((a, b) => b.members.length - a.members.length || (a.minMs ?? 9999) - (b.minMs ?? 9999));
  return { groups, unselected };
}
