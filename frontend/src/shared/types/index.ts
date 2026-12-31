export type IPMode = 'auto' | 'ipv4' | 'ipv6' | 'both';
export type ThemeMode = 'auto' | 'light' | 'dark';
export type DnsFamily = 4 | 6 | 'doh';

export interface DomainInfo {
  domain: string;
  role: string;
  group?: string;
  needSpeed?: boolean;
}

export interface HostEntry {
  domain: string;
  ip: string;
  family?: number;
}

export interface BackupItem {
  name: string;
  time: string;
  size: number;
  path?: string;
}

export interface BackupDiffItem {
  domain: string;
  before?: string[];
  after?: string[];
}

export interface BackupPreview {
  name: string;
  time?: string;
  path?: string;
  size?: number;
  totalLines?: number;
  truncated?: boolean;
  lines?: string[];
  records?: HostEntry[];
  diff?: {
    added?: BackupDiffItem[];
    removed?: BackupDiffItem[];
    changed?: BackupDiffItem[];
    same?: string[];
  };
}

export interface V6Seed {
  domain: string;
  ip: string;
  builtin?: boolean;
}

export interface SeedTestResult {
  domain: string;
  ip: string;
  tcpOk?: boolean;
  latencyMs?: number;
  cert?: string;
  certNote?: string;
  usable?: boolean;
  added?: boolean;
  already?: boolean;
  message?: string;
}

export interface SpeedPathResult {
  action?: 'set' | 'cleared' | 'invalid' | string;
  path?: string;
  message?: string;
}

export interface SpeedMeta {
  path?: string;
  source?: string;
  version?: string;
}

export interface DNSProbe {
  server: string;
  ok: boolean;
  ms?: number;
  ips?: string[];
}

export interface EnginePaths {
  base: string;
  hosts: string;
  recommended?: string;
  backupDir?: string;
  configFile?: string;
  ipv6SeedsFile?: string;
  speedCache?: string;
  applyLog?: string;
  defaultReport?: string;
}

export interface EngineState {
  version: string;
  mode: IPMode;
  isAdmin?: boolean;
  hostsExists?: boolean;
  hasRecommended?: boolean;
  recommendedTime?: string;
  recommendedText?: string;
  ipv6Available?: boolean;
  domains: DomainInfo[];
  entries: HostEntry[];
  current: HostEntry[];
  rawHostsLines?: string[];
  backups?: BackupItem[];
  applyLogTail?: string[];
  v6Seeds?: V6Seed[];
  builtinV6?: V6Seed[];
  speedCache?: string;
  speedMeta?: SpeedMeta | null;
  dnsIPv4Count?: number;
  dnsIPv6Count?: number;
  dohCount?: number;
  paths: EnginePaths;
}

export interface StabilityStats {
  samples: number;
  minMs?: number;
  avgMs?: number;
  p95Ms?: number;
  maxMs?: number;
  jitterMs?: number;
  spikes?: number;
  fails?: number;
}

export interface CandidateRow {
  ip: string;
  family: number;
  ms?: number | null;
  cert?: string;
  certState?: string;
  certText?: string;
  certNote?: string;
  kbps?: number | null;
  multiKbps?: number | null;
  multiThreads?: number;
  sources?: string[];
  stats?: StabilityStats | null;
  samples?: unknown[];
}

export interface DomainScanResult {
  domain: string;
  role: string;
  best?: string;
  bestV4?: string;
  bestV6?: string;
  selected?: string[];
  reason?: string;
  totalCandidates?: number;
  aliveCandidates?: number;
  speedTested?: boolean;
  triedSpeed?: boolean;
  rows?: CandidateRow[];
}

export interface SpeedTarget {
  label?: string;
  kbps?: number;
  reliable?: boolean;
}

export interface ScanRequest {
  domains: string[];
  mode: IPMode;
  speed: boolean;
}

export interface ScanResult {
  recommended: boolean;
  mode: IPMode;
  speed: boolean;
  startedAt?: string;
  durationMs: number;
  message?: string;
  entries?: HostEntry[];
  results: DomainScanResult[];
  target?: SpeedTarget | null;
  assetInfo?: Record<string, unknown> | null;
}

export interface ScanProgress {
  percent: number;
  message: string;
  phase?: string;
  domain?: string;
  index?: number;
  total?: number;
}

export interface ActionResult {
  ok: boolean;
  cancelled?: boolean;
  message?: string;
  log?: string[];
}

export interface UpdateInfo {
  current: string;
  latest: string;
  hasUpdate: boolean;
  releaseUrl: string;
  publishedAt?: string;
  notes?: string;
  message: string;
}

export interface DefaultCheckRow {
  domain: string;
  ip: string;
  source?: string;
  ms?: number | null;
  cert?: string;
  certState?: string;
  certText?: string;
  certNote?: string;
  kbps?: number | null;
  note?: string;
}

export interface DefaultCheckResult {
  ok: number;
  bad: number;
  dead: number;
  timeout: number;
  generatedAt?: string;
  summary?: string;
  advice?: string;
  rows?: DefaultCheckRow[];
  missing?: HostEntry[];
}

export interface ProcessInfo {
  pid: number;
  name: string;
  path: string;
  created?: string;
  role: 'game' | 'launcher' | string;
  candidate?: boolean;
}

export interface MonitorRateRow {
  pid: number;
  name: string;
  role?: string;
  protocol: string;
  ip: string;
  bps: number;
}

export interface MonitorState {
  running: boolean;
  status: string;
  message?: string;
  sampledAt?: number;
  totalBps?: number | null;
  gameBps?: number | null;
  launcherBps?: number | null;
  configuredBps?: number | null;
  otherBps?: number | null;
  rates?: MonitorRateRow[];
  processes?: ProcessInfo[];
}

