import type { CandidateRow, DomainScanResult, EngineState, HostEntry } from '../types';
import { fmtKbps } from '../utils/format';

export type CompareStatus = 'same' | 'diff' | 'missing';

export interface ServerEntryGroup {
  ip: string;
  family: 4 | 6;
  entries: HostEntry[];
  domains: string[];
}

export interface ScanServerMember {
  res: DomainScanResult;
  row: CandidateRow | null;
}

export interface ScanServerGroup {
  ip: string;
  family: 4 | 6;
  members: ScanServerMember[];
  minMs: number | null;
  maxMs: number | null;
}

export interface ServerPerfSummary {
  msRange: string;
  multiKbps: number;
  multiThreads: number;
  kbps: number;
  speedText: string;
}

export function recCompare(st: EngineState | null | undefined): Map<string, CompareStatus> {
  const cur = st?.current || [];
  const rec = st?.entries || [];
  const curMap = new Map<string, string[]>();
  for (const c of cur) {
    const list = curMap.get(c.domain) || [];
    list.push(c.ip);
    curMap.set(c.domain, list);
  }
  const recMap = new Map<string, string[]>();
  for (const e of rec) {
    const list = recMap.get(e.domain) || [];
    list.push(e.ip);
    recMap.set(e.domain, list);
  }
  const out = new Map<string, CompareStatus>();
  for (const [d, ips] of recMap) {
    const have = curMap.get(d) || [];
    if (!have.length) out.set(d, 'missing');
    else if ([...ips].sort().join(',') === [...have].sort().join(',')) out.set(d, 'same');
    else out.set(d, 'diff');
  }
  return out;
}

export function groupByIP(entries: HostEntry[] | undefined): ServerEntryGroup[] {
  const map = new Map<string, ServerEntryGroup>();
  for (const e of entries || []) {
    if (!e || !e.ip) continue;
    let g = map.get(e.ip);
    if (!g) {
      g = {
        ip: e.ip,
        family: (e.family === 6 || e.ip.includes(':')) ? 6 : 4,
        entries: [],
        domains: [],
      };
      map.set(e.ip, g);
    }
    g.entries.push(e);
    if (!g.domains.includes(e.domain)) g.domains.push(e.domain);
  }
  return [...map.values()].sort(
    (a, b) => b.domains.length - a.domains.length || a.family - b.family || a.ip.localeCompare(b.ip),
  );
}

export function currentIPsOf(st: EngineState | null | undefined, domain: string): string[] {
  return [...new Set((st?.current || []).filter((c) => c.domain === domain).map((c) => c.ip))];
}

export function hostsStatus(st: EngineState | null | undefined): {
  tone: 'ok' | 'warn' | 'info' | 'muted';
  text: string;
} {
  if (!st) return { tone: 'muted', text: '读取状态中…' };
  const cur = st.current || [];
  const rec = st.entries || [];
  if (st.hostsExists === false) return { tone: 'warn', text: '找不到 hosts 文件' };
  if (!cur.length) return { tone: 'warn', text: 'hosts 尚未配置加速记录' };
  if (rec.length) {
    const cmp = recCompare(st);
    const diff = [...cmp.values()].filter((v) => v !== 'same').length;
    if (!diff) return { tone: 'ok', text: `hosts 已与推荐同步 · ${cur.length} 条记录` };
    return { tone: 'warn', text: `hosts 与推荐有 ${diff} 个域名差异` };
  }
  return { tone: 'info', text: `hosts 生效中 · ${cur.length} 条记录` };
}

export function groupScanServers(
  results: Record<string, DomainScanResult>,
  resultOrder: string[],
): { groups: ScanServerGroup[]; unselected: DomainScanResult[] } {
  const map = new Map<string, { ip: string; family: 4 | 6; members: ScanServerMember[] }>();
  const unselected: DomainScanResult[] = [];
  for (const d of resultOrder) {
    const res = results[d];
    if (!res) continue;
    const sel = res.selected || [];
    if (!sel.length) {
      unselected.push(res);
      continue;
    }
    for (const ip of sel) {
      let g = map.get(ip);
      if (!g) {
        g = { ip, family: ip.includes(':') ? 6 : 4, members: [] };
        map.set(ip, g);
      }
      const row = (res.rows || []).find((r) => r.ip === ip) || null;
      g.members.push({ res, row });
    }
  }
  const groups: ScanServerGroup[] = [...map.values()].map((g) => {
    const ms = g.members.map((m) => m.row?.ms).filter((v): v is number => v != null);
    return {
      ...g,
      minMs: ms.length ? Math.min(...ms) : null,
      maxMs: ms.length ? Math.max(...ms) : null,
    };
  });
  groups.sort((a, b) => b.members.length - a.members.length || (a.minMs ?? 9999) - (b.minMs ?? 9999));
  return { groups, unselected };
}

export function serverPerf(
  results: Record<string, DomainScanResult>,
  g: Pick<ServerEntryGroup, 'ip' | 'entries'>,
): ServerPerfSummary {
  const rows: CandidateRow[] = [];
  for (const e of g.entries || []) {
    const row = results?.[e.domain]?.rows?.find((r) => r.ip === e.ip);
    if (row) rows.push(row);
  }
  if (!rows.length) {
    return { msRange: '', multiKbps: 0, multiThreads: 4, kbps: 0, speedText: '' };
  }
  const ms = rows.map((r) => r.ms).filter((v): v is number => v != null);
  const msRange = ms.length
    ? (Math.min(...ms) === Math.max(...ms) ? `${ms[0]} ms` : `${Math.min(...ms)}–${Math.max(...ms)} ms`)
    : '';
  const sp = rows.find((r) => r.multiKbps || r.kbps);
  return {
    msRange,
    multiKbps: sp?.multiKbps || 0,
    multiThreads: sp?.multiThreads || 4,
    kbps: sp?.kbps || 0,
    speedText: sp?.multiKbps
      ? `${sp.multiThreads || 4} 线程 ${fmtKbps(sp.multiKbps)}`
      : (sp?.kbps ? `单线程 ${fmtKbps(sp.kbps)}` : ''),
  };
}
