// Formatting & presentation helpers (pure, zero DOM dependencies).

export function fmtKbps(k: number | null | undefined): string {
  if (k == null) return '—';
  if (k >= 1024) return `${(k / 1024).toFixed(1)} MB/s`;
  return `${k} KB/s`;
}

export function fmtSize(bytes: number | null | undefined): string {
  const n = Number(bytes) || 0;
  return n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`;
}

export function famOf(ip: string): 4 | 6 {
  return String(ip || '').includes(':') ? 6 : 4;
}

export function latTone(ms: number | null | undefined): 'good' | 'mid' | 'bad' | '' {
  if (ms == null) return 'bad';
  if (ms < 50) return 'good';
  if (ms < 120) return 'mid';
  return '';
}

export function certInfo(row: {
  cert?: string;
  certState?: string;
  certText?: string;
  certNote?: string;
  note?: string;
}): { tone: 'ok' | 'warn' | 'bad' | 'muted'; label: string; title: string } {
  const st = row.certState || row.cert;
  const text = row.certText || row.cert || '';
  const detail = row.certNote || row.note || '';
  if (st === 'ok' || text === 'OK') return { tone: 'ok', label: '证书 OK', title: '' };
  if (st === 'dead' || text === '不通') return { tone: 'muted', label: '不通', title: '' };
  if (st === 'timeout' || text === '超时') return { tone: 'warn', label: '证书超时', title: detail };
  if (st === 'mismatch' || text === '不符' || text === '域名不符') {
    return { tone: 'warn', label: '证书不符', title: detail };
  }
  if (st === 'invalid' || text === '过期' || text === '不受信') {
    return { tone: 'bad', label: `证书${text === 'invalid' ? '无效' : text}`, title: detail };
  }
  return { tone: 'bad', label: '证书失败', title: detail };
}

export function stabilityInfo(row: {
  stats?: {
    samples?: number;
    minMs?: number;
    avgMs?: number;
    p95Ms?: number;
    maxMs?: number;
    jitterMs?: number;
    spikes?: number;
    fails?: number;
  } | null;
}): { tone: 'warn' | 'muted'; label: string; title: string } | null {
  const s = row?.stats;
  if (!s || !s.samples) return null;
  const warn = (s.spikes || 0) > 0 || (s.fails || 0) > 0;
  const parts = [`P95 ${s.p95Ms}ms`];
  if (s.jitterMs) parts.push(`抖动 ${s.jitterMs}ms`);
  if (s.spikes) parts.push(`重传 ${s.spikes}`);
  if (s.fails) parts.push(`失败 ${s.fails}`);
  const title = `稳定性采样 ${s.samples} 次${s.fails ? ` · 失败 ${s.fails}` : ''} · 最小 ${s.minMs}ms · 平均 ${s.avgMs}ms · P95 ${s.p95Ms}ms · 最大 ${s.maxMs}ms · 抖动 ${s.jitterMs}ms · 重传尖峰 ${s.spikes}`;
  return { tone: warn ? 'warn' : 'muted', label: parts.join(' · '), title };
}

export function logClass(line: string): string {
  if (/^\s*$/.test(line)) return 'l-dim';
  if (/无可用|连不上|失败|不符|过期|不受信|错误|没有可用 IP/.test(line)) return 'l-err';
  if (/→ 选中|检测完成|已保存到|推荐 hosts 清单|通过证书校验|都正常/.test(line)) return 'l-good';
  if (/^\[\d+\/\d+\]|════/.test(line)) return 'l-title';
  if (/测速路径|参考信息|使用.*地址|官方启动器游戏版本|官方 CDN 清单/.test(line)) return 'l-accent';
  if (/注意|跳过|未找到|只找到|取消|参考样本/.test(line)) return 'l-warn';
  return '';
}

export function shortTime(ts: string | null | undefined): string {
  if (!ts) return '—';
  const m = /(\d{2}:\d{2})(?::\d{2})?/.exec(String(ts));
  return m ? m[1] : String(ts);
}

export function shortDateTime(ts: string | null | undefined): string {
  if (!ts) return '未知';
  const m = /(\d{2}-\d{2}\s+\d{2}:\d{2})/.exec(String(ts));
  return m ? m[1] : String(ts);
}