export interface NetworkAdapter {
  id: string;
  ip: string;
  name: string;
  private: boolean;
  virtual?: boolean;
  hasIpv6Dns?: boolean;
  prefix?: string;
  dns?: string[];
}

export interface ShareSnapshot {
  id: string;
  entries: HostEntry[];
  domains: number;
}

export interface ShareOptions {
  source?: ModuleShareSource;
  includeVirtual?: boolean;
}

export interface ShareRequest {
  adapterId?: string;
  previewId: string;
  source?: ModuleShareSource;
  customUpstream?: string[];
  includeVirtual?: boolean;
}

export interface SharePreview {
  source?: ModuleShareSource;
  snapshot: ShareSnapshot;
  previous?: ShareSnapshot;
  adapters?: NetworkAdapter[];
  hasRecommended?: boolean;
}

export interface SharingTestResult {
  ok: boolean;
  domain: string;
  udpMs: number;
  tcpMs: number;
  answers: string[];
  upstreamOk: boolean;
  upstreamMs: number;
  message: string;
}

export interface ShareClient {
  ip: string;
  lastSeen?: number;
  lastHit?: number;
  lastDomain?: string;
  addressAnswers: number;
  emptyAnswers: number;
  forwarded: number;
  failed: number;
}

export interface DNSHitRecord {
  at: number;
  clientIp: string;
  domain: string;
  qtype: string;
  answers: string[];
  kind: 'address' | 'empty' | string;
}

export interface SharingState {
  running: boolean;
  status: string;
  message?: string;
  source?: ModuleShareSource;
  sourceError?: string;
  sourceChanged?: boolean;
  adapter?: NetworkAdapter;
  upstream?: string[];
  customUpstream?: string[];
  snapshot?: ShareSnapshot;
  addressAnswers?: number;
  emptyAnswers?: number;
  forwarded?: number;
  cacheHits?: number;
  failed?: number;
  failedUpstream?: number;
  failedOverload?: number;
  failedReflected?: number;
  refusedSubnet?: number;
  lastRefusedIp?: string;
  lastRefusedAt?: number;
  clients?: ShareClient[];
  recentHits?: DNSHitRecord[];
  startedAt?: number;
}

export type ModuleShareSource = 'hosts' | 'recommended';

export type ModuleClientID =
  | 'shadowrocket'
  | 'stash'
  | 'clash-profile'
  | 'clash-override'
  | 'surge'
  | 'loon'
  | 'egern';

export interface ModuleClientArtifact {
  id: ModuleClientID | string;
  label: string;
  category: 'surge' | 'clash' | 'egern' | string;
  filename: string;
  content: string;
  fileUrl?: string;
  installUrl?: string;
  hint: string;
}

export interface ModuleShareOptions {
  source: ModuleShareSource;
  includeDirectRules: boolean;
}

export interface ModuleSharePreview {
  source: ModuleShareSource;
  includeDirectRules: boolean;
  snapshot: ShareSnapshot;
  previous?: ShareSnapshot;
  adapters?: NetworkAdapter[];
  artifacts: ModuleClientArtifact[];
  directRuleCount: number;
  excludedDirect: string[];
  hasRecommended: boolean;
}

export interface ModuleShareRequest {
  adapterId?: string;
  previewId: string;
  source: ModuleShareSource;
  includeDirectRules: boolean;
}

export interface ModuleShareState {
  running: boolean;
  status: string;
  message?: string;
  source?: ModuleShareSource;
  includeDirectRules?: boolean;
  adapter?: NetworkAdapter;
  port?: number;
  landingUrl?: string;
  artifacts?: ModuleClientArtifact[];
  snapshot?: ShareSnapshot;
  directRuleCount?: number;
  excludedDirect?: string[];
  startedAt?: number;
  downloads?: number;
  lastClientIp?: string;
  lastFormat?: string;
  lastDownloadAt?: number;
  sourceChanged?: boolean;
  sourceError?: string;
}

export interface DesktopState {
  monitor: MonitorState;
  sharing: SharingState;
  moduleShare?: ModuleShareState;
}

export interface MobileRuleItem {
  domain: string;
  ips: string[];
  ttl?: number;
}

export interface MobileRulesState {
  present: boolean;
  mode: IPMode | '';
  generatedAt: string;
  ruleCount: number;
  ipCount: number;
  rules: MobileRuleItem[];
}

export interface MobileVpnState {
  running: boolean;
  available?: boolean;
  perApp?: boolean;
  fullDevice?: boolean;
  targetPackage?: string | null;
  startedAt?: string | null;
  message?: string;
  privateDnsActive?: boolean;
  privateDnsServer?: string | null;
  ignoringBatteryOptimizations?: boolean;
}

export interface DnsLogEntry {
  at: string;
  domain: string;
  qtype: string;
  hit: boolean;
  ips?: string[];
  source?: string;
  note?: string;
}

export interface MobileState {
  vpn: MobileVpnState;
  rules: MobileRulesState;
  historyCount: number;
  dnsLog: DnsLogEntry[];
  applyLogTail: string[];
  paths?: { base?: string };
}

export interface RuleHistoryItem {
  id: string;
  savedAt?: string;
  generatedAt?: string;
  mode?: string;
  ruleCount: number;
  ipCount: number;
}

export interface RuleHistoryResponse {
  history: RuleHistoryItem[];
  max?: number;
}

export interface ActionBannerState {
  page: string;
  status: 'running' | 'ok' | 'warn' | 'cancelled' | 'error';
  title: string;
  message: string;
  log: string[];
}
