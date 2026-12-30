import type { MonitorState, ShareSnapshot } from '../types';

export const RATE_STATES: Set<string>;
export const SERVICE_STATUS_LABELS: Record<string, string>;

export interface SnapshotDiffRow {
  domain: string;
  before: string[];
  after: string[];
}

export function fmtRate(value: number | null | undefined): string;
export function ipRates(monitor: MonitorState | null | undefined): Map<string, number>;
export function timeLabel(ms: number | undefined): string;
export function snapshotDiff(
  before: Pick<ShareSnapshot, 'entries'> | null | undefined,
  after: Pick<ShareSnapshot, 'entries'> | null | undefined,
): SnapshotDiffRow[];
