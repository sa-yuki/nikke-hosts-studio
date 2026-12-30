import type { DomainInfo, IPMode, ThemeMode } from '../types';

export const MODE_DESC: Record<IPMode, string>;
export const MODE_LABEL: Record<IPMode, string>;
export const MODE_SHORT: Record<IPMode, string>;
export const LEVEL_INFINITE_PASS_DOMAINS: string[];
export const CORE_DOMAINS: string[];
export const FORUM_DOMAINS: string[];
export const DOMAIN_GROUPS: Array<{ id: string; label: string; sub: string }>;
export const THEME_MODES: ThemeMode[];
export const SOURCE_LABEL: Record<string, string>;

export interface GroupedDomainBucket {
  id: string;
  label: string;
  sub: string;
  domains: DomainInfo[];
}

export function isManagedHost(host: string): boolean;
export function hostsLineHasManagedHost(line: string): boolean;
export function domainGroupId(d: DomainInfo): string;
export function groupedDomains(domains: DomainInfo[] | undefined): GroupedDomainBucket[];
