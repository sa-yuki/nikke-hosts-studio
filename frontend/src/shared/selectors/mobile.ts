import type { DnsLogEntry, EngineState, HostEntry, MobileRulesState, MobileState } from '../types';
import type { CompareStatus } from './engine';

export interface RulesCompareSummary {
  status: Map<string, CompareStatus>;
  same: number;
  diff: number;
  missing: number;
  pending: number;
  total: number;
}

export function rulesCompare(
  st: EngineState | null | undefined,
  mobile: MobileState | null | undefined,
): RulesCompareSummary {
  const entries = st?.entries || [];
  const rules = mobile?.rules?.rules || [];
  const activeBy = new Map<string, string>();
  for (const r of rules) {
    activeBy.set(r.domain, [...(r.ips || [])].sort().join(','));
  }
  const recBy = new Map<string, Set<string>>();
  for (const e of entries) {
    if (!e || !e.domain || !e.ip) continue;
    let set = recBy.get(e.domain);
    if (!set) {
      set = new Set();
      recBy.set(e.domain, set);
    }
    set.add(e.ip);
  }
  const status = new Map<string, CompareStatus>();
  let same = 0;
  let diff = 0;
  let missing = 0;
  for (const [domain, set] of recBy) {
    const rec = [...set].sort().join(',');
    if (!activeBy.has(domain)) {
      status.set(domain, 'missing');
      missing++;
    } else if (activeBy.get(domain) === rec) {
      status.set(domain, 'same');
      same++;
    } else {
      status.set(domain, 'diff');
      diff++;
    }
  }
  return { status, same, diff, missing, pending: diff + missing, total: recBy.size };
}

export function entriesFromRules(rules: MobileRulesState | null | undefined): HostEntry[] {
  const list = rules?.rules || [];
  const out: HostEntry[] = [];
  for (const r of list) {
    for (const ip of r.ips || []) {
      out.push({ domain: r.domain, ip, family: String(ip).includes(':') ? 6 : 4 });
    }
  }
  return out;
}

export function entriesForAccel(
  st: EngineState | null | undefined,
  mobile: MobileState | null | undefined,
): HostEntry[] {
  if (st?.entries?.length) return st.entries;
  return entriesFromRules(mobile?.rules);
}

export function pendingRuleCount(
  st: EngineState | null | undefined,
  mobile: MobileState | null | undefined,
): number {
  if (!st?.entries?.length) return 0;
  return rulesCompare(st, mobile).pending;
}

export function dnsStats(entries: DnsLogEntry[] | undefined): {
  total: number;
  hits: number;
  misses: number;
} {
  const list = entries || [];
  const hits = list.filter((e) => e && e.hit).length;
  return { total: list.length, hits, misses: list.length - hits };
}
