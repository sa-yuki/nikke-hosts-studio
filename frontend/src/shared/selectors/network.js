// Pure network selectors shared across desktop views and Node contract tests.

export const RATE_STATES = new Set(['running', 'partial']);

export const SERVICE_STATUS_LABELS = {
  stopped: '未开启',
  starting: '正在开启',
  stopping: '正在停止',
  warming: '采集中',
  running: '运行中',
  partial: '采样不完整',
  stale: '读数过期',
  no_process: '等待进程',
  error: '已停止',
  unavailable: '不可用',
};

export function fmtRate(value) {
  if (value == null || !Number.isFinite(value) || value < 0) return '—';
  return `${(value / 1048576).toFixed(2)} MiB/s`;
}

export function ipRates(monitor) {
  const map = new Map();
  if (!monitor?.running || !RATE_STATES.has(monitor.status)) return map;
  for (const row of monitor.rates || []) {
    if (typeof row.ip !== 'string' || !Number.isFinite(row.bps) || row.bps < 0) continue;
    map.set(row.ip, (map.get(row.ip) || 0) + row.bps);
  }
  return map;
}

export function timeLabel(ms) {
  return ms > 0 ? new Date(ms).toLocaleTimeString('zh-CN', { hour12: false }) : '—';
}

function snapshotMap(snapshot) {
  const map = new Map();
  for (const e of snapshot?.entries || []) {
    if (!map.has(e.domain)) map.set(e.domain, new Set());
    map.get(e.domain).add(e.ip);
  }
  return map;
}

export function snapshotDiff(before, after) {
  const a = snapshotMap(before);
  const b = snapshotMap(after);
  return [...new Set([...a.keys(), ...b.keys()])]
    .sort()
    .map((domain) => ({
      domain,
      before: [...(a.get(domain) || [])].sort(),
      after: [...(b.get(domain) || [])].sort(),
    }))
    .filter((row) => row.before.join('|') !== row.after.join('|'));
}
